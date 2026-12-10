/**
 * T42: RESULTS.md in PLAN D6's publication order, rendered from the scored report of the
 * frozen run. Pure: run.ts passes the report, the scored manifest rows and the pool ages it
 * read from the bundles. Limitations beyond the mandatory sentence, and deviations, are the
 * builder's words: they are left as marked placeholders, never written by the tool.
 */
import { sameAddress, type ManifestRow } from './manifest.ts';
import { join } from 'node:path';
import type { LatencyStats, Metrics, Report, ScoredCase, TransformCase } from './score.ts';

export const MANDATORY =
  'These numbers come from N screenshots captured by the builder in December 2026. They are evidence about this method on these sources, not a guarantee of accuracy on other screenshots.';

const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const ci = (x: [number, number] | null) => (x ? x.map(pct).join('–') : 'n/a');
const num = (x: number | null, unit = '') => (x === null ? 'n/a' : `${x}${unit}`);
const share = (k: number, n: number) => `${k} of ${n}${n ? ` (${pct(k / n)})` : ''}`;
/** A Markdown table cell: a `|` (multi-pool windows, error text) or a line break would split the row. */
export const cell = (v: string) => v.replace(/\|/g, '\\|').replace(/\r?\n|\r/g, ' ');
const table = (head: string[], rows: string[][]) => [`| ${head.map(cell).join(' | ')} |`, `| ${head.map(() => '---').join(' | ')} |`, ...rows.map((r) => `| ${r.map(cell).join(' | ')} |`)];
const countBy = (xs: string[]) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
};

/** D5 items 1–8 as one table row. */
function metricRow(label: string, m: Metrics): string[] {
  return [
    label,
    String(m.n),
    `${m.cw} (${pct(m.cw_rate)}; ${ci(m.cw_rate_wilson95)})`,
    pct(m.correctly_dated),
    pct(m.correct_coverage),
    `${pct(m.abstention_rate)} (errors ${pct(m.error_rate)})`,
    pct(m.several_rate),
    `${pct(m.accuracy_among_answers)} (${ci(m.accuracy_among_answers_wilson95)})`,
    num(m.median_width_minutes, ' min'),
  ];
}
const METRIC_HEAD = ['', 'N', 'Confidently wrong (Wilson 95%)', 'Correctly dated', 'Correct coverage', 'Abstained', 'Several moments', 'Accuracy among answers (Wilson 95%)', 'Median DATED width'];

export const AGE_UNKNOWN = "unknown (the check's evidence has no creation time for the true pool)";
export const AGE_NO_BUNDLE = 'unknown (no saved evidence for this check)';

/**
 * Pool age at T*, from the pool's creation time as CoinGecko lists it in the check's evidence.
 * `undefined`: no bundle was found for the check; `null`: a bundle without the true pool's time.
 */
export function ageBucket(createdAtS: number | null | undefined, tStarS: number): string {
  if (!Number.isFinite(tStarS)) return 'unknown (no T*)';
  if (createdAtS === undefined) return AGE_NO_BUNDLE;
  if (createdAtS === null || !Number.isFinite(createdAtS)) return AGE_UNKNOWN;
  const d = (tStarS - createdAtS) / 86_400;
  if (d < 0) return 'created after T* (check the manifest)';
  if (d < 1) return 'under 1 day';
  if (d < 7) return '1–7 days';
  if (d < 30) return '7–30 days';
  return '30 days or more';
}

/**
 * The true pool's creation time (s) from a check's bundle: its candidates, kept or rejected
 * (both carry CoinGecko's `pool_created_at`). Null when the check never reached the pool
 * search (no bundle, unsupported source, too few numbers) or the pool was not returned.
 */
export function poolCreatedAtFromBundle(bundle: unknown, pool: string): number | null {
  const c = (bundle as { candidates?: { candidates?: unknown; rejected?: unknown } | null } | null)?.candidates;
  if (!c || typeof c !== 'object') return null;
  const all = [...(Array.isArray(c.candidates) ? c.candidates : []), ...(Array.isArray(c.rejected) ? c.rejected : [])] as Array<{ pool?: unknown; createdAt?: unknown }>;
  const hit = all.find((x) => x && typeof x.pool === 'string' && sameAddress(x.pool, pool) && typeof x.createdAt === 'string');
  const t = hit ? Date.parse(hit.createdAt as string) / 1000 : Number.NaN;
  return Number.isFinite(t) ? t : null;
}

