/**
 * AFTER engine (B7). What happened after the dated window W = [a, b] in pool p.
 * Pure functions; liquidity-event paging takes an injected page fetcher (I/O stays in
 * coingecko.ts). The window's last minute b covers [b, b + 60 s), so "after" starts at
 * b + 60 s everywhere (docs/decisions/questions.md Q17).
 */
import { z } from 'zod';
import type { Candle } from './coingecko.ts';

const MINUTE = 60;
const HOUR = 3600;
export const HORIZON_CAP_S = 180 * 86_400;
export const LIQUIDITY_MAX_PAGES = 10;
export const LIQUIDITY_PAGE_SIZE = 50;
/** DEXes whose liquidity events CoinGecko records (CLAUDE.md gotchas). */
export const LIQUIDITY_DEXES = new Set(['pumpswap', 'meteora-damm-v2']);
/** CoinGecko records liquidity events from May 2026. */
export const LIQUIDITY_HISTORY_START = Date.UTC(2026, 4, 1) / 1000;

/** B7 definitions, carried into the evidence bundle with the values. */
export const AFTER_DEFINITIONS = {
  then: 'Median of the minute closes inside the dated window.',
  now: "The pool's base-token price in USD when fetched (cached at most 30 s).",
  change_since: 'NOW / THEN − 1.',
  largest_rise: 'Highest hourly close after the window, relative to THEN, with its hour. Based on hourly closes.',
  largest_fall: 'Lowest hourly close after the window, relative to THEN, with its hour. Based on hourly closes.',
  horizon: 'From the end of the window to the analysis time, capped at 180 days.',
  liquidity:
    'LP withdrawals recorded by CoinGecko: the sum of volume_in_usd over remove events after the window. A measured sum of events; it does not show who withdrew or why.',
} as const;

export interface LiquidityEvent {
  id: string;
  kind: string;
  /** Unix seconds. */
  at: number;
  volumeUsd: number;
  txHash: string;
}

export type LiquidityResult =
  | { available: false; reason: 'not_available_for_dex' }
  | {
      available: true;
      label: 'LP withdrawals recorded by CoinGecko';
      /** Sum of volume_in_usd of remove events in [from, now]. A lower bound when `truncated` ("at least"). */
      withdrawnUsd: number;
      truncated: boolean;
      events: number;
      largest: { usd: number; txHash: string; at: number } | null;
      /** Period the sum covers: from max(end of window, May 2026) to now. */
      coveredFrom: number;
      coveredTo: number;
      /** Oldest event read (when truncated, events before it were not read). */
      scannedBackTo: number | null;
    };

export interface AfterInput {
  /** The pool AFTER is computed for (Q17: the first listed pool when uncertain). */
  pool: { network: string; address: string; dex: string };
  /** Window minute starts (UTC seconds). */
  window: { start: number; end: number };
  /** Minute candles covering the window (others are ignored). */
  minutes: Candle[];
  /** Hour candles after the window (others are ignored). */
  hours: Candle[];
  /** Pool's base_token_price_usd and when it was fetched (UTC seconds). */
  now: { price: number; at: number } | null;
  /** Analysis time (UTC seconds). */
  analysisTime: number;
  liquidity: LiquidityResult;
}

export interface Extreme {
  /** Fraction (0.25 = +25%). */
  change: number;
  /** The hourly close it is based on, and the start of that hour. */
  close: number;
  hour: number;
}

export interface AfterResult {
  pool: AfterInput['pool'];
  definitions: typeof AFTER_DEFINITIONS;
  then: { price: number; minutes: number } | null;
  /** Why THEN is missing, if it is. */
  thenMissing: 'no_minute_candles_in_window' | 'non_positive_price' | null;
  now: { price: number; at: number } | null;
  changeSince: number | null;
  largestRise: Extreme | null;
  largestFall: Extreme | null;
  basis: 'hourly closes';
  /** Hour candles used, of the hours in the horizon (fewer means hours were missing). */
  hoursUsed: number;
  hoursInHorizon: number;
  horizon: { from: number; to: number; capped: boolean };
  liquidity: LiquidityResult;
}

const usable = (x: number | null | undefined): x is number => typeof x === 'number' && Number.isFinite(x) && x > 0;

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/** From the end of the window to the analysis time, capped at 180 days (never negative). */
export function horizonOf(windowEnd: number, analysisTime: number): { from: number; to: number; capped: boolean } {
  const from = windowEnd + MINUTE;
  const capped = analysisTime > from + HORIZON_CAP_S;
  return { from, to: Math.max(from, Math.min(analysisTime, from + HORIZON_CAP_S)), capped };
}

/** Hour starts in the horizon: hours after the window's hour, up to the horizon end. The last may still be open. */
export function hoursAfter(windowEnd: number, analysisTime: number): number[] {
  const { to } = horizonOf(windowEnd, analysisTime);
  const out: number[] = [];
  for (let t = Math.floor(windowEnd / HOUR) * HOUR + HOUR; t <= to; t += HOUR) out.push(t);
  return out;
}

