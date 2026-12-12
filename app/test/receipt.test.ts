import { describe, expect, it } from 'vitest'
import { ApiError } from '../src/api/client'
import type { Blockhash, ReceiptDraft } from '../src/api/types'
import { supportedLine } from '../src/config/sources'
import { ERRORS, errorView, retryText } from '../src/logic/errors'
import {
  base58,
  confirmAnchor,
  draftIsValid,
  feeCheck,
  GENESIS_BADGE_TEXT,
  MEMO_FEE_LAMPORTS,
  receiptErrorText,
  ReceiptError,
  RENT_EXEMPT_MIN_LAMPORTS,
  sendAnchor,
  signReceipt,
  solText,
  TRUST_LIMITS,
  TRUST_LINE,
  type WalletPort,
} from '../src/logic/receipt'
import { resultView } from '../src/logic/result'
import { loadSamples, sampleLabel } from '../src/logic/samples'
import { cantDate, dated } from './fixtures'

const HASH = 'c'.repeat(64)
const DRAFT: ReceiptDraft = {
  bundle_hash: HASH,
  memo: `afterchart:v1:${HASH}`,
  message: `Afterchart receipt v1\nbundle: ${HASH}\nissued: 2026-12-12T09:15:00.000Z`,
}
const ADDR = '7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU'
const BH: Blockhash = {
  blockhash: 'EkSnNWid2cvwEVnVx9aBqawnmiCNiDgp3gUdkDPTKN1N',
  lastValidBlockHeight: 1234,
  balance_lamports: 2_000_000_000,
}

describe('receipt texts match B8 and the backend', () => {
  it('trust limits, trust line and Genesis badge', () => {
    expect(TRUST_LINE).toBe(
      'A signature shows who issued this receipt and when it was anchored, not that the screenshot or the analysis is true.',
    )
    expect(TRUST_LIMITS).toHaveLength(4)
    expect(GENESIS_BADGE_TEXT).not.toMatch(/signed on a Seeker/i)
  })

  it('only the exact B8 message and memo for the hash are accepted for signing', () => {
    expect(draftIsValid(DRAFT)).toBe(true)
    expect(draftIsValid({ ...DRAFT, memo: `afterchart:v1:${'d'.repeat(64)}` })).toBe(false)
    expect(draftIsValid({ ...DRAFT, message: `${DRAFT.message}\nsend 5 SOL to x` })).toBe(false)
    expect(draftIsValid({ ...DRAFT, message: DRAFT.message.replace(HASH, 'd'.repeat(64)) })).toBe(false)
    expect(draftIsValid({ ...DRAFT, message: DRAFT.message.replace('2026-12-12T09:15:00.000Z', 'tomorrow') })).toBe(
      false,
    )
    expect(draftIsValid({ ...DRAFT, bundle_hash: 'C'.repeat(64), memo: `afterchart:v1:${'C'.repeat(64)}` })).toBe(false)
  })

  it('base58 matches known vectors', () => {
    expect(base58(new Uint8Array([]))).toBe('')
    expect(base58(new Uint8Array([0, 0, 1]))).toBe('112')
    expect(base58(new TextEncoder().encode('hello world'))).toBe('StV1DL6CwTryKyV')
    expect(base58(new Uint8Array(32))).toBe('11111111111111111111111111111111')
  })
})

describe('Sign receipt (signMessages path)', () => {
  it('signs the exact message bytes and posts the base58 signature', async () => {
    const signed: string[] = []
    const posted: string[] = []
    const client = {
      createReceipt: async () => DRAFT,
      postMessageSignature: async (_h: string, sig: string) => (posted.push(sig), { verified: true }),
    }
    const wallet: Pick<WalletPort, 'signMessage'> = {
      signMessage: async (_a, m) => (signed.push(new TextDecoder().decode(m)), new Uint8Array([1, 2, 3])),
    }
    expect(await signReceipt(client, wallet, 'chk-1', ADDR)).toEqual(DRAFT)
    expect(signed).toEqual([DRAFT.message])
    expect(posted).toEqual([base58(new Uint8Array([1, 2, 3]))])
  })

  it('never asks the wallet to sign a draft in another form; an unverified signature is an error', async () => {
    let asked = false
    const wallet = { signMessage: async () => ((asked = true), new Uint8Array(64)) }
    await expect(
      signReceipt(
        {
          createReceipt: async () => ({ ...DRAFT, message: 'anything' }),
          postMessageSignature: async () => ({ verified: true }),
        },
        wallet,
        'c',
        ADDR,
      ),
    ).rejects.toMatchObject({ code: 'draft_mismatch' })
    expect(asked).toBe(false)
    await expect(
      signReceipt(
        { createReceipt: async () => DRAFT, postMessageSignature: async () => ({ verified: false }) },
        wallet,
        'c',
        ADDR,
      ),
    ).rejects.toMatchObject({ code: 'not_verified' })
  })
})

