import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import type { CheckWindow } from '../src/api/types'
import {
  durationText,
  offsetLabel,
  pct,
  pp,
  rangeText,
  shortAddress,
  usd,
  usdCompact,
  windowText,
} from '../src/logic/format'
import { fill, headline, numbersIn, numbersNotInFacts, TEMPLATES } from '../src/logic/headline'
import { REASONS, reasonText, REJECTIONS, rejectionText } from '../src/logic/reasons'

const win = (start: string, end: string, extra: Partial<CheckWindow> = {}): CheckWindow => ({
  start,
  end,
  width_minutes: (Date.parse(end) - Date.parse(start)) / 60_000 + 1,
  token: 'T',
  pools: ['P'],
  constraints_used: 4,
  weaker_fit: false,
  incomplete: false,
  ...extra,
})

describe('format', () => {
  it('window as a UTC range with the local time beside it; the end minute is included', () => {
    expect(windowText('2026-12-14T14:05:00Z', '2026-12-14T14:19:00Z', 330)).toEqual({
      utc: 'Dec 14 2026, 14:05–14:20 UTC',
      local: 'Dec 14 2026, 19:35–19:50 UTC+5:30',
    })
    expect(windowText('2026-12-14T14:05:00Z', '2026-12-14T14:19:00Z', 0).local).toBeNull()
    expect(rangeText('2026-12-14T23:50:00Z', '2026-12-15T00:09:00Z', 0)).toBe('Dec 14 2026, 23:50 – Dec 15 2026, 00:10')
    expect(offsetLabel(-240)).toBe('UTC−4')
    expect(offsetLabel(345)).toBe('UTC+5:45')
  })

  it('prices with four significant digits, tiny ones with subscript zeros (v3, DexScreener convention); percentages and durations', () => {
    expect(usd(0.000005123)).toBe('$0.0₅5123')
    expect(usd(0.012345)).toBe('$0.01235')
    expect(usd(1.5)).toBe('$1.50')
    expect(usd(264812.4)).toBe('$264,812')
    expect(usdCompact(1_204_000)).toBe('$1.20M')
    expect(usdCompact(264_800)).toBe('$264.8K')
    expect(pct(0.1234)).toBe('+12.3%')
    expect(pct(-0.05)).toBe('−5.0%')
    expect(pct(-0.0001)).toBe('0.0%')
    expect(pp(-3.1)).toBe('−3.10')
    expect(durationText(3 * 86400 + 4 * 3600)).toBe('3 days 4 hours')
    expect(durationText(60)).toBe('1 minute')
    expect(shortAddress('7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU')).toBe('7xKX…gAsU')
  })
})

describe('reasons', () => {
  it('covers every reason code the backend can return, and never shows a raw code', () => {
    const backend = [
      'unsupported_source',
      'unsupported_chain',
      'too_few_readable_numbers',
      'no_ticker',
      'no_pools_for_ticker',
      'address_not_found',
      'no_pools_for_pair',
      'too_many_tokens',
      'too_many_pools',
      'no_match',
      'no_record',
      'too_many_moments',
      'too_many_hours',
      'window_too_wide',
      'too_few_constraints_checked',
      'incomplete_record',
      'near_miss_inconclusive',
      'search_budget_exceeded',
      'data_timeout',
      'data_unavailable',
    ]
    expect(Object.keys(REASONS).sort()).toEqual([...backend].sort())
    expect(reasonText('no_match').what).toBe("No moment in CoinGecko's record for this pool matches these numbers.")
    expect(reasonText('something_new').what).not.toContain('something_new')
    expect(reasonText(null).what.length).toBeGreaterThan(0)
    expect(reasonText('toString').what).toBe(reasonText(null).what)
    expect(Object.keys(REJECTIONS).sort()).toEqual([
      'fragment_mismatch',
      'quote_mismatch',
      'symbol_mismatch',
      'ticker_is_quote',
    ])
    expect(rejectionText('constructor')).toBe('not used')
  })

  it('describes the record, never people', () => {
    const all = [...Object.values(REASONS).flatMap((r) => [r.what, r.next ?? '']), ...Object.values(REJECTIONS)]
      .join(' ')
      .toLowerCase()
    for (const w of ['fake', 'larp', 'rug', 'scam', 'lie', 'liar', 'fraud', 'manipulat']) expect(all).not.toContain(w)
  })
})

