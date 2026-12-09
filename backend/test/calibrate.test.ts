import { readFileSync } from 'node:fs';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyToConfigText, calibrateRun, epsilonOf, renderTable, writeBlockers, type GetCandle } from '../../scripts/calibrate/calibrate.ts';
import { achievablePp, calibrateField, changeResidual, levelResidual, ruleTolerance, rulesConsistent } from '../../scripts/calibrate/residuals.ts';
import type { Candle } from '../src/coingecko.ts';
import type { ManifestRow } from '../../benchmark/runner/manifest.ts';
import { loadMethodConfig, METHOD_CONFIG_PATH } from '../src/config.ts';
import { parsePrinted, type Interval } from '../src/intervals.ts';
import { LAG_SECONDS, unitFeasible, widen, type Constraints, type Horizon } from '../src/match.ts';

const c = (l: number, h: number): Candle => ({ t: 0, o: l, h, l, c: h, v: 1 });

describe('residuals', () => {
  it('level: zero on overlap, relative gap otherwise', () => {
    expect(levelResidual([1.0, 1.1], c(1.05, 1.2))).toBe(0);
    expect(levelResidual([1.0, 1.1], c(1.21, 1.3))).toBeCloseTo(0.1, 12); // 1.1(1 + ε) = 1.21
    expect(levelResidual([2.0, 2.2], c(1.5, 1.8))).toBeCloseTo(0.1, 12); // 2.0(1 − ε) = 1.8
  });

  it('change: zero on overlap, pp gap otherwise', () => {
    expect(changeResidual([5, 6], [4, 5.5])).toBe(0);
    expect(changeResidual([5, 6], [1, 3])).toBe(2);
    expect(changeResidual([-6, -5], [-2, 0])).toBe(3);
    expect(achievablePp(c(1.1, 1.2), c(1, 1))).toEqual([expect.closeTo(10, 9), expect.closeTo(20, 9)]);
    expect(achievablePp(c(1, 1), c(0, 1))).toBeNull();
  });
});

describe('tolerance rule (B6): 1.25× the largest residual, rounded up to 0.1 pp', () => {
  it('rounds up, without float noise pushing an exact value up a step', () => {
    expect(ruleTolerance([0.4, 0.1])).toBe(0.5);
    expect(ruleTolerance([0.8])).toBe(1.0);
    expect(ruleTolerance([0.08])).toBe(0.1);
    expect(ruleTolerance([0.0801])).toBe(0.2);
    expect(ruleTolerance([0])).toBe(0);
  });

  it('never below the B6 default (Q31); flags a horizon whose rule exceeds twice the default', () => {
    expect(calibrateField('m5', [0.2])).toMatchObject({ n: 1, rulePp: 0.3, chosenPp: 1.0, large: false });
    expect(calibrateField('h1', [1.6])).toMatchObject({ rulePp: 2.0, chosenPp: 2.0, large: false });
    expect(calibrateField('h24', [4])).toMatchObject({ rulePp: 5.0, chosenPp: 5.0, large: true });
    expect(calibrateField('level', [])).toMatchObject({ n: 0, rulePp: null, maxResidualPp: null, chosenPp: 1.0 });
  });
});

