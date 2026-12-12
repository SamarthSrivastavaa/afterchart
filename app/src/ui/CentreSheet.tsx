/**
 * The centre button's sheet (v3 §4): Latest screenshot / Choose from gallery / How sharing works.
 * A bottom sheet with a scrim; tapping outside closes it; each row is one action.
 * The scrim fades and only the panel slides (nothing moves under Reduce Motion). The chosen
 * action runs once the sheet has gone (on iOS a picker opened during the dismissal is dropped).
 * While a check is running, the check actions are off and the sheet says why.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { useRef } from 'react'
import { Modal, Platform, Pressable, View } from 'react-native'
import Animated, { SlideInDown, useReducedMotion } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { color, radius, space, touch } from '../theme/tokens'
import { AppText } from './AppText'

export interface SheetAction {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  detail: string
  onPress: () => void
  /** Off while a check is running (starting another would race it). */
  startsCheck?: boolean
}

export function CentreSheet({
  open,
  onClose,
  actions,
  busy = false,
}: {
  open: boolean
  onClose: () => void
  actions: SheetAction[]
  busy?: boolean
}) {
  const insets = useSafeAreaInsets()
  const reduced = useReducedMotion()
  const pending = useRef<(() => void) | null>(null)
  const choose = (a: SheetAction) => {
    onClose()
    if (Platform.OS === 'ios') pending.current = a.onPress
    else a.onPress()
  }
  return (
    <Modal
      visible={open}
      transparent
      animationType={reduced ? 'none' : 'fade'}
      onRequestClose={onClose}
      onDismiss={() => {
        const f = pending.current
        pending.current = null
        f?.()
      }}
      statusBarTranslucent
    >
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
        onPress={onClose}
        accessibilityLabel="Close"
        accessibilityRole="button"
      />
      <Animated.View
        entering={reduced ? undefined : SlideInDown.duration(240)}
        style={{
          backgroundColor: color.surface1,
          borderTopLeftRadius: radius.sheet,
          borderTopRightRadius: radius.sheet,
          borderWidth: 1,
          borderColor: color.hairline,
          paddingHorizontal: space.xl,
          paddingTop: space.md,
          paddingBottom: insets.bottom + space.xl,
          gap: space.sm,
        }}
        accessibilityViewIsModal
      >
        <View
          style={{
            alignSelf: 'center',
            width: 40,
            height: 4,
            borderRadius: 2,
            backgroundColor: color.surface3,
            marginBottom: space.md,
          }}
        />
        <AppText variant="headline" accessibilityRole="header">
          Check a screenshot
        </AppText>
        {busy ? (
          <AppText variant="caption" tone="textSecondary" accessibilityLiveRegion="polite">
            A check is running. It opens its result when it finishes; start the next one after that.
          </AppText>
        ) : null}
        {actions.map((a) => {
          const off = busy && !!a.startsCheck
          return (
            <Pressable
              key={a.title}
              disabled={off}
              onPress={() => choose(a)}
              accessibilityRole="button"
              accessibilityState={{ disabled: off }}
              accessibilityLabel={`${a.title}. ${a.detail}`}
              style={({ pressed }) => ({
                opacity: off ? 0.4 : 1,
                flexDirection: 'row',
                alignItems: 'center',
                gap: space.lg,
                minHeight: touch.primary + 8,
                paddingHorizontal: space.md,
                borderRadius: radius.chip,
                backgroundColor: pressed ? color.surface2 : 'transparent',
              })}
            >
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 14,
                  backgroundColor: color.surface2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderWidth: 1,
                  borderColor: color.hairline,
                }}
              >
                <Ionicons name={a.icon} size={22} color={color.accent} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText variant="title">{a.title}</AppText>
                <AppText variant="caption" tone="textSecondary">
                  {a.detail}
                </AppText>
              </View>
              <Ionicons name="chevron-forward" size={18} color={color.textTertiary} />
            </Pressable>
          )
        })}
      </Animated.View>
    </Modal>
  )
}
