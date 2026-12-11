/** A synthetic market served like CoinGecko, shared by the check and pipeline tests. */
import type { Candle } from '../src/coingecko.ts';
import { ohlcvBody, type FakeReply } from './helpers.ts';
import { aggregate } from './synthetic.ts';

export const DAY0 = Date.UTC(2026, 11, 5) / 1000;
/** Minute index of the spike: price 2 for 3 minutes, 1 elsewhere. */
export const SPIKE = 2000;

export function market(spikes: number[], days = 3) {
  const minute: Candle[] = [];
  for (let i = 0; i < days * 1440; i++) {
    const p = spikes.some((s) => i >= s && i < s + 3) ? 2 : 1;
    minute.push({ t: DAY0 + i * 60, o: p, h: p, l: p, c: p, v: 1 });
  }
  return { minute, hour: aggregate(minute, 3600), day: aggregate(minute, 86_400) };
}

export const search = {
  data: [
    {
      id: 'solana_POOL',
      attributes: { address: 'POOL', name: 'TEST / SOL', reserve_in_usd: '1000', pool_created_at: '2026-12-05T00:00:00Z' },
      relationships: { base_token: { data: { id: 'solana_TOK' } }, quote_token: { data: { id: 'solana_SOL' } }, dex: { data: { id: 'orca' } } },
    },
  ],
  included: [
    { id: 'solana_TOK', type: 'token', attributes: { address: 'TOK', symbol: 'TEST' } },
    { id: 'solana_SOL', type: 'token', attributes: { address: 'SOL', symbol: 'SOL' } },
  ],
};

/**
 * A market with quiet stretches (Dec 11 probe): the spike at SPIKE is one trade at price 2, then
 * no trade (flat at 2, v=0) until `resumeAt`, where trading resumes at price 1. `resumeAt` null:
 * no trade after the spike at all (the pool stopped trading, or indexing stalled).
 */
export function quietMarket(resumeAt: number | null) {
  const minute: Candle[] = [];
  for (let i = 0; i < 3 * 1440; i++) {
    const quiet = i > SPIKE && (resumeAt === null || i < resumeAt);
    const p = i >= SPIKE && (resumeAt === null || i < resumeAt) ? 2 : 1;
    minute.push({ t: DAY0 + i * 60, o: p, h: p, l: p, c: p, v: quiet ? 0 : 1 });
  }
  return { minute, hour: aggregate(minute, 3600), day: aggregate(minute, 86_400) };
}

/**
 * `anchored`: serve OHLCV like the real API (Dec 11 probe): a series ends at the last traded unit
 * (v > 0) <= before_timestamp; quiet units after it are left out.
 */
export function cgRoute(m: ReturnType<typeof market>, base = 'TOK', anchored = false) {
  return (u: URL): FakeReply => {
    const p = u.pathname;
    if (p.endsWith('/key')) return { status: 200, body: { plan: 'Analyst', current_remaining_monthly_calls: 400_000 } };
    if (p.endsWith('/search/pools')) return { status: 200, body: search };
    if (p.includes('/pools/multi/')) return { status: 200, body: { data: [{ attributes: { address: 'POOL', base_token_price_usd: '1.5' } }] } };
    const tf = /ohlcv\/(day|hour|minute)$/.exec(p)?.[1] as 'day' | 'hour' | 'minute' | undefined;
    if (tf) {
      const before = u.searchParams.get('before_timestamp');
      const limit = Number(u.searchParams.get('limit'));
      let upTo = before === null ? m[tf] : m[tf].filter((c) => c.t <= Number(before));
      if (anchored) {
        let last = upTo.length - 1;
        while (last >= 0 && upTo[last]!.v === 0) last--;
        upTo = upTo.slice(0, last + 1);
      }
      return { status: 200, body: ohlcvBody(upTo.slice(Math.max(0, upTo.length - limit)).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]), base) };
    }
    return { status: 404 };
  };
}
