/**
 * T14 calibration over a dev run: for every dev capture (manifest, set = dev, not excluded)
 * whose fresh result bundle has numbers read by both passes, residuals at the true day,
 * hour and minute of the true pool, per source (the manifest's) and field, and the
 * tolerances by B6's rule (residuals.ts). Candles come through an injected fetcher
 * (coingecko.ts in the CLI), so this module does no I/O itself.
 */
import { exclusionOf } from '../../benchmark/runner/score.ts';
import { tStarSeconds, type ManifestRow } from '../../benchmark/runner/manifest.ts';
import type { Candle } from '../../backend/src/coingecko.ts';
import type { Interval } from '../../backend/src/intervals.ts';
import { calibrateField, FIELDS, rulesConsistent, STAGES, stageResidual, type Field, type FieldCalibration, type Period } from './residuals.ts';

/** A candle of this capture's true pool (period P starting at t), or null when the record has none. Throws when the pool's base token is not the row's token. */
export type GetCandle = (row: ManifestRow, period: Period, t: number) => Promise<Candle | null>;

interface BundleField {
  status?: string;
  pass_agreement?: string | null;
  value?: number | null;
  interval?: [number, number] | null;
}

export interface Observation {
  capture_id: string;
  /** The manifest's source (the scorer's key); `detected` is what the parser said. */
  source: string;
  detected: string;
  field: Field;
  printed: Interval;
  /** Minute range (level, USD) or achievable return (change, pp) at the true minute. */
  truth: Interval;
  /** Largest of the stage residuals: the tolerance the true minute needs to survive every stage. */
  residualPp: number;
  stages: Record<'day' | 'hour' | 'minute', number>;
  rules: ReturnType<typeof rulesConsistent> | null;
}

export interface CalibrationReport {
  observations: Observation[];
  /** `data: true` when a capture or field had no observation because the record lacked a candle. */
  skipped: Array<{ capture_id: string; reason: string; data: boolean }>;
  perSource: Record<string, Array<FieldCalibration & { dropped: boolean }>>;
  /** One value per field across sources: the largest chosen value, dropped pairs left out (Q31). */
  global: Record<Field, number>;
  rounding: Record<string, Record<Field, { n: number; round: number; truncate: number; floor: number }>>;
  /** Detected source differs from the manifest's. */
  sourceMismatches: Array<{ capture_id: string; manifest: string; detected: string }>;
  dropped: string[];
}

const KEYS: Record<Field, string> = { level: 'price_usd', m5: 'change_m5', h1: 'change_h1', h6: 'change_h6', h24: 'change_h24' };

/** One unit in the last place, recovered from the union interval's shape; null for any other shape. */
function unitOf(v: number, iv: Interval): number | null {
  const span = iv[1] - iv[0];
  const u = v > 0 ? span / 1.5 : span / 2;
  const expectedLo = v > 0 ? v - u / 2 : v - u;
  return u > 0 && Math.abs(iv[0] - expectedLo) <= 1e-9 * Math.max(1, Math.abs(v)) + 1e-6 * u ? u : null;
}

/**
 * `drop`: `source:field` pairs left out of the global maximum (PLAN T14 fallback "drop that
 * horizon for that source"); each needs the matching change to that source's spec.
 */
