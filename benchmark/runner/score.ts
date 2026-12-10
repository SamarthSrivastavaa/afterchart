/**
 * Scorer (PLAN D5, D6; PROTOCOL v0 section 2). Pure functions: the same code scores the dev
 * dry run and the frozen benchmark. N comes from the manifest (after pre-registered
 * exclusions), never from the results: a capture without a result is an ERROR, shown.
 */
import { sameAddress, type ManifestRow } from './manifest.ts';

export type Category = 'DATED-correct' | 'CW' | 'SEVERAL-containing' | 'SEVERAL-missing' | 'CANT_DATE' | 'ERROR';
const STATES = new Set(['DATED', 'SEVERAL', 'CANT_DATE']);

export interface ResultWindow {
  start: string;
  end: string;
  token: string;
  pools: string[];
}

/** One line of the runner's results file. */
export interface RunResult {
  /** SHA-256 of the original file (the manifest key). */
  original_sha256: string;
  /** SHA-256 of the bytes sent (metadata stripped). */
  sent_sha256: string;
  sent_name: string;
  state: 'DATED' | 'SEVERAL' | 'CANT_DATE' | null;
  reason: string | null;
  windows: ResultWindow[];
  source: string | null;
  /** HTTP, transport or validation error; set when the service gave no usable result. */
  error: string | null;
  server_ms: number | null;
  client_ms: number;
  calls: number | null;
  cached: boolean | null;
  check_id: string | null;
  bundle_hash: string | null;
  method_version: string | null;
}

export interface ScoredCase {
  capture_id: string;
  file_name: string;
  image_sha256: string;
  source: string;
  t_star_utc: string;
  state: string | null;
  reason: string | null;
  error: string | null;
  category: Category;
  strict_category: Category;
  windows: string;
  width_minutes: number | null;
  server_ms: number | null;
  /** Data calls the check made (cache hits included), from the result. */
  calls: number | null;
}

/** A derived copy, scored against its original's row: the copy's own hash and kind beside it. */
export type TransformCase = ScoredCase & { kind: string; copy_sha256: string };

/** Excluded before the run: `notes` starting with "excluded:" (docs/decisions/questions.md Q22). */
export function exclusionOf(row: ManifestRow): string | null {
  const m = /^excluded:\s*(.*)$/i.exec(row.notes.trim());
  return m ? m[1]!.trim() || 'excluded' : null;
}

const MIN = 60_000;

/** A window must be [start, end] on minute starts with start ≤ end (T12: every output is a window). */
export function windowValid(w: ResultWindow): boolean {
  const a = Date.parse(w.start);
  const b = Date.parse(w.end);
  return Number.isFinite(a) && Number.isFinite(b) && a <= b && a % MIN === 0 && b % MIN === 0 && typeof w.token === 'string' && Array.isArray(w.pools);
}

/** PROTOCOL section 2: [a, b + 60 s) overlaps [T* − L, T*], and the true pool and token are named (Q20). */
export function windowCorrect(w: ResultWindow, row: ManifestRow, tStar: number, lagS: number): boolean {
  const a = Date.parse(w.start) / 1000;
  const b = Date.parse(w.end) / 1000;
  const timeOk = a <= tStar && b + 60 > tStar - lagS;
  return timeOk && sameAddress(w.token, row.token_address) && w.pools.some((p) => sameAddress(p, row.pool_address));
}

export function categorize(r: RunResult | null, row: ManifestRow, tStar: number, lagS: number): Category {
  if (!r || r.error || r.state === null || !STATES.has(r.state) || !r.windows.every(windowValid)) return 'ERROR';
  if (r.state === 'CANT_DATE') return 'CANT_DATE';
  const hit = r.windows.some((w) => windowCorrect(w, row, tStar, lagS));
  if (r.state === 'DATED') return hit && r.windows.length === 1 ? 'DATED-correct' : 'CW';
  return hit ? 'SEVERAL-containing' : 'SEVERAL-missing';
}

/** Wilson score interval, 95% (z = 1.96). */
export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (n === 0) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / d;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

/** Nearest-rank percentile of sorted values (used for p90, p95). */
export function percentile(sorted: number[], q: number): number | null {
  if (sorted.length === 0) return null;
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1));
  return sorted[i]!;
}

