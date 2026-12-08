import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HORIZON_CAP_S,
  LIQUIDITY_HISTORY_START,
  computeAfter,
  horizonOf,
  hoursAfter,
  median,
  parseEventPage,
  scanRemovals,
  summarizeRemovals,
  type AfterInput,
  type EventPage,
  type LiquidityEvent,
  type LiquidityResult,
} from '../src/after.ts';
import type { Candle } from '../src/coingecko.ts';

const T = Date.UTC(2026, 11, 7, 12, 0, 0) / 1000; // 12:00Z, an hour start
const c = (t: number, close: number): Candle => ({ t, o: close, h: close, l: close, c: close, v: 1 });
const noLiquidity: LiquidityResult = { available: false, reason: 'not_available_for_dex' };
const pool = { network: 'solana', address: 'POOL', dex: 'orca' };
const after = (x: Omit<AfterInput, 'pool' | 'liquidity'> & Partial<Pick<AfterInput, 'liquidity'>>) => computeAfter({ pool, liquidity: noLiquidity, ...x });
const fixture3 = JSON.parse(readFileSync(new URL('./fixtures/liquidity-events-remove.json', import.meta.url), 'utf8'));
const ok = (r: LiquidityResult) => {
  if (!r.available) throw new Error('expected available');
  return r;
};

describe('fixture 1: odd window, rise then fall', () => {
  // Window 12:00–12:02, minute closes 1.0, 1.2, 1.1 → THEN = median = 1.1.
  // Hourly closes after: 13:00 1.32 (+20%), 14:00 0.88 (−20%), 15:00 1.21 (+10%). NOW 2.2 → +100%.
  const r = after({
    window: { start: T, end: T + 120 },
    minutes: [c(T - 60, 9), c(T, 1.0), c(T + 60, 1.2), c(T + 120, 1.1), c(T + 180, 9)],
    hours: [c(T, 9), c(T + 3600, 1.32), c(T + 7200, 0.88), c(T + 10_800, 1.21)],
    now: { price: 2.2, at: T + 12_000 },
    analysisTime: T + 12_000,
  });

  it('THEN is the median of minute closes inside the window only', () => {
    expect(r.then).toEqual({ price: 1.1, minutes: 3 });
    expect(r.thenMissing).toBeNull();
    expect(r.definitions.then).toMatch(/Median of the minute closes/);
  });

  it('change since = NOW / THEN − 1', () => {
    expect(r.changeSince).toBeCloseTo(1.0, 12);
  });

  it('largest rise and fall from hourly closes after the window, with their closes and hours', () => {
    expect(r.largestRise).toMatchObject({ close: 1.32, hour: T + 3600 });
    expect(r.largestRise!.change).toBeCloseTo(0.2, 12);
    expect(r.largestFall).toMatchObject({ close: 0.88, hour: T + 7200 });
    expect(r.largestFall!.change).toBeCloseTo(-0.2, 12);
    expect(r.basis).toBe('hourly closes'); // the 12:00 hour (contains the window) is excluded
    expect([r.hoursUsed, r.hoursInHorizon]).toEqual([3, 3]);
  });

  it('horizon runs from the end of the window to the analysis time, and names the pool', () => {
    expect(r.horizon).toEqual({ from: T + 180, to: T + 12_000, capped: false });
    expect(r.pool).toEqual(pool);
  });
});

describe('fixture 2: even window, horizon capped at 180 days', () => {
  // Minute closes 2, 4, 6, 8 → THEN = 5. NOW 4 → −20%.
  // Hour closes: 10 at +1 h (+100%), 1 at +200 days (outside the 180-day horizon, ignored).
  const analysis = T + 400 * 86_400;
  const r = after({
    window: { start: T, end: T + 180 },
    minutes: [2, 4, 6, 8].map((p, i) => c(T + i * 60, p)),
    hours: [c(T + 3600, 10), c(T + 200 * 86_400, 1)],
    now: { price: 4, at: analysis },
    analysisTime: analysis,
  });

  it('even count → mean of the middle two', () => {
    expect(r.then!.price).toBe(5);
    expect(r.changeSince).toBeCloseTo(-0.2, 12);
  });

  it('caps the horizon and says so; missing hours show in hoursUsed', () => {
    expect(r.horizon).toEqual({ from: T + 240, to: T + 240 + HORIZON_CAP_S, capped: true });
    expect(r.largestRise).toEqual({ change: 1, close: 10, hour: T + 3600 });
    expect(r.largestFall).toEqual({ change: 1, close: 10, hour: T + 3600 });
    expect(r.hoursUsed).toBe(1);
    expect(r.hoursInHorizon).toBe(180 * 24);
  });

  it('hoursAfter lists the hours after the window up to the capped horizon', () => {
    const hs = hoursAfter(T + 180, analysis);
    expect(hs[0]).toBe(T + 3600);
    expect(hs).toHaveLength(180 * 24);
  });
});

