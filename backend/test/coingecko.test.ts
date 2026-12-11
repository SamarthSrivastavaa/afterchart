import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  BudgetExceededError,
  CheckBudget,
  CoinGeckoHttpError,
  DeadlineExceededError,
  TokenBucket,
  createCoinGecko,
  creditGuard,
} from '../src/coingecko.ts';
import { countCallsSince } from '../src/db.ts';
import { fakeFetch, manualClock, memDb, ohlcvBody, type FakeReply } from './helpers.ts';

const BASE = 'https://pro-api.coingecko.com/api/v3';
const KEY = 'cg-secret-7f3a9c';

function setup(route: (url: URL, n: number) => FakeReply) {
  const clock = manualClock();
  const db = memDb();
  const ff = fakeFetch(route);
  const cg = createCoinGecko({ apiKey: KEY, baseUrl: BASE, db, fetch: ff.fetch, now: clock.now, sleep: clock.sleep, random: () => 0.5 });
  return { clock, db, ff, cg };
}

const okOhlcv = () => ({ status: 200, body: ohlcvBody([[0, 1, 1, 1, 1, 1]]) });

describe('quiet units after the last trade (CoinGecko anchors the series at the last trade; Dec 11 probe)', () => {
  // Real API: a series ends at the last traded unit <= before_timestamp; quiet units between
  // trades come back flat at the previous close with v=0, but quiet units after the last trade
  // are left out. The client adds them only when the pool traded again after before_timestamp
  // (then they are between two trades); otherwise they stay missing (unknown).
  const T0 = Date.UTC(2026, 11, 7, 12, 0, 0) / 1000;
  const series = ohlcvBody([[T0 + 60, 1, 2, 0.5, 1.5, 10], [T0, 1, 1, 1, 1, 0]]);
  /** `latest`: the newest traded unit the pool has (served to a call without before_timestamp). */
  const route = (latest: number | null) => (u: URL): FakeReply =>
    u.searchParams.has('before_timestamp')
      ? { status: 200, body: series }
      : { status: 200, body: ohlcvBody(latest === null ? [] : [[latest, 2, 2, 2, 2, 3]]) };

  it('a later trade proves the units quiet: filled up to the requested one, flat at the last close, v=0, marked filled', async () => {
    const { cg, ff } = setup(route(T0 + 3600));
    const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299, limit: 1000 }, null);
    expect(r.candles.map((c) => c.t - T0)).toEqual([0, 60, 120, 180, 240]);
    expect(r.candles.slice(2)).toEqual([120, 180, 240].map((d) => ({ t: T0 + d, o: 1.5, h: 1.5, l: 1.5, c: 1.5, v: 0, filled: true })));
    expect(r.candles[1]!.filled).toBeUndefined();
    const lookup = ff.requests.find((q) => !q.url.searchParams.has('before_timestamp'))!;
    expect(Object.fromEntries(lookup.url.searchParams)).toMatchObject({ limit: '1', include_empty_intervals: 'true', token: 'TOKEN' });
  });

  it('no later trade (stopped trading, or indexing stalled): nothing is filled, the units stay unknown', async () => {
    for (const latest of [T0 + 60, null]) {
      const { cg } = setup(route(latest));
      const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299, limit: 1000 }, null);
      expect(r.candles.map((c) => c.t - T0), String(latest)).toEqual([0, 60]);
    }
  });

  it('keeps the newest `limit` units, also for a gap longer than `limit`', async () => {
    const { cg } = setup(route(T0 + 10 * 86_400)); // a trade after both requests
    const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299, limit: 3 }, null);
    expect(r.candles.map((c) => c.t - T0)).toEqual([120, 180, 240]);
    const long = await cg.ohlcv('solana', 'P2', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 60 + 5000 * 60 + 59, limit: 4 }, null);
    expect(long.candles.map((c) => (c.t - T0 - 60) / 60)).toEqual([4997, 4998, 4999, 5000]);
    expect(long.candles.every((c) => c.filled && c.c === 1.5)).toBe(true);
  });

  it('aggregated candles fill on their own grid', async () => {
    const { cg } = setup(route(T0 + 86_400));
    const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 60 + 3 * 300 + 299, aggregate: 5, limit: 1000 }, null);
    expect(r.candles.map((c) => c.t - T0)).toEqual([0, 60, 360, 660, 960]);
  });

  it('one lookup per series and check, recorded in that check\'s call log; no lookup when nothing is missing', async () => {
    const { cg, ff } = setup(route(T0 + 3600));
    const budget = new CheckBudget(60, 'chk');
    await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299 }, budget);
    await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 239 }, budget);
    expect(ff.requests.filter((q) => !q.url.searchParams.has('before_timestamp'))).toHaveLength(1);
    expect(budget.dataCalls).toHaveLength(3);
    const other = new CheckBudget(60, 'chk2');
    await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299 }, other);
    expect(other.dataCalls.map((c) => c.path).filter((p) => p.endsWith('/minute'))).toHaveLength(2); // its own lookup (a cache hit still logs)
    const lookups = () => ff.requests.filter((q) => !q.url.searchParams.has('before_timestamp')).length;
    const fresh = setup(route(T0 + 3600));
    await fresh.cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 119 }, null); // ends at the last candle
    expect(fresh.ff.requests.filter((q) => !q.url.searchParams.has('before_timestamp'))).toHaveLength(0);
    expect(lookups()).toBe(1);
  });

  it('a series read before the lookup is read again past the cache, and the fill uses the newer series (indexing race)', async () => {
    let clockRef: { advance: (ms: number) => void } | null = null;
    let seriesReads = 0;
    // First read lags (ends at T0+60); a later read has the trade at T0+180 the indexer caught up on.
    // A recent window (10 min before the clock), so the 2 h rule does not apply.
    const R = Date.UTC(2026, 11, 8, 12, 0, 0) / 1000 - 600;
    const lagging = ohlcvBody([[R + 60, 1, 2, 0.5, 1.5, 10], [R, 1, 1, 1, 1, 0]]);
    const caughtUp = ohlcvBody([[R + 180, 1.5, 3, 1.5, 3, 7], [R + 120, 1.5, 1.5, 1.5, 1.5, 0], [R + 60, 1, 2, 0.5, 1.5, 10], [R, 1, 1, 1, 1, 0]]);
    const { cg, ff, clock } = setup((u) => {
      if (!u.searchParams.has('before_timestamp')) {
        clockRef!.advance(1000); // the lookup is answered after the series was read
        return { status: 200, body: ohlcvBody([[R + 420, 2, 2, 2, 2, 3]]) };
      }
      seriesReads++;
      return { status: 200, body: seriesReads === 1 ? lagging : caughtUp };
    });
    clockRef = clock;
    const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: R + 299, limit: 1000 }, null);
    expect(seriesReads).toBe(2);
    expect(ff.requests.filter((q) => q.url.searchParams.has('before_timestamp'))).toHaveLength(2);
    expect(r.candles.map((c) => [c.t - R, c.c, c.filled ?? false])).toEqual([
      [0, 1, false],
      [60, 1.5, false],
      [120, 1.5, false],
      [180, 3, false], // the real trade, never a flat 1.5
      [240, 3, true],
    ]);
  });

  it('parallel reads of one series sent before the lookup completed are both read again (send time, not finish time)', async () => {
    const R = Date.UTC(2026, 11, 8, 12, 0, 0) / 1000 - 600;
    let clockRef: { advance: (ms: number) => void } | null = null;
    const reads: string[] = [];
    const { cg, clock } = setup((u) => {
      if (!u.searchParams.has('before_timestamp')) {
        clockRef!.advance(1000);
        return { status: 200, body: ohlcvBody([[R + 3600, 2, 2, 2, 2, 3]]) };
      }
      reads.push(u.searchParams.get('before_timestamp')!);
      return { status: 200, body: ohlcvBody([[R + 60, 1, 2, 0.5, 1.5, 10], [R, 1, 1, 1, 1, 0]]) };
    });
    clockRef = clock;
    const budget = new CheckBudget(60, 'chk');
    await Promise.all([
      cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: R + 239, limit: 1000 }, budget),
      cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: R + 299, limit: 1000 }, budget),
    ]);
    expect(reads.filter((b) => b === String(R + 239))).toHaveLength(2);
    expect(reads.filter((b) => b === String(R + 299))).toHaveLength(2);
    // A read requested after the lookup completed is trusted at once.
    const n = reads.length;
    await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: R + 179, limit: 1000 }, budget);
    expect(reads.length - n).toBe(1);
  });

  it('a failed second read fills nothing and does not fail the call', async () => {
    const R = Date.UTC(2026, 11, 8, 12, 0, 0) / 1000 - 600;
    let clockRef: { advance: (ms: number) => void } | null = null;
    let seriesReads = 0;
    const { cg, clock } = setup((u) => {
      if (!u.searchParams.has('before_timestamp')) {
        clockRef!.advance(1000);
        return { status: 200, body: ohlcvBody([[R + 3600, 2, 2, 2, 2, 3]]) };
      }
      seriesReads++;
      return seriesReads === 1 ? { status: 200, body: ohlcvBody([[R + 60, 1, 2, 0.5, 1.5, 10], [R, 1, 1, 1, 1, 0]]) } : { status: 404 };
    });
    clockRef = clock;
    const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: R + 299, limit: 1000 }, null);
    expect(r.candles.map((c) => c.t - R)).toEqual([0, 60]);
    expect(seriesReads).toBe(2);
  });

  it('a series read long (2 h) after `before` is trusted without a second read', async () => {
    let clockRef: { advance: (ms: number) => void } | null = null;
    let seriesReads = 0;
    const { cg, clock } = setup((u) => {
      if (!u.searchParams.has('before_timestamp')) {
        clockRef!.advance(1000);
        return { status: 200, body: ohlcvBody([[T0 + 3600, 2, 2, 2, 2, 3]]) };
      }
      seriesReads++;
      return { status: 200, body: series };
    });
    clockRef = clock;
    // The clock is a day after T0, so the series is read long after `before`.
    const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299, limit: 1000 }, null);
    expect(seriesReads).toBe(1);
    expect(r.candles).toHaveLength(5);
  });

  it('a failed or malformed lookup fills nothing and does not fail the series; the next call tries again', async () => {
    for (const bad of [{ status: 500 }, { status: 200, body: { nope: true } }] as FakeReply[]) {
      let failLookup = true;
      const { cg, ff } = setup((u) => (u.searchParams.has('before_timestamp') ? { status: 200, body: series } : failLookup ? bad : { status: 200, body: ohlcvBody([[T0 + 3600, 2, 2, 2, 2, 3]]) }));
      const budget = new CheckBudget(60, 'chk');
      const r = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299, limit: 1000 }, budget);
      expect(r.candles.map((c) => c.t - T0)).toEqual([0, 60]);
      failLookup = false;
      const again = await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 239, limit: 1000 }, budget);
      expect(again.candles.map((c) => c.t - T0)).toEqual([0, 60, 120, 180]);
      expect(ff.requests.filter((q) => !q.url.searchParams.has('before_timestamp')).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('budget and deadline errors in the lookup still end the call', async () => {
    const { cg } = setup(route(T0 + 3600));
    await expect(cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299 }, new CheckBudget(1))).rejects.toBeInstanceOf(BudgetExceededError);
  });

  it('an empty series stays empty (no trade before before_timestamp: nothing to carry forward)', async () => {
    const { cg } = setup(() => ({ status: 200, body: ohlcvBody([]) }));
    expect((await cg.ohlcv('solana', 'P', 'minute', { token: 'TOKEN', beforeTimestamp: T0 + 299 }, null)).candles).toEqual([]);
  });
});

