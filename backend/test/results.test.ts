import { describe, expect, it } from 'vitest';
import { MANIFEST_COLUMNS, parseManifest, tStarSeconds } from '../../benchmark/runner/manifest.ts';
import { join } from 'node:path';
import { AGE_NO_BUNDLE, AGE_UNKNOWN, ageBucket, cell, commitmentLines, MANDATORY, outputDir, poolAges, poolCreatedAtFromBundle, resultsMarkdown, type ResultsMeta } from '../../benchmark/runner/results.ts';
import { score, transformsCsv, type RunResult } from '../../benchmark/runner/score.ts';

// Synthetic manifest and results only (never test material).
const T = '2026-12-10T16:45:30Z';
const header = MANIFEST_COLUMNS.join(',');
const line = (id: string, sha: string, source: string, session: string, category = 'fresh', notes = '') =>
  `${id},${id}.png,${sha},${T},${source},solana,POOL,TOK,${session},0.3,test,${category},${notes}`;
const rows = parseManifest(
  `${header}\n${[
    line('S1-01', 'a1', 'srcA', 'S1'),
    line('S1-02', 'a2', 'srcA', 'S1'),
    line('S1-03', 'a3', 'srcA', 'S1'),
    line('S2-01', 'b1', 'srcB', 'S2', 'gallery'),
    line('S2-02', 'b2', 'srcB', 'S2'),
    line('S2-03', 'b3', 'srcB', 'S2', 'fresh', 'excluded: token unclear'),
    line('S2-04', 'b4', 'srcB', 'S2'),
    line('S2-05', 'b5', 'srcB', 'S2'),
  ].join('\n')}\n`,
);
const win = (start: string, end: string, pools = ['POOL']) => ({ start, end, token: 'TOK', pools });
const res = (sha: string, over: Partial<RunResult>): RunResult => ({
  original_sha256: sha,
  sent_sha256: `s-${sha}`,
  sent_name: 'x.png',
  state: 'DATED',
  reason: null,
  windows: [],
  source: null,
  error: null,
  server_ms: 1000,
  client_ms: 1500,
  calls: 12,
  cached: false,
  check_id: `c-${sha}`,
  bundle_hash: 'h',
  method_version: 'method-v1.0.0+abc',
  ...over,
});
const results: RunResult[] = [
  res('a1', { windows: [win('2026-12-10T16:44:00Z', '2026-12-10T16:46:00Z')] }), // DATED, correct
  res('a2', { windows: [win('2026-12-10T10:00:00Z', '2026-12-10T10:05:00Z', ['OTHER', 'P2'])], server_ms: 9000, calls: 60 }), // CW, wrong pool, two pools
  res('a3', { windows: [win('2026-12-10T16:43:00Z', '2026-12-10T16:44:00Z')] }), // correct only with the 120 s display lag
  res('b1', { state: 'CANT_DATE', reason: 'no_match' }),
  res('b2', { state: 'SEVERAL', windows: [win('2026-12-10T10:00:00Z', '2026-12-10T10:01:00Z'), win('2026-12-10T16:45:00Z', '2026-12-10T16:45:00Z')] }),
  res('b4', { state: null, error: 'timeout', server_ms: null, calls: null, check_id: null, bundle_hash: null }),
  // SEVERAL: a window correct only with the display lag, so SEVERAL-missing under L = 0
  res('b5', { state: 'SEVERAL', windows: [win('2026-12-10T10:00:00Z', '2026-12-10T10:01:00Z', ['POOL', 'P2']), win('2026-12-10T16:43:00Z', '2026-12-10T16:44:00Z')] }),
  res('t1', { windows: [win('2026-12-10T16:45:00Z', '2026-12-10T16:45:00Z')], server_ms: 700 }), // a Telegram copy of a1
  res('t2', { windows: [win('2026-12-10T09:00:00Z', '2026-12-10T09:01:00Z')], server_ms: 800 }), // a crop of a1: CW
];
const links = [
  { sha256: 't1', original_sha256: 'a1', kind: 'telegram' },
  { sha256: 't2', original_sha256: 'a1', kind: 'crop' },
];
const report = score(results, rows, tStarSeconds, 120, links, 60);
const tS = Date.parse(T) / 1000;
const meta: ResultsMeta = {
  rows,
  tStar: new Map(report.cases.map((c) => [c.capture_id, Date.parse(c.t_star_utc) / 1000])),
  poolCreatedAt: new Map([
    ['S1-01', tS - 3600],
    ['S1-02', tS - 10 * 86_400],
    ['S1-03', tS + 60],
    ['S2-01', null],
  ]),
  bundlesFound: 4,
  methodVersions: ['method-v1.0.0+abc'],
  api: 'https://api.example',
  performanceDoc: false,
  rescoreOf: null,
  scorerCommit: 'abc123',
  commitments: ['- Manifest: SHA-256 x matches the commitment.'],
};
const md = resultsMarkdown(report, meta);
const section = (h: string) => {
  const end = md.indexOf('\n## ', md.indexOf(h) + 1);
  return md.slice(md.indexOf(h), end < 0 ? undefined : end);
};
/** Unescaped `|` separators in a Markdown table row. */
const columns = (row: string) => row.replace(/\\\|/g, '').split('|').length - 2;

