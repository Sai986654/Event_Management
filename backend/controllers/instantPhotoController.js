const path = require('path');
const { prisma } = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');
const { uploadFile, getFileBuffer, deleteFile } = require('../services/fileService');
const {
  isFaceServiceConfigured,
  getFaceMatchThreshold,
  extractEmbeddings,
  indexInstantPhoto,
  findMatchingPhotosForEvent,
  createPhotoDownloadToken,
  verifyPhotoDownloadToken,
} = require('../services/faceMatchService');

const MAX_REINDEX_BATCH = 100;
const DEFAULT_REINDEX_BATCH = 25;

const parsePositiveInt = (raw) => {
  if (raw === undefined || raw === null || raw === '') return null;
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) return null;
  return num;
};

const isImageUpload = (file) => {
  if (!file) return false;
  const mime = String(file.mimetype || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const ext = file.originalname ? path.extname(String(file.originalname)).toLowerCase() : '';
  return ['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.gif', '.tiff', '.tif', '.bmp'].includes(ext);
};

const inferExtension = (publicId, contentType, fallbackUrl = '') => {
  const fromKey = publicId ? path.extname(String(publicId)).toLowerCase() : '';
  if (/^\.[a-z0-9]{1,8}$/.test(fromKey)) return fromKey;

  const mimeMap = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'image/heic': '.heic',
    'image/heif': '.heif',
    'image/tiff': '.tiff',
    'image/bmp': '.bmp',
  };
  const normMime = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (mimeMap[normMime]) return mimeMap[normMime];

  try {
    const urlPath = new URL(fallbackUrl).pathname;
    const fromUrl = path.extname(urlPath).toLowerCase();
    if (/^\.[a-z0-9]{1,8}$/.test(fromUrl)) return fromUrl;
  } catch (_) {
    // ignore invalid URL
  }
  return '.jpg';
};

const attachDownloadUrl = (photo) => {
  const token = createPhotoDownloadToken(photo.id, photo.eventId);
  return {
    ...photo,
    downloadUrl: `/api/instant-photos/${photo.id}/download?token=${encodeURIComponent(token)}`,
  };
};

/**
 * Check whether the authenticated user can manage photos for an event.
 * Allowed: admin, event organizer, or a vendor booked/ordered for that event.
 */
const checkEventPhotoAccess = async (user, eventId) => {
  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, date: true, venue: true, organizerId: true },
  });
  if (!event) {
    return { status: 404, message: 'Event not found', event: null };
  }

  if (!user) {
    return { status: 401, message: 'Not authorized', event };
  }

  if (user.role === 'admin') {
    return { status: 200, event };
  }

  if (user.role === 'organizer' && event.organizerId === user.id) {
    return { status: 200, event };
  }

  if (user.role === 'vendor') {
    const vendor = await prisma.vendor.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    if (vendor) {
      const [booking, orderItem] = await Promise.all([
        prisma.booking.findFirst({
          where: {
            eventId,
            vendorId: vendor.id,
            status: { not: 'cancelled' },
          },
          select: { id: true },
        }),
        prisma.eventOrderItem.findFirst({
          where: {
            vendorId: vendor.id,
            order: {
              eventId,
              status: { not: 'cancelled' },
            },
          },
          select: { id: true },
        }),
      ]);
      if (booking || orderItem) {
        return { status: 200, event };
      }
    }
  }

  return { status: 403, message: 'You are not authorized to manage photos for this event', event };
};

const getEventPhotoStats = async (eventId) => {
  const grouped = await prisma.instantPhoto.groupBy({
    by: ['faceIndexStatus'],
    where: { eventId },
    _count: { _all: true },
  });

  const stats = {
    totalPhotos: 0,
    indexedPhotos: 0,
    pendingPhotos: 0,
    noFacePhotos: 0,
    failedPhotos: 0,
  };

  for (const row of grouped) {
    const count = row._count._all;
    stats.totalPhotos += count;
    if (row.faceIndexStatus === 'indexed') stats.indexedPhotos = count;
    else if (row.faceIndexStatus === 'pending') stats.pendingPhotos = count;
    else if (row.faceIndexStatus === 'no_face') stats.noFacePhotos = count;
    else if (row.faceIndexStatus === 'failed') stats.failedPhotos = count;
  }

  return stats;
};

const emitPhotoStats = (io, eventId, stats, extra = {}) => {
  if (!io) return;
  io.to(`live-photos-${eventId}`).emit('live-photos:updated', {
    eventId,
    ...stats,
  });
  io.to(`photo-booth-${eventId}`).emit('photo-booth:updated', {
    eventId,
    ...stats,
    ...extra,
  });
};