/** Median: the mean of the two middle values when the count is even. */
export function median(sorted: number[]): number | null {
  if (sorted.length === 0) return null;
  const m = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[m]! : (sorted[m - 1]! + sorted[m]!) / 2;
}

export interface Metrics {
  n: number;
  counts: Record<Category, number>;
  cw: number;
  cw_rate: number | null;
  cw_rate_wilson95: [number, number] | null;
  correctly_dated: number | null;
  correct_coverage: number | null;
  abstention_rate: number | null;
  error_rate: number | null;
  several_rate: number | null;
  accuracy_among_answers: number | null;
  accuracy_among_answers_wilson95: [number, number] | null;
  median_width_minutes: number | null;
  /** p90 and p95 only with 20+ DATED results; otherwise the maximum (D5 item 9). */
  width_p90: number | null;
  width_p95: number | null;
  width_max: number | null;
  /** CAN'T DATE reason codes. */
  reasons: Record<string, number>;
  /** ERROR causes, counted apart from reasons. */
  errors: Record<string, number>;
}

export function metrics(cases: Array<{ category: Category; width: number | null; reason: string | null; error: string | null }>): Metrics {
  const n = cases.length;
  const counts: Record<Category, number> = { 'DATED-correct': 0, CW: 0, 'SEVERAL-containing': 0, 'SEVERAL-missing': 0, CANT_DATE: 0, ERROR: 0 };
  const reasons: Record<string, number> = {};
  const errors: Record<string, number> = {};
  for (const c of cases) {
    counts[c.category]++;
    if (c.category === 'ERROR') errors[c.error ?? 'unknown'] = (errors[c.error ?? 'unknown'] ?? 0) + 1;
    else if (c.reason) reasons[c.reason] = (reasons[c.reason] ?? 0) + 1;
  }
  const rate = (k: number) => (n ? k / n : null);
  const dated = counts['DATED-correct'] + counts.CW;
  const widths = cases.filter((c) => (c.category === 'DATED-correct' || c.category === 'CW') && c.width !== null).map((c) => c.width!).sort((a, b) => a - b);
  const many = widths.length >= 20;
  return {
    n,
    counts,
    cw: counts.CW,
    cw_rate: rate(counts.CW),
    cw_rate_wilson95: wilson(counts.CW, n),
    correctly_dated: rate(counts['DATED-correct']),
    correct_coverage: rate(counts['DATED-correct'] + counts['SEVERAL-containing']),
    abstention_rate: rate(counts.CANT_DATE),
    error_rate: rate(counts.ERROR),
    several_rate: rate(counts['SEVERAL-containing'] + counts['SEVERAL-missing']),
    accuracy_among_answers: dated ? counts['DATED-correct'] / dated : null,
    accuracy_among_answers_wilson95: wilson(counts['DATED-correct'], dated),
    median_width_minutes: median(widths),
    width_p90: many ? percentile(widths, 0.9) : null,
    width_p95: many ? percentile(widths, 0.95) : null,
    width_max: widths.length ? widths[widths.length - 1]! : null,
    reasons,
    errors,
  };
}

/** A derived copy (T35) and the original it was made from. */
export interface TransformLink {
  sha256: string;
  original_sha256: string;
  kind: string;
}

export interface LatencyStats {
  n: number;
  missing: number;
  median: number | null;
  p95: number | null;
  max: number | null;
  slowest_capture: string | null;
}

/** Calls per check (G1 part 2: median at most 40, at most 2 of 20 at the cap). */
export interface CallStats {
  n: number;
  missing: number;
  median: number | null;
  p95: number | null;
  max: number | null;
  /** Checks that used the whole budget (calls ≥ cap). */
  at_cap: number;
  cap: number;
}

export interface Report {
  overall: Metrics;
  strict: Metrics;
  per_source: Record<string, Metrics>;
  strict_per_source: Record<string, Metrics>;
  /** Among results naming a pool: the first-ranked pool equals the truth (D5 item 11). */
  pool_identification: { named: number; correct: number; rate: number | null };
  /** D5 items 12–13 use server time; client time (including upload) is reported apart. */
  latency_server_ms: LatencyStats;
  latency_client_ms: LatencyStats;
  calls_per_check: CallStats;
  excluded: Array<{ capture_id: string; reason: string }>;
  unmatched_results: Array<{ sent_name: string; original_sha256: string }>;
  duplicate_results: number;
  window_violations: number;
  cached_results: number;
  /** Per derived-copy kind (Telegram, crop, resize): never part of N; D5 "all of the above" per kind. */
  transforms: Record<string, { overall: Metrics; strict: Metrics; missing: number; pool_identification: Report['pool_identification']; latency_server_ms: LatencyStats; cases: TransformCase[] }>;
  cases: ScoredCase[];
}