/**
 * Pool creation times for the scored cases, read through `readBundle` (by the image's
 * lower-case SHA-256; `undefined` when no bundle was saved). Run.ts passes a file reader.
 */
export function poolAges(rows: ManifestRow[], scored: Set<string>, readBundle: (sha: string) => unknown): { ages: Map<string, number | null | undefined>; found: number } {
  const ages = new Map<string, number | null | undefined>();
  let found = 0;
  for (const r of rows) {
    if (!scored.has(r.capture_id)) continue;
    const b = readBundle(r.sha256.toLowerCase());
    if (b === undefined) ages.set(r.capture_id, undefined);
    else {
      found++;
      ages.set(r.capture_id, poolCreatedAtFromBundle(b, r.pool_address));
    }
  }
  return { ages, found };
}

/**
 * Test-set outputs never overwrite published ones (T42: a corrected scorer publishes both).
 * Any of the three files already in `outDir` sends this scoring to a new rescore folder.
 */
export function outputDir(outDir: string, set: 'dev' | 'test', exists: (p: string) => boolean, stamp: string): { dir: string; rescoreOf: string | null } {
  if (set !== 'test' || !['RESULTS.md', 'results.csv', 'report.json'].some((f) => exists(join(outDir, f)))) return { dir: outDir, rescoreOf: null };
  return { dir: join(outDir, `rescore-${stamp}`), rescoreOf: outDir };
}

/** Lower-case SHA-256s in a commitment file (`sha256sum` or `Get-FileHash` lines). */
export const hashesIn = (text: string) => (text.match(/\b[0-9a-f]{64}\b/gi) ?? []).map((h) => h.toLowerCase());

/**
 * T42 acceptance: the scored images and the manifest against the Dec 12 commitments
 * (`benchmark/test_hashes.txt`, `benchmark/manifest_hash.txt`). Null text: the file is missing.
 */
export function commitmentLines(c: { testHashes: string | null; manifestHash: string | null; manifestSha256: string; imageShas: string[] }): string[] {
  const out: string[] = [];
  if (c.manifestHash === null) out.push('- Manifest: **no `benchmark/manifest_hash.txt` commitment found.**');
  else {
    const committed = hashesIn(c.manifestHash);
    out.push(committed.length === 1 && committed[0] === c.manifestSha256.toLowerCase() ? `- Manifest: SHA-256 ${c.manifestSha256.toLowerCase()} matches the commitment.` : `- Manifest: **SHA-256 ${c.manifestSha256.toLowerCase()} does not match the commitment (${committed.join(', ') || 'no hash in the file'}).**`);
  }
  if (c.testHashes === null) out.push('- Images: **no `benchmark/test_hashes.txt` commitment found.**');
  else {
    const committed = new Set(hashesIn(c.testHashes));
    const imgs = [...new Set(c.imageShas.map((h) => h.toLowerCase()))];
    const extra = imgs.filter((h) => !committed.has(h));
    const absent = [...committed].filter((h) => !imgs.includes(h));
    out.push(
      !extra.length && !absent.length
        ? `- Images: all ${imgs.length} manifest image hashes are in the commitment, and every committed hash is in the manifest.`
        : `- Images: **${extra.length} not in the commitment${extra.length ? ` (${extra.join(', ')})` : ''}; ${absent.length} committed but not in the manifest${absent.length ? ` (${absent.join(', ')})` : ''}.**`,
    );
  }
  out.push('- [BUILDER: after copying the images into `benchmark/test/`, re-run `sha256sum benchmark/test/originals/*` and confirm it still matches `benchmark/test_hashes.txt`.]');
  return out;
}

