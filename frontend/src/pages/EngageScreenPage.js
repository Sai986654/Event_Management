import React, { useState, useEffect, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { engagementService } from '../services/engagementService';
import { createEngageSocket, formatElapsed, fireConfetti } from '../utils/engageHelpers';
import './EngageScreenPage.css';

const SLIDES = ['analytics', 'hunt', 'polls', 'wall'];

const EngageScreenPage = () => {
  const { eventSlug } = useParams();
  const [state, setState] = useState(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [cycleIdx, setCycleIdx] = useState(0);
  const [floating, setFloating] = useState([]);
  const [overtake, setOvertake] = useState(null);
  const [countdown, setCountdown] = useState(null);

  const joinUrl = `${window.location.origin}/public/${eventSlug}/play`;

  const loadState = useCallback(async () => {
    try {
      const data = await engagementService.getPublicState(eventSlug);
      setState(data);
    } catch {
      // silent retry on LED projector
    }
  }, [eventSlug]);

  useEffect(() => {
    loadState();
    engagementService.getQrImage(joinUrl).then((url) => url && setQrDataUrl(url)).catch(() => {});
  }, [loadState, joinUrl]);

  // Socket.io live updates + emoji barrage + finale trigger
  useEffect(() => {
    if (!state?.event?.id) return;
    const socket = createEngageSocket(state.event.id);
    if (!socket) return;

    socket.on('engage:update', () => loadState());
    socket.on('engage:screen', () => loadState());
    socket.on('engage:config', () => loadState());
    socket.on('engage:overtake', (data) => {
      if (data?.message) {
        setOvertake(data.message);
        window.setTimeout(() => setOvertake(null), 6500);
      }
      loadState();
    });
    socket.on('engage:reaction', (rx) => {
      setFloating((prev) => [...prev.slice(-28), rx]);
      window.setTimeout(() => {
        setFloating((prev) => prev.filter((item) => item.id !== rx.id));
      }, 3400);
    });
    socket.on('engage:finale', (data) => {
      if (data?.finaleStage === 'countdown') {
        setCountdown(3);
      } else if (data?.finaleStage === 'revealed') {
        setCountdown(null);
        fireConfetti(4200);
      } else {
        setCountdown(null);
      }
      loadState();
    });

    return () => {
      socket.emit('leave-engage', state.event.id);
      socket.disconnect();
    };
  }, [state?.event?.id, loadState]);

  // Countdown tick when Finale starts
  useEffect(() => {
    if (countdown == null) return;
    if (countdown <= 1) {
      const t = window.setTimeout(() => {
        setCountdown(null);
        fireConfetti(4200);
      }, 1000);
      return () => window.clearTimeout(t);
    }
    const t = window.setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => window.clearTimeout(t);
  }, [countdown]);

  // Auto-cycle slides when screenMode === 'auto'
  useEffect(() => {
    const mode = state?.config?.screenMode || 'auto';
    if (mode !== 'auto') return;
    const ms = Math.max(8, state?.config?.cycleSeconds || 18) * 1000;
    const timer = window.setInterval(() => setCycleIdx((i) => (i + 1) % SLIDES.length), ms);
    return () => window.clearInterval(timer);
  }, [state?.config?.screenMode, state?.config?.cycleSeconds]);

  if (!state) {
    return (
      <div className="led-screen" style={{ alignItems: 'center', justifyContent: 'center' }}>
        <h1 className="led-title">Loading Live Stage Screen...</h1>
      </div>
    );
  }

  const mode = state.config.screenMode || 'auto';
  const activeSlide =
    mode === 'finale'
      ? 'finale'
      : mode === 'pinned'
      ? state.config.activeSlide
      : SLIDES[cycleIdx % SLIDES.length];

  const finale = state.config.finaleSnapshot || {};
  const maxSquad = Math.max(1, ...(state.analytics.squadBreakdown || []).map((s) => s.count));

  return (
    <div className="led-screen">
      {/* Live Floating Emoji Reaction Layer */}
      <div className="led-reactions-layer">
        {floating.map((fx) => (
          <div key={fx.id} className="led-float-emoji" style={{ left: `${fx.x}%` }}>
            {fx.emoji}
          </div>
        ))}
      </div>

      {overtake ? <div className="led-overtake-toast">{overtake}</div> : null}

      <div className="led-header">
        <div>
          <div className="led-subtitle">VEDIKA 360 • LIVE CELEBRATION DASHBOARD</div>
          <h1 className="led-title">{state.event.title}</h1>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div className="led-subtitle">
            {mode === 'finale' ? 'GRAND FINALE AWARDS' : `NOW SHOWING: ${activeSlide.toUpperCase()}`}
          </div>
          <div style={{ fontSize: 16, color: '#fde68a', fontWeight: 700 }}>
            {state.analytics.totalPlayers} Live Players • {state.analytics.totalScans} QR Scans
          </div>
        </div>
      </div>

      <div className="led-body">
        <div className="led-stage">
          {/* ── SLIDE 1: LIVE CROWD ANALYTICS ── */}
          {activeSlide === 'analytics' && (
            <div className="led-panel">
              <h2 className="led-panel-title">📊 Live Crowd Pulse</h2>
              <div className="led-kpi-grid">
                <div className="led-kpi">
                  <div className="led-kpi-val">{state.analytics.totalPlayers}</div>
                  <div className="led-kpi-lbl">Joined Live</div>
                </div>
                <div className="led-kpi">
                  <div className="led-kpi-val">{state.analytics.totalScans}</div>
                  <div className="led-kpi-lbl">QR Scans</div>
                </div>
                <div className="led-kpi">
                  <div className="led-kpi-val">
                    {state.analytics.avgFoodRating ? `${state.analytics.avgFoodRating}★` : '—'}
                  </div>
                  <div className="led-kpi-lbl">Food Rating</div>
                </div>
                <div className="led-kpi">
                  <div className="led-kpi-val">{state.instantPhotoCount}</div>
                  <div className="led-kpi-lbl">AI Photos</div>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 28 }}>
                <div>
                  <div className="led-subtitle" style={{ marginBottom: 12 }}>SQUAD BREAKDOWN</div>
                  {(state.analytics.squadBreakdown || []).slice(0, 5).map((sq) => (
                    <div key={sq.label} className="led-bar-row">
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4, fontSize: 17, fontWeight: 700 }}>
                        <span>{sq.label}</span>
                        <span style={{ color: '#fbbf24' }}>{sq.count}</span>
                      </div>
                      <div className="led-bar-track">
                        <div className="led-bar-fill" style={{ width: `${Math.round((sq.count / maxSquad) * 100)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>

                <div>
                  <div className="led-subtitle" style={{ marginBottom: 12 }}>TOP REASON FOR ATTENDING</div>
                  {(state.analytics.vibeBreakdown || []).slice(0, 5).map((vb) => (
                    <div key={vb.label} className="led-lb-item">
                      <span>{vb.label}</span>
                      <span style={{ color: '#fbbf24' }}>{vb.count}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── SLIDE 2: TREASURE HUNT LEADERBOARD ── */}
          {activeSlide === 'hunt' && (
            <div className="led-panel">
              <h2 className="led-panel-title">🗺️ Treasure Hunt Live Leaderboard</h2>
              {state.leaderboards.huntTop.length === 0 ? (
                <div style={{ fontSize: 28, color: 'rgba(254,243,199,0.6)', textAlign: 'center', marginTop: 80 }}>
                  Scan Clue #1 to be the first on the board!
                </div>
              ) : (
                state.leaderboards.huntTop.slice(0, 8).map((row) => (
                  <div key={row.id} className={`led-lb-item ${row.rank <= 3 ? 'gold' : ''}`}>
                    <span>
                      {row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`}{' '}
                      {row.displayName}{' '}
                      <span style={{ fontSize: 14, color: '#fda4af', fontWeight: 600 }}>({row.squad})</span>
                    </span>
                    <span style={{ fontFamily: 'ui-monospace, monospace', color: '#fde68a' }}>
                      {row.completed ? `FINISHED • ${formatElapsed(row.elapsedMs)}` : `Step ${row.huntStep}/${row.totalSteps}`}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {/* ── SLIDE 3: LIVE POLLS / PREDICTIONS ── */}
          {activeSlide === 'polls' && (
            <div className="led-panel">
              <h2 className="led-panel-title">🔮 Live Ritual Predictions &amp; Coin Leaders</h2>
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 0.8fr', gap: 24 }}>
                <div>
                  {state.polls.slice(0, 2).map((p) => (
                    <div key={p.id} className="led-wall-card" style={{ marginBottom: 14 }}>
                      <div className="led-subtitle">{p.status.toUpperCase()} • POOL {p.pool} COINS</div>
                      <h3 style={{ margin: '6px 0 12px', fontSize: 24, color: '#fff' }}>{p.title}</h3>
                      <div className="led-bar-track" style={{ height: 28 }}>
                        <div className="led-bar-fill" style={{ width: `${p.pctA}%` }} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 18, fontWeight: 800 }}>
                        <span style={{ color: '#fbbf24' }}>{p.optionA}: {p.pctA}%</span>
                        <span style={{ color: '#fda4af' }}>{p.optionB}: {p.pctB}%</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div>
                  <div className="led-subtitle" style={{ marginBottom: 10 }}>TOP COIN EARNERS</div>
                  {state.leaderboards.coinsTop.slice(0, 5).map((r) => (
                    <div key={r.id} className="led-lb-item">
                      <span>#{r.rank} {r.displayName}</span>
                      <span style={{ color: '#fbbf24' }}>{r.coins}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* ── SLIDE 4: APPROVED WALL / MARRIAGE JIRA TICKER ── */}
          {activeSlide === 'wall' && (
            <div className="led-panel">
              <h2 className="led-panel-title">🎤 Live Approved Wall &amp; Top Memes</h2>
              <div className="led-wall-grid">
                {state.wallPosts.slice(0, 6).map((post) => (
                  <div key={post.id} className="led-wall-card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                      <span className="led-subtitle" style={{ fontSize: 12 }}>
                        {post.postType.replace('_', ' ')} • {post.target}
                      </span>
                      <span style={{ color: '#fbbf24', fontWeight: 800 }}>▲ {post.votesCount}</span>
                    </div>
                    <h3 style={{ margin: '0 0 6px', fontSize: 22, color: '#fff' }}>{post.title}</h3>
                    {post.body ? (
                      <p style={{ margin: 0, fontSize: 16, color: 'rgba(254,243,199,0.78)' }}>{post.body}</p>
                    ) : null}
                    <div style={{ marginTop: 10, fontSize: 13, color: '#fda4af' }}>— {post.authorName}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ── GRAND FINALE AWARDS REVEAL ── */}
          {activeSlide === 'finale' && (
            <div className="led-panel" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
              {countdown != null || state.config.finaleStage === 'countdown' ? (
                <div>
                  <div className="led-subtitle" style={{ textAlign: 'center', fontSize: 22 }}>
                    WINNERS REVEALING IN...
                  </div>
                  <div className="led-countdown">{countdown ?? 3}</div>
                </div>
              ) : (
                <>
                  <h2 className="led-panel-title" style={{ textAlign: 'center', color: '#fbbf24' }}>
                    🏆 GRAND FINALE AWARD WINNERS 🏆
                  </h2>
                  <div className="led-finale-overlay">
                    <div className="led-award-card">
                      <div style={{ fontSize: 52 }}>🗺️</div>
                      <div className="led-subtitle">HUNT CHAMPION</div>
                      <div style={{ fontSize: 30, fontWeight: 900, marginTop: 8, color: '#fff' }}>
                        {finale.huntChampions?.[0]?.displayName || 'TBD'}
                      </div>
                      <div style={{ fontSize: 16, color: '#fde68a', marginTop: 4 }}>
                        {finale.huntChampions?.[0]?.completed
                          ? formatElapsed(finale.huntChampions[0].elapsedMs)
                          : finale.huntChampions?.[0]
                          ? `Step ${finale.huntChampions[0].huntStep}`
                          : 'Waiting for racers'}
                      </div>
                    </div>

                    <div className="led-award-card">
                      <div style={{ fontSize: 52 }}>✨</div>
                      <div className="led-subtitle">OVERALL AURA MVP</div>
                      <div style={{ fontSize: 30, fontWeight: 900, marginTop: 8, color: '#fff' }}>
                        {finale.auraMvps?.[0]?.displayName || 'TBD'}
                      </div>
                      <div style={{ fontSize: 16, color: '#fde68a', marginTop: 4 }}>
                        {finale.auraMvps?.[0]?.points || 0} Aura Points
                      </div>
                    </div>

                    <div className="led-award-card">
                      <div style={{ fontSize: 52 }}>🔮</div>
                      <div className="led-subtitle">PREDICTION GURU</div>
                      <div style={{ fontSize: 30, fontWeight: 900, marginTop: 8, color: '#fff' }}>
                        {finale.predictionGurus?.[0]?.displayName || 'TBD'}
                      </div>
                      <div style={{ fontSize: 16, color: '#fde68a', marginTop: 4 }}>
                        {finale.predictionGurus?.[0]?.coins || 1000} Wedding Coins
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* Persistent Join QR Corner Dock */}
        <div className="led-qr-dock">
          <div>
            <div className="led-subtitle" style={{ fontSize: 12 }}>SCAN TO PLAY LIVE</div>
            <div style={{ fontSize: 20, fontWeight: 800, color: '#fff', marginTop: 4 }}>
              Join Now!
            </div>
          </div>
          {qrDataUrl ? <img src={qrDataUrl} alt="Join Live QR" className="led-qr-img" /> : <div className="led-qr-img" />}
          <div style={{ fontSize: 12, color: 'rgba(254,243,199,0.75)', wordBreak: 'break-all' }}>
            /public/{eventSlug}/play
          </div>
        </div>
      </div>
    </div>
  );
};

export default EngageScreenPage;