// ── Photographer uploads a photo for an event ─────────────────────────
// POST /api/instant-photos/upload  (auth: admin/organizer/vendor with access)
exports.uploadInstantPhoto = asyncHandler(async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  if (!isImageUpload(req.file)) {
    return res.status(400).json({ message: 'Only image files are allowed for Instant Photos' });
  }

  const eventId = parsePositiveInt(req.body.eventId);
  if (!eventId) return res.status(400).json({ message: 'Valid eventId is required' });

  const access = await checkEventPhotoAccess(req.user, eventId);
  if (access.status !== 200) {
    return res.status(access.status).json({ message: access.message });
  }

  const originalname = req.file.originalname || `photo${inferExtension(null, req.file.mimetype)}`;
  let url;
  let publicId;
  try {
    const result = await uploadFile(req.file.buffer, `vedika360/live/${eventId}`, {
      contentType: req.file.mimetype,
      originalname,
    });
    url = result.url;
    publicId = result.publicId;
  } catch (err) {
    console.error('[InstantPhoto] Upload failed:', err.message);
    return res.status(502).json({ message: 'File upload failed' });
  }

  const caption = req.body.caption ? String(req.body.caption).trim().slice(0, 500) : null;
  const photo = await prisma.instantPhoto.create({
    data: {
      eventId,
      url,
      publicId,
      caption: caption || null,
      uploadedBy: req.user?.id || null,
      faceIndexStatus: 'pending',
      faceCount: 0,
    },
  });

  const io = req.app.get('io');
  const initialStats = await getEventPhotoStats(eventId);
  emitPhotoStats(io, eventId, initialStats, {
    photoId: photo.id,
    faceIndexStatus: photo.faceIndexStatus,
    faceCount: 0,
  });

  // Asynchronously extract face embeddings from the uploaded buffer
  const fileBuffer = req.file.buffer;
  const contentType = req.file.mimetype;
  setImmediate(async () => {
    try {
      const updated = await indexInstantPhoto(photo, fileBuffer, {
        filename: originalname,
        contentType,
      });
      const updatedStats = await getEventPhotoStats(eventId);
      emitPhotoStats(io, eventId, updatedStats, {
        photoId: updated.id,
        faceIndexStatus: updated.faceIndexStatus,
        faceCount: updated.faceCount,
        faceIndexError: updated.faceIndexError,
      });
    } catch (err) {
      console.error('[InstantPhoto] Async indexing error:', err.message);
    }
  });

  res.status(201).json({
    photo: attachDownloadUrl(photo),
    stats: initialStats,
    faceMatchEnabled: isFaceServiceConfigured(),
  });
});

// ── Public summary for selfie-only guest page (NO photo URLs leaked) ──
// GET /api/instant-photos/event/:eventId/summary  (public)
exports.getEventSummary = asyncHandler(async (req, res) => {
  const eventId = parsePositiveInt(req.params.eventId);
  if (!eventId) return res.status(400).json({ message: 'Invalid eventId' });

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, date: true, venue: true },
  });
  if (!event) return res.status(404).json({ message: 'Event not found' });

  const stats = await getEventPhotoStats(eventId);
  res.json({
    event,
    stats,
    faceMatchEnabled: isFaceServiceConfigured(),
  });
});

// ── Authenticated gallery for Photo Booth management ──────────────────
// GET /api/instant-photos/manage/:eventId  (and alias /live/:eventId)
exports.getManagePhotos = asyncHandler(async (req, res) => {
  const eventId = parsePositiveInt(req.params.eventId);
  if (!eventId) return res.status(400).json({ message: 'Invalid eventId' });

  const access = await checkEventPhotoAccess(req.user, eventId);
  if (access.status !== 200) {
    return res.status(access.status).json({ message: access.message });
  }

  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 24));
  const offset = Math.max(0, Number(req.query.offset) || 0);

  const [photos, stats] = await Promise.all([
    prisma.instantPhoto.findMany({
      where: { eventId },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    getEventPhotoStats(eventId),
  ]);

  res.json({
    photos: photos.map(attachDownloadUrl),
    event: access.event,
    stats,
    faceMatchEnabled: isFaceServiceConfigured(),
    pagination: {
      limit,
      offset,
      total: stats.totalPhotos,
      hasMore: offset + photos.length < stats.totalPhotos,
    },
  });
});