function latency(values: Array<{ ms: number | null; capture: string }>): LatencyStats {
  const have = values.filter((v) => v.ms !== null) as Array<{ ms: number; capture: string }>;
  const sorted = have.map((v) => v.ms).sort((a, b) => a - b);
  const slowest = have.reduce<{ ms: number; capture: string } | null>((m, v) => (!m || v.ms > m.ms ? v : m), null);
  return { n: have.length, missing: values.length - have.length, median: median(sorted), p95: percentile(sorted, 0.95), max: slowest?.ms ?? null, slowest_capture: slowest?.capture ?? null };
}

function callStats(values: Array<number | null>, cap: number): CallStats {
  const sorted = values.filter((v): v is number => v !== null).sort((a, b) => a - b);
  return {
    n: sorted.length,
    missing: values.length - sorted.length,
    median: median(sorted),
    p95: percentile(sorted, 0.95),
    max: sorted.length ? sorted[sorted.length - 1]! : null,
    at_cap: sorted.filter((v) => v >= cap).length,
    cap,
  };
}

function toMetrics(cs: ScoredCase[], strict = false): Metrics {
  return metrics(cs.map((c) => ({ category: strict ? c.strict_category : c.category, width: c.width_minutes, reason: c.reason, error: c.error })));
}

function caseFor(row: ManifestRow, r: RunResult | null, tStar: number, lagS: number): ScoredCase {
  const first = r?.windows[0];
  const category = categorize(r, row, tStar, lagS);
  return {
    capture_id: row.capture_id,
    file_name: row.file_name,
    image_sha256: row.sha256.toLowerCase(),
    source: row.source,
    t_star_utc: row.t_star_utc,
    state: r?.state ?? null,
    reason: r?.reason ?? null,
    error: category === 'ERROR' ? (r === null ? 'no_result' : (r.error ?? (r.windows.every(windowValid) ? 'bad_state' : 'bad_window'))) : null,
    category,
    strict_category: categorize(r, row, tStar, 0),
    windows: (r?.windows ?? []).map((w) => `${w.start}..${w.end} ${w.token} ${w.pools.join('|')}`).join('; '),
    width_minutes: r?.state === 'DATED' && first && windowValid(first) ? (Date.parse(first.end) - Date.parse(first.start)) / MIN + 1 : null,
    server_ms: r?.server_ms ?? null,
    calls: r?.calls ?? null,
  };
}

