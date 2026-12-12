/**
 * The opening (v3 §1): a thin price line draws across the screen, a glowing time cursor sweeps
 * along it and locks onto one moment (soft pulse, light haptic), the line continues past it in
 * the accent ("the after"), then the wordmark and tagline fade in. About 2 s on first launch,
 * 0.8 s later; a tap skips it; reduced motion skips it entirely.
 *
 * The line is decoration, not data: it carries no numbers.
 */
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, Rect, Skia, vec } from '@shopify/react-native-skia'
import * as Haptics from 'expo-haptics'
import { useEffect, useMemo } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { color, motion } from '../theme/tokens'
import { AppText } from './AppText'

/** Where the cursor locks, as a share of the width. */
const LOCK = 0.56

/** A calm, deterministic price-like curve (sums of sines) at t in [0, 1]. */
const curveY = (t: number, y0: number, amp: number) =>
  y0 - amp * (0.55 * Math.sin(t * 7.1 + 0.6) + 0.3 * Math.sin(t * 17.3 + 1.2) + 0.15 * Math.sin(t * 31.7) - 0.9 * t)

function linePath(width: number, y0: number, amp: number) {
  const b = Skia.PathBuilder.Make()
  const n = 96
  for (let i = 0; i <= n; i++) {
    const t = i / n
    if (i === 0) b.moveTo(0, curveY(t, y0, amp))
    else b.lineTo(t * width, curveY(t, y0, amp))
  }
  return b.build()
}

export function Intro({ short, onDone }: { short: boolean; onDone: () => void }) {
  const { width, height } = useWindowDimensions()
  const reduced = useReducedMotion()
  const y0 = height * 0.46
  const path = useMemo(() => linePath(width, y0, height * 0.06), [width, y0, height])
  const lockY = curveY(LOCK, y0, height * 0.06)

  const scale = short ? motion.introShort / motion.intro : 1
  const draw = useSharedValue(0) // 0 → LOCK: the "before"; LOCK → 1: the after
  const pulse = useSharedValue(0)
  const words = useSharedValue(0)

  useEffect(() => {
    if (reduced) {
      onDone()
      return
    }
    const ease = Easing.out(Easing.cubic)
    draw.value = withSequence(
      withTiming(LOCK, { duration: 760 * scale, easing: ease }, (ok) => {
        if (ok) runOnJS(Haptics.impactAsync)(Haptics.ImpactFeedbackStyle.Light)
      }),
      withDelay(140 * scale, withTiming(1, { duration: 520 * scale, easing: ease })),
    )
    pulse.value = withDelay(760 * scale, withSequence(withTiming(1, { duration: 180 * scale }), withTiming(0.55, { duration: 320 * scale })))
    words.value = withDelay(
      1180 * scale,
      withTiming(1, { duration: 420 * scale }, (ok) => {
        if (ok) runOnJS(onDone)()
      }),
    )
  }, [reduced, scale, draw, pulse, words, onDone])

  const before = useDerivedValue(() => Math.min(draw.value, LOCK))
  const after = useDerivedValue(() => Math.max(draw.value, LOCK))
  const cursorX = useDerivedValue(() => Math.min(draw.value, LOCK) * width)
  const cursorT = useDerivedValue(() => [{ translateX: cursorX.value }])
  const ring = useDerivedValue(() => 6 + 18 * pulse.value)
  const ringOpacity = useDerivedValue(() => 0.25 + 0.5 * pulse.value)
  const wordStyle = useAnimatedStyle(() => ({ opacity: words.value, transform: [{ translateY: 8 * (1 - words.value) }] }))

  if (reduced) return null
  return (
    <Pressable onPress={onDone} accessibilityRole="button" accessibilityLabel="Skip the intro" style={{ position: 'absolute', inset: 0, backgroundColor: color.bg }}>
      <Canvas style={{ flex: 1 }}>
        {/* the before: a quiet grey line */}
        <Path path={path} style="stroke" strokeWidth={2} color={color.textTertiary} start={0} end={before} />
        {/* the after: the accent, glowing */}
        <Group>
          <Path path={path} style="stroke" strokeWidth={2.5} start={LOCK} end={after} color={color.accent}>
            <BlurMask blur={6} style="solid" />
          </Path>
        </Group>
        {/* the time cursor */}
        <Group transform={cursorT}>
          <Rect x={-1} y={0} width={2} height={height} opacity={0.9}>
            <LinearGradient start={vec(0, 0)} end={vec(0, height)} colors={['transparent', color.accent, 'transparent']} />
          </Rect>
          <Circle cx={0} cy={lockY} r={ring} color={color.accent} opacity={ringOpacity}>
            <BlurMask blur={10} style="normal" />
          </Circle>
          <Circle cx={0} cy={lockY} r={4} color={color.accent} />
        </Group>
      </Canvas>
      <Animated.View style={[{ position: 'absolute', left: 0, right: 0, top: height * 0.62, alignItems: 'center', gap: 6 }, wordStyle]}>
        <AppText variant="largeTitle">Afterchart</AppText>
        <AppText variant="body" tone="textSecondary">
          Every chart has an after.
        </AppText>
      </Animated.View>
      <View style={{ position: 'absolute', bottom: 40, left: 0, right: 0, alignItems: 'center' }}>
        <AppText variant="caption" tone="textTertiary">
          Tap to skip
        </AppText>
      </View>
    </Pressable>
  )
}
