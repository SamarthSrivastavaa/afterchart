import { createHash, randomUUID } from 'node:crypto';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { ANDROID_APPS, assetLinks } from './assetlinks.ts';
import { CheckError, runCheck, type CheckDeps, type CheckResult, type CheckStage, type StageDetail } from './check.ts';
import type { CoinGecko } from './coingecko.ts';
import { methodVersion, type LoadedMethodConfig } from './config.ts';
import { createReceipt, diskWriteTest, freeBytes, getCheckById, getReceipt, getReceiptImage, isVerified, setMessageSignature, setTransaction, updateGenesis, type Db, type StoredCheck, type StoredReceipt } from './db.ts';
import {
  PRIVACY_TEXT,
  base58Bytes,
  checkTransaction,
  explorerUrl,
  isPubkey,
  memoFor,
  receiptBundle,
  receiptHtml,
  receiptMessage,
  verifyMessageSignature,
  type Solana,
} from './receipts.ts';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
/** B4: 20 checks per IP per 10 min. */
export const CHECKS_PER_WINDOW = 20;
export const CHECK_WINDOW_MS = 10 * 60_000;

/**
 * Sliding-window counter per key, in memory (a restart only loosens it). Memory is bounded:
 * idle keys are swept at most once per window, and beyond `maxKeys` the least recently
 * seen key is dropped.
 */
export class RateLimiter {
  private readonly hits = new Map<string, number[]>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly maxKeys: number;
  private lastSweepMs = 0;
  constructor(limit: number, windowMs: number, maxKeys = 50_000) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }
  get size(): number {
    return this.hits.size;
  }
  /** Records a hit; returns 0 when allowed, else the seconds until the next slot. */
  take(key: string, nowMs: number): number {
    if (nowMs - this.lastSweepMs >= this.windowMs) {
      for (const [k, v] of this.hits) if (v.every((t) => nowMs - t >= this.windowMs)) this.hits.delete(k);
      this.lastSweepMs = nowMs;
    }
    const recent = (this.hits.get(key) ?? []).filter((t) => nowMs - t < this.windowMs);
    this.hits.delete(key); // re-insert: Map order is least recently seen first
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return Math.ceil((recent[0]! + this.windowMs - nowMs) / 1000);
    }
    recent.push(nowMs);
    this.hits.set(key, recent);
    while (this.hits.size > this.maxKeys) this.hits.delete(this.hits.keys().next().value!);
    return 0;
  }
}

/**
 * The client address used for limits. Each trusted proxy appends the address it saw, so the
 * client is `trustedHops` from the right of X-Forwarded-For (earlier entries are whatever the
 * client sent). Without the header, the socket address. IPv6 addresses are grouped by /64.
 */
export function clientIp(forwardedFor: string | undefined, socketAddress: string | undefined, trustedHops = 1): string {
  const hops = (forwardedFor ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  const ip = (trustedHops > 0 && hops.length >= trustedHops ? hops[hops.length - trustedHops] : undefined) ?? socketAddress ?? 'unknown';
  return ip.includes(':') && !ip.startsWith('::ffff:') ? `${ip.split(':').slice(0, 4).join(':')}::/64` : ip.replace(/^::ffff:/, '');
}

/** PNG, JPEG or WebP by magic bytes (the declared type is not trusted). */
export function imageKind(b: Uint8Array): 'png' | 'jpeg' | 'webp' | null {
  const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && PNG_SIG.every((v, i) => b[i] === v)) return 'png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpeg';
  if (b.length >= 12 && String.fromCharCode(...b.slice(0, 4)) === 'RIFF' && String.fromCharCode(...b.slice(8, 12)) === 'WEBP') return 'webp';
  return null;
}

export interface AppDeps {
  commit: string;
  methodTag: string;
  method: LoadedMethodConfig;
  db: Db;
  dbPath: string;
  cg: CoinGecko;
  now?: () => number;
  /** Proxies that append to X-Forwarded-For (TRUSTED_PROXY_HOPS; Render: 1). */
  trustedProxyHops?: number;
  /** The image library actually loaded (shown by /health). */
  imageLibrary?: { sharp: string; vips: string; native: boolean };
  /** The OCR engine and model (Q42). */
  ocrEngine?: { engine: string; version: string; model: string; model_sha256: string };
  /** Devnet and mainnet RPC access for receipts; null when not configured. */
  solana: Solana | null;
  /** Check ids of the saved samples, in display order (SAMPLE_CHECK_IDS; PLACEHOLDER(T25): none yet). */
  sampleIds?: readonly string[];
  /**
   * Everything else the check pipeline needs. `method` and `methodVersion` default to the
   * ones /health reports (tests may override them).
   */
  check: Omit<CheckDeps, 'db' | 'cg' | 'now' | 'method' | 'methodVersion'> & Partial<Pick<CheckDeps, 'method' | 'methodVersion'>>;
}

