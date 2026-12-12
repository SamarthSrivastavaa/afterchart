import { describe, expect, it } from 'vitest'
import { addCase, CASE_CAP, caseCounts, filterCases, parseCases } from '../src/logic/caseFiles'
import { cantDate, dated, several } from './fixtures'

const withId = <T extends { id: string }>(r: T, id: string): T => ({ ...r, id })

describe('Case files: the on-device history of results', () => {
  it('newest first, one entry per check id, capped', () => {
    let list = addCase([], withId(dated(), 'a'))
    list = addCase(list, withId(several(), 'b'))
    list = addCase(list, withId(dated(), 'a'))
    expect(list.map((r) => r.id)).toEqual(['a', 'b'])
    for (let i = 0; i < CASE_CAP + 5; i++) list = addCase(list, withId(dated(), `x${i}`))
    expect(list).toHaveLength(CASE_CAP)
    expect(list[0]!.id).toBe(`x${CASE_CAP + 4}`)
  })

  it('a saved sample is never added (it is not a check run on this phone)', () => {
    expect(addCase([], { ...dated(), cached: true }, { sample: true })).toEqual([])
  })

  it('filters by state and counts each', () => {
    const list = [withId(dated(), 'a'), withId(several(), 'b'), withId(cantDate(), 'c'), withId(dated(), 'd')]
    expect(filterCases(list, 'DATED').map((r) => r.id)).toEqual(['a', 'd'])
    expect(filterCases(list, 'all')).toHaveLength(4)
    expect(caseCounts(list)).toEqual({ all: 4, DATED: 2, SEVERAL: 1, CANT_DATE: 1 })
  })

  it('reading the store: anything that does not validate is left out, never patched', () => {
    const good = withId(dated(), 'a')
    expect(parseCases(JSON.stringify([good, { id: 'bad' }, 7]))).toHaveLength(1)
    expect(parseCases('not json')).toEqual([])
    expect(parseCases(undefined)).toEqual([])
  })
})
