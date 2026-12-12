/**
 * One check, end to end (B3): OCR ×2 → source parser → candidates → matching → AFTER →
 * evidence bundle → cache by image SHA-256. Orchestration only: maths lives in match.ts,
 * after.ts and intervals.ts; I/O in coingecko.ts, ocr.ts and db.ts.
 *
 * The image is processed in memory and dropped; only its SHA-256 is kept (B4). File names
 * and metadata never reach this module: it receives bytes.
 */
import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { computeAfter, hoursAfter, parseEventPage, scanRemovals, type AfterResult, type LiquidityResult } from './after.ts';
import { bundleHash, BUNDLE_VERSION } from './bundle.ts';
import { findCandidates, type Candidate, type CandidateResult } from './candidates.ts';
import { buildSeries } from './series.ts';
import { CheckBudget, creditGuard, type Candle, type CoinGecko, type Timeframe } from './coingecko.ts';
import type { MethodConfig } from './config.ts';
import { getCheckByImage, insertCheckOnce, type Db, type StoredCheck } from './db.ts';
import { BudgetExceededError, CoinGeckoHttpError, DeadlineExceededError, OcrUnavailableError } from './errors.ts';
import { matchPools, planCalls, widthMinutes, listedEvidence, type CandleSource, type WindowEvidence, type Constraints, type MatchResult, type PoolTrace, type Window } from './match.ts';
import { twoPassOcr, type Cropper, type Vision } from './ocr.ts';
import { detectSource } from './sources/index.ts';
import type { Extraction, NumberField, SourceParser } from './sources/types.ts';

export const CHECK_DEADLINE_MS = 30_000;
/** The credit guard may not eat the check's time: after this it uses the stored snapshot. */
export const CREDIT_GUARD_MS = 2_000;
const NETWORK = 'solana';

export type CheckState = 'DATED' | 'SEVERAL' | 'CANT_DATE';

export interface CheckDeps {
  db: Db;
  cg: CoinGecko;
  vision: Vision | null;
  cropper: Cropper;
  parsers: readonly SourceParser[];
  method: MethodConfig;
  methodVersion: string;
  creditFloor: number;
  now?: () => number;
  newId?: () => string;
  /** TEST ONLY (TEST_DATA_TIMEOUT): the CoinGecko deadline passes once OCR is done; stored results are not reused. */
  testDataTimeout?: boolean;
  /** Called as the pipeline enters each stage (the app's progress view polls it; builder, Dec 11). */
  onStage?: (stage: CheckStage, detail: StageDetail) => void;
}

/**
 * What a stage can show while it runs (v3 Checking screen), accumulated: the regions the parser
 * read (coordinates in the image, never their text) with the image size, then how many pools
 * share the ticker and how many were kept (counts, never the ticker). Real values from the pipeline, nothing estimated.
 */
export interface StageDetail {
  image?: { width: number; height: number };
  regions?: Array<{ field: string; box: { x0: number; y0: number; x1: number; y1: number } }>;
  /** Pools whose base symbol is the ticker, before the address and pair checks. */
  named?: number;
  /** Pools kept for matching. */
  pools?: number;
}

/** Pipeline stages, in order. A check may end before the last one. */
export type CheckStage = 'reading' | 'finding_pool' | 'matching' | 'measuring_after';

export interface CheckWindow {
  start: string;
  end: string;
  width_minutes: number;
  token: string;
  pools: string[];
  constraints_used: number;
  weaker_fit: boolean;
  incomplete: boolean;
}

export interface CheckResult {
  id: string;
  state: CheckState;
  reason: string | null;
  windows: CheckWindow[];
  source: string | null;
  analysis_time: string;
  cached: boolean;
  bundle_hash: string;
  bundle: Record<string, unknown>;
  /** Data requests charged to this check (cache hits included). */
  calls: number;
}