describe('RESULTS.md (D6 publication order)', () => {
  it('opens with "Confidently wrong: X of N." and keeps the D6 section order', () => {
    expect(md.split('\n')[0]).toBe('**Confidently wrong: 1 of 7.**');
    expect(md).not.toContain('Method versions differ');
    expect(md).not.toContain('Re-score');
    expect(md).toContain('scorer abc123');
    const order = ['## Total and exclusions', '## Correct outcomes', "## Abstentions (CAN'T DATE)", '## Several-moments outcomes', '## Window widths (DATED)', '## Per source', '## Latency', '## Dataset composition', '## Transform tables', '## Limitations', '## Deviations', '## Failed screenshots'];
    const at = order.map((h) => md.indexOf(h));
    expect(at.every((i) => i > 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
  });

  it('the numbers come from the scored report, with the strict (L = 0) variants beside them', () => {
    expect(md).toContain('- N = 7 screenshots scored.');
    expect(md).toContain('Excluded before the run: 1: S2-03 (token unclear).');
    expect(md).toMatch(/Confidently wrong rate: 14\.3% \(Wilson 95% [^)]+\); strict: 2 of 7, 28\.6%/);
    expect(md).toContain('- Correctly dated: 2 of 7 (28.6%); strict 1 of 7');
    expect(md).toContain('Accuracy among answers (DATED-correct / all DATED): 66.7% (2 of 3;');
    expect(md).toContain('strict 33.3% (1 of 3;');
    expect(md).toContain('Errors (crash or timeout), reported apart: 1 of 7');
    expect(md).toContain('| `no_match` | 1 |');
    expect(md).toContain('SEVERAL MOMENTS: 2 of 7 (28.6%); one listed window correct in 2, none correct in 0');
    expect(md).toContain('Strict: correct in 1, none correct in 1.'); // b2's end minute includes 16:45:30; b5 needs the lag
    expect(md).toMatch(/\| srcA \| 3 \| 1 \(33\.3%;/); // confidently wrong per source
    expect(md).toMatch(/\| srcB \| 4 \| 0 \(0\.0%;/);
    expect(md).toContain('maximum'); // fewer than 20 DATED: the maximum, not p90/p95
    expect(md).toMatch(/- srcA: median/);
    expect(md).toContain("- srcB: no DATED results.");
  });

  it('pool identification, latency, calls and integrity', () => {
    expect(md).toContain('the true one in 4 of 5 results naming a pool (80.0%)');
    expect(md).toContain('slowest 9000 ms (S1-02)');
    expect(md).toContain('1 without a server time');
    expect(md).toContain('max 60; 1 at the 60-call cap');
    expect(md).toContain('Integrity: 0 window violations, 0 cached results, 0 unmatched results, 0 duplicates.');
    expect(md).toContain('- Commitments (Dec 12):\n  - Manifest: SHA-256 x matches the commitment.');
    expect(md).toContain('[BUILDER: device times');
    expect(resultsMarkdown(report, { ...meta, performanceDoc: true })).toContain('`docs/performance.md` (T45)');
  });

  it('failed screenshots are listed one by one, the strict-only ones and derived copies apart', () => {
    const f = section('## Failed screenshots');
    const rowOf = (id: string, from = f) => from.split('\n').find((l) => l.startsWith(`| ${id} |`))!;
    expect(rowOf('S1-02')).toMatch(/^\| S1-02 \| `S1-02\.png` \| CW \| DATED \|.*OTHER\\\|P2/);
    expect(columns(rowOf('S1-02'))).toBe(7); // a two-pool window stays in one cell
    expect(rowOf('S2-04')).toMatch(/\| S2-04 \| `S2-04\.png` \| ERROR \| — \| — \| 2026-12-10T16:45:30.*timeout/);
    const strict = f.slice(f.indexOf('Failing only under the strict'), f.indexOf('Derived copies'));
    expect(strict).toContain('| S1-03 | `S1-03.png` | CW (strict; DATED-correct at L = 120 s) |');
    expect(strict).toContain('| S2-05 | `S2-05.png` | SEVERAL-missing (strict; SEVERAL-containing at L = 120 s) |');
    expect(columns(rowOf('S2-05', strict))).toBe(7);
    expect(f.slice(0, f.indexOf('Failing only'))).not.toMatch(/S1-01|S1-03|S2-01|S2-05/); // correct, abstained, or strict-only
    const crop = f.slice(f.indexOf('Derived copies, crop:'), f.indexOf('Derived copies, crop, failing'));
    expect(crop).toMatch(/\| S1-01 \| `S1-01\.png` \| crop \| `t2…` \| CW \|/);
    expect(f.slice(f.indexOf('Derived copies, telegram:'))).not.toContain('| S1-01 |');
  });

  it('table cells escape pipes and line breaks', () => {
    expect(cell('a|b\nc')).toBe('a\\|b c');
  });

  it('dataset composition by source, category, session and pool age; transforms apart from N', () => {
    expect(md).toContain('| srcA | 3 |');
    expect(md).toContain('| gallery | 1 |');
    expect(md).toContain('| S2 | 4 |');
    expect(md).toContain('| under 1 day | 1 |');
    expect(md).toContain('| 7–30 days | 1 |');
    expect(md).toContain('| created after T* (check the manifest) | 1 |');
    expect(md).toContain(`| ${AGE_UNKNOWN} | 1 |`);
    expect(md).toContain(`| ${AGE_NO_BUNDLE} | 3 |`);
    expect(md).toContain('evidence found for 4 of 7 checks');
    expect(md).toContain('the search did not return the true pool');
    expect(md).toContain("this is the pool's age");
    const t = section('## Transform tables');
    expect(t).toMatch(/\| telegram \| 1 \|/);
    expect(t).toMatch(/\| crop \| 1 \| 1 \(100\.0%;/);
    expect(t).toContain('- **crop:**');
    expect(t).toMatch(/\*\*crop:\*\*.*pool identification 1 of 1 \(100\.0%\); server time median 800 ms/);
    expect(t).toMatch(/\*\*telegram:\*\*.*server time median 700 ms/);
  });

  it('flags results from more than one method version, or none', () => {
    const mixed = resultsMarkdown(report, { ...meta, methodVersions: ['method-v1.0.0+abc', 'method-v1.0.0+def'] });
    expect(mixed).toContain('**Method versions differ across results: method-v1.0.0+abc, method-v1.0.0+def.**');
    const none = resultsMarkdown(report, { ...meta, methodVersions: [] });
    expect(none).toContain('**No result records a method version.**');
    expect(none).not.toContain('differ');
  });

  it('a re-score says so and points at the published original', () => {
    const re = resultsMarkdown(report, { ...meta, rescoreOf: '..' });
    expect(re.split('\n')[2]).toMatch(/^\*\*Re-score\*\* of the results in `\.\.` .*scorer at abc123\. \[BUILDER:/);
  });

  it('test-set outputs never overwrite: any published file sends the scoring to a rescore folder', () => {
    const out = join('r', 'results');
    const none = () => false;
    expect(outputDir(out, 'test', none, 'STAMP')).toEqual({ dir: out, rescoreOf: null });
    for (const f of ['RESULTS.md', 'results.csv', 'report.json']) {
      expect(outputDir(out, 'test', (p) => p === join(out, f), 'STAMP')).toEqual({ dir: join(out, 'rescore-STAMP'), rescoreOf: out });
    }
    expect(outputDir(out, 'dev', () => true, 'STAMP')).toEqual({ dir: out, rescoreOf: null }); // dev folders are new per run
  });

  it('pool ages from saved bundles, read by the lower-case image hash; no bundle and no time kept apart', () => {
    const read: string[] = [];
    const bundles: Record<string, unknown> = {
      a1: { candidates: { candidates: [{ pool: 'POOL', createdAt: '2026-12-01T00:00:00Z' }] } },
      a2: { candidates: null },
    };
    const upper = rows.map((r) => ({ ...r, sha256: r.sha256.toUpperCase() }));
    const { ages, found } = poolAges(upper, new Set(['S1-01', 'S1-02', 'S1-03']), (sha) => {
      read.push(sha);
      return bundles[sha];
    });
    expect(read).toEqual(['a1', 'a2', 'a3']); // only scored cases, lower-case
    expect(found).toBe(2);
    expect(ages.get('S1-01')).toBe(Date.parse('2026-12-01T00:00:00Z') / 1000);
    expect(ages.get('S1-02')).toBeNull();
    expect(ages.has('S1-03')).toBe(true);
    expect(ages.get('S1-03')).toBeUndefined();
    expect(ageBucket(ages.get('S1-03'), tS)).toBe(AGE_NO_BUNDLE);
  });

  it('commitments: the manifest hash and the image hashes against the Dec 12 files', () => {
    const h = (c: string) => c.repeat(64);
    const ok = commitmentLines({ testHashes: `${h('a')}  one.png\n${h('b')}  two.png\n`, manifestHash: `${h('c')}  manifest.csv\n`, manifestSha256: h('c'), imageShas: [h('A'), h('b')] });
    expect(ok[0]).toBe(`- Manifest: SHA-256 ${h('c')} matches the commitment.`);
    expect(ok[1]).toContain('all 2 manifest image hashes are in the commitment');
    expect(ok[2]).toContain('[BUILDER:');
    const bad = commitmentLines({ testHashes: `${h('a')}\n${h('b')}\n`, manifestHash: h('d'), manifestSha256: h('c'), imageShas: [h('a'), h('e')] });
    expect(bad[0]).toContain('does not match the commitment');
    expect(bad[1]).toBe(`- Images: **1 not in the commitment (${h('e')}); 1 committed but not in the manifest (${h('b')}).**`);
    const missing = commitmentLines({ testHashes: null, manifestHash: null, manifestSha256: h('c'), imageShas: [] });
    expect(missing[0]).toContain('no `benchmark/manifest_hash.txt` commitment found');
    expect(missing[1]).toContain('no `benchmark/test_hashes.txt` commitment found');
  });

  it('derived copies are published one row each', () => {
    const csv = transformsCsv(report).trim().split('\n');
    expect(csv[0]!.startsWith('kind,copy_sha256,capture_id,')).toBe(true);
    expect(csv.slice(1).map((l) => l.split(',').slice(0, 3).join(','))).toEqual(['crop,t2,S1-01', 'telegram,t1,S1-01']);
    expect(csv[1]).toContain(',CW,');
  });

  it('the mandatory sentence with N; limitations and deviations left to the builder, never written by the tool', () => {
    expect(md).toContain(MANDATORY.replace('N screenshots', '7 screenshots'));
    expect(md).toContain('[BUILDER: further limitations');
    expect(md).toContain('[BUILDER: every deviation from benchmark/PROTOCOL.md');
    expect(md).not.toMatch(/\b(fake|scam|rug|larp)/i);
  });

  it('pool age buckets', () => {
    expect(ageBucket(null, 0)).toBe(AGE_UNKNOWN);
    expect(ageBucket(0, Number.NaN)).toBe('unknown (no T*)');
    expect(ageBucket(100, 50)).toBe('created after T* (check the manifest)');
    expect(ageBucket(0, 86_399)).toBe('under 1 day');
    expect(ageBucket(0, 86_400)).toBe('1–7 days');
    expect(ageBucket(0, 30 * 86_400)).toBe('30 days or more');
  });

  it("pool creation time from a check's bundle: kept or rejected candidates, else null", () => {
    const at = '2026-12-01T00:00:00Z';
    const s = Date.parse(at) / 1000;
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [{ pool: 'POOL', createdAt: at }], rejected: [] } }, 'POOL')).toBe(s);
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [], rejected: [{ pool: 'POOL', createdAt: at, reason: 'symbol_mismatch' }] } }, 'POOL')).toBe(s);
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [{ pool: 'OTHER', createdAt: at }] } }, 'POOL')).toBeNull();
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [{ pool: 'POOL', createdAt: null }] } }, 'POOL')).toBeNull();
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [{ pool: 'POOL', createdAt: 'not a date' }] } }, 'POOL')).toBeNull();
    expect(poolCreatedAtFromBundle({ candidates: null }, 'POOL')).toBeNull();
    expect(poolCreatedAtFromBundle(null, 'POOL')).toBeNull();
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [{ pool: '0xabc1', createdAt: at }] } }, '0xAbC1')).toBe(s); // EVM: case-insensitive
    expect(poolCreatedAtFromBundle({ candidates: { candidates: [{ pool: 'abc1', createdAt: at }] } }, 'AbC1')).toBeNull(); // base58: exact
  });
});
