const crypto = require('crypto');
const path = require('path');
const { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const { r2Client, R2_BUCKET, R2_PUBLIC_URL } = require('../config/r2');

const ensureR2Configured = () => {
  const missing = [];
  if (!process.env.R2_ENDPOINT) missing.push('R2_ENDPOINT');
  if (!process.env.R2_ACCESS_KEY_ID) missing.push('R2_ACCESS_KEY_ID');
  if (!process.env.R2_SECRET_ACCESS_KEY) missing.push('R2_SECRET_ACCESS_KEY');
  if (!R2_BUCKET) missing.push('R2_BUCKET_NAME');
  if (!process.env.CLOUDFLARE_CDN_URL && !R2_PUBLIC_URL) missing.push('R2_PUBLIC_URL');
  if (missing.length > 0) {
    throw new Error(`Cloudflare R2 is not configured (missing: ${missing.join(', ')})`);
  }
};

/**
 * Upload a file buffer to Cloudflare R2.
 * Returns { url, publicId } to stay compatible with the rest of the codebase.
 * @param {Buffer} fileBuffer
 * @param {string} folder
 * @param {{ contentType?: string, originalname?: string }} opts
 */
const uploadFile = async (fileBuffer, folder = 'vedika360', opts = {}) => {
  ensureR2Configured();
  const ext = opts.originalname ? path.extname(String(opts.originalname)).toLowerCase() : '';
  const safeExt = /^[.][a-z0-9]{1,10}$/i.test(ext) ? ext : '';
  const uniqueName = `${Date.now()}-${crypto.randomBytes(8).toString('hex')}${safeExt}`;
  const key = `${folder}/${uniqueName}`;

  await r2Client.send(
    new PutObjectCommand({
      Bucket: R2_BUCKET,
      Key: key,
      Body: fileBuffer,
      ContentType: opts.contentType || 'application/octet-stream',
    })
  );

  const base = process.env.CLOUDFLARE_CDN_URL || R2_PUBLIC_URL;
  const url = `${base.replace(/\/+$/, '')}/${key}`;
  return { url, publicId: key };
};

/**
 * Download a file buffer and contentType from Cloudflare R2 by key (publicId).
 */
const getFileBuffer = async (publicId) => {
  ensureR2Configured();
  const response = await r2Client.send(
    new GetObjectCommand({
      Bucket: R2_BUCKET,
      Key: publicId,
    })
  );
  const bytes = await response.Body.transformToByteArray();
  return {
    buffer: Buffer.from(bytes),
    contentType: response.ContentType || 'application/octet-stream',
  };
};

/**
 * Delete a file from Cloudflare R2 by its key (publicId).
 */
const deleteFile = async (publicId) => {
  ensureR2Configured();
  await r2Client.send(
    new DeleteObjectCommand({
      Bucket: R2_BUCKET,
      Key: publicId,
    })
  );
};

module.exports = { uploadFile, getFileBuffer, deleteFile, ensureR2Configured };