/** B7 definitions. Hourly closes, not highs and lows, so one wick cannot inflate U or D. */
export function computeAfter(input: AfterInput): AfterResult {
  const { window: w } = input;
  const closes = input.minutes.filter((c) => c.t >= w.start && c.t <= w.end).map((c) => c.c);
  const m = median(closes);
  const thenPrice = usable(m) ? m : null;
  const horizon = horizonOf(w.end, input.analysisTime);
  const inHorizon = new Set(hoursAfter(w.end, input.analysisTime));
  const now = input.now && usable(input.now.price) ? input.now : null;

  let largestRise: Extreme | null = null;
  let largestFall: Extreme | null = null;
  let hoursUsed = 0;
  if (thenPrice !== null) {
    for (const h of input.hours) {
      if (!inHorizon.has(h.t) || !usable(h.c)) continue;
      hoursUsed++;
      const change = h.c / thenPrice - 1;
      if (!largestRise || change > largestRise.change) largestRise = { change, close: h.c, hour: h.t };
      if (!largestFall || change < largestFall.change) largestFall = { change, close: h.c, hour: h.t };
    }
  }

  return {
    pool: input.pool,
    definitions: AFTER_DEFINITIONS,
    then: thenPrice === null ? null : { price: thenPrice, minutes: closes.length },
    thenMissing: thenPrice !== null ? null : closes.length === 0 ? 'no_minute_candles_in_window' : 'non_positive_price',
    now,
    changeSince: now && thenPrice !== null ? now.price / thenPrice - 1 : null,
    largestRise,
    largestFall,
    basis: 'hourly closes',
    hoursUsed,
    hoursInHorizon: inHorizon.size,
    horizon,
    liquidity: input.liquidity,
  };
}

/** Sum the remove events in [from, now] (from = end of window), each event once. */
export function summarizeRemovals(events: LiquidityEvent[], from: number, now: number, truncated: boolean): LiquidityResult {
  const seen = new Set<string>();
  let withdrawnUsd = 0;
  let count = 0;
  let largest: { usd: number; txHash: string; at: number } | null = null;
  let oldest: number | null = null;
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    oldest = oldest === null ? e.at : Math.min(oldest, e.at);
    if (e.kind !== 'remove' || e.at < from || e.at > now) continue;
    withdrawnUsd += e.volumeUsd;
    count += 1;
    if (!largest || e.volumeUsd > largest.usd) largest = { usd: e.volumeUsd, txHash: e.txHash, at: e.at };
  }
  return {
    available: true,
    label: 'LP withdrawals recorded by CoinGecko',
    withdrawnUsd,
    truncated,
    events: count,
    largest,
    coveredFrom: Math.max(from, LIQUIDITY_HISTORY_START),
    coveredTo: now,
    scannedBackTo: oldest,
  };
}

export interface EventPage {
  events: LiquidityEvent[];
  nextCursor: string | null;
}

/**
 * Page through remove events (newest first, measured in T02) until one before `from`
 * appears, there are no more pages, a cursor repeats, or 10 pages of 50 were read (then
 * the sum is "at least"). `fetchPage` returns null when the API answers 400.
 */
export async function scanRemovals(
  dex: string,
  fetchPage: (cursor: string | null, perPage: number) => Promise<EventPage | null>,
  from: number,
  now: number,
): Promise<LiquidityResult> {
  if (!LIQUIDITY_DEXES.has(dex)) return { available: false, reason: 'not_available_for_dex' };
  const all: LiquidityEvent[] = [];
  const cursors = new Set<string>();
  let cursor: string | null = null;
  for (let page = 0; page < LIQUIDITY_MAX_PAGES; page++) {
    const res = await fetchPage(cursor, LIQUIDITY_PAGE_SIZE);
    if (!res) {
      if (page === 0) return { available: false, reason: 'not_available_for_dex' };
      return summarizeRemovals(all, from, now, true); // later pages unreadable: a lower bound
    }
    all.push(...res.events);
    const reachedFrom = res.events.some((e) => e.at < from);
    if (!res.nextCursor || res.events.length === 0 || reachedFrom) return summarizeRemovals(all, from, now, false);
    if (cursors.has(res.nextCursor)) return summarizeRemovals(all, from, now, true);
    cursors.add(res.nextCursor);
    cursor = res.nextCursor;
  }
  return summarizeRemovals(all, from, now, true);
}

const EventPageSchema = z.object({
  data: z.array(
    z.object({
      id: z.string().min(1),
      attributes: z.object({
        kind: z.string().min(1),
        // A real instant (an impossible date such as 2026-13-45 is refused, never NaN).
        block_timestamp: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/)
          .refine((s) => Number.isFinite(Date.parse(s)) && new Date(Date.parse(s)).toISOString().slice(0, 19) === s.slice(0, 19)),
        // A finite USD amount (a value overflowing to Infinity is refused).
        volume_in_usd: z.string().regex(/^\d+(\.\d+)?$/).refine((s) => Number.isFinite(Number(s))),
        tx_hash: z.string().min(1),
      }),
    }),
  ),
  meta: z.object({ next_cursor: z.string().nullable().optional() }).optional(),
});

/** Parse one `liquidity_events` response body (fields measured in T02). Throws on anything unexpected. */
export function parseEventPage(json: unknown): EventPage {
  const p = EventPageSchema.parse(json);
  return {
    events: p.data.map((d) => ({
      id: d.id,
      kind: d.attributes.kind,
      at: Date.parse(d.attributes.block_timestamp) / 1000,
      volumeUsd: Number(d.attributes.volume_in_usd),
      txHash: d.attributes.tx_hash,
    })),
    nextCursor: p.meta?.next_cursor ?? null,
  };
}
