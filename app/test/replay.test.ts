import { describe, expect, it } from 'vitest'
import { replayState } from '../src/logic/replay'
import { cantDate, dated, several } from './fixtures'

describe('"Try a sample": the saved result replayed through the stages it really went through', () => {
  it('DATED reached measuring after; the outlines come from the saved boxes and the image size', () => {
    const r = dated()
    r.bundle.extraction!.price_usd.box = { x0: 1, y0: 2, x1: 3, y1: 4 }
    const s = replayState(r, { uri: 'asset:/dated.png', width: 1080, height: 2340 })
    expect(s.phase).toBe('done')
    expect(s.reached).toBe('measuring_after')
    expect(s.detail).toEqual({
      image: { width: 1080, height: 2340 },
      regions: [{ field: 'price_usd', box: { x0: 1, y0: 2, x1: 3, y1: 4 } }],
    })
    expect(s.file).toEqual({ uri: 'asset:/dated.png', type: 'image/png', size: null })
  })

  it('SEVERAL stopped at matching; a refusal stops where its record stops', () => {
    expect(replayState(several(), null).reached).toBe('matching')
    const noSearch = cantDate('no_pools_for_ticker')
    noSearch.bundle.search = []
    expect(replayState(noSearch, null).reached).toBe('finding_pool')
    const unread = cantDate('unsupported_source')
    unread.bundle.search = []
    unread.bundle.candidates = null
    expect(replayState(unread, null).reached).toBe('reading')
  })

  it('no image: no outlines and no thumbnail, never invented ones', () => {
    const s = replayState(dated(), null)
    expect(s.detail).toEqual({})
    expect(s.file).toBeUndefined()
  })
})
