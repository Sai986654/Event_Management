const crypto = require('crypto');
const { prisma } = require('../config/db');

const DEFAULT_THRESHOLD = 0.42;
const DEFAULT_TIMEOUT_MS = 30000;
const DOWNLOAD_TOKEN_TTL_SECONDS = 2 * 60 * 60; // 2 hours

const getFaceServiceUrl = () => {
  const raw = process.env.FACE_SERVICE_URL || '';
  return raw.trim().replace(/\/+$/, '');
};

const getFaceServiceApiKey = () => (process.env.FACE_SERVICE_API_KEY || '').trim();

const getFaceMatchThreshold = () => {
  const parsed = Number(process.env.FACE_MATCH_THRESHOLD);
  if (Number.isFinite(parsed) && parsed > 0 && parsed <= 1) return parsed;
  return DEFAULT_THRESHOLD;
};

const getFaceServiceTimeoutMs = () => {
  const parsed = Number(process.env.FACE_SERVICE_TIMEOUT_MS);
  if (Number.isFinite(parsed) && parsed >= 1000) return parsed;
  return DEFAULT_TIMEOUT_MS;
};

const getSigningSecret = () => {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV !== 'production') return 'dev-test-jwt-secret';
  throw new Error('JWT_SECRET is required in production');
};

const isFaceServiceConfigured = () => Boolean(getFaceServiceUrl());

/**
 * Compute cosine similarity between two numeric vectors.
 * Returns a value in [-1, 1], or 0 for invalid/zero vectors.
 */
const cosineSimilarity = (vecA, vecB) => {
  if (!Array.isArray(vecA) || !Array.isArray(vecB)) return 0;
  if (vecA.length === 0 || vecA.length !== vecB.length) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i += 1) {
    const a = Number(vecA[i]);
    const b = Number(vecB[i]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }

  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

/**
 * Match a single selfie embedding against stored event face embeddings.
 * Deduplicates by photoId, keeping each photo's highest matching face score.
 */
const rankPhotoMatches = (selfieEmbedding, faceRecords, { threshold = getFaceMatchThreshold(), limit = 200 } = {}) => {
  const bestByPhoto = new Map();

  for (const record of faceRecords) {
    const score = cosineSimilarity(selfieEmbedding, record.embedding);
    if (score < threshold) continue;

    const existing = bestByPhoto.get(record.photoId);
    if (!existing || score > existing.score) {
      bestByPhoto.set(record.photoId, {
        photoId: record.photoId,
        score,
        photo: record.photo || null,
      });
    }
  }

  return Array.from(bestByPhoto.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
};

/**
 * Call the external Python / InsightFace microservice to extract face embeddings.
 */
const extractEmbeddings = async (fileBuffer, { filename = 'image.jpg', contentType = 'image/jpeg' } = {}) => {
  const baseUrl = getFaceServiceUrl();
  if (!baseUrl) {
    const err = new Error('Face recognition service is not configured (set FACE_SERVICE_URL)');
    err.statusCode = 503;
    err.code = 'FACE_SERVICE_NOT_CONFIGURED';
    throw err;
  }

  const form = new FormData();
  const blob = new Blob([fileBuffer], { type: contentType || 'image/jpeg' });
  form.append('file', blob, filename || 'image.jpg');

  const headers = {};
  const apiKey = getFaceServiceApiKey();
  if (apiKey) headers['X-API-Key'] = apiKey;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), getFaceServiceTimeoutMs());

  let response;
  try {
    response = await fetch(`${baseUrl}/extract-embeddings`, {
      method: 'POST',
      headers,
      body: form,
      signal: controller.signal,
    });
  } catch (networkErr) {
    const err = new Error(
      networkErr.name === 'AbortError'
        ? 'Face recognition service timed out'
        : `Face recognition service unreachable: ${networkErr.message}`
    );
    err.statusCode = 503;
    err.code = 'FACE_SERVICE_UNAVAILABLE';
    throw err;
  } finally {
    clearTimeout(timeout);
  }

  const bodyText = await response.text();
  let parsed = null;
  try {
    parsed = bodyText ? JSON.parse(bodyText) : null;
  } catch (_) {
    parsed = null;
  }

  if (!response.ok) {
    const detail = parsed?.detail || parsed?.message || bodyText || `HTTP ${response.status}`;
    const err = new Error(`Face recognition error: ${detail}`);
    err.statusCode = response.status === 400 || response.status === 413 ? response.status : 502;
    err.code = response.status === 503 ? 'FACE_SERVICE_UNAVAILABLE' : 'FACE_SERVICE_ERROR';
    throw err;
  }

  const faces = Array.isArray(parsed?.faces) ? parsed.faces : [];
  return {
    faceCount: faces.length,
    faces,
    model: parsed?.model || null,
  };
};

