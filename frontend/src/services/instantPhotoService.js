import api from './api';

const API_BASE = (process.env.REACT_APP_API_URL || 'https://event-management-9i4d.onrender.com/api')
  .replace(/\/+$/, '');
const API_ORIGIN = API_BASE.replace(/\/api$/, '');

const resolveDownloadUrl = (downloadUrl) => {
  if (!downloadUrl) return '';
  if (/^https?:\/\//i.test(downloadUrl)) return downloadUrl;
  return `${API_ORIGIN}${downloadUrl.startsWith('/') ? '' : '/'}${downloadUrl}`;
};

export const instantPhotoService = {
  // Public — event title + photo/indexing counts (NO raw photo URLs exposed)
  getPublicSummary: async (eventId) => {
    const response = await api.get(`instant-photos/event/${eventId}/summary`);
    return response.data;
  },

  // Public — guest uploads/captures a selfie to scan cloud-indexed event photos
  findMyPhotos: async (eventId, selfieFile) => {
    const formData = new FormData();
    formData.append('file', selfieFile);
    const response = await api.post(`instant-photos/match/${eventId}`, formData, {
      timeout: 60000,
    });
    return response.data;
  },

  // Auth — photographer/organizer Photo Booth list + stats
  getManagePhotos: async (eventId, { limit = 24, offset = 0 } = {}) => {
    const response = await api.get(`instant-photos/manage/${eventId}`, {
      params: { limit, offset },
    });
    return response.data;
  },

  // Auth — photographer uploads a photo (triggers async InsightFace indexing)
  uploadPhoto: async (eventId, file, caption = '') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('eventId', eventId);
    if (caption && caption.trim()) formData.append('caption', caption.trim());
    const response = await api.post('instant-photos/upload', formData, {
      timeout: 60000,
    });
    return response.data;
  },

  // Auth — delete an instant photo (removes R2 object + face embeddings)
  deletePhoto: async (photoId) => {
    const response = await api.delete(`instant-photos/${photoId}`);
    return response.data;
  },

  // Auth — re-index pending/failed (or all) photos from cloud storage
  reindexEventPhotos: async (eventId, { all = false, limit = 25 } = {}) => {
    const response = await api.post(
      `instant-photos/event/${eventId}/reindex`,
      { all, limit },
      { timeout: 120000 }
    );
    return response.data;
  },

  // Auth — retry face indexing for a single photo
  reindexPhoto: async (photoId) => {
    const response = await api.post(
      `instant-photos/${photoId}/reindex`,
      {},
      { timeout: 120000 }
    );
    return response.data;
  },

  // Real attachment download via signed backend proxy (works cross-origin!)
  downloadPhoto: async (photo, fallbackIndex = 0) => {
    const targetUrl = resolveDownloadUrl(photo?.downloadUrl) || photo?.url;
    if (!targetUrl) throw new Error('Download URL unavailable');

    const response = await fetch(targetUrl);
    if (!response.ok) {
      let errMsg = 'Download failed. Please scan your selfie again.';
      try {
        const data = await response.json();
        if (data?.message) errMsg = data.message;
      } catch (_) {
        // ignore parse errors
      }
      throw new Error(errMsg);
    }

    const blob = await response.blob();
    const disposition = response.headers.get('content-disposition') || '';
    const match = disposition.match(/filename="?([^"]+)"?/i);
    const filename = match?.[1] || `vedika360-photo-${photo?.id || fallbackIndex + 1}.jpg`;

    const blobUrl = window.URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => window.URL.revokeObjectURL(blobUrl), 1000);
  },

  resolveDownloadUrl,
};
