/**
 * Database snapshot to a private GitHub repo, for hosts whose disk does not survive a restart
 * (Render's free instance). I/O module, like db.ts and coingecko.ts.
 *
 * What is kept: the stored checks, the receipts, their opt-in images and the key-value rows. What is not: the
 * CoinGecko response cache (refetched on demand) and the call ledger. The snapshot is a small SQLite file,
 * uploaded through GitHub's contents API with Node's own `fetch`; no dependency. On startup an
 * empty host restores the last upload before the database is opened.
 *
 * Failure never stops the service: a failed download starts empty, a failed upload is retried on the next tick.
 * The token is never logged. Use a PRIVATE repo: a snapshot can hold receipt images.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Db } from './db.ts';

export interface SnapshotConfig {
  /** "owner/name" of a private repo. */
  repo: string;
  token: string;
  /** File path inside the repo. */
  path: string;
  branch?: string;
}

type Log = (message: string) => void;
type FetchFn = typeof fetch;

/** Tables worth keeping; everything else is rebuilt on demand. */
const KEPT_TABLES = ['checks', 'receipts', 'receipt_images', 'kv'] as const;
const SQLITE_MAGIC = 'SQLite format 3\0';

function contentsUrl(cfg: SnapshotConfig): string {
  const path = cfg.path.split('/').map(encodeURIComponent).join('/');
  const ref = cfg.branch ? `?ref=${encodeURIComponent(cfg.branch)}` : '';
  return `https://api.github.com/repos/${cfg.repo}/contents/${path}${ref}`;
}

function headers(cfg: SnapshotConfig, accept: string): Record<string, string> {
  return {
    authorization: `Bearer ${cfg.token}`,
    accept,
    'x-github-api-version': '2022-11-28',
    'user-agent': 'afterchart-backend',
  };
}

function safeMessage(e: unknown, cfg: SnapshotConfig): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.split(cfg.token).join('[token]');
}

/** A consistent copy of the kept tables as SQLite file bytes. Same contents give the same bytes. */
export function buildSnapshot(db: Db, tmpPath: string): Buffer {
  for (const p of [tmpPath, `${tmpPath}-journal`]) rmSync(p, { force: true });
  const quoted = `'${tmpPath.replaceAll("'", "''")}'`;
  db.exec(`ATTACH DATABASE ${quoted} AS snap`);
  try {
    db.exec('BEGIN');
    try {
      for (const t of KEPT_TABLES) {
        const sql = db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").pluck().get(t) as string | undefined;
        if (!sql) continue;
        db.exec(sql.replace(/^CREATE TABLE\s+(IF NOT EXISTS\s+)?/i, 'CREATE TABLE snap.'));
        db.exec(`INSERT INTO snap.${t} SELECT * FROM main.${t} ORDER BY rowid`);
      }
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  } finally {
    db.exec('DETACH DATABASE snap');
  }
  try {
    return readFileSync(tmpPath);
  } finally {
    for (const p of [tmpPath, `${tmpPath}-journal`]) rmSync(p, { force: true });
  }
}

export type RestoreResult = 'restored' | 'present' | 'none' | 'failed';

/** Before the database is opened: fetch the last snapshot into a missing file. Never overwrites a file. */
export async function restoreSnapshot(opts: { cfg: SnapshotConfig; dbPath: string; fetchFn?: FetchFn; log?: Log }): Promise<RestoreResult> {
  const { cfg, dbPath } = opts;
  const fetchFn = opts.fetchFn ?? fetch;
  const log = opts.log ?? console.warn;
  if (dbPath === ':memory:' || existsSync(dbPath)) return 'present';
  try {
    const res = await fetchFn(contentsUrl(cfg), { headers: headers(cfg, 'application/vnd.github.raw+json') });
    if (res.status === 404) {
      log('snapshot: none stored yet; starting empty');
      return 'none';
    }
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.subarray(0, 16).toString('latin1') !== SQLITE_MAGIC) throw new Error('the stored snapshot is not a SQLite file');
    mkdirSync(dirname(dbPath), { recursive: true });
    const part = `${dbPath}.restoring`;
    writeFileSync(part, bytes);
    renameSync(part, dbPath);
    log(`snapshot: restored ${bytes.length} bytes`);
    return 'restored';
  } catch (e) {
    log(`snapshot: restore failed (${safeMessage(e, cfg)}); starting empty`);
    return 'failed';
  }
}

export type FlushResult = 'uploaded' | 'unchanged' | 'failed';

export interface Snapshotter {
  /** Build and upload now if the content changed since the last upload. Calls run one at a time. */
  flush(db: Db): Promise<FlushResult>;
  /** Check for changes on a timer; returns a stop function. */
  start(db: Db, intervalMs?: number): () => void;
}

export function createSnapshotter(opts: { cfg: SnapshotConfig; fetchFn?: FetchFn; tmpDir?: string; log?: Log }): Snapshotter {
  const { cfg } = opts;
  const fetchFn = opts.fetchFn ?? fetch;
  const log = opts.log ?? console.warn;
  const tmpPath = join(opts.tmpDir ?? tmpdir(), 'snapshot-build.db');
  let lastHash: string | null = null;
  let sha: string | null | undefined; // undefined = unknown, null = no file yet
  let queue: Promise<unknown> = Promise.resolve();

  async function getSha(): Promise<string | null> {
    const res = await fetchFn(contentsUrl(cfg), { headers: headers(cfg, 'application/vnd.github+json') });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub answered ${res.status} reading the snapshot`);
    return ((await res.json()) as { sha: string }).sha;
  }

  async function put(bytes: Buffer, currentSha: string | null): Promise<Response> {
    const body: Record<string, string> = { message: 'snapshot', content: bytes.toString('base64') };
    if (cfg.branch) body.branch = cfg.branch;
    if (currentSha) body.sha = currentSha;
    return fetchFn(contentsUrl(cfg).split('?')[0]!, {
      method: 'PUT',
      headers: { ...headers(cfg, 'application/vnd.github+json'), 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  }

  async function run(db: Db): Promise<FlushResult> {
    let bytes: Buffer;
    try {
      bytes = buildSnapshot(db, tmpPath);
    } catch (e) {
      log(`snapshot: build failed (${safeMessage(e, cfg)})`);
      return 'failed';
    }
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash === lastHash) return 'unchanged';
    try {
      if (sha === undefined) sha = await getSha();
      let res = await put(bytes, sha);
      if (res.status === 409 || res.status === 422) {
        sha = await getSha(); // another writer got in first: take its sha and write over it
        res = await put(bytes, sha);
      }
      if (!res.ok) throw new Error(`GitHub answered ${res.status} writing the snapshot`);
      sha = ((await res.json()) as { content: { sha: string } }).content.sha;
      lastHash = hash;
      return 'uploaded';
    } catch (e) {
      sha = undefined;
      log(`snapshot: upload failed (${safeMessage(e, cfg)}); will retry`);
      return 'failed';
    }
  }

  function flush(db: Db): Promise<FlushResult> {
    const next = queue.then(() => run(db));
    queue = next.catch(() => undefined);
    return next;
  }

  function start(db: Db, intervalMs = 30_000): () => void {
    let seen = -1;
    const timer = setInterval(() => {
      const changes = db.prepare('SELECT total_changes()').pluck().get() as number;
      if (changes === seen) return;
      void flush(db).then((r) => {
        if (r !== 'failed') seen = changes;
      });
    }, intervalMs);
    timer.unref();
    return () => clearInterval(timer);
  }

  return { flush, start };
}