describe('requests', () => {
  it('sends the key only as a header; OHLCV always has include_empty_intervals=true and token', async () => {
    const { ff, cg } = setup(() => ({ status: 200, body: ohlcvBody([[120, 1, 2, 0.5, 1.5, 10], [60, 1, 1, 1, 1, 0]]) }));
    const budget = new CheckBudget(60, 'chk');
    const r = await cg.ohlcv('solana', 'POOL', 'minute', { token: 'TOKEN', beforeTimestamp: 179 }, budget);
    const req = ff.requests[0]!;
    expect(req.headers['x-cg-pro-api-key']).toBe(KEY);
    expect(req.url.toString()).not.toContain(KEY);
    expect(req.url.pathname).toBe('/api/v3/onchain/networks/solana/pools/POOL/ohlcv/minute');
    expect(Object.fromEntries(req.url.searchParams)).toMatchObject({
      include_empty_intervals: 'true',
      token: 'TOKEN',
      before_timestamp: '179',
      limit: '1000',
      currency: 'usd',
    });
    expect(r.candles.map((c) => c.t)).toEqual([60, 120]); // oldest first
    expect(r.baseAddress).toBe('TOKEN');
    expect(budget.dataCalls).toHaveLength(1);
    expect(JSON.stringify(budget.dataCalls)).not.toContain(KEY);
  });

  it('hashes the raw response bytes (BOM and all)', async () => {
    const raw = '﻿{"data":[]}';
    const { cg } = setup(() => ({ status: 200, body: raw }));
    const budget = new CheckBudget(60);
    await cg.get('x', {}, budget, 'none');
    expect(budget.dataCalls[0]!.response_sha256).toBe(createHash('sha256').update(Buffer.from(raw, 'utf8')).digest('hex'));
  });

  it('encodes path segments so an OCR-derived address cannot reach another endpoint', async () => {
    const { ff, cg } = setup(() => ({ status: 200, body: { data: [] } }));
    await cg.poolsMulti('solana', ['A/../../key?x=1', 'B#c'], null);
    const u = ff.requests[0]!.url;
    expect(u.pathname).toBe('/api/v3/onchain/networks/solana/pools/multi/A%2F..%2F..%2Fkey%3Fx%3D1,B%23c');
    expect(u.searchParams.get('x')).toBeNull();
  });

  it('sets a timeout signal on every attempt', async () => {
    const signals: (AbortSignal | null | undefined)[] = [];
    const db = memDb();
    const clock = manualClock();
    const cg = createCoinGecko({
      apiKey: KEY, baseUrl: BASE, db, now: clock.now, sleep: clock.sleep,
      fetch: (async (_u: unknown, init?: RequestInit) => {
        signals.push(init?.signal);
        return new Response('{}', { status: 200 });
      }) as typeof fetch,
    });
    await cg.get('x', {}, null, 'none');
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });
});

