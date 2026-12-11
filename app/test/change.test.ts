import { describe, expect, it } from 'vitest'
import { signedChange } from '../src/logic/change'

describe('signedChange: sign, arrow and words, never colour alone', () => {
  it('rise, fall and no change', () => {
    const up = signedChange(0.25)
    expect(up).toMatchObject({ arrow: '▲', tone: 'rise' })
    expect(up.text.startsWith('+')).toBe(true)
    expect(up.spoken).toMatch(/^up .*percent$/)
    const down = signedChange(-0.123)
    expect(down).toMatchObject({ arrow: '▼', tone: 'fall' })
    expect(down.text).toMatch(/^[−-]/)
    expect(down.spoken).toMatch(/^down .*percent$/)
    expect(signedChange(0)).toMatchObject({ arrow: '', tone: 'neutral' })
  })

  it('a change that rounds to zero is shown as no change, not as a rise', () => {
    expect(signedChange(0.00001).tone).toBe('neutral')
  })
})
