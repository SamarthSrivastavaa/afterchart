/**
 * Matching engine (B6). Interval feasibility on candle ranges, coarse to fine
 * (day → hour → minute) with sound relaxations, then windows and the result state.
 *
 * No I/O: candles come through an injected CandleSource (wired to coingecko.ts by the
 * check pipeline). Budget, deadline and HTTP errors from the source end the check as
 * CAN'T DATE with a reason code.
 *
 * Missing data is never evidence. Below the day level, a unit with no candle is "unknown"
 * (kept, counted as checking no constraint) unless it ends before the pool was created; a
 * window containing unknown minutes is marked incomplete and can never be DATED.
 */
import type { Candle, Timeframe } from './coingecko.ts';
import type { MethodConfig } from './config.ts';
import { BudgetExceededError, CoinGeckoHttpError, DeadlineExceededError } from './errors.ts';
import type { Interval } from './intervals.ts';

export type Horizon = 'm5' | 'h1' | 'h6' | 'h24';
export const HORIZONS: readonly Horizon[] = ['m5', 'h1', 'h6', 'h24'];
export const LAG_SECONDS: Record<Horizon, number> = { m5: 300, h1: 3600, h6: 21_600, h24: 86_400 };

const DAY = 86_400;
const HOUR = 3_600;
const MINUTE = 60;
const MAX_ROWS = 1000;

/** Printed constraints as intervals: level in USD, changes in percentage points. */
export interface Constraints {
  level?: Interval;
  changes: Partial<Record<Horizon, Interval>>;
}

export interface CandleSource {
  /** Candles with start <= beforeTimestamp (latest when undefined), newest `limit`, any order. */
  fetch(timeframe: Timeframe, beforeTimestamp: number | undefined, limit: number): Promise<Candle[]>;
}

export interface PoolInput {
  pool: string;
  token: string;
  source: CandleSource;
  /** Pool creation time (UTC seconds) from the search result; units ending before it have no record. */
  createdAt?: number | null;
}

export type MatchConfig = Pick<
  MethodConfig,
  | 'epsilon_level'
  | 'tau_pp'
  | 'w_max_minutes'
  | 'merge_gap_minutes'
  | 'max_feasible_hours_per_pool'
  | 'max_feasible_pools'
  | 'max_windows'
  | 'min_constraints'
  | 'near_miss_tolerance_factor'
  | 'near_miss_min_distance_minutes'
>;

/** A window of feasible minutes [start, end] (UTC minute starts, seconds). */
export interface Window {
  start: number;
  end: number;
  token: string;
  /** More than one pool when windows of the same token overlap ("uncertain between"). */
  pools: string[];
  /** Fewest constraints checked at any minute of the window (0 where the record is missing). */
  constraintsUsed: number;
  /** Some minutes in the window have no candle in CoinGecko's record. */
  incomplete: boolean;
  /** Appears only with tolerances doubled (near-miss test). */
  weakerFit: boolean;
}

export type ReasonCode =
  | 'no_match'
  | 'no_record'
  | 'too_many_moments'
  | 'too_many_hours'
  | 'too_many_tokens'
  | 'too_many_pools'
  | 'window_too_wide'
  | 'too_few_constraints_checked'
  | 'incomplete_record'
  | 'near_miss_inconclusive'
  | 'search_budget_exceeded'
  | 'data_timeout'
  | 'data_unavailable';

export interface PoolTrace {
  pool: string;
  token: string;
  /**
   * `not_reached`: the check ended before this pool's day candles arrived.
   * `ruled_out`: no day passed stage 0, even at doubled tolerances; nothing finer was fetched.
   * `days_only`: passed stage 0, but the check ended (pool cap, another pool's limit, an error) before its hours.
   * `searched`: hours, and minutes where feasible, were searched.
   * `incomplete`: too many feasible hours, but only because hours without a record count as
   *   possible (the known feasible hours are within max_feasible_hours_per_pool).
   */
  status: 'not_reached' | 'ruled_out' | 'days_only' | 'searched' | 'too_many_hours' | 'incomplete' | 'no_data';
  /** First and last day searched (UTC day starts). DATED means "within this range". */
  searchedFrom: number | null;
  searchedTo: number | null;
  feasibleDays: number[];
  feasibleHours: number[];
  /** Hours feasible under doubled tolerances (near-miss test). */
  nearMissHours: number[];
  /** Windows at the configured tolerances. */
  minuteWindows: Window[];
  /** Data calls made for this pool. */
  calls: number;
}

