import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { openDatabase } from './db.ts';

const rootDir = resolve(import.meta.dirname, '..');

// Load local defaults from `.env` when present; variables already set in the
// process environment take precedence.
const envFile = resolve(rootDir, '.env');
if (existsSync(envFile)) {
  const fromFile = parseEnv(readFileSync(envFile, 'utf8'));
  for (const [key, value] of Object.entries(fromFile)) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}

const config = loadConfig(process.env, rootDir);
const db = openDatabase(config.databasePath);
const app = createApp({ db, rootDir: config.rootDir, staticDir: config.staticDir });

const server = app.listen(config.port, config.host, () => {
  console.log(`PreLegal API listening on http://${config.host}:${config.port}`);
  console.log(`Database: ${config.databasePath}`);
  console.log(
    config.staticDir
      ? `Serving web app from: ${config.staticDir}`
      : 'No web build found in dist/prelegal/browser (run "npm run build" to serve the web app).',
  );
});

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${config.port} is already in use. Set PORT to a different port.`);
  } else {
    console.error(error);
  }
  db.close();
  process.exit(1);
});

let shuttingDown = false;
function shutdown(signal: NodeJS.Signals): void {
  if (shuttingDown) {
    return;
  }
  shuttingDown = true;
  console.log(`Received ${signal}, shutting down...`);
  const forceExit = setTimeout(() => process.exit(1), 5_000);
  forceExit.unref();
  server.close(() => {
    db.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
