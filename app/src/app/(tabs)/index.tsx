/**
 * Home (v3 §3):
 * - a large title with the mark;
 * - the hero card "Check your latest screenshot" (photo access asked only on the tap; after that,
 *   the newest screenshot's thumbnail with one tap to check it);
 * - "Share a screenshot from any app" as a hint chip;
 * - the samples as rich cards (shown only when the build has them);
 * - this session's checks as rows.
 * A running check takes over the screen with its stages. An action started from the centre
 * sheet shows its outcome here (the card's state, or a one-line notice).
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { Redirect, router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Image, Linking, Pressable, View, type ImageSourcePropType } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import type { CheckResult } from '../../api/types'
import { signedChange } from '../../logic/change'
import { verdict } from '../../logic/verdict'
import { SAMPLES } from '../../samples'
import { useSharedCheck } from '../../state/CheckContext'
import { prefs } from '../../state/prefs'
import { recentResults } from '../../state/results'
import { useStartCheck } from '../../state/startCheck'
import { color, hairline, radius, space, stateColor } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Attribution } from '../../ui/Attribution'
import { Card } from '../../ui/Card'
import { CheckingView } from '../../ui/CheckingView'
import { Mark } from '../../ui/Mark'
import { Screen } from '../../ui/Screen'
import { Sparkline } from '../../ui/Sparkline'
import { StateBadge } from '../../ui/StateBadge'
import { phoneOffsetMinutes } from '../../ui/time'

/** The series from the window onwards: the part the AFTER describes. */
const afterPoints = (r: CheckResult) => {
  const c = r.bundle.chart
  return c ? c.points.filter(([t]) => t >= c.window.start) : null
}

function ChangeText({ r }: { r: CheckResult }) {
  const since = r.bundle.after?.changeSince ?? null
  if (since === null) return null
  const c = signedChange(since)
  return (
    <AppText
      variant="bodyStrong"
      figures
      tone={c.tone === 'rise' ? 'rise' : c.tone === 'fall' ? 'fall' : 'textSecondary'}
      accessibilityLabel={`${c.spoken} since then`}
    >
      {`${c.arrow ? `${c.arrow} ` : ''}${c.text}`}
    </AppText>
  )
}

const spokenRow = (r: CheckResult, now: number, label: string | null) => {
  const v = verdict(r, phoneOffsetMinutes, now)
  const since = r.bundle.after?.changeSince ?? null
  return [
    label,
    v.badge,
    v.kicker ? `${v.kicker} ${v.title}` : v.title,
    since !== null ? `${signedChange(since).spoken} since then` : null,
  ]
    .filter(Boolean)
    .join('. ')
}

/** A check from this session: state, the verdict line, the AFTER line and the change since THEN. */
function ResultRow({ r, onPress, now }: { r: CheckResult; onPress: () => void; now: number }) {
  const v = verdict(r, phoneOffsetMinutes, now)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spokenRow(r, now, null)}
      style={({ pressed }) => ({
        gap: space.sm,
        padding: space.xl,
        borderRadius: radius.card,
        backgroundColor: pressed ? color.surface2 : color.surface1,
        borderWidth: hairline,
        borderColor: color.hairline,
      })}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <StateBadge state={r.state} />
        <View style={{ flex: 1 }} />
        <ChangeText r={r} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <AppText variant="bodyStrong" figures style={{ flex: 1 }}>
          {v.title}
        </AppText>
        <Sparkline points={afterPoints(r)} tone={stateColor[r.state]} />
      </View>
    </Pressable>
  )
}

