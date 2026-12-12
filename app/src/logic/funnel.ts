/**
 * The Checking screen's "Finding the pool" funnel (v3 §5), from real values only:
 * - how many pools share the ticker, before the address and pair checks (the server's stage
 *   detail, or the bundle), and how many those checks left;
 * - how many still fit after the day check (the search trace);
 * - how many the answer names.
 * The ticker is named only once the result has arrived (stage details carry counts, never text).
 * Steps the record does not support are left out, never estimated.
 */
import type { StageDetail } from '../api/client'
import type { CheckResult, PoolTrace } from '../api/types'

export interface FunnelStep {
  count: number
  label: string
}

/** Search statuses that mean at least one day fits every number. */
const FITS_A_DAY: ReadonlySet<PoolTrace['status']> = new Set(['days_only', 'searched', 'too_many_hours', 'incomplete'])

const NARROWED = new Set(['fragment_mismatch', 'quote_mismatch'])

export function funnel(
  detail: StageDetail | undefined,
  result: Pick<CheckResult, 'state' | 'windows' | 'bundle'> | null,
): FunnelStep[] {
  const c = result?.bundle.candidates ?? null
  const ticker = result?.bundle.extraction?.ticker.value ?? null
  const named =
    detail?.named ?? (c ? c.candidates.length + c.rejected.filter((x) => NARROWED.has(x.reason)).length : null)
  const kept = detail?.pools ?? c?.candidates.length ?? null
  const steps: FunnelStep[] = []
  if (named !== null)
    steps.push({
      count: named,
      label: ticker
        ? `pool${named === 1 ? '' : 's'} named ${ticker}`
        : `pool${named === 1 ? '' : 's'} share${named === 1 ? 's' : ''} this ticker`,
    })
  if (kept !== null && named !== null && kept !== named)
    steps.push({ count: kept, label: 'left after the address or pair check' })
  if (!result) return steps
  const searched = result.bundle.search.filter((t) => t.status !== 'not_reached')
  if (searched.length > 0) {
    const fit = searched.filter((t) => FITS_A_DAY.has(t.status)).length
    steps.push({ count: fit, label: `fit${fit === 1 ? 's' : ''} the day` })
  }
  if (result.state === 'DATED') {
    const pools = new Set(result.windows.flatMap((w) => w.pools)).size
    steps.push({ count: pools, label: pools === 1 ? 'match' : 'matching pools' })
  }
  return steps
}

/** `27 pools named TWO → 3 fit the day → 1 match`. */
export const funnelText = (steps: FunnelStep[]) => steps.map((s) => `${s.count} ${s.label}`).join(' → ')