export async function calibrateRun(
  rows: readonly ManifestRow[],
  bundles: ReadonlyMap<string, Record<string, unknown>>,
  getCandle: GetCandle,
  opts: { drop?: readonly string[] } = {},
): Promise<CalibrationReport> {
  const observations: Observation[] = [];
  const skipped: CalibrationReport['skipped'] = [];
  const sourceMismatches: CalibrationReport['sourceMismatches'] = [];
  for (const row of rows) {
    if (row.set !== 'dev') throw new Error(`${row.capture_id}: calibration uses dev captures only`);
    const excluded = exclusionOf(row);
    if (excluded) {
      skipped.push({ capture_id: row.capture_id, reason: `excluded: ${excluded}`, data: false });
      continue;
    }
    const bundle = bundles.get(row.sha256.toLowerCase());
    const x = bundle?.extraction as Record<string, unknown> | null | undefined;
    if (!bundle) {
      skipped.push({ capture_id: row.capture_id, reason: 'no result in this run', data: false });
      continue;
    }
    if (!x) {
      skipped.push({ capture_id: row.capture_id, reason: `no extraction (${String(bundle.reason ?? 'unknown')})`, data: false });
      continue;
    }
    const detected = String((x.source as { id?: string } | undefined)?.id ?? 'unknown');
    if (detected !== row.source) sourceMismatches.push({ capture_id: row.capture_id, manifest: row.source, detected });
    const s = Math.floor(tStarSeconds(row) / 60) * 60;
    const read = FIELDS.filter((f) => {
      const v = x[KEYS[f]] as BundleField | undefined;
      return v?.status === 'read' && v.pass_agreement === 'agree' && Array.isArray(v.interval) && typeof v.value === 'number';
    });
    if (read.length === 0) {
      skipped.push({ capture_id: row.capture_id, reason: 'no number read by both passes', data: false });
      continue;
    }
    for (const f of read) {
      const v = x[KEYS[f]] as Required<BundleField>;
      const printed = v.interval as unknown as Interval;
      const stages = {} as Observation['stages'];
      let truth: Interval | null = null;
      let missing: string | null = null;
      for (const st of STAGES) {
        const r = await stageResidual(f, printed, s, st.period, (p, t) => getCandle(row, p, t));
        if (!r) {
          missing = st.name;
          break;
        }
        stages[st.name] = r.residualPp;
        if (st.name === 'minute') truth = r.truth;
      }
      if (missing || !truth) {
        skipped.push({ capture_id: row.capture_id, reason: `${f}: a ${missing} candle it needs is missing`, data: true });
        continue;
      }
      const u = unitOf(v.value!, printed);
      observations.push({
        capture_id: row.capture_id,
        source: row.source,
        detected,
        field: f,
        printed,
        truth,
        residualPp: Math.max(stages.day, stages.hour, stages.minute),
        stages,
        rules: u === null ? null : rulesConsistent(v.value!, u, truth),
      });
    }
  }

  const dropped = [...new Set(opts.drop ?? [])].sort();
  for (const d of dropped) if (!/^[a-z0-9-]+:(level|m5|h1|h6|h24)$/.test(d)) throw new Error(`--drop ${d}: expected source:field (field level, m5, h1, h6 or h24)`);
  const sources = [...new Set(observations.map((o) => o.source))].sort();
  const perSource: CalibrationReport['perSource'] = {};
  const rounding: CalibrationReport['rounding'] = {};
  for (const src of sources) {
    const mine = observations.filter((o) => o.source === src);
    perSource[src] = FIELDS.map((f) => ({ ...calibrateField(f, mine.filter((o) => o.field === f).map((o) => o.residualPp)), dropped: dropped.includes(`${src}:${f}`) }));
    rounding[src] = Object.fromEntries(
      FIELDS.map((f) => {
        const r = mine.filter((o) => o.field === f && o.rules);
        return [f, { n: r.length, round: r.filter((o) => o.rules!.round).length, truncate: r.filter((o) => o.rules!.truncate).length, floor: r.filter((o) => o.rules!.floor).length }];
      }),
    ) as Record<Field, { n: number; round: number; truncate: number; floor: number }>;
  }
  const global = Object.fromEntries(
    FIELDS.map((f, i) => [f, Math.max(calibrateField(f, []).chosenPp, ...Object.values(perSource).filter((p) => !p[i]!.dropped).map((p) => p[i]!.chosenPp))]),
  ) as Record<Field, number>;
  return { observations, skipped, perSource, global, rounding, sourceMismatches, dropped };
}

/** Why the tolerances must not be written yet (empty when they may). */
export function writeBlockers(r: CalibrationReport, o: { allowSkips?: boolean } = {}): string[] {
  const out: string[] = [];
  if (r.observations.length === 0) out.push('no observation: nothing was calibrated');
  for (const [src, fields] of Object.entries(r.perSource)) {
    for (const f of fields) if (f.large && !f.dropped) out.push(`${src} ${f.field}: rule value ${f.rulePp} pp is above twice the default; fix the parser, or drop it with --drop ${src}:${f.field} and remove that field from the ${src} spec`);
  }
  for (const d of r.dropped) {
    const [src, field] = d.split(':');
    if (!r.perSource[src!]?.some((f) => f.field === field && f.large)) out.push(`--drop ${d}: not a flagged pair`);
  }
  for (const m of r.sourceMismatches) out.push(`${m.capture_id}: manifest says ${m.manifest}, the parser detected ${m.detected}`);
  const data = r.skipped.filter((s) => s.data);
  if (data.length && !o.allowSkips) out.push(`${data.length} observations skipped for missing candles (${data.map((s) => s.capture_id).join(', ')}): check them, then add --allow-skips`);
  return out;
}

/** ε as written to method.json (a fraction), from the percentage. */
export const epsilonOf = (levelPp: number) => Number((levelPp / 100).toPrecision(12));
const tau = (x: number) => x.toFixed(1);

/**
 * method.json text with the calibrated tolerances, every other byte unchanged (the file's
 * SHA-256 is part of method_version, so formatting must not change it), or null when the
 * values are already these. Throws when the file does not have the expected two lines.
 */
