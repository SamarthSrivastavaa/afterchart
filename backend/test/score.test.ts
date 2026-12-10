import { describe, expect, it } from 'vitest';
import { MANIFEST_COLUMNS, parseManifest, sameAddress, tStarSeconds, type ManifestRow } from '../../benchmark/runner/manifest.ts';
import { casesCsv, categorize, exclusionOf, median, metrics, score, wilson, windowCorrect, windowValid, type RunResult } from '../../benchmark/runner/score.ts';

const T = '2026-12-08T16:45:30Z';
const tStar = Date.parse(T) / 1000;
const header = MANIFEST_COLUMNS.join(',');
const manifest = (lines: string[]) => parseManifest(`${header}\n${lines.join('\n')}\n`);
const line = (id: string, sha: string, source = 'srcA', notes = '', t = T) => `${id},${id}.png,${sha},${t},${source},solana,POOL,TOK,S1,0.3,dev,fresh,${notes}`;
const row: ManifestRow = manifest([line('S1-01', 'AAA')])[0]!;
const win = (start: string, end: string, pools = ['POOL'], token = 'TOK') => ({ start, end, token, pools });
const res = (over: Partial<RunResult>): RunResult => ({
  original_sha256: 'aaa',
  sent_sha256: 'sent',
  sent_name: 'x.png',
  state: 'DATED',
  reason: null,
  windows: [],
  source: 'srcA',
  error: null,
  server_ms: 1000,
  client_ms: 1200,
  calls: 10,
  cached: false,
  check_id: 'c',
  bundle_hash: 'h',
  method_version: 'm',
  ...over,
});
const good = win('2026-12-08T16:44:00Z', '2026-12-08T16:46:00Z');
const bad = win('2026-12-08T10:00:00Z', '2026-12-08T10:05:00Z');

describe('correctness rule (PROTOCOL section 2)', () => {
  it('[a, b + 60 s) must overlap [T* − 120 s, T*], at the exact edges too', () => {
    const tm = Date.parse('2026-12-08T16:45:00Z') / 1000; // T* on a minute
    expect(windowCorrect(win('2026-12-08T16:42:00Z', '2026-12-08T16:42:00Z'), row, tm, 120)).toBe(false); // b + 60 = T* − L
    expect(windowCorrect(win('2026-12-08T16:42:00Z', '2026-12-08T16:43:00Z'), row, tm, 120)).toBe(true);
    expect(windowCorrect(win('2026-12-08T16:45:00Z', '2026-12-08T16:47:00Z'), row, tm, 120)).toBe(true); // a = T*
    expect(windowCorrect(win('2026-12-08T16:46:00Z', '2026-12-08T16:50:00Z'), row, tStar, 120)).toBe(false); // starts after T*
  });

  it('strict L = 0: the window must contain T*', () => {
    expect(windowCorrect(win('2026-12-08T16:44:00Z', '2026-12-08T16:44:00Z'), row, tStar, 0)).toBe(false);
    expect(windowCorrect(win('2026-12-08T16:44:00Z', '2026-12-08T16:45:00Z'), row, tStar, 0)).toBe(true);
  });

  it('the true pool and token must be named (Q20)', () => {
    expect(windowCorrect(win('2026-12-08T16:45:00Z', '2026-12-08T16:45:00Z', ['OTHER']), row, tStar, 120)).toBe(false);
    expect(windowCorrect(win('2026-12-08T16:45:00Z', '2026-12-08T16:45:00Z', ['OTHER', 'POOL']), row, tStar, 120)).toBe(true);
    expect(windowCorrect(win('2026-12-08T16:45:00Z', '2026-12-08T16:45:00Z', ['POOL'], 'X'), row, tStar, 120)).toBe(false);
  });

  it('windows must be minute starts with start ≤ end', () => {
    expect(windowValid(good)).toBe(true);
    expect(windowValid(win('2026-12-08T16:46:00Z', '2026-12-08T16:44:00Z'))).toBe(false);
    expect(windowValid(win('2026-12-08T16:44:30Z', '2026-12-08T16:46:00Z'))).toBe(false);
    expect(windowValid(win('nope', '2026-12-08T16:46:00Z'))).toBe(false);
  });
});

