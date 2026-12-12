/**
 * Synthetic results in the backend's exact shape (check.ts CheckResult), for tests and for the
 * development Gallery's labelled "Synthetic example" states. Every value here is made up; real
 * samples come from saved results (assets/samples/README.md).
 */
import type { CheckResult, Extraction, NumberField } from '../api/types'

const n = (
  raw: string | null,
  value: number | null,
  interval: [number, number] | null,
  status: NumberField['status'] = 'read',
): NumberField => ({
  raw,
  value,
  interval,
  status,
  pass_agreement: status === 'read' ? 'agree' : null,
})

export const EXTRACTION: Extraction = {
  source: { id: 'testsrc', anchors_found: ['TESTSRC', 'Txns'] },
  ticker: { raw: 'TEST / SOL', value: 'TEST', status: 'read' },
  quote_symbol: { raw: 'TEST / SOL', value: 'SOL', status: 'read' },
  price_usd: n('$2.000', 2, [1.9995, 2.001]),
  market_cap_usd: n(null, null, null, 'absent'),
  change_m5: n('+100.0%', 100, [99.95, 100.1]),
  change_h1: n('+100.0%', 100, [99.95, 100.1]),
  change_h6: n('+3.1%', null, null, 'unreadable'),
  change_h24: n(null, null, null, 'absent'),
  address_fragments: [{ raw: '7xKX…gAsU' }],
}

const W = {
  start: '2026-12-05T09:20:00.000Z',
  end: '2026-12-05T09:22:00.000Z',
  width_minutes: 3,
  token: 'TOK',
  pools: ['TestPoo1111111111111111111111111111111111111'],
  constraints_used: 3,
  weaker_fit: false,
  incomplete: false,
}

/**
 * A synthetic price series for the Gallery's DATED example, consistent with its own AFTER numbers
 * (THEN 2.00, high 2.80 on Dec 6 03:00, low 1.00 on Dec 8 12:00, NOW 1.50). Made up; labelled.
 */
export function syntheticChart(): { points: [number, number][]; window: { start: number; end: number } } {
  const W = Date.UTC(2026, 11, 5, 9, 20) / 1000
  const knots: [number, number][] = [
    [Date.UTC(2026, 11, 2) / 1000, 1.2],
    [Date.UTC(2026, 11, 3, 18) / 1000, 1.55],
    [Date.UTC(2026, 11, 5, 6) / 1000, 1.7],
    [W, 2.0],
    [Date.UTC(2026, 11, 6, 3) / 1000, 2.8],
    [Date.UTC(2026, 11, 7, 6) / 1000, 1.9],
    [Date.UTC(2026, 11, 8, 12) / 1000, 1.0],
    [Date.UTC(2026, 11, 9, 8) / 1000, 1.5],
  ]
  const points: [number, number][] = []
  for (let t = knots[0]![0]; t <= knots.at(-1)![0]; t += 3600) {
    const i = Math.max(0, knots.findIndex(([k]) => k > t) - 1)
    const [t0, p0] = knots[i]!
    const [t1, p1] = knots[i + 1] ?? knots[i]!
    const f = t1 === t0 ? 0 : (t - t0) / (t1 - t0)
    points.push([t, Math.round((p0 + (p1 - p0) * f + 0.04 * Math.sin(t / 5400)) * 1000) / 1000])
  }
  for (let t = W; t <= W + 120; t += 60) points.push([t, 2])
  points.sort((a, b) => a[0] - b[0])
  return { points: points.filter(([t], i) => i === 0 || t !== points[i - 1]![0]), window: { start: W, end: W + 120 } }
}

