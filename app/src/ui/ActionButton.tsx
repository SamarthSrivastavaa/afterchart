/**
 * Actions (v4): a solid lime pill with near-black text (primary), a dark filled pill (secondary),
 * or accent text (ghost). 52 dp tall, Inter SemiBold 16; pressed states dim, never bounce.
 */
import { ActivityIndicator, Pressable, View } from 'react-native'
import { color, font, radius, touch } from '../theme/tokens'
import { AppText } from './AppText'

export function ActionButton({
  label,
  onPress,
  kind = 'primary',
  hint,
  disabled,
  flex,
  busy,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'ghost'
  hint?: string
  disabled?: boolean
  /** Share a row with other buttons. */
  flex?: boolean
  /** Show a spinner beside the label (the action is running). */
  busy?: boolean
}) {
  const fg = kind === 'primary' ? color.onAccent : kind === 'secondary' ? color.text : color.accent
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={({ pressed }) => [
        {
          height: kind === 'ghost' ? touch.min + 4 : 52,
          borderRadius: radius.button,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 22,
          backgroundColor: kind === 'primary' ? color.accent : kind === 'secondary' ? color.surface2 : 'transparent',
          borderWidth: kind === 'secondary' ? 1 : 0,
          borderColor: color.hairline,
          opacity: disabled ? 0.4 : pressed ? 0.78 : 1,
        },
        flex ? { flex: 1 } : null,
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {busy ? <ActivityIndicator size="small" color={fg} /> : null}
        <AppText
          numberOfLines={1}
          style={{ color: fg, fontFamily: font.semibold, fontSize: 16, lineHeight: 20, letterSpacing: -0.1 }}
        >
          {label}
        </AppText>
      </View>
    </Pressable>
  )
}