describe('headline templates (PLAN A: a headline number not in the facts is rejected)', () => {
  it('templates and reason lines contain no digits of their own', () => {
    for (const t of Object.values(TEMPLATES)) expect(numbersIn(t)).toEqual([])
    for (const r of Object.values(REASONS)) expect(numbersIn(r.what)).toEqual([])
  })

  it('rejects a sentence with a number not in the facts', () => {
    expect(
      numbersNotInFacts('Taken Dec 14 2026, 14:05–14:20 UTC, up 100x', { utc: 'Dec 14 2026, 14:05–14:20 UTC' }),
    ).toEqual(['100'])
    expect(() => fill('Taken {utc}, 3 hours before the top', { utc: 'Dec 14 2026, 14:05–14:20 UTC' })).toThrow()
    expect(() => fill('Taken {when}', { utc: 'x' })).toThrow()
    expect(fill('Taken {utc}', { utc: 'Dec 14 2026, 14:05–14:20 UTC' })).toBe('Taken Dec 14 2026, 14:05–14:20 UTC')
  })

  it('the three states', () => {
    const one = win('2026-12-14T14:05:00Z', '2026-12-14T14:19:00Z')
    expect(headline({ state: 'DATED', reason: null, windows: [one] }, 330)).toEqual({
      title: 'Taken Dec 14 2026, 14:05–14:20 UTC',
      lines: ['Dec 14 2026, 19:35–19:50 UTC+5:30 on this phone'],
    })
    const two = win('2026-12-15T02:00:00Z', '2026-12-15T02:09:00Z')
    expect(headline({ state: 'SEVERAL', reason: null, windows: [one, two] }, 0)).toEqual({
      title: 'Several moments fit these numbers',
      lines: [
        '2 separate windows fit; none can be ruled out',
        'Dec 14 2026, 14:05–14:20 UTC',
        'Dec 15 2026, 02:00–02:10 UTC',
      ],
    })
    // Local time beside each window, the weaker fit said, and tokens named when they differ.
    const tokA = 'So11111111111111111111111111111111111111112'
    const tokB = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263'
    expect(
      headline(
        {
          state: 'SEVERAL',
          reason: null,
          windows: [
            win(one.start, one.end, { token: tokA }),
            win(two.start, two.end, { token: tokB, weaker_fit: true }),
          ],
        },
        330,
      ).lines,
    ).toEqual([
      '2 separate windows fit; none can be ruled out',
      'Dec 14 2026, 14:05–14:20 UTC · Dec 14 2026, 19:35–19:50 UTC+5:30 on this phone · token So11…1112',
      'Dec 15 2026, 02:00–02:10 UTC · Dec 15 2026, 07:30–07:40 UTC+5:30 on this phone · fits only with widened tolerances · token DezX…B263',
    ])
    expect(headline({ state: 'CANT_DATE', reason: 'no_match', windows: [] }, 0)).toEqual({
      title: "Can't date this screenshot",
      lines: ["No moment in CoinGecko's record for this pool matches these numbers."],
    })
  })

  it('never claims a moment the windows do not support', () => {
    const one = win('2026-12-14T14:05:00Z', '2026-12-14T14:19:00Z')
    expect(headline({ state: 'DATED', reason: null, windows: [] }, 0).title).toBe("Can't date this screenshot")
    expect(headline({ state: 'DATED', reason: null, windows: [one, one] }, 0).title).toBe("Can't date this screenshot")
    expect(headline({ state: 'SEVERAL', reason: null, windows: [one] }, 0).title).toBe("Can't date this screenshot")
  })

  it('property: every number in any headline comes from the result (window times, count)', () => {
    const minute = fc.integer({ min: Date.UTC(2024, 0, 1) / 60_000, max: Date.UTC(2027, 0, 1) / 60_000 })
    const w = fc
      .tuple(minute, fc.integer({ min: 0, max: 600 }))
      .map(([s, d]) => win(new Date(s * 60_000).toISOString(), new Date((s + d) * 60_000).toISOString()))
    fc.assert(
      fc.property(
        fc.constantFrom('DATED', 'SEVERAL', 'CANT_DATE' as const),
        fc.array(w, { maxLength: 6 }),
        fc.integer({ min: -720, max: 840 }),
        fc.constantFrom(null, 'no_match', 'window_too_wide'),
        (state, windows, off, reason) => {
          const h = headline({ state, reason, windows }, off)
          // Facts computed independently of format.ts: the day, year and HH:MM of each window's
          // start and end (+1 min) in UTC and at the phone's offset, and the offset itself.
          const facts: Record<string, string> = {
            count: String(windows.length),
            off: `${Math.floor(Math.abs(off) / 60)}:${String(Math.abs(off) % 60).padStart(2, '0')} ${Math.floor(Math.abs(off) / 60)}`,
          }
          windows.forEach((x, i) => {
            ;[Date.parse(x.start), Date.parse(x.end) + 60_000].forEach((ms, j) => {
              for (const o of [0, off]) {
                const iso = new Date(ms + o * 60_000).toISOString()
                facts[`f${i}_${j}_${o}`] = `${Number(iso.slice(8, 10))} ${iso.slice(0, 4)} ${iso.slice(11, 16)}`
              }
            })
          })
          expect(numbersNotInFacts([h.title, ...h.lines].join(' '), facts)).toEqual([])
          expect(h.title).not.toBe(TEMPLATES.fallback)
        },
      ),
      { numRuns: 500 },
    )
  })
})
