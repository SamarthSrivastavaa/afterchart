import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { CheckBudget, type Candle } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { matchPools, type CandleSource, type MatchConfig, type PoolInput } from '../src/match.ts';
import { fieldsArb, makeMarket, marketSource, mulberry32, screenshotAt } from './synthetic.ts';

const DAY0 = Date.UTC(2026, 10, 1) / 1000; // aligned to 00:00 UTC
const DAYS = 4;

const base = loadMethodConfig().config;
const zeroTol: MatchConfig = { ...base, epsilon_level: 0, tau_pp: { m5: 0, h1: 0, h6: 0, h24: 0 } };
// Lifting the hour cap makes every case reach the minute stage.
const zeroTolNoCap: MatchConfig = { ...zeroTol, max_feasible_hours_per_pool: 10_000, max_windows: 10_000 };
// Tight tolerances make DATED results common, so "never confidently wrong" is exercised.
const tight: MatchConfig = { ...base, epsilon_level: 0.001, tau_pp: { m5: 0.05, h1: 0.05, h6: 0.05, h24: 0.05 } };

const modeArb = fc.constantFrom('round', 'trunc') as fc.Arbitrary<'round' | 'trunc'>;
const seedArb = fc.integer({ min: 1, max: 2 ** 31 - 1 });

/**
 * T11 acceptance: 1,000 synthetic cases where the printed values are rounded (or truncated)
 * from the candles at the true minute. The true minute is never excluded: its day and hour
 * stay feasible, and whenever minutes are evaluated it lies inside a returned window.
 */
describe('soundness property', () => {
  for (const [name, cfg] of [
    ['zero tolerances', zeroTol],
    ['default tolerances', base],
    ['zero tolerances, no hour cap', zeroTolNoCap],
  ] as const) {
    it(`never excludes the true minute (${name})`, async () => {
      await fc.assert(
        fc.asyncProperty(
          seedArb,
          // includes the pool's first day, where long lags have no candle
          fc.integer({ min: 1, max: DAYS * 1440 - 1 }),
          fieldsArb,
          modeArb,
          seedArb,
          fc.boolean(),
          async (seed, minuteIndex, fields, mode, rseed, knowCreation) => {
            const m = makeMarket(seed, DAYS, DAY0);
            const shot = screenshotAt(m, DAY0 + minuteIndex * 60, mulberry32(rseed), fields, mode);
            const res = await matchPools(
              [{ pool: 'P', token: 'T', source: marketSource(m), createdAt: knowCreation ? m.startS : null }],
              shot.constraints,
              cfg,
              m.endS,
            );
            const t = shot.trueMinute;
            const trace = res.trace[0]!;
            expect(trace.feasibleDays).toContain(Math.floor(t / 86_400) * 86_400);
            if (trace.status === 'too_many_hours') return;
            expect(trace.feasibleHours).toContain(Math.floor(t / 3600) * 3600);
            expect(trace.minuteWindows.some((w) => w.start <= t && t <= w.end)).toBe(true);
            if (res.state !== 'CANT_DATE') expect(res.windows.some((w) => w.start <= t && t <= w.end)).toBe(true);
          },
        ),
        { numRuns: 1000 },
      );
    }, 180_000);
  }
});

