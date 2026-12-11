/**
 * Plain text for every reason code the backend can return (match.ts ReasonCode, candidates.ts
 * CandidateReason, check.ts). Each says what the record shows and, where useful, what to try.
 * Wording describes the record, never people.
 */

export interface ReasonText {
  /** One line, shown under CAN'T DATE. */
  what: string
  /** What the user can do, or null when nothing would change the answer. */
  next: string | null
}

const T = (what: string, next: string | null = null): ReasonText => ({ what, next })

export const REASONS: Readonly<Record<string, ReasonText>> = {
  // check.ts
  unsupported_source: T(
    'This screenshot is not from a supported chart page.',
    'Share a screenshot of a token page from one of the supported sources, with the price and the changes visible.',
  ),
  unsupported_chain: T(
    'This chart is from a pool on another chain. Afterchart dates Solana pools only.',
    'Share a screenshot of a Solana token page.',
  ),
  too_few_readable_numbers: T(
    'Too few numbers on this screenshot could be read clearly to date it.',
    'Share an uncropped screenshot with the price and the 5m / 1h / 6h / 24h changes visible.',
  ),
  // candidates.ts
  no_ticker: T(
    'The token symbol could not be read clearly.',
    'Share a screenshot where the pair name (e.g. TOKEN / SOL) is visible.',
  ),
  no_pools_for_ticker: T("CoinGecko's on-chain data has no pool for this token symbol."),
  address_not_found: T('No pool for this symbol matches the address shown on the screenshot.'),
  no_pools_for_pair: T(
    "CoinGecko's on-chain data has no pool for this symbol paired with the quote shown on the screenshot.",
  ),
  too_many_tokens: T(
    'Too many different tokens share this symbol to tell which one this is.',
    'A screenshot that shows the token or pair address would narrow it down.',
  ),
  too_many_pools: T(
    'This token trades in too many pools to check them all.',
    'A screenshot that shows the pair address would narrow it down.',
  ),
  // match.ts
  no_match: T("No moment in CoinGecko's record for this pool matches these numbers."),
  no_record: T("CoinGecko's history for this pool starts after this, or has no trades in the period searched."),
  too_many_moments: T('Too many separate moments match these numbers to list them.'),
  too_many_hours: T('These numbers fit too many hours to narrow down within the search limits.'),
  window_too_wide: T('The numbers fit, but only within a window too wide to be useful.'),
  too_few_constraints_checked: T('Too few of the numbers could be checked against the record at the matching moment.'),
  incomplete_record: T("CoinGecko's record has gaps around the matching moment, so a match there cannot be confirmed."),
  near_miss_inconclusive: T('A moment nearly matches, just outside the tolerances, so no answer is given.'),
  search_budget_exceeded: T('Checking this would need more data requests than one check is allowed.'),
  data_timeout: T('The market data took too long to arrive.', 'Try again in a minute.'),
  data_unavailable: T("CoinGecko's data could not be reached.", 'Try again in a minute.'),
}

const UNKNOWN: ReasonText = T('The record does not let this screenshot be dated.')

/** Never throws and never shows a raw code: an unknown code (newer backend) gets a generic line. */
export function reasonText(code: string | null): ReasonText {
  return (code !== null && Object.hasOwn(REASONS, code) ? REASONS[code] : undefined) ?? UNKNOWN
}

/** Candidate rejections (How We Know). */
export const REJECTIONS: Readonly<Record<string, string>> = {
  symbol_mismatch: 'different symbol',
  ticker_is_quote: 'the symbol is the quote side of this pool',
  fragment_mismatch: 'address does not match the one on screen',
  quote_mismatch: 'paired with a different quote than the one on screen',
}

export const rejectionText = (code: string): string =>
  Object.hasOwn(REJECTIONS, code) ? REJECTIONS[code]! : 'not used'