/** Why no result could be produced (not a CAN'T DATE: the service itself failed). */
export class CheckError extends Error {
  readonly code: 'ocr_unavailable' | 'credit_floor' | 'data_timeout' | 'unreadable_image' | 'too_large';
  readonly status: number;
  constructor(code: CheckError['code'], status: number) {
    super(code);
    this.name = 'CheckError';
    this.code = code;
    this.status = status;
  }
}

/** Reasons that depend on a passing outage, so the result is not cached (Q19). */
const TRANSIENT = new Set(['data_timeout', 'data_unavailable']);

const iso = (s: number) => new Date(s * 1000).toISOString();

function windowOut(w: Window): CheckWindow {
  return {
    start: iso(w.start),
    end: iso(w.end),
    width_minutes: widthMinutes(w),
    token: w.token,
    pools: w.pools,
    constraints_used: w.constraintsUsed,
    weaker_fit: w.weakerFit,
    incomplete: w.incomplete,
  };
}

/**
 * Constraints from the extraction: a field counts only when read by both passes and in
 * agreement (B5), whatever the parser did.
 */
export function constraintsFrom(x: Extraction): { constraints: Constraints; usable: number } {
  const iv = (f: NumberField) => (f.status === 'read' && f.pass_agreement === 'agree' && f.interval ? f.interval : undefined);
  const constraints: Constraints = { changes: {} };
  // Market cap is used only for fixed-supply tokens (B6); supply is not known here, so it is not used.
  const level = iv(x.price_usd);
  if (level) constraints.level = level;
  const changes = { m5: iv(x.change_m5), h1: iv(x.change_h1), h6: iv(x.change_h6), h24: iv(x.change_h24) };
  for (const [k, v] of Object.entries(changes)) if (v) constraints.changes[k as keyof typeof changes] = v;
  const usable = (level ? 1 : 0) + Object.keys(constraints.changes).length;
  return { constraints, usable };
}

/** The read fields' boxes (both passes agreeing) and the image size, for the Checking screen. */
function stageRegions(x: Extraction, pass1: { width: number | null; height: number | null }): StageDetail {
  const regions: NonNullable<StageDetail['regions']> = [];
  const keys = ['price_usd', 'market_cap_usd', 'change_m5', 'change_h1', 'change_h6', 'change_h24'] as const;
  for (const k of keys) if (x[k].status === 'read' && x[k].box) regions.push({ field: k, box: x[k].box! });
  if (x.ticker.status === 'read' && x.ticker.box) regions.push({ field: 'pair', box: x.ticker.box });
  return { regions, ...(pass1.width && pass1.height ? { image: { width: pass1.width, height: pass1.height } } : {}) };
}

/** Malformed or unexpected CoinGecko bodies become a data error, never a 500. */
function asDataError(e: unknown): unknown {
  return e instanceof z.ZodError || e instanceof SyntaxError ? new CoinGeckoHttpError(200, 'malformed response') : e;
}

/** Candles fetched during the check, per pool and timeframe, reused by AFTER (B3 step 6). */
type CandleStore = Map<string, Record<Timeframe, Map<number, Candle>>>;

/** OHLCV through coingecko.ts. Refuses a response whose base token is not the requested token (no inversion). */
function candleSource(cg: CoinGecko, pool: string, token: string, budget: CheckBudget, store: CandleStore): CandleSource {
  return {
    async fetch(tf, before, limit) {
      let r;
      try {
        r = await cg.ohlcv(NETWORK, pool, tf, { token, beforeTimestamp: before, limit }, budget);
      } catch (e) {
        throw asDataError(e);
      }
      if (r.baseAddress !== token) throw new CoinGeckoHttpError(200, 'ohlcv base token is not the requested token');
      const s = store.get(pool) ?? { day: new Map(), hour: new Map(), minute: new Map() };
      store.set(pool, s);
      for (const c of r.candles) s[tf].set(c.t, c);
      return r.candles;
    },
  };
}