describe('retries', () => {
  it('retries 429 and 5xx twice with jittered backoff, then returns the last status', async () => {
    const { clock, ff, cg, db } = setup((_u, n) => (n === 1 ? { status: 429, headers: { 'retry-after': '2' } } : { status: 503 }));
    const budget = new CheckBudget(60);
    const res = await cg.get('x', {}, budget, 'none');
    expect(ff.requests).toHaveLength(3);
    expect(res.status).toBe(503);
    expect(clock.sleeps).toEqual([2000, 1000]); // Retry-After, then 500 * 2^1 * (0.5 + 0.5)
    expect(budget.calls).toBe(1); // one logical request
    expect(countCallsSince(db, 0)).toBe(3); // three real attempts ledgered
  });

  it('honours a long Retry-After by not retrying within the check', async () => {
    const { ff, cg } = setup(() => ({ status: 429, headers: { 'retry-after': '60' } }));
    expect((await cg.get('x', {}, null, 'none')).status).toBe(429);
    expect(ff.requests).toHaveLength(1);
  });

  it('reads Retry-After as an HTTP date against the injected clock, and ignores invalid values', async () => {
    const date = manualClock().now() + 3000;
    const { clock, cg } = setup((_u, n) => (n === 1 ? { status: 429, headers: { 'retry-after': new Date(date).toUTCString() } } : { status: 200 }));
    await cg.get('x', {}, null, 'none');
    expect(clock.sleeps).toEqual([3000]);
    const s2 = setup((_u, n) => (n === 1 ? { status: 503, headers: { 'retry-after': '-1' } } : { status: 200 }));
    await s2.cg.get('x', {}, null, 'none');
    expect(s2.clock.sleeps).toEqual([500]); // jitter fallback
  });

  it('retries network errors and succeeds', async () => {
    const { ff, cg } = setup((_u, n) => (n === 1 ? { status: 0, fail: true } : { status: 200, body: { ok: 1 } }));
    expect((await cg.get('x', {}, null, 'none')).status).toBe(200);
    expect(ff.requests).toHaveLength(2);
  });

  it('does not retry other 4xx', async () => {
    const { ff, cg } = setup(() => ({ status: 400 }));
    expect((await cg.get('x', {}, null, 'none')).status).toBe(400);
    expect(ff.requests).toHaveLength(1);
  });
});

