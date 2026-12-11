import { describe, expect, it } from 'vitest';
import { BudgetExceededError, CheckBudget, CoinGeckoHttpError, DeadlineExceededError, type Candle } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import {
  levelFromMarketCap,
  matchPools,
  mergeMinutes,
  mergeMoments,
  planCalls,
  unitFeasible,
  widen,
  type CandleSource,
  type Constraints,
  type MatchConfig,
  type Window,
} from '../src/match.ts';
import { aggregate, marketSource, type Market } from './synthetic.ts';

const DAY0 = Date.UTC(2026, 10, 1) / 1000;
const base = loadMethodConfig().config;
/** Level-only tests: one constraint is enough, tolerance zero unless stated. */
const levelOnly: MatchConfig = { ...base, epsilon_level: 0, min_constraints: 1 };

/** Flat market at price 1 with given minute indexes set to other prices. */
function flat(days: number, overrides: Record<number, number>): Market {
  const minute: Candle[] = [];
  for (let i = 0; i < days * 1440; i++) {
    const p = overrides[i] ?? 1;
    minute.push({ t: DAY0 + i * 60, o: p, h: p, l: p, c: p, v: 1 });
  }
  return { minute, hour: aggregate(minute, 3600), day: aggregate(minute, 86_400), startS: DAY0, endS: DAY0 + days * 86_400 };
}

function spots(starts: number[], len: number, price: number): Record<number, number> {
  const o: Record<number, number> = {};
  for (const s of starts) for (let i = 0; i < len; i++) o[s + i] = price;
  return o;
}

const at = (i: number) => DAY0 + i * 60;
const NOW = DAY0 + 3 * 86_400;
const run = (pools: Parameters<typeof matchPools>[0], c: Constraints, cfg: MatchConfig) => matchPools(pools, c, cfg, NOW);
const level = (lo: number, hi = lo): Constraints => ({ level: [lo, hi], changes: {} });
const pool = (m: Market, name = 'P', token = 'T', counter?: { calls: number }) => ({ pool: name, token, source: marketSource(m, counter) });

describe('states', () => {
  it('DATED: one narrow window', async () => {
    const m = flat(3, spots([2000], 4, 2));
    const r = await run([pool(m)], level(2), levelOnly);
    expect(r.state).toBe('DATED');
    expect(r.windows).toHaveLength(1);
    expect(r.windows[0]).toMatchObject({ start: at(2000), end: at(2003), pools: ['P'], weakerFit: false });
  });

  it("CAN'T DATE no_match when nothing fits", async () => {
    const r = await run([pool(flat(3, {}))], level(3), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'no_match', windows: [] });
  });

  it('SEVERAL for 2–5 windows', async () => {
    const r = await run([pool(flat(3, spots([1500, 1800, 3000], 2, 2)))], level(2), levelOnly);
    expect(r.state).toBe('SEVERAL');
    expect(r.windows.map((w) => w.start)).toEqual([at(1500), at(1800), at(3000)]);
  });

  it("CAN'T DATE too_many_moments above 5 windows", async () => {
    const r = await run([pool(flat(3, spots([1500, 1700, 1900, 2100, 2300, 2500], 1, 2)))], level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'too_many_moments' });
  });

  it("CAN'T DATE window_too_wide above W_max", async () => {
    const r = await run([pool(flat(3, spots([2000], 121, 2)))], level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'window_too_wide' });
    const ok = await run([pool(flat(3, spots([2000], 120, 2)))], level(2), levelOnly);
    expect(ok.state).toBe('DATED');
  });

  it("CAN'T DATE too_few_constraints_checked below 3 checked constraints", async () => {
    const r = await run([pool(flat(3, spots([2000], 2, 2)))], level(2), { ...levelOnly, min_constraints: 3 });
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'too_few_constraints_checked' });
  });

  it("CAN'T DATE too_many_hours above 12 feasible hours in one pool, before any minute call", async () => {
    const starts = Array.from({ length: 13 }, (_, i) => 1440 + i * 60);
    const counter = { calls: 0 };
    const r = await run([pool(flat(3, spots(starts, 1, 2)), 'P', 'T', counter)], level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'too_many_hours' });
    expect(r.trace[0]!.status).toBe('too_many_hours');
    expect(counter.calls).toBe(2); // one day call, one hour call
    const twelve = await run([pool(flat(3, spots(starts.slice(0, 12), 1, 2)))], level(2), levelOnly);
    expect(twelve.reason).not.toBe('too_many_hours');
  });
});

