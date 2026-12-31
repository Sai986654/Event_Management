const crypto = require('crypto');
const QRCode = require('qrcode');
const { prisma } = require('../config/db');
const {
  getPreset,
  listFlavors,
  getBingoGridForPlayer,
  detectBingoLine,
  computePersona,
} = require('./engagementPresets');

const SIDE_QUEST_BONUS = 150;
const BINGO_BONUS = 200;
const WALL_POST_POINTS = 40;
const VOTE_POINTS = 10;

const ALLOWED_EMOJIS = new Set(['🔥', '😂', '🥹', '🙌', '❤️', '🎉', '🍛', '👑']);

function emitToEngage(io, eventId, eventName, payload) {
  if (!io || !eventId) return;
  io.to(`engage-${eventId}`).emit(eventName, payload);
  io.to(`event-${eventId}`).emit(eventName, payload);
}

function makeError(message, status = 400, code = 'BAD_REQUEST', extra = {}) {
  const err = new Error(message);
  err.statusCode = status;
  err.status = status;
  err.code = code;
  err.extra = extra;
  return err;
}

async function resolveEventBySlug(eventSlug) {
  const event = await prisma.event.findUnique({
    where: { slug: eventSlug },
    select: {
      id: true,
      title: true,
      slug: true,
      type: true,
      date: true,
      venue: true,
      city: true,
      coverImage: true,
      isPublic: true,
    },
  });
  if (!event) throw makeError('Event not found', 404, 'EVENT_NOT_FOUND');
  return event;
}

async function assertEventAccess(eventId, user) {
  const id = Number(eventId);
  if (!Number.isFinite(id) || id <= 0) throw makeError('Invalid event ID', 400);
  const event = await prisma.event.findUnique({
    where: { id },
    select: { id: true, title: true, slug: true, organizerId: true, date: true, venue: true, type: true },
  });
  if (!event) throw makeError('Event not found', 404, 'EVENT_NOT_FOUND');
  if (user.role !== 'admin' && event.organizerId !== user.id) {
    throw makeError('Not authorized to manage this event', 403, 'FORBIDDEN');
  }
  return event;
}

async function ensureConfigAndSeed(eventId, flavorOverride = null, forceReseedSpots = false) {
  let config = await prisma.eventEngagementConfig.findUnique({ where: { eventId } });
  const chosenFlavor = flavorOverride || config?.flavor || 'genz_tollywood';
  const preset = getPreset(chosenFlavor);

  if (!config) {
    config = await prisma.eventEngagementConfig.create({
      data: {
        eventId,
        enabled: true,
        flavor: preset.key,
        tagline: preset.tagline,
      },
    });
  } else if (flavorOverride && flavorOverride !== config.flavor) {
    config = await prisma.eventEngagementConfig.update({
      where: { eventId },
      data: {
        flavor: preset.key,
        tagline: preset.tagline,
      },
    });
  }

  const existingSpots = await prisma.eventQrSpot.count({ where: { eventId } });
  if (existingSpots === 0 || forceReseedSpots) {
    if (forceReseedSpots && existingSpots > 0) {
      await prisma.eventQrSpot.deleteMany({ where: { eventId } });
    }
    for (const s of preset.spots) {
      await prisma.eventQrSpot.upsert({
        where: { eventId_code: { eventId, code: s.code } },
        update: {},
        create: {
          eventId,
          code: s.code,
          kind: s.kind,
          stepOrder: s.stepOrder || null,
          title: s.title,
          hook: s.hook,
          memeTagline: s.memeTagline || null,
          memeEmoji: s.memeEmoji || null,
          clueText: s.clueText || null,
          pollQuestion: s.pollQuestion || null,
          pollOptions: s.pollOptions || [],
          hasRating: Boolean(s.hasRating),
          pointsReward: s.pointsReward || 50,
          isActive: true,
        },
      });
    }
  }

  const existingPolls = await prisma.eventLivePoll.count({ where: { eventId } });
  if (existingPolls === 0) {
    for (const p of preset.polls) {
      await prisma.eventLivePoll.create({
        data: {
          eventId,
          title: p.title,
          description: p.description || null,
          optionA: p.optionA,
          optionB: p.optionB,
          status: p.status || 'draft',
        },
      });
    }
  }

  const existingPosts = await prisma.eventWallPost.count({ where: { eventId } });
  if (existingPosts === 0) {
    for (const w of preset.wallPosts) {
      await prisma.eventWallPost.create({
        data: {
          eventId,
          authorName: w.authorName,
          postType: w.postType,
          priority: w.priority || 'P2-Normal',
          target: w.target || 'Both',
          title: w.title,
          body: w.body || null,
          status: w.status || 'approved',
          votesCount: w.votesCount || 0,
        },
      });
    }
  }

  return config;
}

function summarizeAnalytics(players, scans, spots) {
  const squadCounts = {};
  const vibeCounts = {};
  for (const p of players) {
    squadCounts[p.squad] = (squadCounts[p.squad] || 0) + 1;
    if (p.vibePick) vibeCounts[p.vibePick] = (vibeCounts[p.vibePick] || 0) + 1;
  }

  const ratingSpots = spots.filter((s) => s.hasRating);
  let ratingSum = 0;
  let ratingCount = 0;
  const spotStats = {};

  for (const sc of scans) {
    if (!spotStats[sc.spotId]) {
      spotStats[sc.spotId] = { totalScans: 0, choices: {}, ratingSum: 0, ratingCount: 0 };
    }
    const st = spotStats[sc.spotId];
    st.totalScans += 1;
    if (sc.choice) st.choices[sc.choice] = (st.choices[sc.choice] || 0) + 1;
    if (typeof sc.rating === 'number' && sc.rating >= 1 && sc.rating <= 5) {
      st.ratingSum += sc.rating;
      st.ratingCount += 1;
      if (ratingSpots.some((rs) => rs.id === sc.spotId)) {
        ratingSum += sc.rating;
        ratingCount += 1;
      }
    }
  }

  const avgFoodRating = ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : null;

  return {
    totalPlayers: players.length,
    totalScans: scans.length,
    bingoFinishers: players.filter((p) => Boolean(p.bingoCompletedAt)).length,
    huntFinishers: players.filter((p) => Boolean(p.huntCompletedAt)).length,
    squadBreakdown: Object.entries(squadCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    vibeBreakdown: Object.entries(vibeCounts)
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count),
    avgFoodRating,
    foodRatingsCount: ratingCount,
    spotStats,
  };
}

