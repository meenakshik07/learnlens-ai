import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import documentsRouter from './server/routes/documents.ts';
import learningRouter from './server/routes/learning.ts';
import { FRIENDLY_AI_BUSY_MESSAGE } from './server/models.ts';
import { getServerTimings } from './server/timing.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      services: {
        geminiConfigured: Boolean(
          process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
        ),
        sarvamConfigured: Boolean(
          process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY !== 'MY_SARVAM_API_KEY'
        ),
      },
    });
  });

  app.get('/api/timing', (_req, res) => {
    res.json({ timings: getServerTimings() });
  });

  app.use('/api/documents', documentsRouter);
  app.use('/api/learning', learningRouter);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).json({
          error: {
            code: 'BUILD_MISSING',
            message: 'Production bundle not found. Run npm run build first.',
          },
        });
      }
    });
  }

  // Structured JSON error handler
  app.use(
    (
      err: unknown,
      req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      const rawMessage = err instanceof Error ? err.message : 'Internal server error';
      console.error(`[Server Error] ${req.method} ${req.path}:`, err);
      const isRawApiError =
        /gemini|503|429|high demand|currently experiencing|unavailable|resource_exhausted|quota|rate[\s_-]*limit|\{.*"error"/i.test(
          rawMessage
        );
      res.status(500).json({
        error: {
          code: 'INTERNAL_SERVER_ERROR',
          message: isRawApiError ? FRIENDLY_AI_BUSY_MESSAGE : rawMessage,
        },
      });
    }
  );

  const server = app.listen(PORT, '0.0.0.0', () => {
    const geminiKeyPresent = Boolean(
      process.env.GEMINI_API_KEY &&
        process.env.GEMINI_API_KEY.trim() &&
        process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    const sarvamKeyPresent = Boolean(
      process.env.SARVAM_API_KEY &&
        process.env.SARVAM_API_KEY.trim() &&
        process.env.SARVAM_API_KEY !== 'MY_SARVAM_API_KEY'
    );
    console.log(`LearnLens server listening on http://localhost:${PORT}`);
    if (!geminiKeyPresent) {
      console.warn('Warning: Add your GEMINI_API_KEY to .env, then restart.');
    }
    if (!sarvamKeyPresent) {
      console.warn(
        'Warning: Add your SARVAM_API_KEY to .env, then restart (optional — needed for Tamil, Malayalam, and Hindi translation and audio).'
      );
    }
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(
        `Port ${PORT} is already in use. Close the other program using it, or change PORT in .env, then run npm run dev again.`
      );
      process.exit(1);
    }
    console.error(`Failed to start LearnLens server: ${err.message}`);
    process.exit(1);
  });
}

startServer().catch((err) => {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`Failed to start LearnLens server: ${msg}`);
  process.exit(1);
});
