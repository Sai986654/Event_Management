const engagementService = require('../services/engagementService');

const sendError = (res, err) => {
  const status = err.statusCode || err.status || 500;
  if (status >= 500) {
    console.error('[Engage]', err);
  }
  return res.status(status).json({
    message: err.message || 'Something went wrong',
    code: err.code || 'ENGAGE_ERROR',
    ...(err.extra || {}),
  });
};

// ── Public Guest Endpoints ───────────────────────────────────────────

exports.getPublicState = async (req, res) => {
  try {
    const { eventSlug } = req.params;
    const token = req.query.token || req.headers['x-engage-token'] || null;
    const data = await engagementService.getPublicState(eventSlug, token);
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.joinPlayer = async (req, res) => {
  try {
    const { eventSlug } = req.params;
    const data = await engagementService.joinOrUpdatePlayer(eventSlug, req.body, req.app.get('io'));
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.getSpotDetails = async (req, res) => {
  try {
    const { eventSlug, code } = req.params;
    const token = req.query.token || req.headers['x-engage-token'] || null;
    const data = await engagementService.getSpotDetails(eventSlug, code, token);
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.interactWithSpot = async (req, res) => {
  try {
    const { eventSlug, code } = req.params;
    const data = await engagementService.interactWithSpot(eventSlug, code, req.body, req.app.get('io'));
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.completeSideQuest = async (req, res) => {
  try {
    const { eventSlug } = req.params;
    const data = await engagementService.completeSideQuest(eventSlug, req.body?.token, req.app.get('io'));
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.toggleBingo = async (req, res) => {
  try {
    const { eventSlug } = req.params;
    const data = await engagementService.toggleBingoTile(
      eventSlug,
      req.body?.token,
      req.body?.index,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.placeBet = async (req, res) => {
  try {
    const { eventSlug, pollId } = req.params;
    const data = await engagementService.placePollBet(eventSlug, pollId, req.body, req.app.get('io'));
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.createWallPost = async (req, res) => {
  try {
    const { eventSlug } = req.params;
    const data = await engagementService.createWallPost(eventSlug, req.body, req.app.get('io'));
    res.status(201).json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.toggleWallVote = async (req, res) => {
  try {
    const { eventSlug, postId } = req.params;
    const data = await engagementService.toggleWallVote(
      eventSlug,
      postId,
      req.body?.token,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.sendReaction = async (req, res) => {
  try {
    const { eventSlug } = req.params;
    const data = await engagementService.sendLiveReaction(
      eventSlug,
      req.body?.emoji,
      req.body?.senderName,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.getWrapped = async (req, res) => {
  try {
    const { eventSlug, token } = req.params;
    const data = await engagementService.getPlayerWrapped(eventSlug, token, req.query.aiMatches);
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.getJoinQr = async (req, res) => {
  try {
    const text = String(req.query.text || '');
    if (!text || text.length > 500) return res.status(400).json({ message: 'Valid text query required' });
    const dataUrl = await engagementService.generateQrDataUrl(text);
    res.json({ dataUrl });
  } catch (err) {
    sendError(res, err);
  }
};

// ── Organizer Management Endpoints ───────────────────────────────────

exports.getManageDashboard = async (req, res) => {
  try {
    const data = await engagementService.getManageDashboard(req.params.eventId, req.user);
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.bootstrap = async (req, res) => {
  try {
    const data = await engagementService.bootstrapEngagement(
      req.params.eventId,
      req.user,
      req.body,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.updateConfig = async (req, res) => {
  try {
    const data = await engagementService.updateConfig(
      req.params.eventId,
      req.user,
      req.body,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.updateScreen = async (req, res) => {
  try {
    const data = await engagementService.updateScreenState(
      req.params.eventId,
      req.user,
      req.body,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.triggerFinale = async (req, res) => {
  try {
    const data = await engagementService.triggerFinale(
      req.params.eventId,
      req.user,
      req.body?.stage,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.moderatePost = async (req, res) => {
  try {
    const data = await engagementService.moderateWallPost(
      req.params.eventId,
      req.user,
      req.params.postId,
      req.body?.status,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.createPoll = async (req, res) => {
  try {
    const data = await engagementService.createPoll(
      req.params.eventId,
      req.user,
      req.body,
      req.app.get('io')
    );
    res.status(201).json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.updatePoll = async (req, res) => {
  try {
    const data = await engagementService.updatePollStatus(
      req.params.eventId,
      req.user,
      req.params.pollId,
      req.body,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.createSpot = async (req, res) => {
  try {
    const data = await engagementService.createOrUpdateSpot(
      req.params.eventId,
      req.user,
      null,
      req.body,
      req.app.get('io')
    );
    res.status(201).json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.updateSpot = async (req, res) => {
  try {
    const data = await engagementService.createOrUpdateSpot(
      req.params.eventId,
      req.user,
      req.params.spotId,
      req.body,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.deleteSpot = async (req, res) => {
  try {
    const data = await engagementService.deleteSpot(
      req.params.eventId,
      req.user,
      req.params.spotId,
      req.app.get('io')
    );
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};

exports.getQrPack = async (req, res) => {
  try {
    const baseUrl = req.query.baseUrl || req.headers.origin || process.env.FRONTEND_URL;
    const data = await engagementService.getQrPack(req.params.eventId, req.user, baseUrl);
    res.json(data);
  } catch (err) {
    sendError(res, err);
  }
};