describe('near-miss test (tolerances doubled)', () => {
  const eps: MatchConfig = { ...levelOnly, epsilon_level: 0.01 };

  it('another window more than 30 min away under doubled tolerance → SEVERAL, marked weaker fit', async () => {
    const m = flat(3, { ...spots([2000], 3, 2), ...spots([2500], 2, 2.03) });
    const r = await run([pool(m)], level(2), eps);
    expect(r.state).toBe('SEVERAL');
    expect(r.windows.map((w) => [w.start, w.weakerFit])).toEqual([
      [at(2000), false],
      [at(2500), true],
    ]);
  });

  it('a doubled-tolerance window within 30 min does not count', async () => {
    const m = flat(3, { ...spots([2000], 3, 2), ...spots([2020], 2, 2.03) });
    const r = await run([pool(m)], level(2), eps);
    expect(r.state).toBe('DATED');
  });

  it('a window outside even the doubled tolerance does not count', async () => {
    const m = flat(3, { ...spots([2000], 3, 2), ...spots([2500], 2, 2.05) });
    expect((await run([pool(m)], level(2), eps)).state).toBe('DATED');
  });
});

describe('several pools', () => {
  it('overlapping windows in two pools of the same token are one moment, pool uncertain', async () => {
    const a = flat(3, spots([2000], 3, 2));
    const b = flat(3, spots([2002], 3, 2));
    const r = await run([pool(a, 'A'), pool(b, 'B')], level(2), levelOnly);
    expect(r.state).toBe('DATED');
    expect(r.windows[0]).toMatchObject({ start: at(2000), end: at(2004), pools: ['A', 'B'] });
  });

  it('overlapping windows of different tokens are two moments', async () => {
    const a = flat(3, spots([2000], 3, 2));
    const b = flat(3, spots([2001], 3, 2));
    const r = await run([pool(a, 'A', 'T1'), pool(b, 'B', 'T2')], level(2), levelOnly);
    expect(r.state).toBe('SEVERAL');
    expect(r.windows.map((w) => w.token).sort()).toEqual(['T1', 'T2']);
  });

});

