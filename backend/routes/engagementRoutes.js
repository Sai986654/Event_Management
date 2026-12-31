const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const { slidingWindowRateLimiter } = require('../middleware/rateLimiter');
const ctrl = require('../controllers/engagementController');

const engagePublicLimiter = slidingWindowRateLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyPrefix: 'ratelimit:engage',
  message: 'Whoa, speedy taps! Please wait a moment and try again.',
});

// ── Public guest endpoints (zero login friction) ──
router.get('/qr-image', engagePublicLimiter, ctrl.getJoinQr);
router.get('/public/:eventSlug/state', engagePublicLimiter, ctrl.getPublicState);
router.post('/public/:eventSlug/join', engagePublicLimiter, ctrl.joinPlayer);
router.get('/public/:eventSlug/spot/:code', engagePublicLimiter, ctrl.getSpotDetails);
router.post('/public/:eventSlug/spot/:code/interact', engagePublicLimiter, ctrl.interactWithSpot);
router.post('/public/:eventSlug/side-quest/complete', engagePublicLimiter, ctrl.completeSideQuest);
router.post('/public/:eventSlug/bingo/toggle', engagePublicLimiter, ctrl.toggleBingo);
router.post('/public/:eventSlug/polls/:pollId/bet', engagePublicLimiter, ctrl.placeBet);
router.post('/public/:eventSlug/wall', engagePublicLimiter, ctrl.createWallPost);
router.post('/public/:eventSlug/wall/:postId/vote', engagePublicLimiter, ctrl.toggleWallVote);
router.post('/public/:eventSlug/react', engagePublicLimiter, ctrl.sendReaction);
router.get('/public/:eventSlug/wrapped/:token', engagePublicLimiter, ctrl.getWrapped);

// ── Organizer / admin management endpoints ──
router.get('/manage/:eventId', protect, authorize('admin', 'organizer'), ctrl.getManageDashboard);
router.post('/manage/:eventId/bootstrap', protect, authorize('admin', 'organizer'), ctrl.bootstrap);
router.put('/manage/:eventId/config', protect, authorize('admin', 'organizer'), ctrl.updateConfig);
router.patch('/manage/:eventId/screen', protect, authorize('admin', 'organizer'), ctrl.updateScreen);
router.post('/manage/:eventId/finale', protect, authorize('admin', 'organizer'), ctrl.triggerFinale);
router.patch('/manage/:eventId/wall/:postId/moderate', protect, authorize('admin', 'organizer'), ctrl.moderatePost);
router.post('/manage/:eventId/polls', protect, authorize('admin', 'organizer'), ctrl.createPoll);
router.patch('/manage/:eventId/polls/:pollId', protect, authorize('admin', 'organizer'), ctrl.updatePoll);
router.post('/manage/:eventId/spots', protect, authorize('admin', 'organizer'), ctrl.createSpot);
router.put('/manage/:eventId/spots/:spotId', protect, authorize('admin', 'organizer'), ctrl.updateSpot);
router.delete('/manage/:eventId/spots/:spotId', protect, authorize('admin', 'organizer'), ctrl.deleteSpot);
router.get('/manage/:eventId/qr-pack', protect, authorize('admin', 'organizer'), ctrl.getQrPack);

module.exports = router;
