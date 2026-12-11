/**
 * The searched history of the pool, ending at NOW, with each listed window and THEN marked
 * (from timelineView()). The one animation of the Result screen: the window "locks in", its band
 * narrowing from the whole searched range to the window in 250 ms, ease-out. Skipped when the
 * system asks for reduced motion.
 */
import { useEffect, useState } from 'react'
import { View } from 'react-native'
import Animated, {
  Easing,
  useAnimatedProps,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Line, Rect } from 'react-native-svg'
import type { MarkKind, TimelineView } from '../logic/timeline'
import { color, motion, radius, space } from '../theme/tokens'
import { AppText } from './AppText'

const AnimatedRect = Animated.createAnimatedComponent(Rect)
const TRACK_H = 28
/** A window minutes wide on a weeks-long axis would be invisible: draw at least this wide. */
const MIN_MARK_W = 6
const FILL: Record<MarkKind, string> = { match: color.accent, weaker: color.several, incomplete: color.cantDate }

function LockedMark({
  x,
  w,
  fill,
  width,
  animate,
}: {
  x: number
  w: number
  fill: string
  width: number
  animate: boolean
}) {
  const t = useSharedValue(animate ? 0 : 1)
  useEffect(() => {
    if (animate) t.value = withTiming(1, { duration: motion.lock, easing: Easing.out(Easing.cubic) })
  }, [animate, t])
  const props = useAnimatedProps(() => ({
    x: x * t.value,
    width: width + (w - width) * t.value,
    opacity: 0.35 + 0.65 * t.value,
  }))
  return <AnimatedRect y={0} height={TRACK_H} rx={4} fill={fill} animatedProps={props} />
}

export function Timeline({ view }: { view: TimelineView }) {
  const [width, setWidth] = useState(0)
  const [labelW, setLabelW] = useState(0)
  const reduced = useReducedMotion()
  const place = (f: number) => f * width
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={view.description} style={{ gap: space.sm }}>
      <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: TRACK_H + 22 }}>
        {width > 0 ? (
          <Svg width={width} height={TRACK_H + 22}>
            <Rect
              x={0}
              y={0}
              width={width}
              height={TRACK_H}
              rx={radius.card / 2}
              fill={color.surface2}
              stroke={color.hairline}
              strokeWidth={1}
            />
            {view.marks.map((m, i) => {
              const w = Math.max(MIN_MARK_W, place(m.end) - place(m.start))
              const x = Math.min(width - w, place(m.start))
              return i === 0 && m.kind === 'match' && view.marks.length === 1 ? (
                <LockedMark key={i} x={x} w={w} fill={FILL[m.kind]} width={width} animate={!reduced} />
              ) : (
                <Rect key={i} x={x} y={0} width={w} height={TRACK_H} rx={4} fill={FILL[m.kind]} />
              )
            })}
            {view.then !== null ? (
              <Line
                x1={place(view.then)}
                x2={place(view.then)}
                y1={-2}
                y2={TRACK_H + 8}
                stroke={color.text}
                strokeWidth={2}
              />
            ) : null}
            <Line x1={width - 1} x2={width - 1} y1={0} y2={TRACK_H + 8} stroke={color.textSecondary} strokeWidth={2} />
          </Svg>
        ) : null}
        {width > 0 && view.then !== null ? (
          <AppText
            variant="label"
            onLayout={(e) => setLabelW(e.nativeEvent.layout.width)}
            style={{
              position: 'absolute',
              top: TRACK_H + 6,
              left: Math.min(Math.max(0, place(view.then) - labelW / 2), width - labelW),
            }}
          >
            THEN
          </AppText>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText variant="caption" tone="textTertiary">
          {view.fromLabel}
        </AppText>
        <AppText variant="label" tone="textSecondary">
          {view.toLabel.toUpperCase()}
        </AppText>
      </View>
    </View>
  )
}