describe('stage 0 before the pool cap (builder decision, Dec 10)', () => {
  const fits = () => flat(3, spots([2000], 4, 2));
  const never = () => flat(3, {});
  const empty: Market = { minute: [], hour: [], day: [], startS: DAY0, endS: DAY0 };

  it('runs the day check on every candidate first: 29 ruled out, 1 left → DATED; ruled-out pools make one call each', async () => {
    const counters = Array.from({ length: 30 }, () => ({ calls: 0 }));
    const pools = counters.map((k, i) => pool(i === 17 ? fits() : never(), `P${i}`, `T${i}`, k));
    const r = await run(pools, level(2), levelOnly);
    expect(r.state).toBe('DATED');
    expect(r.windows[0]!.pools).toEqual(['P17']);
    expect(r.trace).toHaveLength(30);
    for (const [i, k] of counters.entries()) {
      if (i === 17) continue;
      expect(k.calls).toBe(1);
      expect(r.trace[i]).toMatchObject({ pool: `P${i}`, status: 'ruled_out', feasibleDays: [], feasibleHours: [] });
    }
  });

  it("more than 5 pools passing stage 0 is CAN'T DATE before any hour call: too_many_tokens, or too_many_pools for one token", async () => {
    const counter = { calls: 0 };
    const six = Array.from({ length: 6 }, (_, i) => pool(fits(), `P${i}`, `T${i}`, counter));
    const r = await run([...six, pool(never(), 'X', 'TX', counter)], level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'too_many_tokens', windows: [] });
    expect(counter.calls).toBe(7); // day calls only
    expect(r.trace.map((t) => t.status)).toEqual(['days_only', 'days_only', 'days_only', 'days_only', 'days_only', 'days_only', 'ruled_out']);

    const oneToken = await run(Array.from({ length: 6 }, (_, i) => pool(fits(), `P${i}`, 'T')), level(2), levelOnly);
    expect(oneToken).toMatchObject({ state: 'CANT_DATE', reason: 'too_many_pools' });
  });

  it('the boundary: 5 passing pools are searched, whatever the number ruled out', async () => {
    const five = Array.from({ length: 5 }, (_, i) => pool(fits(), `P${i}`, 'T'));
    const rest = Array.from({ length: 25 }, (_, i) => pool(never(), `X${i}`, `TX${i}`));
    const r = await run([...rest, ...five], level(2), levelOnly);
    expect(r.state).toBe('DATED');
    expect(r.windows[0]!.pools).toEqual(['P0', 'P1', 'P2', 'P3', 'P4']);
  });

  it('a pool without any record counts toward the 5 (it may hide a match) and still blocks DATED', async () => {
    const four = Array.from({ length: 4 }, (_, i) => pool(fits(), `P${i}`, 'T'));
    const r5 = await run([...four, pool(empty, 'E', 'TE')], level(2), levelOnly);
    expect(r5).toMatchObject({ state: 'CANT_DATE', reason: 'incomplete_record' });
    const r6 = await run([...four, pool(empty, 'E1', 'TE'), pool(empty, 'E2', 'TE')], level(2), levelOnly);
    expect(r6).toMatchObject({ state: 'CANT_DATE', reason: 'too_many_tokens' });
    expect(r6.trace.filter((t) => t.status === 'no_data')).toHaveLength(2);
  });

  it('stage 0 keeps at most 6 day calls in flight', async () => {
    let inFlight = 0;
    let peak = 0;
    const slow = (m: Market): CandleSource => {
      const inner = marketSource(m);
      return {
        async fetch(tf, before, limit) {
          inFlight++;
          peak = Math.max(peak, inFlight);
          await new Promise((r) => setTimeout(r, 2));
          inFlight--;
          return inner.fetch(tf, before, limit);
        },
      };
    };
    const pools = Array.from({ length: 30 }, (_, i) => ({ pool: `P${i}`, token: `T${i}`, source: slow(never()) }));
    const r = await run(pools, level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'no_match' });
    expect(peak).toBe(6);
  });

  it('an error in stage 0 ends the check only after its batch settles; traces say which pools were never reached', async () => {
    const after: string[] = [];
    const failing: CandleSource = { fetch: () => Promise.reject(new CoinGeckoHttpError(500, 'x')) };
    const late = (name: string, m: Market): CandleSource => {
      const inner = marketSource(m);
      return {
        async fetch(tf, before, limit) {
          await new Promise((r) => setTimeout(r, 5));
          after.push(name);
          return inner.fetch(tf, before, limit);
        },
      };
    };
    const pools = [
      { pool: 'F', token: 'TF', source: failing },
      ...Array.from({ length: 5 }, (_, i) => ({ pool: `B${i}`, token: `TB${i}`, source: late(`B${i}`, fits()) })),
      ...Array.from({ length: 3 }, (_, i) => ({ pool: `N${i}`, token: `TN${i}`, source: marketSource(fits()) })),
    ];
    const r = await run(pools, level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'data_unavailable' });
    expect(after).toHaveLength(5); // the rest of the batch finished before the result
    expect(r.trace.map((t) => t.status)).toEqual(['not_reached', 'days_only', 'days_only', 'days_only', 'days_only', 'days_only', 'not_reached', 'not_reached', 'not_reached']);
  });

  it('the worst case, 30 candidates with 5 passing stage 0, stays within 88 calls with 6 searches made', async () => {
    const budget = new CheckBudget(88);
    for (let i = 0; i < 6; i++) budget.charge(); // address search, 5 ticker pages
    const charged = (m: Market): CandleSource => {
      const inner = marketSource(m);
      return { fetch: (tf, b, l) => (budget.charge(), inner.fetch(tf, b, l)) };
    };
    // Five pools each feasible in several separate hours, with a 24 h lag: many hour and minute calls.
    const busy = () => flat(3, spots([1500, 1700, 1900, 2100, 2300, 2500], 2, 2));
    const pools = [
      ...Array.from({ length: 25 }, (_, i) => ({ pool: `X${i}`, token: `TX${i}`, source: charged(never()) })),
      ...Array.from({ length: 5 }, (_, i) => ({ pool: `P${i}`, token: `T${i}`, source: charged(busy()) })),
    ];
    const c: Constraints = { level: [2, 2], changes: { h24: [100, 100] } };
    const r = await run(pools, c, levelOnly);
    expect(r.reason).not.toBe('search_budget_exceeded');
    expect(budget.calls).toBeLessThanOrEqual(88);
  });

  describe('days after the last day candle are not searched (Q47 open; review, Dec 11)', () => {
    const D = 86_400;
    it('a decoy pool of another token, quiet since yesterday, does not block the matching pool', async () => {
      const decoy = pool(flat(2, {}), 'DECOY', 'T2'); // last traded on day 1; the check runs on day 2
      const match = pool(flat(3, spots([2000], 4, 2)), 'P', 'T');
      const r = await matchPools([decoy, match], level(2), levelOnly, DAY0 + 2 * D + 12 * 3600);
      expect(r.state).toBe('DATED');
      expect(r.windows[0]!.pools).toEqual(['P']);
      expect(r.trace[0]!.status).toBe('ruled_out');
    });

    it('a long-retired pool is ruled out on its record and does not count toward the cap', async () => {
      const dead = await matchPools([pool(flat(2, {}), 'OLD', 'T')], level(2), levelOnly, DAY0 + 10 * D);
      expect(dead.trace[0]).toMatchObject({ status: 'ruled_out' });
    });
  });

  it('a pool feasible only at doubled tolerances survives stage 0 (the near-miss test needs it)', async () => {
    const eps: MatchConfig = { ...levelOnly, epsilon_level: 0.01 };
    const main = flat(3, spots([2000], 3, 2));
    const near = flat(3, spots([2600], 3, 2.03)); // outside ±1 %, inside ±2 %
    const r = await run([pool(main, 'A', 'T1'), pool(near, 'B', 'T2')], level(2), eps);
    expect(r.trace[1]!.status).toBe('searched');
    expect(r.state).toBe('SEVERAL');
    expect(r.windows.map((w) => [w.token, w.weakerFit])).toEqual([
      ['T1', false],
      ['T2', true],
    ]);
  });
});

