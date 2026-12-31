import api from './api';

const tokenKey = (eventSlug) => `vedika_engage_token_${eventSlug}`;

export const engageStorage = {
  getToken: (eventSlug) => {
    try {
      return localStorage.getItem(tokenKey(eventSlug)) || null;
    } catch {
      return null;
    }
  },
  setToken: (eventSlug, token) => {
    try {
      if (token) localStorage.setItem(tokenKey(eventSlug), token);
    } catch {
      // ignore storage quota errors
    }
  },
};

export const engagementService = {
  // Public guest endpoints
  getPublicState: async (eventSlug, token) => {
    const res = await api.get(`engage/public/${encodeURIComponent(eventSlug)}/state`, {
      params: token ? { token } : undefined,
    });
    return res.data;
  },
  join: async (eventSlug, payload) => {
    const res = await api.post(`engage/public/${encodeURIComponent(eventSlug)}/join`, payload);
    return res.data;
  },
  getSpot: async (eventSlug, code, token) => {
    const res = await api.get(
      `engage/public/${encodeURIComponent(eventSlug)}/spot/${encodeURIComponent(code)}`,
      { params: token ? { token } : undefined }
    );
    return res.data;
  },
  interactSpot: async (eventSlug, code, payload) => {
    const res = await api.post(
      `engage/public/${encodeURIComponent(eventSlug)}/spot/${encodeURIComponent(code)}/interact`,
      payload
    );
    return res.data;
  },
  completeSideQuest: async (eventSlug, token) => {
    const res = await api.post(`engage/public/${encodeURIComponent(eventSlug)}/side-quest/complete`, { token });
    return res.data;
  },
  toggleBingo: async (eventSlug, token, index) => {
    const res = await api.post(`engage/public/${encodeURIComponent(eventSlug)}/bingo/toggle`, { token, index });
    return res.data;
  },
  placeBet: async (eventSlug, pollId, payload) => {
    const res = await api.post(
      `engage/public/${encodeURIComponent(eventSlug)}/polls/${pollId}/bet`,
      payload
    );
    return res.data;
  },
  createWallPost: async (eventSlug, payload) => {
    const res = await api.post(`engage/public/${encodeURIComponent(eventSlug)}/wall`, payload);
    return res.data;
  },
  toggleWallVote: async (eventSlug, postId, token) => {
    const res = await api.post(`engage/public/${encodeURIComponent(eventSlug)}/wall/${postId}/vote`, { token });
    return res.data;
  },
  sendReaction: async (eventSlug, emoji, senderName) => {
    const res = await api.post(`engage/public/${encodeURIComponent(eventSlug)}/react`, { emoji, senderName });
    return res.data;
  },
  getWrapped: async (eventSlug, token, aiMatches) => {
    const res = await api.get(
      `engage/public/${encodeURIComponent(eventSlug)}/wrapped/${encodeURIComponent(token)}`,
      { params: aiMatches != null ? { aiMatches } : undefined }
    );
    return res.data;
  },
  getQrImage: async (text) => {
    const res = await api.get('engage/qr-image', { params: { text } });
    return res.data?.dataUrl;
  },

  // Organizer / admin endpoints
  getManageDashboard: async (eventId) => {
    const res = await api.get(`engage/manage/${eventId}`);
    return res.data;
  },
  bootstrap: async (eventId, payload) => {
    const res = await api.post(`engage/manage/${eventId}/bootstrap`, payload);
    return res.data;
  },
  updateConfig: async (eventId, payload) => {
    const res = await api.put(`engage/manage/${eventId}/config`, payload);
    return res.data;
  },
  updateScreen: async (eventId, payload) => {
    const res = await api.patch(`engage/manage/${eventId}/screen`, payload);
    return res.data;
  },
  triggerFinale: async (eventId, stage) => {
    const res = await api.post(`engage/manage/${eventId}/finale`, { stage });
    return res.data;
  },
  moderatePost: async (eventId, postId, status) => {
    const res = await api.patch(`engage/manage/${eventId}/wall/${postId}/moderate`, { status });
    return res.data;
  },
  createPoll: async (eventId, payload) => {
    const res = await api.post(`engage/manage/${eventId}/polls`, payload);
    return res.data;
  },
  updatePoll: async (eventId, pollId, payload) => {
    const res = await api.patch(`engage/manage/${eventId}/polls/${pollId}`, payload);
    return res.data;
  },
  createSpot: async (eventId, payload) => {
    const res = await api.post(`engage/manage/${eventId}/spots`, payload);
    return res.data;
  },
  updateSpot: async (eventId, spotId, payload) => {
    const res = await api.put(`engage/manage/${eventId}/spots/${spotId}`, payload);
    return res.data;
  },
  deleteSpot: async (eventId, spotId) => {
    const res = await api.delete(`engage/manage/${eventId}/spots/${spotId}`);
    return res.data;
  },
  getQrPack: async (eventId, baseUrl) => {
    const res = await api.get(`engage/manage/${eventId}/qr-pack`, {
      params: baseUrl ? { baseUrl } : undefined,
    });
    return res.data;
  },
};
