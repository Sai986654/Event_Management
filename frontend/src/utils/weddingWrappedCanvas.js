/**
 * Zero-dependency HTML5 Canvas generators for 9:16 (1080x1920) IG Story cards:
 * 1. Official Entry / "Out of Office: Biryani Leave Approved" VIP Pass
 * 2. Personalized "Wedding Wrapped" Story Card
 */

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function drawFestiveBackdrop(ctx, w, h) {
  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#14080d');
  bg.addColorStop(0.5, '#2d0c18');
  bg.addColorStop(1, '#0d0609');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Marigold glow orbs
  const g1 = ctx.createRadialGradient(180, 260, 40, 180, 260, 480);
  g1.addColorStop(0, 'rgba(245,158,11,0.34)');
  g1.addColorStop(1, 'rgba(245,158,11,0)');
  ctx.fillStyle = g1;
  ctx.fillRect(0, 0, w, h);

  const g2 = ctx.createRadialGradient(w - 140, h - 260, 40, w - 140, h - 260, 520);
  g2.addColorStop(0, 'rgba(225,29,72,0.28)');
  g2.addColorStop(1, 'rgba(225,29,72,0)');
  ctx.fillStyle = g2;
  ctx.fillRect(0, 0, w, h);

  // Subtle decorative border
  ctx.strokeStyle = 'rgba(251, 191, 36, 0.35)';
  ctx.lineWidth = 4;
  roundRect(ctx, 48, 48, w - 96, h - 96, 42);
  ctx.stroke();
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight) {
  const words = String(text || '').split(' ');
  let line = '';
  let cy = y;
  for (let i = 0; i < words.length; i += 1) {
    const test = line ? `${line} ${words[i]}` : words[i];
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = words[i];
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
  return cy;
}

export function renderVipPassDataUrl({ eventTitle, passTitle, passSubtitle, player, venue }) {
  const w = 1080;
  const h = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  drawFestiveBackdrop(ctx, w, h);

  // Header pill
  ctx.fillStyle = 'rgba(251,191,36,0.16)';
  roundRect(ctx, w / 2 - 220, 140, 440, 72, 36);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#fde68a';
  ctx.font = '700 30px monospace';
  ctx.textAlign = 'center';
  ctx.fillText('VEDIKA 360 • LIVE PASS', w / 2, 187);

  // Main Headline
  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 58px sans-serif';
  wrapText(ctx, passTitle || 'VIP CELEBRATION PASS', w / 2, 330, 860, 72);

  // Event name
  ctx.fillStyle = '#fff7ed';
  ctx.font = '700 44px sans-serif';
  wrapText(ctx, eventTitle || 'Celebration Live', w / 2, 540, 840, 56);

  // Ticket card
  ctx.fillStyle = 'rgba(18, 9, 13, 0.85)';
  roundRect(ctx, 110, 680, w - 220, 760, 42);
  ctx.fill();
  ctx.strokeStyle = 'rgba(251,191,36,0.45)';
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#fcd34d';
  ctx.font = '600 28px monospace';
  ctx.fillText('ISSUED TO', w / 2, 790);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 78px sans-serif';
  wrapText(ctx, player?.displayName || 'VIP Guest', w / 2, 890, 760, 86);

  // Squad badge
  ctx.fillStyle = '#be123c';
  roundRect(ctx, w / 2 - 210, 960, 420, 76, 38);
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '700 34px sans-serif';
  ctx.fillText(player?.squad || 'VIP Squad', w / 2, 1010);

  // Details
  ctx.fillStyle = '#fde68a';
  ctx.font = '600 30px monospace';
  ctx.fillText(`VIBE: ${String(player?.vibePick || 'Here for fun').slice(0, 32)}`, w / 2, 1140);
  ctx.fillStyle = '#fecdd3';
  ctx.fillText(`CHECK-IN: ${new Date(player?.createdAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`, w / 2, 1210);

  // Stamp circle
  ctx.save();
  ctx.translate(w / 2, 1335);
  ctx.rotate(-0.08);
  ctx.strokeStyle = '#34d399';
  ctx.lineWidth = 8;
  roundRect(ctx, -230, -52, 460, 104, 18);
  ctx.stroke();
  ctx.fillStyle = '#6ee7b7';
  ctx.font = '800 38px monospace';
  ctx.fillText('✓ APPROVED & VERIFIED', 0, 13);
  ctx.restore();

  // Footer
  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '600 30px sans-serif';
  wrapText(ctx, passSubtitle || 'No login • Pure vibes • Live Leaderboard', w / 2, 1580, 820, 42);

  if (venue) {
    ctx.fillStyle = 'rgba(251,191,36,0.75)';
    ctx.font = '500 28px monospace';
    wrapText(ctx, `VENUE: ${venue}`, w / 2, 1690, 820, 38);
  }

  ctx.fillStyle = 'rgba(255,255,255,0.45)';
  ctx.font = '600 26px monospace';
  ctx.fillText('POWERED BY VEDIKA 360', w / 2, 1810);

  return canvas.toDataURL('image/png');
}

export function renderWrappedDataUrl(wrapped) {
  const w = 1080;
  const h = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');

  drawFestiveBackdrop(ctx, w, h);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fde68a';
  ctx.font = '700 34px monospace';
  ctx.fillText('YOUR 2026', w / 2, 165);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 84px sans-serif';
  ctx.fillText('WEDDING WRAPPED', w / 2, 260);

  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.font = '600 36px sans-serif';
  wrapText(ctx, wrapped?.event?.title || 'Celebration', w / 2, 340, 860, 46);

  // Persona Card
  ctx.fillStyle = 'rgba(251,191,36,0.12)';
  roundRect(ctx, 100, 440, w - 200, 420, 44);
  ctx.fill();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.font = '110px sans-serif';
  ctx.fillText(wrapped?.persona?.badge || '✨', w / 2, 585);

  ctx.fillStyle = '#fcd34d';
  ctx.font = '600 26px monospace';
  ctx.fillText(`${String(wrapped?.player?.displayName || 'GUEST').toUpperCase()} • ${String(wrapped?.player?.squad || '').toUpperCase()}`, w / 2, 650);

  ctx.fillStyle = '#ffffff';
  ctx.font = '800 54px sans-serif';
  wrapText(ctx, wrapped?.persona?.title || 'VIP Vibe Architect', w / 2, 725, 780, 62);

  ctx.fillStyle = '#fecdd3';
  ctx.font = '500 28px sans-serif';
  wrapText(ctx, wrapped?.persona?.blurb || '', w / 2, 800, 760, 38);

  // 4 Stat Grid
  const st = wrapped?.stats || {};
  const tiles = [
    { label: 'AURA POINTS', val: `${st.points || 0}`, sub: `Top ${st.topPercent || 100}% • #${st.rank || 1}` },
    { label: 'QRs SCANNED', val: `${st.scansCount || 0}`, sub: `Hunt ${st.huntStep || 0}/6` },
    { label: 'WEDDING COINS', val: `${st.coins || 1000}`, sub: `${st.betsCount || 0} predictions` },
    { label: 'AI PHOTOS', val: `${st.aiPhotoMatches || 0}`, sub: `of ${st.totalEventPhotos || 0} total` },
  ];

  tiles.forEach((t, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const x = 100 + col * 460;
    const y = 930 + row * 290;
    ctx.fillStyle = 'rgba(18, 9, 13, 0.85)';
    roundRect(ctx, x, y, 420, 250, 34);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251,191,36,0.3)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#fde68a';
    ctx.font = '600 24px monospace';
    ctx.fillText(t.label, x + 210, y + 66);

    ctx.fillStyle = '#fbbf24';
    ctx.font = '800 76px sans-serif';
    ctx.fillText(t.val, x + 210, y + 158);

    ctx.fillStyle = 'rgba(255,255,255,0.68)';
    ctx.font = '500 24px sans-serif';
    ctx.fillText(t.sub, x + 210, y + 210);
  });

  // Bottom badges
  const badges = [];
  if (st.huntCompleted) badges.push('🏆 Hunt Finisher');
  if (st.bingoCompleted) badges.push('🎯 Bingo Winner');
  if ((st.wallPostsCount || 0) > 0) badges.push('🎤 Big Screen Star');
  if (badges.length === 0) badges.push('✨ Core Memory Verified');

  ctx.fillStyle = '#fda4af';
  ctx.font = '700 34px sans-serif';
  ctx.fillText(badges.join('  •  '), w / 2, 1615);

  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '600 28px monospace';
  ctx.fillText('SCREENSHOT & TAG THE COUPLE!', w / 2, 1730);
  ctx.fillStyle = 'rgba(251,191,36,0.6)';
  ctx.font = '600 26px monospace';
  ctx.fillText('VEDIKA 360 • WEDDING WRAPPED', w / 2, 1805);

  return canvas.toDataURL('image/png');
}

export function downloadDataUrl(dataUrl, filename) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
