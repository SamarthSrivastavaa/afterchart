/**
 * The Checking screen's "Finding the pool" funnel (v3 §5), from real values only: how many pools
 * share the ticker (the server's stage detail, or the bundle), how many still fit after the day
 * check (the search trace), and how many the answer names. Steps the record does not support are
 * left out, never estimated.
 */
import type { StageDetail } from '../api/client'
import type { CheckResult } from '../api/types'

export interface FunnelStep {
  count: number
  label: string
}

export function funnel(
  detail: StageDetail | undefined,
  result: Pick<CheckResult, 'state' | 'windows' | 'bundle'> | null,
): FunnelStep[] {
  const ticker = detail?.ticker ?? result?.bundle.extraction?.ticker.value ?? null
  const named = detail?.pools ?? result?.bundle.candidates?.candidates.length ?? null
  const steps: FunnelStep[] = []
  if (named !== null)
    steps.push({ count: named, label: `pool${named === 1 ? '' : 's'}${ticker ? ` named ${ticker}` : ''}` })
  if (!result) return steps
  const searched = result.bundle.search.filter((t) => t.status !== 'not_reached')
  if (searched.length > 0) {
    const fit = searched.filter((t) => t.status !== 'ruled_out').length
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
