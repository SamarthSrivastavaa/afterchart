/**
 * The hero chart's model (v3 Result): the bundle's real price series sliced by range chip, the
 * dated window, THEN and NOW, and the liquidity marker. Pure; the Skia chart only draws it.
 */
import type { CheckResult } from '../api/types'

export type ChartRange = 'window' | 'day' | 'since' | 'all'
export const CHART_RANGES: readonly { key: ChartRange; label: string }[] = [
  { key: 'window', label: 'Window' },
  { key: 'day', label: 'Day' },
  { key: 'since', label: 'Since THEN' },
  { key: 'all', label: 'All' },
]

export interface ChartModel {
  points: [number, number][]
  /** Time span shown (UTC seconds). */
  from: number
  to: number
  /** Price span shown, padded 8 % so the line never touches the edge. */
  lo: number
  hi: number
  window: { start: number; end: number }
  /** THEN: the window's middle and the THEN price (AFTER's median close), when known. */
  then: { t: number; price: number } | null
  /** NOW: the fetch time and price, when known and inside the span. */
  now: { t: number; price: number } | null
  /** The largest LP withdrawal after the window, when one was recorded and is inside the span. */
  liquidity: { t: number; usd: number } | null
}

const MIN = 60

export function chartModel(r: Pick<CheckResult, 'bundle'>, range: ChartRange): ChartModel | null {
  const c = r.bundle.chart
  if (!c || c.points.length < 2) return null
  const a = r.bundle.after
  const first = c.points[0]![0]
  const last = Math.max(c.points.at(-1)![0], a?.now?.at ?? 0)
  const w = c.window
  const span: [number, number] =
    range === 'window'
      ? [w.start - 30 * MIN, w.end + 31 * MIN]
      : range === 'day'
        ? [w.start - 12 * 3600, w.end + 12 * 3600]
        : range === 'since'
          ? [w.start - 30 * MIN, last]
          : [first, last]
  const from = Math.max(first, span[0])
  const to = Math.min(last, span[1])
  const points = c.points.filter(([t]) => t >= from && t <= to)
  if (points.length < 2) return null
  const then = a?.then ? { t: (w.start + w.end + MIN) / 2, price: a.then.price } : null
  const now = a?.now && a.now.at >= from && a.now.at <= to ? { t: a.now.at, price: a.now.price } : null
  const prices = [...points.map(([, p]) => p), ...(then ? [then.price] : []), ...(now ? [now.price] : [])]
  const min = Math.min(...prices)
  const max = Math.max(...prices)
  const pad = (max - min || max * 0.02) * 0.08
  const liq =
    a?.liquidity.available && a.liquidity.largest && a.liquidity.largest.at >= from && a.liquidity.largest.at <= to
      ? { t: a.liquidity.largest.at, usd: a.liquidity.largest.usd }
      : null
  return { points, from, to, lo: min - pad, hi: max + pad, window: w, then, now, liquidity: liq }
}

/** The data point nearest to a time (for the scrub crosshair and its tooltip). */
export function nearest(points: readonly [number, number][], t: number): [number, number] | null {
  let best: [number, number] | null = null
  for (const p of points) if (!best || Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p
  return best
}
