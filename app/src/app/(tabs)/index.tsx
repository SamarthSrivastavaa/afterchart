/**
 * Home (v3 §3): large title with the mark; the hero card "Check your latest screenshot" (photo
 * access asked only on the tap; after that, the newest screenshot's thumbnail with one tap to
 * check it); "Share a screenshot from any app" as a hint chip; the samples as rich cards; and
 * this session's checks as watchlist rows. A running check takes over the screen with its stages.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { router, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { Image, Pressable, View } from 'react-native'
import type { CheckResult } from '../../api/types'
import { signedChange } from '../../logic/change'
import { pct } from '../../logic/format'
import { verdict } from '../../logic/verdict'
import { SAMPLES } from '../../samples'
import { useSharedCheck } from '../../state/CheckContext'
import { status, type LatestState } from '../../state/latestScreenshot'
import { recentResults } from '../../state/results'
import { useStartCheck } from '../../state/startCheck'
import { color, radius, space, stateColor } from '../../theme/tokens'
import { ActionButton } from '../../ui/ActionButton'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { CheckingView } from '../../ui/CheckingView'
import { Mark } from '../../ui/Mark'
import { Screen } from '../../ui/Screen'
import { Sparkline } from '../../ui/Sparkline'
import { StateBadge } from '../../ui/StateBadge'
import { phoneOffsetMinutes } from '../../ui/time'

function ResultRow({
  r,
  label,
  onPress,
  now,
}: {
  r: CheckResult
  label: string | null
  onPress: () => void
  now: number
}) {
  const v = verdict(r, phoneOffsetMinutes, now)
  const since = r.bundle.after?.changeSince ?? null
  const c = since !== null ? signedChange(since) : null
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={[label, v.badge, v.title, c ? `${c.spoken} since then` : null].filter(Boolean).join('. ')}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: space.md,
        padding: space.lg,
        minHeight: 64,
        borderRadius: radius.card,
        backgroundColor: pressed ? color.surface2 : color.surface1,
        borderWidth: 1,
        borderColor: color.hairline,
      })}
    >
      <View style={{ width: 8, alignSelf: 'stretch', borderRadius: 4, backgroundColor: stateColor[r.state] }} />
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {v.title}
        </AppText>
        <AppText variant="caption" tone="textTertiary" numberOfLines={1}>
          {label ?? v.badge}
        </AppText>
      </View>
      <Sparkline points={r.bundle.chart?.points} tone={stateColor[r.state]} />
      {c ? (
        <AppText
          variant="bodyStrong"
          tone={c.tone === 'rise' ? 'rise' : c.tone === 'fall' ? 'fall' : 'textSecondary'}
          figures
        >
          {pct(since!)}
        </AppText>
      ) : null}
    </Pressable>
  )
}

function LatestCard() {
  const [latest, setLatest] = useState<LatestState>({ kind: 'unknown' })
  const { latest: checkLatest, fromGallery, run } = useStartCheck()
  useFocusEffect(
    useCallback(() => {
      let live = true
      void status().then((s) => live && setLatest(s))
      return () => {
        live = false
      }
    }, []),
  )
  const ready = latest.kind === 'ready'
  return (
    <View
      style={{
        borderRadius: radius.card,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: color.hairline,
        backgroundColor: color.surface1,
      }}
    >
      <View
        style={{
          position: 'absolute',
          top: -60,
          right: -40,
          width: 200,
          height: 200,
          borderRadius: 100,
          backgroundColor: 'rgba(60,242,201,0.10)',
        }}
      />
      <View style={{ padding: space.xxl, gap: space.md }}>
        <View style={{ flexDirection: 'row', gap: space.lg, alignItems: 'center' }}>
          {ready ? (
            <Image
              source={{ uri: latest.file.uri }}
              style={{ width: 64, height: 112, borderRadius: 12, backgroundColor: color.surface2 }}
              accessibilityLabel="Your newest screenshot"
            />
          ) : (
            <View
              style={{
                width: 64,
                height: 112,
                borderRadius: 12,
                backgroundColor: color.surface2,
                borderWidth: 1,
                borderColor: color.hairline,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="image-outline" size={26} color={color.textTertiary} />
            </View>
          )}
          <View style={{ flex: 1, gap: space.xs }}>
            <AppText variant="title">Check your latest screenshot</AppText>
            <AppText variant="caption" tone="textSecondary">
              {latest.kind === 'denied'
                ? 'Photo access is off. Allow it in system settings, or choose a screenshot from the gallery.'
                : latest.kind === 'none'
                  ? 'No screenshots on this phone yet. Choose one from the gallery instead.'
                  : ready
                    ? 'Your newest screenshot, ready to check.'
                    : 'Photo access is asked only when you tap.'}
            </AppText>
          </View>
        </View>
        {latest.kind === 'denied' || latest.kind === 'none' ? (
          <ActionButton label="Choose from gallery" onPress={() => void fromGallery()} />
        ) : ready ? (
          <ActionButton label="Check it" onPress={() => void run(latest.file)} />
        ) : (
          <ActionButton label="Check latest screenshot" onPress={() => void checkLatest().then(setLatest)} />
        )}
      </View>
    </View>
  )
}

export default function Home() {
  const { state, run, reset } = useSharedCheck()
  const busy = state.phase !== 'idle'
  const recent = recentResults()
  const [now] = useState(() => Date.now())

  if (busy)
    return (
      <Screen>
        <CheckingView
          state={state}
          onRetry={state.phase === 'error' ? () => void run(state.file) : undefined}
          onHome={reset}
          onFinished={(r) => {
            router.push({ pathname: '/check/[id]', params: { id: r.id } })
            reset()
          }}
        />
      </Screen>
    )

  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginTop: space.sm }}>
        <Mark size={40} />
        <View>
          <AppText variant="largeTitle" accessibilityRole="header">
            Afterchart
          </AppText>
        </View>
      </View>
      <AppText tone="textSecondary">When a chart screenshot was taken, and what happened after.</AppText>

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
          borderWidth: 1,
          borderColor: color.hairline,
        }}
      >
        <Ionicons name="share-social-outline" size={16} color={color.accent} />
        <AppText variant="caption">Share a screenshot from any app</AppText>
      </Pressable>

      <AppText variant="label" tone="textSecondary" style={{ marginTop: space.lg }}>
        Samples
      </AppText>
      {SAMPLES.samples.length ? (
        SAMPLES.samples.map((s) => (
          <ResultRow
            now={now}
            key={s.key}
            r={s.result}
            label={s.label}
            onPress={() => router.push({ pathname: '/check/[id]', params: { id: s.result.id, sample: s.key } })}
          />
        ))
      ) : (
        <Card level={2}>
          <AppText tone="textSecondary">No saved samples in this build yet.</AppText>
        </Card>
      )}

      <AppText variant="label" tone="textSecondary" style={{ marginTop: space.lg }}>
        Recent checks
      </AppText>
      {recent.length ? (
        recent.map((r) => (
          <ResultRow
            now={now}
            key={r.id}
            r={r}
            label={null}
            onPress={() => router.push({ pathname: '/check/[id]', params: { id: r.id } })}
          />
        ))
      ) : (
        <Card level={2} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <StateBadge state="DATED" />
          <AppText tone="textSecondary" style={{ flex: 1 }}>
            Your checks will appear here.
          </AppText>
        </Card>
      )}
      {__DEV__ ? (
        <ActionButton label="State gallery (development)" kind="ghost" onPress={() => router.push('/dev/gallery')} />
      ) : null}
    </Screen>
  )
}
