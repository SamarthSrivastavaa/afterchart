/**
 * The hero chart (v3 Result): the bundle's real price series, each point a close at the time it
 * closed; the dated window as a band that locks in once (280 ms, no overshoot); THEN and NOW
 * markers; the largest LP withdrawal as a small marker; and scrubbing with a crosshair and a
 * reading of time and price. Range chips choose the span; a chip without data is disabled. The pen
 * lifts across gaps in the record. Horizontal drags scrub; vertical drags scroll the screen.
 */
import {
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  LinearGradient,
  Line,
  Path,
  Rect,
  Skia,
  vec,
} from '@shopify/react-native-skia'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { AccessibilityInfo, Pressable, View } from 'react-native'
import { Gesture, GestureDetector } from 'react-native-gesture-handler'
import { Easing, useDerivedValue, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated'
import { scheduleOnRN } from 'react-native-worklets'
import type { CheckResult } from '../api/types'
import { availableRanges, breaks, CHART_RANGES, chartModel, type ChartRange } from '../logic/chart'
import { spokenUsd, usd } from '../logic/format'
import { utcShort } from '../logic/verdict'
import { color, motion, radius, space } from '../theme/tokens'
import { AppText } from './AppText'

const H = 220
const PAD_TOP = 18

export function HeroChart({ result }: { result: CheckResult }) {
  const ranges = useMemo(() => availableRanges(result), [result])
  const [range, setRange] = useState<ChartRange>(ranges.includes('since') ? 'since' : (ranges[0] ?? 'all'))
  const [width, setWidth] = useState(0)
  const [scrub, setScrub] = useState<number | null>(null) // index into m.points
  const reduced = useReducedMotion()
  const m = useMemo(() => chartModel(result, range), [result, range])
  const lock = useSharedValue(reduced ? 1 : 0)
  const [nowMs] = useState(() => Date.now())

  useEffect(() => {
    if (!reduced) lock.set(withTiming(1, { duration: motion.lock - 40, easing: Easing.out(Easing.cubic) }))
  }, [reduced, lock])

  const geo = useMemo(() => {
    if (!m || width === 0) return null
    const x = (t: number) => ((t - m.from) / (m.to - m.from || 1)) * width
    const y = (p: number) => PAD_TOP + (1 - (p - m.lo) / (m.hi - m.lo || 1)) * (H - PAD_TOP - 8)
    const lift = breaks(m.points)
    const line = Skia.PathBuilder.Make()
    m.points.forEach(([t, p], i) => (i === 0 || lift.has(i) ? line.moveTo(x(t), y(p)) : line.lineTo(x(t), y(p))))
    const area = Skia.PathBuilder.Make()
    m.points.forEach(([t, p], i) => (i === 0 ? area.moveTo(x(t), y(p)) : area.lineTo(x(t), y(p))))
    area
      .lineTo(x(m.points.at(-1)![0]), H)
      .lineTo(x(m.points[0]![0]), H)
      .close()
    // The band covers the window's minutes, which close from start + 60 s to end + 60 s.
    const bandX = x(m.window.start)
    const bandW = Math.max(6, x(m.window.end + 60) - bandX)
    return { x, y, linePath: line.build(), areaPath: area.build(), bandX, bandW }
  }, [m, width])

  // Plain numbers for the worklets (never the Skia objects).
  const bandX0 = geo?.bandX ?? 0
  const bandW0 = geo?.bandW ?? 0
  const bandWidth = useDerivedValue(() => Math.max(0, width + (bandW0 - width) * lock.value))
  const bandX = useDerivedValue(() => bandX0 * lock.value)

  const last = useSharedValue(-1) // the last scrubbed index, so JS updates only when it changes
  const pick = useCallback(
    (px: number) => {
      if (!m || !width) return
      const t = m.from + (Math.max(0, Math.min(width, px)) / width) * (m.to - m.from)
      let best = 0
      m.points.forEach(([pt], i) => {
        if (Math.abs(pt - t) < Math.abs(m.points[best]![0] - t)) best = i
      })
      if (best !== last.get()) {
        last.set(best)
        setScrub(best)
      }
    },
    [m, width, last],
  )
  const release = useCallback(() => {
    const i = last.get()
    const p = m && i >= 0 ? m.points[i] : undefined
    if (p) AccessibilityInfo.announceForAccessibility(`${spokenUsd(usd(p[1]))} at ${utcShort(p[0] * 1000, nowMs)}`)
    last.set(-1)
    setScrub(null)
  }, [m, nowMs, last])
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .activeOffsetX([-8, 8])
        .failOffsetY([-8, 8])
        .onStart((e) => scheduleOnRN(pick, e.x))
        .onUpdate((e) => scheduleOnRN(pick, e.x))
        .onFinalize(() => scheduleOnRN(release)),
    [pick, release],
  )

  if (!m) return null
  const sp = scrub !== null ? m.points[scrub] : null
  return (
    <View style={{ gap: space.md }}>
      <View style={{ minHeight: 40, justifyContent: 'center' }}>
        {sp ? (
          <View
            style={{
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'baseline',
              gap: space.md,
              flexWrap: 'wrap',
            }}
          >
            <AppText variant="stat">{usd(sp[1])}</AppText>
            <AppText variant="caption" tone="textSecondary" figures style={{ flexShrink: 1 }}>
              {`Close at ${utcShort(sp[0] * 1000, nowMs)}`}
            </AppText>
          </View>
        ) : (
          <AppText variant="caption" tone="textTertiary">
            Drag across the chart to read any close. Data: CoinGecko.
          </AppText>
        )}
      </View>
      <GestureDetector gesture={pan}>
        <View
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
          style={{ height: H }}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Price chart, ${CHART_RANGES.find((r) => r.key === range)?.label}. The dated window is highlighted.${m.then ? ` THEN ${spokenUsd(usd(m.then.price))}.` : ''}${m.now ? ` NOW ${spokenUsd(usd(m.now.price))}.` : ''}`}
        >
          {geo ? (
            <Canvas style={{ width, height: H }}>
              {[0.25, 0.5, 0.75].map((f) => (
                <Line key={f} p1={vec(0, H * f)} p2={vec(width, H * f)} color={color.hairline} strokeWidth={1}>
                  <DashPathEffect intervals={[4, 6]} />
                </Line>
              ))}
              <Path path={geo.areaPath}>
                <LinearGradient
                  start={vec(0, 0)}
                  end={vec(0, H)}
                  colors={['rgba(203,251,69,0.22)', 'rgba(203,251,69,0)']}
                />
              </Path>
              <Path
                path={geo.linePath}
                style="stroke"
                strokeWidth={2}
                color={color.accent}
                strokeJoin="round"
                strokeCap="round"
              />
              <Rect x={bandX} y={0} width={bandWidth} height={H} color="rgba(255,255,255,0.07)" />
              <Rect x={bandX} y={0} width={1} height={H} color={color.accent} opacity={0.6} />
              {m.then ? (
                <Group>
                  <Circle cx={geo.x(m.then.t)} cy={geo.y(m.then.price)} r={9} color="rgba(203,251,69,0.25)" />
                  <Circle cx={geo.x(m.then.t)} cy={geo.y(m.then.price)} r={5} color={color.accent} />
                </Group>
              ) : null}
              {m.now ? <Circle cx={geo.x(m.now.t)} cy={geo.y(m.now.price)} r={5} color={color.text} /> : null}
              {m.liquidity ? (
                <Rect x={geo.x(m.liquidity.t) - 1} y={H - 14} width={2} height={14} color={color.several} />
              ) : null}
              {sp ? (
                <Group>
                  <Line
                    p1={vec(geo.x(sp[0]), 0)}
                    p2={vec(geo.x(sp[0]), H)}
                    color={color.textSecondary}
                    strokeWidth={1}
                  />
                  <Circle cx={geo.x(sp[0])} cy={geo.y(sp[1])} r={5} color={color.text} />
                </Group>
              ) : null}
            </Canvas>
          ) : null}
        </View>
      </GestureDetector>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
        <AppText variant="caption" tone="textTertiary" figures style={{ flexShrink: 1 }}>
          {utcShort(m.from * 1000, nowMs)}
        </AppText>
        <AppText variant="caption" tone="textTertiary" figures>
          {m.now ? 'NOW' : utcShort(m.to * 1000, nowMs)}
        </AppText>
      </View>
      <View
        style={{ flexDirection: 'row', gap: 2, padding: 3, borderRadius: radius.pill, backgroundColor: color.surface2 }}
        accessibilityRole="tablist"
      >
        {CHART_RANGES.map((r) => {
          const on = r.key === range
          const has = ranges.includes(r.key)
          return (
            <Pressable
              key={r.key}
              onPress={() => has && setRange(r.key)}
              disabled={!has}
              accessibilityRole="tab"
              accessibilityState={{ selected: on, disabled: !has }}
              accessibilityHint={has ? undefined : 'Not enough data for this range'}
              style={{
                flex: 1,
                minHeight: 38,
                paddingHorizontal: space.xs,
                borderRadius: radius.pill,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: on ? color.accent : 'transparent',
                opacity: has ? 1 : 0.4,
              }}
            >
              <AppText
                variant="caption"
                tone={on ? 'onAccent' : 'textSecondary'}
                numberOfLines={1}
                adjustsFontSizeToFit
                style={on ? { fontFamily: 'Inter-SemiBold' } : null}
              >
                {r.label}
              </AppText>
            </Pressable>
          )
        })}
      </View>
      <View style={{ flexDirection: 'row', gap: space.lg, flexWrap: 'wrap' }}>
        <Legend dot={color.accent} label="Dated window and THEN" />
        {m.now ? <Legend dot={color.text} label="NOW" /> : null}
        {m.liquidity ? (
          <Legend
            dot={color.several}
            label={`${m.liquidity.partial ? 'Largest LP withdrawal read' : 'Largest LP withdrawal'}, ${utcShort(m.liquidity.t * 1000, nowMs)}`}
          />
        ) : null}
      </View>
    </View>
  )
}

function Legend({ dot, label }: { dot: string; label: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.xs, flexShrink: 1 }}>
      <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot }} />
      <AppText variant="caption" tone="textTertiary" style={{ flexShrink: 1 }}>
        {label}
      </AppText>
    </View>
  )
}
