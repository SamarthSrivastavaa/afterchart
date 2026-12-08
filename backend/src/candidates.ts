/**
 * Candidate pools (B6 "Candidates"). Search by ticker (pages 1–2), keep pools whose base
 * token symbol equals the ticker, filter by any visible address fragment, apply the cap.
 * The engine never silently picks a pool: more than `maxCandidates` remaining pools end the
 * check as CAN'T DATE (docs/decisions/questions.md Q12, Q16).
 *
 * The selection is a pure function over parsed search results; CoinGecko calls go through
 * coingecko.ts. Every pool seen is kept as evidence (B8: candidates with rejection reasons).
 */
import { z } from 'zod';
import type { CheckBudget, CoinGecko } from './coingecko.ts';
import { BudgetExceededError, CoinGeckoHttpError, DeadlineExceededError } from './errors.ts';

export const SEARCH_PAGE_SIZE = 20;
/** A fragment must show at least this many address characters to count as evidence. */
export const MIN_FRAGMENT_CHARS = 6;

export type AddressFragment = { kind: 'full'; address: string } | { kind: 'ends'; prefix: string; suffix: string };

export interface SearchPool {
  pool: string;
  name: string;
  dex: string;
  baseToken: string;
  baseSymbol: string;
  quoteToken: string;
  quoteSymbol: string;
  reserveUsd: number | null;
  createdAt: string | null;
}

export interface Candidate extends SearchPool {
  /** The `token` parameter for OHLCV: the screenshot's token, so prices are never inverted. */
  token: string;
}

export type CandidateReason =
  | 'no_ticker'
  | 'no_pools_for_ticker'
  | 'address_not_found'
  | 'too_many_tokens'
  | 'too_many_pools'
  | 'search_budget_exceeded'
  | 'data_timeout'
  | 'data_unavailable';

export type RejectionReason = 'symbol_mismatch' | 'ticker_is_quote' | 'fragment_mismatch';

export type Rejection = SearchPool & { reason: RejectionReason };

export interface CandidateResult {
  status: 'ok' | 'cant_date';
  reason: CandidateReason | null;
  /** Pools that passed the symbol and fragment filters (evaluated only when status is ok). */
  candidates: Candidate[];
  rejected: Rejection[];
  /** Search rows that could not be read (ids), kept as evidence. */
  unreadable: string[];
  /** Distinct base tokens whose symbol equals the ticker (before the fragment filter). */
  sameTickerTokens: number;
  /** Distinct tokens with this ticker seen only on the quote side. */
  quoteSideTokens: number;
  /** Both pages were full: more pools may exist beyond page 2. */
  searchTruncated: boolean;
  /** Fragments ignored as too short to be evidence. */
  ignoredFragments: AddressFragment[];
  /** Queries sent, in order. */
  queries: string[];
}

const RowSchema = z.object({
  id: z.string().startsWith('solana_'),
  attributes: z.looseObject({
    address: z.string(),
    name: z.string().optional(),
    reserve_in_usd: z.string().nullable().optional(),
    pool_created_at: z.string().nullable().optional(),
  }),
  relationships: z.object({
    base_token: z.object({ data: z.object({ id: z.string() }) }),
    quote_token: z.object({ data: z.object({ id: z.string() }) }),
    dex: z.object({ data: z.object({ id: z.string() }) }),
  }),
});

const PageSchema = z.object({
  data: z.array(z.unknown()),
  included: z.array(z.unknown()).optional(),
});

const TokenSchema = z.object({
  id: z.string(),
  type: z.literal('token'),
  attributes: z.looseObject({ address: z.string(), symbol: z.string() }),
});

export interface ParsedPage {
  pools: SearchPool[];
  /** Rows in the response, readable or not (decides whether to fetch the next page). */
  rawCount: number;
  unreadable: string[];
}

/** Parse one search page. Unreadable rows are recorded, never silently dropped. */
export function parseSearch(json: unknown): ParsedPage {
  const page = PageSchema.parse(json);
  const tokens = new Map<string, { address: string; symbol: string }>();
  for (const i of page.included ?? []) {
    const t = TokenSchema.safeParse(i);
    if (t.success) tokens.set(t.data.id, t.data.attributes);
  }
  const pools: SearchPool[] = [];
  const unreadable: string[] = [];
  for (const raw of page.data) {
    const row = RowSchema.safeParse(raw);
    const base = row.success ? tokens.get(row.data.relationships.base_token.data.id) : undefined;
    const quote = row.success ? tokens.get(row.data.relationships.quote_token.data.id) : undefined;
    if (!row.success || !base || !quote) {
      const id = (raw as { id?: unknown } | null)?.id;
      unreadable.push(typeof id === 'string' ? id : '(no id)');
      continue;
    }
    const d = row.data;
    const reserve = d.attributes.reserve_in_usd == null ? null : Number(d.attributes.reserve_in_usd);
    pools.push({
      pool: d.attributes.address,
      name: d.attributes.name ?? '',
      dex: d.relationships.dex.data.id,
      baseToken: base.address,
      baseSymbol: base.symbol,
      quoteToken: quote.address,
      quoteSymbol: quote.symbol,
      reserveUsd: Number.isFinite(reserve) ? reserve : null,
      createdAt: d.attributes.pool_created_at ?? null,
    });
  }
  return { pools, rawCount: page.data.length, unreadable };
}

/** Symbol normalisation for comparison and for the query: NFKC, no format characters, no leading `$`. */
export function normSymbol(s: string): string {
  return s.normalize('NFKC').replace(/\p{Cf}/gu, '').trim().replace(/^\$/, '').trim().toLowerCase();
}

const BASE58 = /^[1-9A-HJ-NP-Za-km-z]*$/;

