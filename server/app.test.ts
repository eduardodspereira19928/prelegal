import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { createApp } from './app.ts';
import { loadConfig } from './config.ts';
import { MIGRATIONS, openDatabase, pingDatabase } from './db.ts';

const rootDir = resolve(import.meta.dirname, '..');

async function listen(server: Server): Promise<number> {
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return address.port;
}

async function close(server: Server): Promise<void> {
  await new Promise<void>((resolveClose, reject) =>
    server.close((error) => (error ? reject(error) : resolveClose())),
  );
}

describe('PreLegal API', () => {
  const db = openDatabase(':memory:');
  const app = createApp({ db, rootDir });
  let server: Server;
  let baseUrl = '';

  before(async () => {
    server = app.listen(0, '127.0.0.1');
    const port = await listen(server);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await close(server);
    db.close();
  });

  it('GET /api/health reports the API and database as ok', async () => {
    const response = await fetch(`${baseUrl}/api/health`);
    assert.equal(response.status, 200);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body['status'], 'ok');
    assert.equal(body['service'], 'prelegal-api');
    assert.equal(body['database'], 'ok');
    assert.ok(typeof body['timestamp'] === 'string' && !Number.isNaN(Date.parse(body['timestamp'])));
  });

  it('GET /api/catalog returns the 12 catalog entries with their shape intact', async () => {
    const response = await fetch(`${baseUrl}/api/catalog`);
    assert.equal(response.status, 200);
    const catalog = (await response.json()) as Array<Record<string, unknown>>;
    assert.equal(catalog.length, 12);
    for (const entry of catalog) {
      assert.deepEqual(Object.keys(entry).sort(), ['description', 'filename', 'name']);
      assert.ok(typeof entry['name'] === 'string' && entry['name'].length > 0);
      assert.ok(typeof entry['description'] === 'string' && entry['description'].length > 0);
      assert.match(String(entry['filename']), /^[a-z0-9-]+\.md$/);
    }
  });

  it('GET /api/templates/:filename returns markdown for a catalogued template', async () => {
    const response = await fetch(`${baseUrl}/api/templates/mutual-nda-cover-page.md`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') ?? '', /text\/markdown/);
    const body = await response.text();
    assert.match(body, /^# Mutual Non-Disclosure Agreement/);
  });

  it('GET /api/templates/:filename rejects unknown and non-catalogued files', async () => {
    for (const filename of ['unknown.md', 'LICENSE.txt', '..%2Fpackage.json']) {
      const response = await fetch(`${baseUrl}/api/templates/${filename}`);
      assert.equal(response.status, 404, `expected 404 for ${filename}`);
      assert.deepEqual(await response.json(), { error: 'Template not found.' });
    }
  });

  it('unknown API routes return a JSON 404', async () => {
    const response = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(response.status, 404);
    assert.deepEqual(await response.json(), { error: 'Not found.' });
  });

  it('GET / explains how to run without a web build', async () => {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /PreLegal API is running/);
  });
});

