import { createHash } from 'node:crypto';
import { z } from 'zod';
import { BudgetExceededError, CoinGeckoHttpError, DeadlineExceededError } from './errors.ts';
import {
  countCallsSince,
  getCachedResponse,
  getKv,
  putCachedResponse,
  recordCall,
  setKv,
  type Db,
} from './db.ts';

/**
 * The only module that calls CoinGecko (CLAUDE.md). B4 outbound limits:
 * 8 s timeout per call; two retries with jittered backoff on 429, 5xx and network
 * errors, honouring Retry-After; a token bucket under the key's 500 calls a minute;
 * at most 60 data requests per check; a check deadline; a credit ledger; a 30 s
 * in-memory cache for live data and a permanent SQLite cache for candles closed more
 * than 2 h ago.
 *
 * Budget semantics: one unit per logical request (cache hit or miss), so a check's
 * outcome never depends on how warm the cache is or on transient retries. Real HTTP
 * attempts are what the token bucket and the credit ledger count.
 */

export const CALL_TIMEOUT_MS = 8_000;
export const MAX_RETRIES = 2;
/** Any 60 s window allows at most BURST + PER_MINUTE = 450 calls, under the key's 500. */
export const BUCKET_BURST = 50;
export const BUCKET_PER_MINUTE = 400;
export const LIVE_CACHE_MS = 30_000;
export const KEY_CACHE_MS = 5 * 60_000;
export const KEY_FAILURE_CACHE_MS = 60_000;
export const CLOSED_CANDLE_AGE_S = 2 * 3600;
export const MAX_BACKOFF_MS = 5_000;
const LIVE_CACHE_MAX_ENTRIES = 500;

/** One entry of the evidence bundle's `data_calls` (B8). The key is never part of it. */
export interface DataCall {
  path: string;
  params: Record<string, string>;
  fetched_at: string;
  status: number;
  /** SHA-256 of the raw response bytes. */
  response_sha256: string;
  cached: boolean;
}

export { BudgetExceededError, CoinGeckoHttpError, DeadlineExceededError };

/** Requests made for one check: the per-check cap, the deadline and the data_calls list. */
export class CheckBudget {
  readonly max: number;
  readonly checkId: string | null;
  #deadlineMs: number;
  calls = 0;
  readonly dataCalls: DataCall[] = [];
  constructor(max: number, checkId: string | null = null, deadlineMs = Number.POSITIVE_INFINITY) {
    this.max = max;
    this.checkId = checkId;
    this.#deadlineMs = deadlineMs;
  }
  /** Absolute time (ms) after which no request starts (cached or not) and no retry waits. */
  get deadlineMs(): number {
    return this.#deadlineMs;
  }
  /** Bring the deadline forward (never later). */
  shortenDeadline(atMs: number): void {
    this.#deadlineMs = Math.min(this.#deadlineMs, atMs);
  }
  /** Charge one logical request; throws before the request that would exceed the cap. */
  charge(): void {
    if (this.calls >= this.max) throw new BudgetExceededError(this.max);
    this.calls += 1;
  }
}

/** Token bucket: a burst of `burst` calls, refilled continuously at `perMinute`. */
export class TokenBucket {
  private tokens: number;
  private last: number;
  private readonly burst: number;
  private readonly perMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  constructor(opts: { burst: number; perMinute: number }, now: () => number, sleep: (ms: number) => Promise<void>) {
    this.burst = opts.burst;
    this.perMs = opts.perMinute / 60_000;
    this.tokens = opts.burst;
    this.now = now;
    this.sleep = sleep;
    this.last = now();
  }
  private refill(): void {
    const t = this.now();
    this.tokens = Math.min(this.burst, this.tokens + (t - this.last) * this.perMs);
    this.last = t;
  }
  /** Waits for a token; throws DeadlineExceededError if the next token would arrive after `deadlineMs`. */
  async take(deadlineMs = Number.POSITIVE_INFINITY): Promise<void> {
    for (;;) {
      this.refill();
      if (this.tokens >= 1) {
        this.tokens -= 1;
        return;
      }
      const wait = Math.ceil((1 - this.tokens) / this.perMs);
      if (this.now() + wait >= deadlineMs) throw new DeadlineExceededError();
      await this.sleep(wait);
    }
  }
}