function summarizePolls(polls, bets, currentPlayerId = null) {
  const betsByPoll = {};
  for (const b of bets) {
    if (!betsByPoll[b.pollId]) betsByPoll[b.pollId] = [];
    betsByPoll[b.pollId].push(b);
  }
  return polls.map((poll) => {
    const list = betsByPoll[poll.id] || [];
    let totalA = 0;
    let totalB = 0;
    let countA = 0;
    let countB = 0;
    let myBet = null;
    for (const b of list) {
      if (b.pick === 'A') {
        totalA += b.amount;
        countA += 1;
      } else {
        totalB += b.amount;
        countB += 1;
      }
      if (currentPlayerId && b.playerId === currentPlayerId) {
        myBet = { pick: b.pick, amount: b.amount, payout: b.payout };
      }
    }
    const pool = totalA + totalB;
    return {
      id: poll.id,
      title: poll.title,
      description: poll.description,
      optionA: poll.optionA,
      optionB: poll.optionB,
      status: poll.status,
      winner: poll.winner,
      createdAt: poll.createdAt,
      resolvedAt: poll.resolvedAt,
      pool,
      totalA,
      totalB,
      countA,
      countB,
      pctA: pool > 0 ? Math.round((totalA / pool) * 100) : 50,
      pctB: pool > 0 ? Math.round((totalB / pool) * 100) : 50,
      myBet,
    };
  });
}

function buildLeaderboards(players, totalHuntSteps) {
  const auraTop = [...players]
    .sort((a, b) => b.points - a.points || a.createdAt - b.createdAt)
    .slice(0, 10)
    .map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      displayName: p.displayName,
      squad: p.squad,
      points: p.points,
      huntStep: p.huntStep,
      huntCompleted: Boolean(p.huntCompletedAt),
      aiPhotoMatches: p.aiPhotoMatches || 0,
    }));

  const huntTop = [...players]
    .filter((p) => p.huntStep > 0)
    .sort((a, b) => {
      if (b.huntStep !== a.huntStep) return b.huntStep - a.huntStep;
      const ea = a.huntElapsedMs ?? Number.MAX_SAFE_INTEGER;
      const eb = b.huntElapsedMs ?? Number.MAX_SAFE_INTEGER;
      if (ea !== eb) return ea - eb;
      return new Date(a.huntStartedAt || a.createdAt) - new Date(b.huntStartedAt || b.createdAt);
    })
    .slice(0, 10)
    .map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      displayName: p.displayName,
      squad: p.squad,
      huntStep: p.huntStep,
      totalSteps: totalHuntSteps,
      completed: Boolean(p.huntCompletedAt),
      elapsedMs: p.huntElapsedMs,
      startedAt: p.huntStartedAt,
    }));

  const coinsTop = [...players]
    .sort((a, b) => b.coins - a.coins || b.points - a.points)
    .slice(0, 10)
    .map((p, idx) => ({
      rank: idx + 1,
      id: p.id,
      displayName: p.displayName,
      squad: p.squad,
      coins: p.coins,
    }));

  return { auraTop, huntTop, coinsTop };
}

