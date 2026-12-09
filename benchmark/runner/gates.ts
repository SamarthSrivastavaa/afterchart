/**
 * Gate thresholds for the dev dry run (PLAN "Mandatory gates", T16/T17), applied to a
 * scorer report. Pure: the decision itself is written by hand in the decisions log (T17);
 * this only states each threshold against the measured value. Readings Q32.
 *
 * Dry-run validity: no cached result, one method version, and that version is the one the
 *            backend reports now. Otherwise the gates describe an older method: INVALID.
 * G1 part 2: median calls per check ≤ 40, and at most 2 of 20 checks at the 60-call cap
 *            (read as at most ⌊n/10⌋ for n checks: never looser than 2 of 20). A check with
 *            no call count (an error, a timeout) counts as a check at the cap.
 * G2, per source: any confidently wrong → CUT (whatever the n, unless a fixable parser bug:
 *            the T17 decision says which); fewer than 8 captures → NOT PASSED; correct DATED
 *            ≥ 50% → KEEP; 25–49% → NARROW; otherwise CUT. Server p95 at most 25 s, per
 *            source (a slow KEEP or NARROW becomes FAIL) and over all captures.
 */
import { median, percentile, type Report } from './score.ts';

export type Verdict = 'PASS' | 'FAIL' | 'KEEP' | 'NARROW' | 'CUT' | 'NOT PASSED' | 'INVALID';

export interface GateLine {
  gate: string;
  verdict: Verdict;
  detail: string;
}

export const G1_MEDIAN_CALLS = 40;
export const G2_MIN_CAPTURES = 8;
export const G2_P95_MS = 25_000;

const pct = (x: number | null) => (x === null ? 'n/a' : `${(x * 100).toFixed(1)}%`);

export interface RunContext {
  /** method_version of every result that carried one (with repeats). */
  methodVersions: string[];
  /** method_version the backend reported at the start of the run; null when unknown. */
  liveVersion: string | null;
}

/** Why this run cannot stand for the current method (empty when it can). */
export function validityProblems(report: Report, ctx: RunContext): string[] {
  const out: string[] = [];
  const versions = [...new Set(ctx.methodVersions)];
  if (report.cached_results > 0) out.push(`${report.cached_results} cached results (computed earlier, possibly by an older method or parser): run against a backend with an empty database`);
  if (versions.length > 1) out.push(`results from ${versions.length} method versions (${versions.join(', ')})`);
  if (versions.length === 0) out.push('no result carries a method version');
  if (ctx.liveVersion === null) out.push('the backend did not report its method version (/health)');
  else if (versions.length === 1 && versions[0] !== ctx.liveVersion) out.push(`results are from ${versions[0]}, the backend now runs ${ctx.liveVersion}`);
  return out;
}

export function gates(report: Report, ctx: RunContext): GateLine[] {
  const out: GateLine[] = [];
  const problems = validityProblems(report, ctx);
  out.push({ gate: 'Dry-run validity', verdict: problems.length ? 'INVALID' : 'PASS', detail: problems.length ? problems.join('; ') : 'no cached results; one method version, the one the backend runs' });

  // G1 part 2 over every scored check; a check without a call count counts at the cap.
  const c = report.calls_per_check;
  const all = report.cases.map((x) => x.calls ?? c.cap).sort((a, b) => a - b);
  const med = median(all);
  const atCap = all.filter((v) => v >= c.cap).length;
  const capAllowed = Math.floor(all.length / 10);
  const g1 = med !== null && med <= G1_MEDIAN_CALLS && atCap <= capAllowed;
  out.push({
    gate: 'G1 part 2',
    verdict: g1 ? 'PASS' : 'FAIL',
    detail: `median ${med ?? 'n/a'} calls per check (≤ ${G1_MEDIAN_CALLS}); ${atCap} of ${all.length} at the ${c.cap}-call cap (≤ ${capAllowed}), counting the ${c.missing} checks without a call count as at the cap`,
  });

  for (const [source, m] of Object.entries(report.per_source).sort(([a], [b]) => a.localeCompare(b))) {
    const ms = report.cases.filter((x) => x.source === source && x.server_ms !== null).map((x) => x.server_ms!).sort((a, b) => a - b);
    const p95 = percentile(ms, 0.95);
    const cd = m.correctly_dated ?? 0;
    let verdict: Verdict;
    if (m.cw > 0) verdict = 'CUT';
    else if (m.n < G2_MIN_CAPTURES) verdict = 'NOT PASSED';
    else if (cd >= 0.5) verdict = 'KEEP';
    else if (cd >= 0.25) verdict = 'NARROW';
    else verdict = 'CUT';
    const slow = p95 !== null && p95 > G2_P95_MS;
    // A source can only be kept or narrowed when its server p95 also meets the gate.
    if (slow && (verdict === 'KEEP' || verdict === 'NARROW')) verdict = 'FAIL';
    out.push({
      gate: `G2 ${source}`,
      verdict,
      detail: `n ${m.n} (≥ ${G2_MIN_CAPTURES}${m.n < G2_MIN_CAPTURES ? ': too few to pass' : ''}); confidently wrong ${m.cw}; correct DATED ${pct(m.correctly_dated)}; server p95 ${p95 ?? 'n/a'} ms (≤ ${G2_P95_MS})${slow ? ' EXCEEDED' : ''}${m.cw > 0 ? '; CUT unless every confidently wrong case is a fixable parser bug (PLAN G2)' : ''}`,
    });
  }

  const s = report.latency_server_ms;
  out.push({
    gate: 'G2 latency, all captures',
    verdict: s.p95 !== null && s.p95 <= G2_P95_MS ? 'PASS' : 'FAIL',
    detail: `server p95 ${s.p95 ?? 'n/a'} ms (≤ ${G2_P95_MS}) over ${s.n} captures; ${s.missing} without a server time`,
  });
  return out;
}