describe('fixture 3: real PumpSwap remove events (T02 probe, Dec 8)', () => {
  const page = parseEventPage(fixture3);
  const from = Date.UTC(2026, 11, 7, 20, 0, 0) / 1000; // window ended 19:59
  const now = Date.UTC(2026, 11, 8, 13, 43, 0) / 1000;

  it('parses all six events, newest first, with ids', () => {
    expect(page.events).toHaveLength(6);
    expect(page.events.map((e) => e.at)).toEqual([...page.events.map((e) => e.at)].sort((x, y) => y - x));
    expect(new Set(page.events.map((e) => e.id)).size).toBe(6);
    expect(page.nextCursor).toBeNull();
  });

  it('sums the five removals after the window, hand-computed 264,814.69 USD, with the largest and its tx', () => {
    const r = ok(summarizeRemovals(page.events, from, now, false));
    expect(r.events).toBe(5); // the 16:36:45 event is before the window ended
    expect(r.withdrawnUsd).toBeCloseTo(264_814.6878369008, 6);
    expect(r.largest!.usd).toBeCloseTo(169_656.0462178732, 6);
    expect(r.largest!.txHash.startsWith('4ZWqiqgBcK')).toBe(true);
    expect(r).toMatchObject({ truncated: false, label: 'LP withdrawals recorded by CoinGecko', coveredFrom: from, coveredTo: now });
  });

  it('scanRemovals over the real page gives the same sum in one call', async () => {
    let calls = 0;
    const r = ok(await scanRemovals('pumpswap', async (_c, perPage) => { calls++; expect(perPage).toBe(50); return page; }, from, now));
    expect(calls).toBe(1);
    expect(r.withdrawnUsd).toBeCloseTo(264_814.6878369008, 6);
  });

  it('an event exactly at now is included; one at from − 1 s is not', () => {
    const at = Date.UTC(2026, 11, 8, 2, 24, 29) / 1000;
    expect(ok(summarizeRemovals(page.events, at, at, false)).events).toBe(1);
    expect(ok(summarizeRemovals(page.events, at + 1, now, false)).events).toBe(0);
  });
});

