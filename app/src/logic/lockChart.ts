/**
 * The Checking screen's lock (v3 §5, stage 4), drawn from the result's real series: the window's
 * band, the line up to it (dim), and the after line from the window to NOW, with its length so it
 * can be drawn on. Same span as the Result chart's "Since THEN" range. Pure.
 */
import type { CheckResult } from '../api/types'
import { chartModel } from './chart'

export interface LockGeometry {
  band: { x: number; width: number }
  /** The 30 minutes of line before the window. */
  before: string
  /** From the window to NOW. */
  after: string
  afterLength: number
  end: { x: number; y: number }
}

export function lockGeometry(r: Pick<CheckResult, 'bundle'>, width: number, height: number): LockGeometry | null {
  const m = chartModel(r, 'since')
  if (!m || width <= 0 || height <= 0) return null
  const span = m.to - m.from || 1
  const x = (t: number) => ((t - m.from) / span) * width
  const y = (p: number) => 4 + (1 - (p - m.lo) / (m.hi - m.lo || 1)) * (height - 8)
  const pts = m.points.map(([t, p]) => [x(t), y(p)] as const)
  const path = (ps: readonly (readonly [number, number])[]) =>
    ps.map(([a, b], i) => `${i ? 'L' : 'M'}${a.toFixed(1)} ${b.toFixed(1)}`).join(' ')
  const split = m.points.findIndex(([t]) => t >= m.window.start)
  const head = split > 0 ? pts.slice(0, split + 1) : pts.slice(0, 1)
  const tail = split >= 0 ? pts.slice(Math.max(0, split)) : pts.slice(-1)
  if (m.now) tail.push([x(m.now.t), y(m.now.price)])
  let afterLength = 0
  for (let i = 1; i < tail.length; i++)
    afterLength += Math.hypot(tail[i]![0] - tail[i - 1]![0], tail[i]![1] - tail[i - 1]![1])
  const bandX = Math.max(0, x(m.window.start))
  const last = tail.at(-1)!
  return {
    // The band covers the window's minutes, which close from start + 60 s to end + 60 s.
    band: { x: bandX, width: Math.max(6, x(m.window.end + 60) - bandX) },
    before: path(head),
    after: path(tail),
    afterLength,
    end: { x: last[0], y: last[1] },
  }
}