export interface MatchResult {
  state: 'DATED' | 'SEVERAL' | 'CANT_DATE';
  reason: ReasonCode | null;
  windows: Window[];
  trace: PoolTrace[];
}

// ---- widened constraints ---------------------------------------------------

/** Constraints after tolerances: level in USD, returns as fractions (0.05 = +5%). */
export interface Widened {
  level: Interval | null;
  returns: Array<{ lag: number; range: Interval }>;
}

export function widen(c: Constraints, cfg: MatchConfig, factor = 1): Widened {
  const eps = cfg.epsilon_level * factor;
  const level = c.level ? ([c.level[0] * (1 - eps), c.level[1] * (1 + eps)] as const) : null;
  const returns = HORIZONS.flatMap((h) => {
    const iv = c.changes[h];
    if (!iv) return [];
    const tau = cfg.tau_pp[h] * factor;
    return [{ lag: LAG_SECONDS[h], range: [(iv[0] - tau) / 100, (iv[1] + tau) / 100] as const }];
  });
  return { level, returns };
}

// ---- evidence for one listed window (How We Know, B8) ------------------------

export interface EvidenceRow {
  field: 'level' | Horizon;
  /** usd for the level, pp (percentage points) for changes. */
  unit: 'usd' | 'pp';
  /** The printed number as an interval (B5). */
  printed: Interval;
  /** After ε or τ (B6) at the window's tolerance factor: what each minute's range was compared with. */
  widened: Interval;
  /**
   * Over the window's fitting minutes where this constraint was checked: the level's
   * [min low, max high], or the union of each minute's achievable return over the lag
   * (pp). Null when it was checked at no fitting minute (never filled in).
   */
  data: Interval | null;
  /** Fitting minutes at which this constraint was checked (a change needs its lag candle). */
  checked: number;
}

export interface WindowEvidence {
  /** 1, or the near-miss factor for a weaker-fit window (found with doubled tolerances). */
  toleranceFactor: number;
  /** Minutes of the window where every checked constraint fits at that same minute (unitFeasible). */
  fittingMinutes: number;
  /** All minutes of the window, gap minutes merged into it included. */
  minutes: number;
  rows: EvidenceRow[];
}

/**
 * The fingerprint for a listed window and one of its pools: each printed constraint beside
 * CoinGecko's range at the minutes of the window that fit, from candles already loaded (no
 * data call). It re-runs the matcher's own minute test (unitFeasible, same widening), so a
 * judge can recompute every number from the bundle; minutes that do not fit (merged gaps,
 * another pool's half of an uncertain window) add nothing.
 */
