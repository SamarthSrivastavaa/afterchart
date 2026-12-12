import { describe, expect, it } from 'vitest'
import { lockGeometry } from '../src/logic/lockChart'
import { dated, syntheticChart } from './fixtures'

const withChart = () => ({ ...dated(), bundle: { ...dated().bundle, chart: syntheticChart() } })

describe('Checking: the lock chart is drawn from the real series only', () => {
  it('a band at the window, the line before it, and the after line from the window to NOW', () => {
    const g = lockGeometry(withChart(), 300, 80)!
    expect(g.band.x).toBeGreaterThanOrEqual(0)
    expect(g.band.width).toBeGreaterThanOrEqual(6)
    expect(g.before.startsWith('M')).toBe(true)
    expect(g.after.startsWith('M')).toBe(true)
    // The after line starts inside the band and ends at the right edge (NOW).
    const [x0] = g.after.slice(1).split(' ').map(Number)
    expect(x0).toBeGreaterThanOrEqual(g.band.x - 0.5)
    expect(g.end.x).toBeCloseTo(300, 0)
    expect(g.afterLength).toBeGreaterThan(0)
  })

  it('no series in the bundle: nothing to draw', () => {
    expect(lockGeometry(dated(), 300, 80)).toBeNull()
  })

  it('no width yet: nothing to draw', () => {
    expect(lockGeometry(withChart(), 0, 80)).toBeNull()
  })
})
