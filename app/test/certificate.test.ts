import { describe, expect, it } from 'vitest'
import { certificate } from '../src/logic/certificate'
import { dated } from './fixtures'

const HASH = 'a'.repeat(64)
const DRAFT = {
  bundle_hash: HASH,
  memo: `afterchart:v1:${HASH}`,
  message: `Afterchart receipt v1\nbundle: ${HASH}\nissued: 2026-12-12T09:15:00.000Z`,
}
const ADDR = '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin'
const SIG = '5'.repeat(88)
const NOW = Date.UTC(2026, 11, 12, 12)

describe('receipt certificate: only what was signed and verified', () => {
  it('signed: the result, the hash, when it was issued, by whom; not anchored', () => {
    const c = certificate({ step: 'signed', address: ADDR, draft: DRAFT }, dated(), NOW)
    expect(c.status).toBe('Signed · not anchored')
    expect(c.rows).toEqual([
      { label: 'Result', value: 'DATED · Taken Dec 5, 09:20–09:23 UTC' },
      { label: 'Evidence hash', value: HASH, mono: true },
      { label: 'Issued', value: 'Dec 12, 09:15 UTC' },
      { label: 'Signed by', value: '9xQe…VFin', mono: true },
    ])
    expect(c.explorer).toBeNull()
    expect(c.genesis).toBeNull()
    expect(c.verified).toBe(false)
  })

  it('anchored and verified: the transaction and its explorer page; the badge only when the server verified it', () => {
    const anchored = { status: 'verified' as const, signature: SIG, genesis: null, badge: null }
    const c = certificate({ step: 'anchored', address: ADDR, draft: DRAFT, anchor: anchored }, dated(), NOW)
    expect(c.status).toBe('Anchored on devnet · verified')
    expect(c.rows.at(-1)).toEqual({ label: 'Devnet transaction', value: '5555…5555', mono: true })
    expect(c.explorer).toBe(`https://explorer.solana.com/tx/${SIG}?cluster=devnet`)
    expect(c.genesis).toBeNull()
    expect(c.verified).toBe(true)
    const withBadge = certificate(
      {
        step: 'anchored',
        address: ADDR,
        draft: DRAFT,
        anchor: { ...anchored, badge: 'Issued by a wallet holding a Seeker Genesis Token' },
      },
      dated(),
      NOW,
    )
    expect(withBadge.genesis).toBe('Issued by a wallet holding a Seeker Genesis Token')
  })

  it('sent but not final: says so, never "verified"', () => {
    const c = certificate(
      { step: 'sent', address: ADDR, draft: DRAFT, signature: SIG, pending: true, already: false },
      null,
      NOW,
    )
    expect(c.status).toBe('Sent to devnet · not yet final')
    expect(c.verified).toBe(false)
    expect(c.rows[0]!.label).toBe('Evidence hash') // no result on this phone: no result row
  })

  it('a message without an issued time shows no Issued row rather than a guess', () => {
    const c = certificate({ step: 'signed', address: ADDR, draft: { ...DRAFT, message: 'x' } }, null, NOW)
    expect(c.rows.some((r) => r.label === 'Issued')).toBe(false)
  })
})