export function windowEvidence(
  c: Constraints,
  minutes: ReadonlyMap<number, Candle>,
  w: { start: number; end: number },
  cfg: MatchConfig,
  factor = 1,
): WindowEvidence {
  const ws = widen(c, cfg, factor);
  const candles = minutes as Map<number, Candle>;
  const level = { lo: Infinity, hi: -Infinity, n: 0 };
  const changes = new Map<Horizon, { lo: number; hi: number; n: number }>(HORIZONS.filter((h) => c.changes[h]).map((h) => [h, { lo: Infinity, hi: -Infinity, n: 0 }]));
  let fitting = 0;
  let total = 0;
  for (let t = w.start; t <= w.end; t += MINUTE) {
    total++;
    if (!unitFeasible(candles, MINUTE, t, ws).ok) continue;
    fitting++;
    const cur = candles.get(t)!;
    if (c.level) {
      level.lo = Math.min(level.lo, cur.l);
      level.hi = Math.max(level.hi, cur.h);
      level.n++;
    }
    for (const [h, acc] of changes) {
      const lag = candles.get(t - LAG_SECONDS[h]);
      // Exactly unitFeasible's rule: without a positive lag candle the constraint is not checked.
      if (!lag || !(Math.min(lag.l, lag.h) > 0)) continue;
      const lo = (cur.l / lag.h - 1) * 100;
      const hi = (cur.h / lag.l - 1) * 100;
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) continue;
      acc.lo = Math.min(acc.lo, lo);
      acc.hi = Math.max(acc.hi, hi);
      acc.n++;
    }
  }
  const range = (a: { lo: number; hi: number; n: number }): Interval | null => (a.n > 0 && Number.isFinite(a.lo) && Number.isFinite(a.hi) ? [a.lo, a.hi] : null);
  const rows: EvidenceRow[] = [];
  if (c.level && ws.level) rows.push({ field: 'level', unit: 'usd', printed: c.level, widened: ws.level, data: range(level), checked: level.n });
  for (const [h, acc] of changes) {
    const iv = c.changes[h]!;
    const tau = cfg.tau_pp[h] * factor;
    rows.push({ field: h, unit: 'pp', printed: iv, widened: [iv[0] - tau, iv[1] + tau], data: range(acc), checked: acc.n });
  }
  return { toleranceFactor: factor, fittingMinutes: fitting, minutes: total, rows };
}

/**
 * Evidence for one pool of a listed window, at the tolerances it was found with: a weaker-fit
 * window at the near-miss factor, and a pool that joined a DATED window through the near-miss
 * test (it fits only there) at that factor too, rather than shown as a pool without data.
 */
export function listedEvidence(c: Constraints, minutes: ReadonlyMap<number, Candle>, w: Window, cfg: MatchConfig): WindowEvidence {
  const nm = cfg.near_miss_tolerance_factor;
  if (w.weakerFit) return windowEvidence(c, minutes, w, cfg, nm);
  const e = windowEvidence(c, minutes, w, cfg, 1);
  if (e.fittingMinutes > 0) return e;
  const loose = windowEvidence(c, minutes, w, cfg, nm);
  return loose.fittingMinutes > 0 ? loose : e;
}

// ---- feasibility at one resolution -----------------------------------------

function overlaps(a: Interval, b: Interval): boolean {
  return a[0] <= b[1] && b[0] <= a[1];
}

/**
 * Feasibility of the unit [s, s + period) given its candle. For a lag k, the earlier moment
 * t − k (t in the unit) falls in the units overlapping [s − k, s + period − k); their union
 * range bounds the achievable return, so the check is a relaxation of the minute-level check
 * and never prunes the true minute. A missing current candle gives ok: false here (callers
 * decide whether that means "no record" or "unknown"); a missing lag candle skips that
 * constraint, which is not counted as used.
 */
export function unitFeasible(
  candles: Map<number, Candle>,
  period: number,
  s: number,
  w: Widened,
): { ok: boolean; used: number } {
  const cur = candles.get(s);
  if (!cur) return { ok: false, used: 0 };
  let used = 0;
  if (w.level) {
    if (!overlaps([cur.l, cur.h], w.level)) return { ok: false, used };
    used += 1;
  }
  for (const { lag, range } of w.returns) {
    const first = Math.floor((s - lag) / period) * period;
    const last = Math.floor((s + period - 1 - lag) / period) * period;
    let lo = Infinity;
    let hi = -Infinity;
    let complete = true;
    for (let u = first; u <= last; u += period) {
      const c = candles.get(u);
      if (!c) {
        complete = false;
        break;
      }
      lo = Math.min(lo, c.l);
      hi = Math.max(hi, c.h);
    }
    if (!complete || lo <= 0) continue;
    const achievable: Interval = [cur.l / hi - 1, cur.h / lo - 1];
    if (!overlaps(achievable, range)) return { ok: false, used };
    used += 1;
  }
  return { ok: true, used };
}

export interface Verdict {
  t: number;
  used: number;
  unknown: boolean;
}