describe('per-check budget and deadline', () => {
  it('caps logical requests, cache hits included, before the request that would exceed it', async () => {
    const { ff, cg } = setup(() => ({ status: 200, body: { data: [] } }));
    const budget = new CheckBudget(3);
    await cg.poolsMulti('solana', ['A'], budget);
    await cg.poolsMulti('solana', ['A'], budget); // cache hit, still charged
    await cg.poolsMulti('solana', ['B'], budget);
    await expect(cg.poolsMulti('solana', ['C'], budget)).rejects.toBeInstanceOf(BudgetExceededError);
    expect(ff.requests).toHaveLength(2);
    expect(budget.calls).toBe(3);
  });

  it('a request never starts after the deadline', async () => {
    const { clock, ff, cg } = setup(() => ({ status: 200 }));
    const budget = new CheckBudget(60, null, clock.now() - 1);
    await expect(cg.get('x', {}, budget, 'none')).rejects.toBeInstanceOf(DeadlineExceededError);
    expect(ff.requests).toHaveLength(0);
  });

  it('a retry never waits past the deadline', async () => {
    const { clock, ff, cg } = setup(() => ({ status: 503 }));
    const budget = new CheckBudget(60, null, clock.now() + 700);
    const res = await cg.get('x', {}, budget, 'none');
    expect(res.status).toBe(503);
    expect(ff.requests).toHaveLength(2); // waits 500 ms once, then 1000 ms would pass the deadline
  });
});