describe('Anchor on Solana (devnet memo path)', () => {
  const sent: unknown[] = []
  const wallet: Pick<WalletPort, 'signAndSendMemo'> = { signAndSendMemo: async (a) => (sent.push(a), 'TxSig111') }

  it('fee check from the backend balance, then the memo with the backend blockhash; confirming is a separate step', async () => {
    sent.length = 0
    const sig = await sendAnchor({ blockhash: async () => BH }, wallet, DRAFT, ADDR)
    expect(sig).toBe('TxSig111')
    expect(sent).toEqual([{ address: ADDR, memo: DRAFT.memo, blockhash: BH.blockhash, lastValidBlockHeight: 1234 }])
    const posted: string[] = []
    const r = await confirmAnchor(
      {
        postTx: async (_h, s) => (
          posted.push(s),
          { status: 'verified' as const, genesis: { checked: true, holds: true } }
        ),
      },
      HASH,
      sig,
    )
    expect(r).toEqual({
      status: 'verified',
      signature: 'TxSig111',
      genesis: { checked: true, holds: true },
      badge: GENESIS_BADGE_TEXT,
    })
    expect(posted).toEqual(['TxSig111'])
  })

  it('no badge without a passing Genesis check; pending after the tries, re-confirmed with the same signature and no new transaction', async () => {
    sent.length = 0
    const noG = await confirmAnchor(
      { postTx: async () => ({ status: 'verified' as const, genesis: { checked: true, holds: false } }) },
      HASH,
      'TxSig111',
    )
    expect(noG).toMatchObject({ status: 'verified', badge: null })
    let tries = 0
    const pend = await confirmAnchor(
      { postTx: async () => (tries++, { status: 'pending' as const }) },
      HASH,
      'TxSig111',
      3,
    )
    expect(pend).toEqual({ status: 'pending', signature: 'TxSig111' })
    expect(tries).toBe(3)
    const again = await confirmAnchor(
      { postTx: async (_h, s) => ({ status: 'verified' as const, genesis: null, s }) },
      HASH,
      pend.signature,
    )
    expect(again).toMatchObject({ status: 'verified', signature: 'TxSig111' })
    expect(sent).toEqual([])
  })

  it('a low balance or an odd blockhash stops before the wallet', async () => {
    sent.length = 0
    await expect(
      sendAnchor({ blockhash: async () => ({ ...BH, balance_lamports: 10 }) }, wallet, DRAFT, ADDR),
    ).rejects.toMatchObject({ code: 'insufficient_devnet_sol' })
    await expect(
      sendAnchor({ blockhash: async () => ({ ...BH, balance_lamports: MEMO_FEE_LAMPORTS + 1 }) }, wallet, DRAFT, ADDR),
    ).rejects.toMatchObject({ code: 'insufficient_devnet_sol' })
    await expect(
      sendAnchor({ blockhash: async () => ({ ...BH, blockhash: 'not base58 0OIl' }) }, wallet, DRAFT, ADDR),
    ).rejects.toMatchObject({ code: 'bad_blockhash' })
    await expect(
      sendAnchor({ blockhash: async () => BH }, wallet, { ...DRAFT, memo: 'x' }, ADDR),
    ).rejects.toMatchObject({ code: 'draft_mismatch' })
    expect(sent).toEqual([])
  })

  it('fee check: the fee, and the account left rent-exempt or empty; amounts written out in full', () => {
    expect(feeCheck(MEMO_FEE_LAMPORTS)).toMatchObject({ ok: true })
    expect(feeCheck(MEMO_FEE_LAMPORTS - 1)).toMatchObject({ ok: false })
    expect(feeCheck(MEMO_FEE_LAMPORTS + 1)).toMatchObject({ ok: false })
    expect(feeCheck(MEMO_FEE_LAMPORTS + RENT_EXEMPT_MIN_LAMPORTS - 1)).toMatchObject({ ok: false })
    expect(feeCheck(MEMO_FEE_LAMPORTS + RENT_EXEMPT_MIN_LAMPORTS)).toMatchObject({ ok: true })
    expect(feeCheck(MEMO_FEE_LAMPORTS - 1).text).toContain('faucet.solana.com')
    expect(feeCheck(MEMO_FEE_LAMPORTS - 1).text).toContain('at least 0.00089588 devnet SOL')
    expect(feeCheck(2_000_000_000).text).toBe('Network fee: 0.000005 devnet SOL. Your devnet balance: 2 SOL.')
    expect(feeCheck(100).text).toContain('Your devnet balance: 0.0000001 SOL.')
    expect(feeCheck(undefined)).toMatchObject({ ok: true, balanceLamports: null })
    expect(solText(1)).toBe('0.000000001')
  })

  it('receipt errors say what happened to the receipt, not to a check', () => {
    expect(receiptErrorText(new ApiError('conflict', 409, null, 'already_anchored'))).toMatch(/already anchored/)
    expect(receiptErrorText(new ApiError('bad_request', 400, null, 'memo_mismatch'))).toMatch(
      /memo does not name this receipt/,
    )
    expect(receiptErrorText(new ApiError('bad_request', 400, null, 'signer_mismatch'))).toMatch(
      /not signed by the wallet/,
    )
    expect(receiptErrorText(new ApiError('bad_request', 400, null, 'failed'))).toMatch(/failed on devnet/)
    expect(receiptErrorText(new ApiError('service_unavailable', 503, null, 'solana_unavailable'))).toMatch(
      /cannot reach Solana devnet/,
    )
    expect(receiptErrorText(new ApiError('timeout'))).toMatch(/not sent twice/)
    expect(receiptErrorText(new ApiError('rate_limited', 429, 60, 'rate_limited'))).toMatch(/receipt requests/)
    expect(receiptErrorText(new ReceiptError('insufficient_devnet_sol'))).toMatch(/devnet SOL/)
    // The same 404 means different things when signing and when anchoring; a missing devnet tx is its own case.
    expect(receiptErrorText(new ApiError('not_found', 404, null, 'not_found'), 'sign')).toMatch(
      /no longer holds this result/,
    )
    expect(receiptErrorText(new ApiError('not_found', 404, null, 'not_found'), 'anchor')).toMatch(/no signed receipt/)
    expect(receiptErrorText(new ApiError('bad_request', 400, null, 'not_found'), 'anchor')).toMatch(
      /not found on devnet yet/,
    )
    expect(receiptErrorText(new ReceiptError('image_unreadable'))).toMatch(/no longer readable/)
    for (const e of [new ApiError('server_error', 500), new Error('x'), new ApiError('offline')]) {
      const t = receiptErrorText(e)
      expect(t).not.toMatch(/this check|many checks|the check did/i)
      expect(t.length).toBeGreaterThan(10)
    }
  })
})

