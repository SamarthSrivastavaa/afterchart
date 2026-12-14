/**
 * Checking (v3 §5, the signature moment), driven only by real stages:
 * - the screenshot at the top, with the regions the server read lit on it;
 * - the pools found, counted down from real numbers;
 * - a skeleton chart with a scanning beam while history is really being matched;
 * - on a DATED result, the real window band locking (spring, glow, haptic) and the after line
 *   drawn from the real series to NOW.
 * If the server finishes fast, the remaining stages play quickly but in order; steps a result did
 * not need say so; a decline moves calmly to its reason. Nothing is timed to look busy.
 * Keyed on the run by its parents, so every run starts from its own first stage.
 */
import * as Haptics from 'expo-haptics'
import { LinearGradient } from 'expo-linear-gradient'
import { Spinner } from 'heroui-native'
import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Image, Platform, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Circle, Line, Path } from 'react-native-svg'
import type { CheckResult } from '../api/types'
import { funnel, funnelText } from '../logic/funnel'
import { lockGeometry } from '../logic/lockChart'
import { STEPS, type CheckState } from '../logic/progress'
import { color, hairline, radius, space } from '../theme/tokens'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'
import { ErrorNotice } from './ErrorNotice'
import { sameAspect, useImageSize } from './useImageSize'

/** Shortest time each stage stays lit when the server is faster than the eye (ordering, not pretending). */
const DWELL_MS = 280
const ORDER = STEPS.map((s) => s.key)
const CHART_H = 72
const AnimatedPath = Animated.createAnimatedComponent(Path)

function targetIndex(s: CheckState): number {
  if (s.phase === 'uploading') return 0
  if (s.phase === 'checking') return ORDER.indexOf(s.stage ?? 'reading')
  if (s.phase === 'done') return ORDER.indexOf(s.reached)
  return 0
}

/** The lock's haptic: a confirmation, also under Reduce Motion (a haptic is not motion). */
function lockHaptic() {
  if (Platform.OS === 'ios') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined)
  else Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => undefined)
}

function Thumbnail({ state, lit }: { state: CheckState; lit: boolean }) {
  const [box, setBox] = useState<{ w: number; h: number } | null>(null)
  const file = 'file' in state ? state.file : undefined
  const detail = 'detail' in state ? state.detail : undefined
  const shown = useImageSize(file ? { uri: file.uri } : null)
  if (!file) return null
  const img = detail?.image
  // Boxes are in the server's raw pixels; if the phone shows the image rotated, leave them out.
  const fits = !!img && !!shown && sameAspect(img, shown)
  const scale = box && img && fits ? Math.min(box.w / img.width, box.h / img.height) : 0
  const dx = box && img ? (box.w - img.width * scale) / 2 : 0
  const dy = box && img ? (box.h - img.height * scale) / 2 : 0
  const regions = scale ? (detail?.regions ?? []) : []
  return (
    <View
      onLayout={(e) => setBox({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}
      style={{
        height: 220,
        borderRadius: radius.card,
        overflow: 'hidden',
        backgroundColor: color.surface1,
        borderWidth: hairline,
        borderColor: color.hairline,
      }}
      accessible
      accessibilityRole="image"
      accessibilityLabel={
        lit && regions.length
          ? `Your screenshot, with the ${regions.length} regions that were read highlighted`
          : 'Your screenshot'
      }
    >
      <Image source={{ uri: file.uri }} resizeMode="contain" style={{ width: '100%', height: '100%', opacity: 0.85 }} />
      {lit
        ? regions.map((r, i) => (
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
                backgroundColor: 'rgba(203,251,69,0.10)',
              }}
            />
          ))
        : null}
    </View>
  )
}

function ChartFrame({ children, onWidth }: { children: React.ReactNode; onWidth: (w: number) => void }) {
  return (
    <View
      onLayout={(e) => onWidth(e.nativeEvent.layout.width)}
      style={{
        height: CHART_H,
        marginTop: space.sm,
        borderRadius: radius.chip,
        overflow: 'hidden',
        backgroundColor: color.surface2,
      }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {children}
    </View>
  )
}

/** A skeleton chart (grid only, no line: nothing is known yet) with a beam scanning across it while matching runs. */
function ScanChart() {
  const reduced = useReducedMotion()
  const [w, setW] = useState(0)
  const x = useSharedValue(0)
  useEffect(() => {
    if (!reduced && w > 0)
      x.set(withRepeat(withTiming(1, { duration: 1400, easing: Easing.inOut(Easing.quad) }), -1, false))
  }, [reduced, w, x])
  const beam = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * w - 24 }] }))
  return (
    <ChartFrame onWidth={setW}>
      <Svg width="100%" height={CHART_H}>
        {[0.25, 0.5, 0.75].map((f) => (
          <Line
            key={f}
            x1={12}
            x2={Math.max(12, w - 12)}
            y1={CHART_H * f}
            y2={CHART_H * f}
            stroke={color.surface3}
            strokeWidth={1}
            strokeDasharray={f === 0.5 ? undefined : '3 5'}
          />
        ))}
      </Svg>
      {reduced ? null : (
        <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, width: 48 }, beam]}>
          <LinearGradient
            colors={['rgba(203,251,69,0)', 'rgba(203,251,69,0.35)', 'rgba(203,251,69,0)']}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={{ flex: 1 }}
          />
        </Animated.View>
      )}
    </ChartFrame>
  )
}