// ── Public: guest uploads selfie to find matching photos ──────────────
// POST /api/instant-photos/match/:eventId  (public, multipart field: file)
exports.matchGuestSelfie = asyncHandler(async (req, res) => {
  const eventId = parsePositiveInt(req.params.eventId);
  if (!eventId) return res.status(400).json({ message: 'Invalid eventId' });

  if (!req.file) {
    return res.status(400).json({ message: 'Please upload or capture a selfie photo' });
  }
  if (!isImageUpload(req.file)) {
    return res.status(400).json({ message: 'Please upload a valid image file (JPEG, PNG, WebP, HEIC)' });
  }

  const event = await prisma.event.findUnique({
    where: { id: eventId },
    select: { id: true, title: true, date: true, venue: true },
  });
  if (!event) return res.status(404).json({ message: 'Event not found' });

  if (!isFaceServiceConfigured()) {
    return res.status(503).json({
      message: 'Face matching service is not configured yet. Please contact the event organizer.',
      code: 'FACE_SERVICE_NOT_CONFIGURED',
    });
  }

  const originalname = req.file.originalname || `selfie${inferExtension(null, req.file.mimetype)}`;
  const extraction = await extractEmbeddings(req.file.buffer, {
    filename: originalname,
    contentType: req.file.mimetype,
  });

  if (extraction.faceCount === 0 || !extraction.faces[0]?.embedding) {
    return res.status(400).json({
      message: 'No face detected in your photo. Please try a clear, well-lit front-facing selfie.',
      code: 'NO_FACE_DETECTED',
    });
  }

  const primaryFace = extraction.faces[0];
  const threshold = getFaceMatchThreshold();

  const [rawMatches, stats] = await Promise.all([
    findMatchingPhotosForEvent(eventId, primaryFace.embedding, { threshold }),
    getEventPhotoStats(eventId),
  ]);

  const matches = rawMatches.map(attachDownloadUrl);

  res.json({
    event,
    matches,
    matchedCount: matches.length,
    selfieFaceCount: extraction.faceCount,
    threshold,
    stats,
  });
});

// ── Public (signed token): download a matched photo as attachment ─────
// GET /api/instant-photos/:photoId/download?token=...
exports.downloadInstantPhoto = asyncHandler(async (req, res) => {
  const photoId = parsePositiveInt(req.params.photoId);
  if (!photoId) return res.status(400).json({ message: 'Invalid photoId' });

  const photo = await prisma.instantPhoto.findUnique({
    where: { id: photoId },
    select: { id: true, eventId: true, url: true, publicId: true },
  });
  if (!photo) return res.status(404).json({ message: 'Photo not found' });

  const token = req.query.token;
  const tokenValid = verifyPhotoDownloadToken(photo.id, photo.eventId, token);
  if (!tokenValid) {
    return res.status(403).json({ message: 'Download link is invalid or expired. Please scan your selfie again.' });
  }

  let buffer;
  let contentType = 'application/octet-stream';
  try {
    if (photo.publicId) {
      const fileObj = await getFileBuffer(photo.publicId);
      buffer = fileObj.buffer;
      contentType = fileObj.contentType;
    } else {
      const upstream = await fetch(photo.url);
      if (!upstream.ok) {
        return res.status(502).json({ message: 'Failed to retrieve photo from storage' });
      }
      contentType = upstream.headers.get('content-type') || 'image/jpeg';
      buffer = Buffer.from(await upstream.arrayBuffer());
    }
  } catch (err) {
    console.error(`[InstantPhoto] Download failed for photo ${photo.id}:`, err.message);
    return res.status(502).json({ message: 'Failed to retrieve photo from storage' });
  }

  const ext = inferExtension(photo.publicId, contentType, photo.url);
  const filename = `vedika360-photo-${photo.id}${ext}`;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.setHeader('Content-Length', buffer.length);
  res.send(buffer);
});

// ── Delete an instant photo (auth + event access) ─────────────────────
// DELETE /api/instant-photos/:photoId
exports.deleteInstantPhoto = asyncHandler(async (req, res) => {
  const photoId = parsePositiveInt(req.params.photoId);
  if (!photoId) return res.status(400).json({ message: 'Invalid photoId' });

  const photo = await prisma.instantPhoto.findUnique({
    where: { id: photoId },
    select: { id: true, eventId: true, publicId: true },
  });
  if (!photo) return res.status(404).json({ message: 'Photo not found' });

  const access = await checkEventPhotoAccess(req.user, photo.eventId);
  if (access.status !== 200) {
    return res.status(access.status).json({ message: access.message });
  }

  if (photo.publicId) {
    try {
      await deleteFile(photo.publicId);
    } catch (err) {
      console.error(`[InstantPhoto] R2 delete warning for ${photo.publicId}:`, err.message);
    }
  }

  await prisma.instantPhoto.delete({ where: { id: photo.id } });

  const stats = await getEventPhotoStats(photo.eventId);
  emitPhotoStats(req.app.get('io'), photo.eventId, stats, { deletedPhotoId: photo.id });

  res.json({ message: 'Photo deleted', stats });
});

