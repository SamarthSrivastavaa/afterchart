/**
 * Receipt flow state (T31): Connect → "Sign receipt" (signMessages) → "Anchor on Solana"
 * (devnet memo). The trust line is shown before either signature; logic in logic/receipt.ts.
 * Once the memo transaction is sent its signature is kept: "Check again" only re-posts it, so
 * a slow or failed confirmation never leads to a second transaction or a second fee.
 */
import { useCallback, useState } from 'react'
import type { ReceiptDraft } from '../api/types'
import {
  confirmAnchor,
  feeCheck,
  receiptErrorText,
  ReceiptError,
  sendAnchor,
  signReceipt,
  type AnchorResult,
  type FeeCheck,
} from '../logic/receipt'
import { recallImage } from '../state/results'
import { client } from '../state/useCheck'
import { readBase64 } from './image'
import { wallet, WalletNotWiredError } from './wallet'

export type ReceiptStep =
  | { step: 'start' }
  | { step: 'busy'; what: string }
  | { step: 'connected'; address: string; fee: FeeCheck | null }
  | { step: 'signed'; address: string; draft: ReceiptDraft; fee: FeeCheck | null }
  /** Sent, not yet confirmed (or confirmation failed): retries re-post `signature`. */
  | { step: 'sent'; address: string; draft: ReceiptDraft; signature: string; pending: boolean }
  | { step: 'anchored'; address: string; draft: ReceiptDraft; anchor: Extract<AnchorResult, { status: 'verified' }> }

function message(e: unknown, step: 'sign' | 'anchor'): string {
  if (e instanceof WalletNotWiredError) return 'Wallet signing is not available in this build.'
  return receiptErrorText(e, step)
}

export function useReceipt(checkId: string) {
  const [state, setState] = useState<ReceiptStep>({ step: 'start' })
  const [error, setError] = useState<string | null>(null)
  /** Publish the screenshot with the receipt: off unless chosen, per receipt (B1 Privacy). */
  const [publishImage, setPublishImage] = useState(false)
  const image = recallImage(checkId)

  const guard = useCallback(
    async (what: string, back: ReceiptStep, f: () => Promise<ReceiptStep>, step: 'sign' | 'anchor' = 'sign') => {
      setError(null)
      setState({ step: 'busy', what })
      try {
        setState(await f())
      } catch (e) {
        setError(message(e, step))
        setState(back)
      }
    },
    [],
  )

  const balance = (address: string) =>
    client.blockhash(address).then(
      (b) => feeCheck(b.balance_lamports),
      () => null,
    )

  const connect = () =>
    guard('Connecting to your wallet…', state, async () => {
      const { address } = await wallet.connect()
      // The devnet balance for the fee check comes from the backend (no RPC in the app).
      return { step: 'connected', address, fee: await balance(address) }
    })

  const sign = () => {
    if (state.step !== 'connected') return
    const { address, fee } = state
    return guard('Waiting for the wallet to sign…', state, async () => {
      const b64 =
        publishImage && image
          ? await readBase64(image.uri).catch(() => Promise.reject(new ReceiptError('image_unreadable')))
          : null
      return { step: 'signed', address, fee, draft: await signReceipt(client, wallet, checkId, address, b64) }
    })
  }

  const confirm = (address: string, draft: ReceiptDraft, signature: string) =>
    guard(
      'Waiting for the transaction to finalize…',
      { step: 'sent', address, draft, signature, pending: false },
      async () => {
        const r = await confirmAnchor(client, draft.bundle_hash, signature)
        return r.status === 'verified'
          ? { step: 'anchored', address, draft, anchor: r }
          : { step: 'sent', address, draft, signature, pending: true }
      },
      'anchor',
    )

  const anchor = async () => {
    if (state.step !== 'signed') return
    const back = state
    const { address, draft } = state
    setError(null)
    setState({ step: 'busy', what: 'Sending the devnet transaction…' })
    let signature: string
    try {
      // The balance is read again here, so a wallet topped up since connecting can anchor.
      signature = await sendAnchor(client, wallet, draft, address)
    } catch (e) {
      setError(message(e, 'anchor'))
      setState(back)
      return
    }
    // From here on the signature is kept: a failed confirmation lands on "sent" with "Check again".
    await confirm(address, draft, signature)
  }

  const checkAgain = () => {
    if (state.step !== 'sent') return
    return confirm(state.address, state.draft, state.signature)
  }

  const refreshBalance = () => {
    if (state.step !== 'signed') return
    const s = state
    return guard('Reading the devnet balance…', s, async () => ({ ...s, fee: await balance(s.address) }), 'anchor')
  }

  return {
    state,
    error,
    connect,
    sign,
    anchor,
    checkAgain,
    refreshBalance,
    canPublishImage: image !== null,
    publishImage,
    setPublishImage,
    pageUrl: (hash: string) => client.receiptPageUrl(hash),
  }
}
