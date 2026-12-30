#!/usr/bin/env node
/**
 * Camera Auto-Uploader
 *
 * Watches a folder for new images (from tethered DSLR, WiFi camera, etc.)
 * and auto-uploads them to the Instant Photo API (where faces are automatically
 * indexed for guest selfie matching).
 *
 * Usage:
 *   node scripts/camera-uploader.js --folder "C:\Photos\Tethered" --event 42 --token <jwt>
 *
 * Options:
 *   --folder   Path to watch for new images (required)
 *   --event    Event ID to upload to (required)
 *   --token    JWT auth token (required — copy from browser DevTools -> localStorage -> token)
 *   --api      API base URL (default: http://localhost:5000)
 *   --caption  Optional caption attached to each uploaded photo
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

// ── Parse CLI args ─────────────────────────────────────────────────────
const args = {};
process.argv.slice(2).forEach((arg, i, arr) => {
  if (arg.startsWith('--')) args[arg.slice(2)] = arr[i + 1];
});

const WATCH_FOLDER = args.folder;
const EVENT_ID = args.event;
const TOKEN = args.token;
const API_BASE = (args.api || 'http://localhost:5000').replace(/\/+$/, '');
const CAPTION = args.caption || '';
const MAX_RETRIES = 3;

if (!WATCH_FOLDER || !EVENT_ID || !TOKEN) {
  console.error('Usage: node camera-uploader.js --folder <path> --event <id> --token <jwt>');
  console.error('  --folder   Folder to watch for new images');
  console.error('  --event    Event ID');
  console.error('  --token    JWT token (copy from browser localStorage)');
  console.error('  --api      API base URL (default: http://localhost:5000)');
  console.error('  --caption  Optional caption');
  process.exit(1);
}

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.tiff', '.tif', '.bmp']);
const uploaded = new Set();
const retryCounts = new Map();

const sanitizeHeaderValue = (val) => String(val || '').replace(/[\r\n"]/g, '_');

// ── Upload a single file ───────────────────────────────────────────────
function uploadFile(filePath) {
  return new Promise((resolve, reject) => {
    const ext = path.extname(filePath).toLowerCase();
    const safeFileName = sanitizeHeaderValue(path.basename(filePath));
    const boundary = `----FormBoundary${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

    const fileData = fs.readFileSync(filePath);

    const mimeTypes = {
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.png': 'image/png',
      '.webp': 'image/webp',
      '.heic': 'image/heic',
      '.heif': 'image/heif',
      '.tiff': 'image/tiff',
      '.tif': 'image/tiff',
      '.bmp': 'image/bmp',
    };
    const mime = mimeTypes[ext] || 'image/jpeg';

    const chunks = [];
    chunks.push(
      Buffer.from(
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="eventId"\r\n\r\n` +
        `${sanitizeHeaderValue(EVENT_ID)}\r\n`
      )
    );
    if (CAPTION) {
      chunks.push(
        Buffer.from(
          `--${boundary}\r\n` +
          `Content-Disposition: form-data; name="caption"\r\n\r\n` +
          `${CAPTION}\r\n`
        )
      );
    }
    chunks.push(
      Buffer.from(
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="file"; filename="${safeFileName}"\r\n` +
        `Content-Type: ${mime}\r\n\r\n`
      )
    );
    chunks.push(fileData);
    chunks.push(Buffer.from(`\r\n--${boundary}--\r\n`));

    const body = Buffer.concat(chunks);

    const url = new URL(`${API_BASE}/api/instant-photos/upload`);
    const isHttps = url.protocol === 'https:';
    const options = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname,
      method: 'POST',
      headers: {
        Authorization: `Bearer ${TOKEN}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
      },
      timeout: 60000,
    };

    const req = (isHttps ? https : http).request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        if (res.statusCode === 201) {
          resolve(JSON.parse(data));
        } else if (res.statusCode === 401 || res.statusCode === 403) {
          const authErr = new Error(`HTTP ${res.statusCode}: Auth failed — refresh your JWT token (${data})`);
          authErr.fatal = true;
          reject(authErr);
        } else {
          reject(new Error(`HTTP ${res.statusCode}: ${data}`));
        }
      });
    });
    req.on('timeout', () => req.destroy(new Error('Upload request timed out')));
    req.on('error', reject);
    req.write(body);
    req.end();
  });
}

// ── Watch folder for new files ─────────────────────────────────────────
function startWatching() {
  console.log('Camera Auto-Uploader');
  console.log(`   Watching : ${WATCH_FOLDER}`);
  console.log(`   Event ID : ${EVENT_ID}`);
  console.log(`   API      : ${API_BASE}`);
  console.log('   Waiting for new images...\n');

  if (fs.existsSync(WATCH_FOLDER)) {
    fs.readdirSync(WATCH_FOLDER).forEach((f) => uploaded.add(f));
    console.log(`   (skipping ${uploaded.size} existing files)\n`);
  } else {
    console.error(`Folder not found: ${WATCH_FOLDER}`);
    process.exit(1);
  }

  fs.watch(WATCH_FOLDER, { persistent: true }, async (_eventType, filename) => {
    if (!filename) return;
    if (uploaded.has(filename)) return;

    const ext = path.extname(filename).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) return;

    const filePath = path.join(WATCH_FOLDER, filename);

    // Wait briefly for file write to complete (tethering may write in chunks)
    await delay(500);
    if (!fs.existsSync(filePath)) return;

    let prevSize = 0;
    for (let i = 0; i < 10; i += 1) {
      if (!fs.existsSync(filePath)) return;
      const stat = fs.statSync(filePath);
      if (stat.size > 0 && stat.size === prevSize) break;
      prevSize = stat.size;
      await delay(300);
    }

    uploaded.add(filename);

    try {
      console.log(`Uploading: ${filename}...`);
      const result = await uploadFile(filePath);
      retryCounts.delete(filename);
      console.log(`Uploaded:  ${filename} -> Instant Photo ID ${result.photo?.id}`);
    } catch (err) {
      const attempts = (retryCounts.get(filename) || 0) + 1;
      retryCounts.set(filename, attempts);
      console.error(`Failed (${attempts}/${MAX_RETRIES}): ${filename} — ${err.message}`);

      if (err.fatal) {
        console.error('Stopping watcher due to authentication/authorization error.');
        process.exit(1);
      }

      if (attempts < MAX_RETRIES) {
        uploaded.delete(filename);
      } else {
        console.error(`Giving up on ${filename} after ${MAX_RETRIES} attempts.`);
      }
    }
  });
}

function delay(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

startWatching();