/**
 * Evaluate units below the day level. Units after `nowS` are skipped; a unit without a
 * candle is infeasible only when it ends before the pool's creation, otherwise unknown.
 */
function evaluate(
  candles: Map<number, Candle>,
  period: number,
  units: number[],
  w: Widened,
  createdAt: number | null,
  nowS: number,
): Verdict[] {
  const out: Verdict[] = [];
  for (const u of units) {
    if (u > nowS) continue;
    if (!candles.has(u)) {
      if (createdAt !== null && u + period <= createdAt) continue;
      out.push({ t: u, used: 0, unknown: true });
      continue;
    }
    const r = unitFeasible(candles, period, u, w);
    if (r.ok) out.push({ t: u, used: r.used, unknown: false });
  }
  return out;
}

// ---- fetch planning ----------------------------------------------------------

/**
 * Cover the needed unit starts with as few calls as possible, each returning at most
 * `maxRows` candles ending at `before`. Greedy from the newest needed unit, which is optimal
 * for covering points on a line with fixed-length windows. `before` = last start + period − 1,
 * so the result does not depend on whether the endpoint's bound is inclusive (the T02 probe
 * shows a candle starting just before `before_timestamp` is returned).
 */
export function planCalls(needed: Iterable<number>, period: number, maxRows = MAX_ROWS): Array<{ before: number; limit: number }> {
  const units = [...new Set(needed)].sort((a, b) => b - a);
  const calls: Array<{ before: number; limit: number }> = [];
  let i = 0;
  while (i < units.length) {
    const newest = units[i]!;
    const oldestAllowed = newest - (maxRows - 1) * period;
    let oldest = newest;
    while (i < units.length && units[i]! >= oldestAllowed) {
      oldest = units[i]!;
      i++;
    }
    calls.push({ before: newest + period - 1, limit: (newest - oldest) / period + 1 });
  }
  return calls;
}

function unitsIn(from: number, toExcl: number, period: number): number[] {
  const out: number[] = [];
  for (let u = Math.floor(from / period) * period; u < toExcl; u += period) out.push(u);
  return out;
}

// ---- windows -----------------------------------------------------------------

/**
 * Merge feasible minutes into windows when consecutive minute starts are at most
 * `gapMinutes` apart (B6: "the gap is 2 minutes or less"; at most one minute between).
 */
export function mergeMinutes(minutes: Verdict[], gapMinutes: number, token: string, pool: string, weakerFit = false): Window[] {
  const sorted = [...minutes].sort((a, b) => a.t - b.t);
  const out: Window[] = [];
  for (const m of sorted) {
    const last = out[out.length - 1];
    if (last && m.t - last.end <= gapMinutes * MINUTE) {
      last.end = m.t;
      last.constraintsUsed = Math.min(last.constraintsUsed, m.used);
      last.incomplete ||= m.unknown;
    } else {
      out.push({ start: m.t, end: m.t, token, pools: [pool], constraintsUsed: m.used, incomplete: m.unknown, weakerFit });
    }
  }
  return out;
}

/** Windows of the same token that overlap or lie within the same gap count as one moment (B6). */
export function mergeMoments(windows: Window[], gapMinutes: number): Window[] {
  const byToken = new Map<string, Window[]>();
  for (const w of windows) byToken.set(w.token, [...(byToken.get(w.token) ?? []), w]);
  const out: Window[] = [];
  for (const list of byToken.values()) {
    list.sort((a, b) => a.start - b.start);
    let last: Window | null = null;
    for (const w of list) {
      if (last && w.start - last.end <= gapMinutes * MINUTE) {
        last.end = Math.max(last.end, w.end);
        last.pools = [...new Set([...last.pools, ...w.pools])];
        last.constraintsUsed = Math.min(last.constraintsUsed, w.constraintsUsed);
        last.incomplete ||= w.incomplete;
        last.weakerFit &&= w.weakerFit;
      } else {
        last = { ...w, pools: [...w.pools] };
        out.push(last);
      }
    }
  }
  return out.sort((a, b) => a.start - b.start || (a.token < b.token ? -1 : a.token > b.token ? 1 : 0));
}

