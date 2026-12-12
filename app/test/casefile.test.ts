import { describe, expect, it } from 'vitest'
import { fitShare, poolCounts, poolRows, readTable, regionRect } from '../src/logic/caseFile'
import { dated, several } from './fixtures'

const withBoxes = () => {
  const r = dated()
  const x = r.bundle.extraction!
  x.ticker.box = { x0: 10, y0: 10, x1: 110, y1: 30 }
  x.price_usd.box = { x0: 20, y0: 50, x1: 120, y1: 80 }
  x.change_m5.box = { x0: 20, y0: 200, x1: 60, y1: 220 }
  // Read, but the parser kept no box: listed, not outlined.
  x.change_h1.box = null
  // Unreadable with a box: never outlined, since it was not used.
  x.change_h6.box = { x0: 70, y0: 200, x1: 110, y1: 220 }
  return r
}

describe('Case file: what we read', () => {
  it('lists read fields as printed → interval, numbered in the order they are outlined', () => {
    const t = readTable(withBoxes().bundle.extraction)
    expect(t.rows.map((r) => [r.label, r.printed, r.interval, r.marker])).toEqual([
      ['Pair', 'TEST / SOL', null, 1],
      ['Price', '$2.000', '$1.9995 … $2.001', 2],
      ['5m change', '+100.0%', '99.95 … 100.1 pp', 3],
      ['1h change', '+100.0%', '99.95 … 100.1 pp', null],
      ['6h change', '+3.1%', null, null],
    ])
    expect(t.rows[4]!.status).toBe('unreadable')
    expect(t.rows[4]!.note).toBe('Not read clearly, so not used')
    expect(t.regions.map((g) => g.marker)).toEqual([1, 2, 3])
    expect(t.regions[1]!.box).toEqual({ x0: 20, y0: 50, x1: 120, y1: 80 })
  })

  it('names the fields that are not on the screenshot in one line, not as empty rows', () => {
    const t = readTable(dated().bundle.extraction)
    expect(t.absent).toBe('Not on this screenshot: Market cap, 24h change')
    expect(t.rows.some((r) => r.label === 'Market cap')).toBe(false)
  })

  it('speaks each row as one sentence', () => {
    const t = readTable(withBoxes().bundle.extraction)
    expect(t.rows[1]!.spoken).toBe('Price, outline 2: printed $2.000, stands for $1.9995 to $2.001')
    expect(t.rows[4]!.spoken).toBe('6h change: printed +3.1%, not read clearly, so not used')
  })

  it('no extraction: nothing to list', () => {
    expect(readTable(null)).toEqual({ rows: [], regions: [], absent: null })
  })
})

describe('Case file: region layout', () => {
  it('scales boxes like resizeMode contain and centres the image', () => {
    // 1000×2000 image in a 300×300 frame: scale 0.15, image 150 wide, offset 75.
    const r = regionRect({ width: 1000, height: 2000 }, { width: 300, height: 300 }, { x0: 100, y0: 200, x1: 300, y1: 400 })
    expect(r).toEqual({ left: 75 + 15, top: 30, width: 30, height: 30 })
  })

  it('leaves out a box that falls outside the displayed image (a photo shown rotated)', () => {
    expect(regionRect({ width: 1000, height: 500 }, { width: 300, height: 300 }, { x0: 10, y0: 600, x1: 50, y1: 700 })).toBeNull()
  })

  it('returns null when a size is unknown', () => {
    expect(regionRect({ width: 0, height: 10 }, { width: 300, height: 300 }, { x0: 0, y0: 0, x1: 1, y1: 1 })).toBeNull()
  })
})

describe('Case file: which pool', () => {
  it('counts only what the record holds: tokens sharing the ticker, pools found, searched, matched', () => {
    const steps = poolCounts(dated())
    expect(steps.map((s) => `${s.count} ${s.label}`)).toEqual([
      '2 tokens named TEST',
      '2 pools found',
      '1 searched',
      '1 match',
    ])
  })

  it('SEVERAL counts pools that fit a listed moment, never a match', () => {
    const steps = poolCounts(several())
    expect(steps.at(-1)!.label).toMatch(/fit a listed moment|fits a listed moment/)
  })

  it('rows: matched first, then searched, then not used with the reason', () => {
    const rows = poolRows(dated())
    expect(rows.map((p) => p.tone)).toEqual(['match', 'not_used'])
    expect(rows[0]!.tag).toBe('Match')
    expect(rows[1]!.tag).toBe('Not used')
    expect(rows[1]!.reason).toBeTruthy()
  })
})

describe('Case file: where it fits', () => {
  it('the fit bar is the share of the window minutes where every number fits', () => {
    const e = dated().bundle.evidence![0]!
    const f = fitShare(e)
    expect(f.fraction).toBeCloseTo(e.fittingMinutes / e.minutes)
    expect(f.text).toBe(`${e.fittingMinutes} of ${e.minutes} minutes fit every number`)
  })

  it('a window of zero minutes is an empty bar, not NaN', () => {
    const e = { ...dated().bundle.evidence![0]!, fittingMinutes: 0, minutes: 0 }
    expect(fitShare(e).fraction).toBe(0)
  })
})
