import { describe, expect, it } from 'vitest'
import { howWeKnow, intervalText, outward } from '../src/logic/howWeKnow'
import { usdCompact } from '../src/logic/format'
import { ATTRIBUTION, cachedNote, liquidityRow, receiptAllowed, resultView } from '../src/logic/result'
import { cantDate, dated, several } from './fixtures'

const IST = 330

describe('result screen (T23): the three states from saved results', () => {
  it('DATED: headline, THEN with the printed price beside it, NOW with its time, AFTER rows', () => {
    const v = resultView(dated(), IST)
    expect(v.badge).toBe('DATED')
    expect(v.headline.title).toBe('Taken Dec 5 2026, 09:20–09:23 UTC')
    expect(v.headline.lines).toEqual(['Dec 5 2026, 14:50–14:53 UTC+5:30 on this phone'])
    expect(v.reason).toBeNull()
    expect(v.pair).toBe('TEST / SOL')
    expect(v.then).toEqual({
      label: 'THEN',
      value: '$2.00',
      note: 'median of 3 minute closes in the window; the screenshot shows $2.000',
    })
    expect(v.now).toEqual({ label: 'NOW', value: '$1.50', note: 'at Dec 9 2026, 08:30 UTC · 14:00 UTC+5:30' })
    expect(v.after.map((r) => [r.label, r.value])).toEqual([
      ['Change since', '−25.0%'],
      ['Highest hourly close after THEN', '+40.0%'],
      ['Lowest hourly close after THEN', '−50.0%'],
      ['Period', '3 days 23 hours'],
      ['LP withdrawals recorded by CoinGecko', 'at least $264.8K'],
    ])
    expect(v.after[1]!.note).toContain('based on hourly closes')
    expect(v.after[3]!.note).toBe('2 of 96 hours have no candle in the record')
    expect(v.afterNote).toBeNull()
    expect(v.attribution).toBe(ATTRIBUTION)
    expect(ATTRIBUTION).toBe('Data: CoinGecko')
    expect(v.analysed).toBe('Analysed Dec 9 2026, 08:30 UTC · 14:00 UTC+5:30')
  })

  it('SEVERAL MOMENTS lists every window and shows no AFTER', () => {
    const v = resultView(several(), 0)
    expect(v.badge).toBe('SEVERAL MOMENTS')
    expect(v.headline.lines).toEqual([
      '2 separate windows fit; none can be ruled out',
      'Dec 5 2026, 09:20–09:23 UTC',
      'Dec 5 2026, 19:20–19:23 UTC',
    ])
    expect([v.then, v.now, v.after, v.afterNote]).toEqual([null, null, [], null])
  })

  it("CAN'T DATE always carries a reason, and never THEN/NOW/AFTER", () => {
    const v = resultView(cantDate(), 0)
    expect(v.badge).toBe("CAN'T DATE")
    expect(v.reason!.what).toBe("No moment in CoinGecko's record for this pool matches these numbers.")
    expect([v.then, v.now, v.after]).toEqual([null, null, []])
    expect(resultView(cantDate('a_code_from_a_newer_backend'), 0).reason!.what.length).toBeGreaterThan(0)
  })

  it('DATED without AFTER says why; liquidity on another DEX says it is not available', () => {
    const r = dated()
    r.bundle.after = null
    r.bundle.after_error = 'data_timeout'
    expect(resultView(r, 0).afterNote).toBe('The market data for what happened next took too long to arrive.')
    expect(liquidityRow({ available: false, reason: 'not_available_for_dex' }, 0).note).toBe(
      "Liquidity events aren't available for this DEX.",
    )
  })

  it('a result whose state and windows disagree never claims a moment', () => {
    const r = dated()
    r.windows = []
    expect(resultView(r, 0).headline.title).toBe("Can't date this screenshot")
  })
})

