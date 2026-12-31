import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Col,
  Empty,
  Image,
  Row,
  Space,
  Spin,
  Tag,
  Upload,
  message,
} from 'antd';
import {
  CameraOutlined,
  CloudDownloadOutlined,
  LockOutlined,
  ReloadOutlined,
  ScanOutlined,
  UploadOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { instantPhotoService } from '../services/instantPhotoService';
import { socketService } from '../services/socketService';
import './PhaseFlows.css';

const pageShellStyle = {
  minHeight: '100vh',
  background: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)',
  padding: '24px 16px 48px',
};

const GuestPhotoFinder = () => {
  const { eventId } = useParams();
  const [loading, setLoading] = useState(true);
  const [event, setEvent] = useState(null);
  const [stats, setStats] = useState({
    totalPhotos: 0,
    indexedPhotos: 0,
    pendingPhotos: 0,
    noFacePhotos: 0,
    failedPhotos: 0,
  });
  const [faceMatchEnabled, setFaceMatchEnabled] = useState(true);
  const [error, setError] = useState(null);

  // Guest selfie & scan state
  const [selfieFile, setSelfieFile] = useState(null);
  const [selfiePreview, setSelfiePreview] = useState(null);
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState(null);
  const [hasScanned, setHasScanned] = useState(false);
  const [matches, setMatches] = useState([]);
  const [selfieFaceCount, setSelfieFaceCount] = useState(0);
  const [downloadingId, setDownloadingId] = useState(null);
  const [downloadingAll, setDownloadingAll] = useState(false);

  const selfiePreviewRef = useRef(null);

  useEffect(() => {
    selfiePreviewRef.current = selfiePreview;
  }, [selfiePreview]);

  useEffect(() => () => {
    if (selfiePreviewRef.current) {
      URL.revokeObjectURL(selfiePreviewRef.current);
    }
  }, []);

  const loadSummary = useCallback(async () => {
    try {
      const res = await instantPhotoService.getPublicSummary(eventId);
      setEvent(res.event);
      setStats(res.stats || {});
      setFaceMatchEnabled(res.faceMatchEnabled !== false);
      setError(null);
    } catch (err) {
      if (err.response?.status === 404) setError('Event not found.');
      else if (err.response?.status === 400) setError('Invalid event link.');
      else setError('Could not load event details. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [eventId]);

  useEffect(() => {
    loadSummary();
  }, [loadSummary]);

  // Real-time photo count updates (auto-rejoins room on reconnect; no raw photos pushed)
  useEffect(() => {
    if (!eventId) return undefined;
    const socket = socketService.connect();

    const joinRoom = () => socket.emit('join-live-photos', eventId);
    socket.on('connect', joinRoom);
    if (socket.connected) joinRoom();

    const handleStatsUpdate = (data) => {
      if (String(data?.eventId) !== String(eventId)) return;
      setStats((prev) => ({
        ...prev,
        totalPhotos: data.totalPhotos ?? prev.totalPhotos,
        indexedPhotos: data.indexedPhotos ?? prev.indexedPhotos,
        pendingPhotos: data.pendingPhotos ?? prev.pendingPhotos,
        noFacePhotos: data.noFacePhotos ?? prev.noFacePhotos,
        failedPhotos: data.failedPhotos ?? prev.failedPhotos,
      }));
    };

    socket.on('live-photos:updated', handleStatsUpdate);

    return () => {
      socket.off('connect', joinRoom);
      socket.off('live-photos:updated', handleStatsUpdate);
      socket.emit('leave-live-photos', eventId);
    };
  }, [eventId]);

  const runFaceScan = useCallback(async (file) => {
    if (!file) return;
    setScanning(true);
    setScanError(null);
    setHasScanned(false);

    try {
      const res = await instantPhotoService.findMyPhotos(eventId, file);
      setMatches(res.matches || []);
      setSelfieFaceCount(res.selfieFaceCount || 0);
      if (res.stats) setStats(res.stats);
      setHasScanned(true);
      if ((res.matches || []).length > 0) {
        try {
          localStorage.setItem(`vedika_ai_matches_${eventId}`, String(res.matches.length));
        } catch {
          // ignore storage errors
        }
        message.success(`Found ${res.matches.length} photo(s) with you!`);
      }
    } catch (err) {
      const msg =
        err.response?.data?.message ||
        'Could not scan your selfie right now. Please try again.';
      setScanError(msg);
      setMatches([]);
    } finally {
      setScanning(false);
    }
  }, [eventId]);

  const handleSelectSelfie = (file) => {
    if (selfiePreview) URL.revokeObjectURL(selfiePreview);
    const previewUrl = URL.createObjectURL(file);
    setSelfieFile(file);
    setSelfiePreview(previewUrl);
    runFaceScan(file);
    return false; // Prevent antd auto-upload
  };

  const handleReset = () => {
    if (selfiePreview) URL.revokeObjectURL(selfiePreview);
    setSelfieFile(null);
    setSelfiePreview(null);
    setMatches([]);
    setScanError(null);
    setHasScanned(false);
    setSelfieFaceCount(0);
  };

  const handleDownloadOne = async (photo, idx) => {
    setDownloadingId(photo.id);
    try {
      await instantPhotoService.downloadPhoto(photo, idx);
    } catch (err) {
      message.error(err.message || 'Download failed');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadAll = async () => {
    if (matches.length === 0) return;
    setDownloadingAll(true);
    let failed = 0;
    for (let i = 0; i < matches.length; i += 1) {
      try {
        await instantPhotoService.downloadPhoto(matches[i], i);
        // Small gap so browsers don't suppress consecutive downloads
        // eslint-disable-next-line no-await-in-loop
        await new Promise((r) => setTimeout(r, 250));
      } catch (_) {
        failed += 1;
      }
    }
    setDownloadingAll(false);
    if (failed === 0) message.success(`Downloaded ${matches.length} photo(s)`);
    else message.warning(`Downloaded ${matches.length - failed} of ${matches.length} photo(s)`);
  };

  if (loading) {
    return (
      <div style={{ ...pageShellStyle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ ...pageShellStyle, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Card style={{ maxWidth: 420, width: '100%', textAlign: 'center', borderRadius: 16 }}>
          <CameraOutlined style={{ fontSize: 48, color: '#999', marginBottom: 16 }} />
          <h2>{error}</h2>
          <Button type="primary" onClick={loadSummary} style={{ marginTop: 8 }}>
            Retry
          </Button>
        </Card>
      </div>
    );
  }

  return (
    <div style={pageShellStyle}>
      <div style={{ maxWidth: 720, margin: '0 auto' }}>
        {/* Header */}
        <Card style={{ borderRadius: 16, marginBottom: 16, textAlign: 'center', background: 'rgba(255,255,255,0.97)' }}>
          <CameraOutlined style={{ fontSize: 36, color: '#764ba2', marginBottom: 8 }} />
          <h1 style={{ margin: '0 0 4px', fontSize: 22 }}>
            {event?.title || 'Event'} — Find My Photos
          </h1>
          {event?.venue && <p style={{ margin: 0, color: '#777', fontSize: 13 }}>{event.venue}</p>}
          <Space wrap style={{ marginTop: 10 }}>
            <Tag icon={<WifiOutlined />} color="green">
              {stats.totalPhotos || 0} event photo{stats.totalPhotos === 1 ? '' : 's'}
            </Tag>
            <Tag icon={<LockOutlined />} color="purple">
              Private Selfie Match
            </Tag>
          </Space>
        </Card>

        {/* Service notice */}
        {!faceMatchEnabled && (
          <Alert
            type="warning"
            showIcon
            style={{ borderRadius: 12, marginBottom: 16 }}
            message="Face matching service is currently offline"
            description="Please ask the event organizer to enable the face recognition service."
          />
        )}

        {/* Selfie upload / capture card */}
        <Card style={{ borderRadius: 16, marginBottom: 16, textAlign: 'center' }}>
          <h2 style={{ fontSize: 18, marginBottom: 6 }}>Upload a selfie to get your photos</h2>
          <p style={{ color: '#666', fontSize: 13, marginBottom: 18 }}>
            We scan the event&apos;s cloud gallery and show <strong>only the photos you appear in</strong>.
            Your selfie is never saved.
          </p>

          {selfiePreview && (
            <div style={{ marginBottom: 16 }}>
              <img
                src={selfiePreview}
                alt="Your selfie"
                style={{
                  width: 128,
                  height: 128,
                  objectFit: 'cover',
                  borderRadius: '50%',
                  border: '4px solid #764ba2',
                  boxShadow: '0 6px 18px rgba(118,75,162,0.25)',
                }}
              />
            </div>
          )}

          <Space direction="vertical" size={12} style={{ width: '100%', maxWidth: 360 }}>
            <Upload
              accept="image/*"
              capture="user"
              showUploadList={false}
              beforeUpload={handleSelectSelfie}
              disabled={scanning || !faceMatchEnabled}
            >
              <Button
                type="primary"
                size="large"
                block
                icon={<CameraOutlined />}
                disabled={scanning || !faceMatchEnabled}
                style={{ height: 50, borderRadius: 12, fontSize: 15, background: '#764ba2', borderColor: '#764ba2' }}
              >
                Take a Selfie
              </Button>
            </Upload>

            <Upload
              accept="image/*"
              showUploadList={false}
              beforeUpload={handleSelectSelfie}
              disabled={scanning || !faceMatchEnabled}
            >
              <Button
                size="large"
                block
                icon={<UploadOutlined />}
                disabled={scanning || !faceMatchEnabled}
                style={{ height: 46, borderRadius: 12 }}
              >
                Upload a Photo
              </Button>
            </Upload>

            {selfieFile && !scanning && (
              <Space>
                <Button icon={<ReloadOutlined />} onClick={() => runFaceScan(selfieFile)}>
                  Scan Again
                </Button>
                <Button type="text" onClick={handleReset}>
                  Use Another Selfie
                </Button>
              </Space>
            )}
          </Space>

          {scanning && (
            <div style={{ marginTop: 20 }}>
              <Spin size="large" />
              <p style={{ color: '#666', marginTop: 10 }}>
                <ScanOutlined /> Scanning cloud gallery for your photos...
              </p>
            </div>
          )}

          {scanError && (
            <Alert
              type="error"
              showIcon
              message={scanError}
              style={{ marginTop: 16, textAlign: 'left', borderRadius: 10 }}
            />
          )}
        </Card>

        {/* Pending indexing banner */}
        {hasScanned && (stats.pendingPhotos > 0 || stats.failedPhotos > 0) && (
          <Alert
            type="info"
            showIcon
            style={{ borderRadius: 12, marginBottom: 16 }}
            message={`${stats.pendingPhotos + stats.failedPhotos} photo(s) are still being indexed`}
            description="More photos may appear shortly — tap Scan Again in a moment."
          />
        )}

        {hasScanned && selfieFaceCount > 1 && (
          <Alert
            type="info"
            showIcon
            style={{ borderRadius: 12, marginBottom: 16 }}
            message={`Detected ${selfieFaceCount} faces in your selfie`}
            description="Matched using the largest/primary face. For best results, upload a solo selfie."
          />
        )}

        {/* Matched results */}
        {hasScanned && !scanning && (
          <Card
            style={{ borderRadius: 16 }}
            title={`Your Photos (${matches.length})`}
            extra={
              matches.length > 1 ? (
                <Button
                  type="primary"
                  icon={<CloudDownloadOutlined />}
                  loading={downloadingAll}
                  onClick={handleDownloadAll}
                  style={{ borderRadius: 8 }}
                >
                  Download All
                </Button>
              ) : null
            }
          >
            {matches.length === 0 ? (
              <Empty
                image={<CameraOutlined style={{ fontSize: 56, color: '#ccc' }} />}
                description={
                  <div>
                    <p style={{ fontSize: 15, color: '#555', marginBottom: 4 }}>
                      {stats.totalPhotos === 0
                        ? 'No event photos uploaded yet.'
                        : 'No matching photos found yet.'}
                    </p>
                    <p style={{ color: '#888', fontSize: 13 }}>
                      {stats.totalPhotos === 0
                        ? 'Check back once the photographer starts uploading.'
                        : 'Try a clearer, front-facing selfie in good lighting or scan again after more photos are uploaded.'}
                    </p>
                  </div>
                }
              />
            ) : (
              <Image.PreviewGroup>
                <Row gutter={[12, 12]}>
                  {matches.map((photo, idx) => (
                    <Col xs={12} sm={8} key={photo.id}>
                      <Card
                        hoverable
                        style={{ borderRadius: 12, overflow: 'hidden' }}
                        bodyStyle={{ padding: 8 }}
                        cover={
                          <div style={{ position: 'relative' }}>
                            <Image
                              src={photo.url}
                              alt={photo.caption || `Matched photo ${idx + 1}`}
                              style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', display: 'block' }}
                            />
                            {typeof photo.matchScore === 'number' && (
                              <Tag
                                color="green"
                                style={{ position: 'absolute', top: 8, left: 8, margin: 0 }}
                              >
                                {photo.matchScore}% match
                              </Tag>
                            )}
                          </div>
                        }
                      >
                        {photo.caption && (
                          <div
                            style={{
                              fontSize: 12,
                              color: '#666',
                              marginBottom: 6,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {photo.caption}
                          </div>
                        )}
                        <Button
                          type="primary"
                          icon={<CloudDownloadOutlined />}
                          size="small"
                          block
                          loading={downloadingId === photo.id}
                          onClick={() => handleDownloadOne(photo, idx)}
                        >
                          Download
                        </Button>
                      </Card>
                    </Col>
                  ))}
                </Row>
              </Image.PreviewGroup>
            )}
          </Card>
        )}
      </div>
    </div>
  );
};

export default GuestPhotoFinder;
