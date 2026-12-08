import fc from 'fast-check';
import type { Candle } from '../src/coingecko.ts';
import { parsePrinted } from '../src/intervals.ts';
import { LAG_SECONDS, type CandleSource, type Constraints, type Horizon } from '../src/match.ts';

/** Synthetic market: minute candles from a random walk, with hour and day candles aggregated from them. */
export interface Market {
  minute: Candle[];
  hour: Candle[];
  day: Candle[];
  startS: number;
  endS: number;
}

/** Deterministic PRNG so each fast-check seed gives one market. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function aggregate(minutes: Candle[], period: number): Candle[] {
  const out = new Map<number, Candle>();
  for (const m of minutes) {
    const t = Math.floor(m.t / period) * period;
    const c = out.get(t);
    if (!c) out.set(t, { ...m, t });
    else {
      c.h = Math.max(c.h, m.h);
      c.l = Math.min(c.l, m.l);
      c.c = m.c;
      c.v += m.v;
    }
  }
  return [...out.values()].sort((a, b) => a.t - b.t);
}

export function makeMarket(seed: number, days: number, startS: number): Market {
  const rnd = mulberry32(seed);
  const n = days * 1440;
  const sigma = 0.001 + rnd() * 0.02;
  let price = 0.001 * 10 ** (rnd() * 5); // 0.001 .. 100
  const minute: Candle[] = [];
  for (let i = 0; i < n; i++) {
    const t = startS + i * 60;
    if (i > 0 && rnd() < 0.15) {
      minute.push({ t, o: price, h: price, l: price, c: price, v: 0 }); // filled empty interval
      continue;
    }
    const o = price;
    const c = o * Math.exp(sigma * (rnd() * 2 - 1) * 1.7);
    const h = Math.max(o, c) * (1 + rnd() * sigma);
    const l = Math.min(o, c) * (1 - rnd() * sigma);
    minute.push({ t, o, h, l, c, v: 1 + rnd() * 1000 });
    price = c;
  }
  return { minute, hour: aggregate(minute, 3600), day: aggregate(minute, 86_400), startS, endS: startS + n * 60 };
}

/**
 * Serves candles like the pool OHLCV endpoint: start <= before, newest `limit`, returned
 * oldest first. `minuteHistoryFrom` drops older minute candles (a retention limit).
 */
export function marketSource(m: Market, counter?: { calls: number }, minuteHistoryFrom?: number): CandleSource {
  return {
    async fetch(timeframe, beforeTimestamp, limit) {
      if (counter) counter.calls += 1;
      const all = timeframe === 'minute' && minuteHistoryFrom !== undefined ? m.minute.filter((c) => c.t >= minuteHistoryFrom) : m[timeframe];
      const upTo = beforeTimestamp === undefined ? all : all.filter((c) => c.t <= beforeTimestamp);
      return upTo.slice(Math.max(0, upTo.length - limit));
    },
  };
}

/** Print a value with `d` decimals by rounding or truncation toward zero. */
function print(x: number, d: number, mode: 'round' | 'trunc'): string {
  const f = 10 ** d;
  const y = mode === 'round' ? Math.round(x * f) / f : Math.trunc(x * f) / f;
  return y.toFixed(d);
}

export interface Screenshot {
  trueMinute: number;
  constraints: Constraints;
}

/**
 * Printed values at the true minute: the true price lies inside that minute's candle and
 * the price k minutes earlier inside that candle, so the printed numbers are exactly what
 * an app reading the same record could show.
 */
export function screenshotAt(m: Market, trueMinute: number, rnd: () => number, fields: Set<Horizon | 'level'>, mode: 'round' | 'trunc'): Screenshot {
  const byT = new Map(m.minute.map((c) => [c.t, c]));
  const cur = byT.get(trueMinute)!;
  const pNow = cur.l + (cur.h - cur.l) * rnd();
  const constraints: Constraints = { changes: {} };
  if (fields.has('level')) {
    const decimals = Math.max(0, 3 - Math.floor(Math.log10(pNow)));
    const p = parsePrinted(`$${print(pNow, decimals, mode)}`, { kind: 'level' });
    if (p) constraints.level = p.interval;
  }
  for (const h of ['m5', 'h1', 'h6', 'h24'] as Horizon[]) {
    if (!fields.has(h)) continue;
    // Younger than the horizon: apps measure from the first recorded price.
    const lag = byT.get(trueMinute - LAG_SECONDS[h]);
    const pThen = lag ? lag.l + (lag.h - lag.l) * rnd() : m.minute[0]!.o;
    const pct = (pNow / pThen - 1) * 100;
    const s = print(pct, rnd() < 0.5 ? 1 : 2, mode);
    const raw = `${s.startsWith('-') ? '' : '+'}${s}%`;
    const p = parsePrinted(raw, { kind: 'change' });
    if (p) constraints.changes[h] = p.interval;
  }
  return { trueMinute, constraints };
}

export const fieldsArb = fc
  .subarray(['level', 'm5', 'h1', 'h6', 'h24'] as const, { minLength: 1 })
  .map((a) => new Set<Horizon | 'level'>(a));
