/** The result state as a chip: a dot and the state's name (never colour alone). */
import { View } from 'react-native'
import { BADGES } from '../logic/result'
import { radius, space, stateColor } from '../theme/tokens'
import { AppText } from './AppText'

export type ResultState = keyof typeof BADGES

const SPOKEN: Record<ResultState, string> = {
  DATED: 'Result: dated',
  SEVERAL: 'Result: several moments',
  CANT_DATE: "Result: can't date",
}

export function StateBadge({ state }: { state: ResultState }) {
  const c = stateColor[state]
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={SPOKEN[state]}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: space.sm,
        paddingHorizontal: space.md,
        paddingVertical: space.xs,
        borderRadius: radius.chip,
        borderWidth: 1,
        borderColor: c,
      }}
    >
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: c }} />
      <AppText variant="label" style={{ color: c }}>
        {BADGES[state]}
      </AppText>
    </View>
  )
}