describe('caches', () => {
  it('live data: 30 s, then refetched', async () => {
    const { clock, ff, cg } = setup(() => ({ status: 200, body: { data: [] } }));
    const budget = new CheckBudget(60);
    await cg.poolsMulti('solana', ['A'], budget);
    await cg.poolsMulti('solana', ['A'], budget);
    expect(ff.requests).toHaveLength(1);
    expect(budget.dataCalls.map((d) => d.cached)).toEqual([false, true]);
    clock.advance(30_001);
    await cg.poolsMulti('solana', ['A'], budget);
    expect(ff.requests).toHaveLength(2);
  });

  it('live cache evicts the least recently used entry beyond 500', async () => {
    const { ff, cg } = setup(() => ({ status: 200, body: {} }));
    for (let i = 0; i < 500; i++) await cg.get(`p${i}`, {}, null, 'live');
    await cg.get('p0', {}, null, 'live'); // touch p0: now most recent
    await cg.get('p500', {}, null, 'live'); // evicts p1
    const before = ff.requests.length;
    await cg.get('p0', {}, null, 'live');
    expect(ff.requests.length).toBe(before);
    await cg.get('p1', {}, null, 'live');
    expect(ff.requests.length).toBe(before + 1);
  });

  it('permanent only when the newest candle closed more than 2 h ago', async () => {
    // The candle served is the requested unit itself, so no quiet-unit lookup is involved.
    const { clock, ff, cg } = setup((u) => {
      const b = u.searchParams.get('before_timestamp');
      return { status: 200, body: ohlcvBody([[b === null ? 0 : Math.floor(Number(b) / 60) * 60, 1, 1, 1, 1, 1]]) };
    });
    // `before` is given relative to the time of the first call.
    const twice = async (tf: 'minute' | 'hour' | 'day', offset: number | undefined, aggregate = 1) => {
      const before = offset === undefined ? undefined : clock.now() / 1000 + offset;
      const n = ff.requests.length;
      await cg.ohlcv('solana', `P${tf}${before}${aggregate}`, tf, { token: 'T', beforeTimestamp: before, aggregate }, null);
      clock.advance(31_000);
      await cg.ohlcv('solana', `P${tf}${before}${aggregate}`, tf, { token: 'T', beforeTimestamp: before, aggregate }, null);
      return ff.requests.length - n;
    };
    expect(await twice('hour', -3 * 3600 - 1)).toBe(1); // closed 2 h + 1 s ago
    expect(await twice('hour', -3 * 3600 + 120)).toBe(2); // closes in under 2 h
    expect(await twice('minute', -2 * 3600 - 120)).toBe(1);
    expect(await twice('day', -3 * 3600)).toBe(2); // the day candle is still open
    expect(await twice('hour', -6 * 3600 + 60, 4)).toBe(2); // 4 h candle not closed long enough
    expect(await twice('hour', undefined)).toBe(2); // no before: latest data, live only
  });

  it('never stores an invalid or empty 200 permanently', async () => {
    let body: unknown = { maintenance: true };
    const { clock, ff, cg } = setup(() => ({ status: 200, body }));
    const before = clock.now() / 1000 - 10 * 3600;
    await expect(cg.ohlcv('solana', 'P', 'hour', { token: 'T', beforeTimestamp: before }, null)).rejects.toThrow();
    body = ohlcvBody([]);
    clock.advance(31_000);
    expect((await cg.ohlcv('solana', 'P', 'hour', { token: 'T', beforeTimestamp: before }, null)).candles).toEqual([]);
    body = ohlcvBody([[Math.floor(before / 3600) * 3600, 1, 1, 1, 1, 1]]); // the requested hour itself: nothing to fill
    clock.advance(31_000);
    expect((await cg.ohlcv('solana', 'P', 'hour', { token: 'T', beforeTimestamp: before }, null)).candles).toHaveLength(1);
    expect(ff.requests).toHaveLength(3);
  });

  it('never caches non-200 responses', async () => {
    const { ff, cg } = setup(() => ({ status: 404 }));
    await expect(cg.poolsMulti('solana', ['A'], null)).rejects.toBeInstanceOf(CoinGeckoHttpError);
    await expect(cg.poolsMulti('solana', ['A'], null)).rejects.toBeInstanceOf(CoinGeckoHttpError);
    expect(ff.requests).toHaveLength(2);
  });
});