describe('categories (D5)', () => {
  it('each case falls into exactly one category', () => {
    expect(categorize(res({ windows: [good] }), row, tStar, 120)).toBe('DATED-correct');
    expect(categorize(res({ windows: [bad] }), row, tStar, 120)).toBe('CW');
    expect(categorize(res({ windows: [bad, good] }), row, tStar, 120)).toBe('CW'); // DATED must have one window
    expect(categorize(res({ windows: [win('2026-12-08T16:44:00Z', '2026-12-08T16:46:00Z', ['WRONG'])] }), row, tStar, 120)).toBe('CW');
    expect(categorize(res({ state: 'SEVERAL', windows: [bad, good] }), row, tStar, 120)).toBe('SEVERAL-containing');
    expect(categorize(res({ state: 'SEVERAL', windows: [bad] }), row, tStar, 120)).toBe('SEVERAL-missing');
    expect(categorize(res({ state: 'CANT_DATE', reason: 'no_match' }), row, tStar, 120)).toBe('CANT_DATE');
    expect(categorize(res({ state: null, error: 'http 503 ocr_unavailable' }), row, tStar, 120)).toBe('ERROR');
    expect(categorize(res({ state: 'MAYBE' as never }), row, tStar, 120)).toBe('ERROR');
    expect(categorize(res({ windows: [win('2026-12-08T16:44:30Z', '2026-12-08T16:46:00Z')] }), row, tStar, 120)).toBe('ERROR');
    expect(categorize(null, row, tStar, 120)).toBe('ERROR');
  });
});

describe('metrics', () => {
  it('Wilson 95% interval matches the textbook value', () => {
    expect(wilson(0, 40)![1]).toBeCloseTo(0.0876, 3);
    const [l2, h2] = wilson(5, 20)!;
    expect(l2).toBeCloseTo(0.1119, 3);
    expect(h2).toBeCloseTo(0.4687, 3);
    expect(wilson(0, 0)).toBeNull();
  });

  it('median is the mean of the middle two for an even count', () => {
    expect(median([1, 3])).toBe(2);
    expect(median([1, 2, 9])).toBe(2);
    expect(median([])).toBeNull();
  });

  it('rates, widths (max below 20 DATED) and reasons apart from errors', () => {
    const m = metrics([
      { category: 'DATED-correct', width: 5, reason: null, error: null },
      { category: 'DATED-correct', width: 15, reason: null, error: null },
      { category: 'CW', width: 3, reason: null, error: null },
      { category: 'CANT_DATE', width: null, reason: 'no_match', error: null },
      { category: 'ERROR', width: null, reason: null, error: 'no_result' },
    ]);
    expect(m).toMatchObject({ n: 5, cw: 1, cw_rate: 0.2, correctly_dated: 0.4, abstention_rate: 0.2, error_rate: 0.2, accuracy_among_answers: 2 / 3 });
    expect(m.median_width_minutes).toBe(5);
    expect([m.width_p90, m.width_p95, m.width_max]).toEqual([null, null, 15]);
    expect(m.reasons).toEqual({ no_match: 1 });
    expect(m.errors).toEqual({ no_result: 1 });
  });

  it('p90 and p95 with 20 or more DATED results', () => {
    const cases = Array.from({ length: 20 }, (_, i) => ({ category: 'DATED-correct' as const, width: i + 1, reason: null, error: null }));
    const m = metrics(cases);
    expect([m.width_p90, m.width_p95, m.width_max]).toEqual([18, 19, 20]);
  });
});

