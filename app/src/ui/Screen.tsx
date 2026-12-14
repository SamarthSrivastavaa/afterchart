/** A screen: near-black background, safe areas, 16 dp padding, scrolling when content is long. */
import type { ReactNode } from 'react'
import { ScrollView, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { color, space } from '../theme/tokens'

export function Screen({
  children,
  scroll = true,
  footer,
}: {
  children: ReactNode
  scroll?: boolean
  footer?: ReactNode
}) {
  const body = (
    <View style={{ paddingHorizontal: space.xl, paddingTop: space.md, paddingBottom: space.lg, gap: space.md }}>
      {children}
    </View>
  )
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: color.bg }} edges={['top', 'bottom', 'left', 'right']}>
      {scroll ? (
        <ScrollView contentContainerStyle={{ paddingBottom: space.xxl }}>{body}</ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{body}</View>
      )}
      {footer ? (
        <View style={{ paddingHorizontal: space.xl, paddingTop: space.sm, paddingBottom: space.md, gap: space.sm }}>
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  )
}