describe('call budget', () => {
  function charged(m: Market, budget: CheckBudget): CandleSource {
    const inner = marketSource(m);
    return {
      fetch(tf, before, limit) {
        budget.charge();
        return inner.fetch(tf, before, limit);
      },
    };
  }

  it("ends as CAN'T DATE search_budget_exceeded and never exceeds the cap", async () => {
    const budget = new CheckBudget(3);
    // 5 separate feasible hours with a 24 h lag need more than 3 calls.
    const starts = [1500, 1700, 1900, 2100, 2300];
    const m = flat(3, spots(starts, 1, 2));
    const c: Constraints = { level: [2, 2], changes: { h24: [100, 100] } };
    const r = await run([{ pool: 'P', token: 'T', source: charged(m, budget) }], c, levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'search_budget_exceeded' });
    expect(budget.calls).toBe(3);
  });

  it('a typical search stays far below 60 calls', async () => {
    const budget = new CheckBudget(60);
    const m = flat(3, spots([2000], 3, 2));
    const c: Constraints = { level: [2, 2], changes: { h24: [100, 100], m5: [100, 100] } };
    const r = await run([{ pool: 'P', token: 'T', source: charged(m, budget) }], c, { ...levelOnly, min_constraints: 3 });
    expect(r.state).toBe('DATED');
    expect(budget.calls).toBeLessThanOrEqual(5);
  });

  it('other errors propagate', async () => {
    const src: CandleSource = { fetch: () => Promise.reject(new Error('boom')) };
    await expect(run([{ pool: 'P', token: 'T', source: src }], level(2), levelOnly)).rejects.toThrow('boom');
    const b: CandleSource = { fetch: () => Promise.reject(new BudgetExceededError(60)) };
    expect((await run([{ pool: 'P', token: 'T', source: b }], level(2), levelOnly)).reason).toBe('search_budget_exceeded');
  });
});

