import { describe, expect, it } from 'vitest';
import { dryrunCsv, dryrunMarkdown, dryrunName, firstDevCaptures, IN_SAMPLE } from '../../benchmark/runner/dryrun.ts';
import { gates, validityProblems } from '../../benchmark/runner/gates.ts';
import type { ManifestRow } from '../../benchmark/runner/manifest.ts';
import { casesCsv, score, type RunResult } from '../../benchmark/runner/score.ts';

const T = Date.UTC(2026, 11, 9, 10, 0, 0) / 1000;
const iso = (s: number) => new Date(s * 1000).toISOString().replace('.000', '');

function row(i: number, source: string): ManifestRow {
  return {
    capture_id: `d-${String(i).padStart(2, '0')}`,
    file_name: `f${i}.png`,
    sha256: i.toString(16).padStart(64, '0'),
    t_star_utc: iso(T),
    source,
    network: 'solana',
    pool_address: 'POOL',
    token_address: 'TOK',
    session_id: '2026-12-09-S1',
    clock_offset_s: '0',
    set: 'dev',
    category: 'fresh',
    notes: '',
  };
}

function result(r: ManifestRow, o: { state: RunResult['state']; calls: number | null; ms?: number; pool?: string; at?: number }): RunResult {
  const at = o.at ?? T;
  return {
    original_sha256: r.sha256,
    sent_sha256: r.sha256,
    sent_name: 'x.png',
    state: o.state,
    reason: o.state === 'CANT_DATE' ? 'no_match' : null,
    windows: o.state === 'DATED' ? [{ start: iso(at - 60), end: iso(at), token: 'TOK', pools: [o.pool ?? 'POOL'] }] : [],
    source: r.source,
    error: null,
    server_ms: o.ms ?? 5000,
    client_ms: 6000,
    calls: o.calls,
    cached: false,
    check_id: 'c',
    bundle_hash: 'h',
    method_version: 'm',
  };
}

const run = (rows: ManifestRow[], results: RunResult[]) => score(results, rows, (r) => Date.parse(r.t_star_utc) / 1000, 120, []);

describe('calls per check in the scorer', () => {
  it('median, p95, max, checks at the cap, and the per-case column', () => {
    const rows = [1, 2, 3, 4].map((i) => row(i, 'a'));
    const rep = run(rows, [result(rows[0]!, { state: 'DATED', calls: 20 }), result(rows[1]!, { state: 'CANT_DATE', calls: 60 }), result(rows[2]!, { state: 'CANT_DATE', calls: 30 }), result(rows[3]!, { state: null, calls: null })]);
    expect(rep.calls_per_check).toEqual({ n: 3, missing: 1, median: 30, p95: 60, max: 60, at_cap: 1, cap: 60 });
    expect(casesCsv(rep.cases).split('\n')[0]!.endsWith(',calls')).toBe(true);
    expect(casesCsv(rep.cases).split('\n')[1]!.endsWith(',20')).toBe(true);
  });
});