const FAILED: ReadonlyArray<ScoredCase['category']> = ['CW', 'SEVERAL-missing', 'ERROR'];

/** D6: "Failed screenshots are shown, not summarised": one row per failed case. */
function failedTable(cases: Array<ScoredCase | TransformCase>, strict: boolean): string[] {
  const failed = cases.filter((c) => (strict ? c.strict_category !== c.category && FAILED.includes(c.strict_category) : FAILED.includes(c.category)));
  if (!failed.length) return [strict ? 'None: no case fails only under L = 0.' : 'None.'];
  const copy = (c: ScoredCase | TransformCase) => ('kind' in c ? [c.kind, `\`${c.copy_sha256.slice(0, 12)}…\``] : []);
  const anyCopy = failed.some((c) => 'kind' in c);
  return table(
    ['Capture', 'Image', ...(anyCopy ? ['Copy', 'Copy SHA-256'] : []), 'Category', 'State', 'Windows', 'T* (UTC)', 'Reason or error'],
    failed.map((c) => [c.capture_id, `\`${c.file_name}\``, ...copy(c), strict ? `${c.strict_category} (strict; ${c.category} at L = 120 s)` : c.category, c.state ?? '—', c.windows || '—', c.t_star_utc, c.error ?? c.reason ?? '—']),
  );
}

function latencyLine(s: LatencyStats): string {
  return `median ${num(s.median, ' ms')}, p95 ${num(s.p95, ' ms')}; slowest ${num(s.max, ' ms')} (${s.slowest_capture ?? 'n/a'}); ${s.missing} without a server time`;
}

/** Metric 9 for one set of cases. */
function widthText(m: Metrics): string {
  if (m.median_width_minutes === null) return 'no DATED results';
  return m.width_p90 !== null
    ? `median ${num(m.median_width_minutes, ' min')}, p90 ${m.width_p90} min, p95 ${num(m.width_p95, ' min')}`
    : `median ${num(m.median_width_minutes, ' min')}, maximum ${num(m.width_max, ' min')} (fewer than 20 DATED results, so no p90 or p95)`;
}

const answers = (m: Metrics) => `${pct(m.accuracy_among_answers)} (${m.counts['DATED-correct']} of ${m.counts['DATED-correct'] + m.counts.CW}; Wilson 95% ${ci(m.accuracy_among_answers_wilson95)})`;
const countsText = (o: Record<string, number>) => (Object.keys(o).length ? Object.entries(o).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `\`${k}\` ${v}`).join(', ') : 'none');

export interface ResultsMeta {
  /** The scored manifest rows (exclusions included; they are listed apart). */
  rows: ManifestRow[];
  /** T* in seconds per scored capture_id, as the scorer uses it. */
  tStar: Map<string, number>;
  /** The true pool's creation time (s) per capture_id: null when its bundle lacks it, undefined when no bundle. */
  poolCreatedAt: Map<string, number | null | undefined>;
  /** Bundles found for the scored cases. */
  bundlesFound: number;
  /** Every method version the results carry (a frozen run has exactly one). */
  methodVersions: string[];
  api: string;
  /** Whether docs/performance.md (T45 device times) exists. */
  performanceDoc: boolean;
  /** The folder of the RESULTS.md this re-score sits beside, or null for the first scoring. */
  rescoreOf: string | null;
  /** The scorer's git commit, when known. */
  scorerCommit: string | null;
  /** From commitmentLines (test set). */
  commitments: string[];
}

