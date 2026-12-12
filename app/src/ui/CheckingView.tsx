/**
 * Checking (v3 §5, the signature moment), driven only by real stages: the screenshot at the top,
 * the regions the server read lit on it, the pools found counted down from real numbers, a
 * scanning beam while history is matched, and the window locking (spring, glow, haptic) on a
 * DATED result. If the server finishes fast, the remaining stages play quickly but in order; a
 * decline moves calmly to its reason. Nothing is timed to look busy.
 */
import * as Haptics from 'expo-haptics'
import { LinearGradient } from 'expo-linear-gradient'
import { Spinner } from 'heroui-native'
import { useEffect, useRef, useState } from 'react'
import { Image, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import type { CheckResult } from '../api/types'
import { funnel, funnelText } from '../logic/funnel'
import { STEPS, type CheckState } from '../logic/progress'
import { color, radius, space } from '../theme/tokens'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'
import { ErrorNotice } from './ErrorNotice'

/** Shortest time each stage stays lit when the server is faster than the eye (ordering, not pretending). */
const DWELL_MS = 280
const ORDER = STEPS.map((s) => s.key)

function targetIndex(s: CheckState): number {
  if (s.phase === 'uploading') return 0
  if (s.phase === 'checking') return ORDER.indexOf(s.stage ?? 'reading')
  if (s.phase === 'done') return ORDER.indexOf(s.reached)
  return 0
}

function Thumbnail({ state, lit }: { state: CheckState; lit: boolean }) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null)
  const file = 'file' in state ? state.file : undefined
  const detail = 'detail' in state ? state.detail : undefined
  if (!file) return null
  const img = detail?.image
  const scale = box && img ? Math.min(box.w / img.width, box.h / img.height) : 0
  const dx = box && img ? (box.w - img.width * scale) / 2 : 0
  const dy = box && img ? (box.h - img.height * scale) / 2 : 0
  return (
    <View
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{
        height: 220,
        borderRadius: radius.card,
        overflow: 'hidden',
        backgroundColor: color.surface1,
        borderWidth: 1,
        borderColor: color.hairline,
      }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        lit && detail?.regions?.length
          ? `Your screenshot, with the ${detail.regions.length} regions that were read highlighted`
          : 'Your screenshot'
      }
    >
      <Image source={{ uri: file.uri }} resizeMode="contain" style={{ width: '100%', height: '100%', opacity: 0.85 }} />
      {lit && scale
        ? (detail?.regions ?? []).map((r, i) => (
            <View
              key={i}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: dx + r.box.x0 * scale - 3,
                top: dy + r.box.y0 * scale - 3,
                width: (r.box.x1 - r.box.x0) * scale + 6,
                height: (r.box.y1 - r.box.y0) * scale + 6,
                borderRadius: 6,
                borderWidth: 1.5,
                borderColor: color.accent,
                backgroundColor: 'rgba(60,242,201,0.10)',
              }}
            />
          ))
        : null}
    </View>
  )
}

/** A skeleton chart with a beam scanning across it, shown only while matching is really running. */
function ScanBeam() {
  const reduced = useReducedMotion()
  const x = useSharedValue(0)
  useEffect(() => {
    if (!reduced) x.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, false))
  }, [reduced, x])
  const beam = useAnimatedStyle(() => ({ left: `${x.value * 100}%` }))
  return (
    <View
      style={{
        height: 56,
        marginTop: space.sm,
        borderRadius: radius.chip,
        overflow: 'hidden',
        backgroundColor: color.surface2,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        style={{ position: 'absolute', left: 12, right: 12, top: 28, height: 2, backgroundColor: color.surface3 }}
      />
      {reduced ? null : (
        <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, width: 48, marginLeft: -24 }, beam]}>
          <LinearGradient
            colors={['rgba(60,242,201,0)', 'rgba(60,242,201,0.35)', 'rgba(60,242,201,0)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ flex: 1 }}
          />
        </Animated.View>
      )}
    </View>
  )
}

/** The window locking: a spring and a glow, once, on a DATED result. */
function Lock() {
  const reduced = useReducedMotion()
  const s = useSharedValue(reduced ? 1 : 0.6)
  useEffect(() => {
    if (reduced) return
    s.set(withSequence(withSpring(1.08, { damping: 8, stiffness: 180 }), withSpring(1, { damping: 12 })))
    Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => undefined)
  }, [reduced, s])
  const style = useAnimatedStyle(() => ({ transform: [{ scaleX: s.value }], opacity: Math.min(1, s.value) }))
  return (
    <Animated.View style={[{ height: 10, marginTop: space.sm, borderRadius: 5, overflow: 'hidden' }, style]}>
      <LinearGradient
        colors={[color.accent, color.accentDeep]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={{ flex: 1 }}
      />
    </Animated.View>
  )
}

