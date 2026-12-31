require('dotenv').config();
const express = require('express');
const http = require('http');
const cors = require('cors');
const { Server } = require('socket.io');
const { connectDBWithRetry, getDatabaseState, prisma } = require('./config/db');
const { ensureDatabaseReady, getMigrationState } = require('./utils/databaseSetup');
const errorHandler = require('./middleware/errorHandler');
const initSocket = require('./socket');
const { createOriginHandler } = require('./config/corsOrigins');

// Route imports
const authRoutes = require('./routes/authRoutes');
const eventRoutes = require('./routes/eventRoutes');
const vendorRoutes = require('./routes/vendorRoutes');
const bookingRoutes = require('./routes/bookingRoutes');
const guestRoutes = require('./routes/guestRoutes');
const budgetRoutes = require('./routes/budgetRoutes');
const mediaRoutes = require('./routes/mediaRoutes');
const aiRoutes = require('./routes/aiRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const packageRoutes = require('./routes/packageRoutes');
const adminRoutes = require('./routes/adminRoutes');
const orderRoutes = require('./routes/orderRoutes');
const activityRoutes = require('./routes/activityRoutes');
const appNotificationRoutes = require('./routes/appNotificationRoutes');
const locationRoutes = require('./routes/locationRoutes');
const inviteVideoRoutes = require('./routes/inviteVideoRoutes');
const inviteDesignRoutes = require('./routes/inviteDesignRoutes');
const instantPhotoRoutes = require('./routes/instantPhotoRoutes');
const chatRoutes = require('./routes/chatRoutes');
const webhookRoutes = require('./routes/webhookRoutes');
const vendorFormSchemaRoutes = require('./routes/vendorFormSchemaRoutes');
const surpriseRoutes = require('./routes/surpriseRoutes');
const paymentRoutes = require('./routes/paymentRoutes');
const homepageRoutes = require('./routes/homepageRoutes');
const engagementRoutes = require('./routes/engagementRoutes');
const compression = require('compression');
const { slidingWindowRateLimiter } = require('./middleware/rateLimiter');

const app = express();
const server = http.createServer(app);

const corsOrigin = createOriginHandler();

// Socket.io
const io = new Server(server, {
  cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
});
app.set('io', io);
initSocket(io);

app.use(compression());
app.use('/api', slidingWindowRateLimiter({ windowMs: 60 * 1000, max: 200 }));

// Middleware (explicit headers so preflight with Authorization succeeds reliably)
app.use(
  cors({
    origin: corsOrigin,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    // Include Cache-Control/Pragma if any client sends them (otherwise preflight fails)
    allowedHeaders: ['Content-Type', 'Authorization', 'Cache-Control', 'Pragma'],
    exposedHeaders: ['Content-Disposition'],
    optionsSuccessStatus: 204,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Avoid stale JSON behind browsers/CDNs (304 + empty lists confused users)
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'private, no-store, no-cache, must-revalidate');
  next();
});

app.use('/api', (req, res, next) => {
  if (req.path === '/health') return next();

  const dbState = getDatabaseState();
  if (dbState.ready) return next();

  return res.status(503).json({
    message: 'Server is waking up. Please retry in a few seconds.',
    code: 'SERVER_STARTING',
    db: {
      ready: dbState.ready,
      connecting: dbState.connecting,
      attempts: dbState.attempts,
    },
  });
});

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/events', eventRoutes);
app.use('/api/vendors', vendorRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/guests', guestRoutes);
app.use('/api/budgets', budgetRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/packages', packageRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/activities', activityRoutes);
app.use('/api/app-notifications', appNotificationRoutes);
app.use('/api/location', locationRoutes);
app.use('/api/invite-videos', inviteVideoRoutes);
app.use('/api/invites', inviteDesignRoutes);
app.use('/api/instant-photos', instantPhotoRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/public', vendorFormSchemaRoutes);
app.use('/api/surprises', surpriseRoutes);
app.use('/api/payments', paymentRoutes);
app.use('/api/homepage', homepageRoutes);
app.use('/api/engage', engagementRoutes);

// Health check
app.get('/api/health', (req, res) => {
  const dbState = getDatabaseState();
  const migrationState = getMigrationState();
  const status = dbState.ready ? 'ok' : 'starting';

  res.status(dbState.ready ? 200 : 503).json({
    status,
    timestamp: new Date().toISOString(),
    db: {
      ready: dbState.ready,
      connecting: dbState.connecting,
      attempts: dbState.attempts,
      connectedAt: dbState.connectedAt,
      lastError: dbState.lastError,
    },
    migrations: {
      initialized: migrationState.initialized,
      hasPendingMigrations: migrationState.hasPendingMigrations,
      lastCheck: migrationState.lastCheck,
    },
  });
});

// Error handler
app.use(errorHandler);

// Start server
const PORT = process.env.PORT || 5000;

const start = async () => {
  server.listen(PORT, () => {
    console.log(`Vedika 360 server running on port ${PORT}`);
  });

  // Ensure database migrations are applied before starting services
  const migrationsReady = await ensureDatabaseReady({
    verbose: process.env.NODE_ENV === 'development',
    skipValidation: process.env.SKIP_SCHEMA_VALIDATION === 'true',
  });

  if (!migrationsReady) {
    console.error('[DB] Failed to apply database migrations');
    console.error('[DB] Please run: npm run migrate:deploy');
    process.exit(1);
  }

  connectDBWithRetry().catch((error) => {
    console.error('[DB] Unable to establish connection loop:', error?.message || error);
  });

  if (String(process.env.INVITE_DRIP_ENABLED || 'true').toLowerCase() !== 'false') {
    try {
      const cron = require('node-cron');
      const { processInviteDripsTick } = require('./services/inviteDripService');
      const schedule = process.env.INVITE_DRIP_CRON || '0 9 * * *';
      cron.schedule(schedule, () => {
        processInviteDripsTick().catch((err) => console.error('[InviteDrip] cron', err?.message || err));
      });
      console.log(`[InviteDrip] cron: ${schedule} (set INVITE_DRIP_CRON / INVITE_DRIP_ENABLED)`);
    } catch (e) {
      console.warn('[InviteDrip] node-cron not installed — run: npm install node-cron');
    }
  }

  if (String(process.env.INVITE_VIDEO_CLEANUP_ENABLED || 'true').toLowerCase() !== 'false') {
    try {
      const cron = require('node-cron');
      const { cleanupExpiredInviteVideos } = require('./services/inviteVideoRetentionService');
      const schedule = process.env.INVITE_VIDEO_CLEANUP_CRON || '15 4 * * *';
      cron.schedule(schedule, () => {
        cleanupExpiredInviteVideos()
          .then((result) => {
            console.log('[InviteVideoCleanup] done', result);
          })
          .catch((err) => console.error('[InviteVideoCleanup] cron', err?.message || err));
      });
      console.log(`[InviteVideoCleanup] cron: ${schedule} (set INVITE_VIDEO_CLEANUP_* env vars)`);
    } catch (e) {
      console.warn('[InviteVideoCleanup] node-cron not installed — run: npm install node-cron');
    }
  }
};

// Graceful shutdown
process.on('SIGTERM', async () => {
  await prisma.$disconnect();
  process.exit(0);
});

if (require.main === module) {
  start();
}

module.exports = { app, server, start };
