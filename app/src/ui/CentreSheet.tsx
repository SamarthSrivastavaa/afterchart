/**
 * The centre button's sheet (v3 §4): Latest screenshot / Choose from gallery / How sharing works.
 * A bottom sheet with a scrim; tapping outside closes it; each row is one action.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { Modal, Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { color, radius, space, touch } from '../theme/tokens'
import { AppText } from './AppText'

export interface SheetAction {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  detail: string
  onPress: () => void
}

export function CentreSheet({
  open,
  onClose,
  actions,
}: {
  open: boolean
  onClose: () => void
  actions: SheetAction[]
}) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)' }}
        onPress={onClose}
        accessibilityLabel="Close"
        accessibilityRole="button"
      />
      <View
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
        {actions.map((a) => (
          <Pressable
            key={a.title}
            onPress={() => {
              onClose()
              a.onPress()
            }}
            accessibilityRole="button"
            accessibilityLabel={`${a.title}. ${a.detail}`}
            style={({ pressed }) => ({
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
        ))}
      </View>
    </Modal>
  )
}
