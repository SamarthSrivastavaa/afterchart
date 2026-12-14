/**
 * Round controls (v4): the circular quick action with its label underneath (Home and Result),
 * the 44 dp header icon button, and a section header with an optional action on the right.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { Pressable, View } from 'react-native'
import { color, space, touch } from '../theme/tokens'
import { AppText } from './AppText'

type Icon = keyof typeof Ionicons.glyphMap

/** A 56 dp circle (lime when `primary`, dark otherwise) with a small label below. */
export function RoundAction({
  icon,
  label,
  onPress,
  primary,
  disabled,
  hint,
}: {
  icon: Icon
  label: string
  onPress: () => void
  primary?: boolean
  disabled?: boolean
  hint?: string
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => ({
        alignItems: 'center',
        gap: space.sm,
        minWidth: 72,
        opacity: disabled ? 0.35 : pressed ? 0.7 : 1,
      })}
    >
      <View
        style={{
          width: 56,
          height: 56,
          borderRadius: 28,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: primary ? color.accent : color.surface2,
          borderWidth: primary ? 0 : 1,
          borderColor: color.hairline,
        }}
      >
        <Ionicons name={icon} size={22} color={primary ? color.onAccent : color.text} />
      </View>
      <AppText variant="caption" tone="textSecondary" numberOfLines={1} style={{ fontSize: 12 }}>
        {label}
      </AppText>
    </Pressable>
  )
}

/** A row of round actions, spread evenly. */
export function RoundActions({ children }: { children: React.ReactNode }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-evenly', paddingVertical: space.sm }}>{children}</View>
  )
}

/** A 44 dp round icon button for headers (back, share, info). */
export function IconButton({ icon, label, onPress }: { icon: Icon; label: string; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      style={({ pressed }) => ({
        width: touch.min,
        height: touch.min,
        borderRadius: touch.min / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? color.surface3 : color.surface2,
      })}
    >
      <Ionicons name={icon} size={20} color={color.text} />
    </Pressable>
  )
}

/** A section title in sentence case, with an optional text action on the right ("See all"). */
export function SectionHeader({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.lg, minHeight: touch.min }}>
      <AppText variant="title" accessibilityRole="header" style={{ flex: 1 }}>
        {title}
      </AppText>
      {action && onAction ? (
        <Pressable
          onPress={onAction}
          accessibilityRole="button"
          accessibilityLabel={action}
          style={{ minHeight: touch.min, justifyContent: 'center', paddingLeft: space.md }}
        >
          <AppText variant="caption" tone="textSecondary">
            {action}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  )
}
