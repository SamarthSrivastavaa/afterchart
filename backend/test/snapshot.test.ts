import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { loadEnv } from '../src/config.ts';
import { openDb, putCheck, recordCall, setKv, getCheckById, type StoredCheck } from '../src/db.ts';
import { buildSnapshot, createSnapshotter, restoreSnapshot, type SnapshotConfig } from '../src/snapshot.ts';

const cfg: SnapshotConfig = { repo: 'me/private-store', token: 'ghp_secret_token', path: 'snap.db', branch: 'main' };

/** A fake of the GitHub contents API: one file, sha changes on every write, stale sha is a 409. */
function fakeGithub(opts: { failPut?: number } = {}) {
  let file: { bytes: Buffer; sha: string } | null = null;
  let n = 0;
  let putFails = opts.failPut ?? 0;
  const calls: string[] = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    const headers = (init?.headers ?? {}) as Record<string, string>;
    calls.push(`${method} ${url}`);
    expect(headers.authorization).toBe(`Bearer ${cfg.token}`);
    if (!url.startsWith(`https://api.github.com/repos/${cfg.repo}/contents/${cfg.path}`)) return new Response('no', { status: 404 });
    if (method === 'GET') {
      if (!file) return new Response('{}', { status: 404 });
      if (headers.accept === 'application/vnd.github.raw+json') return new Response(new Uint8Array(file.bytes), { status: 200 });
      return Response.json({ sha: file.sha });
    }
    if (putFails > 0) {
      putFails -= 1;
      return new Response('boom', { status: 500 });
    }
    const body = JSON.parse(String(init?.body)) as { content: string; sha?: string; branch?: string };
    if ((file?.sha ?? undefined) !== body.sha) return new Response('conflict', { status: 409 });
    expect(body.branch).toBe('main');
    n += 1;
    file = { bytes: Buffer.from(body.content, 'base64'), sha: `sha${n}` };
    return Response.json({ content: { sha: file.sha } });
  }) as unknown as typeof fetch;
  return { fetchFn, calls, get file() { return file; } };
}

function check(id: string, imageSha = `img-${id}`): StoredCheck {
  return { id, imageSha256: imageSha, createdAtMs: 1, resultJson: '{"state":"DATED"}', bundleHash: `h-${id}`, bundleJson: '{}' };
}

const dirs: string[] = [];
function tmp(): string {
  const d = mkdtempSync(join(tmpdir(), 'ac-snap-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('buildSnapshot', () => {
  it('keeps the checks, receipts and kv but not the cache or the call ledger', () => {
    const db = openDb(':memory:');
    putCheck(db, check('a'));
    setKv(db, 'k', 'v', 5);
    recordCall(db, 1, '/x', 200, null);
    db.prepare("INSERT INTO response_cache (key, status, body, sha256, fetched_at_ms) VALUES ('k', 200, 'b', 's', 1)").run();
    const dir = tmp();
    const bytes = buildSnapshot(db, join(dir, 'tmp.db'));
    writeAndOpen(dir, bytes, (restored) => {
      expect(getCheckById(restored, 'a')?.bundleHash).toBe('h-a');
      expect(restored.prepare('SELECT value FROM kv WHERE key = ?').pluck().get('k')).toBe('v');
      expect(restored.prepare('SELECT count(*) FROM response_cache').pluck().get()).toBe(0);
      expect(restored.prepare('SELECT count(*) FROM call_ledger').pluck().get()).toBe(0);
    });
  });

  it('is byte-identical for identical contents, so an unchanged database is not uploaded again', () => {
    const db = openDb(':memory:');
    putCheck(db, check('a'));
    const dir = tmp();
    const one = buildSnapshot(db, join(dir, 'one.db'));
    const two = buildSnapshot(db, join(dir, 'two.db'));
    expect(Buffer.compare(one, two)).toBe(0);
  });
});

function writeAndOpen(dir: string, bytes: Buffer, fn: (db: ReturnType<typeof openDb>) => void): void {
  const p = join(dir, 'restored.db');
  writeFileSync(p, bytes);
  const db = openDb(p);
  try {
    fn(db);
  } finally {
    db.close();
  }
}

describe('snapshotter', () => {
  it('uploads a changed database once and skips an unchanged one', async () => {
    const gh = fakeGithub();
    const db = openDb(':memory:');
    const dir = tmp();
    const s = createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: dir, log: () => {} });
    putCheck(db, check('a'));
    expect(await s.flush(db)).toBe('uploaded');
    expect(gh.file).not.toBeNull();
    const putsAfterFirst = gh.calls.filter((c) => c.startsWith('PUT')).length;
    expect(await s.flush(db)).toBe('unchanged');
    expect(gh.calls.filter((c) => c.startsWith('PUT')).length).toBe(putsAfterFirst);
    putCheck(db, check('b'));
    expect(await s.flush(db)).toBe('uploaded');
  });

  it('retries after a failed upload without losing the change', async () => {
    const gh = fakeGithub({ failPut: 1 });
    const db = openDb(':memory:');
    const logs: string[] = [];
    const s = createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: tmp(), log: (m) => logs.push(m) });
    putCheck(db, check('a'));
    expect(await s.flush(db)).toBe('failed');
    expect(gh.file).toBeNull();
    expect(await s.flush(db)).toBe('uploaded');
    expect(gh.file).not.toBeNull();
  });

  it('recovers from a stale sha (another instance wrote first)', async () => {
    const gh = fakeGithub();
    const db = openDb(':memory:');
    const a = createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: tmp(), log: () => {} });
    const b = createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: tmp(), log: () => {} });
    putCheck(db, check('a'));
    expect(await a.flush(db)).toBe('uploaded');
    putCheck(db, check('b'));
    expect(await b.flush(db)).toBe('uploaded'); // b had no sha cached: reads it first
    putCheck(db, check('c'));
    expect(await a.flush(db)).toBe('uploaded'); // a's cached sha is stale: 409, refetch, retry
  });

  it('never logs the token', async () => {
    const gh = fakeGithub({ failPut: 1 });
    const db = openDb(':memory:');
    const logs: string[] = [];
    const s = createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: tmp(), log: (m) => logs.push(m) });
    putCheck(db, check('a'));
    await s.flush(db);
    expect(logs.length).toBeGreaterThan(0);
    expect(logs.join('\n')).not.toContain(cfg.token);
  });

  it('removes its temporary file', async () => {
    const gh = fakeGithub();
    const db = openDb(':memory:');
    const dir = tmp();
    const s = createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: dir, log: () => {} });
    putCheck(db, check('a'));
    await s.flush(db);
    expect(existsSync(join(dir, 'snapshot-build.db'))).toBe(false);
  });
});