describe('scanRemovals paging', () => {
  const ev = (at: number, usd = 1, kind = 'remove'): LiquidityEvent => ({ id: `e${at}`, kind, at, volumeUsd: usd, txHash: `tx${at}` });

  it('only for PumpSwap and Meteora DAMM v2', async () => {
    expect(await scanRemovals('raydium', async () => ({ events: [], nextCursor: null }), 0, 1)).toEqual({ available: false, reason: 'not_available_for_dex' });
  });

  it('a 400 on the first page means not available; on a later page, the pages read so far as a lower bound', async () => {
    expect((await scanRemovals('pumpswap', async () => null, 0, 1)).available).toBe(false);
    let n = 0;
    const r = ok(await scanRemovals('pumpswap', async () => (n++ === 0 ? { events: [ev(900, 5)], nextCursor: 'c' } : null), 0, 1000));
    expect(r).toMatchObject({ truncated: true, withdrawnUsd: 5 });
  });

  it('stops at the first page reaching back before the window end', async () => {
    const pages: EventPage[] = [
      { events: [ev(500), ev(400)], nextCursor: 'c1' },
      { events: [ev(300), ev(100)], nextCursor: 'c2' },
      { events: [ev(50)], nextCursor: null },
    ];
    const asked: (string | null)[] = [];
    const r = ok(await scanRemovals('meteora-damm-v2', async (cur) => { asked.push(cur); return pages[asked.length - 1]!; }, 200, 1000));
    expect(asked).toEqual([null, 'c1']);
    expect(r.events).toBe(3);
    expect(r.truncated).toBe(false);
  });

  it('after 10 pages of events newer than the window end, the sum is a lower bound', async () => {
    let n = 0;
    const r = ok(await scanRemovals('pumpswap', async () => ({ events: [ev(10_000 - n, 2)], nextCursor: `c${n++}` }), 0, 20_000));
    expect(n).toBe(10);
    expect(r).toMatchObject({ truncated: true, events: 10, withdrawnUsd: 20, scannedBackTo: 9991 });
  });

  it('a repeated cursor stops the scan instead of counting the same page again', async () => {
    let n = 0;
    const r = ok(await scanRemovals('pumpswap', async () => { n++; return { events: [ev(900, 5)], nextCursor: 'same' }; }, 0, 1000));
    expect(n).toBe(2);
    expect(r).toMatchObject({ withdrawnUsd: 5, events: 1, truncated: true });
  });

  it('events repeated across pages count once', async () => {
    const pages: EventPage[] = [
      { events: [ev(900, 10), ev(800, 10)], nextCursor: 'c1' },
      { events: [ev(800, 10), ev(100, 10)], nextCursor: null },
    ];
    let i = 0;
    const r = ok(await scanRemovals('pumpswap', async () => pages[i++]!, 200, 1000));
    expect(r).toMatchObject({ withdrawnUsd: 20, events: 2 });
  });

  it('add events are ignored', () => {
    expect(ok(summarizeRemovals([ev(500, 7, 'add'), ev(600, 3)], 0, 1000, false))).toMatchObject({ withdrawnUsd: 3, events: 1 });
  });

  it('coverage starts at May 2026 for windows before it', () => {
    expect(ok(summarizeRemovals([], Date.UTC(2026, 0, 1) / 1000, Date.UTC(2026, 11, 1) / 1000, false)).coveredFrom).toBe(LIQUIDITY_HISTORY_START);
  });
});

describe('edge cases', () => {
  it('no minutes in the window → no THEN, with the reason', () => {
    const r = after({ window: { start: T, end: T }, minutes: [], hours: [c(T + 3600, 1)], now: { price: 1, at: T }, analysisTime: T + 7200 });
    expect(r).toMatchObject({ then: null, thenMissing: 'no_minute_candles_in_window', changeSince: null, largestRise: null });
  });

  it('a zero or negative THEN, or a NaN or zero NOW, never produces a change', () => {
    const zeroThen = after({ window: { start: T, end: T }, minutes: [c(T, 0)], hours: [c(T + 3600, 1)], now: { price: 1, at: T }, analysisTime: T + 7200 });
    expect(zeroThen).toMatchObject({ then: null, thenMissing: 'non_positive_price', changeSince: null });
    for (const price of [Number.NaN, 0, -1]) {
      const r = after({ window: { start: T, end: T }, minutes: [c(T, 2)], hours: [c(T + 3600, 3)], now: { price, at: T }, analysisTime: T + 7200 });
      expect(r.now).toBeNull();
      expect(r.changeSince).toBeNull();
      expect(r.largestRise!.change).toBeCloseTo(0.5, 12);
    }
  });

  it('the horizon never runs backwards', () => {
    expect(horizonOf(T + 600, T)).toEqual({ from: T + 660, to: T + 660, capped: false });
  });

  it('median of nothing is null', () => {
    expect(median([])).toBeNull();
    expect(median([3, 1, 2])).toBe(2);
  });

  it('rejects malformed events rather than guessing', () => {
    const base = structuredClone(fixture3);
    const bad = (mutate: (a: Record<string, unknown>) => void) => {
      const j = structuredClone(base);
      mutate(j.data[0].attributes);
      return () => parseEventPage(j);
    };
    expect(bad((a) => { a.volume_in_usd = null; })).toThrow();
    expect(bad((a) => { a.volume_in_usd = ''; })).toThrow();
    expect(bad((a) => { a.volume_in_usd = '-5'; })).toThrow();
    expect(bad((a) => { a.block_timestamp = '2026-12-08T02:24:29'; })).toThrow(); // no Z: local time
    expect(bad((a) => { delete a.tx_hash; })).toThrow();
    expect(bad((a) => { a.block_timestamp = '2026-13-45T25:61:00Z'; })).toThrow(); // impossible date
    expect(bad((a) => { a.volume_in_usd = `1${'0'.repeat(400)}`; })).toThrow(); // overflows to Infinity
  });
});