export function isFullAddress(s: string): boolean {
  return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);
}

/** Enough base58 characters to be evidence. */
export function isInformative(f: AddressFragment): boolean {
  if (f.kind === 'full') return isFullAddress(f.address);
  return BASE58.test(f.prefix) && BASE58.test(f.suffix) && f.prefix.length + f.suffix.length >= MIN_FRAGMENT_CHARS;
}

export function fragmentMatches(address: string, f: AddressFragment): boolean {
  if (f.kind === 'full') return address === f.address;
  return address.length >= f.prefix.length + f.suffix.length && address.startsWith(f.prefix) && address.endsWith(f.suffix);
}

export interface SelectContext {
  queries?: string[];
  unreadable?: string[];
  searchTruncated?: boolean;
}

/** Pure selection over search results (B6 rules). */
export function selectCandidates(
  pools: SearchPool[],
  ticker: string,
  fragments: AddressFragment[],
  maxCandidates: number,
  ctx: SelectContext = {},
): CandidateResult {
  const seen = new Set<string>();
  const unique = pools.filter((p) => !seen.has(p.pool) && seen.add(p.pool));
  const want = normSymbol(ticker);
  const used = fragments.filter(isInformative);
  const ignoredFragments = fragments.filter((f) => !isInformative(f));
  const rejected: Rejection[] = [];
  const sameTicker: SearchPool[] = [];
  for (const p of unique) {
    if (normSymbol(p.baseSymbol) === want) sameTicker.push(p);
    else rejected.push({ ...p, reason: normSymbol(p.quoteSymbol) === want ? 'ticker_is_quote' : 'symbol_mismatch' });
  }
  const sameTickerTokens = new Set(sameTicker.map((p) => p.baseToken)).size;
  const quoteSideTokens = new Set(
    rejected.filter((r) => r.reason === 'ticker_is_quote' && !sameTicker.some((p) => p.baseToken === r.quoteToken)).map((r) => r.quoteToken),
  ).size;

  let kept = sameTicker;
  if (used.length > 0) {
    kept = [];
    for (const p of sameTicker) {
      if (used.every((f) => fragmentMatches(p.pool, f) || fragmentMatches(p.baseToken, f))) kept.push(p);
      else rejected.push({ ...p, reason: 'fragment_mismatch' });
    }
  }

  let reason: CandidateReason | null = null;
  if (sameTicker.length === 0) reason = 'no_pools_for_ticker';
  else if (kept.length === 0) reason = 'address_not_found';
  else if (kept.length > maxCandidates) reason = new Set(kept.map((p) => p.baseToken)).size === 1 ? 'too_many_pools' : 'too_many_tokens';
  else if (ctx.searchTruncated && used.length === 0) reason = 'too_many_tokens'; // more same-ticker pools may exist

  return {
    status: reason ? 'cant_date' : 'ok',
    reason,
    candidates: kept.map((p) => ({ ...p, token: p.baseToken })),
    rejected,
    unreadable: [...(ctx.unreadable ?? [])],
    sameTickerTokens,
    quoteSideTokens,
    searchTruncated: ctx.searchTruncated ?? false,
    ignoredFragments,
    queries: [...(ctx.queries ?? [])],
  };
}

export interface CandidateInput {
  ticker: string | null;
  fragments: AddressFragment[];
}

function failed(reason: CandidateReason, queries: string[]): CandidateResult {
  return {
    status: 'cant_date',
    reason,
    candidates: [],
    rejected: [],
    unreadable: [],
    sameTickerTokens: 0,
    quoteSideTokens: 0,
    searchTruncated: false,
    ignoredFragments: [],
    queries: [...queries],
  };
}

/**
 * Search pages 1–2 by ticker, then select. If nothing matches and a full address is
 * visible, search once more by that address (T10 fallback; the symbol must still match).
 */
export async function findCandidates(
  cg: CoinGecko,
  input: CandidateInput,
  budget: CheckBudget,
  maxCandidates: number,
): Promise<CandidateResult> {
  const query = input.ticker ? normSymbol(input.ticker) : '';
  if (!query) return failed('no_ticker', []);
  const queries: string[] = [];
  try {
    queries.push(query);
    const p1 = parseSearch(await cg.searchPools(query, 1, budget));
    let pools = p1.pools;
    let unreadable = p1.unreadable;
    let searchTruncated = false;
    if (p1.rawCount >= SEARCH_PAGE_SIZE) {
      const p2 = parseSearch(await cg.searchPools(query, 2, budget));
      pools = [...pools, ...p2.pools];
      unreadable = [...unreadable, ...p2.unreadable];
      searchTruncated = p2.rawCount >= SEARCH_PAGE_SIZE;
    }
    let res = selectCandidates(pools, query, input.fragments, maxCandidates, { queries, unreadable, searchTruncated });

    const full = input.fragments.find((f): f is { kind: 'full'; address: string } => f.kind === 'full' && isFullAddress(f.address));
    if (full && (res.reason === 'no_pools_for_ticker' || res.reason === 'address_not_found')) {
      queries.push(full.address);
      const p3 = parseSearch(await cg.searchPools(full.address, 1, budget));
      res = selectCandidates([...pools, ...p3.pools], query, input.fragments, maxCandidates, {
        queries,
        unreadable: [...unreadable, ...p3.unreadable],
        searchTruncated,
      });
    }
    return res;
  } catch (e) {
    if (e instanceof BudgetExceededError) return failed('search_budget_exceeded', queries);
    if (e instanceof DeadlineExceededError) return failed('data_timeout', queries);
    if (e instanceof CoinGeckoHttpError || e instanceof z.ZodError || e instanceof SyntaxError) return failed('data_unavailable', queries);
    throw e;
  }
}
