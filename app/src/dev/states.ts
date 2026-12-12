/**
 * Every Result state the Gallery renders (docs/design.md; builder's brief: screenshot each state
 * on the phone). CAN'T DATE states are real saved dev results from the Dec 11 dry run. DATED and
 * SEVERAL use the synthetic result (./synthetic.ts), labelled as such, because no dev
 * capture has been dated yet (decisions Dec 11, T16).
 */
import type { CheckResult } from '../api/types'
import { validateCheck } from '../api/client'
import { dated, syntheticChart } from './synthetic'
import noTicker from './results/no_ticker.json'
import tooFew from './results/too_few_readable_numbers.json'
import tooMany from './results/too_many_tokens.json'
import unsupported from './results/unsupported_source.json'

export interface GalleryState {
  name: string
  /** "Saved dev result" or "Synthetic example": shown on the Gallery card, never on a real screen. */
  provenance: string
  result: CheckResult
}

function several(): CheckResult {
  const r = dated()
  r.state = 'SEVERAL'
  r.bundle.state = 'SEVERAL'
  r.windows = [
    r.windows[0]!,
    {
      ...r.windows[0]!,
      start: '2026-12-07T10:00:00.000Z',
      end: '2026-12-07T10:04:00.000Z',
      width_minutes: 5,
      weaker_fit: true,
    },
  ]
  r.bundle.windows = r.windows
  r.bundle.after = null
  return r
}

function datedWithoutAfter(): CheckResult {
  const r = dated()
  r.bundle.after = null
  r.bundle.after_error = 'data_timeout'
  return r
}

function withChart(r: CheckResult): CheckResult {
  r.bundle.chart = syntheticChart()
  return r
}

const saved = (j: unknown) => validateCheck(j as Record<string, unknown>)

export const GALLERY_STATES: readonly GalleryState[] = [
  { name: 'DATED', provenance: 'Synthetic example', result: withChart(dated()) },
  { name: 'DATED, AFTER unavailable', provenance: 'Synthetic example', result: datedWithoutAfter() },
  { name: 'SEVERAL MOMENTS', provenance: 'Synthetic example', result: several() },
  { name: "CAN'T DATE: too many tokens", provenance: 'Saved dev result (S1-01)', result: saved(tooMany) },
  { name: "CAN'T DATE: no ticker", provenance: 'Saved dev result', result: saved(noTicker) },
  { name: "CAN'T DATE: too few numbers", provenance: 'Saved dev result', result: saved(tooFew) },
  { name: "CAN'T DATE: unsupported source", provenance: 'Saved dev result', result: saved(unsupported) },
]
