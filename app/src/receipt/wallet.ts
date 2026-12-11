/**
 * The wallet behind the receipt flow (T31): the template's Mobile Wallet Adapter, through
 * @wallet-ui/react-native-kit. connect = MWA authorize; signMessage = MWA `signMessages` on the
 * exact bytes; signAndSendMemo = one Memo instruction, fee payer and signer the connected account,
 * the backend's devnet blockhash, sent by the wallet with `signAndSendTransactions` (the sending
 * signer; `signTransactions` is deprecated). The app makes no RPC call: see noRpcClient.
 */
import {
  appendTransactionMessageInstruction,
  assertIsTransactionMessageWithSingleSendingSigner,
  createTransactionMessage,
  getBase58Decoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type Address,
  type Blockhash,
} from '@solana/kit'
import { getAddMemoInstruction } from '@solana-program/memo'
import type { BaseClient, WalletAuthorizationCache } from '@wallet-ui/react-native-kit'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useMemo } from 'react'
import { ReceiptError, type WalletPort } from '../logic/receipt'

export function useWalletPort(): WalletPort {
  const mw = useMobileWallet()
  return useMemo<WalletPort>(
    () => ({
      async connect() {
        const account = await mw.connect()
        return { address: account.address }
      },
      async signMessage(address, message) {
        // The wallet signs with its selected account: refuse rather than sign with another one.
        if (mw.account && mw.account.address !== address) throw new ReceiptError('wallet_changed')
        return await mw.signMessages(message)
      },
      async signAndSendMemo({ address, memo, blockhash, lastValidBlockHeight }) {
        if (mw.account && mw.account.address !== address) throw new ReceiptError('wallet_changed')
        // minContextSlot 0: the blockhash comes from the backend, not from a slot this app saw.
        const signer = mw.getTransactionSigner(address as Address, 0n)
        const message = pipe(
          createTransactionMessage({ version: 0 }),
          (m) => setTransactionMessageFeePayerSigner(signer, m),
          (m) =>
            setTransactionMessageLifetimeUsingBlockhash(
              { blockhash: blockhash as Blockhash, lastValidBlockHeight: BigInt(lastValidBlockHeight) },
              m,
            ),
          (m) => appendTransactionMessageInstruction(getAddMemoInstruction({ memo }), m),
        )
        assertIsTransactionMessageWithSingleSendingSigner(message)
        return getBase58Decoder().decode(await signAndSendTransactionMessageWithSigners(message))
      },
    }),
    [mw],
  )
}

/**
 * The client the wallet provider holds. Every RPC use throws: the app has no RPC URL or key
 * (CLAUDE.md); blockhashes and the fee check come from the backend (/v1/solana/blockhash).
 */
export function noRpcClient(): BaseClient {
  const refuse = new Proxy(
    {},
    {
      // Inspection (DevTools, logging, await, JSON) sees an empty object; any RPC method throws.
      get(_t, key) {
        if (typeof key === 'symbol' || key === 'then' || key === 'toJSON' || key === '$$typeof') return undefined
        throw new Error('rpc_disabled: the app makes no RPC call; use the backend')
      },
    },
  )
  return { rpc: refuse, rpcSubscriptions: refuse } as unknown as BaseClient
}

/** The wallet authorization lives in memory only: nothing outlives the session (B1). */
export function memoryAuthorizationCache(): WalletAuthorizationCache {
  let data: Awaited<ReturnType<WalletAuthorizationCache['get']>> = undefined
  return {
    async clear() {
      data = undefined
    },
    async get() {
      return data
    },
    async set(value) {
      data = value
    },
  }
}