describe('at one stage, the residual is exactly the engine’s acceptance boundary (match.ts widen + unitFeasible); all stages: the property at the end', () => {
  const base = loadMethodConfig().config;
  const price = fc.double({ min: 1e-6, max: 1e3, noNaN: true });
  const candle = fc.tuple(price, fc.double({ min: 0, max: 0.2, noNaN: true })).map(([l, spread]) => c(l, l * (1 + spread)));

  it('level', () => {
    fc.assert(
      fc.property(candle, price, fc.double({ min: 0, max: 0.05, noNaN: true }), (cur, lo, width) => {
        const printed = [lo, lo * (1 + width)] as const;
        const r = levelResidual(printed, cur);
        const at = (eps: number) => unitFeasible(new Map([[0, cur]]), 60, 0, widen({ level: printed, changes: {} }, { ...base, epsilon_level: eps })).ok;
        expect(at(r * (1 + 1e-9) + 1e-12)).toBe(true);
        if (r > 1e-9) expect(at(r * (1 - 1e-6))).toBe(false);
      }),
      { numRuns: 500 },
    );
  });

  it('every horizon', () => {
    fc.assert(
      fc.property(candle, candle, fc.double({ min: -99, max: 500, noNaN: true }), fc.constantFrom<Horizon>('m5', 'h1', 'h6', 'h24'), (cur, lagged, a, h) => {
        const printed = [a, a + 0.1] as const;
        const lag = LAG_SECONDS[h];
        const candles = new Map([
          [lag, { ...cur, t: lag }],
          [0, { ...lagged, t: 0 }],
        ]);
        const r = changeResidual(printed, achievablePp(cur, lagged)!);
        const at = (tau: number) => {
          const cons: Constraints = { changes: { [h]: printed } };
          return unitFeasible(candles, 60, lag, widen(cons, { ...base, tau_pp: { ...base.tau_pp, [h]: tau } })).ok;
        };
        expect(at(r * (1 + 1e-9) + 1e-9)).toBe(true);
        if (r > 1e-6) expect(at(r * (1 - 1e-6))).toBe(false);
      }),
      { numRuns: 500 },
    );
  });
});

describe('rounding-rule evidence', () => {
  it('tells round from truncate when the truth sits in only one of them; 0 truncates to [−u, u]', () => {
    expect(rulesConsistent(1.2, 0.1, [1.16, 1.17])).toEqual({ round: true, truncate: false, floor: false });
    expect(rulesConsistent(1.2, 0.1, [1.27, 1.28])).toEqual({ round: false, truncate: true, floor: true });
    expect(rulesConsistent(-1.2, 0.1, [-1.28, -1.27])).toEqual({ round: false, truncate: true, floor: false });
    expect(rulesConsistent(0, 0.1, [-0.09, -0.06]).truncate).toBe(true);
  });
});