/** The window locking on a DATED result: the real band springs in with a glow, then the after line draws to NOW. */
function LockChart({ result }: { result: CheckResult }) {
  const reduced = useReducedMotion()
  const [w, setW] = useState(0)
  const g = lockGeometry(result, w, CHART_H)
  const band = useSharedValue(reduced ? 1 : 0.4)
  const draw = useSharedValue(reduced ? 1 : 0)
  const len = g?.afterLength ?? 0
  const ready = g !== null
  useEffect(() => {
    if (!ready) return
    lockHaptic()
    if (reduced) return
    band.set(withSequence(withSpring(1.12, { damping: 9, stiffness: 200 }), withSpring(1, { damping: 14 })))
    draw.set(withDelay(220, withTiming(1, { duration: 520, easing: Easing.out(Easing.cubic) })))
  }, [ready, reduced, band, draw])
  const bandStyle = useAnimatedStyle(() => ({ transform: [{ scaleX: band.value }], opacity: Math.min(1, band.value) }))
  const lineProps = useAnimatedProps(() => ({ strokeDashoffset: len * (1 - draw.value) }))
  const dot = useAnimatedStyle(() => ({ opacity: draw.value >= 0.99 ? 1 : 0 }))
  return (
    <ChartFrame onWidth={setW}>
      {g ? (
        <>
          <Animated.View
            style={[
              { position: 'absolute', top: 0, bottom: 0, left: g.band.x - 10, width: g.band.width + 20 },
              bandStyle,
            ]}
          >
            {/* The glow: the band's colour fading out on both sides. */}
            <LinearGradient
              colors={['rgba(203,251,69,0)', 'rgba(203,251,69,0.28)', 'rgba(203,251,69,0)']}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 0 }}
              style={{ flex: 1 }}
            />
            <View
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 10,
                width: g.band.width,
                backgroundColor: 'rgba(203,251,69,0.22)',
                borderLeftWidth: 1,
                borderRightWidth: 1,
                borderColor: color.accent,
              }}
            />
          </Animated.View>
          <Svg width={w} height={CHART_H} style={{ position: 'absolute' }}>
            <Path d={g.before} stroke={color.textTertiary} strokeWidth={1.5} fill="none" strokeLinejoin="round" />
            <AnimatedPath
              d={g.after}
              stroke={color.accent}
              strokeWidth={2}
              fill="none"
              strokeLinejoin="round"
              strokeLinecap="round"
              strokeDasharray={`${len} ${len}`}
              animatedProps={lineProps}
            />
          </Svg>
          <Animated.View style={[{ position: 'absolute', left: 0, top: 0 }, dot]}>
            <Svg width={w} height={CHART_H}>
              <Circle cx={g.end.x - 3} cy={g.end.y} r={3.5} fill={color.accent} />
            </Svg>
          </Animated.View>
        </>
      ) : (
        <LinearGradient
          colors={[color.accent, color.accentDeep]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={{ position: 'absolute', left: 12, right: 12, top: CHART_H / 2 - 5, height: 10, borderRadius: 5 }}
        />
      )}
    </ChartFrame>
  )
}

type Status = 'done' | 'active' | 'pending' | 'skipped'

/** Screen readers hear each step once as it is reached, and the outcome once caught up. */
function Announce({ text }: { text: string }) {
  useEffect(() => {
    AccessibilityInfo.announceForAccessibility(text)
  }, [text])
  return null
}

