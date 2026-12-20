import { spawn, spawnSync } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = resolve(here, '..');
export const RUNTIME_DIR = join(ROOT_DIR, '.prelegal');
const LOGS_DIR = join(RUNTIME_DIR, 'logs');
const PIDS_DIR = join(RUNTIME_DIR, 'pids');

const isWindows = process.platform === 'win32';

export function ensureRuntimeDirs() {
  mkdirSync(LOGS_DIR, { recursive: true });
  mkdirSync(PIDS_DIR, { recursive: true });
}

export function pidFile(service) {
  return join(PIDS_DIR, `${service}.pid`);
}

export function logFile(service) {
  return join(LOGS_DIR, `${service}.log`);
}

export function isRunning(pid) {
  if (!Number.isInteger(pid) || pid <= 0) {
    return false;
  }
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
}

export function readPid(service) {
  const file = pidFile(service);
  if (!existsSync(file)) {
    return null;
  }
  const pid = Number.parseInt(readFileSync(file, 'utf8').trim(), 10);
  return isRunning(pid) ? pid : null;
}

/**
 * Starts a long-running service detached from the current terminal, writes its
 * pid file and redirects output to `.prelegal/logs/<service>.log`.
 */
export function startService(service, command, args, options = {}) {
  const existing = readPid(service);
  if (existing) {
    console.log(`${service}: already running (pid ${existing}).`);
    return existing;
  }

  ensureRuntimeDirs();
  rmSync(pidFile(service), { force: true });

  const logPath = logFile(service);
  const logHandle = openSync(logPath, 'w');
  const child = spawn(command, args, {
    cwd: ROOT_DIR,
    env: { ...process.env, ...options.env },
    stdio: ['ignore', logHandle, logHandle],
    // Detach so the service keeps running independently of the script that started it.
    detached: true,
    windowsHide: true,
  });

  child.on('error', (error) => {
    console.error(`${service}: failed to start - ${error.message}`);
  });
  closeSync(logHandle);
  child.unref();
  writeFileSync(pidFile(service), String(child.pid));
  console.log(`${service}: started (pid ${child.pid}), logging to ${logPath}`);
  return child.pid;
}

/** Stops a service by pid file. Returns true when a running process was stopped. */
export function stopService(service, { silent = false } = {}) {
  const pid = readPid(service);
  if (!pid) {
    rmSync(pidFile(service), { force: true });
    if (!silent) {
      console.log(`${service}: not running.`);
    }
    return false;
  }

  if (isWindows) {
    // Detached children get their own console; `/T` also stops child processes (e.g. `ng serve`).
    spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      // Services are started detached, so the pid is also the process group id.
      process.kill(-pid, 'SIGTERM');
    } catch {
      try {
        process.kill(pid, 'SIGTERM');
      } catch {
        // Already gone.
      }
    }
  }

  rmSync(pidFile(service), { force: true });
  if (!silent) {
    console.log(`${service}: stopped (pid ${pid}).`);
  }
  return true;
}

/**
 * Polls a URL until it answers with a successful status (and, when given,
 * passes the optional `validate(response)` check) or the timeout expires.
 */
export async function waitForHttp(
  url,
  { timeoutMs = 60_000, intervalMs = 500, validate = async () => true, isAlive = () => true } = {},
) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    if (!isAlive()) {
      throw new Error(`Service for ${url} exited before becoming ready.`);
    }
    try {
      // Abort stalled connections (e.g. another process holding the port) so we never hang.
      const requestTimeout = Math.max(1_000, Math.min(5_000, deadline - Date.now()));
      const response = await fetch(url, { signal: AbortSignal.timeout(requestTimeout) });
      if (response.ok && (await validate(response.clone()))) {
        return true;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolveWait) => setTimeout(resolveWait, intervalMs));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError?.message ?? 'no response'}`);
}

export function tailLog(service, lines = 25) {
  const file = logFile(service);
  if (!existsSync(file)) {
    return '';
  }
  return readFileSync(file, 'utf8').trimEnd().split(/\r?\n/).slice(-lines).join('\n');
}
