/**
 * T05 minimum matching experiment (gate G1, part 1). Throwaway by design.
 *
 * For each hand-typed case in scripts/mini-match/cases/*.json, scan 24 h of minute
 * candles with the B6 minute rule (match.ts unitFeasible), print the feasible windows,
 * and check whether the true minute falls in a window of 30 min or less. When it does
 * not, the per-horizon lines show printed versus computed values at T* and T* − 1 min,
 * to look for %-change semantics (rolling vs candle-based).
 *
 * Usage (repo root, dev captures only, key in the environment):
 *   $env:COINGECKO_API_KEY = $env:CG
 *   npx tsx scripts/mini-match/run.ts [--subscript additional|total] [--plus-omitted] [--cases <dir>]
 *
 * Scan range: the 24 h ending now, or ending at `scan_end_utc` if a case sets it.
 * A case may also set `subscript` and `plus_omitted` (they override the flags).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseIsoUtc } from '../../benchmark/runner/manifest.ts';
import { CheckBudget, createCoinGecko, type Candle } from '../../backend/src/coingecko.ts';
import { loadMethodConfig } from '../../backend/src/config.ts';
import { openDb } from '../../backend/src/db.ts';
import { parsePrinted, type SubscriptConvention } from '../../backend/src/intervals.ts';
import { HORIZONS, LAG_SECONDS, mergeMinutes, planCalls, unitFeasible, widen, widthMinutes, type Constraints, type Horizon } from '../../backend/src/match.ts';

const FORBIDDEN = /(^|[\\/])(test|transforms|ground_truth|[^\\/]*private[^\\/]*)([\\/]|$)/i;
const PRINTED_KEYS = new Set(['price', 'm5', 'h1', 'h6', 'h24']);
const DISPLAY_LAG_S = 120; // PROTOCOL section 2, L

interface Case {
  capture_id: string;
  network: string;
  pool: string;
  token: string;
  /** Ground truth, used only to score the experiment (dev captures). */
  t_star_utc: string;
  printed: Partial<Record<'price' | Horizon, string>>;
  scan_end_utc?: string;
  subscript?: SubscriptConvention;
  plus_omitted?: boolean;
}

function fail(msg: string): never {
  console.error(msg);
  process.exit(2);
}

function flagValue(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  if (i < 0) return undefined;
  const v = process.argv[i + 1];
  if (!v || v.startsWith('--')) fail(`${name} needs a value`);
  return v;
}

const subscriptFlag = flagValue('--subscript');
if (subscriptFlag !== undefined && subscriptFlag !== 'additional' && subscriptFlag !== 'total') fail('--subscript must be additional or total');
const plusOmittedFlag = process.argv.includes('--plus-omitted');
const casesArg = flagValue('--cases');
const casesPath = resolve(casesArg ?? fileURLToPath(new URL('./cases/', import.meta.url)));
if (FORBIDDEN.test(casesPath)) fail('Refusing to read test, ground-truth or private material before the freeze.');
if (!existsSync(casesPath)) fail(`No such folder: ${casesPath}`);

const apiKey = process.env.COINGECKO_API_KEY;
if (!apiKey) fail('Set COINGECKO_API_KEY first (in a new window: $env:COINGECKO_API_KEY = "<key>").');

/** Validate one case file; returns an error message or the case. */
function readCase(file: string): Case | string {
  let c: Case;
  try {
    c = JSON.parse(readFileSync(resolve(casesPath, file), 'utf8').replace(/^﻿/, '')) as Case;
  } catch {
    return 'not valid JSON';
  }
  for (const k of ['capture_id', 'network', 'pool', 'token', 't_star_utc'] as const) {
    if (typeof c[k] !== 'string' || !c[k] || c[k].includes('<')) return `${k} is missing or still a placeholder`;
  }
  if (parseIsoUtc(c.t_star_utc) === null) return 't_star_utc must be UTC to the second, e.g. 2026-12-08T16:45:30Z';
  if (c.scan_end_utc !== undefined && parseIsoUtc(c.scan_end_utc) === null) return 'scan_end_utc must be UTC to the second';
  if (!c.printed || typeof c.printed !== 'object') return 'printed is missing';
  const bad = Object.keys(c.printed).filter((k) => !PRINTED_KEYS.has(k));
  if (bad.length) return `unknown printed fields ${bad.join(', ')} (use price, m5, h1, h6, h24)`;
  if (c.subscript !== undefined && c.subscript !== 'additional' && c.subscript !== 'total') return 'subscript must be additional or total';
  return c;
}

