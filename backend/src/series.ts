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
  /**
   * [UTC seconds, close in USD], time-ordered, every one a candle close from CoinGecko, stamped
   * at the moment it closed (the candle's start plus its period, never after the analysis time).
   */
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

/** Points kept for the minutes around the window (the Window and Day ranges stay dense). */
const MINUTE_BUDGET = 80

export function buildSeries(store: Store, window: { start: number; end: number }, nowS: number, max = CHART_MAX_POINTS): ChartSeries | null {
  const mFrom = window.start - MINUTE_MARGIN_S
  const mTo = window.end + 60 + MINUTE_MARGIN_S
  const close = (c: Candle, period: number): [number, number] => [Math.min(c.t + period, nowS), c.c]
  const minutes = [...store.minute.values()].filter((c) => ok(c, nowS) && c.t >= mFrom && c.t < mTo).sort((a, b) => a.t - b.t)
  const hourCandles = [...store.hour.values()].filter((c) => ok(c, nowS)).sort((a, b) => a.t - b.t)
  const hours = hourCandles.filter((c) => c.t + 3600 <= mFrom || c.t >= mTo)
  const firstFine = Math.min(mFrom, ...hourCandles.map((c) => c.t))
  const days = [...store.day.values()].filter((c) => ok(c, nowS) && c.t + 86400 <= firstFine).sort((a, b) => a.t - b.t)
  if (minutes.length + hours.length + days.length === 0) return null

  // The window's own minutes are always kept; the margin minutes get their own budget; hours and
  // days share what is left. Each zone is downsampled on its own, so resolutions never mix.
  const inWindow = minutes.filter((c) => c.t >= window.start && c.t <= window.end).map((c) => close(c, 60))
  const margin = minutes.filter((c) => c.t < window.start || c.t > window.end).map((c) => close(c, 60))
  const coarse = [...days.map((c) => close(c, 86400)), ...hours.map((c) => close(c, 3600))].sort((a, b) => a[0] - b[0])
  const windowKept = inWindow.length > max / 2 ? lttb(inWindow, Math.floor(max / 2)) : inWindow
  const marginKept = lttb(margin, Math.min(MINUTE_BUDGET, Math.max(3, max - windowKept.length - 3)))
  const coarseKept = lttb(coarse, Math.max(3, max - windowKept.length - marginKept.length))
  const byT = new Map<number, number>()
  for (const [t, v] of [...coarseKept, ...marginKept, ...windowKept]) byT.set(t, v)
  const points = [...byT.entries()].sort((a, b) => a[0] - b[0]).slice(-max) as Array<[number, number]>
  return { points, window }
}