describe('score', () => {
  const rows = manifest([line('S1-01', 'AAA'), line('S1-02', 'BBB', 'srcB'), line('S1-03', 'CCC', 'srcA', 'excluded: file name and mtime disagree')]);

  it('N comes from the manifest: a missing result is an ERROR, shown; exclusions are listed, not counted', () => {
    const r = score([res({ original_sha256: 'aaa', windows: [good] }), res({ original_sha256: 'zzz', sent_name: 'stray.png' })], rows, tStarSeconds, 120);
    expect(r.overall.n).toBe(2);
    expect(r.overall.counts).toMatchObject({ 'DATED-correct': 1, ERROR: 1 });
    expect(r.cases.find((c) => c.capture_id === 'S1-02')).toMatchObject({ category: 'ERROR', error: 'no_result' });
    expect(r.excluded).toEqual([{ capture_id: 'S1-03', reason: 'file name and mtime disagree' }]);
    expect(r.unmatched_results).toEqual([{ sent_name: 'stray.png', original_sha256: 'zzz' }]);
    expect(r.pool_identification).toEqual({ named: 1, correct: 1, rate: 1 });
    expect(r.per_source.srcA!.n).toBe(1);
    expect(r.strict_per_source.srcB!.counts.ERROR).toBe(1);
  });

  it('strict categories, latency on server time only, cached and duplicate counts', () => {
    const r = score(
      [
        res({ original_sha256: 'aaa', windows: [win('2026-12-08T16:43:00Z', '2026-12-08T16:44:00Z')], server_ms: 800, cached: true }),
        res({ original_sha256: 'bbb', state: 'CANT_DATE', windows: [], server_ms: null, client_ms: 5000 }),
        res({ original_sha256: 'aaa' }),
      ],
      rows,
      tStarSeconds,
      120,
    );
    expect(r.cases[0]).toMatchObject({ category: 'DATED-correct', strict_category: 'CW' });
    expect(r.latency_server_ms).toMatchObject({ n: 1, missing: 1, median: 800, slowest_capture: 'S1-01' });
    expect(r.latency_client_ms.max).toBe(5000);
    expect([r.cached_results, r.duplicate_results]).toEqual([1, 1]);
  });

  it('scores derived copies against their original, by kind, outside N', () => {
    const r = score(
      [res({ original_sha256: 'aaa', windows: [good] }), res({ original_sha256: 'ttt', windows: [bad] })],
      rows,
      tStarSeconds,
      120,
      [
        { sha256: 'TTT', original_sha256: 'AAA', kind: 'telegram' },
        { sha256: 'UUU', original_sha256: 'BBB', kind: 'telegram' },
      ],
    );
    expect(r.overall.n).toBe(2);
    expect(r.transforms.telegram).toMatchObject({ missing: 1 });
    expect(r.transforms.telegram!.overall.counts).toMatchObject({ CW: 1, ERROR: 1 });
    expect(r.unmatched_results).toEqual([]);
  });

  it('refuses a manifest with duplicate hashes or a row without pool or token', () => {
    expect(() => score([], manifest([line('a', 'X'), line('b', 'x')]), tStarSeconds, 120)).toThrow(/duplicate/);
    const noPool = parseManifest(`${header}\nS1-09,f.png,DDD,${T},s,solana,,TOK,S1,0,dev,fresh,\n`);
    expect(() => score([], noPool, tStarSeconds, 120)).toThrow(/no pool/);
  });

  it('exclusionOf reads the "excluded:" convention (Q22) and the CSV lists every case', () => {
    expect(exclusionOf(rows[2]!)).toBe('file name and mtime disagree');
    expect(exclusionOf(rows[0]!)).toBeNull();
    const csv = casesCsv(score([], rows, tStarSeconds, 120).cases).trim().split('\n');
    expect(csv[0]).toBe('capture_id,file_name,image_sha256,source,t_star_utc,state,reason,error,category,strict_category,windows,width_minutes,server_ms,calls');
    expect(csv).toHaveLength(3); // header + 2 included rows, both ERROR no_result
  });
});

describe('sameAddress: EVM case-insensitive, Solana exact', () => {
  it('matches a mixed-case EVM address against the lowercase API form', () => {
    expect(sameAddress('0x80D9A4c0b0372F5D8CD0fD89853ccd676154bAB6', '0x80d9a4c0b0372f5d8cd0fd89853ccd676154bab6')).toBe(true);
    expect(sameAddress('0XABC', '0xabc')).toBe(true);
  });
  it('keeps base58 case-sensitive and refuses missing values', () => {
    expect(sameAddress('FZpqHkud', 'fzpqhkud')).toBe(false);
    expect(sameAddress('FZpqHkud', 'FZpqHkud')).toBe(true);
    expect(sameAddress('0xabc', 'abc')).toBe(false);
    expect(sameAddress(undefined, '0xabc')).toBe(false);
  });
  it('windowCorrect names a mixed-case manifest pool and token as found', () => {
    const evm = manifest([`S1-02,S1-02.png,BBB,${T},srcA,bsc,0xAbC1,0xDeF2,S1,0.3,dev,fresh,`])[0]!;
    const w = { start: '2026-12-08T16:44:00Z', end: '2026-12-08T16:45:00Z', token: '0xdef2', pools: ['0xabc1'] };
    expect(windowCorrect(w, evm, tStar, 120)).toBe(true);
    expect(windowCorrect({ ...w, pools: ['0xabc9'] }, evm, tStar, 120)).toBe(false);
  });
});
