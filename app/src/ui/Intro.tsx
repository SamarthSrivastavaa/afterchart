/**
 * The opening (v3 §1): a thin price line draws across the screen, a glowing time cursor rides it
 * and locks onto one moment (soft pulse, light haptic), the line continues past it in the accent
 * ("the after"), then the wordmark and tagline fade in, hold, and the overlay fades away. About
 * 2 s on first launch; a shorter cut later (no tagline, no haptic). A tap skips with a quick fade;
 * reduced motion or a screen reader skips it entirely.
 *
 * The line is decoration, not data: it carries no numbers, and it locks on a mid-swing moment
 * with an after that moves both ways (no suggestion that afters rise).
 */
import { BlurMask, Canvas, Circle, Group, LinearGradient, Path, Rect, Skia, vec } from '@shopify/react-native-skia'
import * as Haptics from 'expo-haptics'
import * as SplashScreen from 'expo-splash-screen'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AccessibilityInfo, Pressable, View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { scheduleOnRN } from 'react-native-worklets'
import { color } from '../theme/tokens'
import { AppText } from './AppText'

/** Where the cursor locks, as a share of the width: a mid-swing moment, not an extreme. */
const LOCK = 0.5

/** A calm, deterministic price-like curve at t in [0, 1] (no trend). */
function curveY(t: number, y0: number, amp: number): number {
  'worklet'
  return y0 - amp * (0.6 * Math.sin(t * 6.3 + 0.9) + 0.25 * Math.sin(t * 15.7 + 0.4) + 0.12 * Math.sin(t * 29.3))
}

function linePath(width: number, y0: number, amp: number) {
  const b = Skia.PathBuilder.Make()
  const n = 120
  for (let i = 0; i <= n; i++) {
    const t = i / n
    if (i === 0) b.moveTo(0, curveY(t, y0, amp))
    else b.lineTo(t * width, curveY(t, y0, amp))
  }
  return b.build()
}

const tick = () => {
  Haptics.performAndroidHapticsAsync(Haptics.AndroidHaptics.Confirm).catch(() => undefined)
}

