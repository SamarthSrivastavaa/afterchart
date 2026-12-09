/**
 * T14 calibration maths (B6 "Calibration of ε and τₖ"). Pure functions, no I/O.
 *
 * For each dev capture with known time and pool, the residual of a printed field is the
 * smallest tolerance that keeps the true minute feasible for that field under exactly the
 * rule the engine applies (match.ts `widen` + `unitFeasible`), at every stage the engine
 * passes through: the true day, the true hour and the true minute (coarse-to-fine: pruning
 * at any stage loses the minute). At a stage of period P with unit u containing the minute:
 *   level:     ε ≥ 0 with [lo(1 − ε), hi(1 + ε)] overlapping unit u's [low, high]
 *   change k:  τₖ ≥ 0 (pp) with [a − τ, b + τ] overlapping [l_u / H − 1, h_u / L − 1] × 100,
 *              where [L, H] spans the period-P units unitFeasible reads for lag k
 * The field's residual is the largest over the three stages. Each tolerance is then 1.25×
 * the largest residual, rounded up to 0.1 percentage points (the rounding guards against
 * float noise at 12 significant digits, so an excess below that is not a step).
 * Builder's decision Q31: never below B6's default, and one global value per field across
 * sources (the largest), except a (source, field) pair dropped by the T14 fallback.
 */
import type { Candle } from '../../backend/src/coingecko.ts';
import type { Interval, RoundingRule } from '../../backend/src/intervals.ts';
import { LAG_SECONDS, type Horizon } from '../../backend/src/match.ts';

export type Field = 'level' | Horizon;
export const FIELDS: readonly Field[] = ['level', 'm5', 'h1', 'h6', 'h24'];

/** B6 defaults, in percentage points (ε as a percentage). */
export const DEFAULTS_PP: Record<Field, number> = { level: 1.0, m5: 1.0, h1: 1.5, h6: 2.0, h24: 2.0 };
export const SAFETY_FACTOR = 1.25;
/** A derived tolerance above this multiple of the default is flagged (PLAN T14 fallback: drop that horizon for that source). */
export const LARGE_FACTOR = 2;

/** Smallest relative ε making [lo(1 − ε), hi(1 + ε)] overlap [l, h]. */
export function levelResidual(printed: Interval, candle: Pick<Candle, 'l' | 'h'>): number {
  const [lo, hi] = printed;
  if (hi < candle.l) return candle.l / hi - 1;
  if (lo > candle.h) return 1 - candle.h / lo;
  return 0;
}

/** Achievable return range over a lag, in percentage points, or null without usable candles. */
export function achievablePp(cur: Pick<Candle, 'l' | 'h'>, lagged: Pick<Candle, 'l' | 'h'>): Interval | null {
  if (!(lagged.l > 0) || !(lagged.h > 0)) return null;
  return [(cur.l / lagged.h - 1) * 100, (cur.h / lagged.l - 1) * 100];
}

export type Period = 60 | 3600 | 86400;
export const STAGES: ReadonlyArray<{ name: 'minute' | 'hour' | 'day'; period: Period }> = [
  { name: 'day', period: 86400 },
  { name: 'hour', period: 3600 },
  { name: 'minute', period: 60 },
];

/** A candle of the true pool: period P starting at t, or null when the record has none. */
export type GetCandle = (period: Period, t: number) => Promise<Candle | null>;

/**
 * The residual (pp) of one field at one stage, reading the same candles as unitFeasible for
 * the unit containing minute `s`; `truth` is the range the printed interval is compared
 * with. Null when a candle it needs is missing or not positive (no observation).
 */
export async function stageResidual(field: Field, printed: Interval, s: number, period: Period, get: GetCandle): Promise<{ residualPp: number; truth: Interval } | null> {
  const u = Math.floor(s / period) * period;
  const cur = await get(period, u);
  if (!cur) return null;
  if (field === 'level') return { residualPp: levelResidual(printed, cur) * 100, truth: [cur.l, cur.h] };
  const lag = LAG_SECONDS[field];
  const first = Math.floor((u - lag) / period) * period;
  const last = Math.floor((u + period - 1 - lag) / period) * period;
  let lo = Infinity;
  let hi = -Infinity;
  for (let t = first; t <= last; t += period) {
    const c = await get(period, t);
    if (!c) return null;
    lo = Math.min(lo, c.l);
    hi = Math.max(hi, c.h);
  }
  const truth = achievablePp(cur, { l: lo, h: hi });
  return truth ? { residualPp: changeResidual(printed, truth), truth } : null;
}

/** Smallest τ (pp) making [a − τ, b + τ] overlap the achievable range. */
export function changeResidual(printedPp: Interval, achievable: Interval): number {
  const [a, b] = printedPp;
  if (a > achievable[1]) return a - achievable[1];
  if (b < achievable[0]) return achievable[0] - b;
  return 0;
}

/** 1.25× the largest residual, in pp, rounded up to 0.1 pp (with a guard against float noise). */
export function ruleTolerance(residualsPp: readonly number[]): number {
  if (residualsPp.length === 0) return 0;
  const raw = SAFETY_FACTOR * Math.max(...residualsPp);
  return Math.ceil(Number((raw * 10).toPrecision(12))) / 10;
}

export interface FieldCalibration {
  field: Field;
  n: number;
  maxResidualPp: number | null;
  /** The B6 rule's value. */
  rulePp: number | null;
  /** The value used: max(rule, default) (Q31); the default when there is no observation. */
  chosenPp: number;
  large: boolean;
}

export function calibrateField(field: Field, residualsPp: readonly number[]): FieldCalibration {
  const n = residualsPp.length;
  const rulePp = n ? ruleTolerance(residualsPp) : null;
  const chosenPp = Math.max(rulePp ?? 0, DEFAULTS_PP[field]);
  return {
    field,
    n,
    maxResidualPp: n ? Math.max(...residualsPp) : null,
    rulePp,
    chosenPp,
    large: rulePp !== null && rulePp > LARGE_FACTOR * DEFAULTS_PP[field],
  };
}

/**
 * Which rounding rules a printed number is consistent with, given the true minute's
 * candle range and no tolerance (intervals.ts intervalFor's shapes, 0 included). Evidence
 * for "measure each source's rounding rule" (T14); the method keeps the conservative union
 * unless every observation excludes the others. Weak for changes: their truth is the whole
 * achievable range, which most rules overlap.
 */
export function rulesConsistent(value: number, unit: number, truth: Interval): Record<Exclude<RoundingRule, 'union'>, boolean> {
  const ov = (a: Interval) => a[0] <= truth[1] && truth[0] <= a[1];
  return {
    round: ov([value - unit / 2, value + unit / 2]),
    truncate: ov(value === 0 ? [-unit, unit] : value > 0 ? [value, value + unit] : [value - unit, value]),
    floor: ov([value, value + unit]),
  };
}
