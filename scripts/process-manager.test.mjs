import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { after, describe, it } from 'node:test';
import {
  ensureRuntimeDirs,
  isRunning,
  logFile,
  pidFile,
  readPid,
  startService,
  stopService,
  tailLog,
  waitForHttp,
} from './process-manager.mjs';

const SERVICE = 'prelegal-test-service';

async function waitForExit(pid, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!isRunning(pid)) {
      return;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, 50));
  }
}

describe('script process manager', () => {
  after(() => {
    stopService(SERVICE, { silent: true });
    rmSync(pidFile(SERVICE), { force: true });
    rmSync(logFile(SERVICE), { force: true });
  });

  it('reports missing or stale pid files as not running', () => {
    ensureRuntimeDirs();
    rmSync(pidFile('prelegal-missing-service'), { force: true });
    assert.equal(readPid('prelegal-missing-service'), null);

    writeFileSync(pidFile(SERVICE), '999999');
    assert.equal(readPid(SERVICE), null);

    writeFileSync(pidFile(SERVICE), 'not-a-pid');
    assert.equal(readPid(SERVICE), null);
    rmSync(pidFile(SERVICE), { force: true });
  });

  it('starts a detached service, records its pid and logs, then stops it', async () => {
    const pid = startService(SERVICE, process.execPath, [
      '-e',
      'console.log("test service ready"); setInterval(() => {}, 1000);',
    ]);

    assert.ok(Number.isInteger(pid) && pid > 0);
    assert.equal(readPid(SERVICE), pid);
    assert.equal(readFileSync(pidFile(SERVICE), 'utf8').trim(), String(pid));
    assert.equal(isRunning(pid), true);

    // Wait briefly for the log line to be flushed.
    const deadline = Date.now() + 3000;
    while (!existsSync(logFile(SERVICE)) && Date.now() < deadline) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    const deadlineLog = Date.now() + 3000;
    while (!tailLog(SERVICE).includes('test service ready') && Date.now() < deadlineLog) {
      await new Promise((resolveWait) => setTimeout(resolveWait, 50));
    }
    assert.match(tailLog(SERVICE), /test service ready/);

    // Starting again reuses the running process instead of spawning another.
    const again = startService(SERVICE, process.execPath, ['-e', 'process.exit(1)']);
    assert.equal(again, pid);

    assert.equal(stopService(SERVICE, { silent: true }), true);
    assert.equal(existsSync(pidFile(SERVICE)), false);
    await waitForExit(pid);
    assert.equal(isRunning(pid), false);
    assert.equal(readPid(SERVICE), null);

    // Stopping an already stopped service is a no-op.
    assert.equal(stopService(SERVICE, { silent: true }), false);
  });

  it('waitForHttp resolves once a server responds', async () => {
    const { createServer } = await import('node:http');
    const server = createServer((_req, res) => {
      res.writeHead(200);
      res.end('ok');
    });
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const { port } = server.address();
    try {
      assert.equal(await waitForHttp(`http://127.0.0.1:${port}/`), true);
      await assert.rejects(
        waitForHttp('http://127.0.0.1:1/', { timeoutMs: 150, intervalMs: 50 }),
        /Timed out waiting/,
      );
    } finally {
      await new Promise((resolveClose) => server.close(resolveClose));
    }
  });

  it('waitForHttp gives up when the service exits or the port stalls', async () => {
    // A raw TCP listener that accepts connections but never answers must not hang the wait.
    const { createServer } = await import('node:net');
    const server = createServer(() => {});
    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    const { port } = server.address();
    try {
      await assert.rejects(
        waitForHttp(`http://127.0.0.1:${port}/`, { timeoutMs: 300, intervalMs: 50 }),
        /Timed out waiting/,
      );
    } finally {
      server.close();
    }

    await assert.rejects(
      waitForHttp('http://127.0.0.1:1/', { timeoutMs: 5_000, intervalMs: 50, isAlive: () => false }),
      /exited before becoming ready/,
    );
  });
});
