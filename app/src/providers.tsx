/** App-wide providers: gestures, HeroUI Native (dark only in v1, docs/design.md). */
import { HeroUINativeProvider } from 'heroui-native/provider'
import type { ReactNode } from 'react'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { Uniwind } from 'uniwind'
import { color, MAX_FONT_SCALE } from './theme/tokens'

Uniwind.setTheme('dark')

export function Providers({ children }: { children: ReactNode }) {
  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: color.bg }}>
      <HeroUINativeProvider
        config={{ devInfo: { stylingPrinciples: false }, textProps: { maxFontSizeMultiplier: MAX_FONT_SCALE } }}
      >
        {children}
      </HeroUINativeProvider>
    </GestureHandlerRootView>
  )
}
