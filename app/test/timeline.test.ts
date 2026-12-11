import { describe, expect, it } from 'vitest'
import { timelineView } from '../src/logic/timeline'
import { dated } from './fixtures'

describe('timeline: the searched history up to NOW, windows and THEN placed on it', () => {
  it('DATED: one match mark, THEN in its middle, the axis from the search start to the analysis time', () => {
    const t = timelineView(dated())!
    // Searched from Dec 2 00:00 to the analysis time Dec 9 08:30; the window is Dec 5 09:20–09:22.
    const span = Date.UTC(2026, 11, 9, 8, 30) - Date.UTC(2026, 11, 2)
    const at = (ms: number) => (ms - Date.UTC(2026, 11, 2)) / span
    expect(t.marks).toHaveLength(1)
    expect(t.marks[0]!.kind).toBe('match')
    expect(t.marks[0]!.start).toBeCloseTo(at(Date.UTC(2026, 11, 5, 9, 20)), 9)
    expect(t.marks[0]!.end).toBeCloseTo(at(Date.UTC(2026, 11, 5, 9, 23)), 9)
    expect(t.then).toBeCloseTo(at(Date.UTC(2026, 11, 5, 9, 21, 30)), 9)
    expect(t.toLabel).toBe('Now')
    expect(t.description).toBe(
      'Searched from Dec 2 2026 (UTC) to now. THEN is Dec 5 2026, 09:20 UTC, 4 days before now.',
    )
    expect(t.fromLabel).toBe('Dec 2 2026 (UTC)')
  })

  it('SEVERAL: every window marked by kind, no THEN', () => {
    const r = dated()
    r.state = 'SEVERAL'
    r.windows = [
      r.windows[0]!,
      { ...r.windows[0]!, start: '2026-12-07T10:00:00.000Z', end: '2026-12-07T10:05:00.000Z', weaker_fit: true },
    ]
    const t = timelineView(r)!
    expect(t.marks.map((m) => m.kind)).toEqual(['match', 'weaker'])
    expect(t.then).toBeNull()
    expect(t.description).toContain('2 moments')
  })

  it("CAN'T DATE with a searched range and no windows: the range alone; nothing searched: no timeline", () => {
    const r = dated()
    r.state = 'CANT_DATE'
    r.windows = []
    expect(timelineView(r)).toMatchObject({ marks: [], then: null })
    r.bundle.search = []
    expect(timelineView(r)).toBeNull()
  })

  it('positions stay inside the axis', () => {
    const r = dated()
    r.windows = [{ ...r.windows[0]!, start: '2026-12-09T08:29:00.000Z', end: '2026-12-09T08:29:00.000Z' }]
    const m = timelineView(r)!.marks[0]!
    expect(m.start).toBeGreaterThan(0.99)
    expect(m.end).toBeLessThanOrEqual(1)
  })
})