describe('planCalls', () => {
  it('one feasible hour with a 24 h lag needs two minute calls (B6)', () => {
    const hs = DAY0 + 2 * 86_400 + 5 * 3600;
    const needed = [
      ...Array.from({ length: 60 }, (_, i) => hs + i * 60), // the hour
      ...Array.from({ length: 60 }, (_, i) => hs - 360 * 60 + i * 60), // 6 h lag
      ...Array.from({ length: 60 }, (_, i) => hs - 1440 * 60 + i * 60), // 24 h lag
    ];
    const calls = planCalls(needed, 60);
    expect(calls).toHaveLength(2);
    expect(calls[0]).toEqual({ before: hs + 59 * 60 + 59, limit: 420 });
    expect(calls[1]).toEqual({ before: hs - 1440 * 60 + 59 * 60 + 59, limit: 60 });
  });

  it('covers every needed unit with at most maxRows rows per call', () => {
    const needed = Array.from({ length: 2500 }, (_, i) => i * 60);
    const calls = planCalls(needed, 60);
    expect(calls.map((c) => c.limit)).toEqual([1000, 1000, 500]);
    const covered = new Set<number>();
    for (const c of calls) {
      const newest = c.before - 59;
      for (let k = 0; k < c.limit; k++) covered.add(newest - k * 60);
    }
    expect(needed.every((u) => covered.has(u))).toBe(true);
  });

  it('adjacent hours share calls', () => {
    const needed = Array.from({ length: 180 }, (_, i) => i * 60);
    expect(planCalls(needed, 60)).toHaveLength(1);
  });
});

describe('windows', () => {
  it('merges feasible minutes when the gap is 2 minutes or less', () => {
    const w = mergeMinutes(
      [0, 60, 180, 360].map((t) => ({ t, used: 3, unknown: false })),
      2,
      'T',
      'P',
    );
    expect(w.map((x) => [x.start, x.end])).toEqual([
      [0, 180],
      [360, 360],
    ]);
  });

  it('keeps the fewest constraints used across a window', () => {
    const w = mergeMinutes([{ t: 0, used: 4, unknown: false }, { t: 60, used: 2, unknown: true }], 2, 'T', 'P');
    expect(w[0]!.constraintsUsed).toBe(2);
    expect(w[0]!.incomplete).toBe(true);
  });

  it('mergeMoments keeps separate tokens apart', () => {
    const mk = (start: number, end: number, token: string, pool: string): Window => ({
      start, end, token, pools: [pool], constraintsUsed: 3, incomplete: false, weakerFit: false,
    });
    const m = mergeMoments([mk(0, 120, 'A', 'p1'), mk(60, 180, 'A', 'p2'), mk(0, 60, 'B', 'p3')], 2);
    expect(m.map((x) => [x.token, x.start, x.end, x.pools])).toEqual([
      ['A', 0, 180, ['p1', 'p2']],
      ['B', 0, 60, ['p3']],
    ]);
  });
});

describe('unitFeasible relaxation', () => {
  it('day level: 1 h lag uses the union of the day and the previous day', () => {
    const d0 = DAY0;
    const d1 = DAY0 + 86_400;
    const candles = new Map<number, Candle>([
      [d0, { t: d0, o: 1, h: 1, l: 0.5, c: 1, v: 1 }],
      [d1, { t: d1, o: 1, h: 2, l: 1, c: 2, v: 1 }],
    ]);
    // achievable = [1/2 - 1, 2/0.5 - 1] = [-0.5, 3]
    const zero = { ...levelOnly, tau_pp: { m5: 0, h1: 0, h6: 0, h24: 0 } };
    const w = (pp: number) => widen({ changes: { h1: [pp, pp] } }, zero);
    expect(unitFeasible(candles, 86_400, d1, w(300)).ok).toBe(true);
    expect(unitFeasible(candles, 86_400, d1, w(301)).ok).toBe(false);
    expect(unitFeasible(candles, 86_400, d1, w(-50)).ok).toBe(true);
    expect(unitFeasible(candles, 86_400, d1, w(-51)).ok).toBe(false);
    // the first day has no previous day: the change is skipped, not pruned, and not counted
    expect(unitFeasible(candles, 86_400, d0, w(999))).toEqual({ ok: true, used: 0 });
  });

  it('widens the level by ε relatively and changes by τ in percentage points', () => {
    const w = widen({ level: [100, 110], changes: { h6: [10, 12] } }, { ...base, epsilon_level: 0.01, tau_pp: { ...base.tau_pp, h6: 2 } });
    expect(w.level).toEqual([99, 111.1]);
    expect(w.returns[0]!.range[0]).toBeCloseTo(0.08);
    expect(w.returns[0]!.range[1]).toBeCloseTo(0.14);
  });
});

