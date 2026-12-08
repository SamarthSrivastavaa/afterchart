import { mkdirSync, statfsSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';

/** SQLite on the persistent disk (B2). The only place SQL lives. */
export type Db = Database.Database;

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

function migrate(db: Db): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS call_ledger (
      id INTEGER PRIMARY KEY,
      at_ms INTEGER NOT NULL,
      path TEXT NOT NULL,
      status INTEGER NOT NULL,
      check_id TEXT
    );
    CREATE INDEX IF NOT EXISTS call_ledger_at ON call_ledger (at_ms);
    CREATE TABLE IF NOT EXISTS response_cache (
      key TEXT PRIMARY KEY,
      status INTEGER NOT NULL,
      body TEXT NOT NULL,
      sha256 TEXT NOT NULL,
      fetched_at_ms INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS checks (
      id TEXT PRIMARY KEY,
      image_sha256 TEXT NOT NULL UNIQUE,
      created_at_ms INTEGER NOT NULL,
      result_json TEXT NOT NULL,
      bundle_hash TEXT NOT NULL,
      bundle_json TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS receipts (
      hash TEXT PRIMARY KEY,
      check_id TEXT NOT NULL,
      canonical_json TEXT NOT NULL,
      issuer TEXT NOT NULL,
      message TEXT NOT NULL,
      created_at_ms INTEGER NOT NULL,
      image_sha256 TEXT,
      message_signature TEXT,
      tx_signature TEXT,
      tx_slot INTEGER,
      tx_block_time INTEGER,
      genesis_json TEXT
    );
    CREATE TABLE IF NOT EXISTS receipt_images (
      sha256 TEXT PRIMARY KEY,
      image BLOB NOT NULL
    );
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at_ms INTEGER NOT NULL
    );
  `);
}

// ---- call ledger ---------------------------------------------------------

export function recordCall(db: Db, atMs: number, path: string, status: number, checkId: string | null): void {
  db.prepare('INSERT INTO call_ledger (at_ms, path, status, check_id) VALUES (?, ?, ?, ?)').run(atMs, path, status, checkId);
}

export function countCallsSince(db: Db, sinceMs: number): number {
  const row = db.prepare('SELECT COUNT(*) AS n FROM call_ledger WHERE at_ms >= ?').get(sinceMs) as { n: number };
  return row.n;
}

// ---- permanent response cache (closed candles) ---------------------------

export interface CachedResponse {
  status: number;
  body: string;
  /** SHA-256 of the raw response bytes. */
  sha256: string;
  fetchedAtMs: number;
}

export function getCachedResponse(db: Db, key: string): CachedResponse | null {
  const row = db.prepare('SELECT status, body, sha256, fetched_at_ms FROM response_cache WHERE key = ?').get(key) as
    | { status: number; body: string; sha256: string; fetched_at_ms: number }
    | undefined;
  return row ? { status: row.status, body: row.body, sha256: row.sha256, fetchedAtMs: row.fetched_at_ms } : null;
}

export function putCachedResponse(db: Db, key: string, value: CachedResponse): void {
  db.prepare('INSERT OR REPLACE INTO response_cache (key, status, body, sha256, fetched_at_ms) VALUES (?, ?, ?, ?, ?)').run(
    key,
    value.status,
    value.body,
    value.sha256,
    value.fetchedAtMs,
  );
}

// ---- checks (no images: only their SHA-256) --------------------------------

export interface StoredCheck {
  id: string;
  imageSha256: string;
  createdAtMs: number;
  resultJson: string;
  bundleHash: string;
  bundleJson: string;
}

const CHECK_COLUMNS = 'id, image_sha256, created_at_ms, result_json, bundle_hash, bundle_json';

function toStoredCheck(row: Record<string, unknown> | undefined): StoredCheck | null {
  if (!row) return null;
  return {
    id: row.id as string,
    imageSha256: row.image_sha256 as string,
    createdAtMs: row.created_at_ms as number,
    resultJson: row.result_json as string,
    bundleHash: row.bundle_hash as string,
    bundleJson: row.bundle_json as string,
  };
}

export function getCheckByImage(db: Db, imageSha256: string): StoredCheck | null {
  return toStoredCheck(db.prepare(`SELECT ${CHECK_COLUMNS} FROM checks WHERE image_sha256 = ?`).get(imageSha256) as Record<string, unknown> | undefined);
}

export function getCheckById(db: Db, id: string): StoredCheck | null {
  return toStoredCheck(db.prepare(`SELECT ${CHECK_COLUMNS} FROM checks WHERE id = ?`).get(id) as Record<string, unknown> | undefined);
}

/**
 * Store a check unless one for the same image exists; returns the stored row (the earlier
 * one when two runs race), so the first caller's id stays valid.
 */
export function insertCheckOnce(db: Db, c: StoredCheck): StoredCheck {
  db.prepare(`INSERT INTO checks (${CHECK_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(image_sha256) DO NOTHING`).run(
    c.id,
    c.imageSha256,
    c.createdAtMs,
    c.resultJson,
    c.bundleHash,
    c.bundleJson,
  );
  return getCheckByImage(db, c.imageSha256)!;
}

/** Test helper: insert or replace. */
export function putCheck(db: Db, c: StoredCheck): void {
  db.prepare(`INSERT OR REPLACE INTO checks (${CHECK_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)`).run(
    c.id,
    c.imageSha256,
    c.createdAtMs,
    c.resultJson,
    c.bundleHash,
    c.bundleJson,
  );
}

// ---- receipts (public and permanent once verified) ---------------------------

export interface StoredReceipt {
  hash: string;
  checkId: string;
  canonicalJson: string;
  issuer: string;
  message: string;
  createdAtMs: number;
  /** SHA-256 of the image to publish with this receipt, if the issuer chose to. */
  imageSha256: string | null;
  messageSignature: string | null;
  txSignature: string | null;
  txSlot: number | null;
  txBlockTime: number | null;
  genesisJson: string | null;
}

export function getReceipt(db: Db, hash: string): StoredReceipt | null {
  const r = db.prepare('SELECT * FROM receipts WHERE hash = ?').get(hash) as Record<string, unknown> | undefined;
  if (!r) return null;
  return {
    hash: r.hash as string,
    checkId: r.check_id as string,
    canonicalJson: r.canonical_json as string,
    issuer: r.issuer as string,
    message: r.message as string,
    createdAtMs: r.created_at_ms as number,
    imageSha256: (r.image_sha256 as string | null) ?? null,
    messageSignature: (r.message_signature as string | null) ?? null,
    txSignature: (r.tx_signature as string | null) ?? null,
    txSlot: (r.tx_slot as number | null) ?? null,
    txBlockTime: (r.tx_block_time as number | null) ?? null,
    genesisJson: (r.genesis_json as string | null) ?? null,
  };
}

/** A receipt is published only once its message signature or its transaction has verified. */
export function isVerified(r: StoredReceipt): boolean {
  return r.messageSignature !== null || r.txSignature !== null;
}

/** Insert once; an existing receipt (same hash) is never overwritten. Images are stored once by SHA-256. */
export function createReceipt(
  db: Db,
  r: Pick<StoredReceipt, 'hash' | 'checkId' | 'canonicalJson' | 'issuer' | 'message' | 'createdAtMs'> & { image: { sha256: string; bytes: Uint8Array } | null },
): void {
  db.transaction(() => {
    if (r.image) db.prepare('INSERT OR IGNORE INTO receipt_images (sha256, image) VALUES (?, ?)').run(r.image.sha256, Buffer.from(r.image.bytes));
    db.prepare('INSERT OR IGNORE INTO receipts (hash, check_id, canonical_json, issuer, message, created_at_ms, image_sha256) VALUES (?, ?, ?, ?, ?, ?, ?)').run(
      r.hash, r.checkId, r.canonicalJson, r.issuer, r.message, r.createdAtMs, r.image?.sha256 ?? null,
    );
  })();
}

export function getReceiptImage(db: Db, sha256: string): Uint8Array | null {
  const row = db.prepare('SELECT image FROM receipt_images WHERE sha256 = ?').get(sha256) as { image: Buffer } | undefined;
  return row ? new Uint8Array(row.image) : null;
}

export function setMessageSignature(db: Db, hash: string, signature: string): void {
  db.prepare('UPDATE receipts SET message_signature = ? WHERE hash = ? AND message_signature IS NULL').run(signature, hash);
}

export function setTransaction(db: Db, hash: string, signature: string, slot: number, blockTime: number | null, genesisJson: string): void {
  db.prepare('UPDATE receipts SET tx_signature = ?, tx_slot = ?, tx_block_time = ?, genesis_json = ? WHERE hash = ? AND tx_signature IS NULL').run(signature, slot, blockTime, genesisJson, hash);
}

/** Replace a Genesis result only for the stored transaction (used to retry a failed check). */
export function updateGenesis(db: Db, hash: string, txSignature: string, genesisJson: string): void {
  db.prepare('UPDATE receipts SET genesis_json = ? WHERE hash = ? AND tx_signature = ?').run(genesisJson, hash, txSignature);
}

// ---- small key-value store -----------------------------------------------

export function getKv(db: Db, key: string): { value: string; updatedAtMs: number } | null {
  const row = db.prepare('SELECT value, updated_at_ms FROM kv WHERE key = ?').get(key) as
    | { value: string; updated_at_ms: number }
    | undefined;
  return row ? { value: row.value, updatedAtMs: row.updated_at_ms } : null;
}

export function setKv(db: Db, key: string, value: string, atMs: number): void {
  db.prepare('INSERT OR REPLACE INTO kv (key, value, updated_at_ms) VALUES (?, ?, ?)').run(key, value, atMs);
}

/** Free bytes on the disk holding the database file (null for :memory: or when unknown). */
export function freeBytes(path: string): number | null {
  if (path === ':memory:') return null;
  try {
    const s = statfsSync(dirname(path));
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return null;
  }
}

/** Write, read back and delete one row: proves the disk is writable (/health/deep). */
export function diskWriteTest(db: Db, atMs: number): boolean {
  const key = `disk_write_test_${atMs}`;
  setKv(db, key, 'ok', atMs);
  const ok = getKv(db, key)?.value === 'ok';
  db.prepare('DELETE FROM kv WHERE key = ?').run(key);
  return ok;
}
