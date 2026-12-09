import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { Candle } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { LAG_SECONDS, listedEvidence, unitFeasible, widen, windowEvidence, type Constraints, type Window } from '../src/match.ts';

const cfg = loadMethodConfig().config;
const S = Date.UTC(2026, 11, 9, 10, 0) / 1000;
const k = (t: number, l: number, h: number): Candle => ({ t, o: l, h, l, c: h, v: 1 });

describe('windowEvidence (How We Know: each printed interval beside the data range at the window)', () => {
  const minutes = new Map<number, Candle>([
    [S, k(S, 1.0, 1.02)],
    [S + 60, k(S + 60, 1.01, 1.03)],
    [S - 300, k(S - 300, 0.9, 0.91)],
    [S - 240, k(S - 240, 0.92, 0.95)],
  ]);
  const w = { start: S, end: S + 60 };

  it('level: printed, widened by ε, and the fitting minutes’ [min low, max high]', () => {
    const e = windowEvidence({ level: [1.0195, 1.021], changes: {} }, minutes, w, cfg);
    expect(e).toMatchObject({ toleranceFactor: 1, fittingMinutes: 2, minutes: 2 });
    expect(e.rows[0]).toMatchObject({ field: 'level', unit: 'usd', printed: [1.0195, 1.021], data: [1.0, 1.03], checked: 2 });
    expect(e.rows[0]!.widened[0]).toBeCloseTo(1.0195 * (1 - cfg.epsilon_level), 12);
    expect(e.rows[0]!.widened[1]).toBeCloseTo(1.021 * (1 + cfg.epsilon_level), 12);
  });

  it('change: the union over fitting minutes of the achievable return at each minute, in pp', () => {
    const e = windowEvidence({ changes: { m5: [10, 10.1] } }, minutes, w, cfg);
    // minute S: [1.00/0.91 − 1, 1.02/0.90 − 1] = [9.89, 13.33]; minute S+60: [1.01/0.95 − 1, 1.03/0.92 − 1] = [6.32, 11.96]
    expect(e.fittingMinutes).toBe(2);
    expect(e.rows[0]).toMatchObject({ field: 'm5', unit: 'pp', checked: 2 });
    expect(e.rows[0]!.data![0]).toBeCloseTo((1.01 / 0.95 - 1) * 100, 9);
    expect(e.rows[0]!.data![1]).toBeCloseTo((1.02 / 0.9 - 1) * 100, 9);
    expect(e.rows[0]!.widened).toEqual([10 - cfg.tau_pp.m5, 10.1 + cfg.tau_pp.m5]);
  });

  it('a constraint the matcher could not check (no lag candle) has no data range, never an invented one', () => {
    const e = windowEvidence({ level: [1, 1.1], changes: { h24: [1, 2], m5: [10, 10.1] } }, minutes, w, cfg);
    expect(e.rows.map((r) => r.field)).toEqual(['level', 'm5', 'h24']);
    expect(e.rows[2]).toMatchObject({ field: 'h24', data: null, checked: 0 });
    expect(windowEvidence({ level: [1, 1.1], changes: {} }, new Map(), w, cfg)).toMatchObject({ fittingMinutes: 0, minutes: 2, rows: [{ data: null, checked: 0 }] });
  });

  it('a merged gap minute that does not fit adds nothing (review: A, A+1 at 1.5, A+2)', () => {
    const m = new Map<number, Candle>([
      [S, k(S, 1.1, 1.1)],
      [S + 60, k(S + 60, 1.5, 1.5)],
      [S + 120, k(S + 120, 1.1, 1.1)],
      [S + 60 - 300, k(S + 60 - 300, 1, 1)], // only the gap minute has an m5 lag candle
    ]);
    const e = windowEvidence({ level: [1.0995, 1.1005], changes: { m5: [10, 10.1] } }, m, { start: S, end: S + 120 }, cfg);
    expect(e).toMatchObject({ fittingMinutes: 2, minutes: 3 });
    expect(e.rows[0]!.data).toEqual([1.1, 1.1]);
    expect(e.rows[1]).toMatchObject({ field: 'm5', data: null, checked: 0 });
  });

  it('a weaker-fit window is shown at the tolerances it was found with', () => {
    const m = new Map<number, Candle>([
      [S, k(S, 1.1, 1.1)],
      [S - 300, k(S - 300, 1.1 / 1.1145, 1.1 / 1.1145)], // +11.45% over 5 min
    ]);
    const c: Constraints = { level: [1.0995, 1.1005], changes: { m5: [10, 10.1] } };
    expect(windowEvidence(c, m, { start: S, end: S }, cfg).fittingMinutes).toBe(0);
    const f = cfg.near_miss_tolerance_factor;
    const e = windowEvidence(c, m, { start: S, end: S }, cfg, f);
    expect(e).toMatchObject({ toleranceFactor: f, fittingMinutes: 1 });
    expect(e.rows[1]!.widened).toEqual([10 - cfg.tau_pp.m5 * f, 10.1 + cfg.tau_pp.m5 * f]);
    const d = e.rows[1]!.data!;
    expect(d[0] <= e.rows[1]!.widened[1] && e.rows[1]!.widened[0] <= d[1]).toBe(true);
  });

  it('listed windows: weaker fit at the near-miss factor; a pool that fits only there (near-miss merge) shown at that factor', () => {
    const m = new Map<number, Candle>([
      [S, k(S, 1.1, 1.1)],
      [S - 300, k(S - 300, 1.1 / 1.1145, 1.1 / 1.1145)], // +11.45% over 5 min: only the doubled τ fits
    ]);
    const c: Constraints = { level: [1.0995, 1.1005], changes: { m5: [10, 10.1] } };
    const win = (weakerFit: boolean): Window => ({ start: S, end: S, token: 'T', pools: ['A', 'B'], constraintsUsed: 2, incomplete: false, weakerFit });
    const f = cfg.near_miss_tolerance_factor;
    expect(listedEvidence(c, m, win(true), cfg)).toMatchObject({ toleranceFactor: f, fittingMinutes: 1 });
    expect(listedEvidence(c, m, win(false), cfg)).toMatchObject({ toleranceFactor: f, fittingMinutes: 1 });
    // A pool that fits at the normal tolerances stays at factor 1; one that fits nowhere stays at 1 with no data.
    const exact = new Map<number, Candle>([[S, k(S, 1.1, 1.1)], [S - 300, k(S - 300, 1.1 / 1.1005, 1.1 / 1.1005)]]);
    expect(listedEvidence(c, exact, win(false), cfg)).toMatchObject({ toleranceFactor: 1, fittingMinutes: 1 });
    expect(listedEvidence(c, new Map(), win(false), cfg)).toMatchObject({ toleranceFactor: 1, fittingMinutes: 0 });
  });

  it('property: every fitting minute’s range for each checked constraint lies inside data and overlaps widened; no data without a fitting minute', () => {
    const p = fc.double({ min: 0.5, max: 2, noNaN: true });
    const candle = fc.option(fc.tuple(p, fc.double({ min: 0, max: 0.05, noNaN: true })), { nil: null });
    fc.assert(
      fc.property(fc.array(candle, { minLength: 1, maxLength: 6 }), fc.array(candle, { minLength: 6, maxLength: 6 }), p, fc.double({ min: -60, max: 60, noNaN: true }), (cur, lagged, lvl, chg) => {
        const m = new Map<number, Candle>();
        cur.forEach((x, i) => x && m.set(S + i * 60, k(S + i * 60, x[0], x[0] * (1 + x[1]))));
        lagged.forEach((x, i) => x && m.set(S + i * 60 - LAG_SECONDS.m5, k(S + i * 60 - LAG_SECONDS.m5, x[0], x[0] * (1 + x[1]))));
        const c: Constraints = { level: [lvl, lvl * 1.01], changes: { m5: [chg, chg + 0.5] } };
        const w = { start: S, end: S + (cur.length - 1) * 60 };
        const e = windowEvidence(c, m, w, cfg);
        const ws = widen(c, cfg);
        let fit = 0;
        for (let t = w.start; t <= w.end; t += 60) {
          if (!unitFeasible(m, 60, t, ws).ok) continue;
          fit++;
          const now = m.get(t)!;
          expect(e.rows[0]!.data![0] <= now.l && now.h <= e.rows[0]!.data![1]).toBe(true);
          const lag = m.get(t - LAG_SECONDS.m5);
          if (lag) {
            const r = [(now.l / lag.h - 1) * 100, (now.h / lag.l - 1) * 100];
            const d = e.rows[1]!.data!;
            expect(d[0] <= r[0]! + 1e-9 && r[1]! <= d[1] + 1e-9).toBe(true);
            expect(r[0]! <= e.rows[1]!.widened[1] + 1e-9 && e.rows[1]!.widened[0] <= r[1]! + 1e-9).toBe(true);
          }
        }
        expect(e.fittingMinutes).toBe(fit);
        if (fit === 0) expect(e.rows.every((r) => r.data === null && r.checked === 0)).toBe(true);
      }),
      { numRuns: 500 },
    );
  });
});