const fetchPhotoBuffer = async (photo) => {
  if (photo.publicId) {
    return getFileBuffer(photo.publicId);
  }
  const upstream = await fetch(photo.url);
  if (!upstream.ok) {
    throw new Error(`HTTP ${upstream.status} fetching photo`);
  }
  return {
    buffer: Buffer.from(await upstream.arrayBuffer()),
    contentType: upstream.headers.get('content-type') || 'image/jpeg',
  };
};

// ── Re-index a single photo from cloud storage ────────────────────────
// POST /api/instant-photos/:photoId/reindex
exports.reindexSinglePhoto = asyncHandler(async (req, res) => {
  const photoId = parsePositiveInt(req.params.photoId);
  if (!photoId) return res.status(400).json({ message: 'Invalid photoId' });

  const photo = await prisma.instantPhoto.findUnique({ where: { id: photoId } });
  if (!photo) return res.status(404).json({ message: 'Photo not found' });

  const access = await checkEventPhotoAccess(req.user, photo.eventId);
  if (access.status !== 200) {
    return res.status(access.status).json({ message: access.message });
  }

  if (!isFaceServiceConfigured()) {
    return res.status(503).json({
      message: 'Face recognition service is not configured (set FACE_SERVICE_URL)',
      code: 'FACE_SERVICE_NOT_CONFIGURED',
    });
  }

  let updated;
  try {
    const { buffer, contentType } = await fetchPhotoBuffer(photo);
    const ext = inferExtension(photo.publicId, contentType, photo.url);
    updated = await indexInstantPhoto(photo, buffer, {
      filename: `photo-${photo.id}${ext}`,
      contentType,
    });
  } catch (err) {
    updated = await prisma.instantPhoto.update({
      where: { id: photo.id },
      data: {
        faceIndexStatus: 'failed',
        faceIndexError: String(err.message || 'Failed to read photo from storage').slice(0, 500),
      },
    });
  }

  const stats = await getEventPhotoStats(photo.eventId);
  emitPhotoStats(req.app.get('io'), photo.eventId, stats, {
    photoId: updated.id,
    faceIndexStatus: updated.faceIndexStatus,
    faceCount: updated.faceCount,
    faceIndexError: updated.faceIndexError,
  });

  res.json({
    photo: attachDownloadUrl(updated),
    stats,
  });
});

// ── Re-index pending/failed (or all) photos from cloud storage ────────
// POST /api/instant-photos/event/:eventId/reindex
exports.reindexEventPhotos = asyncHandler(async (req, res) => {
  const eventId = parsePositiveInt(req.params.eventId);
  if (!eventId) return res.status(400).json({ message: 'Invalid eventId' });

  const access = await checkEventPhotoAccess(req.user, eventId);
  if (access.status !== 200) {
    return res.status(access.status).json({ message: access.message });
  }

  if (!isFaceServiceConfigured()) {
    return res.status(503).json({
      message: 'Face recognition service is not configured (set FACE_SERVICE_URL)',
      code: 'FACE_SERVICE_NOT_CONFIGURED',
    });
  }

  const reindexAll = Boolean(req.body?.all);
  const limit = Math.min(
    MAX_REINDEX_BATCH,
    Math.max(1, Number(req.body?.limit) || DEFAULT_REINDEX_BATCH)
  );

  const where = reindexAll
    ? { eventId }
    : { eventId, faceIndexStatus: { in: ['pending', 'failed'] } };

  const photos = await prisma.instantPhoto.findMany({
    where,
    orderBy: { createdAt: 'asc' },
    take: limit,
  });

  let indexed = 0;
  let noFace = 0;
  let failed = 0;

  for (const photo of photos) {
    try {
      const { buffer, contentType } = await fetchPhotoBuffer(photo);
      const ext = inferExtension(photo.publicId, contentType, photo.url);
      const updated = await indexInstantPhoto(photo, buffer, {
        filename: `photo-${photo.id}${ext}`,
        contentType,
      });

      if (updated.faceIndexStatus === 'indexed') indexed += 1;
      else if (updated.faceIndexStatus === 'no_face') noFace += 1;
      else failed += 1;
    } catch (err) {
      failed += 1;
      await prisma.instantPhoto.update({
        where: { id: photo.id },
        data: {
          faceIndexStatus: 'failed',
          faceIndexError: String(err.message || 'Failed to read photo from storage').slice(0, 500),
        },
      });
    }
  }

  const stats = await getEventPhotoStats(eventId);
  emitPhotoStats(req.app.get('io'), eventId, stats, { reindexed: photos.length });

  res.json({
    processed: photos.length,
    indexed,
    noFace,
    failed,
    stats,
  });
});

// Export helpers for testing
exports._internal = {
  parsePositiveInt,
  isImageUpload,
  inferExtension,
  checkEventPhotoAccess,
};
