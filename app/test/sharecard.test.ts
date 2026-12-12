import { describe, expect, it } from 'vitest'
import { shareCard } from '../src/logic/shareCard'
import { cantDate, dated, several, syntheticChart } from './fixtures'

const NOW = Date.UTC(2026, 11, 12, 12)

describe('share card: only what the result holds', () => {
  it('DATED: the window in UTC, THEN / NOW / change from AFTER, the attribution and the line', () => {
    const c = shareCard({ ...dated(), bundle: { ...dated().bundle, chart: syntheticChart() } }, NOW, null)
    expect(c.badge).toBe('DATED')
    expect(c.pair).toBe('TEST / SOL')
    expect(c.headline).toBe('Taken Dec 5, 09:20–09:23 UTC')
    expect(c.figures).toEqual([
      { label: 'THEN', value: '$2.00' },
      { label: 'NOW', value: '$1.50' },
      { label: 'Since THEN', value: '−25.0%', tone: 'fall' },
    ])
    expect(c.series!.points.length).toBeGreaterThan(2)
    expect(c.attribution).toBe('Data: CoinGecko')
    expect(c.tagline).toBe('Every chart has an after')
    expect(c.saved).toBeNull()
  })

  it('no chart in the bundle: no line is drawn, never a made-up one', () => {
    expect(shareCard(dated(), NOW, null).series).toBeNull()
  })

  it('SEVERAL: no figures without AFTER; says how many moments fit', () => {
    const c = shareCard(several(), NOW, null)
    expect(c.headline).toBe('Several moments fit')
    expect(c.detail).toContain('2 separate windows')
    expect(c.figures).toEqual([])
    expect(c.series).toBeNull()
  })

  it("CAN'T DATE: the reason, nothing else", () => {
    const c = shareCard(cantDate(), NOW, null)
    expect(c.badge).toBe("CAN'T DATE")
    expect(c.detail).toBeTruthy()
    expect(c.figures).toEqual([])
  })

  it('a saved sample keeps its label on the image', () => {
    expect(shareCard(dated(), NOW, 'Saved sample · analysed Dec 9, 2026').saved).toBe('Saved sample · analysed Dec 9, 2026')
  })

  it('the text fallback says the same, without word joiners or no-break spaces', () => {
    const m = shareCard(dated(), NOW, null).message
    expect(m).toBe('TEST / SOL: taken Dec 5, 09:20–09:23 UTC. THEN $2.00, NOW $1.50 (−25.0%). Data: CoinGecko. Every chart has an after.')
    expect(m).not.toMatch(/[\u2060\u00A0]/)
  })
})