const files = readdirSync(casesPath).filter((f) => f.endsWith('.json') && !f.startsWith('example'));
if (files.length === 0) fail('No cases. Copy scripts/mini-match/cases/example.json to <capture_id>.json and fill it in.');

const cfg = loadMethodConfig().config;
const baseUrl = process.env.COINGECKO_BASE_URL ?? 'https://pro-api.coingecko.com/api/v3';
const cg = createCoinGecko({ apiKey, baseUrl, db: openDb(':memory:') });
const iso = (s: number) => new Date(s * 1000).toISOString().replace('.000Z', 'Z');
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
const num = (x: number) => x.toPrecision(6);

let passes = 0;
let errors = 0;
for (const file of files) {
  const c = readCase(file);
  if (typeof c === 'string') {
    console.log(`\n=== ${file}: ERROR ${c} (counted as a miss)`);
    errors++;
    continue;
  }
  try {
    if (await runCase(c)) passes++;
  } catch (e) {
    console.log(`ERROR ${e instanceof Error ? e.message : String(e)} (counted as a miss)`);
    errors++;
  }
}
console.log(`\nG1 part 1 (mini experiment): ${passes} of ${files.length} cases put T* in a window of 30 min or less (need 2 of 3).`);
process.exitCode = errors ? 1 : 0;

async function runCase(c: Case): Promise<boolean> {
  console.log(`\n=== ${c.capture_id} (${c.pool})`);
  const subscript = c.subscript ?? (subscriptFlag as SubscriptConvention | undefined);
  const plusOmitted = c.plus_omitted ?? plusOmittedFlag;

  const constraints: Constraints = { changes: {} };
  if (c.printed.price) {
    const p = parsePrinted(c.printed.price, { kind: 'level', subscript });
    if (p) constraints.level = p.interval;
    console.log(`price ${c.printed.price} -> ${p ? `[${num(p.interval[0])}, ${num(p.interval[1])}]` : 'UNREADABLE'}`);
  }
  for (const h of HORIZONS) {
    const raw = c.printed[h];
    if (!raw) continue;
    const p = parsePrinted(raw, { kind: 'change', plusOmitted });
    if (p) constraints.changes[h] = p.interval;
    console.log(`${h.padEnd(5)} ${raw} -> ${p ? `[${p.interval[0].toFixed(4)}, ${p.interval[1].toFixed(4)}] pp` : 'UNREADABLE'}`);
  }

  const tStar = parseIsoUtc(c.t_star_utc)!;
  const end = Math.floor((c.scan_end_utc ? parseIsoUtc(c.scan_end_utc)! : Date.now() / 1000) / 60) * 60;
  const start = end - 24 * 3600;
  if (tStar < start || tStar >= end + 60) console.log(`WARNING: T* ${c.t_star_utc} is outside the scan range; set scan_end_utc.`);

  // Minutes to evaluate, their lags, and T* − 24 h for the G1 coverage line.
  const w = widen(constraints, cfg);
  const scan: number[] = [];
  for (let t = start; t <= end; t += 60) scan.push(t);
  const trueMinute = Math.floor(tStar / 60) * 60;
  const needed = new Set(scan);
  for (const t of scan) for (const r of w.returns) needed.add(t - r.lag);
  for (let t = trueMinute - 24 * 3600; t <= trueMinute; t += 60) needed.add(t);
  const budget = new CheckBudget(60);
  const candles = new Map<number, Candle>();
  let baseWarned = false;
  for (const call of planCalls(needed, 60)) {
    const r = await cg.ohlcv(c.network, c.pool, 'minute', { token: c.token, beforeTimestamp: call.before, limit: call.limit }, budget);
    if (r.baseAddress && r.baseAddress !== c.token && !baseWarned) {
      console.log(`WARNING: base token is ${r.baseAddress}, not ${c.token}`);
      baseWarned = true;
    }
    for (const k of r.candles) candles.set(k.t, k);
  }
  let present = 0;
  for (let t = trueMinute - 24 * 3600; t <= trueMinute; t += 60) if (candles.has(t)) present++;
  console.log(`G1 coverage: minute candles present in [T* - 24 h, T*]: ${present} of 1441`);

  const ok = scan.flatMap((t) => {
    const r = unitFeasible(candles, 60, t, w);
    return r.ok ? [{ t, used: r.used, unknown: false }] : [];
  });
  const windows = mergeMinutes(ok, cfg.merge_gap_minutes, c.token, c.pool);
  console.log(`calls ${budget.calls}; ${windows.length} window(s):`);
  for (const win of windows) {
    const hit = win.start <= trueMinute && trueMinute <= win.end;
    console.log(`  ${iso(win.start)} .. ${iso(win.end)}  ${widthMinutes(win)} min, ${win.constraintsUsed} constraints${hit ? '  <- contains T*' : ''}`);
  }
  const hit = windows.find((win) => win.start <= trueMinute && trueMinute <= win.end);
  const pass = !!hit && widthMinutes(hit) <= 30;
  const protocolHit = windows.some((win) => win.start <= tStar && tStar - DISPLAY_LAG_S < win.end + 60);
  console.log(pass ? 'PASS: true minute in a window of 30 min or less' : 'MISS');
  console.log(`(protocol rule: a window overlaps [T* - 120 s, T*]: ${protocolHit ? 'yes' : 'no'})`);

  for (const t of [trueMinute, trueMinute - 60]) diagnose(t, t === trueMinute ? 'T*' : 'T* - 1 min', candles, constraints, w);
  return pass;
}

