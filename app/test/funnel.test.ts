import { describe, expect, it } from 'vitest'
import { funnel, funnelText } from '../src/logic/funnel'
import { dated } from './fixtures'

describe('the "Finding the pool" funnel: real counts only', () => {
  it('during the check: only the counts the server reported, never the ticker (stage details carry no text)', () => {
    expect(funnelText(funnel({ named: 27, pools: 3 }, null))).toBe(
      '27 pools share this ticker → 3 left after the address or pair check',
    )
    expect(funnelText(funnel({ named: 27, pools: 27 }, null))).toBe('27 pools share this ticker')
    expect(funnel({}, null)).toEqual([])
  })

  it('once done: pools named, fit the day (from the search trace), the match', () => {
    const r = dated()
    r.bundle.search = [
      { ...r.bundle.search[0]!, status: 'searched' },
      { ...r.bundle.search[0]!, pool: 'B', status: 'ruled_out' },
      { ...r.bundle.search[0]!, pool: 'C', status: 'ruled_out' },
    ]
    expect(funnelText(funnel({ named: 3, pools: 3 }, r))).toBe('3 pools named TEST → 1 fits the day → 1 match')
  })

  it('a pool with no record for the period does not count as fitting the day', () => {
    const r = dated()
    r.bundle.search = [
      { ...r.bundle.search[0]!, status: 'searched' },
      { ...r.bundle.search[0]!, pool: 'B', status: 'no_data', feasibleDays: [] },
      { ...r.bundle.search[0]!, pool: 'C', status: 'not_reached', feasibleDays: [] },
    ]
    expect(funnelText(funnel({ named: 3, pools: 3 }, r))).toBe('3 pools named TEST → 1 fits the day → 1 match')
  })

  it('the named count is before the address and pair checks, from the bundle as well', () => {
    const r = dated()
    r.bundle.candidates!.rejected.push({ ...r.bundle.candidates!.candidates[0]!, pool: 'X', reason: 'fragment_mismatch' })
    expect(funnelText(funnel(undefined, r))).toBe(
      '2 pools named TEST → 1 left after the address or pair check → 1 fits the day → 1 match',
    )
  })

  it('a refusal before the search shows only what exists', () => {
    const r = dated()
    r.state = 'CANT_DATE'
    r.windows = []
    r.bundle.search = []
    expect(funnelText(funnel(undefined, r))).toBe('1 pool named TEST')
  })
})
