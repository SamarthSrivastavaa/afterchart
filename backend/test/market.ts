/** A synthetic market served like CoinGecko, shared by the check and pipeline tests. */
import type { Candle } from '../src/coingecko.ts';
import { ohlcvBody, type FakeReply } from './helpers.ts';
import { aggregate } from './synthetic.ts';

export const DAY0 = Date.UTC(2026, 11, 5) / 1000;
/** Minute index of the spike: price 2 for 3 minutes, 1 elsewhere. */
export const SPIKE = 2000;

export function market(spikes: number[]) {
  const minute: Candle[] = [];
  for (let i = 0; i < 3 * 1440; i++) {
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

export function cgRoute(m: ReturnType<typeof market>, base = 'TOK') {
  return (u: URL): FakeReply => {
    const p = u.pathname;
    if (p.endsWith('/key')) return { status: 200, body: { plan: 'Analyst', current_remaining_monthly_calls: 400_000 } };
    if (p.endsWith('/search/pools')) return { status: 200, body: search };
    if (p.includes('/pools/multi/')) return { status: 200, body: { data: [{ attributes: { address: 'POOL', base_token_price_usd: '1.5' } }] } };
    const tf = /ohlcv\/(day|hour|minute)$/.exec(p)?.[1] as 'day' | 'hour' | 'minute' | undefined;
    if (tf) {
      const before = u.searchParams.get('before_timestamp');
      const limit = Number(u.searchParams.get('limit'));
      const upTo = before === null ? m[tf] : m[tf].filter((c) => c.t <= Number(before));
      return { status: 200, body: ohlcvBody(upTo.slice(Math.max(0, upTo.length - limit)).map((c) => [c.t, c.o, c.h, c.l, c.c, c.v]), base) };
    }
    return { status: 404 };
  };
}