/** A saved sample: its screenshot, state, verdict, label and the AFTER line. */
function SampleCard({
  r,
  image,
  label,
  onPress,
  now,
}: {
  r: CheckResult
  image: unknown
  label: string
  onPress: () => void
  now: number
}) {
  const v = verdict(r, phoneOffsetMinutes, now)
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spokenRow(r, now, label)}
      style={({ pressed }) => ({
        flexDirection: 'row',
        gap: space.lg,
        padding: space.xl,
        borderRadius: radius.card,
        backgroundColor: pressed ? color.surface2 : color.surface1,
        borderWidth: hairline,
        borderColor: color.hairline,
      })}
    >
      <Image
        source={image as ImageSourcePropType}
        resizeMode="cover"
        style={{ width: 64, height: 112, borderRadius: 12, backgroundColor: color.surface2 }}
      />
      <View style={{ flex: 1, gap: space.sm }}>
        <StateBadge state={r.state} />
        <AppText variant="bodyStrong" figures>
          {v.kicker ? `${v.kicker} ${v.title}` : v.title}
        </AppText>
        <AppText variant="caption" tone="textSecondary">
          {label}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Sparkline points={afterPoints(r)} width={96} tone={stateColor[r.state]} />
          <ChangeText r={r} />
        </View>
      </View>
    </Pressable>
  )
}

function Thumb({ uri }: { uri: string | null }) {
  const box = { width: 64, height: 112, borderRadius: 12, backgroundColor: color.surface2 }
  return uri ? (
    <Image source={{ uri }} style={box} accessibilityLabel="Your newest screenshot" />
  ) : (
    <View
      style={[
        box,
        { borderWidth: hairline, borderColor: color.hairline, alignItems: 'center', justifyContent: 'center' },
      ]}
    >
      <Ionicons name="image-outline" size={26} color={color.textTertiary} />
    </View>
  )
}

const LATEST_TEXT = {
  unknown: 'Photo access is asked only when you tap.',
  needs_permission: 'Photo access is asked only when you tap.',
  denied: 'Photo access is off for Afterchart. Turn it on in Settings, or choose a screenshot from the gallery.',
  none: 'No screenshots on this phone yet. Choose one from the gallery instead.',
  limited:
    'Afterchart can see selected photos only, and none of them is a screenshot. Allow more, or choose one from the gallery.',
  ready: 'Your newest screenshot, ready to check.',
} as const

function LatestCard() {
  const { latest, refreshLatest } = useSharedCheck()
  const { latest: checkLatest, fromGallery, widen } = useStartCheck()
  // Read again on focus and when the app comes back (a screenshot taken in another app meanwhile).
  useFocusEffect(
    useCallback(() => {
      void refreshLatest()
    }, [refreshLatest]),
  )
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void refreshLatest()
    })
    return () => sub.remove()
  }, [refreshLatest])
  const ready = latest.kind === 'ready'
  const gallery = <ActionButton label="Choose from gallery" kind="secondary" onPress={() => void fromGallery()} />
  return (
    <View
      style={{
        borderRadius: radius.card,
        borderWidth: hairline,
        borderColor: color.hairline,
        backgroundColor: color.surface1,
        padding: space.xxl,
        gap: space.lg,
      }}
    >
      <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
        <Thumb uri={ready ? latest.file.uri : null} />
        <View style={{ flex: 1, gap: space.xs }}>
          <AppText variant="title" accessibilityRole="header">
            Check your latest screenshot
          </AppText>
          <AppText variant="caption" tone="textSecondary">
            {LATEST_TEXT[latest.kind]}
          </AppText>
        </View>
      </View>
      {latest.kind === 'denied' ? (
        <>
          <ActionButton label="Open Settings" onPress={() => void Linking.openSettings()} />
          {gallery}
        </>
      ) : latest.kind === 'limited' ? (
        <>
          <ActionButton label="Allow more photos" onPress={() => void widen()} />
          {gallery}
        </>
      ) : latest.kind === 'none' ? (
        <ActionButton label="Choose from gallery" onPress={() => void fromGallery()} />
      ) : (
        // "Check it" picks the newest screenshot again at the tap, so it is never a stale one.
        <ActionButton label={ready ? 'Check it' : 'Check latest screenshot'} onPress={() => void checkLatest()} />
      )}
    </View>
  )
}

