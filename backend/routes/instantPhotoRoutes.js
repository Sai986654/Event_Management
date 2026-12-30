const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const { slidingWindowRateLimiter } = require('../middleware/rateLimiter');
const {
  uploadInstantPhoto,
  getEventSummary,
  getManagePhotos,
  matchGuestSelfie,
  downloadInstantPhoto,
  deleteInstantPhoto,
  reindexEventPhotos,
  reindexSinglePhoto,
} = require('../controllers/instantPhotoController');

// Stricter rate limit for guest selfie face matching (CPU-intensive on face service)
const matchRateLimiter = slidingWindowRateLimiter({
  windowMs: 60 * 1000,
  max: 15,
  keyPrefix: 'ratelimit:face-match',
  message: 'Too many selfie scans. Please wait a minute and try again.',
});

// Public — event summary & counts (NO raw photo URLs exposed)
router.get('/event/:eventId/summary', getEventSummary);

// Public — guest uploads a selfie, backend scans cloud-indexed faces and returns matched photos
router.post('/match/:eventId', matchRateLimiter, upload.single('file'), matchGuestSelfie);

// Public (signed HMAC token) — download a matched photo as an attachment
router.get('/:photoId/download', downloadInstantPhoto);

// Authenticated (admin/organizer/vendor with event access) — Photo Booth management
router.get('/manage/:eventId', protect, authorize('admin', 'organizer', 'vendor'), getManagePhotos);
// Legacy path protected so guests cannot bypass selfie-only privacy
router.get('/live/:eventId', protect, authorize('admin', 'organizer', 'vendor'), getManagePhotos);

// Authenticated — photographer uploads photos
router.post('/upload', protect, authorize('admin', 'organizer', 'vendor'), upload.single('file'), uploadInstantPhoto);

// Authenticated — trigger face indexing for pending/failed (or all) event photos
router.post('/event/:eventId/reindex', protect, authorize('admin', 'organizer', 'vendor'), reindexEventPhotos);

// Authenticated — retry face indexing for a single photo
router.post('/:photoId/reindex', protect, authorize('admin', 'organizer', 'vendor'), reindexSinglePhoto);

// Authenticated — delete a photo (also removes R2 object & cascaded face embeddings)
router.delete('/:photoId', protect, authorize('admin', 'organizer', 'vendor'), deleteInstantPhoto);

module.exports = router;