async function getPublicState(eventSlug, playerToken = null) {
  const event = await resolveEventBySlug(eventSlug);
  const config = await ensureConfigAndSeed(event.id);
  const preset = getPreset(config.flavor);

  const [players, spots, scans, polls, bets, approvedPosts, instantPhotoCount] = await Promise.all([
    prisma.eventEngagementPlayer.findMany({ where: { eventId: event.id } }),
    prisma.eventQrSpot.findMany({
      where: { eventId: event.id, isActive: true },
      orderBy: [{ kind: 'asc' }, { stepOrder: 'asc' }, { id: 'asc' }],
    }),
    prisma.eventSpotScan.findMany({ where: { eventId: event.id } }),
    prisma.eventLivePoll.findMany({
      where: { eventId: event.id, status: { in: ['open', 'locked', 'resolved'] } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.eventLiveBet.findMany({
      where: { poll: { eventId: event.id } },
    }),
    prisma.eventWallPost.findMany({
      where: { eventId: event.id, status: 'approved' },
      orderBy: [{ votesCount: 'desc' }, { createdAt: 'desc' }],
      take: 40,
    }),
    prisma.instantPhoto.count({ where: { eventId: event.id } }),
  ]);

  let currentPlayer = null;
  let myVotedIds = [];
  let myScans = [];
  let myWallPosts = [];

  if (playerToken) {
    currentPlayer = players.find((p) => p.token === playerToken) || null;
    if (currentPlayer) {
      const [votes, pWall] = await Promise.all([
        prisma.eventWallVote.findMany({ where: { playerId: currentPlayer.id }, select: { postId: true } }),
        prisma.eventWallPost.findMany({
          where: { eventId: event.id, playerId: currentPlayer.id },
          orderBy: { createdAt: 'desc' },
          take: 15,
        }),
      ]);
      myVotedIds = votes.map((v) => v.postId);
      myScans = scans.filter((s) => s.playerId === currentPlayer.id).map((s) => ({
        spotId: s.spotId,
        choice: s.choice,
        rating: s.rating,
      }));
      myWallPosts = pWall;
    }
  }

  const huntSpots = spots
    .filter((s) => s.kind === 'hunt')
    .sort((a, b) => (a.stepOrder || 0) - (b.stepOrder || 0));

  const analytics = summarizeAnalytics(players, scans, spots);
  const leaderboards = buildLeaderboards(players, huntSpots.length);

  // Only reveal clue text for steps the player has already reached!
  const currentHuntStep = currentPlayer?.huntStep || 0;
  const safeHuntProgress = huntSpots.map((s) => ({
    id: s.id,
    stepOrder: s.stepOrder,
    title: s.title,
    unlocked: (s.stepOrder || 0) <= currentHuntStep,
    clueText: (s.stepOrder || 0) === currentHuntStep && currentHuntStep > 0 ? s.clueText : null,
  }));

  const sideQuestObj = currentPlayer?.sideQuestKey
    ? preset.sideQuests.find((sq) => sq.key === currentPlayer.sideQuestKey) || preset.sideQuests[0]
    : null;

  const bingoGrid = currentPlayer ? getBingoGridForPlayer(currentPlayer.token, config.flavor) : preset.bingoTiles.slice(0, 16);

  return {
    event,
    config: {
      enabled: config.enabled,
      flavor: config.flavor,
      flavorLabel: preset.label,
      tagline: config.tagline || preset.tagline,
      passTitle: preset.passTitle,
      passSubtitle: preset.passSubtitle,
      brideSideLabel: config.brideSideLabel,
      groomSideLabel: config.groomSideLabel,
      wifiName: config.wifiName,
      screenMode: config.screenMode,
      activeSlide: config.activeSlide,
      cycleSeconds: config.cycleSeconds,
      finaleStage: config.finaleStage,
      finaleSnapshot: config.finaleSnapshotJson,
      vibeOptions: preset.vibeOptions,
      statusOptions: preset.statusOptions,
    },
    instantPhotoCount,
    analytics,
    leaderboards,
    hunt: {
      totalSteps: huntSpots.length,
      steps: safeHuntProgress,
    },
    trapSpots: spots
      .filter((s) => s.kind === 'trap')
      .map((s) => ({
        id: s.id,
        code: s.code,
        title: s.title,
        hook: s.hook,
        memeEmoji: s.memeEmoji,
        hasRating: s.hasRating,
        stats: analytics.spotStats[s.id] || { totalScans: 0, choices: {}, ratingSum: 0, ratingCount: 0 },
      })),
    polls: summarizePolls(polls, bets, currentPlayer?.id || null),
    wallPosts: approvedPosts.map((post) => ({
      ...post,
      votedByMe: myVotedIds.includes(post.id),
    })),
    myWallPosts,
    myScans,
    player: currentPlayer
      ? {
          id: currentPlayer.id,
          token: currentPlayer.token,
          displayName: currentPlayer.displayName,
          squad: currentPlayer.squad,
          vibePick: currentPlayer.vibePick,
          statusPick: currentPlayer.statusPick,
          points: currentPlayer.points,
          coins: currentPlayer.coins,
          huntStep: currentPlayer.huntStep,
          huntStartedAt: currentPlayer.huntStartedAt,
          huntCompletedAt: currentPlayer.huntCompletedAt,
          huntElapsedMs: currentPlayer.huntElapsedMs,
          sideQuest: sideQuestObj ? { ...sideQuestObj, done: currentPlayer.sideQuestDone } : null,
          bingoGrid,
          bingoState: Array.isArray(currentPlayer.bingoState) ? currentPlayer.bingoState : [],
          bingoCompletedAt: currentPlayer.bingoCompletedAt,
          aiPhotoMatches: currentPlayer.aiPhotoMatches || 0,
          createdAt: currentPlayer.createdAt,
        }
      : null,
  };
}

async function joinOrUpdatePlayer(eventSlug, payload, io) {
  const event = await resolveEventBySlug(eventSlug);
  const config = await ensureConfigAndSeed(event.id);
  const preset = getPreset(config.flavor);

  const displayName = String(payload?.displayName || '').trim().slice(0, 80);
  if (!displayName) throw makeError('Please enter your display name', 400);

  const squad = String(payload?.squad || 'Friends').trim().slice(0, 60);
  const vibePick = payload?.vibePick ? String(payload.vibePick).trim().slice(0, 100) : null;
  const statusPick = payload?.statusPick ? String(payload.statusPick).trim().slice(0, 100) : null;
  const existingToken = payload?.token ? String(payload.token).trim() : null;

  let player = null;
  if (existingToken) {
    player = await prisma.eventEngagementPlayer.findFirst({
      where: { eventId: event.id, token: existingToken },
    });
  }

  if (player) {
    player = await prisma.eventEngagementPlayer.update({
      where: { id: player.id },
      data: { displayName, squad, vibePick, statusPick },
    });
  } else {
    const token = crypto.randomUUID();
    const randomQuest = preset.sideQuests[Math.floor(Math.random() * preset.sideQuests.length)];
    player = await prisma.eventEngagementPlayer.create({
      data: {
        eventId: event.id,
        token,
        displayName,
        squad,
        vibePick,
        statusPick,
        points: 50,
        coins: 1000,
        sideQuestKey: randomQuest?.key || null,
      },
    });
    emitToEngage(io, event.id, 'engage:update', { type: 'player_joined', displayName, squad });
  }

  return { token: player.token, state: await getPublicState(eventSlug, player.token) };
}

async function getSpotDetails(eventSlug, code, playerToken = null) {
  const event = await resolveEventBySlug(eventSlug);
  const config = await ensureConfigAndSeed(event.id);
  const normalizedCode = String(code || '').trim().toUpperCase();

  const spot = await prisma.eventQrSpot.findUnique({
    where: { eventId_code: { eventId: event.id, code: normalizedCode } },
  });
  if (!spot || !spot.isActive) {
    throw makeError('QR spot not found or inactive', 404, 'SPOT_NOT_FOUND');
  }

  const [scans, totalHuntSteps, player] = await Promise.all([
    prisma.eventSpotScan.findMany({ where: { eventId: event.id, spotId: spot.id } }),
    prisma.eventQrSpot.count({ where: { eventId: event.id, kind: 'hunt', isActive: true } }),
    playerToken
      ? prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token: playerToken } })
      : Promise.resolve(null),
  ]);

  const choiceCounts = {};
  let ratingSum = 0;
  let ratingCount = 0;
  let myScan = null;
  for (const s of scans) {
    if (s.choice) choiceCounts[s.choice] = (choiceCounts[s.choice] || 0) + 1;
    if (typeof s.rating === 'number') {
      ratingSum += s.rating;
      ratingCount += 1;
    }
    if (player && s.playerId === player.id) {
      myScan = { choice: s.choice, rating: s.rating };
    }
  }

  const canRevealClue = spot.kind !== 'hunt' || (player && player.huntStep >= (spot.stepOrder || 0));

  return {
    event,
    flavor: config.flavor,
    spot: {
      id: spot.id,
      code: spot.code,
      kind: spot.kind,
      stepOrder: spot.stepOrder,
      totalHuntSteps,
      title: spot.title,
      hook: spot.hook,
      memeTagline: spot.memeTagline,
      memeEmoji: spot.memeEmoji,
      memeImageUrl: spot.memeImageUrl,
      clueText: canRevealClue ? spot.clueText : null,
      pollQuestion: spot.pollQuestion,
      pollOptions: Array.isArray(spot.pollOptions) ? spot.pollOptions : [],
      hasRating: spot.hasRating,
      pointsReward: spot.pointsReward,
    },
    stats: {
      totalScans: scans.length,
      choiceCounts,
      avgRating: ratingCount > 0 ? Number((ratingSum / ratingCount).toFixed(2)) : null,
      ratingCount,
    },
    myScan,
    player: player
      ? {
          id: player.id,
          token: player.token,
          displayName: player.displayName,
          squad: player.squad,
          points: player.points,
          huntStep: player.huntStep,
          huntElapsedMs: player.huntElapsedMs,
          huntCompleted: Boolean(player.huntCompletedAt),
        }
      : null,
  };
}

