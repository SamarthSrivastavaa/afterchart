/**
 * Home (v4, UI polish Dec 14):
 * - a top bar with the mark and a help button;
 * - the headline "Every chart has an after." and one line on what the app does;
 * - the hero card "Check your latest screenshot" (photo access asked only on the tap; after that,
 *   the newest screenshot's thumbnail with one tap to check it);
 * - round quick actions: gallery, share from another app, how it works;
 * - the samples and this session's checks as list rows.
 * A running check takes over the screen with its stages. An action started from the centre
 * sheet shows its outcome here (the card's state, or a one-line notice).
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { LinearGradient } from 'expo-linear-gradient'
import { Redirect, router, useFocusEffect } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { AppState, Image, Linking, Pressable, View } from 'react-native'
import Svg, { Path, Rect } from 'react-native-svg'
import type { CheckResult } from '../../api/types'
import { SAMPLES } from '../../samples'
import { useSharedCheck } from '../../state/CheckContext'
import { prefs } from '../../state/prefs'
import { useCases } from '../../state/caseFiles'
import { useStartCheck } from '../../state/startCheck'
import { color, radius, space, tint } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Attribution } from '../../ui/Attribution'
import { CheckingView } from '../../ui/CheckingView'
import { Mark } from '../../ui/Mark'
import { ResultRow } from '../../ui/ResultRow'
import { IconButton, RoundAction, RoundActions, SectionHeader } from '../../ui/Round'
import { Screen } from '../../ui/Screen'

function Thumb({ uri }: { uri: string | null }) {
  const box = { width: 68, height: 116, borderRadius: 14, backgroundColor: color.surface2 }
  return uri ? (
    <Image source={{ uri }} style={box} accessibilityLabel="Your newest screenshot" />
  ) : (
    <View
      style={[box, { borderWidth: 1, borderColor: color.hairline, alignItems: 'center', justifyContent: 'center' }]}
    >
      <Ionicons name="image-outline" size={24} color={color.textTertiary} />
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
  ready: 'Your newest screenshot is ready.',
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
  return (
    <View
      style={{
        borderRadius: radius.sheet,
        backgroundColor: color.surface1,
        borderWidth: 1,
        borderColor: color.hairline,
        overflow: 'hidden',
      }}
    >
      {/* One soft lime glow in the top corner. */}
      <LinearGradient
        colors={[tint.accent14, 'rgba(0,0,0,0)']}
        start={{ x: 1, y: 0 }}
        end={{ x: 0.35, y: 0.75 }}
        style={{ position: 'absolute', inset: 0 }}
      />
      <View style={{ padding: space.xl, gap: space.xl }}>
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
          <Thumb uri={ready ? latest.file.uri : null} />
          <View style={{ flex: 1, gap: space.sm }}>
            <AppText variant="label" tone="accent">
              Latest screenshot
            </AppText>
            <AppText variant="headline" accessibilityRole="header">
              Find when it was taken
            </AppText>
            <AppText variant="caption" tone="textSecondary">
              {LATEST_TEXT[latest.kind]}
            </AppText>
          </View>
        </View>
        {latest.kind === 'denied' ? (
          <ActionButton label="Open Settings" onPress={() => void Linking.openSettings()} />
        ) : latest.kind === 'limited' ? (
          <ActionButton label="Allow more photos" onPress={() => void widen()} />
        ) : latest.kind === 'none' ? (
          <ActionButton label="Choose from gallery" onPress={() => void fromGallery()} />
        ) : (
          // "Check it" picks the newest screenshot again at the tap, so it is never a stale one.
          <ActionButton label={ready ? 'Check it' : 'Check latest screenshot'} onPress={() => void checkLatest()} />
        )}
      </View>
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
        stroke={color.accent}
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
  const { fromGallery } = useStartCheck()
  const busy = state.phase !== 'idle'
  const recent = useCases().slice(0, 3)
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
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Mark size={34} />
        <AppText variant="title" style={{ fontSize: 18, flex: 1 }}>
          Afterchart
        </AppText>
        <IconButton icon="help" label="How it works" onPress={() => router.navigate('/method')} />
      </View>

      <View style={{ marginTop: space.lg, marginBottom: space.sm, gap: space.sm }}>
        <AppText
          variant="largeTitle"
          accessibilityRole="header"
          style={{ fontSize: 34, lineHeight: 40, letterSpacing: -1 }}
        >
          Every chart{'\n'}has an{' '}
          <AppText variant="largeTitle" tone="accent" style={{ fontSize: 34, lineHeight: 40, letterSpacing: -1 }}>
            after.
          </AppText>
        </AppText>
        <AppText tone="textSecondary">When a chart screenshot was taken, and what the price did next.</AppText>
      </View>

      {notice ? (
        <View
          accessibilityLiveRegion="polite"
          style={{
            flexDirection: 'row',
            gap: space.md,
            alignItems: 'center',
            padding: space.lg,
            borderRadius: radius.card - 4,
            backgroundColor: color.surface2,
          }}
        >
          <Ionicons name="information-circle" size={20} color={color.several} />
          <AppText variant="caption" style={{ flex: 1 }}>
            {notice}
          </AppText>
          <Pressable
            onPress={() => setNotice(null)}
            accessibilityRole="button"
            accessibilityLabel="Dismiss"
            hitSlop={8}
            style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}
          >
            <Ionicons name="close" size={18} color={color.textSecondary} />
          </Pressable>
        </View>
      ) : null}

      <LatestCard />

      <RoundActions>
        <RoundAction icon="images-outline" label="Gallery" onPress={() => void fromGallery()} />
        <RoundAction icon="share-outline" label="Share in" onPress={() => router.push('/sharing')} />
        <RoundAction icon="folder-open-outline" label="Case files" onPress={() => router.navigate('/cases')} />
        <RoundAction icon="analytics-outline" label="Method" onPress={() => router.navigate('/method')} />
      </RoundActions>

      {SAMPLES.samples.length ? (
        <>
          <SectionHeader title="Samples" />
          {SAMPLES.samples.map((s) => (
            <ResultRow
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

      <SectionHeader
        title="Recent checks"
        action={recent.length ? 'See all' : undefined}
        onAction={() => router.navigate('/cases')}
      />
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
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: space.lg,
            padding: space.lg,
            borderRadius: radius.card - 4,
            backgroundColor: color.surface1,
          }}
        >
          <EmptyStack />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="title">No checks yet</AppText>
            <AppText variant="caption" tone="textSecondary">
              Each check you run appears here, with what the price did after.
            </AppText>
          </View>
        </View>
      )}
      <View style={{ marginTop: space.lg }}>
        <Attribution />
      </View>
      {__DEV__ ? (
        <ActionButton label="State gallery (development)" kind="ghost" onPress={() => router.push('/dev/gallery')} />
      ) : null}
    </Screen>
  )
}