describe('gate thresholds (PLAN G1 part 2, G2)', () => {
  const OK = { methodVersions: ['m'], liveVersion: 'm' };
  const find = (rep: ReturnType<typeof run>, gate: string, ctx = OK) => gates(rep, ctx).find((g) => g.gate === gate)!;
  const twenty = (source: string, state: (i: number) => RunResult['state'], calls: (i: number) => number | null, wrongPool?: (i: number) => boolean, ms = 5000) => {
    const rows = Array.from({ length: 20 }, (_, i) => row(i + 1, source));
    return run(rows, rows.map((r, i) => result(r, { state: state(i), calls: calls(i), pool: wrongPool?.(i) ? 'OTHER' : 'POOL', ms })));
  };

  it('G1 part 2: median ≤ 40 and at most 2 of 20 at the cap', () => {
    expect(find(twenty('a', () => 'DATED', (i) => (i < 2 ? 60 : 40)), 'G1 part 2').verdict).toBe('PASS');
    expect(find(twenty('a', () => 'DATED', (i) => (i < 3 ? 60 : 30)), 'G1 part 2').verdict).toBe('FAIL');
    expect(find(twenty('a', () => 'DATED', () => 41), 'G1 part 2').verdict).toBe('FAIL');
  });

  it('G1 part 2: a check without a call count (error, timeout) counts as at the cap', () => {
    // 15 checks at 30 calls and 5 with no count: 5 of 20 at the cap, not "0 of 15".
    const g = find(twenty('a', (i) => (i < 15 ? 'DATED' : null), (i) => (i < 15 ? 30 : null)), 'G1 part 2');
    expect(g.verdict).toBe('FAIL');
    expect(g.detail).toContain('5 of 20 at the 60-call cap');
    expect(find(twenty('a', (i) => (i < 18 ? 'DATED' : null), (i) => (i < 18 ? 30 : null)), 'G1 part 2').verdict).toBe('PASS');
  });

  it('G2: KEEP at 0 CW and ≥ 50% correct DATED; NARROW at 25–49%; CUT on any CW or below 25%; NOT PASSED under 8', () => {
    expect(find(twenty('a', (i) => (i < 10 ? 'DATED' : 'CANT_DATE'), () => 20), 'G2 a').verdict).toBe('KEEP');
    expect(find(twenty('a', (i) => (i < 5 ? 'DATED' : 'CANT_DATE'), () => 20), 'G2 a').verdict).toBe('NARROW');
    expect(find(twenty('a', (i) => (i < 4 ? 'DATED' : 'CANT_DATE'), () => 20), 'G2 a').verdict).toBe('CUT');
    const cw = find(twenty('a', (i) => (i < 15 ? 'DATED' : 'CANT_DATE'), () => 20, (i) => i === 0), 'G2 a');
    expect(cw.verdict).toBe('CUT');
    expect(cw.detail).toContain('fixable parser bug');
    const rows = Array.from({ length: 7 }, (_, i) => row(i + 1, 'b'));
    expect(find(run(rows, rows.map((r) => result(r, { state: 'DATED', calls: 10 }))), 'G2 b')).toMatchObject({ verdict: 'NOT PASSED' });
  });

  it('G2: a small source with a confidently wrong result is CUT, not "too few"', () => {
    const rows = Array.from({ length: 5 }, (_, i) => row(i + 1, 'b'));
    const rep = run(rows, rows.map((r, i) => result(r, { state: 'DATED', calls: 10, pool: i === 0 ? 'OTHER' : 'POOL' })));
    expect(find(rep, 'G2 b').verdict).toBe('CUT');
  });

  it('G2: a source over the 25 s server p95 fails even when accurate; so does the overall p95', () => {
    const g = find(twenty('a', () => 'DATED', () => 20, undefined, 26_000), 'G2 a');
    expect(g.verdict).toBe('FAIL');
    expect(g.detail).toContain('EXCEEDED');
    // 17 fast captures of one source and 3 slow ones of a source too small to pass: the overall line fails.
    const fast = Array.from({ length: 17 }, (_, i) => row(i + 1, 'c'));
    const slow = Array.from({ length: 3 }, (_, i) => row(i + 30, 'd'));
    const rep = run([...fast, ...slow], [...fast.map((r) => result(r, { state: 'DATED', calls: 10, ms: 5000 })), ...slow.map((r) => result(r, { state: 'DATED', calls: 10, ms: 40_000 }))]);
    expect(find(rep, 'G2 c').verdict).toBe('KEEP');
    expect(find(rep, 'G2 latency, all captures').verdict).toBe('FAIL');
    expect(find(twenty('a', () => 'DATED', () => 20), 'G2 latency, all captures').verdict).toBe('PASS');
  });

  it('dry-run validity: cached results, several versions, or not the live version make the run INVALID', () => {
    const fresh = twenty('a', () => 'DATED', () => 20);
    expect(validityProblems(fresh, OK)).toEqual([]);
    expect(find(fresh, 'Dry-run validity').verdict).toBe('PASS');
    const rows = Array.from({ length: 3 }, (_, i) => row(i + 1, 'a'));
    const cached = run(rows, rows.map((r) => ({ ...result(r, { state: 'DATED', calls: 20, ms: 3 }), cached: true })));
    expect(find(cached, 'Dry-run validity').verdict).toBe('INVALID');
    expect(validityProblems(fresh, { methodVersions: ['m', 'n'], liveVersion: 'm' })[0]).toContain('2 method versions');
    expect(validityProblems(fresh, { methodVersions: ['old'], liveVersion: 'new' })[0]).toContain('the backend now runs new');
    expect(validityProblems(fresh, { methodVersions: ['m'], liveVersion: null })[0]).toContain('/health');
  });
});

describe('dry run (T16): selection, file name, labelled outputs', () => {
  const at = (r: ManifestRow, s: number, id?: string): ManifestRow => ({ ...r, t_star_utc: iso(T + s), capture_id: id ?? r.capture_id });

  it('the first N dev captures by corrected T*, then capture_id, exclusions skipped', () => {
    const rows = [at(row(1, 'a'), 300), at(row(2, 'a'), 0, 'd-b'), at(row(3, 'a'), 0, 'd-a'), { ...at(row(4, 'a'), -100), notes: 'excluded: cropped by mistake' }, at(row(5, 'a'), 200)];
    expect(firstDevCaptures(rows, 3).map((r) => r.capture_id)).toEqual(['d-a', 'd-b', 'd-05']);
    expect(firstDevCaptures(rows, 10)).toHaveLength(4);
    expect(() => firstDevCaptures([{ ...row(1, 'a'), set: 'test' }], 1)).toThrow();
    expect(() => firstDevCaptures(rows, 0)).toThrow();
  });

  it('dated in IST, labelled in-sample in the CSV itself, every D5 section in the report', () => {
    expect(dryrunName(Date.UTC(2026, 11, 9, 19, 0))).toBe('dryrun-2026-12-10'); // 00:30 IST
    const rep = twenty('a', (i) => (i < 12 ? 'DATED' : 'CANT_DATE'), () => 20);
    const csv = dryrunCsv(rep).trimEnd().split('\n');
    expect(csv[0]!.startsWith('sample,capture_id,')).toBe(true);
    expect(csv.slice(1).every((l) => l.startsWith(`"${IN_SAMPLE}",`))).toBe(true);
    const md = dryrunMarkdown(rep, { methodVersions: ['m'], liveVersion: 'm', name: 'dryrun-2026-12-10', api: 'http://x' });
    for (const s of ['in-sample', 'Dry-run validity: PASS', 'G1 part 2: PASS', 'G2 a: KEEP', 'All captures, strict (L = 0)', 'Source a (L = 120 s)', 'Source a, strict (L = 0)', 'Pool identification: 12 of 12', 'DATED width: median', 'accuracy among answers', 'Wilson 95%']) {
      expect(md, s).toContain(s);
    }
  });

  function twenty(source: string, state: (i: number) => RunResult['state'], calls: (i: number) => number) {
    const rows = Array.from({ length: 20 }, (_, i) => row(i + 1, source));
    return run(rows, rows.map((r, i) => result(r, { state: state(i), calls: calls(i) })));
  }
});
