import { describe, expect, it } from 'vitest'
import { availableRanges, breaks, chartModel, nearest } from '../src/logic/chart'
import { ago, momentRange, verdict } from '../src/logic/verdict'
import { dated } from './fixtures'

const NOW = Date.UTC(2026, 11, 9, 8, 30)

describe('verdict card (v3): UTC once, local underneath with its zone, how long ago', () => {
  it('DATED: deterministic title in UTC, local line with the zone, ago', () => {
    const v = verdict(dated(), 330, NOW, () => 'IST')
    expect(v).toMatchObject({ badge: 'DATED', kicker: 'Taken', local: 'Dec 5, 14:50–14:53 IST', ago: '4 days ago' })
    // Word joiners around the dash and a no-break space before UTC: the range never breaks.
    expect(v.title).toBe('Dec 5, 09:20\u2060–\u206009:23\u00A0UTC')
    expect(v.title.replace(/\u2060/g, '').replace(/\u00A0/g, ' ')).toBe('Dec 5, 09:20–09:23 UTC')
  })

  it('no zone name: the offset; a UTC phone: no local line; another year: the year shown', () => {
    expect(verdict(dated(), 330, NOW).local).toBe('Dec 5, 14:50–14:53 UTC+5:30')
    expect(verdict(dated(), 0, NOW).local).toBeNull()
    expect(momentRange(Date.UTC(2025, 11, 5, 9, 20), Date.UTC(2025, 11, 5, 9, 23), 0, NOW)).toBe(
      'Dec 5 2025, 09:20–09:23',
    )
    expect(momentRange(Date.UTC(2026, 11, 5, 23, 58), Date.UTC(2026, 11, 6, 0, 2), 0, NOW)).toBe(
      'Dec 5, 23:58 – Dec 6, 00:02',
    )
  })

  it('ago: minutes, hours, days', () => {
    expect(ago(NOW - 30_000, NOW)).toBe('just now')
    expect(ago(NOW - 5 * 60_000, NOW)).toBe('5 minutes ago')
    expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3 hours ago')
    expect(ago(NOW - 4 * 86_400_000, NOW)).toBe('4 days ago')
  })

  it('SEVERAL and CANT_DATE: their own titles; never a moment', () => {
    const r = dated()
    r.state = 'SEVERAL'
    r.windows = [r.windows[0]!, r.windows[0]!]
    expect(verdict(r, 330, NOW)).toMatchObject({
      badge: 'SEVERAL MOMENTS',
      title: 'Several moments fit',
      local: null,
      ago: null,
    })
    r.state = 'CANT_DATE'
    r.reason = 'no_ticker'
    expect(verdict(r, 330, NOW)).toMatchObject({
      badge: "CAN'T DATE",
      title: "Can't date this screenshot",
      local: null,
    })
  })
})

describe('hero chart model (v3): real series by range, window, THEN, NOW, liquidity', () => {
  const r = dated()
  const W = Date.UTC(2026, 11, 5, 9, 20) / 1000
  r.bundle.chart = {
    points: Array.from(
      { length: 150 },
      (_, i) => [W - 3 * 86400 + i * 3600 * 1.4, 1 + (i % 7) / 10] as [number, number],
    ),
    window: { start: W, end: W + 120 },
  }

  it('All spans the whole series to NOW; Since THEN starts just before the window; Window and Day are narrower', () => {
    const all = chartModel(r, 'all')!
    expect(all.from).toBe(r.bundle.chart!.points[0]![0])
    expect(availableRanges(r)).toEqual(['day', 'since', 'all']) // Window has too few points in this sparse fixture: its chip is disabled
    expect(all.to).toBe(Math.max(r.bundle.chart!.points.at(-1)![0], r.bundle.after!.now!.at))
    const since = chartModel(r, 'since')!
    expect(since.from).toBeGreaterThanOrEqual(W - 1800) // the first point at or after the span start
    const day = chartModel(r, 'day')!
    expect(day.to - day.from).toBeLessThanOrEqual(24 * 3600 + 120)
    expect(chartModel(r, 'window')).toBeNull() // fewer than 2 points within ±30 min in this sparse fixture
  })

  it('THEN at the window middle with AFTER’s THEN price; the price span includes THEN and NOW, padded', () => {
    const m = chartModel(r, 'all')!
    expect(m.then).toEqual({ t: W + 90, price: 2 })
    expect(m.lo).toBeLessThan(Math.min(...m.points.map(([, p]) => p)))
    expect(m.hi).toBeGreaterThanOrEqual(2)
  })

  it('no series (older bundles, CAN’T DATE): no chart', () => {
    const old = dated()
    expect(chartModel(old, 'all')).toBeNull()
  })

  it('the pen lifts across a gap in the record', () => {
    expect([
      ...breaks([
        [0, 1],
        [60, 1],
        [120, 1],
        [900, 1],
        [960, 1],
      ]),
    ]).toEqual([3])
  })

  it('nearest point for the scrub tooltip', () => {
    expect(
      nearest(
        [
          [0, 1],
          [10, 2],
          [20, 3],
        ],
        12,
      ),
    ).toEqual([10, 2])
  })
})

describe('one-line rows (v3 must-fix: no repeated zones, no wall of text)', () => {
  it('utcShort: one moment in UTC, short', async () => {
    const { utcShort } = await import('../src/logic/verdict')
    expect(utcShort(Date.UTC(2026, 11, 6, 3, 0), NOW)).toBe('Dec 6, 03:00 UTC')
    expect(utcShort(Date.UTC(2025, 11, 6, 3, 0), NOW)).toBe('Dec 6 2025, 03:00 UTC')
  })

  it('liquiditySummary: one line for each case', async () => {
    const { liquiditySummary } = await import('../src/logic/result')
    expect(liquiditySummary({ available: false, reason: 'not_available_for_dex' })).toBe('Not available for this DEX')
    const base = {
      available: true as const,
      withdrawnUsd: 264_812,
      events: 500,
      truncated: true,
      largest: null,
      coveredFrom: 0,
      scannedBackTo: null,
    }
    expect(liquiditySummary(base as never)).toBe('At least $264.8K withdrawn in 500+ events')
    expect(liquiditySummary({ ...base, truncated: false, events: 1, withdrawnUsd: 1200 } as never)).toBe(
      '$1.2K withdrawn in 1 event',
    )
    expect(liquiditySummary({ ...base, truncated: false, events: 0, withdrawnUsd: 0 } as never)).toBe(
      'No LP withdrawals recorded after the window',
    )
  })
})
