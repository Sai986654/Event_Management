import React, { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { Spin, message } from 'antd';
import { engagementService, engageStorage } from '../services/engagementService';
import { fireConfetti, formatElapsed } from '../utils/engageHelpers';
import './EngageHubPage.css';

const EngageQrSpotPage = () => {
  const { eventSlug, code } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [quickName, setQuickName] = useState('');
  const [selectedChoice, setSelectedChoice] = useState('');
  const [rating, setRating] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);
  const [blockedError, setBlockedError] = useState(null);

  const loadSpot = useCallback(async () => {
    try {
      const token = engageStorage.getToken(eventSlug);
      const res = await engagementService.getSpot(eventSlug, code, token);
      setData(res);
      if (res.myScan) {
        if (res.myScan.choice) setSelectedChoice(res.myScan.choice);
        if (res.myScan.rating) setRating(res.myScan.rating);
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'QR code not found');
    } finally {
      setLoading(false);
    }
  }, [eventSlug, code]);

  useEffect(() => {
    loadSpot();
  }, [loadSpot]);

  const ensurePlayerToken = async () => {
    let token = engageStorage.getToken(eventSlug);
    if (token && data?.player) return token;
    if (!quickName.trim()) {
      message.warning('Drop your name first to claim points!');
      return null;
    }
    const joined = await engagementService.join(eventSlug, {
      token,
      displayName: quickName.trim(),
      squad: 'Friends',
    });
    engageStorage.setToken(eventSlug, joined.token);
    return joined.token;
  };

  const handleHuntCheckIn = async () => {
    setSubmitting(true);
    setBlockedError(null);
    try {
      const token = await ensurePlayerToken();
      if (!token) {
        setSubmitting(false);
        return;
      }
      const res = await engagementService.interactSpot(eventSlug, code, { token });
      setResult(res);
      if (res.status === 'hunt_completed' || res.status === 'checkpoint_cleared') {
        fireConfetti(res.status === 'hunt_completed' ? 2800 : 1200);
      }
      loadSpot();
    } catch (err) {
      const msg = err?.response?.data?.message || 'Could not verify checkpoint';
      if (err?.response?.status === 403) {
        setBlockedError(msg);
      } else {
        message.error(msg);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTrapSubmit = async (choiceOverride = null, ratingOverride = null) => {
    setSubmitting(true);
    try {
      const token = await ensurePlayerToken();
      if (!token) {
        setSubmitting(false);
        return;
      }
      const finalChoice = choiceOverride !== null ? choiceOverride : selectedChoice;
      const finalRating = ratingOverride !== null ? ratingOverride : rating;
      const res = await engagementService.interactSpot(eventSlug, code, {
        token,
        choice: finalChoice || null,
        rating: finalRating > 0 ? finalRating : null,
      });
      setSelectedChoice(finalChoice);
      setRating(finalRating);
      setResult(res);
      if (res.pointsAwarded > 0) fireConfetti(1000);
      loadSpot();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Could not save vote');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="engage-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!data?.spot) {
    return (
      <div className="engage-shell">
        <div className="engage-container">
          <div className="engage-card">
            <h2 className="engage-title">QR Code Invalid</h2>
            <p className="engage-subtitle">This QR spot might be paused or mistyped.</p>
            <Link to={`/public/${eventSlug}/play`}>
              <button type="button" className="engage-btn engage-btn-primary" style={{ marginTop: 12 }}>
                Back to Live Hub
              </button>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const { spot, stats, player } = data;
  const isHunt = spot.kind === 'hunt';
  const totalVotes = Object.values(stats.choiceCounts || {}).reduce((a, b) => a + b, 0);

  return (
    <div className="engage-shell">
      <div className="engage-container">
        <div className="engage-header">
          <span className="engage-brand-pill">
            {isHunt ? `TREASURE HUNT #${spot.stepOrder}/${spot.totalHuntSteps}` : 'MEME TRAP QR'}
          </span>
          <Link to={`/public/${eventSlug}/play`} style={{ textDecoration: 'none' }}>
            <span className="engage-chip">← Hub</span>
          </Link>
        </div>

        {/* Meme Card */}
        <div className="engage-card engage-card-gold" style={{ textAlign: 'center' }}>
          {spot.memeImageUrl ? (
            <img
              src={spot.memeImageUrl}
              alt={spot.title}
              style={{ width: '100%', maxHeight: 260, objectFit: 'cover', borderRadius: 14, marginBottom: 12 }}
            />
          ) : (
            <div style={{ fontSize: 64, lineHeight: 1.1, marginBottom: 8 }}>{spot.memeEmoji || '🎭'}</div>
          )}
          <div className="mono-tag" style={{ display: 'inline-block', marginBottom: 8 }}>
            CODE: {spot.code} • +{spot.pointsReward} AURA PTS
          </div>
          <h1 className="engage-title">{spot.title}</h1>
          {spot.memeTagline ? (
            <p style={{ color: '#fef3c7', fontSize: 15, fontWeight: 600, lineHeight: 1.45, margin: '8px 0 0' }}>
              &ldquo;{spot.memeTagline}&rdquo;
            </p>
          ) : null}
        </div>

        {/* Quick name input if guest scanned a venue QR before visiting /play */}
        {!player ? (
          <div className="engage-card">
            <label className="engage-label">Quick Check-In (No Signup!)</label>
            <input
              className="engage-input"
              placeholder="Enter your name to unlock points..."
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              maxLength={40}
            />
          </div>
        ) : null}

        {/* ── HUNT CHECKPOINT FLOW ── */}
        {isHunt ? (
          <div className="engage-card">
            {blockedError ? (
              <div className="engage-alert-banner" style={{ borderColor: '#f43f5e', color: '#fecdd3' }}>
                🚫 {blockedError}
              </div>
            ) : null}

            {result?.clueText || spot.clueText ? (
              <div
                style={{
                  background: 'rgba(52, 211, 153, 0.12)',
                  border: '1px solid rgba(52, 211, 153, 0.45)',
                  borderRadius: 14,
                  padding: 14,
                  marginBottom: 12,
                }}
              >
                <div className="mono-tag" style={{ color: '#6ee7b7', marginBottom: 6 }}>
                  {result?.huntCompleted ? '🏆 MISSION COMPLETE!' : '🔓 NEXT CLUE UNLOCKED'}
                </div>
                <p style={{ margin: 0, color: '#fff', fontSize: 15, lineHeight: 1.5, fontWeight: 600 }}>
                  {result?.clueText || spot.clueText}
                </p>
                {result?.elapsedMs ? (
                  <div style={{ marginTop: 8, fontSize: 12, color: '#fde68a' }}>
                    Elapsed time: {formatElapsed(result.elapsedMs)}
                  </div>
                ) : null}
              </div>
            ) : (
              <button
                type="button"
                className="engage-btn engage-btn-primary"
                onClick={handleHuntCheckIn}
                disabled={submitting}
              >
                {submitting
                  ? 'Verifying Checkpoint...'
                  : spot.stepOrder === 1
                  ? '🚀 Start Timer & Unlock Clue #2'
                  : `Unlock Checkpoint #${spot.stepOrder}`}
              </button>
            )}

            <Link to={`/public/${eventSlug}/play`} style={{ textDecoration: 'none' }}>
              <button type="button" className="engage-btn engage-btn-ghost" style={{ width: '100%', marginTop: 10 }}>
                Check Live Leaderboard →
              </button>
            </Link>
          </div>
        ) : (
          /* ── MEME TRAP: 5-STAR RATING + 1-TAP MICRO-POLL ── */
          <div className="engage-card">
            {spot.hasRating ? (
              <div style={{ marginBottom: 16, textAlign: 'center' }}>
                <div className="mono-tag" style={{ marginBottom: 6 }}>
                  LIVE RATING {stats.avgRating ? `• ${stats.avgRating}★ (${stats.ratingCount})` : ''}
                </div>
                <div>
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button
                      key={star}
                      type="button"
                      className="star-btn"
                      onClick={() => {
                        setRating(star);
                        if (player) handleTrapSubmit(selectedChoice, star);
                      }}
                    >
                      {star <= rating ? '⭐' : '☆'}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {spot.pollQuestion ? (
              <>
                <div className="mono-tag" style={{ marginBottom: 6 }}>1-TAP MICRO POLL</div>
                <h3 style={{ margin: '0 0 10px', color: '#fff', fontSize: 16 }}>{spot.pollQuestion}</h3>
                {(spot.pollOptions || []).map((opt) => {
                  const cnt = stats.choiceCounts?.[opt] || 0;
                  const pct = totalVotes > 0 ? Math.round((cnt / totalVotes) * 100) : 0;
                  const active = selectedChoice === opt;
                  return (
                    <button
                      key={opt}
                      type="button"
                      disabled={submitting}
                      onClick={() => handleTrapSubmit(opt, rating)}
                      style={{
                        width: '100%',
                        textAlign: 'left',
                        marginBottom: 8,
                        padding: '10px 12px',
                        borderRadius: 12,
                        border: active ? '1px solid #fbbf24' : '1px solid rgba(251,191,36,0.22)',
                        background: active ? 'rgba(245,158,11,0.2)' : 'rgba(12,6,9,0.75)',
                        color: '#fffbeb',
                        cursor: 'pointer',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span style={{ fontWeight: 600, fontSize: 13.5 }}>{opt}</span>
                      <span className="mono-tag">{pct}%</span>
                    </button>
                  );
                })}
              </>
            ) : null}

            {result?.message ? (
              <div className="engage-alert-banner" style={{ marginTop: 10 }}>
                ✓ {result.message}
              </div>
            ) : null}

            <Link to={`/public/${eventSlug}/play`} style={{ textDecoration: 'none' }}>
              <button type="button" className="engage-btn engage-btn-primary" style={{ marginTop: 12 }}>
                Open Full Live Hub &amp; Games →
              </button>
            </Link>
          </div>
        )}
      </div>
    </div>
  );
};

export default EngageQrSpotPage;