export interface RawResponse {
  status: number;
  body: string;
  sha256: string;
  fetchedAtMs: number;
  cached: boolean;
}

type CacheMode = 'none' | 'live' | 'permanent';

export interface CoinGeckoDeps {
  apiKey: string;
  baseUrl: string;
  db: Db;
  fetch?: typeof fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export type Timeframe = 'day' | 'hour' | 'minute';

export interface Candle {
  /** Candle start, UTC seconds. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface OhlcvResult {
  candles: Candle[];
  baseAddress: string | null;
  quoteAddress: string | null;
}

const OhlcvSchema = z.object({
  data: z.object({
    attributes: z.object({
      ohlcv_list: z.array(z.tuple([z.number(), z.number(), z.number(), z.number(), z.number(), z.number()])),
    }),
  }),
  meta: z
    .object({
      base: z.object({ address: z.string() }).partial().optional(),
      quote: z.object({ address: z.string() }).partial().optional(),
    })
    .optional(),
});

/** `/key`: the fields the ledger relies on are required, so a format change shows as degraded. */
const KeySchema = z.looseObject({
  plan: z.string(),
  current_remaining_monthly_calls: z.number(),
  rate_limit_request_per_minute: z.number().optional(),
  monthly_call_credit: z.number().optional(),
  current_total_monthly_calls: z.number().optional(),
});

export type KeyInfo = z.infer<typeof KeySchema>;

export function periodSeconds(timeframe: Timeframe, aggregate: number): number {
  const base = timeframe === 'day' ? 86_400 : timeframe === 'hour' ? 3_600 : 60;
  return base * aggregate;
}

function sha256Hex(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function cacheKey(path: string, params: Record<string, string>): string {
  const q = new URLSearchParams(Object.entries(params).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))).toString();
  return q ? `${path}?${q}` : path;
}

/** Path segments are encoded so an OCR-derived address can never reach another endpoint. */
const seg = (s: string) => encodeURIComponent(s);

export function createCoinGecko(deps: CoinGeckoDeps) {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const random = deps.random ?? Math.random;
  const bucket = new TokenBucket({ burst: BUCKET_BURST, perMinute: BUCKET_PER_MINUTE }, now, sleep);
  const live = new Map<string, RawResponse>();
  let keyCache: { info: KeyInfo | null; error: string | null; atMs: number } | null = null;
  let keyInFlight: Promise<KeyInfo> | null = null;

  function retryAfterMs(header: string | null): number | null {
    if (!header) return null;
    if (/^\d+$/.test(header.trim())) return Number(header) * 1000;
    const d = Date.parse(header);
    if (!Number.isFinite(d)) return null;
    const ms = d - now();
    return ms >= 0 ? ms : null;
  }

  function liveGet(key: string): RawResponse | null {
    const hit = live.get(key);
    if (!hit) return null;
    live.delete(key);
    if (now() - hit.fetchedAtMs > LIVE_CACHE_MS) return null;
    live.set(key, hit); // most recently used last
    return hit;
  }

  function livePut(key: string, value: RawResponse): void {
    live.delete(key);
    live.set(key, value);
    while (live.size > LIVE_CACHE_MAX_ENTRIES) {
      const oldest = live.keys().next().value;
      if (oldest === undefined) break;
      live.delete(oldest);
    }
  }

  /** HTTP with retries. Every attempt goes through the bucket and the ledger. */
  async function send(path: string, params: Record<string, string>, budget: CheckBudget | null): Promise<RawResponse> {
    const url = new URL(`${deps.baseUrl}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const deadline = budget?.deadlineMs ?? Number.POSITIVE_INFINITY;
    for (let attempt = 0; ; attempt++) {
      if (now() >= deadline) throw new DeadlineExceededError();
      await bucket.take(deadline);
      if (now() >= deadline) throw new DeadlineExceededError();
      let status = 0;
      let bytes = new Uint8Array();
      let retryAfter: number | null = null;
      try {
        const res = await doFetch(url, {
          headers: { 'x-cg-pro-api-key': deps.apiKey, accept: 'application/json' },
          signal: AbortSignal.timeout(Math.max(1, Math.min(CALL_TIMEOUT_MS, deadline - now()))),
        });
        status = res.status;
        bytes = new Uint8Array(await res.arrayBuffer());
        retryAfter = retryAfterMs(res.headers.get('retry-after'));
      } catch {
        status = 0; // network error or timeout
        bytes = new Uint8Array();
      }
      const fetchedAtMs = now();
      recordCall(deps.db, fetchedAtMs, path, status, budget?.checkId ?? null);
      // A transport failure that ends at the check deadline is the deadline, not a data error.
      if (status === 0 && fetchedAtMs >= deadline) throw new DeadlineExceededError();
      const response: RawResponse = {
        status,
        body: new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes),
        sha256: sha256Hex(bytes),
        fetchedAtMs,
        cached: false,
      };
      const retryable = status === 0 || status === 429 || status >= 500;
      if (!retryable || attempt >= MAX_RETRIES) return response;
      // A long Retry-After is honoured by not retrying within this check.
      if (retryAfter !== null && retryAfter > MAX_BACKOFF_MS) return response;
      const wait = retryAfter ?? Math.min(MAX_BACKOFF_MS, 500 * 2 ** attempt * (0.5 + random()));
      if (now() + wait >= deadline) {
        if (status === 0) throw new DeadlineExceededError(); // no answer, and no time left to ask again
        return response;
      }
      await sleep(wait);
    }
  }

  /**
   * GET a path. Charges the budget once, records a DataCall, and returns non-2xx responses
   * rather than throwing. `storable` decides whether a 200 may enter a cache.
   */
  async function get(
    path: string,
    params: Record<string, string>,
    budget: CheckBudget | null,
    mode: CacheMode,
    storable: (body: string) => boolean = () => true,
  ): Promise<RawResponse> {
    // Past the check's deadline no request starts, a cache hit included.
    if (budget && now() >= budget.deadlineMs) throw new DeadlineExceededError();
    budget?.charge();
    const key = cacheKey(path, params);
    let res: RawResponse | null = null;
    if (mode === 'permanent') {
      const hit = getCachedResponse(deps.db, key);
      if (hit) res = { ...hit, cached: true };
    } else if (mode === 'live') {
      const hit = liveGet(key);
      if (hit) res = { ...hit, cached: true };
    }
    if (!res) {
      res = await send(path, params, budget);
      if (res.status === 200 && storable(res.body)) {
        if (mode === 'permanent') putCachedResponse(deps.db, key, res);
        else if (mode === 'live') livePut(key, res);
      }
    }
    budget?.dataCalls.push({
      path,
      params: { ...params },
      fetched_at: new Date(res.fetchedAtMs).toISOString(),
      status: res.status,
      response_sha256: res.sha256,
      cached: res.cached,
    });
    return res;
  }

  function parseJson(res: RawResponse, path: string): unknown {
    if (res.status !== 200) throw new CoinGeckoHttpError(res.status, path);
    return JSON.parse(res.body) as unknown;
  }

  async function fetchKey(): Promise<KeyInfo> {
    try {
      const res = await send('key', {}, null);
      const parsed = res.status === 200 ? KeySchema.safeParse(JSON.parse(res.body)) : null;
      if (!parsed) throw new Error(`http ${res.status}`);
      if (!parsed.success) throw new Error('bad /key response');
      keyCache = { info: parsed.data, error: null, atMs: now() };
      setKv(deps.db, 'credit_snapshot', String(parsed.data.current_remaining_monthly_calls), res.fetchedAtMs);
      return parsed.data;
    } catch (e) {
      const error = e instanceof Error && /^(http \d+|bad \/key response)$/.test(e.message) ? e.message : 'bad /key response';
      keyCache = { info: null, error, atMs: now() };
      throw new Error(error);
    }
  }

  return {
    get,

    /**
     * Pool OHLCV in USD. Always sends include_empty_intervals=true and token (CLAUDE.md
     * gotchas). Candles are returned oldest first.
     */
    async ohlcv(
      network: string,
      pool: string,
      timeframe: Timeframe,
      opts: { token: string; aggregate?: number; beforeTimestamp?: number; limit?: number },
      budget: CheckBudget | null,
    ): Promise<OhlcvResult> {
      const aggregate = opts.aggregate ?? 1;
      const params: Record<string, string> = {
        aggregate: String(aggregate),
        limit: String(opts.limit ?? 1000),
        currency: 'usd',
        include_empty_intervals: 'true',
        token: opts.token,
      };
      if (opts.beforeTimestamp !== undefined) params.before_timestamp = String(opts.beforeTimestamp);
      // Permanent only when the newest candle the call can return closed more than 2 h ago.
      const closed =
        opts.beforeTimestamp !== undefined &&
        opts.beforeTimestamp + periodSeconds(timeframe, aggregate) < now() / 1000 - CLOSED_CANDLE_AGE_S;
      const path = `onchain/networks/${seg(network)}/pools/${seg(pool)}/ohlcv/${timeframe}`;
      // Store only valid, non-empty responses: an empty list may be filled in later.
      const storable = (body: string) => {
        try {
          const p = OhlcvSchema.safeParse(JSON.parse(body));
          return p.success && p.data.data.attributes.ohlcv_list.length > 0;
        } catch {
          return false;
        }
      };
      const res = await get(path, params, budget, closed ? 'permanent' : 'live', storable);
      const parsed = OhlcvSchema.parse(parseJson(res, path));
      const candles = parsed.data.attributes.ohlcv_list
        .map(([t, o, h, l, c, v]) => ({ t, o, h, l, c, v }))
        .sort((a, b) => a.t - b.t);
      return {
        candles,
        baseAddress: parsed.meta?.base?.address ?? null,
        quoteAddress: parsed.meta?.quote?.address ?? null,
      };
    },

    async searchPools(query: string, page: number, budget: CheckBudget | null): Promise<unknown> {
      const path = 'onchain/search/pools';
      const res = await get(
        path,
        { query, network: 'solana', include: 'base_token,quote_token,dex', page: String(page) },
        budget,
        'live',
      );
      return parseJson(res, path);
    },

    async poolsMulti(network: string, addresses: string[], budget: CheckBudget | null): Promise<unknown> {
      const path = `onchain/networks/${seg(network)}/pools/multi/${addresses.map(seg).join(',')}`;
      const res = await get(path, { include: 'base_token,quote_token,dex' }, budget, 'live');
      return parseJson(res, path);
    },

    /** Returns the raw response: 400 means the DEX has no liquidity events (CLAUDE.md gotchas). */
    async liquidityEvents(
      network: string,
      pool: string,
      opts: { kind: 'add' | 'remove'; perPage: number; cursor?: string },
      budget: CheckBudget | null,
    ): Promise<RawResponse> {
      const params: Record<string, string> = { kind: opts.kind, per_page: String(opts.perPage) };
      if (opts.cursor) params.cursor = opts.cursor;
      return get(`onchain/networks/${seg(network)}/pools/${seg(pool)}/liquidity_events`, params, budget, 'live');
    },

    /**
     * `/key`, cached 5 min (failures 60 s); concurrent callers share one request. Refreshes
     * the credit snapshot used by the ledger. Errors carry fixed messages only.
     */
    async key(): Promise<KeyInfo> {
      if (keyCache) {
        const ttl = keyCache.info ? KEY_CACHE_MS : KEY_FAILURE_CACHE_MS;
        if (now() - keyCache.atMs < ttl) {
          if (keyCache.info) return keyCache.info;
          throw new Error(keyCache.error ?? 'bad /key response');
        }
      }
      keyInFlight ??= fetchKey().finally(() => {
        keyInFlight = null;
      });
      return keyInFlight;
    },

    /**
     * Remaining credits = last `/key` snapshot minus calls ledgered after it (the snapshot's
     * own `/key` call is not deducted). Null when no snapshot exists.
     */
    creditsRemaining(): number | null {
      const snap = getKv(deps.db, 'credit_snapshot');
      if (!snap) return null;
      return Number(snap.value) - countCallsSince(deps.db, snap.updatedAtMs + 1);
    },
  };
}

export type CoinGecko = ReturnType<typeof createCoinGecko>;

/**
 * Credit-ledger guard (B4): refuse new uncached checks below the floor. If `/key` cannot be
 * read and no snapshot exists, the check is allowed (samples and receipts never depend on
 * this); /health/deep reports the problem.
 */
export async function creditGuard(cg: CoinGecko, floor: number): Promise<{ allowed: boolean; remaining: number | null }> {
  try {
    await cg.key();
  } catch {
    // fall through to the stored snapshot
  }
  const remaining = cg.creditsRemaining();
  return { allowed: remaining === null || remaining >= floor, remaining };
}
