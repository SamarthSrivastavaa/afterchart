/**
 * The T16 dry run (dev only): which captures it uses and the report it writes. Pure, so the
 * selection and the report are tested; run.ts does the I/O.
 */
import { tStarSeconds, type ManifestRow } from './manifest.ts';
import { gates, type RunContext } from './gates.ts';
import { casesCsv, exclusionOf, type Metrics, type Report } from './score.ts';

export const IN_SAMPLE = 'in-sample (dev set: used for development and calibration)';

/** The first `n` dev captures by capture order: corrected T*, then capture_id; exclusions skipped. */
export function firstDevCaptures(rows: ManifestRow[], n: number): ManifestRow[] {
  if (!Number.isInteger(n) || n < 1) throw new Error('--first needs a positive whole number');
  if (rows.some((r) => r.set !== 'dev')) throw new Error('the dry run reads the dev manifest only');
  return rows
    .filter((r) => !exclusionOf(r))
    .sort((a, b) => tStarSeconds(a) - tStarSeconds(b) || a.capture_id.localeCompare(b.capture_id))
    .slice(0, n);
}

/** `dryrun-<IST date>`: the T16 file name for a run at `nowMs`. */
export function dryrunName(nowMs: number): string {
  return `dryrun-${new Date(nowMs + 5.5 * 3600_000).toISOString().slice(0, 10)}`;
}

/** The per-case CSV with a constant first column, so the label travels with the file. */
export function dryrunCsv(report: Report): string {
  const [header, ...lines] = casesCsv(report.cases).trimEnd().split('\n');
  return [`sample,${header}`, ...lines.map((l) => `"${IN_SAMPLE}",${l}`)].join('\n') + '\n';
}

const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);
const ci = (x: [number, number] | null) => (x ? x.map(pct).join('–') : 'n/a');

/** D5 items 1–9 for one set of cases, one line each. */
export function metricLines(m: Metrics): string[] {
  return [
    `n ${m.n}; confidently wrong ${m.cw} (${pct(m.cw_rate)}, Wilson 95% ${ci(m.cw_rate_wilson95)})`,
    `correctly dated ${pct(m.correctly_dated)}; correct coverage ${pct(m.correct_coverage)}; several moments ${pct(m.several_rate)}`,
    `abstained ${pct(m.abstention_rate)}; errors ${pct(m.error_rate)}; accuracy among answers ${pct(m.accuracy_among_answers)} (Wilson 95% ${ci(m.accuracy_among_answers_wilson95)})`,
    `DATED width: median ${m.median_width_minutes ?? 'n/a'} min, p90 ${m.width_p90 ?? 'n/a'}, p95 ${m.width_p95 ?? 'n/a'}, max ${m.width_max ?? 'n/a'}`,
    `CAN'T DATE reasons ${JSON.stringify(m.reasons)}; errors ${JSON.stringify(m.errors)}`,
  ];
}

export interface DryrunMeta extends RunContext {
  name: string;
  api: string;
}

export function dryrunMarkdown(report: Report, meta: DryrunMeta): string {
  const s = report.latency_server_ms;
  const cl = report.latency_client_ms;
  const c = report.calls_per_check;
  const p = report.pool_identification;
  const section = (title: string, m: Metrics) => [`### ${title}`, '', ...metricLines(m).map((l) => `- ${l}`), ''];
  const versions = [...new Set(meta.methodVersions)];
  return [
    `# Dry run ${meta.name.slice('dryrun-'.length)}: ${IN_SAMPLE}`,
    '',
    `In-sample: these captures were used for development and calibration, so these numbers do not measure accuracy on new screenshots. First ${report.overall.n} dev captures by capture order; API ${meta.api || 'n/a'}; method ${versions.join(', ') || 'n/a'}; per-case table in \`${meta.name}.csv\`.`,
    '',
    '## Gates (thresholds from PLAN; the decision is T17, in the decisions log)',
    '',
    ...gates(report, meta).map((g) => `- **${g.gate}: ${g.verdict}**. ${g.detail}`),
    '',
    '## Metrics (D5)',
    '',
    ...section('All captures (L = 120 s)', report.overall),
    ...section('All captures, strict (L = 0)', report.strict),
    ...Object.keys(report.per_source).sort().flatMap((src) => [
      ...section(`Source ${src} (L = 120 s)`, report.per_source[src]!),
      ...section(`Source ${src}, strict (L = 0)`, report.strict_per_source[src]!),
    ]),
    '### Pool identification, latency, calls',
    '',
    `- Pool identification: ${p.correct} of ${p.named} results naming a pool (${pct(p.rate)})`,
    `- Server time: median ${s.median ?? 'n/a'} ms, p95 ${s.p95 ?? 'n/a'} ms, slowest ${s.max ?? 'n/a'} ms (${s.slowest_capture ?? 'n/a'}); ${s.missing} without`,
    `- Client time (with upload and waits): median ${cl.median ?? 'n/a'} ms, p95 ${cl.p95 ?? 'n/a'} ms`,
    `- Calls per check: median ${c.median ?? 'n/a'}, p95 ${c.p95 ?? 'n/a'}, max ${c.max ?? 'n/a'}; ${c.at_cap} at the ${c.cap}-call cap; ${c.missing} without a count`,
    `- Excluded before the run: ${report.excluded.length}${report.excluded.length ? ` (${report.excluded.map((e) => `${e.capture_id}: ${e.reason}`).join('; ')})` : ''}`,
    `- Window violations ${report.window_violations}; cached results ${report.cached_results}; unmatched results ${report.unmatched_results.length}; duplicates ${report.duplicate_results}`,
    '',
  ].join('\n');
}