export function applyToConfigText(text: string, global: Record<Field, number>): string | null {
  const EPS = /("epsilon_level":\s*)([0-9.eE+-]+)/;
  const TAU = /("tau_pp":\s*)\{[^{}]*\}/;
  if (!EPS.test(text) || !TAU.test(text)) throw new Error('method.json: epsilon_level or tau_pp not found');
  const cfg = JSON.parse(text) as { epsilon_level: number; tau_pp: Record<string, number> };
  const same = cfg.epsilon_level === epsilonOf(global.level) && (['m5', 'h1', 'h6', 'h24'] as const).every((h) => cfg.tau_pp[h] === global[h]);
  if (same) return null;
  const next = text
    .replace(EPS, (_, k: string) => `${k}${epsilonOf(global.level)}`)
    .replace(TAU, (_, k: string) => `${k}{ "m5": ${tau(global.m5)}, "h1": ${tau(global.h1)}, "h6": ${tau(global.h6)}, "h24": ${tau(global.h24)} }`);
  const check = JSON.parse(next) as typeof cfg;
  if (check.epsilon_level !== epsilonOf(global.level) || (['m5', 'h1', 'h6', 'h24'] as const).some((h) => check.tau_pp[h] !== global[h])) throw new Error('method.json: rewrite did not give the calibrated values');
  return next;
}

const fmt = (x: number | null) => (x === null ? '—' : x.toFixed(x !== 0 && Math.abs(x) < 0.01 ? 4 : 2));
const iv = (x: Interval) => `${x[0].toPrecision(6)} … ${x[1].toPrecision(6)}`;

/** The calibration section for docs/method.md: the table, the values and every observation, so it can be recomputed. */
export function renderTable(r: CalibrationReport, runLabel: string): string {
  const lines = [
    `Dev run: \`${runLabel}\`. Residuals in percentage points (ε as a percentage of price): for each printed field, the smallest tolerance that keeps the true minute of the true pool feasible at the true day, hour and minute (the engine's coarse-to-fine stages), taking the largest of the three. Rule (B6): 1.25× the largest residual, rounded up to 0.1 pp; never below the B6 default; one global value per field, the largest across sources (builder's decision Q31). "large" marks a rule value above twice the default (T14 fallback: fix the parser or drop that horizon for that source); "dropped" pairs are left out of the global value and removed from that source's spec.`,
    '',
    '| Source | Field | n | Largest residual | Rule value | Chosen | Default | Flag |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ];
  const defaults = Object.fromEntries(FIELDS.map((f) => [f, calibrateField(f, []).chosenPp]));
  for (const [src, fields] of Object.entries(r.perSource)) {
    for (const f of fields) lines.push(`| ${src} | ${f.field} | ${f.n} | ${fmt(f.maxResidualPp)} | ${fmt(f.rulePp)} | ${fmt(f.chosenPp)} | ${fmt(defaults[f.field]!)} | ${[f.large ? 'large' : '', f.dropped ? 'dropped' : ''].filter(Boolean).join(', ')} |`);
  }
  lines.push('', `**Values written to \`backend/config/method.json\`:** ε = ${fmt(r.global.level)}%, τ5m = ${fmt(r.global.m5)} pp, τ1h = ${fmt(r.global.h1)} pp, τ6h = ${fmt(r.global.h6)} pp, τ24h = ${fmt(r.global.h24)} pp.`, '');
  lines.push('Rounding-rule evidence (observations consistent with each rule at the true minute, no tolerance). The method keeps the conservative union of rounding and truncation unless the evidence excludes the others. Weak for changes: their truth is a whole achievable range, which most rules overlap.', '');
  lines.push('| Source | Field | n | round | truncate | floor |', '| --- | --- | --- | --- | --- | --- |');
  for (const [src, fields] of Object.entries(r.rounding)) {
    for (const [f, c] of Object.entries(fields)) if (c.n) lines.push(`| ${src} | ${f} | ${c.n} | ${c.round} | ${c.truncate} | ${c.floor} |`);
  }
  lines.push('', `Skipped: ${r.skipped.length ? r.skipped.map((s) => `${s.capture_id} (${s.reason})`).join('; ') : 'none'}.`);
  lines.push('', 'Every observation (printed interval as parsed; truth at the true minute: price range in USD, or achievable change in pp):', '');
  lines.push('| Capture | Source | Field | Printed | Truth | Day | Hour | Minute | Residual |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const o of r.observations) {
    lines.push(`| ${o.capture_id} | ${o.source} | ${o.field} | ${iv(o.printed)} | ${iv(o.truth)} | ${fmt(o.stages.day)} | ${fmt(o.stages.hour)} | ${fmt(o.stages.minute)} | ${fmt(o.residualPp)} |`);
  }
  return lines.join('\n');
}