describe('error states (T25): what happened and what to do', () => {
  it('every kind has a title, a cause and a next step; nothing blames anyone', () => {
    for (const [k, v] of Object.entries(ERRORS)) {
      expect(v.title.length, k).toBeGreaterThan(0)
      expect(v.what.length, k).toBeGreaterThan(0)
      expect(v.next.length, k).toBeGreaterThan(0)
      expect(`${v.what} ${v.next}`.toLowerCase()).not.toMatch(/fake|scam|rug|larp/)
    }
    expect(errorView(new ApiError('offline')).title).toBe('No connection')
    expect(errorView(new Error('x'))).toBe(ERRORS.unknown)
    expect(retryText(new ApiError('rate_limited', 429, 300))).toBe('Try again in about 5 minutes.')
    expect(retryText(new ApiError('rate_limited', 429, null))).toBeNull()
    expect(ERRORS.rate_limited.what).toMatch(/this network/)
    expect(ERRORS.paused.next).not.toMatch(/today/)
  })

  it('the server status and error code map to a kind, keeping the code', () => {
    // (the full contract with the real backend is in backend/test/app-client.test.ts)
    expect(new ApiError('conflict', 409, null, 'already_anchored')).toMatchObject({
      kind: 'conflict',
      code: 'already_anchored',
    })
  })
})

