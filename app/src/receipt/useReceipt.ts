/**
 * Receipt flow state (T31): Connect → "Sign receipt" (signMessages) → "Anchor on Solana"
 * (devnet memo). The trust line is shown before either signature; logic in logic/receipt.ts.
 *
 * Never two transactions for one receipt (review, Dec 11): once a memo transaction is sent its
 * signature is kept for the session (by check id, so leaving and re-entering the screen resumes
 * at "sent"), "Check again" only re-posts it, and an in-flight lock ignores a second tap. A new
 * transaction is offered only when the server says the sent one cannot anchor the receipt.
 */
import { useCallback, useRef, useState } from 'react'
import type { ReceiptDraft } from '../api/types'
import {
  anchorErrorOutcome,
  confirmAnchor,
  feeCheck,
  receiptErrorText,
  ReceiptError,
  sendAnchor,
  signReceipt,
  type AnchorResult,
  type FeeCheck,
  type ReceiptStage,
  type WalletPort,
} from '../logic/receipt'
import { recallImage } from '../state/results'
import { client } from '../state/useCheck'
import { readBase64 } from './image'

export type ReceiptStep =
  | { step: 'start' }
  /** `from`: the stage the flow is in while it waits (the step bar never moves backwards). */
  | { step: 'busy'; what: string; from: ReceiptStage }
  | { step: 'connected'; address: string; fee: FeeCheck | null }
  | { step: 'signed'; address: string; draft: ReceiptDraft; fee: FeeCheck | null }
  /** Sent, not yet confirmed: retries re-post `signature`. `already`: another transaction anchors it. */
  | { step: 'sent'; address: string; draft: ReceiptDraft; signature: string; pending: boolean; already: boolean }
  | { step: 'anchored'; address: string; draft: ReceiptDraft; anchor: Extract<AnchorResult, { status: 'verified' }> }

type Sent = { address: string; draft: ReceiptDraft; signature: string }
/** Transactions sent this session, by check id (memory only, like state/results.ts). */
const sentByCheck = new Map<string, Sent>()

export const stageOf = (s: ReceiptStep): ReceiptStage => (s.step === 'busy' ? s.from : s.step)

/** `wallet`: useWalletPort() (receipt/wallet.ts), injected so the flow is the same with any wallet. */
export function useReceipt(checkId: string, wallet: WalletPort) {
  const resumed = sentByCheck.get(checkId)
  const [state, setState] = useState<ReceiptStep>(
    resumed ? { step: 'sent', ...resumed, pending: false, already: false } : { step: 'start' },
  )
  const [error, setError] = useState<string | null>(null)
  /** Publish the screenshot with the receipt: off unless chosen, per receipt (B1 Privacy). */
  const [publishImage, setPublishImage] = useState(false)
  const image = recallImage(checkId)
  const busy = useRef(false)

  /** Run one step; a second tap while it runs is ignored. */
  const guard = useCallback(
    async (what: string, back: ReceiptStep, f: () => Promise<ReceiptStep>, step: 'sign' | 'anchor' = 'sign') => {
      if (busy.current) return
      busy.current = true
      setError(null)
      setState({ step: 'busy', what, from: stageOf(back) })
      try {
        setState(await f())
      } catch (e) {
        setError(receiptErrorText(e, step))
        setState(back)
      } finally {
        busy.current = false
      }
    },
    [],
  )

  // A failed read still shows the fee line ("could not be read; the wallet will say if it is too low").
  const balance = (address: string) =>
    client.blockhash(address).then(
      (b) => feeCheck(b.balance_lamports),
      () => feeCheck(null),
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

  const confirm = async (sent: Sent) => {
    if (busy.current) return
    busy.current = true
    setError(null)
    setState({ step: 'busy', what: 'Waiting for the transaction to finalize…', from: 'sent' })
    try {
      const r = await confirmAnchor(client, sent.draft.bundle_hash, sent.signature)
      setState(
        r.status === 'verified'
          ? { step: 'anchored', address: sent.address, draft: sent.draft, anchor: r }
          : { step: 'sent', ...sent, pending: true, already: false },
      )
    } catch (e) {
      setError(receiptErrorText(e, 'anchor'))
      const outcome = anchorErrorOutcome(e)
      if (outcome === 'anchor_again') {
        // This transaction anchors nothing: a new one is safe.
        sentByCheck.delete(checkId)
        setState({ step: 'signed', address: sent.address, draft: sent.draft, fee: await balance(sent.address) })
      } else if (outcome === 'sign_again') {
        sentByCheck.delete(checkId)
        setState({ step: 'start' })
      } else setState({ step: 'sent', ...sent, pending: false, already: outcome === 'already' })
    } finally {
      busy.current = false
    }
  }

  const anchor = async () => {
    if (state.step !== 'signed' || busy.current) return
    const back = state
    const { address, draft } = state
    busy.current = true
    setError(null)
    setState({ step: 'busy', what: 'Sending the devnet transaction…', from: 'signed' })
    let signature: string
    try {
      // The balance is read again here, so a wallet topped up since connecting can anchor.
      signature = await sendAnchor(client, wallet, draft, address)
    } catch (e) {
      setError(receiptErrorText(e, 'anchor'))
      setState(back)
      busy.current = false
      return
    }
    // From here on the signature is kept (also across leaving the screen): never sent twice.
    const sent = { address, draft, signature }
    sentByCheck.set(checkId, sent)
    busy.current = false
    await confirm(sent)
  }

  const checkAgain = () => {
    if (state.step !== 'sent') return
    return confirm({ address: state.address, draft: state.draft, signature: state.signature })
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