describe('/key and the credit ledger', () => {
  const keyBody = (remaining: number) => ({ status: 200, body: { plan: 'Analyst', rate_limit_request_per_minute: 500, current_remaining_monthly_calls: remaining } });

  it('remaining credits = snapshot minus later calls; the guard refuses below the floor', async () => {
    const { clock, cg } = setup((u) => (u.pathname.endsWith('/key') ? keyBody(50_002) : { status: 200, body: {} }));
    expect(cg.creditsRemaining()).toBeNull();
    await cg.key();
    expect(cg.creditsRemaining()).toBe(50_002);
    clock.advance(1);
    await cg.get('a', {}, null, 'none');
    await cg.get('b', {}, null, 'none');
    expect(cg.creditsRemaining()).toBe(50_000);
    expect((await creditGuard(cg, 50_000)).allowed).toBe(true);
    await cg.get('c', {}, null, 'none');
    expect((await creditGuard(cg, 50_000)).allowed).toBe(false);
  });

  it('caches /key for 5 min and failures for 60 s; concurrent callers share one request', async () => {
    let status = 200;
    const { clock, ff, cg } = setup(() => (status === 200 ? keyBody(1) : { status }));
    await Promise.all([cg.key(), cg.key(), cg.key()]);
    expect(ff.requests).toHaveLength(1);
    clock.advance(5 * 60_000 - 1);
    await cg.key();
    expect(ff.requests).toHaveLength(1);
    clock.advance(1);
    status = 401;
    await expect(cg.key()).rejects.toThrow('http 401');
    await expect(cg.key()).rejects.toThrow('http 401');
    expect(ff.requests).toHaveLength(2); // 401 is not retried, and the failure is cached
    clock.advance(60_000);
    status = 200;
    await cg.key();
    expect(ff.requests).toHaveLength(3);
  });

  it('rejects a /key response without the fields the ledger relies on', async () => {
    const { cg } = setup(() => ({ status: 200, body: { plan: 'Analyst' } }));
    await expect(cg.key()).rejects.toThrow('bad /key response');
    expect(cg.creditsRemaining()).toBeNull();
  });

  it('allows checks when no credit snapshot can be obtained', async () => {
    const { cg } = setup(() => ({ status: 500 }));
    expect(await creditGuard(cg, 50_000)).toEqual({ allowed: true, remaining: null });
  });
});

