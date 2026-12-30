import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  Image,
  Input,
  Popconfirm,
  QRCode,
  Row,
  Space,
  Statistic,
  Tag,
  Tooltip,
  Upload,
  message,
} from 'antd';
import {
  CameraOutlined,
  CloudDownloadOutlined,
  DeleteOutlined,
  DownloadOutlined,
  PrinterOutlined,
  SyncOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { instantPhotoService } from '../services/instantPhotoService';
import { socketService } from '../services/socketService';
import './PhaseFlows.css';

const PAGE_SIZE = 24;

const STATUS_TAG = {
  indexed: (count) => <Tag color="green">{count} face{count === 1 ? '' : 's'}</Tag>,
  no_face: () => <Tag color="default">No face</Tag>,
  pending: () => <Tag color="processing">Indexing…</Tag>,
  failed: (err) => (
    <Tooltip title={err || 'Face indexing failed'}>
      <Tag color="red">Index failed</Tag>
    </Tooltip>
  ),
};

const PhotoBooth = () => {
  const { eventId } = useParams();
  const [event, setEvent] = useState(null);
  const [accessError, setAccessError] = useState(null);
  const [caption, setCaption] = useState('');
  const [uploadingCount, setUploadingCount] = useState(0);
  const [photos, setPhotos] = useState([]);
  const [stats, setStats] = useState({
    totalPhotos: 0,
    indexedPhotos: 0,
    pendingPhotos: 0,
    noFacePhotos: 0,
    failedPhotos: 0,
  });
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [faceMatchEnabled, setFaceMatchEnabled] = useState(true);
  const [reindexing, setReindexing] = useState(false);
  const [reindexingIds, setReindexingIds] = useState({});
  const qrContainerRef = useRef(null);

  const loadPhotos = useCallback(async (offset = 0, append = false) => {
    try {
      const res = await instantPhotoService.getManagePhotos(eventId, {
        limit: PAGE_SIZE,
        offset,
      });
      setEvent(res.event);
      setStats(res.stats || {});
      setFaceMatchEnabled(res.faceMatchEnabled !== false);
      setHasMore(Boolean(res.pagination?.hasMore));
      setAccessError(null);
      setPhotos((prev) => (append ? [...prev, ...(res.photos || [])] : res.photos || []));
    } catch (err) {
      if (err.response?.status === 403) {
        setAccessError('You do not have permission to manage photos for this event.');
      } else if (err.response?.status === 404) {
        setAccessError('Event not found.');
      } else {
        message.error(err.response?.data?.message || 'Failed to load Photo Booth');
      }
    }
  }, [eventId]);

  useEffect(() => {
    loadPhotos(0, false);
  }, [loadPhotos]);

  // Real-time face indexing status updates (auto-rejoins room on reconnect)
  useEffect(() => {
    if (!eventId) return undefined;
    const socket = socketService.connect();

    const joinRoom = () => socket.emit('join-photo-booth', eventId);
    socket.on('connect', joinRoom);
    if (socket.connected) joinRoom();

    const handleBoothUpdate = (data) => {
      if (String(data?.eventId) !== String(eventId)) return;
      setStats((prev) => ({
        ...prev,
        totalPhotos: data.totalPhotos ?? prev.totalPhotos,
        indexedPhotos: data.indexedPhotos ?? prev.indexedPhotos,
        pendingPhotos: data.pendingPhotos ?? prev.pendingPhotos,
        noFacePhotos: data.noFacePhotos ?? prev.noFacePhotos,
        failedPhotos: data.failedPhotos ?? prev.failedPhotos,
      }));
      if (data.photoId && data.faceIndexStatus) {
        setPhotos((prev) =>
          prev.map((p) =>
            p.id === data.photoId
              ? {
                  ...p,
                  faceIndexStatus: data.faceIndexStatus,
                  faceCount: data.faceCount ?? p.faceCount,
                  faceIndexError: data.faceIndexError ?? null,
                }
              : p
          )
        );
      }
      if (data.deletedPhotoId) {
        setPhotos((prev) => prev.filter((p) => p.id !== data.deletedPhotoId));
      }
    };

    socket.on('photo-booth:updated', handleBoothUpdate);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('photo-booth:updated', handleBoothUpdate);
      socket.emit('leave-photo-booth', eventId);
    };
  }, [eventId]);

  const handleUpload = async ({ file, onSuccess, onError }) => {
    setUploadingCount((c) => c + 1);
    try {
      const res = await instantPhotoService.uploadPhoto(eventId, file, caption);
      setPhotos((prev) => [res.photo, ...prev]);
      if (res.stats) setStats(res.stats);
      message.success(`Uploaded ${file.name || 'photo'} — face scan queued`);
      if (onSuccess) onSuccess(res);
    } catch (err) {
      const msg = err.response?.data?.message || `Upload failed for ${file.name || 'photo'}`;
      message.error(msg);
      if (onError) onError(err);
    } finally {
      setUploadingCount((c) => Math.max(0, c - 1));
    }
  };

  const handleDelete = async (photoId) => {
    try {
      const res = await instantPhotoService.deletePhoto(photoId);
      setPhotos((prev) => prev.filter((p) => p.id !== photoId));
      if (res.stats) setStats(res.stats);
      message.success('Photo deleted');
    } catch (err) {
      message.error(err.response?.data?.message || 'Delete failed');
    }
  };

  const handleReindexOne = async (photoId) => {
    if (reindexingIds[photoId] || !faceMatchEnabled) return;
    setReindexingIds((prev) => ({ ...prev, [photoId]: true }));
    try {
      const res = await instantPhotoService.reindexPhoto(photoId);
      const updated = res.photo;
      if (updated) {
        setPhotos((prev) => prev.map((p) => (p.id === photoId ? updated : p)));
      }
      if (res.stats) setStats(res.stats);

      if (updated?.faceIndexStatus === 'indexed') {
        message.success(`Indexed — ${updated.faceCount} face${updated.faceCount === 1 ? '' : 's'} detected`);
      } else if (updated?.faceIndexStatus === 'no_face') {
        message.info('Scan complete — no face detected in this photo');
      } else {
        message.error(updated?.faceIndexError || 'Face indexing failed');
      }
    } catch (err) {
      message.error(err.response?.data?.message || 'Face indexing failed');
    } finally {
      setReindexingIds((prev) => {
        const next = { ...prev };
        delete next[photoId];
        return next;
      });
    }
  };

  const handleReindex = async (all = false) => {
    setReindexing(true);
    try {
      const res = await instantPhotoService.reindexEventPhotos(eventId, { all, limit: 25 });
      if (res.stats) setStats(res.stats);
      await loadPhotos(0, false);
      message.success(
        `Scanned ${res.processed}: ${res.indexed} with faces, ${res.noFace} without faces, ${res.failed} failed`
      );
    } catch (err) {
      message.error(err.response?.data?.message || 'Face indexing failed');
    } finally {
      setReindexing(false);
    }
  };

  const handleDownloadQr = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas');
    if (!canvas) {
      message.warning('QR code is not ready yet');
      return;
    }
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `vedika360-event-${eventId}-photo-qr.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handlePrintQr = () => {
    const canvas = qrContainerRef.current?.querySelector('canvas');
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const win = window.open('', '_blank', 'width=520,height=640');
    if (!win) {
      message.warning('Please allow popups to print the QR code');
      return;
    }
    const title = (event?.title || 'Event').replace(/</g, '&lt;');
    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${title} — Find My Photos QR</title>
          <style>
            body { font-family: Arial, sans-serif; text-align: center; padding: 40px 24px; }
            h1 { font-size: 24px; margin-bottom: 8px; }
            p { color: #555; font-size: 15px; }
            img { width: 320px; height: 320px; margin: 20px auto; display: block; }
            .url { font-size: 12px; color: #777; word-break: break-all; }
          </style>
        </head>
        <body>
          <h1>${title}</h1>
          <p>Scan this QR code, upload a selfie, and download your photos instantly.</p>
          <img src="${dataUrl}" alt="QR Code" />
          <div class="url">${liveUrl}</div>
        </body>
      </html>
    `);
    win.document.close();
    win.focus();
    win.print();
  };

  const handleLoadMore = async () => {
    setLoadingMore(true);
    try {
      await loadPhotos(photos.length, true);
    } finally {
      setLoadingMore(false);
    }
  };

  const liveUrl = `${window.location.origin}/live-photos/${eventId}`;
  const isUploading = uploadingCount > 0;
  const unindexedCount = (stats.pendingPhotos || 0) + (stats.failedPhotos || 0);

  if (accessError) {
    return (
      <div className="phase-page">
        <Card className="phase-card" style={{ maxWidth: 520, margin: '48px auto', textAlign: 'center' }}>
          <CameraOutlined style={{ fontSize: 48, color: '#ff4d4f', marginBottom: 16 }} />
          <h2>{accessError}</h2>
        </Card>
      </div>
    );
  }

  return (
    <div className="phase-page">
      <Row gutter={[16, 16]}>
        {/* Header */}
        <Col span={24}>
          <Card className="phase-hero">
            <h1 className="phase-title">
              <CameraOutlined /> Photo Booth — {event?.title || 'Event'}
            </h1>
            <p className="phase-subtitle">
              Upload photos to cloud storage. Faces are indexed automatically so guests scan the QR,
              upload a selfie, and download only photos they appear in.
            </p>
          </Card>
        </Col>

        {!faceMatchEnabled && (
          <Col span={24}>
            <Alert
              type="warning"
              showIcon
              message="Face recognition service is not configured (FACE_SERVICE_URL missing)"
              description="Photos will still upload to cloud storage as Pending. Once the InsightFace service is running, click 'Index Pending' to scan them."
            />
          </Col>
        )}

        {/* Stats row */}
        <Col xs={12} sm={6}>
          <Card className="phase-card"><Statistic title="Total Uploaded" value={stats.totalPhotos || 0} /></Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="phase-card"><Statistic title="Face Indexed" value={stats.indexedPhotos || 0} valueStyle={{ color: '#3f8600' }} /></Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="phase-card"><Statistic title="Pending / Failed" value={unindexedCount} valueStyle={{ color: unindexedCount > 0 ? '#cf1322' : undefined }} /></Card>
        </Col>
        <Col xs={12} sm={6}>
          <Card className="phase-card"><Statistic title="No Face Detected" value={stats.noFacePhotos || 0} /></Card>
        </Col>

        {/* QR Code for the board */}
        <Col xs={24} md={8}>
          <Card className="phase-card" title="Guest Selfie QR Code" style={{ textAlign: 'center' }}>
            <div ref={qrContainerRef} style={{ display: 'inline-block' }}>
              <QRCode value={liveUrl} size={200} />
            </div>
            <p style={{ marginTop: 12, color: '#666', fontSize: 13 }}>
              Place this QR at the venue entrance, stage, or tables. Guests scan it and upload a selfie to find their photos.
            </p>
            <Space style={{ marginTop: 8 }}>
              <Button icon={<DownloadOutlined />} onClick={handleDownloadQr}>
                Download PNG
              </Button>
              <Button icon={<PrinterOutlined />} onClick={handlePrintQr}>
                Print QR
              </Button>
            </Space>
            <Input
              readOnly
              value={liveUrl}
              style={{ marginTop: 12, textAlign: 'center', fontSize: 12 }}
              onClick={(e) => {
                e.target.select();
                navigator.clipboard?.writeText(e.target.value);
                message.success('Link copied');
              }}
            />
          </Card>
        </Col>

        {/* Upload area */}
        <Col xs={24} md={16}>
          <Card
            className="phase-card"
            title="Upload Photos"
            extra={
              <Button
                icon={<SyncOutlined spin={reindexing} />}
                loading={reindexing}
                disabled={!faceMatchEnabled || unindexedCount === 0}
                onClick={() => handleReindex(false)}
              >
                Index Pending ({unindexedCount})
              </Button>
            }
          >
            <Space direction="vertical" style={{ width: '100%' }} size={12}>
              <Input
                placeholder="Optional caption for uploaded photos (e.g. Reception Stage)"
                value={caption}
                maxLength={500}
                onChange={(e) => setCaption(e.target.value)}
              />

              <Upload
                accept="image/*,.heic,.heif,.webp"
                multiple
                showUploadList={false}
                customRequest={handleUpload}
              >
                <Button
                  type="primary"
                  icon={<UploadOutlined />}
                  loading={isUploading}
                  size="large"
                  block
                  style={{ height: 54, fontSize: 16, borderRadius: 12 }}
                >
                  {isUploading ? `Uploading (${uploadingCount})...` : 'Upload Photo(s)'}
                </Button>
              </Upload>

              <Upload
                accept="image/*"
                capture="environment"
                showUploadList={false}
                customRequest={handleUpload}
              >
                <Button
                  icon={<CameraOutlined />}
                  block
                  style={{ height: 46, borderRadius: 12 }}
                >
                  Take Photo with Camera
                </Button>
              </Upload>
            </Space>

            <h4 style={{ marginTop: 24, marginBottom: 12 }}>
              Event Gallery ({photos.length} of {stats.totalPhotos || photos.length})
            </h4>

            {photos.length === 0 ? (
              <p style={{ color: '#999' }}>No photos uploaded yet.</p>
            ) : (
              <Image.PreviewGroup>
                <Row gutter={[10, 10]}>
                  {photos.map((p, idx) => {
                    const renderStatus = STATUS_TAG[p.faceIndexStatus] || STATUS_TAG.pending;
                    return (
                      <Col xs={12} sm={8} lg={6} key={p.id}>
                        <Card
                          size="small"
                          bodyStyle={{ padding: 6 }}
                          cover={
                            <Image
                              src={p.url}
                              alt={p.caption || 'Uploaded'}
                              style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' }}
                            />
                          }
                          actions={[
                            <Tooltip
                              key="retry"
                              title={
                                !faceMatchEnabled
                                  ? 'Face service not configured'
                                  : p.faceIndexStatus === 'pending' || p.faceIndexStatus === 'failed'
                                    ? 'Retry face index'
                                    : 'Re-scan faces'
                              }
                            >
                              <SyncOutlined
                                spin={Boolean(reindexingIds[p.id])}
                                onClick={() => handleReindexOne(p.id)}
                                style={{
                                  color: !faceMatchEnabled
                                    ? '#ccc'
                                    : p.faceIndexStatus === 'failed'
                                      ? '#cf1322'
                                      : '#1677ff',
                                  cursor: !faceMatchEnabled || reindexingIds[p.id] ? 'not-allowed' : 'pointer',
                                }}
                              />
                            </Tooltip>,
                            <Tooltip title="Download" key="dl">
                              <CloudDownloadOutlined
                                onClick={() =>
                                  instantPhotoService
                                    .downloadPhoto(p, idx)
                                    .catch((e) => message.error(e.message || 'Download failed'))
                                }
                              />
                            </Tooltip>,
                            <Popconfirm
                              key="del"
                              title="Delete this photo?"
                              description="Removes it from cloud storage and face index."
                              okText="Delete"
                              okButtonProps={{ danger: true }}
                              onConfirm={() => handleDelete(p.id)}
                            >
                              <DeleteOutlined style={{ color: '#ff4d4f' }} />
                            </Popconfirm>,
                          ]}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            {renderStatus(
                              p.faceIndexStatus === 'failed' ? p.faceIndexError : p.faceCount || 0
                            )}
                          </div>
                          {p.caption && (
                            <div
                              style={{
                                marginTop: 4,
                                fontSize: 11,
                                color: '#666',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                              title={p.caption}
                            >
                              {p.caption}
                            </div>
                          )}
                        </Card>
                      </Col>
                    );
                  })}
                </Row>
              </Image.PreviewGroup>
            )}

            {hasMore && (
              <div style={{ textAlign: 'center', marginTop: 16 }}>
                <Button onClick={handleLoadMore} loading={loadingMore}>
                  Load More Photos
                </Button>
              </div>
            )}
          </Card>
        </Col>
      </Row>
    </div>
  );
};

export default PhotoBooth;