async function interactWithSpot(eventSlug, code, payload, io) {
  const event = await resolveEventBySlug(eventSlug);
  const config = await ensureConfigAndSeed(event.id);
  const normalizedCode = String(code || '').trim().toUpperCase();
  const token = String(payload?.token || '').trim();
  if (!token) throw makeError('Join first with your name to unlock points!', 401, 'PLAYER_REQUIRED');

  const player = await prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } });
  if (!player) throw makeError('Player profile not found — please join again.', 401, 'PLAYER_REQUIRED');

  const spot = await prisma.eventQrSpot.findUnique({
    where: { eventId_code: { eventId: event.id, code: normalizedCode } },
  });
  if (!spot || !spot.isActive) throw makeError('QR code not found for this event', 404, 'SPOT_NOT_FOUND');

  // ── Sequential Treasure Hunt logic ──
  if (spot.kind === 'hunt') {
    const totalSteps = await prisma.eventQrSpot.count({
      where: { eventId: event.id, kind: 'hunt', isActive: true },
    });
    const step = Number(spot.stepOrder || 1);

    if (step <= player.huntStep) {
      return {
        status: 'already_cleared',
        message: `You already cleared Checkpoint #${step}! Follow your latest clue.`,
        clueText: spot.clueText,
        stepOrder: step,
        totalSteps,
        huntCompleted: Boolean(player.huntCompletedAt),
        elapsedMs: player.huntElapsedMs,
        pointsAwarded: 0,
      };
    }

    if (step > player.huntStep + 1) {
      const msg =
        config.flavor === 'it_btech'
          ? `403 Forbidden: Clear backlog #${player.huntStep + 1} first before pushing to #${step}!`
          : `Hold up! No skipping the line — unlock Checkpoint #${player.huntStep + 1} first!`;
      throw makeError(msg, 403, 'OUT_OF_ORDER', {
        requiredStep: player.huntStep + 1,
        attemptedStep: step,
      });
    }

    // Grab previous #1 holder to detect overtake drama
    const prevLeader = await prisma.eventEngagementPlayer.findFirst({
      where: { eventId: event.id, huntStep: { gt: 0 }, id: { not: player.id } },
      orderBy: [{ huntStep: 'desc' }, { huntElapsedMs: 'asc' }],
    });

    const now = new Date();
    const startedAt = step === 1 || !player.huntStartedAt ? now : player.huntStartedAt;
    const isComplete = step >= totalSteps;
    const elapsedMs = step === 1 ? 0 : Math.max(1000, now.getTime() - new Date(startedAt).getTime());

    const updated = await prisma.$transaction(async (tx) => {
      await tx.eventSpotScan.upsert({
        where: { spotId_playerId: { spotId: spot.id, playerId: player.id } },
        update: {},
        create: { eventId: event.id, spotId: spot.id, playerId: player.id },
      });
      return tx.eventEngagementPlayer.update({
        where: { id: player.id },
        data: {
          huntStep: step,
          huntStartedAt: startedAt,
          huntCompletedAt: isComplete ? now : null,
          huntElapsedMs: step === 1 ? null : elapsedMs,
          points: { increment: spot.pointsReward || 100 },
        },
      });
    });

    const overtook =
      !prevLeader ||
      step > prevLeader.huntStep ||
      (step === prevLeader.huntStep &&
        updated.huntElapsedMs != null &&
        prevLeader.huntElapsedMs != null &&
        updated.huntElapsedMs < prevLeader.huntElapsedMs);

    const alertText = isComplete
      ? `🏆 ${updated.displayName} FINISHED the Treasure Hunt in ${Math.round(elapsedMs / 1000)}s!`
      : overtook && prevLeader
      ? `🔥 ${updated.displayName} just overtook ${prevLeader.displayName} at Checkpoint #${step}!`
      : `⚡ ${updated.displayName} unlocked Checkpoint #${step}/${totalSteps}!`;

    emitToEngage(io, event.id, 'engage:overtake', {
      message: alertText,
      playerName: updated.displayName,
      step,
      totalSteps,
      completed: isComplete,
      elapsedMs,
    });
    emitToEngage(io, event.id, 'engage:update', { type: 'hunt_progress', step, completed: isComplete });

    return {
      status: isComplete ? 'hunt_completed' : 'checkpoint_cleared',
      message: isComplete
        ? `MISSION COMPLETE! Finished in ${Math.round(elapsedMs / 1000)}s!`
        : `Checkpoint #${step} unlocked! +${spot.pointsReward} Aura pts`,
      clueText: spot.clueText,
      stepOrder: step,
      totalSteps,
      huntCompleted: isComplete,
      elapsedMs: updated.huntElapsedMs,
      pointsAwarded: spot.pointsReward,
    };
  }

  // ── Meme Trap / Poll / Rating logic ──
  const choice = payload?.choice ? String(payload.choice).trim().slice(0, 160) : null;
  const ratingRaw = payload?.rating != null ? Number(payload.rating) : null;
  const rating =
    ratingRaw != null && Number.isFinite(ratingRaw) && ratingRaw >= 1 && ratingRaw <= 5
      ? Math.round(ratingRaw)
      : null;

  const existing = await prisma.eventSpotScan.findUnique({
    where: { spotId_playerId: { spotId: spot.id, playerId: player.id } },
  });

  await prisma.eventSpotScan.upsert({
    where: { spotId_playerId: { spotId: spot.id, playerId: player.id } },
    update: {
      ...(choice !== null ? { choice } : {}),
      ...(rating !== null ? { rating } : {}),
    },
    create: {
      eventId: event.id,
      spotId: spot.id,
      playerId: player.id,
      choice,
      rating,
    },
  });

  let pointsAwarded = 0;
  if (!existing) {
    pointsAwarded = spot.pointsReward || 50;
    await prisma.eventEngagementPlayer.update({
      where: { id: player.id },
      data: { points: { increment: pointsAwarded } },
    });
  }

  emitToEngage(io, event.id, 'engage:update', { type: 'spot_scan', spotCode: spot.code });

  return {
    status: existing ? 'updated' : 'recorded',
    message: existing ? 'Vote updated!' : `Locked in! +${pointsAwarded} Aura pts`,
    pointsAwarded,
    choice,
    rating,
  };
}

async function completeSideQuest(eventSlug, token, io) {
  const event = await resolveEventBySlug(eventSlug);
  const player = await prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } });
  if (!player) throw makeError('Player not found', 401, 'PLAYER_REQUIRED');
  if (player.sideQuestDone) return { alreadyDone: true, pointsAwarded: 0 };

  await prisma.eventEngagementPlayer.update({
    where: { id: player.id },
    data: {
      sideQuestDone: true,
      points: { increment: SIDE_QUEST_BONUS },
    },
  });
  emitToEngage(io, event.id, 'engage:update', { type: 'side_quest', displayName: player.displayName });
  return { alreadyDone: false, pointsAwarded: SIDE_QUEST_BONUS };
}