/**
 * Index faces detected in an InstantPhoto and persist embeddings in PostgreSQL.
 */
const indexInstantPhoto = async (photo, fileBuffer, opts = {}) => {
  if (!isFaceServiceConfigured()) {
    return prisma.instantPhoto.update({
      where: { id: photo.id },
      data: {
        faceIndexStatus: 'pending',
        faceIndexError: 'FACE_SERVICE_URL not configured',
      },
    });
  }

  try {
    const result = await extractEmbeddings(fileBuffer, opts);
    const validFaces = result.faces.filter((f) => Array.isArray(f.embedding) && f.embedding.length > 0);
    const status = validFaces.length > 0 ? 'indexed' : 'no_face';

    const updated = await prisma.$transaction(async (tx) => {
      await tx.instantPhotoFace.deleteMany({ where: { photoId: photo.id } });

      if (validFaces.length > 0) {
        await tx.instantPhotoFace.createMany({
          data: validFaces.map((f) => ({
            photoId: photo.id,
            eventId: photo.eventId,
            embedding: f.embedding,
            bbox: f.bbox || null,
            detScore: typeof f.detScore === 'number' ? f.detScore : null,
          })),
        });
      }

      return tx.instantPhoto.update({
        where: { id: photo.id },
        data: {
          faceIndexStatus: status,
          faceCount: validFaces.length,
          faceIndexError: null,
        },
      });
    });

    return updated;
  } catch (err) {
    console.error(`[FaceMatch] Indexing failed for photo ${photo.id}:`, err.message);
    return prisma.instantPhoto.update({
      where: { id: photo.id },
      data: {
        faceIndexStatus: 'failed',
        faceIndexError: String(err.message || 'Face indexing failed').slice(0, 500),
      },
    });
  }
};

/**
 * Find all event photos matching the given selfie embedding.
 */
const findMatchingPhotosForEvent = async (eventId, selfieEmbedding, opts = {}) => {
  const faceRecords = await prisma.instantPhotoFace.findMany({
    where: { eventId },
    include: {
      photo: {
        select: {
          id: true,
          eventId: true,
          url: true,
          caption: true,
          createdAt: true,
          faceCount: true,
        },
      },
    },
  });

  const ranked = rankPhotoMatches(selfieEmbedding, faceRecords, opts);
  return ranked
    .filter((m) => Boolean(m.photo))
    .map((m) => ({
      ...m.photo,
      matchScore: Math.round(m.score * 100),
      similarity: Number(m.score.toFixed(4)),
    }));
};

/**
 * Create a short-lived HMAC token authorizing download of one matched photo.
 */
const createPhotoDownloadToken = (photoId, eventId, ttlSeconds = DOWNLOAD_TOKEN_TTL_SECONDS) => {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${photoId}:${eventId}:${exp}`;
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');
  return `${exp}.${sig}`;
};

/**
 * Verify a short-lived HMAC photo download token.
 */
const verifyPhotoDownloadToken = (photoId, eventId, token) => {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;

  const [expStr, sig] = parts;
  const exp = Number(expStr);
  if (!Number.isInteger(exp) || exp < Math.floor(Date.now() / 1000)) return false;

  const payload = `${photoId}:${eventId}:${exp}`;
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
};

module.exports = {
  isFaceServiceConfigured,
  getFaceMatchThreshold,
  cosineSimilarity,
  rankPhotoMatches,
  extractEmbeddings,
  indexInstantPhoto,
  findMatchingPhotosForEvent,
  createPhotoDownloadToken,
  verifyPhotoDownloadToken,
};
