import { describe, expect, it } from 'vitest'
import { funnel, funnelText } from '../src/logic/funnel'
import { dated } from './fixtures'

describe('the "Finding the pool" funnel: real counts only', () => {
  it('during the check: only what the server reported', () => {
    expect(funnelText(funnel({ ticker: 'TWO', pools: 27 }, null))).toBe('27 pools named TWO')
    expect(funnel({}, null)).toEqual([])
  })

  it('once done: pools named, fit the day (from the search trace), the match', () => {
    const r = dated()
    r.bundle.search = [
      { ...r.bundle.search[0]!, status: 'searched' },
      { ...r.bundle.search[0]!, pool: 'B', status: 'ruled_out' },
      { ...r.bundle.search[0]!, pool: 'C', status: 'ruled_out' },
    ]
    expect(funnelText(funnel({ ticker: 'TEST', pools: 3 }, r))).toBe('3 pools named TEST → 1 fits the day → 1 match')
  })

  it('a refusal before the search shows only what exists', () => {
    const r = dated()
    r.state = 'CANT_DATE'
    r.windows = []
    r.bundle.search = []
    expect(funnelText(funnel(undefined, r))).toBe('1 pool named TEST')
  })
})
