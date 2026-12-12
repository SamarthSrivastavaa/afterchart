/**
 * Actions: HeroUI Native's Button at the design's sizes. Primary carries the aurora gradient
 * (accent → accentDeep) with dark text; secondary is a lit surface with a hairline; ghost is text.
 */
import { LinearGradient } from 'expo-linear-gradient'
import { Button } from 'heroui-native'
import { aurora, color, radius, touch } from '../theme/tokens'

export function ActionButton({
  label,
  onPress,
  kind = 'primary',
  hint,
  disabled,
  flex,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'ghost'
  hint?: string
  disabled?: boolean
  /** Share a row with other buttons. */
  flex?: boolean
}) {
  return (
    <Button
      variant={kind === 'primary' ? 'primary' : kind === 'secondary' ? 'secondary' : 'ghost'}
      size="lg"
      onPress={onPress}
      isDisabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={[
        { height: kind === 'primary' ? touch.primary : touch.min + 4, borderRadius: radius.button, overflow: 'hidden' },
        kind === 'secondary' ? { backgroundColor: color.surface2, borderWidth: 1, borderColor: color.hairline } : null,
        flex ? { flex: 1 } : null,
      ]}
    >
      {kind === 'primary' ? (
        <Button.Background>
          <LinearGradient
            colors={[...aurora]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={{ position: 'absolute', inset: 0 }}
          />
        </Button.Background>
      ) : null}
      <Button.Label
        style={{ color: kind === 'primary' ? color.onAccent : kind === 'secondary' ? color.text : color.accent }}
      >
        {label}
      </Button.Label>
    </Button>
  )
}