describe('never confidently wrong', () => {
  it('DATED always contains the true minute and names the true token, with missing minute history, a second token and mid-hour starts', async () => {
    let dated = 0;
    await fc.assert(
      fc.asyncProperty(
        seedArb,
        seedArb,
        fc.integer({ min: 1, max: DAYS * 1440 - 1 }),
        fieldsArb,
        modeArb,
        fc.integer({ min: 0, max: 59 }),
        fc.option(fc.integer({ min: 0, max: DAYS * 1440 }), { nil: undefined }),
        fc.boolean(),
        async (seed, otherSeed, minuteIndex, fields, mode, startOffsetMin, retentionIndex, withOther) => {
          const start = DAY0 + startOffsetMin * 60;
          const m = makeMarket(seed, DAYS, start);
          const shot = screenshotAt(m, start + minuteIndex * 60, mulberry32(seed ^ 0x5bd1e995), fields, mode);
          const historyFrom = retentionIndex === undefined ? undefined : start + retentionIndex * 60;
          const pools: PoolInput[] = [{ pool: 'P', token: 'T', source: marketSource(m, undefined, historyFrom), createdAt: start }];
          if (withOther) {
            const o = makeMarket(otherSeed, DAYS, start);
            pools.push({ pool: 'Q', token: 'OTHER', source: marketSource(o), createdAt: start });
          }
          const res = await matchPools(pools, shot.constraints, tight, m.endS);
          if (res.state === 'DATED') {
            dated++;
            const w = res.windows[0]!;
            expect(w.token).toBe('T');
            expect(w.start <= shot.trueMinute && shot.trueMinute <= w.end).toBe(true);
          }
        },
      ),
      { numRuns: 1000 },
    );
    expect(dated).toBeGreaterThan(20); // the property is not vacuous
  }, 300_000);
});

describe('call cap', () => {
  it('1–5 pools never make more data requests than the budget; exceeding it ends as search_budget_exceeded', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(seedArb, { minLength: 1, maxLength: 5 }),
        fc.integer({ min: 1, max: DAYS * 1440 - 1 }),
        fieldsArb,
        fc.integer({ min: 3, max: 60 }),
        async (seeds, minuteIndex, fields, max) => {
          const markets = seeds.map((s) => makeMarket(s, DAYS, DAY0));
          const shot = screenshotAt(markets[0]!, DAY0 + minuteIndex * 60, mulberry32(seeds[0]!), fields, 'round');
          const budget = new CheckBudget(max);
          const pools: PoolInput[] = markets.map((m, i) => {
            const inner = marketSource(m);
            const source: CandleSource = {
              fetch(tf, before, limit) {
                budget.charge();
                return inner.fetch(tf, before, limit);
              },
            };
            return { pool: `P${i}`, token: `T${i}`, source, createdAt: m.startS };
          });
          const cfg = { ...base, max_feasible_hours_per_pool: 10_000, max_windows: 10_000 };
          const res = await matchPools(pools, shot.constraints, cfg, markets[0]!.endS);
          expect(budget.calls).toBeLessThanOrEqual(max);
          const made = res.trace.reduce((n, t) => n + t.calls, 0);
          if (res.reason === 'search_budget_exceeded') expect(made).toBeGreaterThan(max);
          else expect(made).toBe(budget.calls);
        },
      ),
      { numRuns: 300 },
    );
  }, 300_000);
});

describe('real data: candle ranges nest (the relaxation assumption)', () => {
  const read = (f: string): Candle[] =>
    (JSON.parse(readFileSync(new URL(`./fixtures/probe/${f}`, import.meta.url), 'utf8')) as { data: { attributes: { ohlcv_list: number[][] } } }).data.attributes.ohlcv_list.map(
      ([t, o, h, l, c, v]) => ({ t: t!, o: o!, h: h!, l: l!, c: c!, v: v! }),
    );
  const minutes = read('p2-minute-empty.json');
  const hours = new Map(read('p2-hour.json').map((c) => [c.t, c]));
  const days = new Map(read('p2-day.json').map((c) => [c.t, c]));

  it('every minute candle lies inside its hour and day candle (T02 probe, BONK/SOL Orca)', () => {
    expect(minutes).toHaveLength(1000);
    let checked = 0;
    for (const m of minutes) {
      const h = hours.get(Math.floor(m.t / 3600) * 3600);
      const d = days.get(Math.floor(m.t / 86_400) * 86_400);
      if (h) {
        expect(m.l).toBeGreaterThanOrEqual(h.l);
        expect(m.h).toBeLessThanOrEqual(h.h);
        checked++;
      }
      if (d) {
        expect(m.l).toBeGreaterThanOrEqual(d.l);
        expect(m.h).toBeLessThanOrEqual(d.h);
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
