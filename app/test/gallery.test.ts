import { describe, expect, it } from 'vitest'
import { GALLERY_STATES } from '../src/dev/states'
import { howWeKnow } from '../src/logic/howWeKnow'
import { resultView } from '../src/logic/result'
import { timelineView } from '../src/logic/timeline'

describe('gallery states (real saved dev results and labelled synthetic ones)', () => {
  it('covers all three states and every view-model renders each one', () => {
    expect(new Set(GALLERY_STATES.map((g) => g.result.state))).toEqual(new Set(['DATED', 'SEVERAL', 'CANT_DATE']))
    for (const g of GALLERY_STATES) {
      const v = resultView(g.result, 330)
      expect(v.headline.title.length, g.name).toBeGreaterThan(0)
      expect(v.attribution).toBe('Data: CoinGecko')
      if (g.result.state === 'CANT_DATE') expect(v.reason?.what.length, g.name).toBeGreaterThan(0)
      const tl = timelineView(g.result, 330)
      if (g.result.windows.length) expect(tl?.marks.length, g.name).toBe(g.result.windows.length)
      expect(howWeKnow(g.result, 330).length, g.name).toBeGreaterThan(0)
    }
  })

  it('saved results are labelled as saved and the synthetic ones as synthetic', () => {
    for (const g of GALLERY_STATES)
      expect(g.provenance).toMatch(g.result.id.startsWith('chk-1') ? /^Synthetic/ : /^Saved dev result/)
  })

  it('no rendered headline shows NaN, undefined or null', () => {
    for (const g of GALLERY_STATES) {
      const h = resultView(g.result, 330).headline
      expect([h.title, ...h.lines].join(' '), g.name).not.toMatch(/NaN|undefined|null/)
    }
  })
})
