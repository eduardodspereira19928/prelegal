// Starts the production-style PreLegal stack: builds the Angular app (if needed)
// and serves it together with the API from the Express server.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  ROOT_DIR,
  readPid,
  startService,
  stopService,
  tailLog,
  waitForHttp,
} from './process-manager.mjs';

const SERVICES = ['prelegal-api', 'prelegal-web'];
const PORT = Number.parseInt(process.env.PORT ?? '3000', 10);
const HOST = process.env.HOST ?? '127.0.0.1';
const BASE_URL = `http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`;

function buildFrontend() {
  const indexFile = join(ROOT_DIR, 'dist', 'prelegal', 'browser', 'index.html');
  if (existsSync(indexFile) && !process.argv.includes('--rebuild')) {
    console.log('Web build found in dist/prelegal/browser (pass --rebuild to force a rebuild).');
    return;
  }
  console.log('Building the Angular web app...');
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const result = spawnSync(npm, ['run', 'build'], { cwd: ROOT_DIR, stdio: 'inherit', shell: process.platform === 'win32' });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

async function main() {
  // The web app is served by the API process in this mode; restart from a clean state
  // so settings from a previous `npm run dev` (e.g. empty STATIC_DIR) do not leak in.
  stopService('prelegal-web', { silent: true });
  stopService('prelegal-api', { silent: true });
  buildFrontend();

  const env = { PORT: String(PORT), HOST };
  if (process.env.DATABASE_PATH) {
    env.DATABASE_PATH = process.env.DATABASE_PATH;
  }
  startService('prelegal-api', process.execPath, ['server/index.ts'], { env });

  try {
    await waitForHttp(`${BASE_URL}/api/health`, {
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
    for (const service of SERVICES) {
      stopService(service, { silent: true });
    }
    process.exit(1);
  }

  console.log(`PreLegal is running at ${BASE_URL}`);
  console.log('Run "npm stop" to stop the server.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
