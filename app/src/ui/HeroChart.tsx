/**
 * The hero chart (v3 Result): the bundle's real price series, the dated window as a glowing band,
 * THEN and NOW markers, the largest LP withdrawal as a small marker, and finger scrubbing with a
 * crosshair and a tooltip of time and price. Range chips choose the span (logic/chart.ts). The
 * band "locks in" once (spring), skipped under reduced motion.
 */
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Line,
  Path,
  Rect,
  Skia,
  vec,
} from '@shopify/react-native-skia'
import { useEffect, useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { runOnJS, useDerivedValue, useReducedMotion, useSharedValue, withSpring } from 'react-native-reanimated'
import type { CheckResult } from '../api/types'
import { CHART_RANGES, chartModel, nearest, type ChartRange } from '../logic/chart'
import { dateTimeText, usd } from '../logic/format'
import { color, radius, space } from '../theme/tokens'
import { AppText } from './AppText'
import { phoneOffsetMinutes } from './time'

const H = 220
const PAD_TOP = 18

export function HeroChart({ result }: { result: CheckResult }) {
  const [range, setRange] = useState<ChartRange>('since')
  const [width, setWidth] = useState(0)
  const [scrub, setScrub] = useState<[number, number] | null>(null)
  const reduced = useReducedMotion()
  const m = useMemo(
    () => chartModel(result, range) ?? (range !== 'all' ? chartModel(result, 'all') : null),
    [result, range],
  )
  const lock = useSharedValue(reduced ? 1 : 0)

  useEffect(() => {
    if (!reduced) lock.set(withSpring(1, { damping: 14, stiffness: 120 }))
  }, [reduced, lock])

  const geo = useMemo(() => {
    if (!m || width === 0) return null
    const x = (t: number) => ((t - m.from) / (m.to - m.from || 1)) * width
    const y = (p: number) => PAD_TOP + (1 - (p - m.lo) / (m.hi - m.lo || 1)) * (H - PAD_TOP - 8)
    const line = Skia.PathBuilder.Make()
    m.points.forEach(([t, p], i) => (i === 0 ? line.moveTo(x(t), y(p)) : line.lineTo(x(t), y(p))))
    const linePath = line.build()
    const area = Skia.PathBuilder.Make()
    m.points.forEach(([t, p], i) => (i === 0 ? area.moveTo(x(t), y(p)) : area.lineTo(x(t), y(p))))
    area
      .lineTo(x(m.points.at(-1)![0]), H)
      .lineTo(x(m.points[0]![0]), H)
      .close()
    const bandX = x(m.window.start)
    const bandW = Math.max(6, x(m.window.end + 60) - bandX)
    return { x, y, linePath, areaPath: area.build(), bandX, bandW }
  }, [m, width])

  const bandWidth = useDerivedValue(() => (geo ? width + (geo.bandW - width) * lock.value : 0))
  const bandX = useDerivedValue(() => (geo ? geo.bandX * lock.value : 0))

  const pan = Gesture.Pan()
    .minDistance(0)
    // Worklets pass only the touch position to JS (never the Skia objects).
    .onBegin((e) => {
      runOnJS(pick)(e.x)
    })
    .onUpdate((e) => {
      runOnJS(pick)(e.x)
    })
    .onFinalize(() => runOnJS(setScrub)(null))

  function pick(px: number) {
    if (!m) return
    const t = m.from + (Math.max(0, Math.min(width, px)) / (width || 1)) * (m.to - m.from)
    setScrub(nearest(m.points, t))
  }

  if (!m) return null
  const offset = phoneOffsetMinutes
  return (
    <View style={{ gap: space.md }}>
      <View style={{ height: 40, justifyContent: 'center' }} accessibilityLiveRegion="polite">
        {scrub ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <AppText variant="stat">{usd(scrub[1])}</AppText>
            <AppText variant="caption" tone="textSecondary">
              {dateTimeText(scrub[0] * 1000, 0)}
            </AppText>
          </View>
        ) : (
          <AppText variant="caption" tone="textTertiary">
            Touch and drag the chart to read any moment. Closes from CoinGecko.
          </AppText>
        )}
      </View>
      <GestureDetector gesture={pan}>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: H }}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Price chart. The dated window is highlighted. ${m.then ? `THEN ${usd(m.then.price)}.` : ''} ${m.now ? `NOW ${usd(m.now.price)}.` : ''}`}
        >
          {geo ? (
            <Canvas style={{ width, height: H }}>
              <Path path={geo.areaPath}>
                <LinearGradient
                  start={vec(0, 0)}
                  end={vec(0, H)}
                  colors={['rgba(60,242,201,0.22)', 'rgba(60,242,201,0)']}
                />
              </Path>
              <Path path={geo.linePath} style="stroke" strokeWidth={2} color={color.text} strokeJoin="round" />
              {/* the dated window: a glowing band that locks in */}
              <Group>
                <Rect x={bandX} y={0} width={bandWidth} height={H} color="rgba(60,242,201,0.14)" />
                <Rect x={bandX} y={0} width={bandWidth} height={H} color={color.accent} opacity={0.35}>
                  <BlurMask blur={12} style="outer" />
                </Rect>
              </Group>
              {m.then ? (
                <Group>
                  <Circle cx={geo.x(m.then.t)} cy={geo.y(m.then.price)} r={9} color={color.accent} opacity={0.35}>
                    <BlurMask blur={8} style="normal" />
                  </Circle>
                  <Circle cx={geo.x(m.then.t)} cy={geo.y(m.then.price)} r={4.5} color={color.accent} />
                </Group>
              ) : null}
              {m.now ? <Circle cx={geo.x(m.now.t)} cy={geo.y(m.now.price)} r={4.5} color={color.text} /> : null}
              {m.liquidity ? (
                <Rect x={geo.x(m.liquidity.t) - 1} y={H - 14} width={2} height={14} color={color.several} />
              ) : null}
              {scrub ? (
                <Group>
                  <Line
                    p1={vec(geo.x(scrub[0]), 0)}
                    p2={vec(geo.x(scrub[0]), H)}
                    color={color.textSecondary}
                    strokeWidth={1}
                  />
                  <Circle cx={geo.x(scrub[0])} cy={geo.y(scrub[1])} r={5} color={color.text} />
                </Group>
              ) : null}
            </Canvas>
          ) : null}
        </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <AppText variant="caption" tone="textTertiary">
          {dateTimeText(m.from * 1000, 0).replace(/ UTC$/, '')}
        </AppText>
        <AppText variant="label" tone="textSecondary">
          {m.now ? 'NOW' : ''}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityRole="tablist">
        {CHART_RANGES.map((r) => {
          const on = r.key === range
          return (
            <Pressable
              key={r.key}
              onPress={() => setRange(r.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              style={{
                flex: 1,
                minHeight: 40,
                borderRadius: radius.chip,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? color.surface3 : 'transparent',
              }}
            >
              <AppText variant="caption" tone={on ? 'text' : 'textSecondary'}>
                {r.label}
              </AppText>
            </Pressable>
          )
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        <Legend dot={color.accent} label="Dated window and THEN" />
        <Legend dot={color.text} label="NOW" />
        {m.liquidity ? (
          <Legend
            dot={color.several}
            label={`Largest LP withdrawal (${dateTimeText(m.liquidity.t * 1000, offset).split(' · ')[0]})`}
          />
        ) : null}
      </View>
    </View>
  )
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
      <AppText variant="caption" tone="textTertiary">
        {label}
      </AppText>
    </View>
  )
}