async function toggleBingoTile(eventSlug, token, index, io) {
  const event = await resolveEventBySlug(eventSlug);
  const idx = Number(index);
  if (!Number.isInteger(idx) || idx < 0 || idx > 15) throw makeError('Invalid Bingo tile', 400);

  const player = await prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } });
  if (!player) throw makeError('Player not found', 401, 'PLAYER_REQUIRED');

  const current = Array.isArray(player.bingoState) ? [...player.bingoState] : [];
  const pos = current.indexOf(idx);
  if (pos >= 0) current.splice(pos, 1);
  else current.push(idx);

  const winningLine = detectBingoLine(current);
  const newlyCompleted = Boolean(winningLine && !player.bingoCompletedAt);

  await prisma.eventEngagementPlayer.update({
    where: { id: player.id },
    data: {
      bingoState: current,
      ...(newlyCompleted
        ? { bingoCompletedAt: new Date(), points: { increment: BINGO_BONUS } }
        : {}),
    },
  });

  if (newlyCompleted) {
    emitToEngage(io, event.id, 'engage:overtake', {
      message: `🎯 ${player.displayName} hit BINGO! +${BINGO_BONUS} Aura pts!`,
    });
    emitToEngage(io, event.id, 'engage:update', { type: 'bingo_win', displayName: player.displayName });
  }

  return {
    bingoState: current,
    winningLine,
    newlyCompleted,
    pointsAwarded: newlyCompleted ? BINGO_BONUS : 0,
  };
}

async function placePollBet(eventSlug, pollId, payload, io) {
  const event = await resolveEventBySlug(eventSlug);
  const token = String(payload?.token || '').trim();
  const pick = String(payload?.pick || '').toUpperCase();
  const amount = Math.round(Number(payload?.amount || 0));

  if (pick !== 'A' && pick !== 'B') throw makeError('Pick must be A or B', 400);
  if (!Number.isFinite(amount) || amount < 50 || amount > 5000) {
    throw makeError('Bet amount must be between 50 and 5000 coins', 400);
  }

  const result = await prisma.$transaction(async (tx) => {
    const player = await tx.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } });
    if (!player) throw makeError('Please join first to place predictions!', 401, 'PLAYER_REQUIRED');

    const poll = await tx.eventLivePoll.findFirst({ where: { id: Number(pollId), eventId: event.id } });
    if (!poll) throw makeError('Poll not found', 404);
    if (poll.status !== 'open') throw makeError('Betting is closed for this round', 409, 'POLL_CLOSED');

    const existing = await tx.eventLiveBet.findUnique({
      where: { pollId_playerId: { pollId: poll.id, playerId: player.id } },
    });
    if (existing) throw makeError('You already locked a bet on this round!', 409, 'ALREADY_BET');
    if (player.coins < amount) throw makeError('Not enough Wedding Coins!', 400, 'INSUFFICIENT_COINS');

    await tx.eventEngagementPlayer.update({
      where: { id: player.id },
      data: { coins: { decrement: amount } },
    });
    const bet = await tx.eventLiveBet.create({
      data: { pollId: poll.id, playerId: player.id, pick, amount },
    });
    return { bet, coinsLeft: player.coins - amount };
  });

  emitToEngage(io, event.id, 'engage:update', { type: 'poll_bet', pollId: Number(pollId) });
  return result;
}

async function createWallPost(eventSlug, payload, io) {
  const event = await resolveEventBySlug(eventSlug);
  const token = String(payload?.token || '').trim();
  const title = String(payload?.title || '').trim().slice(0, 140);
  const body = payload?.body ? String(payload.body).trim().slice(0, 500) : null;
  const postType = ['hot_take', 'bug_report', 'feature_request', 'blessing', 'caption'].includes(payload?.postType)
    ? payload.postType
    : 'hot_take';
  const priority = ['P0-Blocker', 'P1-Critical', 'P2-Normal', 'P3-Low'].includes(payload?.priority)
    ? payload.priority
    : 'P2-Normal';
  const target = ['Bride', 'Groom', 'Both'].includes(payload?.target) ? payload.target : 'Both';

  if (!title) throw makeError('Please write a short title or headline!', 400);

  const player = token
    ? await prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } })
    : null;
  if (!player) throw makeError('Please join first to post on the wall!', 401, 'PLAYER_REQUIRED');

  const post = await prisma.eventWallPost.create({
    data: {
      eventId: event.id,
      playerId: player.id,
      authorName: player.displayName,
      postType,
      priority,
      target,
      title,
      body,
      // STRICT MODERATION: always pending until organizer approves!
      status: 'pending',
    },
  });

  await prisma.eventEngagementPlayer.update({
    where: { id: player.id },
    data: { points: { increment: WALL_POST_POINTS } },
  });

  emitToEngage(io, event.id, 'engage:moderation_pending', { postId: post.id });
  return { post, message: 'Submitted! Waiting for quick moderator approval before hitting the LED screen.' };
}

async function toggleWallVote(eventSlug, postId, token, io) {
  const event = await resolveEventBySlug(eventSlug);
  const player = await prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } });
  if (!player) throw makeError('Join first to upvote!', 401, 'PLAYER_REQUIRED');

  const post = await prisma.eventWallPost.findFirst({
    where: { id: Number(postId), eventId: event.id, status: 'approved' },
  });
  if (!post) throw makeError('Post not found', 404);

  const existing = await prisma.eventWallVote.findUnique({
    where: { postId_playerId: { postId: post.id, playerId: player.id } },
  });

  const result = await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.eventWallVote.delete({
        where: { postId_playerId: { postId: post.id, playerId: player.id } },
      });
      const updated = await tx.eventWallPost.update({
        where: { id: post.id },
        data: { votesCount: { decrement: 1 } },
      });
      return { voted: false, votesCount: Math.max(0, updated.votesCount) };
    }
    await tx.eventWallVote.create({ data: { postId: post.id, playerId: player.id } });
    const updated = await tx.eventWallPost.update({
      where: { id: post.id },
      data: { votesCount: { increment: 1 } },
    });
    await tx.eventEngagementPlayer.update({
      where: { id: player.id },
      data: { points: { increment: VOTE_POINTS } },
    });
    return { voted: true, votesCount: updated.votesCount };
  });

  emitToEngage(io, event.id, 'engage:update', { type: 'wall_vote', postId: post.id });
  return result;
}

