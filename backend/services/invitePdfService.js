const { chromium } = require('playwright');

let browserPromise = null;

const escapeHtml = (value = '') =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const sanitizeUrl = (value = '') => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^(https?:\/\/|data:image\/)/i.test(raw)) return raw;
  return '';
};

const num = (value, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Lazily launches and reuses a single headless Chromium instance
 * so bulk generation of 100s of personalized PDFs stays fast.
 */
const getBrowser = async () => {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        headless: true,
        args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }

  const browser = await browserPromise;
  if (!browser.isConnected()) {
    browserPromise = null;
    return getBrowser();
  }
  return browser;
};

const closeInvitePdfBrowser = async () => {
  if (!browserPromise) return;
  try {
    const browser = await browserPromise;
    await browser.close();
  } catch (_err) {
    // Ignore close errors during shutdown
  } finally {
    browserPromise = null;
  }
};

/**
 * Converts a resolved invite layout JSON into self-contained HTML
 * with full Telugu/English Unicode support and overflow protection.
 */
const buildDesignHtml = ({ resolvedLayout = {}, pageWidth = 600, pageHeight = 900, scale = 1 }) => {
  const bg = escapeHtml(resolvedLayout.backgroundColor || '#ffffff');
  const orderedElements = Array.isArray(resolvedLayout.elements)
    ? resolvedLayout.elements.slice().sort((a, b) => num(a?.z, 0) - num(b?.z, 0))
    : [];

  const nodes = orderedElements
    .map((el) => {
      if (!el || typeof el !== 'object') return '';

      const x = Math.round(num(el.x, 0) * scale);
      const y = Math.round(num(el.y, 0) * scale);
      const w = Math.max(1, Math.round(num(el.width, 120) * scale));
      const h = Math.max(1, Math.round(num(el.height, 60) * scale));
      const opacity = el.opacity !== undefined ? Math.max(0, Math.min(1, num(el.opacity, 1))) : 1;
      const rotation = num(el.rotation, 0);
      const basePos = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;opacity:${opacity};${rotation ? `transform:rotate(${rotation}deg);` : ''}`;

      if (el.type === 'shape') {
        const radius = Math.max(0, Math.round(num(el.borderRadius, 0) * scale));
        const fill = escapeHtml(el.fillColor || '#f3f4f6');
        const strokeWidth = Math.max(0, Math.round(num(el.strokeWidth, 0) * scale));
        const stroke = escapeHtml(el.strokeColor || fill);
        return `<div style="${basePos}background:${fill};border-radius:${radius}px;${strokeWidth > 0 ? `border:${strokeWidth}px solid ${stroke};` : ''}"></div>`;
      }

      if (el.type === 'divider') {
        const thickness = Math.max(1, Math.round(num(el.thickness, 2) * scale));
        const color = escapeHtml(el.color || '#b45309');
        if (el.orientation === 'vertical') {
          const left = x + Math.round(w / 2);
          return `<div style="position:absolute;left:${left}px;top:${y}px;width:${thickness}px;height:${h}px;background:${color};opacity:${opacity};"></div>`;
        }
        const top = y + Math.round(h / 2);
        return `<div style="position:absolute;left:${x}px;top:${top}px;width:${w}px;height:${thickness}px;background:${color};opacity:${opacity};"></div>`;
      }

      if (el.type === 'text') {
        const fontSize = Math.max(9, Math.round(num(el.fontSize, 24) * scale));
        const color = escapeHtml(el.color || '#111827');
        const align = ['left', 'center', 'right', 'justify'].includes(el.textAlign) ? el.textAlign : 'left';
        const weight = el.fontWeight === 'bold' || el.fontWeight === '700' ? 700 : el.fontWeight === '600' ? 600 : 400;
        const rawText = String(el.text || '');
        const isTelugu = /[\u0C00-\u0C7F]/.test(rawText);
        const lineHeight = isTelugu ? 1.48 : num(el.lineHeight, 1.32);
        const customFamily = el.fontFamily ? `'${escapeHtml(String(el.fontFamily).replace(/['"]/g, ''))}', ` : '';
        const fontStack = `${customFamily}'Noto Sans Telugu', 'Noto Serif Telugu', 'Segoe UI', Arial, sans-serif`;

        return `<div style="${basePos}color:${color};font-family:${fontStack};font-size:${fontSize}px;font-weight:${weight};text-align:${align};line-height:${lineHeight};white-space:pre-wrap;overflow-wrap:break-word;word-break:break-word;overflow:hidden;display:flex;align-items:flex-start;justify-content:${align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start'};"><span>${escapeHtml(rawText)}</span></div>`;
      }

      if (el.type === 'image' || el.type === 'qr') {
        const src = sanitizeUrl(el.src || el.url || el.imageUrl || el.dataUrl);
        if (!src) return '';
        const radius = Math.max(0, Math.round(num(el.borderRadius, 0) * scale));
        const fit = el.objectFit === 'contain' || el.type === 'qr' ? 'contain' : 'cover';
        return `<img src="${escapeHtml(src)}" alt="" style="${basePos}object-fit:${fit};border-radius:${radius}px;display:block;" />`;
      }

      if (el.type === 'action') {
        const href = sanitizeUrl(el.href || el.url || el.targetUrl);
        const label = escapeHtml(el.label || el.text || 'Open Link');
        const fill = escapeHtml(el.backgroundColor || el.fillColor || '#581c20');
        const color = escapeHtml(el.color || el.textColor || '#fffdf8');
        const radius = Math.max(0, Math.round(num(el.borderRadius, 12) * scale));
        const fontSize = Math.max(10, Math.round(num(el.fontSize, 16) * scale));
        const tag = href ? 'a' : 'div';
        const hrefAttr = href ? `href="${escapeHtml(href)}" target="_blank"` : '';
        return `<${tag} ${hrefAttr} style="${basePos}background:${fill};color:${color};border-radius:${radius}px;font-family:'Noto Sans Telugu','Segoe UI',Arial,sans-serif;font-size:${fontSize}px;font-weight:700;text-decoration:none;display:flex;align-items:center;justify-content:center;text-align:center;padding:4px 10px;overflow-wrap:break-word;">${label}</${tag}>`;
      }

      return '';
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <style>
    @page { size: ${pageWidth}px ${pageHeight}px; margin: 0; }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    html, body { width: ${pageWidth}px; height: ${pageHeight}px; overflow: hidden; background: ${bg}; }
    .canvas { position: relative; width: ${pageWidth}px; height: ${pageHeight}px; overflow: hidden; background: ${bg}; }
  </style>
</head>
<body>
  <div class="canvas">${nodes}</div>
</body>
</html>`;
};

/**
 * Renders an invite design JSON to a lightweight, Unicode-safe PDF buffer
 * using headless Chromium via Playwright.
 */
const renderDesignPdfWithPlaywright = async ({ resolvedLayout, pageWidth, pageHeight, scale }) => {
  const browser = await getBrowser();
  const context = await browser.newContext({
    viewport: { width: pageWidth, height: pageHeight },
    deviceScaleFactor: 1,
  });

  try {
    const page = await context.newPage();
    const html = buildDesignHtml({ resolvedLayout, pageWidth, pageHeight, scale });
    await page.setContent(html, { waitUntil: 'load', timeout: 15000 });
    const buffer = await page.pdf({
      width: `${pageWidth}px`,
      height: `${pageHeight}px`,
      printBackground: true,
      margin: { top: '0px', right: '0px', bottom: '0px', left: '0px' },
    });
    return Buffer.from(buffer);
  } finally {
    await context.close();
  }
};

module.exports = {
  buildDesignHtml,
  renderDesignPdfWithPlaywright,
  closeInvitePdfBrowser,
};