/** Minutes between two windows (0 when they overlap or touch). */
export function distanceMinutes(a: Window, b: Window): number {
  return Math.max(0, b.start - a.end, a.start - b.end) / MINUTE;
}

export function widthMinutes(w: Window): number {
  return (w.end - w.start) / MINUTE + 1;
}

// ---- one pool ----------------------------------------------------------------

interface PoolState {
  input: PoolInput;
  createdAt: number | null;
  trace: PoolTrace;
  candles: Record<Timeframe, Map<number, Candle>>;
  /** Units already requested (present or not), so absent units are never re-requested. */
  requested: Record<Timeframe, Set<number>>;
  daysNormal: number[];
  daysDoubled: number[];
  hoursNormal: number[];
  hoursDoubled: number[];
  /** Feasible hours that have a candle (hoursNormal minus unknown hours). */
  knownHoursNormal: number;
}

const PERIOD: Record<Timeframe, number> = { day: DAY, hour: HOUR, minute: MINUTE };

async function load(st: PoolState, tf: Timeframe, needed: number[], nowS: number): Promise<void> {
  const period = PERIOD[tf];
  const missing = needed.filter((u) => u <= nowS && !st.requested[tf].has(u));
  const calls = planCalls(missing, period);
  for (const call of calls) {
    const newest = call.before - period + 1;
    for (let k = 0; k < call.limit; k++) st.requested[tf].add(newest - k * period);
  }
  st.trace.calls += calls.length;
  // Calls within a stage are independent; results go into a map, so order does not matter.
  const results = await Promise.all(calls.map((call) => st.input.source.fetch(tf, call.before, call.limit)));
  for (const list of results) for (const c of list) st.candles[tf].set(c.t, c);
}

/** Units of `period` inside the given coarser units. */
function children(parents: number[], parentPeriod: number, period: number): number[] {
  return parents.flatMap((p) => unitsIn(p, p + parentPeriod, period));
}

/** Units needed to evaluate `units` and their lags. */
function withLags(units: number[], period: number, w: Widened): number[] {
  const out = new Set(units);
  for (const u of units) {
    for (const { lag } of w.returns) {
      for (const l of unitsIn(u - lag, u + period - lag, period)) out.add(l);
    }
  }
  return [...out];
}

function newPoolState(input: PoolInput): PoolState {
  return {
    input,
    createdAt: input.createdAt ?? null,
    trace: {
      pool: input.pool,
      token: input.token,
      status: 'not_reached',
      searchedFrom: null,
      searchedTo: null,
      feasibleDays: [],
      feasibleHours: [],
      nearMissHours: [],
      minuteWindows: [],
      calls: 0,
    },
    candles: { day: new Map(), hour: new Map(), minute: new Map() },
    requested: { day: new Set(), hour: new Set(), minute: new Set() },
    daysNormal: [],
    daysDoubled: [],
    hoursNormal: [],
    hoursDoubled: [],
    knownHoursNormal: 0,
  };
}

/** Stage 0's verdict on a pool's day candles: days feasible at the configured and the doubled tolerances. */
export function feasibleDays(days: Map<number, Candle>, normal: Widened, doubled: Widened): { normal: number[]; doubled: number[] } {
  const all = [...days.keys()].sort((a, b) => a - b);
  return {
    normal: all.filter((d) => unitFeasible(days, DAY, d, normal).ok),
    doubled: all.filter((d) => unitFeasible(days, DAY, d, doubled).ok),
  };
}

/**
 * Stage 0 for one pool: day candles, one call (about 6 months; older history is not searched).
 * A pool with no day feasible even at doubled tolerances is ruled out: it can hold neither a
 * window nor a near-miss window. The state is registered by the caller first, so its trace
 * survives errors.
 */
