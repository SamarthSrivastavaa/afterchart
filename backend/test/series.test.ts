import { describe, expect, it } from 'vitest'
import type { Candle } from '../src/coingecko.ts'
import { buildSeries, CHART_MAX_POINTS } from '../src/series.ts'

const c = (t: number, close: number): Candle => ({ t, o: close, h: close, l: close, c: close, v: 1 })
const H = 3600
const T0 = Date.UTC(2026, 11, 5) / 1000

function store(days: number) {
  const minute = new Map<number, Candle>()
  const hour = new Map<number, Candle>()
  const day = new Map<number, Candle>()
  for (let m = 0; m < days * 1440; m++) minute.set(T0 + m * 60, c(T0 + m * 60, 1 + m / 1e4))
  for (let h = 0; h < days * 24; h++) hour.set(T0 + h * H, c(T0 + h * H, 1 + h / 100))
  for (let d = -10; d < days; d++) day.set(T0 + d * 86400, c(T0 + d * 86400, 2 + d / 10))
  return { minute, hour, day }
}

describe('chart series for the hero chart (v3): real closes, adaptive resolution, at most 200 points', () => {
  const w = { start: T0 + 36 * H, end: T0 + 36 * H + 180 }
  const now = T0 + 4 * 86400

  it('keeps every minute of the window, is time-ordered, within [history start, now], and at most 200 points', () => {
    const s = buildSeries(store(4), w, now)!
    expect(s.points.length).toBeLessThanOrEqual(CHART_MAX_POINTS)
    // Every minute of the window, stamped at its close (start + 60 s).
    for (let t = w.start; t <= w.end; t += 60) expect(s.points.some(([x]) => x === t + 60), String(t)).toBe(true)
    expect(s.points.map(([t]) => t)).toEqual([...s.points.map(([t]) => t)].sort((a, b) => a - b))
    expect(new Set(s.points.map(([t]) => t)).size).toBe(s.points.length)
    expect(s.points.at(-1)![0]).toBeLessThanOrEqual(now)
    expect(s.window).toEqual(w)
  })

  it('minutes near the window, hours elsewhere, days before the hours: every point is a real close', () => {
    const st = store(4)
    const s = buildSeries(st, w, now)!
    // Each point is a real close, stamped at the end of its candle (minute, hour or day).
    for (const [t, close] of s.points) {
      const closes = [st.minute.get(t - 60)?.c, st.hour.get(t - 3600)?.c, st.day.get(t - 86400)?.c]
      expect(closes, String(t)).toContain(close)
    }
    expect(s.points[0]![0]).toBe(T0 - 9 * 86400) // the oldest day candle, at its close
  })

  it('no candles: no series; non-positive or future closes are left out', () => {
    expect(buildSeries({ minute: new Map(), hour: new Map(), day: new Map() }, w, now)).toBeNull()
    const st = store(1)
    st.hour.set(T0 + 2 * H, c(T0 + 2 * H, 0))
    st.hour.set(now + H, c(now + H, 9))
    const s = buildSeries(st, w, now)!
    expect(s.points.some(([, v]) => v <= 0)).toBe(false)
    expect(s.points.some(([t]) => t > now)).toBe(false)
  })
})

describe('budgets and the cap (review, Dec 12)', () => {
  it('a window 180 days old keeps the margin minutes dense, and the cap holds for a very wide window', () => {
    const minute = new Map<number, Candle>()
    const hour = new Map<number, Candle>()
    const W = T0 + 10 * 86400
    for (let m = -120; m < 400; m++) minute.set(W + m * 60, c(W + m * 60, 1 + m / 1e4))
    for (let h = 0; h < 180 * 24; h++) hour.set(T0 + h * H, c(T0 + h * H, 1 + (h % 50) / 100))
    const s = buildSeries({ minute, hour, day: new Map() }, { start: W, end: W + 60 }, T0 + 200 * 86400)!
    const nearWindow = s.points.filter(([t]) => t >= W - 3600 && t <= W + 2 * 3600)
    expect(nearWindow.length).toBeGreaterThan(40)
    expect(s.points.length).toBeLessThanOrEqual(CHART_MAX_POINTS)
    const wide = buildSeries({ minute, hour, day: new Map() }, { start: W, end: W + 350 * 60 }, T0 + 200 * 86400)!
    expect(wide.points.length).toBeLessThanOrEqual(CHART_MAX_POINTS)
  })
})
