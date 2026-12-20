// Starts the development stack: the Express API on API_PORT and the Angular
// dev server (with live reload and an /api proxy) on PORT.
import { join } from 'node:path';
import {
  ROOT_DIR,
  readPid,
  startService,
  stopService,
  tailLog,
  waitForHttp,
} from './process-manager.mjs';

const API_PORT = Number.parseInt(process.env.API_PORT ?? '3000', 10);
const WEB_PORT = Number.parseInt(process.env.PORT ?? '4200', 10);
const HOST = process.env.HOST ?? '127.0.0.1';
const API_URL = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${API_PORT}`;
const WEB_URL = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${WEB_PORT}`;

async function main() {
  const ngBin = join(ROOT_DIR, 'node_modules', '@angular', 'cli', 'bin', 'ng.js');

  // Restart both services from a clean state so ports and settings always match this run.
  stopService('prelegal-web', { silent: true });
  stopService('prelegal-api', { silent: true });

  // STATIC_DIR='' keeps the API server from serving a stale production build in dev mode.
  startService('prelegal-api', process.execPath, ['server/index.ts'], {
    env: { PORT: String(API_PORT), HOST, STATIC_DIR: '' },
  });

  try {
    await waitForHttp(`${API_URL}/api/health`, {
      timeoutMs: 30_000,
      isAlive: () => readPid('prelegal-api') !== null,
      validate: async (response) => {
        const body = await response.json();
        return body?.service === 'prelegal-api' && body?.status === 'ok';
      },
    });
  } catch (error) {
    console.error(String(error));
    console.error('--- prelegal-api log ---');
    console.error(tailLog('prelegal-api'));
    process.exit(1);
  }

  startService(
    'prelegal-web',
    process.execPath,
    [ngBin, 'serve', '--port', String(WEB_PORT), '--host', HOST, '--proxy-config', 'proxy.conf.json'],
    {},
  );

  try {
    await waitForHttp(WEB_URL, {
      timeoutMs: 90_000,
      isAlive: () => readPid('prelegal-web') !== null,
    });
  } catch (error) {
    console.error(String(error));
    console.error('--- prelegal-web log ---');
    console.error(tailLog('prelegal-web'));
    process.exit(1);
  }

  console.log(`PreLegal dev server is running at ${WEB_URL} (API proxied to ${API_URL})`);
  console.log('Run "npm stop" to stop all services.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
