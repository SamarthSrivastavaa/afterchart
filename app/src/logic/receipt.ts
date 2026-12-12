/**
 * The receipt flow (T31, B8), without React: Connect → "Sign receipt" (signMessages) →
 * "Anchor on Solana" (one Memo instruction on devnet, blockhash from the backend, sent with
 * signAndSendTransactions). The wallet is behind `WalletPort`, implemented on merge with the
 * template's Mobile Wallet Adapter code (receipt/wallet.ts); this module checks every text
 * before it is signed and never signs anything the server sent that is not the B8 format.
 */
import { ApiError, type Client } from '../api/client'
import { plainDecimal } from './format'
import type { Genesis, ReceiptDraft } from '../api/types'

/** Printed before signing and on every receipt (B8 "Trust limits"; same text as backend receipts.ts). */
export const TRUST_LIMITS = [
  'A signature shows who issued this receipt and when it was anchored, not that the screenshot or the analysis is true.',
  "The match is against CoinGecko's record, which can contain errors.",
  'If the image is not published, the extraction cannot be re-checked; only the market-data steps can.',
  "The backend's code at method_version is public, so anyone can re-run it.",
] as const
/** The trust line shown above the sign buttons. */
export const TRUST_LINE = TRUST_LIMITS[0]
/** What sealing a screenshot shows: its fingerprint is part of the signed bundle. */
export const SEAL_NOTE =
  'The receipt includes this screenshot’s fingerprint (SHA-256). Anchored on Solana, it shows this exact file existed no later than the transaction’s time. It does not show that the chart is true.'
/** Shown with the same-file check. */
export const SAME_FILE_LIMIT =
  'Only the identical file matches. A copy re-sent through a messaging app, a crop, or a screenshot of the screenshot has a different fingerprint.'
/** The answer to the question: is this the file the receipt commits to? */
export function sameFileOutcome(match: boolean): { title: string; body: string } {
  return match
    ? { title: 'Same file', body: 'This file has the fingerprint in the receipt.' }
    : { title: 'Different file', body: 'This file does not have the fingerprint in the receipt.' }
}
export const GENESIS_BADGE_TEXT = 'Issued by a wallet holding a Seeker Genesis Token (minted once per Seeker device).'
export const DEVNET_NOTE =
  'Anchored on Solana devnet, a test network: it records the receipt publicly, and devnet SOL has no value.'

/** One signature on a Memo-only transaction (Solana's base fee per signature). */
export const MEMO_FEE_LAMPORTS = 5000
/**
 * Rent-exempt minimum of a 0-byte system account: after paying the fee, the fee payer must
 * keep at least this, or hold exactly 0 (otherwise the transaction is refused).
 */
export const RENT_EXEMPT_MIN_LAMPORTS = 890_880
const LAMPORTS_PER_SOL = 1_000_000_000

/** Lamports as SOL written out in full: 5000 → `0.000005`, never `5e-6`. */
export function solText(lamports: number): string {
  return plainDecimal(lamports / LAMPORTS_PER_SOL, 9)
}

export interface WalletPort {
  /** Authorize with the wallet (MWA `authorize`); the account's address in base58. */
  connect(): Promise<{ address: string }>
  /** MWA `signMessages` on these exact bytes: the signature, or the signed payload (message then signature). */
  signMessage(address: string, message: Uint8Array): Promise<Uint8Array>
  /**
   * Build a devnet transaction with one Memo instruction (`memo` as UTF-8), fee payer and
   * signer `address`, this blockhash; sign and send it with MWA `signAndSendTransactions`.
   * Returns the transaction signature (base58).
   */
  signAndSendMemo(args: {
    address: string
    memo: string
    blockhash: string
    lastValidBlockHeight: number
  }): Promise<string>
}

export class ReceiptError extends Error {
  readonly code:
    | 'draft_mismatch'
    | 'not_verified'
    | 'insufficient_devnet_sol'
    | 'bad_blockhash'
    | 'image_unreadable'
    | 'wallet_changed'
  constructor(code: ReceiptError['code']) {
    super(code)
    this.name = 'ReceiptError'
    this.code = code
  }
}

const ISO_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/

/** True when the draft is exactly B8's message and memo for this hash (anything else is not signed). */
export function draftIsValid(d: ReceiptDraft): boolean {
  if (!/^[0-9a-f]{64}$/.test(d.bundle_hash)) return false
  if (d.memo !== `afterchart:v1:${d.bundle_hash}`) return false
  const m = /^Afterchart receipt v1\nbundle: ([0-9a-f]{64})\nissued: (\S+)$/.exec(d.message)
  return !!m && m[1] === d.bundle_hash && ISO_MS.test(m[2]!) && !Number.isNaN(Date.parse(m[2]!))
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'

export function base58(bytes: Uint8Array): string {
  const digits: number[] = []
  for (const byte of bytes) {
    let carry = byte
    for (let i = 0; i < digits.length; i++) {
      carry += digits[i]! << 8
      digits[i] = carry % 58
      carry = Math.floor(carry / 58)
    }
    while (carry > 0) {
      digits.push(carry % 58)
      carry = Math.floor(carry / 58)
    }
  }
  let out = ''
  for (const byte of bytes) {
    if (byte !== 0) break
    out += '1'
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]!]
  return out
}