async function computeAfterFor(
  cg: CoinGecko,
  w: Window,
  candidate: Candidate,
  budget: CheckBudget,
  analysisTime: number,
  store: CandleStore,
): Promise<AfterResult> {
  const pool = w.pools[0]!;
  const src = candleSource(cg, pool, w.token, budget, store);
  // Minutes of the window: already fetched by the matching in almost every case.
  const have = store.get(pool)?.minute ?? new Map<number, Candle>();
  const wanted: number[] = [];
  for (let t = w.start; t <= w.end; t += 60) wanted.push(t);
  const minutes = wanted.every((t) => have.has(t)) ? wanted.map((t) => have.get(t)!) : await src.fetch('minute', w.end + 59, wanted.length);
  const hours: Candle[] = [];
  for (const call of planCalls(hoursAfter(w.end, analysisTime), 3600)) hours.push(...(await src.fetch('hour', call.before, call.limit)));

  const callIndex = budget.dataCalls.length;
  let multi: { data?: Array<{ attributes?: { base_token_price_usd?: string } }> };
  try {
    multi = (await cg.poolsMulti(NETWORK, [pool], budget)) as typeof multi;
  } catch (e) {
    throw asDataError(e);
  }
  const price = Number(multi.data?.[0]?.attributes?.base_token_price_usd);
  const fetchedAt = budget.dataCalls[callIndex]?.fetched_at;
  const now = Number.isFinite(price) && fetchedAt ? { price, at: Math.floor(Date.parse(fetchedAt) / 1000) } : null;

  const liquidity: LiquidityResult = await scanRemovals(
    candidate.dex,
    async (cursor, perPage) => {
      const res = await cg.liquidityEvents(NETWORK, pool, { kind: 'remove', perPage, cursor: cursor ?? undefined }, budget);
      if (res.status === 400) return null; // first page: not available for this DEX
      if (res.status !== 200) {
        if (cursor !== null) return null; // a later page failed: the sum so far is "at least"
        throw new CoinGeckoHttpError(res.status, 'liquidity_events');
      }
      try {
        return parseEventPage(JSON.parse(res.body));
      } catch (e) {
        throw asDataError(e);
      }
    },
    w.end + 60,
    analysisTime,
  );
  return computeAfter({ pool: { network: NETWORK, address: pool, dex: candidate.dex }, window: w, minutes, hours, now, analysisTime, liquidity });
}

/** Credit guard, bounded so a slow /key never eats the check's deadline. */
async function guardCredits(deps: CheckDeps): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((r) => {
    timer = setTimeout(() => r(null), CREDIT_GUARD_MS);
  });
  const result = await Promise.race([creditGuard(deps.cg, deps.creditFloor), timeout]).finally(() => clearTimeout(timer));
  if (result) return result.allowed;
  const remaining = deps.cg.creditsRemaining();
  return remaining === null || remaining >= deps.creditFloor;
}

function fromStored(row: StoredCheck): CheckResult {
  return { ...(JSON.parse(row.resultJson) as Omit<CheckResult, 'bundle'>), bundle: JSON.parse(row.bundleJson) as Record<string, unknown>, cached: true };
}

/**
 * Checks in progress, per database: identical concurrent uploads share one run. Stage listeners
 * are shared too, so a caller that joins a running check sees its current and later stages.
 */
interface Running {
  promise: Promise<CheckResult>;
  stage: CheckStage | null;
  detail: StageDetail;
  listeners: Set<(s: CheckStage, d: StageDetail) => void>;
}
const inFlight = new WeakMap<Db, Map<string, Running>>();

/** Run one check on image bytes. Cached results come back with `cached: true`. */
export async function runCheck(image: Uint8Array, deps: CheckDeps): Promise<CheckResult> {
  const imageSha256 = createHash('sha256').update(image).digest('hex');
  // Under the test flag every check runs, so the forced timeout is what comes back.
  const hit = deps.testDataTimeout ? null : getCheckByImage(deps.db, imageSha256);
  if (hit) return fromStored(hit);
  const running = inFlight.get(deps.db) ?? new Map<string, Running>();
  inFlight.set(deps.db, running);
  const pending = running.get(imageSha256);
  if (pending) {
    if (deps.onStage) {
      if (pending.stage) deps.onStage(pending.stage, pending.detail);
      pending.listeners.add(deps.onStage);
    }
    return { ...(await pending.promise), cached: true };
  }
  const entry: Running = { promise: undefined as unknown as Promise<CheckResult>, stage: null, detail: {}, listeners: new Set(deps.onStage ? [deps.onStage] : []) };
  const onStage = (s: CheckStage, d: StageDetail) => {
    entry.stage = s;
    entry.detail = { ...entry.detail, ...d };
    for (const l of entry.listeners) l(s, entry.detail);
  };
  entry.promise = runFresh(image, imageSha256, { ...deps, onStage }).finally(() => running.delete(imageSha256));
  running.set(imageSha256, entry);
  return entry.promise;
}