describe('calibrateRun over a dev run', () => {
  const T = Date.UTC(2026, 11, 9, 10, 0, 30) / 1000; // T* = 10:00:30 → minute 10:00
  const S = Math.floor(T / 60) * 60;
  const H = Math.floor(S / 3600) * 3600;
  const D = Math.floor(S / 86400) * 86400;
  const row = (id: string, sha: string, o: Partial<ManifestRow> = {}): ManifestRow => ({
    capture_id: id,
    file_name: `${id}.png`,
    sha256: sha,
    t_star_utc: new Date(T * 1000).toISOString().replace('.000', ''),
    source: 'testsrc',
    network: 'solana',
    pool_address: 'POOL',
    token_address: 'TOK',
    session_id: '2026-12-09-S1',
    clock_offset_s: '0',
    set: 'dev',
    category: 'fresh',
    notes: '',
    ...o,
  });
  const read = (raw: string, kind: 'level' | 'change') => {
    const p = parsePrinted(raw, { kind })!;
    return { status: 'read', pass_agreement: 'agree', value: p.value, interval: p.interval };
  };
  const bundle = (fields: Record<string, unknown>, id = 'testsrc') => ({ reason: null, extraction: { source: { id }, ...fields } });
  const k = (l: number, h: number, t: number): Candle => ({ t, o: l, h, l, c: h, v: 1 });
  // True minute 1.00–1.02; 5 min earlier 0.90–0.91 (achievable +9.9% … +13.3%); 1 h earlier no minute candle.
  // Hour and day candles contain the minutes (as CoinGecko's should).
  const candles = (): Map<string, Candle> =>
    new Map([
      [`60:${S}`, k(1.0, 1.02, S)],
      [`60:${S - 300}`, k(0.9, 0.91, S - 300)],
      [`3600:${H}`, k(0.95, 1.05, H)],
      [`3600:${H - 3600}`, k(0.88, 0.97, H - 3600)],
      [`86400:${D}`, k(0.8, 1.1, D)],
      [`86400:${D - 86400}`, k(0.7, 0.9, D - 86400)],
    ]);
  const getter = (m: Map<string, Candle>): GetCandle => async (_r, p, t) => m.get(`${p}:${t}`) ?? null;

  it('residuals at the true day, hour and minute; skipped captures with reasons; tolerances by the rule with the default floor', async () => {
    const rows = [row('d-01', 'a'.repeat(64)), row('d-02', 'b'.repeat(64)), row('d-03', 'c'.repeat(64), { notes: 'excluded: blurred' }), row('d-04', 'd'.repeat(64))];
    const bundles = new Map<string, Record<string, unknown>>([
      ['a'.repeat(64), bundle({ price_usd: read('$1.050', 'level'), change_m5: read('+15.0%', 'change'), change_h1: read('+1.0%', 'change') })],
      ['b'.repeat(64), { reason: 'unsupported_source', extraction: null }],
    ]);
    const r = await calibrateRun(rows, bundles, getter(candles()));
    const by = (f: string) => r.observations.find((o) => o.field === f)!;
    // $1.050 → [1.0495, 1.051]; minute high 1.02: ε = 1 − 1.02/1.0495 ≈ 2.81%; the hour (to 1.05) and day contain it.
    expect(by('level').stages.minute).toBeCloseTo((1 - 1.02 / 1.0495) * 100, 6);
    expect(by('level').stages.hour).toBe(0);
    expect(by('level').residualPp).toBeCloseTo((1 - 1.02 / 1.0495) * 100, 6);
    // +15.0% → [14.95, 15.1]; achievable high 1.02/0.9 − 1 = 13.33% at the minute
    expect(by('m5').stages.minute).toBeCloseTo(14.95 - (1.02 / 0.9 - 1) * 100, 6);
    expect(r.skipped).toEqual([
      { capture_id: 'd-01', reason: 'h1: a minute candle it needs is missing', data: true },
      { capture_id: 'd-02', reason: 'no extraction (unsupported_source)', data: false },
      { capture_id: 'd-03', reason: 'excluded: blurred', data: false },
      { capture_id: 'd-04', reason: 'no result in this run', data: false },
    ]);
    const lvl = r.perSource.testsrc!.find((f) => f.field === 'level')!;
    expect(lvl.rulePp).toBe(3.6); // 1.25 × 2.81 = 3.51 → 3.6
    expect(r.global.level).toBe(3.6);
    expect(r.global.h1).toBe(1.5); // no observation: the default
    expect(r.global.m5).toBeGreaterThan(2);
  });

  it('a coarser stage that needs more tolerance than the minute sets the residual (the engine would prune there)', async () => {
    const m = candles();
    m.set(`3600:${H}`, k(0.95, 1.0, H)); // an hour candle whose high is below the minute's: not containing it
    const r = await calibrateRun([row('d-01', 'a'.repeat(64))], new Map([['a'.repeat(64), bundle({ price_usd: read('$1.020', 'level') })]]), getter(m));
    const o = r.observations[0]!;
    expect(o.stages.minute).toBe(0);
    expect(o.stages.hour).toBeCloseTo((1 - 1.0 / 1.0195) * 100, 6);
    expect(o.residualPp).toBe(o.stages.hour);
  });

  it('refuses a test row; a field not agreed by both passes is not an observation', async () => {
    await expect(calibrateRun([row('t-01', 'e'.repeat(64), { set: 'test' })], new Map(), getter(candles()))).rejects.toThrow(/dev captures only/);
    const f = { ...read('$1.050', 'level'), pass_agreement: 'disagree' };
    const r = await calibrateRun([row('d-01', 'a'.repeat(64))], new Map([['a'.repeat(64), bundle({ price_usd: f })]]), getter(candles()));
    expect(r.observations).toEqual([]);
    expect(r.skipped[0]!.reason).toBe('no number read by both passes');
  });

  it('a base-token mismatch thrown by the fetcher stops the run (a ground-truth error, not a missing candle)', async () => {
    const bad: GetCandle = async (r) => {
      throw new Error(`${r.capture_id}: pool POOL has base OTHER`);
    };
    await expect(calibrateRun([row('d-01', 'a'.repeat(64))], new Map([['a'.repeat(64), bundle({ price_usd: read('$1.050', 'level') })]]), bad)).rejects.toThrow(/d-01/);
  });

  it('groups by the manifest source; one large source does not raise the global value once dropped; blockers before writing', async () => {
    const m = candles();
    const rows = [row('d-01', 'a'.repeat(64)), row('d-02', 'b'.repeat(64), { source: 'other' }), row('d-03', 'c'.repeat(64), { source: 'third' })];
    const bundles = new Map<string, Record<string, unknown>>([
      ['a'.repeat(64), bundle({ price_usd: read('$1.020', 'level') })],
      ['b'.repeat(64), bundle({ price_usd: read('$1.300', 'level') }, 'other')], // far off: a large flag
      ['c'.repeat(64), bundle({ price_usd: read('$1.010', 'level') }, 'testsrc')], // detected as another source
    ]);
    const r = await calibrateRun(rows, bundles, getter(m));
    expect(r.observations.map((o) => o.source)).toEqual(['testsrc', 'other', 'third']);
    expect(r.sourceMismatches).toEqual([{ capture_id: 'd-03', manifest: 'third', detected: 'testsrc' }]);
    expect(r.global.level).toBeGreaterThan(20);
    const b = writeBlockers(r);
    expect(b.some((x) => x.includes('other level') && x.includes('--drop other:level'))).toBe(true);
    expect(b.some((x) => x.includes('d-03: manifest says third'))).toBe(true);

    const dropped = await calibrateRun(rows.slice(0, 2), bundles, getter(m), { drop: ['other:level'] });
    expect(dropped.global.level).toBe(1.0);
    expect(dropped.perSource.other![0]).toMatchObject({ large: true, dropped: true });
    expect(writeBlockers(dropped)).toEqual([]);
    expect(writeBlockers(await calibrateRun(rows.slice(0, 1), bundles, getter(m), { drop: ['testsrc:level'] }))).toEqual(['--drop testsrc:level: not a flagged pair']);
    await expect(calibrateRun(rows, bundles, getter(m), { drop: ['other'] })).rejects.toThrow(/source:field/);
  });

  it('blocks writing with no observation, or with skips for missing candles unless allowed', async () => {
    expect(writeBlockers(await calibrateRun([], new Map(), getter(candles())))).toEqual(['no observation: nothing was calibrated']);
    const r = await calibrateRun([row('d-01', 'a'.repeat(64))], new Map([['a'.repeat(64), bundle({ price_usd: read('$1.020', 'level'), change_h1: read('+1.0%', 'change') })]]), getter(candles()));
    expect(writeBlockers(r)[0]).toContain('1 observations skipped for missing candles (d-01)');
    expect(writeBlockers(r, { allowSkips: true })).toEqual([]);
  });

  it('method.json: only the tolerances change, every other byte kept; no rewrite when equal; the table lists every observation', async () => {
    const text = readFileSync(METHOD_CONFIG_PATH, 'utf8');
    const cfg = JSON.parse(text) as Record<string, unknown> & { epsilon_level: number; tau_pp: Record<string, number> };
    const same = { level: cfg.epsilon_level * 100, m5: cfg.tau_pp.m5!, h1: cfg.tau_pp.h1!, h6: cfg.tau_pp.h6!, h24: cfg.tau_pp.h24! };
    expect(applyToConfigText(text, same)).toBeNull();
    const next = applyToConfigText(text, { level: 3.6, m5: 2.4, h1: 1.5, h6: 2.0, h24: 2.0 })!;
    expect(JSON.parse(next)).toEqual({ ...cfg, epsilon_level: 0.036, tau_pp: { m5: 2.4, h1: 1.5, h6: 2.0, h24: 2.0 } });
    expect(next.split('\n').length).toBe(text.split('\n').length);
    expect(next).toContain('"tau_pp": { "m5": 2.4, "h1": 1.5, "h6": 2.0, "h24": 2.0 }');
    expect(() => applyToConfigText('{}', same)).toThrow();

    const r = await calibrateRun([row('d-01', 'a'.repeat(64))], new Map([['a'.repeat(64), bundle({ price_usd: read('$1.050', 'level') })]]), getter(candles()));
    const t = renderTable(r, 'benchmark/results/dev/X');
    expect(t).toContain('benchmark/results/dev/X');
    expect(t).toContain('| testsrc | level | 1 | 2.81 | 3.60 | 3.60 | 1.00 | large |');
    expect(t).toContain('ε = 3.60%');
    expect(t).toMatch(/\| d-01 \| testsrc \| level \| 1\.04950 … 1\.05100 \| 1\.00000 … 1\.02000 \| 0\.00 \| 0\.00 \| 2\.81 \| 2\.81 \|/);
  });

  it('property: with the tolerances written, every observed true minute survives the day, hour and minute stages of the engine', async () => {
    const base = loadMethodConfig().config;
    const price = fc.double({ min: 0.01, max: 100, noNaN: true });
    const cnd = fc.tuple(price, fc.double({ min: 0, max: 0.3, noNaN: true })).map(([l, sp]) => [l, l * (1 + sp)] as const);
    await fc.assert(
      fc.asyncProperty(
        fc.array(cnd, { minLength: 9, maxLength: 9 }),
        fc.constantFrom<Horizon | 'level'>('level', 'm5', 'h1', 'h6', 'h24'),
        fc.double({ min: -50, max: 200, noNaN: true }),
        price,
        async (cs, field, chg, lvl) => {
          // Random candles at every unit the engine reads (no containment between periods assumed).
          const m = new Map<string, Candle>();
          const lag = field === 'level' ? 0 : LAG_SECONDS[field];
          const units: Array<[number, number]> = [];
          for (const p of [60, 3600, 86400]) {
            const u = Math.floor(S / p) * p;
            units.push([p, u]);
            for (let t = Math.floor((u - lag) / p) * p; t <= Math.floor((u + p - 1 - lag) / p) * p; t += p) units.push([p, t]);
          }
          units.forEach(([p, t], i) => {
            const [l, h] = cs[i % cs.length]!;
            m.set(`${p}:${t}`, k(l, h, t));
          });
          const printed = field === 'level' ? read(`$${lvl.toFixed(2)}`, 'level') : read(`${chg >= 0 ? '+' : ''}${chg.toFixed(1)}%`, 'change');
          const key = field === 'level' ? 'price_usd' : `change_${field}`;
          const r = await calibrateRun([row('d-01', 'a'.repeat(64))], new Map([['a'.repeat(64), bundle({ [key]: printed })]]), getter(m));
          if (r.observations.length === 0) return; // a non-positive lag range: no observation
          const g = r.global;
          const cfg = { ...base, epsilon_level: epsilonOf(g.level), tau_pp: { m5: g.m5, h1: g.h1, h6: g.h6, h24: g.h24 } };
          const cons: Constraints = field === 'level' ? { level: printed.interval as unknown as Interval, changes: {} } : { changes: { [field]: printed.interval as unknown as Interval } };
          for (const p of [60, 3600, 86400]) {
            const byT = new Map([...m].filter(([kk]) => kk.startsWith(`${p}:`)).map(([, c]) => [c.t, c]));
            expect(unitFeasible(byT, p, Math.floor(S / p) * p, widen(cons, cfg)).ok, `${field} at period ${p}`).toBe(true);
          }
        },
      ),
      { numRuns: 300 },
    );
  });
});
