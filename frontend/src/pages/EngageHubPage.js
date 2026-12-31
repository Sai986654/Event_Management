import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Spin, message } from 'antd';
import { engagementService, engageStorage } from '../services/engagementService';
import {
  createEngageSocket,
  formatElapsed,
  fireConfetti,
  BINGO_WIN_LINES,
} from '../utils/engageHelpers';
import {
  renderVipPassDataUrl,
  renderWrappedDataUrl,
  downloadDataUrl,
} from '../utils/weddingWrappedCanvas';
import './EngageHubPage.css';

const REACTIONS = ['🔥', '😂', '🥹', '🙌', '❤️', '🎉'];

const EngageHubPage = () => {
  const { eventSlug } = useParams();
  const navigate = useNavigate();

  const [state, setState] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('home');
  const [overtakeBanner, setOvertakeBanner] = useState(null);

  // Onboarding form
  const [joinName, setJoinName] = useState('');
  const [joinSquad, setJoinSquad] = useState('Friends');
  const [joinVibe, setJoinVibe] = useState('');
  const [joinStatus, setJoinStatus] = useState('');
  const [joining, setJoining] = useState(false);

  // Manual hunt code backup
  const [manualCode, setManualCode] = useState('');

  // Wall submission form
  const [postType, setPostType] = useState('hot_take');
  const [priority, setPriority] = useState('P2-Normal');
  const [target, setTarget] = useState('Both');
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [posting, setPosting] = useState(false);

  // Bet inputs per poll
  const [betAmounts, setBetAmounts] = useState({});

  // Shareable modals
  const [previewModal, setPreviewModal] = useState(null); // { title, dataUrl, filename }

  const token = engageStorage.getToken(eventSlug);

  const loadState = useCallback(async () => {
    try {
      const currentToken = engageStorage.getToken(eventSlug);
      const data = await engagementService.getPublicState(eventSlug, currentToken);
      setState(data);
      if (data?.config?.vibeOptions?.length && !joinVibe) {
        setJoinVibe(data.config.vibeOptions[0]);
      }
      if (data?.config?.statusOptions?.length && !joinStatus) {
        setJoinStatus(data.config.statusOptions[0]);
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'Unable to load live event hub');
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventSlug]);

  useEffect(() => {
    loadState();
  }, [loadState]);

  // Realtime Socket.io updates (zero auth needed for guests)
  useEffect(() => {
    if (!state?.event?.id) return;
    const socket = createEngageSocket(state.event.id);
    if (!socket) return;

    socket.on('engage:update', () => loadState());
    socket.on('engage:config', () => loadState());
    socket.on('engage:finale', () => loadState());
    socket.on('engage:overtake', (data) => {
      if (data?.message) {
        setOvertakeBanner(data.message);
        window.setTimeout(() => setOvertakeBanner(null), 5500);
      }
      loadState();
    });

    return () => {
      socket.emit('leave-engage', state.event.id);
      socket.disconnect();
    };
  }, [state?.event?.id, loadState]);

  const handleJoin = async (e) => {
    e.preventDefault();
    if (!joinName.trim()) {
      message.warning('Enter your name to jump in!');
      return;
    }
    setJoining(true);
    try {
      const res = await engagementService.join(eventSlug, {
        token,
        displayName: joinName.trim(),
        squad: joinSquad,
        vibePick: joinVibe,
        statusPick: joinStatus,
      });
      engageStorage.setToken(eventSlug, res.token);
      setState(res.state);
      fireConfetti(1600);
      message.success(`Welcome ${joinName.trim()}! You got 50 Aura pts & 1,000 Coins 🎉`);
    } catch (err) {
      message.error(err?.response?.data?.message || 'Could not join right now');
    } finally {
      setJoining(false);
    }
  };

  const openVipPass = () => {
    if (!state?.player) return;
    const url = renderVipPassDataUrl({
      eventTitle: state.event.title,
      passTitle: state.config.passTitle,
      passSubtitle: state.config.passSubtitle,
      player: state.player,
      venue: state.event.venue,
    });
    setPreviewModal({
      title: 'Your VIP Entry Pass (9:16 Story)',
      dataUrl: url,
      filename: `${eventSlug}-vip-pass.png`,
    });
  };

  const openWrapped = async () => {
    if (!state?.player) return;
    try {
      // Optionally pull cached AI photo match count from existing Photo Finder flow
      const cached = Number(localStorage.getItem(`vedika_ai_matches_${state.event.id}`) || 0) || undefined;
      const wrapped = await engagementService.getWrapped(eventSlug, state.player.token, cached);
      const url = renderWrappedDataUrl(wrapped);
      setPreviewModal({
        title: 'Your Wedding Wrapped ✨ (9:16 Story)',
        dataUrl: url,
        filename: `${eventSlug}-wedding-wrapped.png`,
      });
    } catch (err) {
      message.error('Could not generate Wedding Wrapped yet');
    }
  };

  const handleShareOrDownload = async () => {
    if (!previewModal) return;
    try {
      if (navigator.share && navigator.canShare) {
        const blob = await (await fetch(previewModal.dataUrl)).blob();
        const file = new File([blob], previewModal.filename, { type: 'image/png' });
        if (navigator.canShare({ files: [file] })) {
          await navigator.share({ title: previewModal.title, files: [file] });
          return;
        }
      }
    } catch {
      // fallback to download
    }
    downloadDataUrl(previewModal.dataUrl, previewModal.filename);
    message.success('Saved! Ready to post on your IG Story');
  };

  const handleSideQuestDone = async () => {
    if (!state?.player) return;
    try {
      const res = await engagementService.completeSideQuest(eventSlug, state.player.token);
      if (!res.alreadyDone) {
        fireConfetti(1400);
        message.success(`Side-Quest cleared! +${res.pointsAwarded} Aura pts`);
        loadState();
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'Could not update side-quest');
    }
  };

  const handleBingoToggle = async (idx) => {
    if (!state?.player) return;
    try {
      const res = await engagementService.toggleBingo(eventSlug, state.player.token, idx);
      setState((prev) => ({
        ...prev,
        player: {
          ...prev.player,
          bingoState: res.bingoState,
          bingoCompletedAt: res.newlyCompleted ? new Date().toISOString() : prev.player.bingoCompletedAt,
          points: prev.player.points + (res.pointsAwarded || 0),
        },
      }));
      if (res.newlyCompleted) {
        fireConfetti(2600);
        message.success(`BINGO!! You scored +${res.pointsAwarded} Aura pts 🎯`);
      }
    } catch (err) {
      message.error(err?.response?.data?.message || 'Tap failed — please retry');
    }
  };

  const handleBet = async (pollId, pick) => {
    if (!state?.player) return;
    const amount = Number(betAmounts[pollId] || 100);
    try {
      await engagementService.placeBet(eventSlug, pollId, {
        token: state.player.token,
        pick,
        amount,
      });
      message.success(`Locked ${amount} coins!`);
      loadState();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Could not place bet');
    }
  };

  const handleWallSubmit = async (e) => {
    e.preventDefault();
    if (!postTitle.trim()) {
      message.warning('Write a short headline first!');
      return;
    }
    setPosting(true);
    try {
      const res = await engagementService.createWallPost(eventSlug, {
        token: state.player.token,
        postType,
        priority,
        target,
        title: postTitle.trim(),
        body: postBody.trim(),
      });
      setPostTitle('');
      setPostBody('');
      message.success(res.message);
      loadState();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Submission failed');
    } finally {
      setPosting(false);
    }
  };

  const handleWallVote = async (postId) => {
    if (!state?.player) return;
    try {
      await engagementService.toggleWallVote(eventSlug, postId, state.player.token);
      loadState();
    } catch (err) {
      message.error(err?.response?.data?.message || 'Could not vote');
    }
  };

  const handleReact = async (emoji) => {
    try {
      await engagementService.sendReaction(eventSlug, emoji, state?.player?.displayName);
    } catch {
      // silent drop on flaky signal
    }
  };

  const handleManualHuntGo = (e) => {
    e.preventDefault();
    const code = manualCode.trim().toUpperCase();
    if (!code) return;
    navigate(`/public/${eventSlug}/qr/${encodeURIComponent(code)}`);
  };

  const bingoWinCells = useMemo(() => {
    const marked = new Set(state?.player?.bingoState || []);
    const win = new Set();
    for (const line of BINGO_WIN_LINES) {
      if (line.every((i) => marked.has(i))) line.forEach((i) => win.add(i));
    }
    return win;
  }, [state?.player?.bingoState]);

  if (loading) {
    return (
      <div className="engage-shell" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }

  if (!state) {
    return (
      <div className="engage-shell">
        <div className="engage-container">
          <div className="engage-card">
            <h2 className="engage-title">Event not found</h2>
            <p className="engage-subtitle">Check the QR code or ask the host desk for the live link.</p>
          </div>
        </div>
      </div>
    );
  }

  const squadOptions = [
    state.config.brideSideLabel || 'Bride Squad',
    state.config.groomSideLabel || 'Groom Squad',
    'College Gang',
    'Work Crew',
    'Friends',
    'VIP Family',
  ];

  // Zero-friction 10-second Onboarding
  if (!state.player) {
    return (
      <div className="engage-shell">
        <div className="engage-container">
          <div className="engage-header">
            <span className="engage-brand-pill">
              <span className="engage-live-dot" /> LIVE • {state.config.flavorLabel}
            </span>
          </div>

          <div className="engage-card engage-card-gold">
            <div className="mono-tag" style={{ display: 'inline-block', marginBottom: 10 }}>
              NO SIGNUP • NO OTP • 10 SECONDS
            </div>
            <h1 className="engage-title">{state.event.title}</h1>
            <p className="engage-subtitle">{state.config.tagline}</p>

            <div className="engage-stats-strip">
              <div className="engage-stat-box">
                <div className="engage-stat-val">{state.analytics.totalPlayers}</div>
                <div className="engage-stat-lbl">Joined</div>
              </div>
              <div className="engage-stat-box">
                <div className="engage-stat-val">{state.hunt.totalSteps}</div>
                <div className="engage-stat-lbl">Hunt Clues</div>
              </div>
              <div className="engage-stat-box">
                <div className="engage-stat-val">1,000</div>
                <div className="engage-stat-lbl">Free Coins</div>
              </div>
            </div>
          </div>

          <form className="engage-card" onSubmit={handleJoin}>
            <div style={{ marginBottom: 12 }}>
              <label className="engage-label">Your Display Name</label>
              <input
                className="engage-input"
                placeholder="e.g., Sai, Ananya, BiryaniBro"
                value={joinName}
                onChange={(e) => setJoinName(e.target.value)}
                maxLength={40}
                required
              />
            </div>

            <div style={{ marginBottom: 12 }}>
              <label className="engage-label">Pick Your Squad</label>
              <div className="engage-chip-grid">
                {squadOptions.map((sq) => (
                  <button
                    key={sq}
                    type="button"
                    className={`engage-chip ${joinSquad === sq ? 'selected' : ''}`}
                    onClick={() => setJoinSquad(sq)}
                  >
                    {sq}
                  </button>
                ))}
              </div>
            </div>

            <div style={{ marginBottom: 12 }}>
              <label className="engage-label">Main Reason You&apos;re Here</label>
              <select className="engage-select" value={joinVibe} onChange={(e) => setJoinVibe(e.target.value)}>
                {(state.config.vibeOptions || []).map((v) => (
                  <option key={v} value={v}>{v}</option>
                ))}
              </select>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label className="engage-label">Current Status</label>
              <select className="engage-select" value={joinStatus} onChange={(e) => setJoinStatus(e.target.value)}>
                {(state.config.statusOptions || []).map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <button className="engage-btn engage-btn-primary" type="submit" disabled={joining}>
              {joining ? 'Unlocking VIP Pass...' : 'Enter the Live Experience →'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const { player } = state;
  const isItFlavor = state.config.flavor === 'it_btech';

  return (
    <div className="engage-shell">
      <div className="engage-container">
        <div className="engage-header">
          <span className="engage-brand-pill">
            <span className="engage-live-dot" /> LIVE HUB
          </span>
          <button
            type="button"
            className="engage-btn engage-btn-ghost"
            style={{ padding: '6px 11px', fontSize: 12 }}
            onClick={openWrapped}
          >
            ✨ My Wrapped
          </button>
        </div>

        {overtakeBanner ? (
          <div className="engage-alert-banner">{overtakeBanner}</div>
        ) : null}

        {/* Player Hero Card */}
        <div className="engage-card engage-card-gold">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
            <div>
              <div className="mono-tag" style={{ display: 'inline-block', marginBottom: 6 }}>
                {player.squad}
              </div>
              <h1 className="engage-title" style={{ marginBottom: 2 }}>{player.displayName}</h1>
              <p className="engage-subtitle">{state.event.title}</p>
            </div>
            <button
              type="button"
              className="engage-btn engage-btn-maroon"
              style={{ padding: '8px 12px', fontSize: 12 }}
              onClick={openVipPass}
            >
              🎫 Pass
            </button>
          </div>

          <div className="engage-stats-strip">
            <div className="engage-stat-box">
              <div className="engage-stat-val">{player.points}</div>
              <div className="engage-stat-lbl">Aura Pts</div>
            </div>
            <div className="engage-stat-box">
              <div className="engage-stat-val">{player.coins}</div>
              <div className="engage-stat-lbl">Coins</div>
            </div>
            <div className="engage-stat-box">
              <div className="engage-stat-val">{player.huntStep}/{state.hunt.totalSteps}</div>
              <div className="engage-stat-lbl">Hunt</div>
            </div>
          </div>
        </div>

        {/* Navigation Pills */}
        <div className="engage-tabs">
          {[
            ['home', '🏠 Hub'],
            ['hunt', '🗺️ Hunt'],
            ['polls', '🔮 Live Bets'],
            ['wall', isItFlavor ? '🐞 Jira Wall' : '🎤 Hot Takes'],
            ['bingo', '🎯 Bingo'],
            ['ranks', '🏆 Ranks'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`engage-tab ${tab === key ? 'active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ── TAB: HOME HUB ── */}
        {tab === 'home' && (
          <>
            {/* Secret Side-Quest Card */}
            {player.sideQuest ? (
              <div className="engage-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <span className="mono-tag">SECRET SIDE-QUEST • +150 PTS</span>
                  {player.sideQuest.done ? (
                    <span style={{ color: '#34d399', fontSize: 12, fontWeight: 700 }}>✓ DONE</span>
                  ) : null}
                </div>
                <h3 style={{ margin: '4px 0', fontSize: 17, color: '#fff' }}>{player.sideQuest.title}</h3>
                <p className="engage-subtitle" style={{ marginBottom: 12 }}>{player.sideQuest.detail}</p>
                {!player.sideQuest.done ? (
                  <button type="button" className="engage-btn engage-btn-primary" onClick={handleSideQuestDone}>
                    I Completed This Quest! Claim +150
                  </button>
                ) : null}
              </div>
            ) : null}

            {/* AI Candid Photo Finder Shortcut */}
            <Link to={`/live-photos/${state.event.id}`} style={{ textDecoration: 'none' }}>
              <div className="engage-card" style={{ borderColor: 'rgba(52, 211, 153, 0.4)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <div className="mono-tag" style={{ color: '#6ee7b7', borderColor: 'rgba(52,211,153,0.4)' }}>
                      AI FACE MATCH
                    </div>
                    <h3 style={{ margin: '6px 0 3px', fontSize: 16, color: '#fff' }}>Find Your Candid Photos</h3>
                    <p className="engage-subtitle">
                      {state.instantPhotoCount} live photos indexed • Snap 1 selfie!
                    </p>
                  </div>
                  <span style={{ fontSize: 28 }}>📸</span>
                </div>
              </div>
            </Link>

            {/* Quick actions grid */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
              <button type="button" className="engage-btn engage-btn-ghost" onClick={() => setTab('hunt')}>
                🗺️ Treasure Hunt
              </button>
              <button type="button" className="engage-btn engage-btn-ghost" onClick={openWrapped}>
                ✨ Wedding Wrapped
              </button>
              <button type="button" className="engage-btn engage-btn-ghost" onClick={() => setTab('polls')}>
                🔮 Ritual Bets
              </button>
              <button type="button" className="engage-btn engage-btn-ghost" onClick={() => setTab('bingo')}>
                🎯 Play Bingo
              </button>
            </div>

            {/* Venue Meme Traps directory */}
            <div className="engage-card">
              <div className="mono-tag" style={{ marginBottom: 8 }}>VENUE QR MEME TRAPS</div>
              {state.trapSpots.map((sp) => (
                <Link
                  key={sp.id}
                  to={`/public/${eventSlug}/qr/${sp.code}`}
                  style={{ textDecoration: 'none', color: 'inherit' }}
                >
                  <div className="lb-row">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: '#fff' }}>
                        {sp.memeEmoji || '🎭'} {sp.title}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'rgba(254,243,199,0.65)' }}>{sp.hook}</div>
                    </div>
                    <span className="mono-tag">{sp.stats.totalScans} scans</span>
                  </div>
                </Link>
              ))}
            </div>
          </>
        )}

        {/* ── TAB: TREASURE HUNT ── */}
        {tab === 'hunt' && (
          <>
            <div className="engage-card">
              <div className="mono-tag" style={{ marginBottom: 6 }}>
                SEQUENTIAL QR HUNT • {player.huntStep}/{state.hunt.totalSteps}
              </div>
              <h2 className="engage-title">
                {player.huntCompletedAt
                  ? `🏆 Finished in ${formatElapsed(player.huntElapsedMs)}!`
                  : player.huntStep === 0
                  ? 'Scan Clue #1 to start your clock!'
                  : `Unlocked Step #${player.huntStep}`}
              </h2>
              <p className="engage-subtitle" style={{ marginBottom: 12 }}>
                Find hidden QR posters around the venue in exact order. Top 3 fastest finishers win at the Grand Finale!
              </p>

              {/* Manual code fallback */}
              <form onSubmit={handleManualHuntGo} style={{ display: 'flex', gap: 8 }}>
                <input
                  className="engage-input"
                  placeholder="Camera fail? Enter QR code (e.g. HUNT-01-GO)"
                  value={manualCode}
                  onChange={(e) => setManualCode(e.target.value)}
                />
                <button type="submit" className="engage-btn engage-btn-maroon">Go</button>
              </form>
            </div>

            <div className="engage-card">
              {state.hunt.steps.map((st) => (
                <div key={st.id} className={`lb-row ${st.unlocked ? 'top1' : ''}`} style={{ flexDirection: 'column', alignItems: 'flex-start' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%' }}>
                    <strong style={{ color: st.unlocked ? '#fde68a' : 'rgba(255,255,255,0.55)' }}>
                      {st.unlocked ? '✅' : '🔒'} {st.title}
                    </strong>
                    <span className="mono-tag">#{st.stepOrder}</span>
                  </div>
                  {st.clueText ? (
                    <p style={{ margin: '6px 0 0', fontSize: 13, color: '#fffbeb', lineHeight: 1.4 }}>
                      {st.clueText}
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
          </>
        )}

        {/* ── TAB: LIVE BETS / POLLS ── */}
        {tab === 'polls' && (
          <>
            {state.polls.length === 0 ? (
              <div className="engage-card">
                <p className="engage-subtitle">Host hasn&apos;t launched the next ritual prediction yet. Stay tuned!</p>
              </div>
            ) : (
              state.polls.map((poll) => (
                <div key={poll.id} className="engage-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                    <span className="mono-tag">
                      {poll.status === 'open' ? '🟢 OPEN FOR BETS' : poll.status === 'locked' ? '🔒 LOCKED' : '🏆 RESOLVED'}
                    </span>
                    <span className="mono-tag">POOL: {poll.pool}</span>
                  </div>
                  <h3 style={{ margin: '4px 0', fontSize: 16, color: '#fff' }}>{poll.title}</h3>
                  {poll.description ? <p className="engage-subtitle">{poll.description}</p> : null}

                  <div className="poll-bar-track">
                    <div className="poll-bar-fill" style={{ width: `${poll.pctA}%` }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 10 }}>
                    <span style={{ color: '#fcd34d' }}>{poll.optionA} ({poll.pctA}%)</span>
                    <span style={{ color: '#fda4af' }}>{poll.optionB} ({poll.pctB}%)</span>
                  </div>

                  {poll.myBet ? (
                    <div className="mono-tag" style={{ display: 'inline-block', padding: '6px 10px' }}>
                      Your bet: {poll.myBet.amount} on {poll.myBet.pick === 'A' ? poll.optionA : poll.optionB}
                      {poll.status === 'resolved'
                        ? poll.myBet.payout > 0
                          ? ` • WON +${poll.myBet.payout}!`
                          : ' • Better luck next round!'
                        : ''}
                    </div>
                  ) : poll.status === 'open' ? (
                    <>
                      <div style={{ marginBottom: 8 }}>
                        <div className="engage-chip-grid">
                          {[100, 250, 500].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              className={`engage-chip ${(betAmounts[poll.id] || 100) === amt ? 'selected' : ''}`}
                              onClick={() => setBetAmounts((prev) => ({ ...prev, [poll.id]: amt }))}
                            >
                              {amt} coins
                            </button>
                          ))}
                        </div>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                        <button type="button" className="engage-btn engage-btn-primary" onClick={() => handleBet(poll.id, 'A')}>
                          Bet {poll.optionA}
                        </button>
                        <button type="button" className="engage-btn engage-btn-maroon" onClick={() => handleBet(poll.id, 'B')}>
                          Bet {poll.optionB}
                        </button>
                      </div>
                    </>
                  ) : null}
                </div>
              ))
            )}
          </>
        )}

        {/* ── TAB: WALL / MARRIAGE JIRA ── */}
        {tab === 'wall' && (
          <>
            <form className="engage-card" onSubmit={handleWallSubmit}>
              <div className="mono-tag" style={{ marginBottom: 8 }}>
                {isItFlavor ? 'FILE A MARRIAGE JIRA TICKET' : 'DROP A HOT TAKE / BLESSING'}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 8 }}>
                <select className="engage-select" value={postType} onChange={(e) => setPostType(e.target.value)}>
                  <option value="hot_take">Hot Take / Meme</option>
                  <option value="blessing">Wholesome Blessing</option>
                  <option value="bug_report">Bug Report</option>
                  <option value="feature_request">Feature Request</option>
                </select>
                <select className="engage-select" value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="Both">For: Both</option>
                  <option value="Bride">For: Bride</option>
                  <option value="Groom">For: Groom</option>
                </select>
              </div>
              {isItFlavor || postType === 'bug_report' || postType === 'feature_request' ? (
                <div style={{ marginBottom: 8 }}>
                  <select className="engage-select" value={priority} onChange={(e) => setPriority(e.target.value)}>
                    <option value="P0-Blocker">P0-Blocker</option>
                    <option value="P1-Critical">P1-Critical</option>
                    <option value="P2-Normal">P2-Normal</option>
                    <option value="P3-Low">P3-Low</option>
                  </select>
                </div>
              ) : null}
              <input
                className="engage-input"
                placeholder="Short witty headline..."
                value={postTitle}
                onChange={(e) => setPostTitle(e.target.value)}
                maxLength={140}
                style={{ marginBottom: 8 }}
                required
              />
              <textarea
                className="engage-textarea"
                rows={2}
                placeholder="Extra details (keep it fun & family-safe!)"
                value={postBody}
                onChange={(e) => setPostBody(e.target.value)}
                maxLength={400}
                style={{ marginBottom: 10 }}
              />
              <button type="submit" className="engage-btn engage-btn-primary" disabled={posting}>
                {posting ? 'Sending...' : 'Submit for Big Screen Approval'}
              </button>
            </form>

            {state.myWallPosts?.some((p) => p.status === 'pending') ? (
              <div className="engage-alert-banner">
                ⏳ You have post(s) in moderator review before going live on the LED wall.
              </div>
            ) : null}

            {state.wallPosts.map((post) => (
              <div key={post.id} className="engage-card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                    <span className="mono-tag">{post.postType.replace('_', ' ')}</span>
                    <span className="mono-tag">{post.priority}</span>
                    <span className="mono-tag">{post.target}</span>
                  </div>
                  <button
                    type="button"
                    className={`engage-chip ${post.votedByMe ? 'selected' : ''}`}
                    onClick={() => handleWallVote(post.id)}
                  >
                    ▲ {post.votesCount}
                  </button>
                </div>
                <h4 style={{ margin: '4px 0', color: '#fff', fontSize: 15 }}>{post.title}</h4>
                {post.body ? <p className="engage-subtitle">{post.body}</p> : null}
                <div style={{ fontSize: 11, color: 'rgba(254,243,199,0.5)', marginTop: 6 }}>
                  — {post.authorName}
                </div>
              </div>
            ))}
          </>
        )}

        {/* ── TAB: 4x4 BINGO ── */}
        {tab === 'bingo' && (
          <div className="engage-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
              <span className="mono-tag">WEDDING BINGO 4×4</span>
              {player.bingoCompletedAt ? (
                <span style={{ color: '#34d399', fontSize: 12, fontWeight: 700 }}>🎯 BINGO WON!</span>
              ) : (
                <span className="mono-tag">4 IN A ROW = +200 PTS</span>
              )}
            </div>
            <p className="engage-subtitle" style={{ marginBottom: 12 }}>
              Tap tiles as you spot them around the hall — every guest gets a unique shuffled board!
            </p>
            <div className="bingo-grid">
              {(player.bingoGrid || []).map((text, idx) => {
                const marked = (player.bingoState || []).includes(idx);
                const win = bingoWinCells.has(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    className={`bingo-cell ${marked ? 'marked' : ''} ${win ? 'win' : ''}`}
                    onClick={() => handleBingoToggle(idx)}
                  >
                    {text}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ── TAB: LEADERBOARDS ── */}
        {tab === 'ranks' && (
          <>
            <div className="engage-card">
              <div className="mono-tag" style={{ marginBottom: 8 }}>🏆 TREASURE HUNT TOP 10</div>
              {state.leaderboards.huntTop.length === 0 ? (
                <p className="engage-subtitle">No hunt runners yet — scan Clue #1 to take #1!</p>
              ) : (
                state.leaderboards.huntTop.map((row) => (
                  <div key={row.id} className={`lb-row ${row.rank === 1 ? 'top1' : ''}`}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span className="lb-rank">#{row.rank}</span>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: 14, color: '#fff' }}>{row.displayName}</div>
                        <div style={{ fontSize: 11, color: 'rgba(254,243,199,0.6)' }}>{row.squad}</div>
                      </div>
                    </div>
                    <span className="mono-tag">
                      {row.completed ? `DONE ${formatElapsed(row.elapsedMs)}` : `${row.huntStep}/${row.totalSteps}`}
                    </span>
                  </div>
                ))
              )}
            </div>

            <div className="engage-card">
              <div className="mono-tag" style={{ marginBottom: 8 }}>✨ AURA POINTS MVP</div>
              {state.leaderboards.auraTop.map((row) => (
                <div key={row.id} className={`lb-row ${row.rank === 1 ? 'top1' : ''}`}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className="lb-rank">#{row.rank}</span>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14, color: '#fff' }}>{row.displayName}</div>
                      <div style={{ fontSize: 11, color: 'rgba(254,243,199,0.6)' }}>{row.squad}</div>
                    </div>
                  </div>
                  <span className="mono-tag">{row.points} pts</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Live Floating Emoji Reaction Dock (sends reactions straight to LED screen!) */}
      <div className="engage-reaction-dock" aria-label="Send live reaction to projector screen">
        {REACTIONS.map((emoji) => (
          <button key={emoji} type="button" className="engage-react-btn" onClick={() => handleReact(emoji)}>
            {emoji}
          </button>
        ))}
      </div>

      {/* 9:16 Pass / Wedding Wrapped Preview Modal */}
      {previewModal ? (
        <div className="engage-modal-backdrop" onClick={() => setPreviewModal(null)}>
          <div className="engage-modal-card" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <strong style={{ color: '#fde68a', fontSize: 14 }}>{previewModal.title}</strong>
              <button type="button" className="engage-chip" onClick={() => setPreviewModal(null)}>✕</button>
            </div>
            <img src={previewModal.dataUrl} alt={previewModal.title} className="engage-preview-img" />
            <button
              type="button"
              className="engage-btn engage-btn-primary"
              style={{ marginTop: 12 }}
              onClick={handleShareOrDownload}
            >
              📲 Download / Share to IG Story
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
};

export default EngageHubPage;
