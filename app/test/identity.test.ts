import { describe, expect, it } from 'vitest'
import { APP_IDENTITY } from '../src/receipt/identity'

describe('wallet app identity (Mobile Wallet Adapter authorize)', () => {
  it('is an absolute https URI, which Phantom requires (it rejects custom schemes like afterchart://)', () => {
    const u = new URL(APP_IDENTITY.uri)
    expect(u.protocol).toBe('https:')
    expect(u.hostname).not.toMatch(/^(localhost|127\.|10\.|192\.168\.)/)
  })

  it('is the hosted backend domain, which serves the assetlinks.json wallets verify it against', () => {
    expect(new URL(APP_IDENTITY.uri).origin).toBe('https://afterchart-mbz7.onrender.com')
  })

  it('names the app', () => {
    expect(APP_IDENTITY.name).toBe('Afterchart')
  })
})
