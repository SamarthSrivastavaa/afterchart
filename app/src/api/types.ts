/**
 * Shapes the backend returns (backend/src/check.ts CheckResult, after.ts AfterResult,
 * server.ts receipt routes). Only what the app reads is typed; the bundle stays opaque
 * where the app only displays it.
 */

export type CheckState = 'DATED' | 'SEVERAL' | 'CANT_DATE'

export interface CheckWindow {
  /** ISO UTC minute starts; the window covers [start, end + 60 s). */
  start: string
  end: string
  width_minutes: number
  token: string
  pools: string[]
  constraints_used: number
  weaker_fit: boolean
  incomplete: boolean
}

export interface Extreme {
  change: number
  close: number
  hour: number
}

export type Liquidity =
  | { available: false; reason: 'not_available_for_dex' }
  | {
      available: true
      label: string
      withdrawnUsd: number
      truncated: boolean
      events: number
      largest: { usd: number; txHash: string; at: number } | null
      coveredFrom: number
      coveredTo: number
      scannedBackTo: number | null
    }

export interface After {
  pool: { network: string; address: string; dex: string }
  definitions: Record<string, string>
  then: { price: number; minutes: number } | null
  thenMissing: string | null
  now: { price: number; at: number } | null
  changeSince: number | null
  largestRise: Extreme | null
  largestFall: Extreme | null
  basis: string
  hoursUsed: number
  hoursInHorizon: number
  horizon: { from: number; to: number; capped: boolean }
  liquidity: Liquidity
}

/** A region of the screenshot in its own pixels (the parser's box; absent in older bundles). */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

export interface NumberField {
  raw: string | null
  box?: Box | null
  value: number | null
  interval: [number, number] | null
  status: 'read' | 'unreadable' | 'absent'
  pass_agreement: string | null
}

export interface TextField {
  raw: string | null
  box?: Box | null
  value: string | null
  status: 'read' | 'unreadable' | 'absent'
}

export interface Extraction {
  source: { id: string; anchors_found: string[] }
  ticker: TextField
  quote_symbol: TextField
  price_usd: NumberField
  market_cap_usd: NumberField
  change_m5: NumberField
  change_h1: NumberField
  change_h6: NumberField
  change_h24: NumberField
  address_fragments: { raw: string }[]
  /** The chain the page names, lowercased (DexScreener's line under the pair); absent where none is printed. */
  chain?: TextField
}

export interface SearchPool {
  pool: string
  name: string
  dex: string
  baseToken: string
  baseSymbol: string
  quoteSymbol: string
}

export interface Candidates {
  status: 'ok' | 'cant_date'
  reason: string | null
  candidates: SearchPool[]
  rejected: (SearchPool & { reason: string })[]
  sameTickerTokens: number
  queries: string[]
}

/** One printed constraint beside CoinGecko's range at a listed window (backend match.ts windowEvidence). */
export interface EvidenceRow {
  field: 'level' | 'm5' | 'h1' | 'h6' | 'h24'
  unit: 'usd' | 'pp'
  printed: [number, number]
  widened: [number, number]
  /** Over the fitting minutes where this was checked; null when it was checked at none. */
  data: [number, number] | null
  checked: number
}

export interface WindowEvidence {
  start: string
  end: string
  pool: string
  weaker_fit: boolean
  toleranceFactor: number
  fittingMinutes: number
  minutes: number
  rows: EvidenceRow[]
}

/** Per-pool search trace (backend match.ts PoolTrace; times in UTC seconds). */
export interface PoolTrace {
  pool: string
  token: string
  status: 'not_reached' | 'ruled_out' | 'days_only' | 'searched' | 'too_many_hours' | 'incomplete' | 'no_data'
  searchedFrom: number | null
  searchedTo: number | null
  feasibleDays: number[]
  feasibleHours: number[]
  calls: number
}

export interface DataCall {
  path: string
  params: Record<string, string>
  fetched_at: string
  response_sha256?: string
}

export interface Bundle {
  version: number | string
  method_version: string
  analysis_time: string
  image_sha256: string
  extraction: Extraction | null
  candidates: Candidates | null
  search: PoolTrace[]
  state: CheckState
  reason: string | null
  windows: CheckWindow[]
  /** Absent in bundles made before it was added. */
  evidence?: WindowEvidence[]
  after: After | null
  /** The hero chart's series (v3; absent in older bundles): real closes, at most 200 points. */
  chart?: { points: [number, number][]; window: { start: number; end: number } } | null
  after_error: string | null
  data_calls: DataCall[]
  [k: string]: unknown
}

export interface CheckResult {
  id: string
  state: CheckState
  reason: string | null
  windows: CheckWindow[]
  source: string | null
  analysis_time: string
  cached: boolean
  bundle_hash: string
  bundle: Bundle
  calls: number
  server_ms?: number
}

export interface ReceiptDraft {
  bundle_hash: string
  memo: string
  message: string
}

export interface Genesis {
  checked?: boolean
  holds?: boolean
  [k: string]: unknown
}

export interface Blockhash {
  blockhash: string
  lastValidBlockHeight: number | string
  balance_lamports?: number
}
