/** A designed loading state: skeleton blocks in the Result screen's layout, never a blank screen. */
import { Skeleton } from 'heroui-native'
import { View } from 'react-native'
import { radius, space } from '../theme/tokens'
import { AppText } from './AppText'

export function ResultSkeleton({ label = 'Loading the result' }: { label?: string }) {
  return (
    <View accessible accessibilityLabel={label} accessibilityRole="progressbar" style={{ gap: space.md }}>
      <Skeleton style={{ height: 28, width: '80%', borderRadius: radius.card }} />
      <Skeleton style={{ height: 20, width: '55%', borderRadius: radius.card }} />
      <Skeleton style={{ height: 96, borderRadius: radius.card }} />
      <View style={{ flexDirection: 'row', gap: space.md }}>
        <Skeleton style={{ flex: 1, height: 110, borderRadius: radius.card }} />
        <Skeleton style={{ flex: 1, height: 110, borderRadius: radius.card }} />
      </View>
      <AppText variant="caption" tone="textTertiary">
        {label}…
      </AppText>
    </View>
  )
}
