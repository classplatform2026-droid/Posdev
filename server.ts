import dotenv from 'dotenv';
dotenv.config({ override: true });
import http from 'http';
import express from 'express';
import cors from 'cors';
import { createServer as createViteServer } from 'vite';
import path from 'path';
import { initDatabase, AuditRepo, LandingVisitorsRepo } from './server/db.ts';
import { initSocketIO } from './server/socket.ts';
import { authRouter } from './server/routes/authRoutes.ts';
import { posRouter } from './server/routes/posRoutes.ts';
import { adminRouter } from './server/routes/adminRoutes.ts';
import { subscriptionRouter } from './server/routes/subscriptionRoutes.ts';
import { publicRouter } from './server/routes/publicRoutes.ts';
import { runSubscriptionMigrations } from './server/migrations.ts';
import { processAllExpiredSubscriptions } from './server/services/subscriptionService.ts';
import { runRetentionSweep, purgeRetentionLogsOlderThanDays } from './server/services/retentionService.ts';
import { runAutoBackupSweep } from './server/services/backupService.ts';

import { isAllowedOrigin } from './server/corsConfig.ts';

async function startServer() {
  console.log('[ShopPOS Server] Initializing MongoDB persistence & collections...');
  await initDatabase();
  const migrationResult = await runSubscriptionMigrations();
  console.log('[ShopPOS Server] Subscription & summary migrations synced:', migrationResult);

  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);

  console.log('[ShopPOS Server] Initializing Socket.IO realtime connection engine...');
  initSocketIO(httpServer);

  const PORT = parseInt(process.env.PORT || '3000', 10);
  const isProd = process.env.NODE_ENV === 'production';

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const reqHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
    if (origin && !isAllowedOrigin(origin, reqHost)) {
      if (req.method === 'OPTIONS') {
        return res.status(403).json({ error: 'Origin not allowed by CORS policy.' });
      }
      return next();
    }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      'Content-Type, Authorization, X-Requested-With, Accept, Origin, Cache-Control, Pragma'
    );
    res.setHeader('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  app.use(
    cors((req, callback) => {
      const origin = req.headers.origin;
      const reqHost = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      const allowed = isAllowedOrigin(origin, reqHost);
      callback(null, {
        origin: allowed && origin ? origin : false,
        credentials: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept', 'Origin', 'Cache-Control', 'Pragma'],
      });
    })
  );

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-XSS-Protection', '1; mode=block');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  const captureRawBody = (req: express.Request, _res: express.Response, buf: Buffer) => {
    (req as any).rawBody = buf.toString('utf8');
  };

  app.use(express.json({ limit: '10mb', verify: captureRawBody }));
  app.use(express.urlencoded({ extended: true, limit: '10mb', verify: captureRawBody }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'shoppos-owner',
      env: process.env.NODE_ENV || 'development',
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/public', publicRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api', subscriptionRouter);
  app.use('/api', posRouter);

  if (!isProd) {
    console.log('[ShopPOS Server] Attaching Vite development middleware...');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[ShopPOS Server] Serving POS web app with Realtime WebSockets at http://0.0.0.0:${PORT}`);

    // Recurring auto-purge: keep MongoDB storage lean by purging expired logs & visitor sessions every 24 hours
    const runStoragePurge = async () => {
      try {
        await Promise.allSettled([
          AuditRepo.purgeOlderThanDays(90),
          LandingVisitorsRepo.purge(60),
          purgeRetentionLogsOlderThanDays(90),
        ]);
      } catch (err) {
        console.warn('[StoragePurge] Error during periodic log & visitor purge:', err);
      }
    };
    const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
    setTimeout(runStoragePurge, 60000);
    setInterval(runStoragePurge, PURGE_INTERVAL_MS);

    // Scheduled Subscription Expiry Check (every 1 hour)
    const SUBSCRIPTION_SWEEP_MS = 60 * 60 * 1000;
    setInterval(async () => {
      try {
        await processAllExpiredSubscriptions();
      } catch (err) {
        console.warn('[SubscriptionCron] Error checking expired subscriptions:', err);
      }
    }, SUBSCRIPTION_SWEEP_MS);

    // Scheduled Data Retention Job (60 days Free / 150 days Standard)
    const RETENTION_CRON_INTERVAL_MS = Math.max(
      60 * 1000,
      parseInt(process.env.RETENTION_CRON_INTERVAL_MS || String(6 * 60 * 60 * 1000), 10) || 6 * 60 * 60 * 1000
    );
    setTimeout(async () => {
      try {
        await processAllExpiredSubscriptions();
        await runRetentionSweep();
      } catch (err) {
        console.warn('[RetentionCron] Initial retention sweep warning:', err);
      }
    }, 30000);
    setInterval(async () => {
      try {
        await processAllExpiredSubscriptions();
        await runRetentionSweep();
      } catch (err) {
        console.warn('[RetentionCron] Scheduled retention sweep error:', err);
      }
    }, RETENTION_CRON_INTERVAL_MS);

    // Scheduled Auto Backup Check (evaluates every 30 minutes based on admin intervalHours)
    const BACKUP_CHECK_MS = 30 * 60 * 1000;
    setTimeout(async () => {
      try {
        await runAutoBackupSweep(false);
      } catch (err) {
        console.warn('[BackupCron] Initial backup sweep warning:', err);
      }
    }, 90000);
    setInterval(async () => {
      try {
        await runAutoBackupSweep(false);
      } catch (err) {
        console.warn('[BackupCron] Scheduled backup sweep error:', err);
      }
    }, BACKUP_CHECK_MS);
  });

  const handleExit = () => {
    console.log('[ShopPOS Server] Received exit signal, closing server gracefully...');
    httpServer.close(() => {
      process.exit(0);
    });
  };

  process.on('SIGTERM', handleExit);
  process.on('SIGINT', handleExit);
}

startServer().catch((err) => {
  console.error('[ShopPOS Server] Fatal server startup error:', err);
  process.exit(1);
});
