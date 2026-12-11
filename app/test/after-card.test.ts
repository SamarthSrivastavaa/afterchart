import { describe, expect, it } from 'vitest'
import type { After } from '../src/api/types'
import { speakPrices, spokenUsd } from '../src/logic/format'
import { afterCard, figuresLayout } from '../src/logic/result'
import { dated } from './fixtures'

const base = () => dated().bundle.after as After
const H = (h: number) => Date.UTC(2026, 11, 6, h) / 1000

describe('AFTER card: labelled by what the record shows (review, Dec 11)', () => {
  it('a rise and a fall: highest and lowest close after THEN, each with its hour in UTC and local', () => {
    const c = afterCard(
      {
        ...base(),
        largestRise: { change: 0.25, close: 2.5, hour: H(3) },
        largestFall: { change: -0.4, close: 1.2, hour: H(9) },
      },
      330,
    )!
    expect(c.highest).toMatchObject({ label: 'Highest close after THEN', change: 0.25 })
    expect(c.lowest).toMatchObject({ label: 'Lowest close after THEN', change: -0.4 })
    expect(c.highest!.when).toMatch(/^highest hourly close, in the hour from .*UTC · .*UTC\+5:30$/)
    expect(c.oneHour).toBe(false)
  })

  it('never above THEN: the "highest" is not called a rise', () => {
    const c = afterCard(
      {
        ...base(),
        largestRise: { change: -0.05, close: 1.9, hour: H(3) },
        largestFall: { change: -0.4, close: 1.2, hour: H(9) },
      },
      0,
    )!
    expect(c.highest!.label).toBe('Never closed above THEN')
  })

  it('never below THEN: the "lowest" is not called a fall', () => {
    const c = afterCard(
      {
        ...base(),
        largestRise: { change: 0.5, close: 3, hour: H(3) },
        largestFall: { change: 0.1, close: 2.2, hour: H(9) },
      },
      0,
    )!
    expect(c.lowest!.label).toBe('Never closed below THEN')
  })

  it('one hour of data: both figures are that hour, and it says so', () => {
    const c = afterCard(
      {
        ...base(),
        largestRise: { change: 0.1, close: 2.2, hour: H(3) },
        largestFall: { change: 0.1, close: 2.2, hour: H(3) },
      },
      0,
    )!
    expect(c.oneHour).toBe(true)
    expect(c.basis).toContain('one hour')
  })

  it('no THEN: no AFTER card', () => {
    expect(afterCard({ ...base(), then: null }, 0)).toBeNull()
  })
})

describe('figures layout and spoken prices', () => {
  it('side by side only when both values fit half the width at this font scale; never wraps a price', () => {
    // 360 dp: (180 − 50) / 20 = 6 characters per card.
    expect(figuresLayout(['$2.00', '$1.50'], 1, 360)).toBe('row')
    expect(figuresLayout(['$0.2119', '$1.50'], 1, 360)).toBe('stack')
    expect(figuresLayout(['$0.000005123', '$1.50'], 1, 412)).toBe('stack')
    // 412 dp at 1.1×: (206 − 50) / 22 = 7 characters.
    expect(figuresLayout(['$43,210', '$1.50'], 1.1, 412)).toBe('row')
    expect(figuresLayout(['$43,210', '$1.50'], 1.3, 412)).toBe('stack')
  })

  it('prices read as dollars', () => {
    expect(spokenUsd('$0.002119')).toBe('0.002119 dollars')
    expect(spokenUsd('$1.2M')).toBe('1.2 million dollars')
    expect(spokenUsd('n/a')).toBe('n/a')
    expect(speakPrices('median of 3 minute closes; the screenshot shows $0.002119')).toBe(
      'median of 3 minute closes; the screenshot shows 0.002119 dollars',
    )
  })
})