export function CheckingView({
  state,
  onRetry,
  onHome,
  onFinished,
}: {
  state: CheckState
  onRetry?: () => void
  onHome?: () => void
  /** Called once the stages have played out after a result arrived. */
  onFinished?: (r: CheckResult) => void
}) {
  const reduced = useReducedMotion()
  const target = targetIndex(state)
  const [shown, setShown] = useState(target)
  const finished = useRef(false)

  // Advance one stage at a time towards the server's stage, each lit at least DWELL_MS.
  useEffect(() => {
    if (shown >= target) return
    const t = setTimeout(() => setShown((n) => Math.min(target, n + 1)), reduced ? 0 : DWELL_MS)
    return () => clearTimeout(t)
  }, [shown, target, reduced])

  const done = state.phase === 'done'
  const caughtUp = done && shown >= target
  useEffect(() => {
    if (!caughtUp || finished.current || state.phase !== 'done') return
    const r = state.result
    const t = setTimeout(
      () => {
        finished.current = true
        onFinished?.(r)
      },
      reduced ? 0 : r.state === 'DATED' ? 900 : 700,
    )
    return () => clearTimeout(t)
  }, [caughtUp, state, onFinished, reduced])

  if (state.phase === 'error')
    return <ErrorNotice error={state.error} retryText={state.retryText} onRetry={onRetry} onHome={onHome} />
  const detail = 'detail' in state ? state.detail : undefined
  const result = state.phase === 'done' ? state.result : null
  const steps = funnel(detail, caughtUp ? result : null)
  const readCount = (detail?.regions ?? []).filter((r) => r.field !== 'pair').length

  const line = (key: (typeof ORDER)[number], i: number): string | null => {
    if (i > shown) return null
    if (key === 'upload') return state.phase === 'uploading' ? `${Math.round(state.fraction * 100)}%` : 'Sent unchanged'
    if (key === 'reading')
      return i < shown && readCount
        ? `${readCount} number${readCount === 1 ? '' : 's'} read`
        : 'Reading the price and the changes'
    if (key === 'finding_pool') return steps.length ? funnelText(steps) : 'Looking up pools with this ticker'
    if (key === 'matching') return i < shown ? 'History checked minute by minute' : "Searching CoinGecko's record"
    return caughtUp && result?.state === 'DATED' ? 'Window locked' : 'Measuring what came after'
  }

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Checking
        </AppText>
        <AppText tone="textSecondary">Each step lights up as the server reaches it.</AppText>
      </View>
      <Thumbnail state={state} lit={shown >= ORDER.indexOf('finding_pool')} />
      <Card style={{ gap: space.lg, padding: space.xl }}>
        {STEPS.map((s, i) => {
          const status = i < shown || (caughtUp && i <= shown) ? 'done' : i === shown ? 'active' : 'pending'
          const text = line(s.key, i)
          return (
            <View
              key={s.key}
              accessible
              accessibilityLabel={`${s.label}: ${status === 'done' ? 'done' : status === 'active' ? 'in progress' : 'not started'}${text ? `. ${text}` : ''}`}
              style={{ flexDirection: 'row', gap: space.md }}
            >
              <View style={{ width: 24, alignItems: 'center', paddingTop: 2 }}>
                {status === 'active' ? (
                  <Spinner size="sm" color={color.accent} />
                ) : (
                  <View
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 10,
                      alignItems: 'center',
                      justifyContent: 'center',
                      backgroundColor: status === 'done' ? color.accent : 'transparent',
                      borderWidth: status === 'done' ? 0 : 1.5,
                      borderColor: color.hairline,
                    }}
                  >
                    {status === 'done' ? (
                      <AppText variant="caption" tone="onAccent">
                        ✓
                      </AppText>
                    ) : null}
                  </View>
                )}
              </View>
              <View style={{ flex: 1, gap: space.xs }}>
                <AppText variant="title" tone={status === 'pending' ? 'textTertiary' : 'text'}>
                  {s.label}
                </AppText>
                {text ? (
                  <AppText variant="caption" tone="textSecondary" figures>
                    {text}
                  </AppText>
                ) : null}
                {s.key === 'matching' && status === 'active' && !done ? <ScanBeam /> : null}
                {s.key === 'measuring_after' && caughtUp && result?.state === 'DATED' ? <Lock /> : null}
              </View>
            </View>
          )
        })}
      </Card>
      {caughtUp && result && result.state !== 'DATED' ? (
        <AppText tone="textSecondary" accessibilityLiveRegion="polite">
          {result.state === 'SEVERAL'
            ? 'Several moments fit. Opening the result.'
            : "This one can't be dated. Opening the reason."}
        </AppText>
      ) : null}
      <Attribution />
    </View>
  )
}