describe('levelFromMarketCap', () => {
  it('divides by total supply (padded outward) and refuses a non-positive supply', () => {
    const iv = levelFromMarketCap([1_000_000, 1_100_000], 1_000_000)!;
    expect(iv[0]).toBeLessThanOrEqual(1);
    expect(iv[1]).toBeGreaterThanOrEqual(1.1);
    expect(iv[1] - iv[0]).toBeCloseTo(0.1, 9);
    expect(levelFromMarketCap([1, 2], 0)).toBeNull();
  });
});

describe('review regressions (never confidently wrong)', () => {
  /** A source whose minute data is missing in [from, to). */
  function holey(m: Market, from: number, to: number): CandleSource {
    const inner = marketSource(m);
    return {
      async fetch(tf, before, limit) {
        const r = await inner.fetch(tf, before, limit);
        return tf === 'minute' ? r.filter((c) => c.t < from || c.t >= to) : r;
      },
    };
  }

  it('a feasible hour with no minute record is never dropped: no DATED for the other match', async () => {
    // Truth at minute 480 (hour 8) and a second match at minute 3000 (hour 50); hour 8 has no minute data.
    const m = flat(3, { ...spots([480], 1, 2), ...spots([3000], 1, 2) });
    const r = await run([{ pool: 'P', token: 'T', source: holey(m, at(480), at(540)), createdAt: DAY0 }], level(2), levelOnly);
    expect(r.state).not.toBe('DATED');
    expect(r.windows.some((w) => w.start <= at(480) && at(480) <= w.end && w.incomplete)).toBe(true);
  });

  it('a lone window over missing minutes is CAN\'T DATE incomplete_record', async () => {
    const m = flat(3, spots([480], 1, 2));
    const r = await run([{ pool: 'P', token: 'T', source: holey(m, at(480), at(540)), createdAt: DAY0 }], level(2), levelOnly);
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'incomplete_record' });
  });

  it('minutes before the pool was created are no record, not unknown', async () => {
    const m = flat(3, spots([2000], 2, 2));
    // The pool "exists" from minute 1990; earlier minutes are absent from the source.
    const r = await run([{ pool: 'P', token: 'T', source: holey(m, DAY0, at(1990)), createdAt: at(1990) }], level(2), levelOnly);
    expect(r.state).toBe('DATED');
  });

  it("a doubled-tolerance window of another token at the same time → SEVERAL (weaker fit)", async () => {
    const a = flat(3, spots([2000], 3, 2));
    const b = flat(3, spots([2000], 3, 2.03));
    const r = await run([pool(a, 'A', 'T1'), pool(b, 'B', 'T2')], level(2), { ...levelOnly, epsilon_level: 0.01 });
    expect(r.state).toBe('SEVERAL');
    expect(r.windows.map((w) => [w.token, w.weakerFit])).toEqual([
      ['T1', false],
      ['T2', true],
    ]);
  });

  it('a doubled-tolerance window of another pool of the same token at the same time joins the pools', async () => {
    const a = flat(3, spots([2000], 3, 2));
    const b = flat(3, spots([2001], 3, 2.03));
    const r = await run([pool(a, 'A', 'T'), pool(b, 'B', 'T')], level(2), { ...levelOnly, epsilon_level: 0.01 });
    expect(r.state).toBe('DATED');
    expect(r.windows[0]!.pools).toEqual(['A', 'B']);
  });

  it('a pool with no record blocks DATED; all pools without a record is no_record', async () => {
    const empty: Market = { minute: [], hour: [], day: [], startS: DAY0, endS: DAY0 };
    const r = await run([pool(empty, 'E'), pool(flat(3, spots([2000], 2, 2)), 'P')], level(2), levelOnly);
    expect(r.trace[0]!.status).toBe('no_data');
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'incomplete_record' });
    expect((await run([pool(empty)], level(2), levelOnly)).reason).toBe('no_record');
  });

  it('near-miss hours above the cap → near_miss_inconclusive', async () => {
    // 13 whole hours at 2.03: outside ε = 1% (hour range [2.03, 2.03]) but inside the doubled 2%.
    const starts = Array.from({ length: 13 }, (_, i) => 1440 + i * 120);
    const m = flat(3, { ...spots([1000], 2, 2), ...spots(starts, 60, 2.03) });
    const r = await run([pool(m)], level(2), { ...levelOnly, epsilon_level: 0.01 });
    expect(r).toMatchObject({ state: 'CANT_DATE', reason: 'near_miss_inconclusive' });
    expect(r.trace[0]!.nearMissHours.length).toBeGreaterThan(12);
  });

  it('deadline and HTTP errors from the source become reason codes', async () => {
    const d: CandleSource = { fetch: () => Promise.reject(new DeadlineExceededError()) };
    expect((await run([{ pool: 'P', token: 'T', source: d }], level(2), levelOnly)).reason).toBe('data_timeout');
    const h: CandleSource = { fetch: () => Promise.reject(new CoinGeckoHttpError(400, 'x')) };
    expect((await run([{ pool: 'P', token: 'T', source: h }], level(2), levelOnly)).reason).toBe('data_unavailable');
  });

  it('never searches units after the analysis time', async () => {
    const m = flat(3, spots([4000], 2, 2));
    const r = await matchPools([pool(m)], level(2), levelOnly, at(3000));
    expect(r.reason).toBe('no_match');
  });

  it('never re-requests units it already asked for', async () => {
    const counter = { calls: 0 };
    const m = flat(3, { ...spots([2000], 3, 2), ...spots([2500], 2, 2.03) });
    await run([pool(m, 'P', 'T', counter)], level(2), { ...levelOnly, epsilon_level: 0.01 });
    const again = { calls: 0 };
    await run([pool(m, 'P', 'T', again)], level(2), { ...levelOnly, epsilon_level: 0.01 });
    expect(counter.calls).toBe(again.calls);
    expect(counter.calls).toBeLessThanOrEqual(4); // day, hour, minutes, near-miss minutes
  });
});