describe('token bucket', () => {
  it('never lets more than burst + perMinute calls into any 60 s window', async () => {
    const clock = manualClock();
    const bucket = new TokenBucket({ burst: 50, perMinute: 400 }, clock.now, clock.sleep);
    const times: number[] = [];
    for (let i = 0; i < 1500; i++) {
      await bucket.take();
      times.push(clock.now());
    }
    let maxInWindow = 0;
    for (let i = 0, j = 0; i < times.length; i++) {
      while (times[i]! - times[j]! >= 60_000) j++;
      maxInWindow = Math.max(maxInWindow, i - j + 1);
    }
    expect(maxInWindow).toBeLessThanOrEqual(450);
    expect(maxInWindow).toBeGreaterThanOrEqual(440);
  });
});

describe('deadline classification (T20 review)', () => {
  it('a transport failure that ends at the deadline is a DeadlineExceededError, not a status-0 response', async () => {
    const clock = manualClock();
    const deadline = clock.now() + 5_000;
    const cg = createCoinGecko({
      apiKey: KEY, baseUrl: BASE, db: memDb(), now: clock.now, sleep: clock.sleep, random: () => 0.5,
      fetch: (async () => {
        clock.advance(5_000); // the deadline-capped signal fires
        throw new DOMException('timeout', 'TimeoutError');
      }) as typeof fetch,
    });
    await expect(cg.get('x', {}, new CheckBudget(60, null, deadline), 'none')).rejects.toBeInstanceOf(DeadlineExceededError);
  });

  it('a network failure with no time left to retry is a DeadlineExceededError', async () => {
    const clock = manualClock();
    const { cg } = { cg: createCoinGecko({ apiKey: KEY, baseUrl: BASE, db: memDb(), now: clock.now, sleep: clock.sleep, random: () => 0.5, fetch: fakeFetch(() => ({ status: 0, fail: true })).fetch }) };
    await expect(cg.get('x', {}, new CheckBudget(60, null, clock.now() + 300), 'none')).rejects.toBeInstanceOf(DeadlineExceededError);
  });

  it('the token bucket never waits past the deadline', async () => {
    const clock = manualClock();
    const bucket = new TokenBucket({ burst: 1, perMinute: 60 }, clock.now, clock.sleep);
    await bucket.take(clock.now() + 500);
    await expect(bucket.take(clock.now() + 500)).rejects.toBeInstanceOf(DeadlineExceededError); // next token in 1 s
    await bucket.take(clock.now() + 2_000);
  });
});
