import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { CheckError, runCheck, type CheckDeps } from './check.ts';
import type { CoinGecko } from './coingecko.ts';
import { methodVersion, type LoadedMethodConfig } from './config.ts';
import { diskWriteTest, freeBytes, getCheckById, type Db } from './db.ts';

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
    try {
      const result = await runCheck(bytes, {
        ...deps.check,
        method: deps.check.method ?? deps.method.config,
        methodVersion: deps.check.methodVersion ?? version,
        db: deps.db,
        cg: deps.cg,
        now,
      });
      // Server time from request received to response ready (D5 metric 12); not part of the bundle.
      return c.json({ ...result, server_ms: now() - received });
    } catch (e) {
      if (e instanceof CheckError) {
        const messages: Record<CheckError['code'], string> = {
          credit_floor: 'New checks are paused to keep samples and receipts working. Saved results still open.',
          ocr_unavailable: 'Text recognition is unavailable right now. Try again later.',
          data_timeout: 'The data took too long. Try again.',
          unreadable_image: 'This file could not be read as an image.',
        };
        return c.json({ error: e.code, message: messages[e.code], server_ms: now() - received }, e.status as 422 | 503 | 504);
      }
      throw e;
    }
  });

  /** A stored result (no image). */
  app.get('/v1/checks/:id', (c) => {
    const row = getCheckById(deps.db, c.req.param('id'));
    if (!row) return c.json({ error: 'not_found', message: 'No saved result with this id.' }, 404);
    return c.json({ ...JSON.parse(row.resultJson), bundle: JSON.parse(row.bundleJson), cached: true });
  });

  return app;
}