export function Intro({ short, onDone }: { short: boolean; onDone: () => void }) {
  const reduced = useReducedMotion()
  const insets = useSafeAreaInsets()
  const [size, setSize] = useState<{ w: number; h: number } | null>(null)
  const done = useRef(onDone)
  useEffect(() => {
    done.current = onDone
  }, [onDone])
  const finished = useRef(false)
  const finish = useCallback(() => {
    if (finished.current) return
    finished.current = true
    done.current()
  }, [])

  const draw = useSharedValue(0) // 0 → LOCK: the "before"; LOCK → 1: the after
  const pulse = useSharedValue(0)
  const words = useSharedValue(0)
  const caption = useSharedValue(0)
  const fade = useSharedValue(1)

  // Reduced motion or a screen reader: no intro at all (and the splash still hands over).
  useEffect(() => {
    if (reduced) {
      SplashScreen.hideAsync().catch(() => undefined)
      finish()
      return
    }
    AccessibilityInfo.isScreenReaderEnabled().then((on) => {
      if (on) {
        SplashScreen.hideAsync().catch(() => undefined)
        finish()
      }
    })
  }, [reduced, finish])

  const fadeOut = useCallback(
    (ms: number) => {
      fade.set(
        withTiming(0, { duration: ms }, (ok) => {
          if (ok) scheduleOnRN(finish)
        }),
      )
    },
    [fade, finish],
  )

  const start = useCallback(() => {
    // The native splash hides on the intro's first frame, so the line never plays behind it.
    SplashScreen.hideAsync().catch(() => undefined)
    const crisp = Easing.inOut(Easing.cubic)
    const tLock = short ? 380 : 820
    const tAfter = short ? 260 : 560
    const tWords = short ? 220 : 420
    const hold = short ? 120 : 460
    draw.set(
      withSequence(
        withTiming(LOCK, { duration: tLock, easing: crisp }, (ok) => {
          if (ok && !short) scheduleOnRN(tick)
        }),
        withDelay(short ? 40 : 120, withTiming(1, { duration: tAfter, easing: Easing.out(Easing.cubic) })),
      ),
    )
    pulse.set(withDelay(tLock, withSequence(withTiming(1, { duration: 160 }), withTiming(0.5, { duration: 300 }))))
    const wordsAt = tLock + (short ? 80 : 300)
    words.set(
      withDelay(
        wordsAt,
        withTiming(1, { duration: tWords }, (ok) => {
          if (ok)
            fade.set(
              withDelay(
                hold,
                withTiming(0, { duration: short ? 160 : 260 }, (f) => f && scheduleOnRN(finish)),
              ),
            )
        }),
      ),
    )
    if (!short) caption.set(withDelay(600, withTiming(1, { duration: 300 })))
  }, [short, draw, pulse, words, caption, fade, finish])

  const w = size?.w ?? 0
  const h = size?.h ?? 0
  const y0 = h * 0.44
  const amp = h * 0.05
  const path = useMemo(() => (w ? linePath(w, y0, amp) : null), [w, y0, amp])
  const lockY = curveY(LOCK, y0, amp)

  // Clip by x, so the line's tip sits exactly under the cursor and the after starts at the lock.
  const beforeClip = useDerivedValue(() => ({ x: 0, y: 0, width: Math.min(draw.value, LOCK) * w, height: h }))
  const afterClip = useDerivedValue(() => ({ x: LOCK * w, y: 0, width: Math.max(0, draw.value - LOCK) * w, height: h }))
  const cursorX = useDerivedValue(() => Math.min(draw.value, LOCK) * w)
  const cursorT = useDerivedValue(() => [{ translateX: cursorX.value }])
  const dotT = useDerivedValue(() => [
    { translateX: cursorX.value },
    { translateY: curveY(Math.min(draw.value, LOCK), y0, amp) },
  ])
  const ring = useDerivedValue(() => 6 + 18 * pulse.value)
  const ringOpacity = useDerivedValue(() => 0.25 + 0.5 * pulse.value)
  const railOpacity = useDerivedValue(() => 0.9 * (1 - words.value))
  const wordStyle = useAnimatedStyle(() => ({
    opacity: words.value,
    transform: [{ translateY: 8 * (1 - words.value) }],
  }))
  const captionStyle = useAnimatedStyle(() => ({ opacity: caption.value * (1 - words.value) }))
  const overlayStyle = useAnimatedStyle(() => ({ opacity: fade.value }))

  if (reduced) return null
  const peak = h ? Math.min(0.95, lockY / h) : 0.5
  return (
    <Animated.View style={[{ position: 'absolute', inset: 0, backgroundColor: color.bg }, overlayStyle]}>
      <Pressable
        onPress={() => fadeOut(150)}
        accessibilityRole="button"
        accessibilityLabel="Afterchart. Every chart has an after."
        accessibilityHint="Double-tap to skip"
        style={{ flex: 1 }}
        onLayout={(e) => {
          if (!size) setSize({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })
        }}
      >
        {path ? (
          <View style={{ flex: 1 }} onLayout={start}>
            <Canvas style={{ flex: 1 }}>
              <Group clip={beforeClip}>
                <Path
                  path={path}
                  style="stroke"
                  strokeWidth={2}
                  strokeJoin="round"
                  strokeCap="round"
                  color={color.textTertiary}
                />
              </Group>
              <Group clip={afterClip}>
                <Path
                  path={path}
                  style="stroke"
                  strokeWidth={2.5}
                  strokeJoin="round"
                  strokeCap="round"
                  color={color.accent}
                >
                  <BlurMask blur={5} style="solid" />
                </Path>
              </Group>
              <Group transform={cursorT} opacity={railOpacity}>
                <Rect x={-1} y={0} width={2} height={h}>
                  <LinearGradient
                    start={vec(0, 0)}
                    end={vec(0, h)}
                    positions={[0, peak, Math.min(1, peak + 0.12)]}
                    colors={[`${color.accent}00`, color.accent, `${color.accent}00`]}
                  />
                </Rect>
              </Group>
              <Group transform={dotT}>
                <Circle cx={0} cy={0} r={ring} color={color.accent} opacity={ringOpacity}>
                  <BlurMask blur={10} style="normal" />
                </Circle>
                <Circle cx={0} cy={0} r={4} color={color.accent} />
              </Group>
            </Canvas>
          </View>
        ) : null}
        <Animated.View
          style={[{ position: 'absolute', left: 0, right: 0, top: h * 0.62, alignItems: 'center', gap: 6 }, wordStyle]}
        >
          <AppText variant="largeTitle">Afterchart</AppText>
          {short ? null : (
            <AppText variant="body" tone="textSecondary">
              Every chart has an after.
            </AppText>
          )}
        </Animated.View>
        {short ? null : (
          <Animated.View
            style={[
              { position: 'absolute', bottom: insets.bottom + 24, left: 0, right: 0, alignItems: 'center' },
              captionStyle,
            ]}
          >
            <AppText variant="caption" tone="textTertiary">
              Tap to skip
            </AppText>
          </Animated.View>
        )}
      </Pressable>
    </Animated.View>
  )
}