/** Printed vs computed at one minute: the T05 failure branch. */
function diagnose(t: number, label: string, candles: Map<number, Candle>, constraints: Constraints, w: ReturnType<typeof widen>) {
  const cur = candles.get(t);
  if (!cur) {
    console.log(`at ${label} ${iso(t)}: no candle`);
    return;
  }
  console.log(`at ${label} ${iso(t)}: candle low ${num(cur.l)} high ${num(cur.h)}`);
  if (w.level) {
    const ok = cur.l <= w.level[1] && w.level[0] <= cur.h;
    console.log(`  level   printed+eps [${num(w.level[0])}, ${num(w.level[1])}]  ${ok ? 'ok' : 'REJECTS'}`);
  }
  for (const h of HORIZONS) {
    const iv = constraints.changes[h];
    if (!iv) continue;
    const lag = candles.get(t - LAG_SECONDS[h]);
    const tau = cfg.tau_pp[h];
    if (!lag) {
      console.log(`  ${h.padEnd(5)} no lag candle (constraint skipped)`);
      continue;
    }
    const rolling: [number, number] = [cur.l / lag.h - 1, cur.h / lag.l - 1];
    const ok = rolling[0] * 100 <= iv[1] + tau && iv[0] - tau <= rolling[1] * 100;
    // Candle-based alternative: change since the open of the aligned bucket (UTC 00:00 for 24 h).
    const bucket = candles.get(Math.floor(t / LAG_SECONDS[h]) * LAG_SECONDS[h]);
    const aligned = bucket ? pct(cur.c / bucket.o - 1) : 'n/a';
    console.log(
      `  ${h.padEnd(5)} printed±tau [${(iv[0] - tau).toFixed(3)}, ${(iv[1] + tau).toFixed(3)}] pp; rolling [${pct(rolling[0])}, ${pct(rolling[1])}] ${ok ? 'ok' : 'REJECTS'}; close-to-close ${pct(cur.c / lag.c - 1)}; since aligned ${h} open ${aligned}`,
    );
  }
}