/** Score results against the manifest. `tStarOf` parses a row's T* (UTC seconds, already clock-corrected: Q23). */
export function score(
  results: RunResult[],
  rows: ManifestRow[],
  tStarOf: (r: ManifestRow) => number,
  lagS: number,
  transformLinks: TransformLink[] = [],
  callCap = 60,
): Report {
  const seenSha = new Set<string>();
  for (const r of rows) {
    const sha = r.sha256.toLowerCase();
    if (seenSha.has(sha)) throw new Error(`manifest: duplicate sha256 ${sha}`);
    seenSha.add(sha);
  }
  const bySha = new Map<string, RunResult>();
  let duplicates = 0;
  for (const r of results) {
    const sha = r.original_sha256.toLowerCase();
    if (bySha.has(sha)) duplicates++;
    else bySha.set(sha, r);
  }

  const excluded: Report['excluded'] = [];
  const included: ManifestRow[] = [];
  for (const row of rows) {
    const why = exclusionOf(row);
    if (why) excluded.push({ capture_id: row.capture_id, reason: why });
    else {
      if (!row.pool_address || !row.token_address) throw new Error(`manifest: ${row.capture_id} has no pool or token`);
      included.push(row);
    }
  }

  const cases = included.map((row) => caseFor(row, bySha.get(row.sha256.toLowerCase()) ?? null, tStarOf(row), lagS));
  /** D5 item 11 over (row, result) pairs. */
  const poolId = (pairs: Array<[ManifestRow, RunResult | null]>): Report['pool_identification'] => {
    let named = 0;
    let correct = 0;
    for (const [row, r] of pairs) {
      const first = r?.windows[0];
      if (r && first && (r.state === 'DATED' || r.state === 'SEVERAL')) {
        named++;
        if (sameAddress(first.pools[0], row.pool_address)) correct++;
      }
    }
    return { named, correct, rate: named ? correct / named : null };
  };

  const per = (strict: boolean) => {
    const out: Record<string, Metrics> = {};
    for (const s of new Set(cases.map((c) => c.source))) out[s] = toMetrics(cases.filter((c) => c.source === s), strict);
    return out;
  };

  // Derived copies, scored against their original's row, by kind.
  const rowBySha = new Map(rows.map((r) => [r.sha256.toLowerCase(), r]));
  const linkedShas = new Set(transformLinks.map((l) => l.sha256.toLowerCase()));
  const transforms: Report['transforms'] = {};
  for (const kind of new Set(transformLinks.map((l) => l.kind))) {
    const kc: TransformCase[] = [];
    const pairs: Array<[ManifestRow, RunResult | null]> = [];
    let missing = 0;
    for (const l of transformLinks.filter((x) => x.kind === kind)) {
      const row = rowBySha.get(l.original_sha256.toLowerCase());
      if (!row || exclusionOf(row)) continue;
      const r = bySha.get(l.sha256.toLowerCase()) ?? null;
      if (!r) missing++;
      kc.push({ kind, copy_sha256: l.sha256.toLowerCase(), ...caseFor(row, r, tStarOf(row), lagS) });
      pairs.push([row, r]);
    }
    transforms[kind] = {
      overall: toMetrics(kc),
      strict: toMetrics(kc, true),
      missing,
      pool_identification: poolId(pairs),
      latency_server_ms: latency(pairs.map(([row, r]) => ({ ms: r?.server_ms ?? null, capture: row.capture_id }))),
      cases: kc,
    };
  }

  const unmatched = results
    .filter((r) => !seenSha.has(r.original_sha256.toLowerCase()) && !linkedShas.has(r.original_sha256.toLowerCase()))
    .map((r) => ({ sent_name: r.sent_name, original_sha256: r.original_sha256 }));

  return {
    overall: toMetrics(cases),
    strict: toMetrics(cases, true),
    per_source: per(false),
    strict_per_source: per(true),
    pool_identification: poolId(included.map((row) => [row, bySha.get(row.sha256.toLowerCase()) ?? null])),
    latency_server_ms: latency(included.map((row) => ({ ms: bySha.get(row.sha256.toLowerCase())?.server_ms ?? null, capture: row.capture_id }))),
    latency_client_ms: latency(included.map((row) => ({ ms: bySha.get(row.sha256.toLowerCase())?.client_ms ?? null, capture: row.capture_id }))),
    calls_per_check: callStats(cases.map((c) => c.calls), callCap),
    excluded,
    unmatched_results: unmatched,
    duplicate_results: duplicates,
    window_violations: results.reduce((n, r) => n + r.windows.filter((w) => !windowValid(w)).length, 0),
    cached_results: results.filter((r) => r.cached === true).length,
    transforms,
    cases,
  };
}

const CSV_COLUMNS = ['capture_id', 'file_name', 'image_sha256', 'source', 't_star_utc', 'state', 'reason', 'error', 'category', 'strict_category', 'windows', 'width_minutes', 'server_ms', 'calls'] as const;

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function casesCsv(cases: ScoredCase[]): string {
  return [CSV_COLUMNS.join(','), ...cases.map((c) => CSV_COLUMNS.map((k) => csvCell(c[k])).join(','))].join('\n') + '\n';
}

/** Every derived copy, one row each (T42: published, not only summarised). */
export function transformsCsv(report: Pick<Report, 'transforms'>): string {
  const cols = ['kind', 'copy_sha256', ...CSV_COLUMNS] as const;
  const all = Object.keys(report.transforms).sort().flatMap((k) => report.transforms[k]!.cases);
  return [cols.join(','), ...all.map((c) => cols.map((k) => csvCell(c[k])).join(','))].join('\n') + '\n';
}
