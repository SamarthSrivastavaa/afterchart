import { Hono } from 'hono';
import type { CoinGecko } from './coingecko.ts';
import { methodVersion, type LoadedMethodConfig } from './config.ts';
import { diskWriteTest, freeBytes, type Db } from './db.ts';

export interface AppDeps {
  commit: string;
  methodTag: string;
  method: LoadedMethodConfig;
  db: Db;
  dbPath: string;
  cg: CoinGecko;
  now?: () => number;
}

export function createApp(deps: AppDeps) {
  const now = deps.now ?? Date.now;
  const app = new Hono();
  const version = methodVersion(deps.methodTag, deps.method.sha256);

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

  return app;
}
