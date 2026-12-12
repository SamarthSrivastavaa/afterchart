import { describe, expect, it } from 'vitest'
import { ERRORS } from '../src/logic/errors'
import { REASONS, REJECTIONS } from '../src/logic/reasons'
import { RECEIPT_ERRORS, SAME_FILE_LIMIT, SEAL_NOTE, sameFileOutcome, TRUST_LIMITS } from '../src/logic/receipt'

const BANNED = /\b(fake|scam|rug|larp)\b/i

describe('copy rules (docs/design.md, CLAUDE.md wording)', () => {
  it('every error has a title, what happened and what to do; sentence case; no exclamation marks or banned words', () => {
    for (const [k, e] of Object.entries(ERRORS)) {
      expect(e.title.length, k).toBeGreaterThan(0)
      expect(e.what.length, k).toBeGreaterThan(0)
      expect(e.next.length, k).toBeGreaterThan(0)
      expect(e.title[0], k).toBe(e.title[0]!.toUpperCase())
      expect(e.title.slice(1), k).not.toMatch(/\b[A-Z][a-z]+ [A-Z][a-z]+/) // not Title Case
      for (const t of [e.title, e.what, e.next]) {
        expect(t, k).not.toContain('!')
        expect(t, k).not.toMatch(BANNED)
      }
    }
  })

  it('reasons, rejections, receipt errors and trust limits: no exclamation marks or banned words', () => {
    const all = [
      ...Object.values(REASONS).flatMap((r) => [r.what, r.next ?? '']),
      ...Object.values(REJECTIONS),
      ...Object.values(RECEIPT_ERRORS),
      ...TRUST_LIMITS,
      SEAL_NOTE,
      SAME_FILE_LIMIT,
      ...[true, false].flatMap((m) => Object.values(sameFileOutcome(m))),
    ]
    for (const t of all) {
      expect(t).not.toContain('!')
      expect(t).not.toMatch(BANNED)
    }
  })
})