describe('How we know (T24): intervals beside data ranges, every candidate with its reason, calls, method version', () => {
  const titles = (r: ReturnType<typeof dated>) => howWeKnow(r, 0).map((s) => s.title)

  it('DATED: all sections in order', () => {
    expect(titles(dated())).toEqual([
      'What the screenshot shows',
      'Which pool',
      'Fingerprint',
      'Where it looked',
      'What happened next: definitions',
      'The record',
    ])
  })

  it('each printed interval beside its data range; a missing range is said, never invented', () => {
    const fp = howWeKnow(dated(), 0).find((s) => s.title === 'Fingerprint')!
    expect(fp.lines[0]).toMatchObject({ label: 'Price', value: 'printed $1.9995 … $2.001' })
    expect(fp.lines[0]!.note).toContain('CoinGecko at the window: $1.99 … $2.01 (checked at 3 minutes)')
    expect(fp.intro).toContain('over the 3 of 3 minutes where every number fits')
    expect(fp.lines[1]!.note).toContain('98.5 … 101.3 pp') // 101.21 at 4 digits rounds outward, never inward
    expect(fp.lines[2]!.note).toContain('not checked: the record has no candle for it at the minutes that fit')
    const none = dated()
    none.bundle.evidence![0] = {
      ...none.bundle.evidence![0]!,
      fittingMinutes: 0,
      rows: none.bundle.evidence![0]!.rows.map((r) => ({ ...r, data: null, checked: 0 })),
    }
    expect(howWeKnow(none, 0).find((s) => s.title === 'Fingerprint')!.lines[0]!.note).toContain(
      'no minute of this window fits every number for this pool',
    )
  })

  it('every candidate, the rejected one with its reason; the same-ticker count', () => {
    const c = howWeKnow(dated(), 0).find((s) => s.title === 'Which pool')!
    expect(c.intro).toContain('2 tokens')
    expect(c.lines.map((l) => l.note)).toEqual([
      'pumpswap; searched',
      'raydium; not used: the symbol is the quote side of this pool',
    ])
  })

  it('printed values with status; the record with calls, method version and hashes', () => {
    const p = howWeKnow(dated(), 0)[0]!
    expect(p.lines.find((l) => l.label === '6h change')).toMatchObject({
      value: '+3.1%',
      note: 'not read clearly (not used)',
    })
    expect(p.lines.find((l) => l.label === 'Market cap')!.note).toBe('not on this screenshot')
    const rec = howWeKnow(dated(), 0).at(-1)!
    expect(rec.lines.map((l) => l.label)).toEqual([
      'Method version',
      'Analysed',
      'Data calls',
      'Bundle hash',
      'Image hash (SHA-256)',
      'Data',
    ])
    expect(rec.lines[2]).toMatchObject({ value: '2' })
    expect(rec.lines[2]!.note).toBe('/onchain/networks/solana/pools/…/ohlcv/minute, /onchain/search/pools')
  })

  it("SEVERAL has one fingerprint per window; CAN'T DATE has none but still shows the record", () => {
    expect(titles(several()).filter((t) => t.startsWith('Fingerprint'))).toEqual([
      'Fingerprint, window 1 of 2',
      'Fingerprint, window 2 of 2',
    ])
    expect(titles(cantDate())).not.toContain('Fingerprint')
    expect(titles(cantDate()).at(-1)).toBe('The record')
    const old = dated()
    delete old.bundle.evidence
    expect(titles(old)).not.toContain('Fingerprint')
  })
})

describe('intervals are shown rounded outward', () => {
  it('never narrower than the stored interval; values on the grid unchanged', () => {
    expect(outward(1.23456789, 4, -1)).toBe('1.234')
    expect(outward(1.23456789, 4, 1)).toBe('1.235')
    expect(outward(-1.23456789, 4, -1)).toBe('-1.235')
    expect(outward(10.000000000000009, 4, 1)).toBe('10')
    expect(outward(2.001, 6, 1)).toBe('2.001')
    expect(intervalText([0.0000051225, 0.0000051235], 'usd')).toBe('$0.0000051225 … $0.0000051235')
    // Never exponent notation, however small.
    expect(intervalText([5.12345678e-8, 5.13456789e-8], 'usd')).toBe('$0.0000000512345 … $0.0000000513457')
    expect(outward(1.5e-9, 4, 1)).toBe('0.0000000015')
  })
})