async function stageZero(st: PoolState, normal: Widened, doubled: Widened): Promise<void> {
  st.trace.calls += 1;
  for (const c of await st.input.source.fetch('day', undefined, MAX_ROWS)) st.candles.day.set(c.t, c);
  const allDays = [...st.candles.day.keys()].sort((a, b) => a - b);
  if (allDays.length === 0) {
    st.trace.status = 'no_data';
    return;
  }
  st.trace.searchedFrom = allDays[0]!;
  st.trace.searchedTo = allDays[allDays.length - 1]!;
  ({ normal: st.daysNormal, doubled: st.daysDoubled } = feasibleDays(st.candles.day, normal, doubled));
  st.trace.feasibleDays = [...st.daysNormal];
  // Days after the last day candle are not searched (no trade indexed since). Searching them as
  // unknown would let any quiet decoy pool of the ticker block every check; the trade-off is open
  // as Q47 (docs/decisions/questions.md).
  st.trace.status = st.daysDoubled.length === 0 ? 'ruled_out' : 'days_only';
}

/**
 * Stage 1: hour candles across the doubled-feasible days (a superset of the feasible days)
 * and their lags, so the near-miss test needs no second hour pass.
 */
async function stageOne(st: PoolState, normal: Widened, doubled: Widened, nowS: number): Promise<void> {
  const hourUnitsDoubled = children(st.daysDoubled, DAY, HOUR);
  await load(st, 'hour', withLags(hourUnitsDoubled, HOUR, doubled), nowS);
  const verdicts = evaluate(st.candles.hour, HOUR, children(st.daysNormal, DAY, HOUR), normal, st.createdAt, nowS);
  st.hoursNormal = verdicts.map((v) => v.t);
  st.knownHoursNormal = verdicts.filter((v) => !v.unknown).length;
  st.hoursDoubled = evaluate(st.candles.hour, HOUR, hourUnitsDoubled, doubled, st.createdAt, nowS).map((v) => v.t);
  st.trace.feasibleHours = st.hoursNormal;
  st.trace.nearMissHours = st.hoursDoubled;
  st.trace.status = 'searched';
}

/** Stage-0 calls in flight at once (the 400/min bucket in coingecko.ts still paces them). */
const STAGE0_CONCURRENCY = 6;

async function minuteWindows(st: PoolState, hours: number[], w: Widened, gap: number, weakerFit: boolean, nowS: number): Promise<Window[]> {
  const minuteUnits = children(hours, HOUR, MINUTE);
  await load(st, 'minute', withLags(minuteUnits, MINUTE, w), nowS);
  const verdicts = evaluate(st.candles.minute, MINUTE, minuteUnits, w, st.createdAt, nowS);
  return mergeMinutes(verdicts, gap, st.input.token, st.input.pool, weakerFit);
}

// ---- the check -----------------------------------------------------------------

function cantDate(reason: ReasonCode, trace: PoolTrace[], windows: Window[] = []): MatchResult {
  return { state: 'CANT_DATE', reason, windows, trace };
}

/**
 * Search every candidate pool and decide the state (B6, "Windows and state").
 * `nowS` is the analysis time: units after it are never searched.
 */
