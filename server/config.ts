import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export interface ServerConfig {
  host: string;
  port: number;
  /** Absolute path to the SQLite database file, or `:memory:`. */
  databasePath: string;
  /** Absolute path to the project root. */
  rootDir: string;
  /** Build output served as the web app, or `null` when no build exists. */
  staticDir: string | null;
}

const DEFAULT_PORT = 3000;
const DEFAULT_HOST = '127.0.0.1';
const DEFAULT_DATABASE_PATH = 'data/prelegal.db';
const DEFAULT_STATIC_DIR = 'dist/prelegal/browser';

function parsePort(value: string | undefined): number {
  if (!value) {
    return DEFAULT_PORT;
  }
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`Invalid PORT "${value}": expected an integer between 1 and 65535.`);
  }
  return port;
}

/** Reads server configuration from environment variables, falling back to local defaults. */
export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  rootDir: string = resolve(import.meta.dirname, '..'),
): ServerConfig {
  const databaseSetting = env['DATABASE_PATH']?.trim() || DEFAULT_DATABASE_PATH;
  const databasePath =
    databaseSetting === ':memory:' ? ':memory:' : resolve(rootDir, databaseSetting);

  // An explicit empty STATIC_DIR disables serving a built web app (used by the dev setup).
  const staticSetting =
    'STATIC_DIR' in env ? env['STATIC_DIR']?.trim() : DEFAULT_STATIC_DIR;
  const staticDir = staticSetting ? resolve(rootDir, staticSetting) : null;

  return {
    host: env['HOST']?.trim() || DEFAULT_HOST,
    port: parsePort(env['PORT']),
    databasePath,
    rootDir,
    staticDir: staticDir && existsSync(staticDir) ? staticDir : null,
  };
}