/** Drawn in code: an empty case-file stack, no state implied. */
function EmptyStack() {
  return (
    <Svg width={56} height={48} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Rect x={10} y={2} width={36} height={26} rx={7} fill={color.surface2} stroke={color.hairline} />
      <Rect x={5} y={10} width={46} height={30} rx={8} fill={color.surface2} stroke={color.hairline} />
      <Path
        d="M12 32 L20 26 L26 29 L34 20 L44 24"
        stroke={color.textTertiary}
        strokeWidth={1.6}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  )
}

export default function Home() {
  const { state, run, reset, runKey, notice, setNotice } = useSharedCheck()
  const busy = state.phase !== 'idle'
  const recent = recentResults()
  const [now, setNow] = useState(() => Date.now())
  useFocusEffect(useCallback(() => setNow(Date.now()), []))
  const finished = useCallback(
    (r: CheckResult) => {
      router.push({ pathname: '/check/[id]', params: { id: r.id } })
      reset()
    },
    [reset],
  )

  // First launch: onboarding once, unless a shared screenshot is already being checked.
  if (!busy && !prefs.onboardingSeen()) return <Redirect href="/onboarding" />

  if (busy)
    return (
      <Screen>
        <CheckingView
          key={runKey}
          state={state}
          onRetry={state.phase === 'error' ? () => void run(state.file) : undefined}
          onHome={reset}
          onFinished={finished}
        />
      </Screen>
    )

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
        <Mark size={40} />
        <AppText variant="largeTitle" accessibilityRole="header" style={{ flexShrink: 1 }}>
          Afterchart
        </AppText>
      </View>
      <AppText tone="textSecondary">When a chart screenshot was taken, and what happened after.</AppText>

      {notice ? (
        <Card
          level={2}
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}
        >
          <Ionicons name="information-circle-outline" size={22} color={color.several} />
          <AppText style={{ flex: 1 }}>{notice}</AppText>
          <Pressable
            onPress={() => setNotice(null)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            hitSlop={8}
            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="close" size={20} color={color.textSecondary} />
          </Pressable>
        </Card>
      ) : null}

      <LatestCard />

      <Pressable
        onPress={() => router.push('/sharing')}
        accessibilityRole="button"
        accessibilityLabel="Share a screenshot from any app. How sharing works"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: space.sm,
          minHeight: 44,
          paddingHorizontal: space.lg,
          borderRadius: radius.chip,
          backgroundColor: color.surface2,
          borderWidth: hairline,
          borderColor: color.hairline,
        }}
      >
        <Ionicons name="share-social-outline" size={16} color={color.accent} />
        <AppText variant="caption">Share a screenshot from any app</AppText>
      </Pressable>

      {SAMPLES.samples.length ? (
        <>
          <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
            Samples
          </AppText>
          {SAMPLES.samples.map((s) => (
            <SampleCard
              now={now}
              key={s.key}
              r={s.result}
              image={s.image}
              label={s.label}
              onPress={() => router.push({ pathname: '/check/[id]', params: { id: s.result.id, sample: s.key } })}
            />
          ))}
        </>
      ) : null}

      <AppText variant="label" tone="textSecondary" accessibilityRole="header" style={{ marginTop: space.lg }}>
        Recent checks
      </AppText>
      {recent.length ? (
        recent.map((r) => (
          <ResultRow
            now={now}
            key={r.id}
            r={r}
            onPress={() => router.push({ pathname: '/check/[id]', params: { id: r.id } })}
          />
        ))
      ) : (
        <Card level={2} style={{ flexDirection: 'row', alignItems: 'center', gap: space.lg }}>
          <EmptyStack />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="bodyStrong">No checks yet</AppText>
            <AppText variant="caption" tone="textSecondary">
              Each check you run appears here, with what the price did after.
            </AppText>
          </View>
        </Card>
      )}
      <Attribution />
      {__DEV__ ? (
        <ActionButton label="State gallery (development)" kind="ghost" onPress={() => router.push('/dev/gallery')} />
      ) : null}
    </Screen>
  )
}