export async function matchPools(pools: PoolInput[], c: Constraints, cfg: MatchConfig, nowS: number): Promise<MatchResult> {
  const normal = widen(c, cfg, 1);
  const doubled = widen(c, cfg, cfg.near_miss_tolerance_factor);
  const gap = cfg.merge_gap_minutes;
  const states: PoolState[] = [];
  const traces = () => states.map((s) => s.trace);
  try {
    // Stage 0 on every candidate before the cap applies (builder decision, Dec 10): only pools
    // with a day feasible at doubled tolerances, or with no record
    // at all (which may hide a match), count toward max_feasible_pools.
    for (const p of pools) states.push(newPoolState(p));
    for (let i = 0; i < states.length; i += STAGE0_CONCURRENCY) {
      // Settle the whole batch before reacting to a failure, so no call is still running (and
      // writing to the trace or the budget's call log) after this function has returned.
      const settled = await Promise.allSettled(states.slice(i, i + STAGE0_CONCURRENCY).map((st) => stageZero(st, normal, doubled)));
      const failure = settled.find((r): r is PromiseRejectedResult => r.status === 'rejected');
      if (failure) throw failure.reason;
    }
    const live = states.filter((s) => s.trace.status !== 'ruled_out');
    if (live.length > cfg.max_feasible_pools) {
      return cantDate(new Set(live.map((s) => s.input.token)).size === 1 ? 'too_many_pools' : 'too_many_tokens', traces());
    }
    for (const st of live) {
      if (st.trace.status !== 'days_only') continue;
      await stageOne(st, normal, doubled, nowS);
      if (st.knownHoursNormal > cfg.max_feasible_hours_per_pool) {
        st.trace.status = 'too_many_hours';
        return cantDate('too_many_hours', traces());
      }
      if (st.hoursNormal.length > cfg.max_feasible_hours_per_pool) {
        st.trace.status = 'incomplete';
        return cantDate('incomplete_record', traces());
      }
      st.trace.minuteWindows = await minuteWindows(st, st.hoursNormal, normal, gap, false, nowS);
    }
    const moments = mergeMoments(
      states.flatMap((s) => s.trace.minuteWindows),
      gap,
    );

    if (moments.length === 0) return cantDate(states.every((s) => s.trace.status === 'no_data') ? 'no_record' : 'no_match', traces());
    if (moments.length > cfg.max_windows) return cantDate('too_many_moments', traces(), moments);
    if (moments.length > 1) return { state: 'SEVERAL', reason: null, windows: moments, trace: traces() };

    const main = moments[0]!;
    if (widthMinutes(main) > cfg.w_max_minutes) return cantDate('window_too_wide', traces(), moments);
    // A pool without any record may hide a match: never DATED then.
    if (main.incomplete || states.some((s) => s.trace.status === 'no_data')) return cantDate('incomplete_record', traces(), moments);
    if (main.constraintsUsed < cfg.min_constraints) return cantDate('too_few_constraints_checked', traces(), moments);

    // Near-miss test: tolerances doubled. Any other token's window (at any distance), or a
    // window more than 30 min away, makes the result SEVERAL with that window marked weaker fit.
    if (states.some((s) => s.hoursDoubled.length > cfg.max_feasible_hours_per_pool)) {
      return cantDate('near_miss_inconclusive', traces(), moments);
    }
    const loose: Window[] = [];
    for (const st of states) {
      if (st.trace.status !== 'searched') continue;
      loose.push(...(await minuteWindows(st, st.hoursDoubled, doubled, gap, true, nowS)));
    }
    const extra: Window[] = [];
    for (const w of mergeMoments(loose, gap)) {
      const far = distanceMinutes(w, main) > cfg.near_miss_min_distance_minutes;
      if (w.token === main.token && !far) {
        main.pools = [...new Set([...main.pools, ...w.pools])]; // another pool of the token, same moment
        main.incomplete ||= w.incomplete;
      } else {
        extra.push(w);
      }
    }
    if (main.incomplete) return cantDate('incomplete_record', traces(), [main, ...extra]);
    if (extra.length === 0) return { state: 'DATED', reason: null, windows: [main], trace: traces() };
    const all = [main, ...extra];
    if (all.length > cfg.max_windows) return cantDate('too_many_moments', traces(), all);
    return { state: 'SEVERAL', reason: null, windows: all, trace: traces() };
  } catch (e) {
    if (e instanceof BudgetExceededError) return cantDate('search_budget_exceeded', traces());
    if (e instanceof DeadlineExceededError) return cantDate('data_timeout', traces());
    if (e instanceof CoinGeckoHttpError) return cantDate('data_unavailable', traces());
    throw e;
  }
}

/** Market cap → price interval, only for fixed-supply tokens (B6); the caller decides. */
export function levelFromMarketCap(mcap: Interval, totalSupply: number): Interval | null {
  if (!(totalSupply > 0)) return null;
  const lo = mcap[0] / totalSupply;
  const hi = mcap[1] / totalSupply;
  return [lo - Math.abs(lo) * 1e-12, hi + Math.abs(hi) * 1e-12];
}