describe('AFTER rows say what was measured, never more (B7)', () => {
  const base = {
    available: true as const,
    label: 'x',
    withdrawnUsd: 264_860,
    events: 500,
    largest: { usd: 52_000, txHash: '5xYzAbCdEfGh1234', at: Date.UTC(2026, 11, 7) / 1000 },
    coveredFrom: Date.UTC(2026, 11, 5, 9, 23) / 1000,
    coveredTo: Date.UTC(2026, 11, 9) / 1000,
    scannedBackTo: Date.UTC(2026, 11, 6) / 1000,
  }

  it('a truncated scan: a lower bound rounded down, "at least" events, how far back was read, largest among those read', () => {
    const r = liquidityRow({ ...base, truncated: true }, 0)
    expect(r.value).toBe('at least $264.8K')
    expect(r.note).toContain('At least 500 withdrawal events')
    expect(r.note).toContain('read back to Dec 6 2026, 00:00 UTC, not all the way to Dec 5 2026, 09:23 UTC')
    expect(r.note).toContain('Largest among those read $52.0K')
    expect(r.note).toContain('transaction 5xYzAb…1234')
  })

  it('a complete scan: the sum, the count from the window end, the largest with its transaction', () => {
    const r = liquidityRow({ ...base, truncated: false }, 0)
    expect(r.value).toBe('$264.9K')
    expect(r.note).toMatch(
      /^500 withdrawal events from Dec 5 2026, 09:23 UTC\. Largest \$52\.0K at Dec 7 2026, 00:00 UTC \(transaction 5xYzAb…1234\)\. A measured sum/,
    )
  })

  it('compact USD never shows 1000.0K, and rounds down for lower bounds', () => {
    expect(usdCompact(999_960)).toBe('$1.00M')
    expect(usdCompact(999_960, 'down')).toBe('$999.9K')
    expect(usdCompact(1_999_999, 'down')).toBe('$1.99M')
    expect(usdCompact(999.999, 'down')).toBe('$999.99')
    expect(usdCompact(999.999)).toBe('$1.0K')
  })

  it('with no THEN, no "hours have no candle" claim; a non-positive THEN says so', () => {
    const r = dated()
    r.bundle.after!.then = null
    r.bundle.after!.thenMissing = 'non_positive_price'
    r.bundle.after!.hoursUsed = 0
    const v = resultView(r, 0)
    expect(v.after.find((x) => x.label === 'Period')!.note ?? '').not.toContain('no candle')
    expect(v.afterNote).toMatch(/not positive prices/)
  })
})

describe('cached and unstored results', () => {
  it('a cached live result says it is the earlier result; a fresh one says nothing', () => {
    expect(cachedNote({ cached: true, analysis_time: '2026-12-09T08:30:00.000Z' }, 0)).toBe(
      'This image was already checked on Dec 9 2026, 08:30 UTC; showing that result. NOW and AFTER are as of then.',
    )
    expect(cachedNote({ cached: false, analysis_time: '2026-12-09T08:30:00.000Z' }, 0)).toBeNull()
  })

  it('no receipt for results the server does not store (data timeouts)', () => {
    expect(receiptAllowed(dated())).toBe(true)
    expect(receiptAllowed(cantDate('data_timeout'))).toBe(false)
    const r = dated()
    r.bundle.after_error = 'data_unavailable'
    expect(receiptAllowed(r)).toBe(false)
  })
})

describe('Where it looked names whole UTC days', () => {
  it('from the first to the last day searched', () => {
    const r = dated()
    r.bundle.search = [
      {
        ...(r.bundle.search[0] ?? {}),
        pool: 'P',
        status: 'searched',
        searchedFrom: Date.UTC(2026, 11, 1) / 1000,
        searchedTo: Date.UTC(2026, 11, 5) / 1000,
        feasibleDays: [1],
        feasibleHours: [1, 2],
        calls: 3,
      } as never,
    ]
    const sec = howWeKnow(r, 0).find((x) => x.title === 'Where it looked')!
    expect(sec.lines[0]!.note).toContain('UTC days Dec 1 2026 to Dec 5 2026')
  })
})

describe('every time is UTC with local time beside it (docs/design.md)', () => {
  it('UTC first, then local; the local date when it differs; UTC only on a UTC phone; offset per moment', async () => {
    const { dateTimeText } = await import('../src/logic/format')
    expect(dateTimeText(Date.UTC(2026, 11, 9, 20, 0), 330)).toBe('Dec 9 2026, 20:00 UTC · Dec 10, 01:30 UTC+5:30')
    expect(dateTimeText(Date.UTC(2026, 11, 9, 8, 30), 0)).toBe('Dec 9 2026, 08:30 UTC')
    // Offset as a function of the moment (daylight saving then, not now).
    const dst = (ms: number) => (ms < Date.UTC(2026, 2, 8) ? -300 : -240)
    expect(dateTimeText(Date.UTC(2026, 2, 1, 15), dst)).toBe('Mar 1 2026, 15:00 UTC · 10:00 UTC−5')
    expect(dateTimeText(Date.UTC(2026, 2, 9, 15), dst)).toBe('Mar 9 2026, 15:00 UTC · 11:00 UTC−4')
  })
})
