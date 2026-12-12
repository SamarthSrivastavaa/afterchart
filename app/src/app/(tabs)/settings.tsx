/**
 * Settings (v3 §12):
 * - the server's status with a live dot, from GET /health, read again on focus;
 * - about and privacy;
 * - data attribution and licences;
 * - replay the intro or the onboarding.
 */
import Constants from 'expo-constants'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated'
import { API_BASE_URL } from '../../config/api'
import { useReplayIntro } from '../../state/intro'
import { prefs } from '../../state/prefs'
import { client } from '../../state/useCheck'
import { color, hairline, space } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { Screen } from '../../ui/Screen'

type Server = { kind: 'unset' } | { kind: 'checking' } | { kind: 'up'; methodVersion: string | null } | { kind: 'down' }

const LICENCES: [string, string][] = [
  ['Inter (interface type)', 'SIL Open Font License 1.1'],
  ['JetBrains Mono (numbers)', 'SIL Open Font License 1.1'],
  ['React Native, Expo', 'MIT'],
  ['React Native Skia, Reanimated, SVG', 'MIT'],
  ['HeroUI Native', 'Apache 2.0'],
  ['MMKV', 'MIT'],
]

/** The status dot: breathing while the service is up (still under Reduce Motion). */
function LiveDot({ tone, live }: { tone: string; live: boolean }) {
  const reduced = useReducedMotion()
  const o = useSharedValue(1)
  useEffect(() => {
    if (live && !reduced) o.set(withRepeat(withTiming(0.35, { duration: 900 }), -1, true))
    else o.set(1)
  }, [live, reduced, o])
  const halo = useAnimatedStyle(() => ({ opacity: o.value }))
  return (
    <View style={{ width: 16, height: 16, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View
        style={[
          { position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: tone, opacity: 0.3 },
          halo,
        ]}
      />
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tone }} />
    </View>
  )
}

function Row({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      style={{
        flexDirection: 'row',
        gap: space.md,
        paddingVertical: space.md,
        borderBottomWidth: last ? 0 : hairline,
        borderBottomColor: color.hairline,
      }}
    >
      <AppText style={{ flex: 1 }}>{label}</AppText>
      <AppText variant="caption" tone="textSecondary" style={{ flexShrink: 1, textAlign: 'right' }}>
        {value}
      </AppText>
    </View>
  )
}

export default function Settings() {
  const replay = useReplayIntro()
  const [server, setServer] = useState<Server>(API_BASE_URL ? { kind: 'checking' } : { kind: 'unset' })
  const probe = useCallback(() => {
    if (!API_BASE_URL) return () => undefined
    let live = true
    setServer({ kind: 'checking' })
    client.health().then(
      (h) => live && setServer(h.up ? { kind: 'up', methodVersion: h.methodVersion } : { kind: 'down' }),
      () => live && setServer({ kind: 'down' }),
    )
    return () => {
      live = false
    }
  }, [])
  useFocusEffect(probe)

  const status =
    server.kind === 'up'
      ? { tone: color.accent, title: 'Online', line: server.methodVersion ? `Method ${server.methodVersion}` : null }
      : server.kind === 'down'
        ? {
            tone: color.fall,
            title: 'Unreachable',
            line: 'Checks need the server; saved samples and case files still open.',
          }
        : server.kind === 'checking'
          ? { tone: color.textTertiary, title: 'Checking…', line: null }
          : { tone: color.several, title: 'Not set up in this build', line: 'This build has no server address yet.' }
  const version = Constants.expoConfig?.version ?? null

  return (
    <Screen>
      <AppText variant="largeTitle" accessibilityRole="header">
        Settings
      </AppText>

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.sm }}>
        Server
      </AppText>
      <Card style={{ gap: space.md }}>
        <View
          accessible
          accessibilityLiveRegion="polite"
          accessibilityLabel={`Server: ${status.title}${status.line ? `. ${status.line}` : ''}`}
          style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}
        >
          <LiveDot tone={status.tone} live={server.kind === 'up'} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="title">{status.title}</AppText>
            {status.line ? (
              <AppText variant="caption" tone="textSecondary" selectable>
                {status.line}
              </AppText>
            ) : null}
          </View>
        </View>
        {API_BASE_URL ? <ActionButton label="Check again" kind="ghost" onPress={() => void probe()} /> : null}
      </Card>

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        About
      </AppText>
      <Card>
        <AppText tone="textSecondary">
          Afterchart dates a crypto chart screenshot against CoinGecko&apos;s on-chain record and shows what the price
          did after. It names a window, several moments, or why it can&apos;t date it.
        </AppText>
        {version ? <Row label="Version" value={version} last /> : null}
      </Card>

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        Privacy
      </AppText>
      <Card>
        <AppText variant="caption" tone="textSecondary">
          The screenshot is sent unchanged to be read and is not stored; only its fingerprint (SHA-256) is kept with the
          result. It becomes public only if you choose to publish it with a receipt. Case files stay on this phone.
        </AppText>
        {API_BASE_URL ? (
          <Pressable
            onPress={() => void Linking.openURL(`${API_BASE_URL.replace(/\/+$/, '')}/privacy`)}
            accessibilityRole="link"
            style={{ minHeight: 44, justifyContent: 'center' }}
          >
            <AppText tone="accent">Read the privacy notice</AppText>
          </Pressable>
        ) : null}
      </Card>

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        Data and licences
      </AppText>
      <Card>
        <Row label="Market data" value="CoinGecko" />
        {LICENCES.map(([k, v], i) => (
          <Row key={k} label={k} value={v} last={i === LICENCES.length - 1} />
        ))}
      </Card>

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        Introduction
      </AppText>
      <View style={{ gap: space.sm }}>
        <ActionButton label="Replay the intro" kind="secondary" onPress={replay} />
        <ActionButton
          label="Show the onboarding again"
          kind="ghost"
          onPress={() => {
            prefs.resetOnboarding()
            router.push('/onboarding')
          }}
        />
      </View>
    </Screen>
  )
}
