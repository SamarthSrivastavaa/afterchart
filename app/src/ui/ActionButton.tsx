/** Actions: HeroUI Native's Button at the design's sizes (primary 52 dp, others 48 dp) and the card radius. */
import { Button } from 'heroui-native'
import { radius, touch } from '../theme/tokens'

export function ActionButton({
  label,
  onPress,
  kind = 'primary',
  hint,
  disabled,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'ghost'
  hint?: string
  disabled?: boolean
}) {
  return (
    <Button
      variant={kind}
      size="lg"
      onPress={onPress}
      isDisabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      style={{ height: kind === 'primary' ? touch.primary : touch.min + 4, borderRadius: radius.card }}
    >
      <Button.Label>{label}</Button.Label>
    </Button>
  )
}
