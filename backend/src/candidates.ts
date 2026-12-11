/**
 * Candidate pools (B6 "Candidates", changed by Q46). A readable full address is searched first;
 * otherwise (or when that finds nothing of the ticker, or its page is full) search by ticker,
 * up to MAX_SEARCH_PAGES pages. Keep pools whose base
 * token symbol equals the ticker, filter by any visible address fragment, else by the quote
 * symbol when both OCR passes read it, then apply the cap (30, builder decision Dec 10). The
 * engine never silently picks a pool: more than `maxCandidates` remaining pools end the check
 * as CAN'T DATE (docs/decisions/questions.md Q12, Q16, Q46). The day-candle check and the cap
 * of 5 feasible pools follow in match.ts.
 *
 * The selection is a pure function over parsed search results; CoinGecko calls go through
 * coingecko.ts. Every pool seen is kept as evidence (B8: candidates with rejection reasons).
 */
import { z } from 'zod';
import type { CheckBudget, CoinGecko } from './coingecko.ts';
import { BudgetExceededError, CoinGeckoHttpError, DeadlineExceededError } from './errors.ts';

export const SEARCH_PAGE_SIZE = 20;
/**
 * Ticker-search pages fetched at most (builder decision Dec 10, Q46): enough rows to count up to
 * 30 same-ticker pools of the printed quote with other symbols mixed in. Paging stops early on a
 * page that is not full, or once more than `maxCandidates` pools remain (the count is then known
 * to be too many). Five full pages without that answer leave the count unknown: too_many_tokens.
 */
export const MAX_SEARCH_PAGES = 5;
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
  | 'no_pools_for_pair'
  | 'too_many_tokens'
  | 'too_many_pools'
  | 'search_budget_exceeded'
  | 'data_timeout'
  | 'data_unavailable';

export type RejectionReason = 'symbol_mismatch' | 'ticker_is_quote' | 'fragment_mismatch' | 'quote_mismatch';

export type Rejection = SearchPool & { reason: RejectionReason };

export interface CandidateResult {
  status: 'ok' | 'cant_date';
  reason: CandidateReason | null;
  /** Pools that passed the symbol, fragment and quote filters (evaluated only when status is ok). */
  candidates: Candidate[];
  rejected: Rejection[];
  /** Search rows that could not be read (ids), kept as evidence. */
  unreadable: string[];
  /** Distinct base tokens whose symbol equals the ticker (before the fragment filter). */
  sameTickerTokens: number;
  /** Distinct tokens with this ticker seen only on the quote side. */
  quoteSideTokens: number;
  /** The last page fetched was full and paging stopped at MAX_SEARCH_PAGES: more pools may exist. */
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
  /**
   * The quote symbol, only when both OCR passes read it and agree (extraction status `read`).
   * It filters only when no address fragment is used: an address names the pool outright.
   */
  quote?: string | null;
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
  const quote = ctx.quote ? normSymbol(ctx.quote) : '';
  const byQuote = used.length === 0 && quote !== '' && kept.length > 0;
  if (byQuote) {
    const all = kept;
    kept = [];
    for (const p of all) {
      if (normSymbol(p.quoteSymbol) === quote) kept.push(p);
      else rejected.push({ ...p, reason: 'quote_mismatch' });
    }
  }

  let reason: CandidateReason | null = null;
  if (sameTicker.length === 0) reason = 'no_pools_for_ticker';
  else if (kept.length === 0) reason = byQuote ? 'no_pools_for_pair' : 'address_not_found';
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
  /** Quote symbol read by both passes, or null. */
  quote?: string | null;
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
 * Fragment priority (builder decision, Dec 10): a readable full address is searched first
 * (one call), and its result stands if it finds a pool of the ticker matching the fragments
 * on a page that is not full. Otherwise search by ticker, page by page (MAX_SEARCH_PAGES), and
 * select over everything seen. A prefix…suffix fragment cannot be searched; it filters the
 * ticker pages.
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
  const quote = input.quote ?? null;
  try {
    let pools: SearchPool[] = [];
    let unreadable: string[] = [];
    const full = input.fragments.find((f): f is { kind: 'full'; address: string } => f.kind === 'full' && isFullAddress(f.address));
    if (full) {
      queries.push(full.address);
      const byAddress = parseSearch(await cg.searchPools(full.address, 1, budget));
      pools = byAddress.pools;
      unreadable = byAddress.unreadable;
      const res = selectCandidates(pools, query, input.fragments, maxCandidates, { quote, queries, unreadable });
      const found = res.reason !== 'no_pools_for_ticker' && res.reason !== 'address_not_found';
      // A full page may leave out pools of the same token: then the ticker pages are merged in.
      if (found && byAddress.rawCount < SEARCH_PAGE_SIZE) return res;
    }
    queries.push(query);
    let searchTruncated = false;
    for (let page = 1; page <= MAX_SEARCH_PAGES; page++) {
      const p = parseSearch(await cg.searchPools(query, page, budget));
      pools = [...pools, ...p.pools];
      unreadable = [...unreadable, ...p.unreadable];
      if (p.rawCount < SEARCH_PAGE_SIZE) break;
      const sofar = selectCandidates(pools, query, input.fragments, maxCandidates, { quote });
      if (sofar.reason === 'too_many_tokens' || sofar.reason === 'too_many_pools') break; // already too many: more pages cannot help
      if (page === MAX_SEARCH_PAGES) searchTruncated = true;
    }
    return selectCandidates(pools, query, input.fragments, maxCandidates, { quote, queries, unreadable, searchTruncated });
  } catch (e) {
    if (e instanceof BudgetExceededError) return failed('search_budget_exceeded', queries);
    if (e instanceof DeadlineExceededError) return failed('data_timeout', queries);
    if (e instanceof CoinGeckoHttpError || e instanceof z.ZodError || e instanceof SyntaxError) return failed('data_unavailable', queries);
    throw e;
  }
}