const utf8 = (s: string) => new TextEncoder().encode(s)

/** Path 1: draft (checked), sign with the wallet, verified by the backend. */
export async function signReceipt(
  client: Pick<Client, 'createReceipt' | 'postMessageSignature'>,
  wallet: Pick<WalletPort, 'signMessage'>,
  checkId: string,
  address: string,
  imageBase64: string | null = null,
): Promise<ReceiptDraft> {
  const draft = await client.createReceipt(checkId, address, imageBase64)
  if (!draftIsValid(draft)) throw new ReceiptError('draft_mismatch')
  const sig = await wallet.signMessage(address, utf8(draft.message))
  const { verified } = await client.postMessageSignature(draft.bundle_hash, base58(sig))
  if (!verified) throw new ReceiptError('not_verified')
  return draft
}

export interface FeeCheck {
  ok: boolean
  balanceLamports: number | null
  text: string
}

/** Enough to pay the fee and leave the account either rent-exempt or empty. */
export const feeCovered = (lamports: number) =>
  lamports === MEMO_FEE_LAMPORTS || lamports >= MEMO_FEE_LAMPORTS + RENT_EXEMPT_MIN_LAMPORTS

export function feeCheck(balanceLamports: number | null | undefined): FeeCheck {
  const fee = `Network fee: ${solText(MEMO_FEE_LAMPORTS)} devnet SOL.`
  if (typeof balanceLamports !== 'number' || !Number.isFinite(balanceLamports))
    return {
      ok: true,
      balanceLamports: null,
      text: `${fee} Your devnet balance could not be read; the wallet will say if it is too low.`,
    }
  const bal = `Your devnet balance: ${solText(balanceLamports)} SOL.`
  return feeCovered(balanceLamports)
    ? { ok: true, balanceLamports, text: `${fee} ${bal}` }
    : {
        ok: false,
        balanceLamports,
        text: `${fee} ${bal} The wallet needs at least ${solText(MEMO_FEE_LAMPORTS + RENT_EXEMPT_MIN_LAMPORTS)} devnet SOL. Get some at faucet.solana.com, then try again.`,
      }
}

/**
 * Path 2, step 1: a fresh fee check and blockhash from the backend, then the memo transaction
 * from the wallet. Returns its signature, which the caller keeps: confirming is a separate
 * step, so a retry re-posts this signature and never sends a second transaction.
 */
export async function sendAnchor(
  client: Pick<Client, 'blockhash'>,
  wallet: Pick<WalletPort, 'signAndSendMemo'>,
  draft: ReceiptDraft,
  address: string,
): Promise<string> {
  if (!draftIsValid(draft)) throw new ReceiptError('draft_mismatch')
  const bh = await client.blockhash(address)
  const lvbh = Number(bh.lastValidBlockHeight)
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(bh.blockhash) || !Number.isSafeInteger(lvbh))
    throw new ReceiptError('bad_blockhash')
  if (!feeCheck(bh.balance_lamports).ok) throw new ReceiptError('insufficient_devnet_sol')
  return wallet.signAndSendMemo({ address, memo: draft.memo, blockhash: bh.blockhash, lastValidBlockHeight: lvbh })
}

export type AnchorResult =
  | { status: 'verified'; signature: string; genesis: Genesis | null; badge: string | null }
  | { status: 'pending'; signature: string }

/**
 * Path 2, step 2: the backend's finality check for a sent transaction (the backend records
 * the anchor only when this succeeds). Still not finalized after `tries` → pending; the
 * caller offers "Check again" with the same signature.
 */
export async function confirmAnchor(
  client: Pick<Client, 'postTx'>,
  hash: string,
  signature: string,
  tries = 2,
): Promise<AnchorResult> {
  for (let i = 0; i < tries; i++) {
    const r = await client.postTx(hash, signature)
    if (r.status === 'verified')
      return {
        status: 'verified',
        signature,
        genesis: r.genesis,
        badge: r.genesis?.holds === true ? GENESIS_BADGE_TEXT : null,
      }
  }
  return { status: 'pending', signature }
}

