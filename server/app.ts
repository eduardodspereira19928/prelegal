import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import { loadCatalog, loadTemplate } from './catalog.ts';
import { pingDatabase } from './db.ts';

export interface AppOptions {
  db: DatabaseSync;
  /** Absolute path to the project root (contains `catalog.json` and `templates/`). */
  rootDir: string;
  /** Directory with the built Angular app to serve, if any. */
  staticDir?: string | null;
}

/** Creates the Express application serving the API and, when built, the web app. */
export function createApp({ db, rootDir, staticDir = null }: AppOptions): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    let databaseOk = false;
    try {
      databaseOk = pingDatabase(db);
    } catch {
      databaseOk = false;
    }
    res.status(databaseOk ? 200 : 503).json({
      status: databaseOk ? 'ok' : 'error',
      service: 'prelegal-api',
      database: databaseOk ? 'ok' : 'unavailable',
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/catalog', async (_req, res, next) => {
    try {
      res.json(await loadCatalog(rootDir));
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/templates/:filename', async (req, res, next) => {
    try {
      const filename = req.params['filename'] ?? '';
      const template = await loadTemplate(rootDir, filename);
      if (template === null) {
        res.status(404).json({ error: 'Template not found.' });
        return;
      }
      res.type('text/markdown; charset=utf-8').send(template);
    } catch (error) {
      next(error);
    }
  });

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir, { index: false }));
    const indexFile = join(staticDir, 'index.html');
    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(indexFile, (error) => {
        if (error) {
          next(error);
        }
      });
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .type('text/plain; charset=utf-8')
        .send('PreLegal API is running. Run "npm run build" to build the web app, or "npm start" for development.');
    });
  }

  app.use((_req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error(error);
    res.status(500).json({ error: 'Internal server error.' });
  });

  return app;
}
