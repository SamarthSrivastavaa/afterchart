/**
 * App-wide providers: gestures, HeroUI Native (dark only in v1, docs/design.md), and the Mobile
 * Wallet Adapter for receipts (T31): devnet, a client that refuses RPC calls (the backend serves
 * blockhashes and balances), and the wallet authorization held in memory only (B1).
 */
import { MobileWalletProvider } from '@wallet-ui/react-native-kit'
import { HeroUINativeProvider } from 'heroui-native/provider'
import type { ReactNode } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Uniwind } from 'uniwind'
import { APP_IDENTITY } from './receipt/identity'
import { memoryAuthorizationCache, noRpcClient } from './receipt/wallet'
import { color, MAX_FONT_SCALE } from './theme/tokens'

Uniwind.setTheme('dark')

/** `url` is never used: noRpcClient ignores it. */
const cluster = { id: 'solana:devnet', url: 'about:blank' } as const
const cache = memoryAuthorizationCache()

export function Providers({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.bg }}>
      <HeroUINativeProvider
        config={{ devInfo: { stylingPrinciples: false }, textProps: { maxFontSizeMultiplier: MAX_FONT_SCALE } }}
      >
        <MobileWalletProvider cluster={cluster} identity={APP_IDENTITY} cache={cache} createClient={noRpcClient}>
          {children}
        </MobileWalletProvider>
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}