describe('more relaxation and planning cases', () => {
  it('hour level: a 5-minute lag uses the union of hours u−1 and u', () => {
    const h0 = DAY0;
    const h1 = DAY0 + 3600;
    const candles = new Map<number, Candle>([
      [h0, { t: h0, o: 1, h: 1, l: 0.5, c: 1, v: 1 }],
      [h1, { t: h1, o: 1, h: 2, l: 1, c: 2, v: 1 }],
    ]);
    const zero = { ...levelOnly, tau_pp: { m5: 0, h1: 0, h6: 0, h24: 0 } };
    const w = (pp: number) => widen({ changes: { m5: [pp, pp] } }, zero);
    expect(unitFeasible(candles, 3600, h1, w(300)).ok).toBe(true); // 2 / 0.5 − 1
    expect(unitFeasible(candles, 3600, h1, w(301)).ok).toBe(false);
  });

  it('planCalls over more than 1000 hours splits into 1000-hour calls', () => {
    const needed = Array.from({ length: 2400 }, (_, i) => i * 3600);
    expect(planCalls(needed, 3600).map((c) => c.limit)).toEqual([1000, 1000, 400]);
  });

  it('mergeMoments keeps weakerFit only when every merged window is weaker', () => {
    const mk = (start: number, weakerFit: boolean): Window => ({ start, end: start, token: 'T', pools: ['P'], constraintsUsed: 3, incomplete: false, weakerFit });
    expect(mergeMoments([mk(0, true), mk(60, false)], 2)[0]!.weakerFit).toBe(false);
    expect(mergeMoments([mk(0, true), mk(60, true)], 2)[0]!.weakerFit).toBe(true);
  });
});