async function sendLiveReaction(eventSlug, emoji, senderName, io) {
  const event = await resolveEventBySlug(eventSlug);
  const safeEmoji = ALLOWED_EMOJIS.has(emoji) ? emoji : '🔥';
  emitToEngage(io, event.id, 'engage:reaction', {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    emoji: safeEmoji,
    senderName: senderName ? String(senderName).slice(0, 30) : null,
    x: 10 + Math.floor(Math.random() * 80),
    ts: Date.now(),
  });
  return { ok: true, emoji: safeEmoji };
}

async function getPlayerWrapped(eventSlug, token, aiMatchHint = null) {
  const event = await resolveEventBySlug(eventSlug);
  const config = await ensureConfigAndSeed(event.id);
  const player = await prisma.eventEngagementPlayer.findFirst({ where: { eventId: event.id, token } });
  if (!player) throw makeError('Player not found', 404);

  if (aiMatchHint != null && Number.isFinite(Number(aiMatchHint)) && Number(aiMatchHint) > player.aiPhotoMatches) {
    await prisma.eventEngagementPlayer.update({
      where: { id: player.id },
      data: { aiPhotoMatches: Math.min(999, Math.round(Number(aiMatchHint))) },
    });
    player.aiPhotoMatches = Math.min(999, Math.round(Number(aiMatchHint)));
  }

  const [allPlayers, scansCount, wallPostsCount, betsCount, totalEventPhotos] = await Promise.all([
    prisma.eventEngagementPlayer.findMany({
      where: { eventId: event.id },
      select: { id: true, points: true, huntStep: true, huntElapsedMs: true },
    }),
    prisma.eventSpotScan.count({ where: { playerId: player.id } }),
    prisma.eventWallPost.count({ where: { playerId: player.id } }),
    prisma.eventLiveBet.count({ where: { playerId: player.id } }),
    prisma.instantPhoto.count({ where: { eventId: event.id } }),
  ]);

  const sortedByPoints = [...allPlayers].sort((a, b) => b.points - a.points);
  const rank = Math.max(1, sortedByPoints.findIndex((p) => p.id === player.id) + 1);
  const percentile = allPlayers.length > 1
    ? Math.max(1, Math.round(((allPlayers.length - rank) / allPlayers.length) * 100))
    : 100;

  const stats = {
    points: player.points,
    coins: player.coins,
    rank,
    totalPlayers: allPlayers.length,
    topPercent: Math.max(1, 100 - percentile + 1),
    scansCount,
    wallPostsCount,
    betsCount,
    huntStep: player.huntStep,
    huntCompleted: Boolean(player.huntCompletedAt),
    huntElapsedMs: player.huntElapsedMs,
    bingoCompleted: Boolean(player.bingoCompletedAt),
    aiPhotoMatches: player.aiPhotoMatches,
    totalEventPhotos,
  };

  return {
    event,
    flavor: config.flavor,
    player: {
      displayName: player.displayName,
      squad: player.squad,
      createdAt: player.createdAt,
    },
    persona: computePersona(stats),
    stats,
  };
}

async function buildFinaleSnapshot(eventId) {
  const [players, approvedPosts, totalPhotos, totalIndexedFaces, scans] = await Promise.all([
    prisma.eventEngagementPlayer.findMany({ where: { eventId } }),
    prisma.eventWallPost.findMany({
      where: { eventId, status: 'approved' },
      orderBy: [{ votesCount: 'desc' }, { createdAt: 'desc' }],
      take: 3,
    }),
    prisma.instantPhoto.count({ where: { eventId } }),
    prisma.instantPhotoFace.count({ where: { eventId } }),
    prisma.eventSpotScan.findMany({ where: { eventId } }),
  ]);

  const totalHuntSteps = await prisma.eventQrSpot.count({
    where: { eventId, kind: 'hunt', isActive: true },
  });
  const leaderboards = buildLeaderboards(players, totalHuntSteps);
  const paparazzi = [...players]
    .filter((p) => p.aiPhotoMatches > 0)
    .sort((a, b) => b.aiPhotoMatches - a.aiPhotoMatches)
    .slice(0, 3)
    .map((p, i) => ({
      rank: i + 1,
      displayName: p.displayName,
      squad: p.squad,
      aiPhotoMatches: p.aiPhotoMatches,
    }));

  const squadPoints = {};
  for (const p of players) {
    squadPoints[p.squad] = (squadPoints[p.squad] || 0) + p.points;
  }
  const topSquad = Object.entries(squadPoints)
    .map(([label, points]) => ({ label, points }))
    .sort((a, b) => b.points - a.points)[0] || null;

  return {
    generatedAt: new Date().toISOString(),
    totalPlayers: players.length,
    totalScans: scans.length,
    totalPhotos,
    totalIndexedFaces,
    huntChampions: leaderboards.huntTop.slice(0, 3),
    auraMvps: leaderboards.auraTop.slice(0, 3),
    predictionGurus: leaderboards.coinsTop.slice(0, 3),
    paparazzi,
    topWallPosts: approvedPosts.map((p) => ({
      id: p.id,
      title: p.title,
      authorName: p.authorName,
      votesCount: p.votesCount,
      postType: p.postType,
    })),
    topSquad,
  };
}

// ── Organizer Management Functions ────────────────────────────────────

async function getManageDashboard(eventId, user) {
  const event = await assertEventAccess(eventId, user);
  const config = await ensureConfigAndSeed(event.id);
  const [players, spots, scans, polls, bets, allPosts, totalPhotos] = await Promise.all([
    prisma.eventEngagementPlayer.findMany({ where: { eventId: event.id }, orderBy: { points: 'desc' } }),
    prisma.eventQrSpot.findMany({
      where: { eventId: event.id },
      orderBy: [{ kind: 'asc' }, { stepOrder: 'asc' }, { id: 'asc' }],
    }),
    prisma.eventSpotScan.findMany({ where: { eventId: event.id } }),
    prisma.eventLivePoll.findMany({ where: { eventId: event.id }, orderBy: { createdAt: 'desc' } }),
    prisma.eventLiveBet.findMany({ where: { poll: { eventId: event.id } } }),
    prisma.eventWallPost.findMany({ where: { eventId: event.id }, orderBy: { createdAt: 'desc' } }),
    prisma.instantPhoto.count({ where: { eventId: event.id } }),
  ]);

  const huntCount = spots.filter((s) => s.kind === 'hunt' && s.isActive).length;

  return {
    event,
    config,
    flavors: listFlavors(),
    totalPhotos,
    analytics: summarizeAnalytics(players, scans, spots),
    leaderboards: buildLeaderboards(players, huntCount),
    spots,
    polls: summarizePolls(polls, bets),
    wallPosts: {
      pending: allPosts.filter((p) => p.status === 'pending'),
      approved: allPosts.filter((p) => p.status === 'approved'),
      rejected: allPosts.filter((p) => p.status === 'rejected'),
    },
  };
}