export function createApp(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const app = new Hono();
  const version = methodVersion(deps.methodTag, deps.method.sha256);
  const ipOf = (c: Context) => {
    let socket: string | undefined;
    try {
      socket = getConnInfo(c).remote.address;
    } catch {
      socket = undefined; // not on a Node socket (tests)
    }
    return clientIp(c.req.header('x-forwarded-for'), socket, deps.trustedProxyHops ?? 1);
  };
  const deepLimiter = new RateLimiter(60, 3_600_000); // /health/deep writes to disk: 60 per IP per hour (Q11)
  const receiptLimiter = new RateLimiter(10, 3_600_000); // B4: 10 per IP per hour
  const blockhashLimiter = new RateLimiter(60, 3_600_000); // B4: 60 per IP per hour
  const attestLimiter = new RateLimiter(30, 3_600_000); // signature and transaction verification

  // Never echo error text (it could carry response bodies); log only the error's name.
  app.onError((err, c) => {
    console.error(`unhandled ${err.name}`);
    return c.json({ error: 'server_error', message: 'Something went wrong on our side. Try again.' }, 500);
  });

  /** Liveness. No outside calls (B4). */
  app.get('/health', (c) =>
    c.json({
      status: 'ok',
      commit: deps.commit,
      method_version: version,
      config_sha256: deps.method.sha256,
      image_library: deps.imageLibrary ?? null,
      ocr_engine: deps.ocrEngine ?? null,
      // Only when a test flag is on (never on the service the benchmark runs against).
      ...(deps.check.testDataTimeout ? { test_flags: { data_timeout: true } } : {}),
    }),
  );

  /** For the monitor: CoinGecko /key (cached 5 min), a disk write test, remaining credits. */
  app.get('/health/deep', async (c) => {
    const waitDeep = deepLimiter.take(ipOf(c), now());
    if (waitDeep > 0) return c.json({ error: 'rate_limited', message: 'Too many requests.' }, 429, { 'Retry-After': String(waitDeep) });
    let coingecko: { ok: boolean; plan?: string; rate_limit_per_minute?: number; error?: string };
    try {
      const info = await deps.cg.key();
      coingecko = { ok: true, plan: info.plan, rate_limit_per_minute: info.rate_limit_request_per_minute };
    } catch (e) {
      // coingecko.ts throws fixed messages only ("http 401", "bad /key response").
      coingecko = { ok: false, error: e instanceof Error ? e.message : 'unknown error' };
    }
    let disk = false;
    try {
      disk = diskWriteTest(deps.db, now());
    } catch {
      disk = false;
    }
    let credits: number | null = null;
    try {
      credits = deps.cg.creditsRemaining();
    } catch {
      credits = null;
    }
    const ok = coingecko.ok && disk;
    return c.json(
      {
        status: ok ? 'ok' : 'degraded',
        commit: deps.commit,
        method_version: version,
        coingecko,
        disk_write: disk,
        db_path: deps.dbPath,
        disk_free_bytes: freeBytes(deps.dbPath),
        credits_remaining: credits,
        // Low credits are not an outage (status stays 200); the monitor alerts on them separately.
        credit_floor: deps.check.creditFloor,
        credits_ok: credits !== null && credits >= deps.check.creditFloor,
      },
      ok ? 200 : 503,
    );
  });

  /** Multipart upload, field `image`: the original bytes (B3). Full result JSON. */
  const checkBodyLimit = bodyLimit({
    maxSize: MAX_IMAGE_BYTES + 64 * 1024, // the image plus multipart framing; enforced on chunked bodies too
    onError: (c) => c.json({ error: 'too_large', message: 'Images up to 8 MB.' }, 413),
  });
  const checkLimiter = new RateLimiter(CHECKS_PER_WINDOW, CHECK_WINDOW_MS);
  app.post('/v1/checks', checkBodyLimit, async (c) => {
    const wait = checkLimiter.take(ipOf(c), now());
    if (wait > 0) {
      c.header('Retry-After', String(wait));
      return c.json({ error: 'rate_limited', message: 'Too many checks from this network. Try again in a few minutes.' }, 429);
    }
    let body: Record<string, unknown>;
    try {
      body = await c.req.parseBody();
    } catch {
      return c.json({ error: 'bad_request', message: 'Send the image as multipart field "image".' }, 400);
    }
    const file = body.image;
    if (!(file instanceof File)) return c.json({ error: 'bad_request', message: 'Send the image as multipart field "image".' }, 400);
    if (file.size > MAX_IMAGE_BYTES) return c.json({ error: 'too_large', message: 'Images up to 8 MB.' }, 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!imageKind(bytes)) return c.json({ error: 'unsupported_type', message: 'PNG, JPEG or WebP only.' }, 415);
    // Server time starts once the upload is in memory, so it measures the check, not the network.
    const received = now();
    const run = (onStage?: (s: CheckStage, d: StageDetail) => void) =>
      runCheck(bytes, {
        ...deps.check,
        method: deps.check.method ?? deps.method.config,
        methodVersion: deps.check.methodVersion ?? version,
        db: deps.db,
        cg: deps.cg,
        now,
        ...(onStage ? { onStage } : {}),
      });
    if (/(^|[,;\s])respond-async($|[,;\s])/i.test(c.req.header('Prefer') ?? '')) {
      // Asynchronous (builder, Dec 11): answer with a job id at once; the app polls GET /v1/checks/{id}.
      // When the job is done, the app switches to result.id (the stored check), which outlives the job.
      sweepJobs();
      if (jobs.size >= MAX_JOBS) return c.json({ error: 'busy', message: 'The server is busy. Try again in a minute.' }, 503);
      const id = `${JOB_PREFIX}${randomUUID()}`;
      const job: Job = { status: 'running', stage: 'reading', detail: {}, finishedAt: null };
      jobs.set(id, job);
      const current = () => jobs.get(id) === job;
      run((stage, detail) => {
        if (current()) {
          job.stage = stage;
          job.detail = detail;
        }
      }).then(
        (result) => {
          if (current()) jobs.set(id, { status: 'done', result: { ...result, server_ms: now() - received }, finishedAt: now() });
        },
        (e: unknown) => {
          if (current()) jobs.set(id, { status: 'error', ...checkErrorBody(e), server_ms: now() - received, finishedAt: now() });
        },
      );
      c.header('Location', `/v1/checks/${id}`);
      c.header('Preference-Applied', 'respond-async');
      return c.json({ id, status: 'running', stage: job.stage, detail: job.detail }, 202);
    }
    try {
      const result = await run();
      // Server time from request received to response ready (D5 metric 12); not part of the bundle.
      return c.json({ ...result, server_ms: now() - received });
    } catch (e) {
      if (!(e instanceof CheckError)) throw e; // the app's error handler answers 500 and logs the name only
      const body = checkErrorBody(e);
      return c.json({ error: body.error, message: body.message, server_ms: now() - received }, body.http_status as 413 | 422 | 500 | 503 | 504);
    }
  });

  /** In-progress and recently finished asynchronous checks (memory only: one instance; B7). */
  type Job =
    | { status: 'running'; stage: CheckStage; detail: StageDetail; finishedAt: null }
    | { status: 'done'; result: CheckResult & { server_ms: number }; finishedAt: number }
    | { status: 'error'; error: string; message: string; http_status: number; server_ms: number; finishedAt: number };
  const jobs = new Map<string, Job>();
  /** Job ids start with this, so an id the server no longer knows (a restart) is told apart from a bad id. */
  const JOB_PREFIX = 'j_';
  /** A finished job stays readable this long; the result itself is stored (unless transient) and keeps its own id. */
  const JOB_TTL_MS = 10 * 60_000;
  /** Running jobs are bounded by the check deadline; this caps memory across many IPs. */
  const MAX_JOBS = 500;
  const sweepJobs = () => {
    for (const [id, j] of jobs) if (j.finishedAt !== null && now() - j.finishedAt > JOB_TTL_MS) jobs.delete(id);
  };

  /** A refused check as the API reports it. Anything unexpected is a 500 with no detail. */
  function checkErrorBody(e: unknown): { error: string; message: string; http_status: number } {
    if (e instanceof CheckError) {
      const messages: Record<CheckError['code'], string> = {
        credit_floor: 'New checks are paused to keep samples and receipts working. Saved results still open.',
        ocr_unavailable: 'Text recognition is unavailable right now. Try again later.',
        data_timeout: 'The data took too long. Try again.',
        unreadable_image: 'This file could not be read as an image.',
        too_large: 'Images up to 8 MB and 10 megapixels.',
      };
      return { error: e.code, message: messages[e.code], http_status: e.status };
    }
    // Name only: a message may quote text read from the screenshot.
    console.error('check failed:', e instanceof Error ? e.name : typeof e);
    return { error: 'server_error', message: 'Something went wrong on our side. Try again.', http_status: 500 };
  }

  /** A stored check as the API serves it: the result with its bundle. */
  const storedResult = (row: StoredCheck) => ({ ...JSON.parse(row.resultJson), bundle: JSON.parse(row.bundleJson), cached: true });

  /** A stored result (no image). */
  app.get('/v1/checks/:id', (c) => {
    sweepJobs();
    const id = c.req.param('id');
    const job = jobs.get(id);
    if (job) {
      const { finishedAt: _f, ...rest } = job;
      return c.json({ id, ...rest });
    }
    if (id.startsWith(JOB_PREFIX)) {
      return c.json({ error: 'check_lost', message: 'This check is no longer on the server (it restarted, or the check finished long ago). Send the screenshot again.' }, 410);
    }
    const row = getCheckById(deps.db, c.req.param('id'));
    if (!row) return c.json({ error: 'not_found', message: 'No saved result with this id.' }, 404);
    return c.json(storedResult(row));
  });

  /**
   * B4: the saved sample results with their bundles (stored checks; no data call). The app does
   * not use this route: its samples ship in the APK so they open offline (T25, G3).
   */
  app.get('/v1/samples', (c) => {
    const samples = (deps.sampleIds ?? []).flatMap((id) => {
      const row = getCheckById(deps.db, id);
      return row ? [storedResult(row)] : [];
    });
    return c.json({ samples }, 200, { 'cache-control': 'public, max-age=300' });
  });

  // ---- receipts (B8) --------------------------------------------------------------------

  const receiptBodyLimit = bodyLimit({
    maxSize: Math.ceil((MAX_IMAGE_BYTES * 4) / 3) + 4096, // an image re-sent as base64, plus the fields
    onError: (c) => c.json({ error: 'too_large', message: 'Images up to 8 MB.' }, 413),
  });
  const smallBodyLimit = bodyLimit({ maxSize: 4096, onError: (c) => c.json({ error: 'too_large' }, 413) });
  const notPublished = (c: Context) => c.json({ error: 'not_found', message: 'No published receipt with this id (receipts are published once signed).' }, 404);
  const verifiedReceipt = (hash: string): StoredReceipt | null => {
    const r = getReceipt(deps.db, hash);
    return r && isVerified(r) ? r : null;
  };

  /** {check_id, issuer_pubkey, include_image, image_base64?} → {bundle_hash, memo, message}. Nothing is public until verified. */
  app.post('/v1/receipts', receiptBodyLimit, async (c) => {
    const wait = receiptLimiter.take(ipOf(c), now());
    if (wait) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(wait) });
    const body = (await c.req.json().catch(() => null)) as { check_id?: unknown; issuer_pubkey?: unknown; include_image?: unknown; image_base64?: unknown } | null;
    if (!body || typeof body.check_id !== 'string' || typeof body.issuer_pubkey !== 'string' || !isPubkey(body.issuer_pubkey)) {
      return c.json({ error: 'bad_request', message: 'check_id and a valid issuer_pubkey are required.' }, 400);
    }
    const check = getCheckById(deps.db, body.check_id);
    if (!check) return c.json({ error: 'not_found' }, 404);
    const includeImage = body.include_image === true;
    let image: { sha256: string; bytes: Uint8Array } | null = null;
    if (includeImage) {
      // The server keeps no images, so publishing one means sending it again; it must be the same bytes (Q26).
      const bytes = typeof body.image_base64 === 'string' ? new Uint8Array(Buffer.from(body.image_base64, 'base64')) : null;
      if (!bytes || bytes.length > MAX_IMAGE_BYTES || !imageKind(bytes) || createHash('sha256').update(bytes).digest('hex') !== check.imageSha256) {
        return c.json({ error: 'image_mismatch', message: 'To publish the image, send the same image that was checked.' }, 400);
      }
      image = { sha256: check.imageSha256, bytes };
    }
    const { hash, canonical } = receiptBundle(JSON.parse(check.bundleJson) as Record<string, unknown>, body.issuer_pubkey, includeImage);
    const at = now();
    createReceipt(deps.db, { hash, checkId: check.id, canonicalJson: canonical, issuer: body.issuer_pubkey, message: receiptMessage(hash, new Date(at).toISOString()), createdAtMs: at, image });
    const stored = getReceipt(deps.db, hash)!;
    return c.json({ bundle_hash: hash, memo: memoFor(hash), message: stored.message });
  });

  /** {signature}: the 64-byte ed25519 signature (base58) over the receipt message, or MWA's signed payload. */
  app.post('/v1/receipts/:hash/message-signature', smallBodyLimit, async (c) => {
    const wait = attestLimiter.take(ipOf(c), now());
    if (wait) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(wait) });
    const r = getReceipt(deps.db, c.req.param('hash'));
    if (!r) return c.json({ error: 'not_found' }, 404);
    const body = (await c.req.json().catch(() => null)) as { signature?: unknown } | null;
    const sig = typeof body?.signature === 'string' ? body.signature : '';
    if (!verifyMessageSignature(r.message, sig, r.issuer)) return c.json({ error: 'bad_signature', message: 'The signature does not verify for this receipt and wallet.' }, 400);
    setMessageSignature(deps.db, r.hash, sig);
    return c.json({ verified: true });
  });

  /** {signature}: the devnet transaction anchoring the memo. Idempotent for the same signature. */
  app.post('/v1/receipts/:hash/tx', smallBodyLimit, async (c) => {
    const wait = attestLimiter.take(ipOf(c), now());
    if (wait) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(wait) });
    if (!deps.solana) return c.json({ error: 'solana_unavailable' }, 503);
    const r = getReceipt(deps.db, c.req.param('hash'));
    if (!r) return c.json({ error: 'not_found' }, 404);
    const body = (await c.req.json().catch(() => null)) as { signature?: unknown } | null;
    const sig = typeof body?.signature === 'string' ? body.signature : '';
    if (!base58Bytes(sig, 64)) return c.json({ error: 'bad_request', message: 'signature must be a base58 transaction signature.' }, 400);
    if (r.txSignature) {
      if (r.txSignature !== sig) return c.json({ error: 'already_anchored', message: 'This receipt is anchored by another transaction.' }, 409);
      let genesis = r.genesisJson ? (JSON.parse(r.genesisJson) as { checked?: boolean }) : null;
      if (!genesis?.checked) {
        const fresh = { ...(await deps.solana.genesis(r.issuer)), checked_at: new Date(now()).toISOString() };
        if (fresh.checked) updateGenesis(deps.db, r.hash, sig, JSON.stringify(fresh));
        genesis = fresh;
      }
      return c.json({ verified: true, slot: r.txSlot, block_time: r.txBlockTime, genesis });
    }
    const tx = await deps.solana.finalizedTransaction(sig);
    if (!tx) return c.json({ status: 'pending', message: 'Not finalized yet. Try again shortly.' }, 202);
    const verdict = checkTransaction(tx, memoFor(r.hash), r.issuer);
    if (!verdict.ok) return c.json({ error: verdict.reason }, 400);
    const genesis = { ...(await deps.solana.genesis(r.issuer)), checked_at: new Date(now()).toISOString(), devnet_rpc: deps.solana.devnetHost };
    setTransaction(deps.db, r.hash, sig, verdict.slot, verdict.blockTime, JSON.stringify(genesis));
    return c.json({ verified: true, slot: verdict.slot, block_time: verdict.blockTime, genesis });
  });

  /** Latest devnet blockhash; with ?pubkey= also the devnet balance for the app's fee check. */
  /**
   * "Is this the same file?" Multipart field `image`. Answers only for a published receipt, and
   * only whether the SHA-256 of these bytes equals the receipt's image_sha256. The bytes are
   * hashed in memory and dropped; nothing about them is stored or returned.
   */
  const matchLimiter = new RateLimiter(30, 3_600_000);
  const matchBodyLimit = bodyLimit({ maxSize: MAX_IMAGE_BYTES + 64 * 1024, onError: (c) => c.json({ error: 'too_large', message: 'Images up to 8 MB.' }, 413) });
  app.post('/v1/receipts/:hash/match-image', matchBodyLimit, async (c) => {
    const wait = matchLimiter.take(ipOf(c), now());
    if (wait) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(wait) });
    const r = verifiedReceipt(c.req.param('hash'));
    if (!r) return notPublished(c);
    let body: Record<string, unknown>;
    try {
      body = await c.req.parseBody();
    } catch {
      return c.json({ error: 'bad_request', message: 'Send the image as multipart field "image".' }, 400);
    }
    const file = body.image;
    if (!(file instanceof File)) return c.json({ error: 'bad_request', message: 'Send the image as multipart field "image".' }, 400);
    if (file.size > MAX_IMAGE_BYTES) return c.json({ error: 'too_large', message: 'Images up to 8 MB.' }, 413);
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!imageKind(bytes)) return c.json({ error: 'unsupported_type', message: 'PNG, JPEG or WebP only.' }, 415);
    const bundle = JSON.parse(r.canonicalJson) as { image_sha256?: unknown };
    const match = typeof bundle.image_sha256 === 'string' && createHash('sha256').update(bytes).digest('hex') === bundle.image_sha256;
    return c.json({ match });
  });

  app.get('/v1/solana/blockhash', async (c) => {
    const wait = blockhashLimiter.take(ipOf(c), now());
    if (wait) return c.json({ error: 'rate_limited' }, 429, { 'Retry-After': String(wait) });
    if (!deps.solana) return c.json({ error: 'solana_unavailable' }, 503);
    const pubkey = c.req.query('pubkey');
    if (pubkey !== undefined && !isPubkey(pubkey)) return c.json({ error: 'bad_request', message: 'pubkey must be a base58 public key.' }, 400);
    try {
      const bh = await deps.solana.latestBlockhash();
      const balance = pubkey ? { balance_lamports: await deps.solana.balance(pubkey) } : {};
      return c.json({ ...bh, ...balance }, 200, { 'cache-control': 'no-store' });
    } catch {
      return c.json({ error: 'rpc_unavailable' }, 503);
    }
  });

  app.get('/r/:hash/image', (c) => {
    const r = verifiedReceipt(c.req.param('hash'));
    const bytes = r?.imageSha256 ? getReceiptImage(deps.db, r.imageSha256) : null;
    if (!bytes) return notPublished(c);
    const kind = imageKind(bytes);
    const type = kind === 'png' ? 'image/png' : kind === 'jpeg' ? 'image/jpeg' : 'image/webp';
    return c.body(Buffer.from(bytes), 200, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=31536000, immutable' });
  });

  /** Message, signatures, transaction and Genesis result, for third-party verification (T33). */
  app.get('/r/:hash/attestations.json', (c) => {
    const r = verifiedReceipt(c.req.param('hash'));
    if (!r) return notPublished(c);
    return c.json({
      bundle_hash: r.hash,
      issuer: r.issuer,
      message: r.message,
      message_signature: r.messageSignature,
      tx: r.txSignature ? { signature: r.txSignature, slot: r.txSlot, block_time: r.txBlockTime, explorer: explorerUrl(r.txSignature) } : null,
      genesis: r.genesisJson ? JSON.parse(r.genesisJson) : null,
    });
  });

  /** /r/{hash} (page) and /r/{hash}.json (the exact canonical bytes, so anyone can re-hash them). */
  app.get('/r/:name', (c) => {
    const name = c.req.param('name');
    const json = name.endsWith('.json');
    const r = verifiedReceipt(json ? name.slice(0, -5) : name);
    if (!r) return notPublished(c);
    if (json) return c.body(r.canonicalJson, 200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' });
    const b = JSON.parse(r.canonicalJson) as { state?: string; reason?: string | null; after_error?: string | null; windows?: Array<{ start: string; end: string; pools: string[] }> };
    const g = r.genesisJson ? (JSON.parse(r.genesisJson) as { holds?: boolean }) : null;
    return c.html(
      receiptHtml({
        hash: r.hash,
        issuer: r.issuer,
        state: b.state ?? 'unknown',
        reason: b.reason ?? null,
        afterError: b.after_error ?? null,
        windows: b.windows ?? [],
        messageSignature: r.messageSignature,
        tx: r.txSignature ? { signature: r.txSignature, slot: r.txSlot ?? 0, blockTime: r.txBlockTime } : null,
        genesisHolds: g?.holds === true,
        imagePublished: r.imageSha256 !== null,
      }),
    );
  });

  app.get('/privacy', (c) => c.text(PRIVACY_TEXT));

  /** Lets wallets verify the app's MWA identity (this domain); see assetlinks.ts. */
  const links = assetLinks(ANDROID_APPS);
  app.get('/.well-known/assetlinks.json', (c) => c.json(links));

  return app;
}