export function dated(): CheckResult {
  return {
    id: 'chk-1',
    state: 'DATED',
    reason: null,
    windows: [W],
    source: 'testsrc',
    analysis_time: '2026-12-09T08:30:00.000Z',
    cached: false,
    bundle_hash: 'a'.repeat(64),
    calls: 23,
    bundle: {
      version: 'afterchart-bundle-v1',
      method_version: 'dev+config.0123456789ab',
      analysis_time: '2026-12-09T08:30:00.000Z',
      image_sha256: 'b'.repeat(64),
      extraction: EXTRACTION,
      candidates: {
        status: 'ok',
        reason: null,
        candidates: [
          {
            pool: W.pools[0]!,
            name: 'TEST / SOL',
            dex: 'pumpswap',
            baseToken: 'TOK',
            baseSymbol: 'TEST',
            quoteSymbol: 'SOL',
          },
        ],
        rejected: [
          {
            pool: 'TestPair222222222222222222222222222222222222',
            name: 'SOL / TEST',
            dex: 'raydium',
            baseToken: 'SOLmint',
            baseSymbol: 'SOL',
            quoteSymbol: 'TEST',
            reason: 'ticker_is_quote',
          },
        ],
        sameTickerTokens: 2,
        queries: ['TEST'],
      },
      search: [
        {
          pool: W.pools[0]!,
          token: 'TOK',
          status: 'searched',
          searchedFrom: Date.UTC(2026, 11, 2) / 1000,
          searchedTo: Date.UTC(2026, 11, 9) / 1000,
          feasibleDays: [Date.UTC(2026, 11, 5) / 1000],
          feasibleHours: [Date.UTC(2026, 11, 5, 9) / 1000],
          calls: 21,
        },
      ],
      state: 'DATED',
      reason: null,
      windows: [W],
      evidence: [
        {
          start: W.start,
          end: W.end,
          pool: W.pools[0]!,
          weaker_fit: false,
          toleranceFactor: 1,
          fittingMinutes: 3,
          minutes: 3,
          rows: [
            {
              field: 'level',
              unit: 'usd',
              printed: [1.9995, 2.001],
              widened: [1.979505, 2.02101],
              data: [1.99, 2.01],
              checked: 3,
            },
            {
              field: 'm5',
              unit: 'pp',
              printed: [99.95, 100.1],
              widened: [98.95, 101.1],
              data: [98.5, 101.21],
              checked: 3,
            },
            { field: 'h1', unit: 'pp', printed: [99.95, 100.1], widened: [98.45, 101.6], data: null, checked: 0 },
          ],
        },
      ],
      after: {
        pool: { network: 'solana', address: W.pools[0]!, dex: 'pumpswap' },
        definitions: {
          then: 'Median of the minute closes inside the dated window.',
          now: "The pool's base-token price in USD when fetched (cached at most 30 s).",
        },
        then: { price: 2, minutes: 3 },
        thenMissing: null,
        now: { price: 1.5, at: Date.UTC(2026, 11, 9, 8, 30) / 1000 },
        changeSince: -0.25,
        largestRise: { change: 0.4, close: 2.8, hour: Date.UTC(2026, 11, 6, 3) / 1000 },
        largestFall: { change: -0.5, close: 1, hour: Date.UTC(2026, 11, 8, 12) / 1000 },
        basis: 'hourly closes',
        hoursUsed: 94,
        hoursInHorizon: 96,
        horizon: { from: Date.UTC(2026, 11, 5, 9, 23) / 1000, to: Date.UTC(2026, 11, 9, 8, 30) / 1000, capped: false },
        liquidity: {
          available: true,
          label: 'LP withdrawals recorded by CoinGecko',
          withdrawnUsd: 264_800,
          truncated: true,
          events: 500,
          largest: { usd: 52_000, txHash: 'tx1', at: Date.UTC(2026, 11, 7) / 1000 },
          coveredFrom: Date.UTC(2026, 11, 5, 9, 23) / 1000,
          coveredTo: Date.UTC(2026, 11, 9, 8, 30) / 1000,
          scannedBackTo: Date.UTC(2026, 11, 6) / 1000,
        },
      },
      after_error: null,
      data_calls: [
        {
          path: `/onchain/networks/solana/pools/${W.pools[0]}/ohlcv/minute`,
          params: {},
          fetched_at: '2026-12-09T08:30:01.000Z',
        },
        { path: '/onchain/search/pools', params: {}, fetched_at: '2026-12-09T08:30:00.500Z' },
      ],
    },
  }
}

export function several(): CheckResult {
  const r = dated()
  const W2 = { ...W, start: '2026-12-05T19:20:00.000Z', end: '2026-12-05T19:22:00.000Z' }
  return {
    ...r,
    state: 'SEVERAL',
    windows: [W, W2],
    bundle: {
      ...r.bundle,
      state: 'SEVERAL',
      windows: [W, W2],
      after: null,
      evidence: [r.bundle.evidence![0]!, { ...r.bundle.evidence![0]!, start: W2.start, end: W2.end }],
    },
  }
}

export function cantDate(reason = 'no_match'): CheckResult {
  const r = dated()
  return {
    ...r,
    state: 'CANT_DATE',
    reason,
    windows: [],
    bundle: { ...r.bundle, state: 'CANT_DATE', reason, windows: [], after: null, evidence: [] },
  }
}