async function bootstrapEngagement(eventId, user, payload, io) {
  const event = await assertEventAccess(eventId, user);
  const flavor = payload?.flavor || 'genz_tollywood';
  const resetSpots = Boolean(payload?.resetSpots);
  await ensureConfigAndSeed(event.id, flavor, resetSpots);
  emitToEngage(io, event.id, 'engage:update', { type: 'config_updated' });
  return getManageDashboard(event.id, user);
}

async function updateConfig(eventId, user, payload, io) {
  const event = await assertEventAccess(eventId, user);
  await ensureConfigAndSeed(event.id);
  const allowed = {};
  if (typeof payload.enabled === 'boolean') allowed.enabled = payload.enabled;
  if (typeof payload.flavor === 'string') allowed.flavor = payload.flavor;
  if (payload.tagline !== undefined) allowed.tagline = payload.tagline ? String(payload.tagline).slice(0, 200) : null;
  if (payload.brideSideLabel) allowed.brideSideLabel = String(payload.brideSideLabel).slice(0, 60);
  if (payload.groomSideLabel) allowed.groomSideLabel = String(payload.groomSideLabel).slice(0, 60);
  if (payload.wifiName !== undefined) allowed.wifiName = payload.wifiName ? String(payload.wifiName).slice(0, 120) : null;
  if (payload.wifiPassword !== undefined) allowed.wifiPassword = payload.wifiPassword ? String(payload.wifiPassword).slice(0, 120) : null;
  if (payload.cycleSeconds != null) {
    allowed.cycleSeconds = Math.max(8, Math.min(60, Math.round(Number(payload.cycleSeconds))));
  }

  const config = await prisma.eventEngagementConfig.update({ where: { eventId: event.id }, data: allowed });
  emitToEngage(io, event.id, 'engage:config', { config });
  return config;
}

async function updateScreenState(eventId, user, payload, io) {
  const event = await assertEventAccess(eventId, user);
  await ensureConfigAndSeed(event.id);
  const data = {};
  if (['auto', 'pinned', 'finale'].includes(payload.screenMode)) data.screenMode = payload.screenMode;
  if (['analytics', 'hunt', 'polls', 'wall', 'reactions'].includes(payload.activeSlide)) data.activeSlide = payload.activeSlide;
  if (payload.cycleSeconds != null) {
    data.cycleSeconds = Math.max(8, Math.min(60, Math.round(Number(payload.cycleSeconds))));
  }
  const config = await prisma.eventEngagementConfig.update({ where: { eventId: event.id }, data });
  emitToEngage(io, event.id, 'engage:screen', {
    screenMode: config.screenMode,
    activeSlide: config.activeSlide,
    cycleSeconds: config.cycleSeconds,
    finaleStage: config.finaleStage,
  });
  return config;
}

async function triggerFinale(eventId, user, stage, io) {
  const event = await assertEventAccess(eventId, user);
  await ensureConfigAndSeed(event.id);
  const validStage = ['idle', 'countdown', 'revealed'].includes(stage) ? stage : 'countdown';
  const snapshot = validStage === 'idle' ? {} : await buildFinaleSnapshot(event.id);

  const config = await prisma.eventEngagementConfig.update({
    where: { eventId: event.id },
    data: {
      screenMode: validStage === 'idle' ? 'auto' : 'finale',
      finaleStage: validStage,
      finaleSnapshotJson: snapshot,
    },
  });

  emitToEngage(io, event.id, 'engage:finale', {
    finaleStage: validStage,
    finaleSnapshot: snapshot,
  });
  return config;
}

async function moderateWallPost(eventId, user, postId, status, io) {
  const event = await assertEventAccess(eventId, user);
  if (!['approved', 'rejected', 'pending'].includes(status)) throw makeError('Invalid status', 400);
  const post = await prisma.eventWallPost.findFirst({ where: { id: Number(postId), eventId: event.id } });
  if (!post) throw makeError('Post not found', 404);

  const updated = await prisma.eventWallPost.update({ where: { id: post.id }, data: { status } });
  emitToEngage(io, event.id, 'engage:update', { type: 'wall_moderated', postId: updated.id, status });
  return updated;
}

async function createPoll(eventId, user, payload, io) {
  const event = await assertEventAccess(eventId, user);
  const title = String(payload.title || '').trim().slice(0, 160);
  const optionA = String(payload.optionA || '').trim().slice(0, 100);
  const optionB = String(payload.optionB || '').trim().slice(0, 100);
  if (!title || !optionA || !optionB) throw makeError('Title and both options are required', 400);

  const poll = await prisma.eventLivePoll.create({
    data: {
      eventId: event.id,
      title,
      description: payload.description ? String(payload.description).slice(0, 280) : null,
      optionA,
      optionB,
      status: ['draft', 'open'].includes(payload.status) ? payload.status : 'open',
    },
  });
  emitToEngage(io, event.id, 'engage:update', { type: 'poll_created', pollId: poll.id });
  return poll;
}

async function updatePollStatus(eventId, user, pollId, payload, io) {
  const event = await assertEventAccess(eventId, user);
  const poll = await prisma.eventLivePoll.findFirst({ where: { id: Number(pollId), eventId: event.id } });
  if (!poll) throw makeError('Poll not found', 404);

  const nextStatus = payload.status;
  if (!['draft', 'open', 'locked', 'resolved'].includes(nextStatus)) throw makeError('Invalid poll status', 400);

  if (nextStatus === 'resolved') {
    const winner = String(payload.winner || '').toUpperCase();
    if (winner !== 'A' && winner !== 'B') throw makeError('Winner must be A or B', 400);
    if (poll.status === 'resolved') throw makeError('Poll already resolved', 409);

    const updated = await prisma.$transaction(async (tx) => {
      const bets = await tx.eventLiveBet.findMany({ where: { pollId: poll.id } });
      let poolA = 0;
      let poolB = 0;
      for (const b of bets) {
        if (b.pick === 'A') poolA += b.amount;
        else poolB += b.amount;
      }
      const totalPool = poolA + poolB;
      const winningPool = winner === 'A' ? poolA : poolB;

      for (const b of bets) {
        if (b.pick === winner) {
          const share = winningPool > 0 ? (b.amount / winningPool) * totalPool : b.amount;
          // Guarantee winners always get at least 2x if only one side bet, or proportional pot split
          const payout = Math.max(b.amount * 2, Math.round(share));
          await tx.eventLiveBet.update({ where: { id: b.id }, data: { payout } });
          await tx.eventEngagementPlayer.update({
            where: { id: b.playerId },
            data: { coins: { increment: payout }, points: { increment: 100 } },
          });
        } else {
          await tx.eventLiveBet.update({ where: { id: b.id }, data: { payout: 0 } });
        }
      }

      return tx.eventLivePoll.update({
        where: { id: poll.id },
        data: { status: 'resolved', winner, resolvedAt: new Date() },
      });
    });

    emitToEngage(io, event.id, 'engage:overtake', {
      message: `🎉 Result: "${poll.title}" → ${winner === 'A' ? poll.optionA : poll.optionB} won!`,
    });
    emitToEngage(io, event.id, 'engage:update', { type: 'poll_resolved', pollId: poll.id });
    return updated;
  }

  const updated = await prisma.eventLivePoll.update({
    where: { id: poll.id },
    data: { status: nextStatus },
  });
  emitToEngage(io, event.id, 'engage:update', { type: 'poll_status', pollId: poll.id, status: nextStatus });
  return updated;
}

