import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { CheckError, runCheck, type CheckDeps } from './check.ts';
import type { CoinGecko } from './coingecko.ts';
import { methodVersion, type LoadedMethodConfig } from './config.ts';
import { diskWriteTest, freeBytes, getCheckById, type Db } from './db.ts';

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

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
  app.post('/v1/checks', checkBodyLimit, async (c) => {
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
    try {
      const result = await runCheck(bytes, {
        ...deps.check,
        method: deps.check.method ?? deps.method.config,
        methodVersion: deps.check.methodVersion ?? version,
        db: deps.db,
        cg: deps.cg,
        now,
      });
      return c.json(result);
    } catch (e) {
      if (e instanceof CheckError) {
        const message =
          e.code === 'credit_floor'
            ? 'New checks are paused to keep samples and receipts working. Saved results still open.'
            : e.code === 'ocr_unavailable'
              ? 'Text recognition is unavailable right now. Try again later.'
              : 'The data took too long. Try again.';
        return c.json({ error: e.code, message }, e.status as 503 | 504);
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
