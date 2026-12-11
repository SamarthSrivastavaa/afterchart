/**
 * Builder decision, Dec 10: stage 0 (day-candle feasibility) runs on up to 30 candidates and
 * only pools that pass it count toward the cap of 5. This proves on real data that stage 0
 * never rules out the true pool: for every in-scope dev capture (Solana, not excluded), the
 * constraints parsed from its recorded OCR are checked against its true pool's recorded day
 * candles (scripts/record-stage0.ts, through coingecko.ts), and T*'s day must be feasible at
 * doubled tolerances. Dev data only, so this is in-sample evidence, not a benchmark. It checks
 * the day-feasibility function on each capture's parsed numbers; on dev, the full pipeline mostly
 * stops earlier (no_ticker), so this is not a claim about end-to-end runs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseManifest, tStarSeconds } from '../../benchmark/runner/manifest.ts';
import { constraintsFrom } from '../src/check.ts';
import type { Candle } from '../src/coingecko.ts';
import { loadMethodConfig } from '../src/config.ts';
import { feasibleDays, widen } from '../src/match.ts';
import { detectSource, SPECS } from '../src/sources/index.ts';
import { makeParser } from '../src/sources/parser.ts';
import { loadFixtures } from './fixture-check.ts';

interface Recorded {
  capture_id: string;
  file_name: string;
  t_star_utc: string;
  pool: string;
  token: string;
  day: Candle[];
}
const recorded = JSON.parse(readFileSync(new URL('./fixtures/stage0/dev-days.json', import.meta.url), 'utf8')) as { captures: Recorded[] };
const manifest = parseManifest(readFileSync(new URL('../../benchmark/dev/manifest.csv', import.meta.url), 'utf8'));
const fixtures = new Map(loadFixtures(new URL('./fixtures/ocr', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')).map((f) => [f.name, f]));
const cfg = loadMethodConfig().config;
const parsers = SPECS.map(makeParser);

describe('stage 0 never rules out the true pool on the dev captures', () => {
  it('covers every in-scope dev capture with OCR fixtures', () => {
    const inScope = manifest.filter((r) => r.network === 'solana' && !r.notes.startsWith('excluded:') && fixtures.has(r.file_name));
    expect(recorded.captures.map((c) => c.capture_id).sort()).toEqual(inScope.map((r) => r.capture_id).sort());
    expect(recorded.captures.length).toBeGreaterThanOrEqual(15);
    // Not vacuous: captures whose day check has content (source detected, day candles recorded,
    // at least two constraints). 15 on Dec 10, of which 14 meet min_constraints.
    const checked = recorded.captures.filter((c) => {
      const fx = fixtures.get(c.file_name)!;
      const parser = detectSource(fx.pass1, parsers);
      return parser && c.day.length > 0 && constraintsFrom(parser.parse(fx.pass1, fx.pass2)).usable >= 2;
    });
    expect(checked.length).toBeGreaterThanOrEqual(15);
    expect(checked.filter((c) => {
      const fx = fixtures.get(c.file_name)!;
      return constraintsFrom(detectSource(fx.pass1, parsers)!.parse(fx.pass1, fx.pass2)).usable >= cfg.min_constraints;
    }).length).toBeGreaterThanOrEqual(14);
  });

  for (const cap of recorded.captures) {
    it(`${cap.capture_id}: the true pool passes stage 0`, () => {
      const row = manifest.find((r) => r.capture_id === cap.capture_id)!;
      expect(cap.pool).toBe(row.pool_address);
      const fx = fixtures.get(cap.file_name)!;
      const parser = detectSource(fx.pass1, parsers);
      // A capture whose source is not detected never reaches stage 0; there is nothing to prove.
      if (!parser) return;
      const { constraints } = constraintsFrom(parser.parse(fx.pass1, fx.pass2));
      const days = new Map(cap.day.map((c) => [c.t, c]));
      // No record at all: the pool is kept (it counts toward the 5) rather than ruled out.
      if (days.size === 0) return;
      const tStarDay = Math.floor(tStarSeconds(row) / 86_400) * 86_400;
      const v = feasibleDays(days, widen(constraints, cfg, 1), widen(constraints, cfg, cfg.near_miss_tolerance_factor));
      expect(v.doubled).toContain(tStarDay); // what stage 0 needs to keep the pool
      expect(v.normal).toContain(tStarDay); // also holds on dev at the configured tolerances
    });
  }
});