async function runFresh(image: Uint8Array, imageSha256: string, deps: CheckDeps): Promise<CheckResult> {
  const now = deps.now ?? Date.now;
  const startedMs = now();
  const analysisTime = Math.floor(startedMs / 1000);
  if (!(await guardCredits(deps))) throw new CheckError('credit_floor', 503);
  if (!deps.vision) throw new CheckError('ocr_unavailable', 503);

  const id = (deps.newId ?? randomUUID)();
  const budget = new CheckBudget(deps.method.max_calls_per_check, id, startedMs + CHECK_DEADLINE_MS);
  const store: CandleStore = new Map();

  let state: CheckState = 'CANT_DATE';
  let reason: string | null = null;
  let extraction: Extraction | null = null;
  let candidates: CandidateResult | null = null;
  let match: MatchResult | null = null;
  let after: AfterResult | null = null;
  let afterError: string | null = null;
  /** How We Know (B8): each printed interval beside CoinGecko's range, per listed window and pool. */
  let evidence: Array<{ start: string; end: string; pool: string; weaker_fit: boolean } & WindowEvidence> = [];
  let parser: SourceParser | null = null;

  let ocr;
  deps.onStage?.('reading', {});
  try {
    ocr = await twoPassOcr(
      image,
      deps.vision,
      deps.cropper,
      (pass1) => {
        parser = detectSource(pass1, deps.parsers);
        return parser?.headerBox(pass1) ?? null;
      },
      budget.deadlineMs,
    );
  } catch (e) {
    if (e instanceof DeadlineExceededError) throw new CheckError('data_timeout', 504);
    if (e instanceof OcrUnavailableError && e.code === 'bad_image') throw new CheckError('unreadable_image', 422);
    if (e instanceof OcrUnavailableError && e.code === 'too_large') throw new CheckError('too_large', 413);
    throw new CheckError('ocr_unavailable', 503);
  }
  // A second pass lost to the deadline or an outage is a service failure, not a result:
  // without it every number fails two-pass agreement, and caching that would pin a wrong refusal.
  if (ocr.pass2Status === 'timeout') throw new CheckError('data_timeout', 504);
  if (ocr.pass2Status === 'ocr_unavailable') throw new CheckError('ocr_unavailable', 503);
  if (deps.testDataTimeout) budget.shortenDeadline(now());
  const source = parser as SourceParser | null;
  if (!source) reason = 'unsupported_source';
  else {
    extraction = source.parse(ocr.pass1, ocr.pass2);
    const { constraints, usable } = constraintsFrom(extraction);
    // Solana only (builder, Dec 10): a page that names another chain, read by both passes, is
    // refused before any data call. An unread chain is never a reason to refuse.
    if (extraction.chain?.status === 'read' && extraction.chain.value !== 'solana') reason = 'unsupported_chain';
    else if (usable < deps.method.min_constraints) reason = 'too_few_readable_numbers';
    else {
      const ticker = extraction.ticker.status === 'read' ? extraction.ticker.value : null;
      deps.onStage?.('finding_pool', stageRegions(extraction, ocr.pass1));
      candidates = await findCandidates(
        deps.cg,
        { ticker, quote: extraction.quote_symbol.status === 'read' ? extraction.quote_symbol.value : null, fragments: extraction.address_fragments.map((f) => f.fragment) },
        budget,
        deps.method.max_candidates,
      );
      if (candidates.status !== 'ok') reason = candidates.reason;
      else {
        // Counts only, never the ticker: stage details carry no text from the screenshot.
        const narrowed = candidates.rejected.filter((x) => x.reason === 'fragment_mismatch' || x.reason === 'quote_mismatch').length;
        deps.onStage?.('matching', { named: candidates.candidates.length + narrowed, pools: candidates.candidates.length });
        match = await matchPools(
          candidates.candidates.map((c) => {
            const created = c.createdAt ? Date.parse(c.createdAt) / 1000 : Number.NaN;
            return { pool: c.pool, token: c.token, source: candleSource(deps.cg, c.pool, c.token, budget, store), createdAt: Number.isFinite(created) ? created : null };
          }),
          constraints,
          deps.method,
          analysisTime,
        );
        state = match.state;
        reason = match.reason;
        // Every listed window (CAN'T DATE lists some too), for each of its pools. A pool that
        // joined a window through the near-miss test fits only at the doubled tolerances: it is
        // shown at the factor it was found with, never as a pool without data.
        evidence = match.windows.flatMap((w) =>
          w.pools.map((pool) => {
            const e = listedEvidence(constraints, store.get(pool)?.minute ?? new Map(), w, deps.method);
            return { start: iso(w.start), end: iso(w.end), pool, weaker_fit: e.toleranceFactor !== 1, ...e };
          }),
        );
        if (state === 'DATED') {
          const w = match.windows[0]!;
          const cand = candidates.candidates.find((c) => c.pool === w.pools[0])!;
          deps.onStage?.('measuring_after', {});
          try {
            after = await computeAfterFor(deps.cg, w, cand, budget, analysisTime, store);
          } catch (e) {
            if (e instanceof BudgetExceededError) afterError = 'search_budget_exceeded';
            else if (e instanceof DeadlineExceededError) afterError = 'data_timeout';
            else if (e instanceof CoinGeckoHttpError) afterError = 'data_unavailable';
            else throw e;
          }
        }
      }
    }
  }

  const main = state === 'DATED' ? match?.windows[0] : undefined;
  const mainStore = main ? store.get(main.pools[0]!) : undefined;
  const chart = main && mainStore ? buildSeries(mainStore, { start: main.start, end: main.end }, analysisTime) : null;
  const windows = (match?.windows ?? []).map(windowOut);
  const bundle: Record<string, unknown> = {
    version: BUNDLE_VERSION,
    method_version: deps.methodVersion,
    analysis_time: iso(analysisTime),
    image_sha256: imageSha256,
    image_published: false,
    extraction: extraction ?? null,
    ocr: { pass2: ocr.pass2Status, header_box: ocr.headerBox },
    candidates: candidates ?? null,
    search: (match?.trace ?? []).map((t: PoolTrace) => ({ ...t, minuteWindows: t.minuteWindows.map(windowOut) })),
    state,
    reason,
    windows,
    evidence,
    after: after ?? null,
    // The hero chart's series (v3): real closes already fetched, at most 200 points; DATED only.
    chart: chart ?? null,
    after_error: afterError,
    data_calls: [...budget.dataCalls],
    issuer_pubkey: null,
  };
  const hash = bundleHash(bundle);
  const result: CheckResult = {
    id,
    state,
    reason,
    windows,
    source: source?.id ?? null,
    analysis_time: iso(analysisTime),
    cached: false,
    bundle_hash: hash,
    bundle,
    calls: budget.calls,
  };
  const transient = (reason !== null && TRANSIENT.has(reason)) || (afterError !== null && TRANSIENT.has(afterError));
  if (!transient) {
    const { bundle: _b, ...rest } = result;
    const stored = insertCheckOnce(deps.db, {
      id,
      imageSha256,
      createdAtMs: startedMs,
      resultJson: JSON.stringify(rest),
      bundleHash: hash,
      bundleJson: JSON.stringify(bundle),
    });
    if (stored.id !== id) return fromStored(stored); // another process stored this image first
  }
  return result;
}
