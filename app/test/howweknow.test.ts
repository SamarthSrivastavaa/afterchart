import { describe, expect, it } from 'vitest'
import { candidatesView, dataCallsView, evidenceTables } from '../src/logic/howWeKnow'
import { dated } from './fixtures'

describe('How we know: structured views', () => {
  it('evidence table: printed text → interval → CoinGecko range, with a verdict per row', () => {
    const [t] = evidenceTables(dated(), 330)
    expect(t!.title).toBe('At the dated window')
    expect(t!.rows.map((r) => [r.field, r.printed, r.verdict])).toEqual([
      ['Price', '$2.000', 'fits'],
      ['5m change', '+100.0%', 'fits'],
      ['1h change', '+100.0%', 'not_checked'],
    ])
    expect(t!.rows[0]!.interval).toBe('$1.9995 … $2.001')
    expect(t!.rows[0]!.record).toBe('$1.99 … $2.01 over 3 minutes')
    expect(t!.rows[2]!.spoken).toContain('not checked')
    expect(t!.caveat).toBeNull()
  })

  it('a weaker-fit window says so; a window where no minute fits shows ✗ (no_fit)', () => {
    const r = dated()
    r.bundle.evidence = [{ ...r.bundle.evidence![0]!, weaker_fit: true, toleranceFactor: 2, fittingMinutes: 0 }]
    const [t] = evidenceTables(r, 330)
    expect(t!.caveat).toContain('2×')
    expect(t!.rows.every((x) => x.verdict === 'no_fit')).toBe(true)
  })

  it('candidates: used and not used, the latter with the reason in plain words', () => {
    const c = candidatesView(dated().bundle)!
    expect(c.used).toHaveLength(1)
    expect(c.used[0]!.reason).toBe('searched') // joined with the search trace, never assumed
    expect(c.notUsed[0]!.reason).toBe('the symbol is the quote side of this pool')
    expect(c.intro).toContain('2 tokens')
  })

  it('data calls: addresses shortened, times in words', () => {
    const r = dated()
    r.bundle.data_calls = [
      {
        path: 'onchain/networks/solana/pools/TestPoo1111111111111111111111111111111111111/ohlcv/minute',
        params: {},
        fetched_at: '2026-12-09T08:29:00.000Z',
      },
    ]
    const [c] = dataCallsView(r.bundle, 0)
    expect(c!.what).not.toContain('TestPoo1111111111111111111111111111111111111')
    expect(c!.at.length).toBeGreaterThan(0)
  })
})