export const RECEIPT_ERRORS: Record<ReceiptError['code'], string> = {
  draft_mismatch: 'The receipt text from the server was not in the expected form, so nothing was signed.',
  not_verified: 'The signature did not verify for this receipt. Sign again with the same wallet.',
  insufficient_devnet_sol:
    'The wallet does not have enough devnet SOL for the network fee. Get some at faucet.solana.com, then try again.',
  bad_blockhash: 'The server sent an unexpected network answer, so nothing was sent. Try again.',
  wallet_changed:
    'The wallet is now on a different account than the one that connected, so nothing was signed. Go back and connect again.',
  image_unreadable:
    'The screenshot is no longer readable on this phone, so nothing was signed. Turn off publishing the screenshot, or share it again and run a new check to publish it.',
}

/** Receipt-specific wording for service errors (the check wording would describe the wrong thing). */
const RECEIPT_API_ERRORS: Record<string, string> = {
  // by the server's `error` code
  already_anchored: 'This receipt is already anchored by another transaction. Open the receipt page to see it.',
  failed: 'The transaction failed on devnet, so it does not anchor the receipt. You can anchor again.',
  signer_mismatch:
    'The transaction was not signed by the wallet that signed the receipt. Anchor again from the same wallet.',
  memo_mismatch: "The transaction's memo does not name this receipt. Anchor again.",
  solana_unavailable: 'The server cannot reach Solana devnet right now. Try again in a minute.',
  rpc_unavailable: 'The server cannot reach Solana devnet right now. Try again in a minute.',
  image_mismatch: 'The screenshot to publish is not the one that was checked, so nothing was signed.',
  // by kind
  offline: 'The phone could not reach the Afterchart server. Check your connection, then try again.',
  timeout: 'The server did not answer in time. Try again; a transaction already sent is not sent twice.',
  rate_limited: 'Many receipt requests have come from this network recently. Wait a while, then try again.',
  bad_signature: 'The wallet signature did not verify for this receipt. Sign again with the same wallet.',
  too_large: 'The screenshot is too large to publish (8 MB at most).',
  service_unavailable: 'The receipt service did not answer. Try again in a minute.',
  bad_response: 'The server sent an answer this app cannot read. Try again later.',
}

/**
 * `step` says which call failed, because the same status means different things: a 404 when
 * signing is a result the server does not hold; when anchoring, a receipt it does not hold.
 */
export function receiptErrorText(e: unknown, step: 'sign' | 'anchor' = 'sign'): string {
  if (e instanceof ReceiptError) return RECEIPT_ERRORS[e.code]
  if (e instanceof ApiError) {
    // /tx: the chain has no such transaction (400 with code not_found).
    if (e.kind === 'bad_request' && e.code === 'not_found')
      return 'The transaction was not found on devnet yet. Check again in a minute.'
    if (e.kind === 'not_found') {
      return step === 'sign'
        ? 'The server no longer holds this result, so no receipt can be issued for it. Run the check again, then issue the receipt.'
        : 'The server has no signed receipt with this hash. Sign the receipt again.'
    }
    const byCode = e.code ? RECEIPT_API_ERRORS[e.code] : undefined
    return byCode ?? RECEIPT_API_ERRORS[e.kind] ?? 'The receipt could not be completed. Try again.'
  }
  return 'The receipt could not be completed. Try again.'
}

/** The devnet explorer page of a memo transaction. */
export function explorerUrl(signature: string): string {
  return `https://explorer.solana.com/tx/${encodeURIComponent(signature)}?cluster=devnet`
}

export type ReceiptStage = 'start' | 'connected' | 'signed' | 'sent' | 'anchored'
export type ReceiptStepStatus = 'done' | 'active' | 'pending'

/** The receipt's step indicator: Sign → Anchor on devnet → Verified (anchoring is optional). */
export function receiptSteps(stage: ReceiptStage): { label: string; status: ReceiptStepStatus }[] {
  const at = { start: 0, connected: 0, signed: 1, sent: 2, anchored: 3 }[stage]
  return ['Sign', 'Anchor on devnet', 'Verified'].map((label, i) => ({
    label,
    status: i < at ? 'done' : i === at ? 'active' : 'pending',
  }))
}

/**
 * Where an error from the finality check (/tx) leaves the flow (review, Dec 11):
 * - `check_again`: pending, transient or not yet on chain: re-post the same signature only.
 * - `anchor_again`: this transaction cannot anchor the receipt (failed, wrong signer, wrong memo):
 *   back to "signed"; a new transaction is safe because this one anchors nothing.
 * - `already`: another transaction anchors this receipt: show the receipt page.
 * - `sign_again`: the server holds no signed receipt with this hash.
 */
export type AnchorErrorOutcome = 'check_again' | 'anchor_again' | 'already' | 'sign_again'

export function anchorErrorOutcome(e: unknown): AnchorErrorOutcome {
  if (e instanceof ApiError) {
    if (e.code === 'failed' || e.code === 'signer_mismatch' || e.code === 'memo_mismatch') return 'anchor_again'
    if (e.code === 'already_anchored') return 'already'
    if (e.kind === 'not_found') return 'sign_again'
  }
  return 'check_again'
}