export function CheckingView({
  state,
  onRetry,
  onHome,
  onFinished,
  replay = false,
}: {
  state: CheckState
  /** A saved result: play its stages from the first one, in order (onboarding's "Try a sample"). */
  replay?: boolean
  onRetry?: () => void
  onHome?: () => void
  /** Called once the stages have played out after a result arrived. */
  onFinished?: (r: CheckResult) => void
}) {
  const reduced = useReducedMotion()
  const target = targetIndex(state)
  const [shown, setShown] = useState(replay ? 0 : target)
  const finished = useRef(false)
  // The latest callback, without restarting the finishing timer when a parent re-renders.
  const finish = useRef(onFinished)
  useEffect(() => {
    finish.current = onFinished
  }, [onFinished])

  // Advance one stage at a time towards the server's stage, each lit at least DWELL_MS.
  useEffect(() => {
    if (shown >= target) return
    const t = setTimeout(() => setShown((n) => Math.min(target, n + 1)), reduced ? 0 : DWELL_MS)
    return () => clearTimeout(t)
  }, [shown, target, reduced])

  const done = state.phase === 'done'
  const caughtUp = done && shown >= target
  const result = state.phase === 'done' ? state.result : null
  useEffect(() => {
    if (!caughtUp || finished.current || !result) return
    const t = setTimeout(
      () => {
        finished.current = true
        finish.current?.(result)
      },
      reduced ? 400 : result.state === 'DATED' ? 1500 : 700,
    )
    return () => clearTimeout(t)
  }, [caughtUp, result, reduced])

  if (state.phase === 'error')
    return <ErrorNotice error={state.error} retryText={state.retryText} onRetry={onRetry} onHome={onHome} />
  const detail = 'detail' in state ? state.detail : undefined
  const steps = funnel(detail, caughtUp ? result : null)
  const readCount = (detail?.regions ?? []).filter((r) => r.field !== 'pair').length
  const cached = !!result?.cached

  const statusOf = (i: number): Status =>
    caughtUp ? (i <= shown ? 'done' : 'skipped') : i < shown ? 'done' : i === shown ? 'active' : 'pending'

  /** The step's line: present tense while it runs, past tense once done, why when it was not needed. */
  const line = (key: (typeof ORDER)[number], i: number, s: Status): string | null => {
    if (s === 'pending') return null
    if (s === 'skipped') return cached ? 'Not needed: checked before' : 'Not needed for this result'
    const past = s === 'done'
    if (key === 'upload') return state.phase === 'uploading' ? `${Math.round(state.fraction * 100)}%` : 'Sent unchanged'
    if (key === 'reading') {
      if (past && cached) return 'Checked before: opening the saved result'
      if (past) return readCount ? `${readCount} number${readCount === 1 ? '' : 's'} read` : 'Read'
      return 'Reading the price and the changes'
    }
    if (key === 'finding_pool') return steps.length ? funnelText(steps) : 'Looking up pools with this ticker'
    if (key === 'matching') return past ? 'History checked minute by minute' : "Searching CoinGecko's record"
    if (past) return result?.state === 'DATED' ? 'Window locked' : 'Measured'
    return 'Measuring what came after'
  }

  const activeIdx = caughtUp ? shown : Math.min(shown, ORDER.length - 1)
  const announce = caughtUp
    ? result?.state === 'DATED'
      ? 'Window locked. Opening the result.'
      : result?.state === 'SEVERAL'
        ? 'Several moments fit. Opening the result.'
        : "This one can't be dated. Opening the reason."
    : `${STEPS[activeIdx]!.label}. ${line(ORDER[activeIdx]!, activeIdx, 'active') ?? ''}`

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="largeTitle" accessibilityRole="header">
          Checking
        </AppText>
        <AppText tone="textSecondary">Each step lights up as the server reaches it.</AppText>
      </View>
      <Thumbnail state={state} lit={shown >= ORDER.indexOf('finding_pool')} />
      <Card style={{ gap: space.lg }}>
        {STEPS.map((s, i) => {
          const status = statusOf(i)
          const text = line(s.key, i, status)
          const said = { done: 'done', active: 'in progress', pending: 'not started', skipped: 'not needed' }[status]
          return (
            <View
              key={s.key}
              accessible
              accessibilityLabel={`${s.label}: ${said}${text ? `. ${text}` : ''}`}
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
                      borderStyle: status === 'skipped' ? 'dashed' : 'solid',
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
                <AppText variant="title" tone={status === 'pending' || status === 'skipped' ? 'textTertiary' : 'text'}>
                  {s.label}
                </AppText>
                {text ? (
                  <AppText variant="caption" tone={status === 'skipped' ? 'textTertiary' : 'textSecondary'} figures>
                    {text}
                  </AppText>
                ) : null}
                {s.key === 'matching' && status === 'active' && !done ? <ScanChart /> : null}
                {s.key === 'measuring_after' && caughtUp && result?.state === 'DATED' ? (
                  <LockChart result={result} />
                ) : null}
              </View>
            </View>
          )
        })}
      </Card>
      {caughtUp ? <AppText tone="textSecondary">{announce}</AppText> : null}
      <Announce text={announce} />
      <Attribution />
    </View>
  )
}