describe('restoreSnapshot', () => {
  it('restores the last upload into a missing database file', async () => {
    const gh = fakeGithub();
    const src = openDb(':memory:');
    putCheck(src, check('a'));
    await createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: tmp(), log: () => {} }).flush(src);

    const dir = tmp();
    const dbPath = join(dir, 'data', 'afterchart.db');
    expect(await restoreSnapshot({ cfg, fetchFn: gh.fetchFn, dbPath, log: () => {} })).toBe('restored');
    const db = openDb(dbPath);
    expect(getCheckById(db, 'a')?.bundleHash).toBe('h-a');
    db.close();
  });

  it('never overwrites a database that is already there', async () => {
    const gh = fakeGithub();
    const src = openDb(':memory:');
    putCheck(src, check('a'));
    await createSnapshotter({ cfg, fetchFn: gh.fetchFn, tmpDir: tmp(), log: () => {} }).flush(src);

    const dir = tmp();
    const dbPath = join(dir, 'afterchart.db');
    const local = openDb(dbPath);
    putCheck(local, check('local'));
    local.close();
    const before = readFileSync(dbPath);
    expect(await restoreSnapshot({ cfg, fetchFn: gh.fetchFn, dbPath, log: () => {} })).toBe('present');
    expect(Buffer.compare(before, readFileSync(dbPath))).toBe(0);
  });

  it('starts empty when there is no snapshot yet, or GitHub fails', async () => {
    const dir = tmp();
    const empty = fakeGithub();
    expect(await restoreSnapshot({ cfg, fetchFn: empty.fetchFn, dbPath: join(dir, 'a.db'), log: () => {} })).toBe('none');
    const down = (async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    expect(await restoreSnapshot({ cfg, fetchFn: down, dbPath: join(dir, 'b.db'), log: () => {} })).toBe('failed');
    expect(existsSync(join(dir, 'b.db'))).toBe(false);
  });

  it('refuses a download that is not a SQLite file', async () => {
    const dir = tmp();
    const bad = (async (_u: string, init?: RequestInit) => {
      const accept = ((init?.headers ?? {}) as Record<string, string>).accept;
      return accept === 'application/vnd.github.raw+json' ? new Response('<html>not a db</html>') : Response.json({ sha: 'x' });
    }) as unknown as typeof fetch;
    expect(await restoreSnapshot({ cfg, fetchFn: bad, dbPath: join(dir, 'c.db'), log: () => {} })).toBe('failed');
    expect(existsSync(join(dir, 'c.db'))).toBe(false);
  });
});

describe('environment', () => {
  const base = { COINGECKO_API_KEY: 'x' };
  it('reads the snapshot settings, all or none', () => {
    expect(loadEnv(base).SNAPSHOT_GITHUB_REPO).toBeUndefined();
    const e = loadEnv({ ...base, SNAPSHOT_GITHUB_REPO: 'me/store', SNAPSHOT_GITHUB_TOKEN: 't' });
    expect(e.SNAPSHOT_GITHUB_REPO).toBe('me/store');
    expect(e.SNAPSHOT_PATH).toBe('afterchart-snapshot.db');
    expect(() => loadEnv({ ...base, SNAPSHOT_GITHUB_REPO: 'me/store' })).toThrow(/SNAPSHOT/);
    expect(() => loadEnv({ ...base, SNAPSHOT_GITHUB_TOKEN: 't' })).toThrow(/SNAPSHOT/);
    expect(() => loadEnv({ ...base, SNAPSHOT_GITHUB_REPO: 'not a repo', SNAPSHOT_GITHUB_TOKEN: 't' })).toThrow(/SNAPSHOT_GITHUB_REPO/);
  });

  it('allows a DB_PATH off /var/data on Render only when a snapshot is configured', () => {
    const render = { ...base, RENDER: 'true', DB_PATH: '/opt/render/project/src/backend/data/a.db' };
    expect(() => loadEnv(render)).toThrow(/DB_PATH/);
    expect(loadEnv({ ...render, SNAPSHOT_GITHUB_REPO: 'me/store', SNAPSHOT_GITHUB_TOKEN: 't' }).DB_PATH).toBe(render.DB_PATH);
  });
});