describe('samples (T25)', () => {
  it('labelled "Saved sample · analysed {date}", opened from the saved JSON; an invalid file is left out', () => {
    const { samples, rejected } = loadSamples([
      { key: 'one', json: dated(), image: 1, imageType: 'image/png' },
      { key: 'broken', json: { ...dated(), state: 'MAYBE' }, image: 2, imageType: 'image/png' },
      { key: 'empty', json: null, image: 3, imageType: 'image/png' },
    ])
    expect(samples.map((s) => s.key)).toEqual(['one'])
    expect(samples[0]!.label).toBe('Saved sample · analysed Dec 9, 2026')
    expect(samples[0]!.result.cached).toBe(true)
    expect(rejected).toEqual(['broken', 'empty'])
    expect(sampleLabel({ analysis_time: '2026-12-31T23:30:00Z' })).toBe('Saved sample · analysed Dec 31, 2026')
  })
})

describe('unsupported source lists the supported apps (E)', () => {
  it('names them, or says none is supported yet (PLACEHOLDER(T09))', () => {
    expect(supportedLine(['DexScreener', 'GeckoTerminal', 'Birdeye'])).toBe(
      'Supported: token pages in DexScreener, GeckoTerminal and Birdeye.',
    )
    expect(supportedLine([])).toBe('No chart app is supported in this build yet.')
    const v = resultView(cantDate('unsupported_source'), 0, ['DexScreener', 'GeckoTerminal'])
    expect(v.reason!.next).toMatch(/^Supported: token pages in DexScreener and GeckoTerminal\. /)
    expect(resultView(cantDate('no_match'), 0, ['X']).reason!.next).toBeNull()
  })
})

describe('receipt screen helpers', () => {
  it('explorer link on devnet; steps follow the flow', async () => {
    const { explorerUrl, receiptSteps } = await import('../src/logic/receipt')
    expect(explorerUrl('5abc')).toBe('https://explorer.solana.com/tx/5abc?cluster=devnet')
    expect(receiptSteps('connected').map((s) => s.status)).toEqual(['active', 'pending', 'pending'])
    expect(receiptSteps('signed').map((s) => s.status)).toEqual(['done', 'active', 'pending'])
    expect(receiptSteps('sent').map((s) => s.status)).toEqual(['done', 'done', 'active'])
    expect(receiptSteps('anchored').map((s) => s.status)).toEqual(['done', 'done', 'done'])
  })
})

describe('where an anchor error leaves the flow', () => {
  it('only a transaction that cannot anchor allows a new one; transient errors re-check the same one', async () => {
    const { anchorErrorOutcome } = await import('../src/logic/receipt')
    const { ApiError } = await import('../src/api/client')
    expect(anchorErrorOutcome(new ApiError('bad_request', 400, null, 'failed'))).toBe('anchor_again')
    expect(anchorErrorOutcome(new ApiError('bad_request', 400, null, 'signer_mismatch'))).toBe('anchor_again')
    expect(anchorErrorOutcome(new ApiError('bad_request', 400, null, 'memo_mismatch'))).toBe('anchor_again')
    expect(anchorErrorOutcome(new ApiError('conflict', 409, null, 'already_anchored'))).toBe('already')
    expect(anchorErrorOutcome(new ApiError('not_found', 404))).toBe('sign_again')
    expect(anchorErrorOutcome(new ApiError('bad_request', 400, null, 'not_found'))).toBe('check_again') // not on chain yet
    expect(anchorErrorOutcome(new ApiError('timeout'))).toBe('check_again')
    expect(anchorErrorOutcome(new ApiError('service_unavailable', 503, null, 'rpc_unavailable'))).toBe('check_again')
  })
})

describe('seal and same-file wording (T31)', () => {
  it('claims only what the receipt commits to, and says what it does not show', async () => {
    const { SAME_FILE_LIMIT, SEAL_NOTE, sameFileOutcome } = await import('../src/logic/receipt')
    expect(SEAL_NOTE).toMatch(/exact file/)
    expect(SEAL_NOTE).toMatch(/no later than/)
    expect(SEAL_NOTE).toMatch(/does not show/)
    expect(SAME_FILE_LIMIT).toMatch(/identical file/)
    expect(sameFileOutcome(true).title).toBe('Same file')
    expect(sameFileOutcome(false).title).toBe('Different file')
    // A mismatch is never described as a finding about the person or the chart.
    expect(JSON.stringify(sameFileOutcome(false))).not.toMatch(/edit|alter|tamper|manipulat/i)
  })
})