describe('PreLegal API with a built web app', () => {
  let staticDir = '';
  let db: ReturnType<typeof openDatabase>;
  let server: Server;
  let baseUrl = '';

  before(async () => {
    staticDir = mkdtempSync(join(tmpdir(), 'prelegal-static-'));
    writeFileSync(join(staticDir, 'index.html'), '<!doctype html><title>PreLegal shell</title>');
    mkdirSync(join(staticDir, 'assets'), { recursive: true });
    writeFileSync(join(staticDir, 'assets', 'app.js'), 'console.log("ok");');

    db = openDatabase(':memory:');
    server = createApp({ db, rootDir, staticDir }).listen(0, '127.0.0.1');
    const port = await listen(server);
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    await close(server);
    db.close();
    rmSync(staticDir, { recursive: true, force: true });
  });

  it('serves static assets and falls back to index.html for app routes', async () => {
    const asset = await fetch(`${baseUrl}/assets/app.js`);
    assert.equal(asset.status, 200);
    assert.match(await asset.text(), /console\.log/);

    const route = await fetch(`${baseUrl}/documents/123`);
    assert.equal(route.status, 200);
    assert.match(await route.text(), /PreLegal shell/);
  });

  it('still serves the API and JSON 404s under /api', async () => {
    const health = await fetch(`${baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const missing = await fetch(`${baseUrl}/api/missing`);
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: 'Not found.' });
  });
});

describe('temporary SQLite database', () => {
  it('applies migrations once and creates the documents table', () => {
    const dir = mkdtempSync(join(tmpdir(), 'prelegal-db-'));
    const databasePath = join(dir, 'nested', 'prelegal.db');

    try {
      const db = openDatabase(databasePath);
      assert.equal(pingDatabase(db), true);

      const migrations = db
        .prepare('SELECT id, name FROM schema_migrations ORDER BY id')
        .all() as Array<{ id: number; name: string }>;
      assert.deepEqual(
        migrations.map((migration) => ({ ...migration })),
        MIGRATIONS.map((migration) => ({ id: migration.id, name: migration.name })),
      );

      db.prepare(
        'INSERT INTO documents (id, template_filename, title, data) VALUES (?, ?, ?, ?)',
      ).run('doc-1', 'mutual-nda.md', 'Acme / Globex NDA', '{"purpose":"test"}');
      const row = db.prepare('SELECT id, status, data FROM documents WHERE id = ?').get('doc-1') as {
        id: string;
        status: string;
        data: string;
      };
      assert.equal(row.status, 'draft');
      assert.equal(row.data, '{"purpose":"test"}');
      db.close();

      // Re-opening an existing database must not re-run or fail on migrations.
      const reopened = openDatabase(databasePath);
      const count = reopened.prepare('SELECT COUNT(*) AS total FROM schema_migrations').get() as {
        total: number;
      };
      assert.equal(count.total, MIGRATIONS.length);
      reopened.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces the documents status constraint', () => {
    const db = openDatabase(':memory:');
    assert.throws(() =>
      db
        .prepare('INSERT INTO documents (id, template_filename, title, status) VALUES (?, ?, ?, ?)')
        .run('doc-2', 'mutual-nda.md', 'Bad status', 'archived'),
    );
    db.close();
  });
});

describe('server configuration', () => {
  let tempRoot = '';

  before(() => {
    tempRoot = mkdtempSync(join(tmpdir(), 'prelegal-config-'));
  });

  after(() => {
    rmSync(tempRoot, { recursive: true, force: true });
  });

  it('uses safe local defaults', () => {
    const config = loadConfig({}, tempRoot);
    assert.equal(config.host, '127.0.0.1');
    assert.equal(config.port, 3000);
    assert.equal(config.databasePath, resolve(tempRoot, 'data/prelegal.db'));
    assert.equal(config.rootDir, tempRoot);
    assert.equal(config.staticDir, null); // no web build yet
  });

  it('honours explicit settings and serves the web build when present', () => {
    mkdirSync(join(tempRoot, 'dist', 'prelegal', 'browser'), { recursive: true });

    const config = loadConfig(
      { HOST: '0.0.0.0', PORT: '4100', DATABASE_PATH: ':memory:', STATIC_DIR: 'dist/prelegal/browser' },
      tempRoot,
    );
    assert.equal(config.host, '0.0.0.0');
    assert.equal(config.port, 4100);
    assert.equal(config.databasePath, ':memory:');
    assert.equal(config.staticDir, resolve(tempRoot, 'dist/prelegal/browser'));

    const defaultStatic = loadConfig({}, tempRoot);
    assert.equal(defaultStatic.staticDir, resolve(tempRoot, 'dist/prelegal/browser'));

    const disabled = loadConfig({ STATIC_DIR: '' }, tempRoot);
    assert.equal(disabled.staticDir, null);
  });

  it('rejects an invalid PORT', () => {
    assert.throws(() => loadConfig({ PORT: 'abc' }, tempRoot), /Invalid PORT/);
    assert.throws(() => loadConfig({ PORT: '70000' }, tempRoot), /Invalid PORT/);
  });
});
