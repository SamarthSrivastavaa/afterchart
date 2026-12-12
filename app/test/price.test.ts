import { describe, expect, it } from 'vitest'
import { priceParts, usd } from '../src/logic/format'

const SUB = '₀₁₂₃₄₅₆₇₈₉'

describe('one price formatter (v3 must-fix: consistent formats)', () => {
  it('four significant digits below $1; subscript zeros from four zeros after the point (DexScreener convention, Q43)', () => {
    expect(usd(0.002119)).toBe('$0.002119')
    expect(usd(0.000123)).toBe('$0.000123')
    expect(usd(0.00004211)).toBe('$0.0₄4211')
    expect(usd(0.000000051234)).toBe('$0.0₇5123')
    expect(usd(1.5)).toBe('$1.50')
    expect(usd(42415.11)).toBe('$42,415')
    expect(usd(-0.00004211)).toBe('−$0.0₄4211')
  })

  it('parts for a hero number: the whole part, then lighter decimals (any subscript count kept apart)', () => {
    expect(priceParts(0.002119)).toEqual({ sign: '', whole: '$0', point: '.', zeros: null, decimals: '002119' })
    expect(priceParts(0.00004211)).toEqual({
      sign: '',
      whole: '$0',
      point: '.',
      zeros: { lead: '0', count: 4 },
      decimals: '4211',
    })
    expect(priceParts(1.5)).toEqual({ sign: '', whole: '$1', point: '.', zeros: null, decimals: '50' })
    expect(priceParts(42415.11)).toEqual({ sign: '', whole: '$42,415', point: '', zeros: null, decimals: '' })
    for (const v of [0.002119, 0.00004211, 1.5, 42415.11, 0.000000051234, -0.00004211]) {
      const p = priceParts(v)
      const sub = p.zeros ? `${p.zeros.lead}${String(p.zeros.count).replace(/\d/g, (d) => SUB[Number(d)]!)}` : ''
      expect(`${p.sign}${p.whole}${p.point}${sub}${p.decimals}`).toBe(usd(v))
    }
  })
})
