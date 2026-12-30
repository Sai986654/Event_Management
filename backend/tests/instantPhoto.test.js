const {
  cosineSimilarity,
  rankPhotoMatches,
  createPhotoDownloadToken,
  verifyPhotoDownloadToken,
} = require('../services/faceMatchService');
const { fileFilter } = require('../middleware/upload');
const { _internal } = require('../controllers/instantPhotoController');

describe('faceMatchService', () => {
  it('computes cosine similarity accurately', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([1, 0, 0], [-1, 0, 0])).toBeCloseTo(-1, 5);
    expect(cosineSimilarity([2, 0], [5, 0])).toBeCloseTo(1, 5); // handles non-normalized vectors
    expect(cosineSimilarity([], [])).toBe(0);
    expect(cosineSimilarity([1, 2], [1])).toBe(0);
  });

  it('ranks and deduplicates photo matches by highest face score', () => {
    const selfie = [1, 0, 0];
    const records = [
      { photoId: 1, embedding: [0.5, 0.866, 0], photo: { id: 1 } }, // sim = 0.50
      { photoId: 1, embedding: [0.9, 0.435, 0], photo: { id: 1 } }, // sim ~ 0.90 (best for photo 1)
      { photoId: 2, embedding: [0.1, 0.995, 0], photo: { id: 2 } }, // sim = 0.10 (below threshold)
      { photoId: 3, embedding: [0.7, 0.714, 0], photo: { id: 3 } }, // sim ~ 0.70
    ];

    const ranked = rankPhotoMatches(selfie, records, { threshold: 0.45 });
    expect(ranked).toHaveLength(2);
    expect(ranked[0].photoId).toBe(1);
    expect(ranked[0].score).toBeGreaterThan(0.89);
    expect(ranked[1].photoId).toBe(3);
  });

  it('creates and verifies HMAC photo download tokens', () => {
    const token = createPhotoDownloadToken(42, 7, 60);
    expect(verifyPhotoDownloadToken(42, 7, token)).toBe(true);
    expect(verifyPhotoDownloadToken(43, 7, token)).toBe(false); // wrong photoId
    expect(verifyPhotoDownloadToken(42, 8, token)).toBe(false); // wrong eventId
    expect(verifyPhotoDownloadToken(42, 7, `${token}x`)).toBe(false); // tampered
    expect(verifyPhotoDownloadToken(42, 7, '')).toBe(false);

    const expiredToken = createPhotoDownloadToken(42, 7, -10);
    expect(verifyPhotoDownloadToken(42, 7, expiredToken)).toBe(false);
  });
});

describe('upload middleware fileFilter', () => {
  const runFilter = (originalname, mimetype) =>
    new Promise((resolve) => {
      fileFilter({}, { originalname, mimetype }, (err, accepted) => {
        resolve({ err, accepted });
      });
    });

  it('accepts common camera and mobile image formats including HEIC, HEIF, WebP, TIFF, BMP', async () => {
    for (const [name, mime] of [
      ['photo.jpg', 'image/jpeg'],
      ['photo.png', 'image/png'],
      ['photo.webp', 'image/webp'],
      ['IMG_001.HEIC', 'image/heic'],
      ['IMG_002.heif', 'image/heif'],
      ['scan.tiff', 'image/tiff'],
      ['raw.bmp', 'image/bmp'],
    ]) {
      const { err, accepted } = await runFilter(name, mime);
      expect(err).toBeNull();
      expect(accepted).toBe(true);
    }
  });

  it('rejects disallowed file types with statusCode 400', async () => {
    const { err, accepted } = await runFilter('malware.exe', 'application/octet-stream');
    expect(accepted).toBe(false);
    expect(err).toBeTruthy();
    expect(err.statusCode).toBe(400);
  });
});

describe('instantPhotoController helpers', () => {
  it('validates positive integer IDs', () => {
    expect(_internal.parsePositiveInt('42')).toBe(42);
    expect(_internal.parsePositiveInt(1)).toBe(1);
    expect(_internal.parsePositiveInt('0')).toBeNull();
    expect(_internal.parsePositiveInt('-5')).toBeNull();
    expect(_internal.parsePositiveInt('abc')).toBeNull();
    expect(_internal.parsePositiveInt('12.5')).toBeNull();
    expect(_internal.parsePositiveInt('')).toBeNull();
  });

  it('infers file extensions accurately', () => {
    expect(_internal.inferExtension('vedika360/live/1/abc.heic', 'image/heic')).toBe('.heic');
    expect(_internal.inferExtension('vedika360/live/1/noext', 'image/webp')).toBe('.webp');
    expect(_internal.inferExtension(null, 'application/octet-stream', 'https://cdn.example.com/a/b.png')).toBe('.png');
    expect(_internal.inferExtension(null, 'application/octet-stream', '')).toBe('.jpg');
  });

  it('detects image uploads by mime type or extension', () => {
    expect(_internal.isImageUpload({ mimetype: 'image/jpeg', originalname: 'a.jpg' })).toBe(true);
    expect(_internal.isImageUpload({ mimetype: 'application/octet-stream', originalname: 'a.HEIC' })).toBe(true);
    expect(_internal.isImageUpload({ mimetype: 'video/mp4', originalname: 'clip.mp4' })).toBe(false);
    expect(_internal.isImageUpload(null)).toBe(false);
  });
});
