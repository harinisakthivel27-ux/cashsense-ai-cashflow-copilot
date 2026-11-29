import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './server/config.ts';
import { getDb } from './server/db.ts';
import { createApiRouter } from './server/routes.ts';
import { ensureDemoUserExists } from './server/seed.ts';

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  // Initialize SQLite database and ensure demo account exists for instant "Try Demo" onboarding
  const db = getDb();
  if (!config.isProduction) {
    await ensureDemoUserExists(db, new Date().toISOString().slice(0, 10));
  }

  app.use(express.json({ limit: '3mb' }));
  app.use('/api', createApiRouter());

  // Serve Vite middleware in dev, or built static bundle in production
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!config.isProduction && !fs.existsSync(path.join(distDir, '.production-ready'))) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(config.port, '0.0.0.0', () => {
    console.log(`${config.appName} listening on http://0.0.0.0:${config.port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
