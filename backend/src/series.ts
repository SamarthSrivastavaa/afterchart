/**
 * The hero chart's price series (builder's v3 brief): real closes from the candles the check
 * already fetched (no extra calls), at adaptive resolution: minutes around the dated window,
 * hours elsewhere, days before the earliest hour. Downsampled with largest-triangle-three-buckets
 * to at most CHART_MAX_POINTS, always keeping the window's own minutes. Pure; in the bundle.
 */
import type { Candle } from './coingecko.ts'

export const CHART_MAX_POINTS = 200
/** Minute closes are used this far either side of the window. */
const MINUTE_MARGIN_S = 60 * 60

export interface ChartSeries {
  /** [UTC seconds, close in USD], time-ordered, every one a candle close from CoinGecko. */
  points: Array<[number, number]>
  /** The dated window [start, end] (minute starts). */
  window: { start: number; end: number }
}

type Store = { minute: Map<number, Candle>; hour: Map<number, Candle>; day: Map<number, Candle> }

const ok = (c: Candle, nowS: number) => Number.isFinite(c.c) && c.c > 0 && c.t <= nowS

/** Largest-triangle-three-buckets: keeps the first and last points and the visual shape. */
function lttb(points: Array<[number, number]>, target: number): Array<[number, number]> {
  if (target >= points.length || target < 3) return points
  const out: Array<[number, number]> = [points[0]!]
  const size = (points.length - 2) / (target - 2)
  let a = 0
  for (let i = 0; i < target - 2; i++) {
    const from = Math.floor((i + 1) * size) + 1
    const to = Math.min(Math.floor((i + 2) * size) + 1, points.length)
    let ax = 0
    let ay = 0
    for (let j = from; j < to; j++) {
      ax += points[j]![0]
      ay += points[j]![1]
    }
    const n = Math.max(1, to - from)
    ax /= n
    ay /= n
    const rangeFrom = Math.floor(i * size) + 1
    const rangeTo = Math.floor((i + 1) * size) + 1
    let best = rangeFrom
    let area = -1
    for (let j = rangeFrom; j < rangeTo; j++) {
      const s = Math.abs((points[a]![0] - ax) * (points[j]![1] - points[a]![1]) - (points[a]![0] - points[j]![0]) * (ay - points[a]![1]))
      if (s > area) {
        area = s
        best = j
      }
    }
    out.push(points[best]!)
    a = best
  }
  out.push(points[points.length - 1]!)
  return out
}

export function buildSeries(store: Store, window: { start: number; end: number }, nowS: number, max = CHART_MAX_POINTS): ChartSeries | null {
  const mFrom = window.start - MINUTE_MARGIN_S
  const mTo = window.end + 60 + MINUTE_MARGIN_S
  const byT = new Map<number, number>()
  for (const c of store.minute.values()) if (ok(c, nowS) && c.t >= mFrom && c.t < mTo) byT.set(c.t, c.c)
  for (const c of store.hour.values()) if (ok(c, nowS) && (c.t + 3600 <= mFrom || c.t >= mTo)) byT.set(c.t, c.c)
  const hours = [...store.hour.values()].filter((c) => ok(c, nowS)).map((c) => c.t)
  const firstFine = Math.min(mFrom, ...hours)
  for (const c of store.day.values()) if (ok(c, nowS) && c.t + 86400 <= firstFine) byT.set(c.t, c.c)
  if (byT.size === 0) return null

  const all = [...byT.entries()].sort((a, b) => a[0] - b[0]) as Array<[number, number]>
  const inWindow = all.filter(([t]) => t >= window.start && t <= window.end)
  const rest = all.filter(([t]) => t < window.start || t > window.end)
  const kept = lttb(rest, Math.max(3, max - inWindow.length))
  const points = [...kept, ...inWindow].sort((a, b) => a[0] - b[0])
  return { points, window }
}
