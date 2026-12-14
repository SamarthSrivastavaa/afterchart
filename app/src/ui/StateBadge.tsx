/** The result state as a filled chip: a dot and the state's name (never colour alone). */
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

/** `#RRGGBB` at an alpha, for the chip's tinted fill. */
const alpha = (hex: string, a: number) =>
  `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`

export function StateBadge({ state, small, center }: { state: ResultState; small?: boolean; center?: boolean }) {
  const c = stateColor[state]
  return (
    <View
      accessible
      accessibilityRole="text"
      accessibilityLabel={SPOKEN[state]}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: center ? 'center' : 'flex-start',
        gap: small ? 6 : space.sm,
        paddingHorizontal: small ? 8 : 10,
        paddingVertical: small ? 3 : 5,
        borderRadius: radius.pill,
        backgroundColor: alpha(c, 0.12),
      }}
    >
      <View style={{ width: small ? 6 : 7, height: small ? 6 : 7, borderRadius: 4, backgroundColor: c }} />
      <AppText variant="label" style={{ color: c, fontSize: small ? 10 : 11 }}>
        {BADGES[state]}
      </AppText>
    </View>
  )
}
