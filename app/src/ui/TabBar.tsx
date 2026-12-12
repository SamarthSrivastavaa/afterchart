/**
 * The bottom tab bar (v3): four tabs and a raised, glowing centre button (the main action) that
 * opens the check sheet. Safe-area aware; every target at least 44 dp; labelled for TalkBack.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import type { BottomTabBarProps } from 'expo-router/js-tabs'
import { LinearGradient } from 'expo-linear-gradient'
import { Pressable, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { aurora, color, space, touch } from '../theme/tokens'
import { AppText } from './AppText'

const ICONS: Record<string, [keyof typeof Ionicons.glyphMap, keyof typeof Ionicons.glyphMap, string]> = {
  index: ['home', 'home-outline', 'Home'],
  cases: ['folder-open', 'folder-open-outline', 'Case files'],
  method: ['analytics', 'analytics-outline', 'Method'],
  settings: ['settings', 'settings-outline', 'Settings'],
}

export function TabBar({ state, navigateToTab, onCentre }: BottomTabBarProps & { onCentre: () => void }) {
  const insets = useSafeAreaInsets()
  const tabs = state.routes.filter((r) => ICONS[r.name])
  const tab = (i: number) => {
    const route = tabs[i]
    if (!route) return null
    const focused = state.routes[state.index]?.key === route.key
    const [on, off, label] = ICONS[route.name]!
    return (
      <Pressable
        key={route.key}
        onPress={() => {
          if (!focused) navigateToTab(route.key)
        }}
        accessibilityRole="tab"
        accessibilityState={{ selected: focused }}
        accessibilityLabel={label}
        style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: touch.min, gap: 2 }}
      >
        <Ionicons name={focused ? on : off} size={22} color={focused ? color.text : color.textTertiary} />
        <AppText
          variant="caption"
          tone={focused ? 'text' : 'textTertiary'}
          style={{ fontSize: 11, lineHeight: 14 }}
          numberOfLines={1}
        >
          {label}
        </AppText>
      </Pressable>
    )
  }
  return (
    <View
      style={{
        backgroundColor: color.surface1,
        borderTopWidth: 1,
        borderTopColor: color.hairline,
        paddingBottom: insets.bottom,
      }}
    >
      <View
        style={{ height: touch.tabBar, flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm }}
        accessibilityRole="tablist"
      >
        {tab(0)}
        {tab(1)}
        <View style={{ width: touch.centre + space.lg, alignItems: 'center' }}>
          <Pressable
            onPress={onCentre}
            accessibilityRole="button"
            accessibilityLabel="Check a screenshot"
            accessibilityHint="Opens the ways to choose a screenshot"
            style={{
              marginTop: -touch.centre / 2 - 4,
              width: touch.centre,
              height: touch.centre,
              borderRadius: touch.centre / 2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {/* the glow */}
            <View
              style={{
                position: 'absolute',
                width: touch.centre + 22,
                height: touch.centre + 22,
                borderRadius: (touch.centre + 22) / 2,
                backgroundColor: 'rgba(60,242,201,0.16)',
              }}
            />
            <LinearGradient
              colors={[...aurora]}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={{ position: 'absolute', inset: 0, borderRadius: touch.centre / 2 }}
            />
            <Ionicons name="scan" size={28} color={color.onAccent} />
          </Pressable>
        </View>
        {tab(2)}
        {tab(3)}
      </View>
    </View>
  )
}