export function resultsMarkdown(report: Report, meta: ResultsMeta): string {
  const m = report.overall;
  const st = report.strict;
  const n = m.n;
  const included = meta.rows.filter((r) => report.cases.some((c) => c.capture_id === r.capture_id));
  const s = report.latency_server_ms;
  const cl = report.latency_client_ms;
  const calls = report.calls_per_check;
  const p = report.pool_identification;
  const versions = meta.methodVersions;
  const kinds = Object.keys(report.transforms).sort();
  const versionNote =
    versions.length === 0
      ? ['**No result records a method version.** See Deviations.', '']
      : versions.length > 1
        ? [`**Method versions differ across results: ${versions.join(', ')}.** A frozen run has exactly one; see Deviations.`, '']
        : [];

  return [
    `**Confidently wrong: ${m.cw} of ${n}.**`,
    '',
    ...(meta.rescoreOf
      ? [`**Re-score** of the results in \`${meta.rescoreOf}\` (its RESULTS.md stays published beside this one) with the scorer at ${meta.scorerCommit ?? 'an unrecorded commit'}. [BUILDER: what the scorer error was; also list it under Deviations.]`, '']
      : []),
    ...versionNote,
    `Method ${versions.join(', ') || 'n/a'}; backend ${meta.api || 'n/a'}; scorer ${meta.scorerCommit ?? 'n/a'}. Every case is listed in \`results.csv\` with its image, state, windows, T*, category and reason (derived copies in \`results-transforms.csv\`), and every failed screenshot is listed under "Failed screenshots" after Deviations. The strict variant counts a window as correct only if it contains T* with no display lag (L = 0).`,
    '',
    '## Total and exclusions',
    '',
    `- N = ${n} screenshots scored.`,
    `- Excluded before the run: ${report.excluded.length}${report.excluded.length ? `: ${report.excluded.map((e) => `${e.capture_id} (${e.reason})`).join('; ')}` : ''}.`,
    `- Confidently wrong rate: ${pct(m.cw_rate)} (Wilson 95% ${ci(m.cw_rate_wilson95)}); strict: ${st.cw} of ${st.n}, ${pct(st.cw_rate)} (Wilson 95% ${ci(st.cw_rate_wilson95)}).`,
    `- Integrity: ${report.window_violations} window violations, ${report.cached_results} cached results, ${report.unmatched_results.length} unmatched results, ${report.duplicate_results} duplicates.`,
    '- Commitments (Dec 12):',
    ...meta.commitments.map((l) => `  ${l}`),
    '',
    '## Correct outcomes',
    '',
    `- Correctly dated: ${share(m.counts['DATED-correct'], n)}; strict ${share(st.counts['DATED-correct'], st.n)}.`,
    `- Correct coverage (DATED-correct + SEVERAL-containing): ${pct(m.correct_coverage)}; strict ${pct(st.correct_coverage)}.`,
    `- Accuracy among answers (DATED-correct / all DATED): ${answers(m)}; strict ${answers(st)}.`,
    `- Pool identification: the first-ranked pool is the true one in ${p.correct} of ${p.named} results naming a pool (${pct(p.rate)}).`,
    '',
    "## Abstentions (CAN'T DATE)",
    '',
    `- ${share(m.counts.CANT_DATE, n)}. Errors (crash or timeout), reported apart: ${share(m.counts.ERROR, n)}. (CAN'T DATE does not depend on L.)`,
    '',
    ...(Object.keys(m.reasons).length ? table(['Reason', 'Count'], Object.entries(m.reasons).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [`\`${k}\``, String(v)])) : ['No reasons recorded.']),
    ...(Object.keys(m.errors).length ? ['', ...table(['Error', 'Count'], Object.entries(m.errors).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [`\`${k}\``, String(v)]))] : []),
    '',
    '## Several-moments outcomes',
    '',
    `- SEVERAL MOMENTS: ${share(m.counts['SEVERAL-containing'] + m.counts['SEVERAL-missing'], n)}; one listed window correct in ${m.counts['SEVERAL-containing']}, none correct in ${m.counts['SEVERAL-missing']} (hedged but wrong; not counted as confidently wrong). Strict: correct in ${st.counts['SEVERAL-containing']}, none correct in ${st.counts['SEVERAL-missing']}.`,
    '',
    '## Window widths (DATED)',
    '',
    `- All: ${widthText(m)}.`,
    ...Object.keys(report.per_source).sort().map((src) => `- ${src}: ${widthText(report.per_source[src]!)}.`),
    '',
    '## Per source',
    '',
    ...table(METRIC_HEAD, [
      ...Object.keys(report.per_source).sort().flatMap((src) => [metricRow(src, report.per_source[src]!), metricRow(`${src}, strict`, report.strict_per_source[src]!)]),
      metricRow('All', m),
      metricRow('All, strict', st),
    ]),
    '',
    '## Latency',
    '',
    `- Server time to result: ${latencyLine(s)}.`,
    `- Client time (upload and waits included): median ${num(cl.median, ' ms')}, p95 ${num(cl.p95, ' ms')}.`,
    `- CoinGecko calls per check: median ${num(calls.median)}, p95 ${num(calls.p95)}, max ${num(calls.max)}; ${calls.at_cap} at the ${calls.cap}-call cap.`,
    meta.performanceDoc ? '- Device times (cold, warm, cached) are in `docs/performance.md` (T45).' : '- [BUILDER: device times (cold, warm, cached) from T45, or say they were not measured.]',
    '',
    '## Dataset composition',
    '',
    ...table(['Source', 'Screenshots'], countBy(included.map((r) => r.source)).map(([k, v]) => [k, String(v)])),
    '',
    ...table(['Category', 'Screenshots'], countBy(included.map((r) => r.category || 'unlabelled')).map(([k, v]) => [k, String(v)])),
    '',
    ...table(['Session', 'Screenshots'], countBy(included.map((r) => r.session_id || 'none')).map(([k, v]) => [k, String(v)])),
    '',
    ...table(
      ['Pool age at T*', 'Screenshots'],
      countBy(included.map((r) => ageBucket(meta.poolCreatedAt.get(r.capture_id), meta.tStar.get(r.capture_id) ?? Number.NaN))).map(([k, v]) => [k, String(v)]),
    ),
    '',
    `Pool age is the true pool's age at T*, read from each check's own saved evidence (CoinGecko's pool creation time for the pools the check considered; evidence found for ${meta.bundlesFound} of ${n} checks). It is unknown where no evidence was saved, where the check stopped before the pool search, or where the search did not return the true pool, so unknown ages cluster on failed checks. D6 names token ages; this is the pool's age, which equals the token's age for a token's first pool.`,
    '',
    '## Transform tables (derived copies; never part of N)',
    '',
    ...(Object.keys(report.transforms).length
      ? [
          ...table(
            [...METRIC_HEAD, 'Missing results'],
            Object.keys(report.transforms)
              .sort()
              .flatMap((k) => {
                const t = report.transforms[k]!;
                return [[...metricRow(k, t.overall), String(t.missing)], [...metricRow(`${k}, strict`, t.strict), String(t.missing)]];
              }),
          ),
          '',
          ...Object.keys(report.transforms)
            .sort()
            .flatMap((k) => {
              const t = report.transforms[k]!;
              const pi = t.pool_identification;
              return [
                `- **${k}:** widths ${widthText(t.overall)}; CAN'T DATE reasons ${countsText(t.overall.reasons)}; errors ${countsText(t.overall.errors)}; pool identification ${pi.correct} of ${pi.named} (${pct(pi.rate)}); server time ${latencyLine(t.latency_server_ms)}.`,
              ];
            }),
        ]
      : ['No transforms were run.']),
    '',
    '## Limitations',
    '',
    MANDATORY.replace('N screenshots', `${n} screenshots`),
    '',
    '[BUILDER: further limitations, in your words, before publishing.]',
    '',
    '## Deviations',
    '',
    '[BUILDER: every deviation from benchmark/PROTOCOL.md, or "None.", before publishing.]',
    '',
    '## Failed screenshots',
    '',
    'Shown, not summarised (D6): confidently wrong, several moments with no correct window, and errors, one row each.',
    '',
    ...failedTable(report.cases, false),
    '',
    'Failing only under the strict L = 0 variant:',
    '',
    ...failedTable(report.cases, true),
    '',
    ...kinds.flatMap((k) => [
      `Derived copies, ${k}:`,
      '',
      ...failedTable(report.transforms[k]!.cases, false),
      '',
      `Derived copies, ${k}, failing only under L = 0:`,
      '',
      ...failedTable(report.transforms[k]!.cases, true),
      '',
    ]),
  ].join('\n');
}