async function createOrUpdateSpot(eventId, user, spotId, payload, io) {
  const event = await assertEventAccess(eventId, user);
  const code = String(payload.code || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
  if (!code || !payload.title || !payload.hook) {
    throw makeError('Code, title, and poster hook are required', 400);
  }
  const data = {
    code,
    kind: ['trap', 'hunt'].includes(payload.kind) ? payload.kind : 'trap',
    stepOrder: payload.stepOrder != null ? Number(payload.stepOrder) : null,
    title: String(payload.title).slice(0, 120),
    hook: String(payload.hook).slice(0, 180),
    memeTagline: payload.memeTagline ? String(payload.memeTagline).slice(0, 240) : null,
    memeEmoji: payload.memeEmoji ? String(payload.memeEmoji).slice(0, 16) : null,
    memeImageUrl: payload.memeImageUrl ? String(payload.memeImageUrl).slice(0, 500) : null,
    clueText: payload.clueText ? String(payload.clueText) : null,
    pollQuestion: payload.pollQuestion ? String(payload.pollQuestion).slice(0, 220) : null,
    pollOptions: Array.isArray(payload.pollOptions) ? payload.pollOptions.slice(0, 6) : [],
    hasRating: Boolean(payload.hasRating),
    pointsReward: Math.max(10, Math.min(1000, Math.round(Number(payload.pointsReward || 50)))),
    isActive: payload.isActive !== false,
  };

  let spot;
  if (spotId) {
    const existing = await prisma.eventQrSpot.findFirst({ where: { id: Number(spotId), eventId: event.id } });
    if (!existing) throw makeError('QR spot not found for this event', 404, 'SPOT_NOT_FOUND');
    spot = await prisma.eventQrSpot.update({ where: { id: existing.id }, data });
  } else {
    spot = await prisma.eventQrSpot.create({ data: { ...data, eventId: event.id } });
  }

  emitToEngage(io, event.id, 'engage:update', { type: 'spots_updated' });
  return spot;
}

async function deleteSpot(eventId, user, spotId, io) {
  const event = await assertEventAccess(eventId, user);
  await prisma.eventQrSpot.deleteMany({ where: { id: Number(spotId), eventId: event.id } });
  emitToEngage(io, event.id, 'engage:update', { type: 'spots_updated' });
  return { deleted: true };
}

async function generateQrDataUrl(text) {
  return QRCode.toDataURL(String(text), {
    margin: 1,
    width: 360,
    errorCorrectionLevel: 'M',
    color: { dark: '#1a0b10', light: '#ffffff' },
  });
}

async function getQrPack(eventId, user, baseUrl) {
  const event = await assertEventAccess(eventId, user);
  const config = await ensureConfigAndSeed(event.id);
  const spots = await prisma.eventQrSpot.findMany({
    where: { eventId: event.id, isActive: true },
    orderBy: [{ kind: 'asc' }, { stepOrder: 'asc' }, { id: 'asc' }],
  });

  const origin = String(baseUrl || process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/+$/, '');
  const cards = [];

  const joinUrl = `${origin}/public/${event.slug}/play`;
  cards.push({
    id: 'join',
    category: 'MAIN HUB',
    title: 'Join Live Wedding Games',
    hook: 'Scan to get your VIP Pass, Secret Quest & Live Polls!',
    badge: 'NO LOGIN NEEDED',
    url: joinUrl,
    qrDataUrl: await generateQrDataUrl(joinUrl),
  });

  const photoUrl = `${origin}/live-photos/${event.id}`;
  cards.push({
    id: 'photos',
    category: 'AI PHOTOS',
    title: 'Find Your Candid Photos',
    hook: 'Snap one selfie — AI finds every photo of you!',
    badge: 'POWERED BY VEDIKA AI',
    url: photoUrl,
    qrDataUrl: await generateQrDataUrl(photoUrl),
  });

  if (config.wifiName) {
    const wifiPayload = `WIFI:T:WPA;S:${config.wifiName};P:${config.wifiPassword || ''};;`;
    cards.push({
      id: 'wifi',
      category: 'VENUE WI-FI',
      title: `Wi-Fi: ${config.wifiName}`,
      hook: 'Scan to connect instantly — zero typing!',
      badge: config.wifiPassword ? `PASS: ${config.wifiPassword}` : 'OPEN NETWORK',
      url: wifiPayload,
      qrDataUrl: await generateQrDataUrl(wifiPayload),
    });
  }

  for (const s of spots) {
    const url = `${origin}/public/${event.slug}/qr/${s.code}`;
    cards.push({
      id: `spot-${s.id}`,
      category: s.kind === 'hunt' ? `HUNT #${s.stepOrder}` : 'MEME TRAP',
      title: s.title,
      hook: s.hook,
      badge: `CODE: ${s.code}`,
      url,
      qrDataUrl: await generateQrDataUrl(url),
    });
  }

  return { event, config, cards };
}

module.exports = {
  getPublicState,
  joinOrUpdatePlayer,
  getSpotDetails,
  interactWithSpot,
  completeSideQuest,
  toggleBingoTile,
  placePollBet,
  createWallPost,
  toggleWallVote,
  sendLiveReaction,
  getPlayerWrapped,
  getManageDashboard,
  bootstrapEngagement,
  updateConfig,
  updateScreenState,
  triggerFinale,
  moderateWallPost,
  createPoll,
  updatePollStatus,
  createOrUpdateSpot,
  deleteSpot,
  getQrPack,
  generateQrDataUrl,
};
