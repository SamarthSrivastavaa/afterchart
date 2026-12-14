/**
 * The Result screen (v4, UI polish Dec 14), laid out like a trading app's asset screen:
 * - a centred hero: the state chip, the dated time in large figures, the local time, how long ago;
 * - the route's round actions (How we know, Receipt, Share), passed in as `actions`;
 * - DATED: the hero chart of the real series, THEN / NOW / since as one stat strip, AFTER as
 *   rows with rise/fall icons, and liquidity in one line with Details;
 * - SEVERAL MOMENTS: the windows on one time axis, then as rows;
 * - CAN'T DATE: what the record shows and what to try.
 * Every word and number comes from the result (logic/verdict, logic/result); nothing new is said.
 */
import Ionicons from '@expo/vector-icons/Ionicons'
import { LinearGradient } from 'expo-linear-gradient'
import { useEffect, useState, type ReactNode } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
import Svg, { Line, Rect } from 'react-native-svg'
import type { CheckResult } from '../api/types'
import { signedChange } from '../logic/change'
import { pct, spokenUsd, usd, type OffsetSource } from '../logic/format'
import { afterCard, liquidityRow, liquiditySummary, resultView } from '../logic/result'
import { chartModel } from '../logic/chart'
import { utcShort, verdict } from '../logic/verdict'
import { reasonText } from '../logic/reasons'
import { color, radius, space, stateColor } from '../theme/tokens'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'
import { Change } from './Change'
import { HeroChart } from './HeroChart'
import { Price } from './Price'
import { StateBadge } from './StateBadge'
import { phoneZoneName } from './time'

/** Re-renders every minute, so "4 days ago" stays live. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(id)
  }, [])
  return now
}

const GLOW: Record<CheckResult['state'], string> = {
  DATED: 'rgba(203,251,69,0.16)',
  SEVERAL: 'rgba(245,181,68,0.13)',
  CANT_DATE: 'rgba(147,147,147,0.10)',
}

function Hero({
  result,
  offset,
  savedLabel,
}: {
  result: CheckResult
  offset: OffsetSource
  savedLabel: string | null
}) {
  const now = useNow()
  const v = verdict(result, offset, now, phoneZoneName)
  const dated = result.state === 'DATED'
  return (
    <View
      style={{
        marginHorizontal: -space.xl,
        paddingHorizontal: space.xl,
        paddingTop: space.lg,
        paddingBottom: space.md,
      }}
    >
      {/* A soft glow in the state's colour, fading down behind the hero. */}
      <LinearGradient
        colors={[GLOW[result.state], 'rgba(0,0,0,0)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={{ position: 'absolute', inset: 0 }}
      />
      <View
        style={{ alignItems: 'center', gap: space.sm }}
        accessible
        accessibilityLabel={[v.badge, v.kicker, v.title, v.local, v.ago, v.detail].filter(Boolean).join('. ')}
      >
        <StateBadge state={result.state} center />
        {v.kicker ? (
          <AppText variant="caption" tone="textSecondary" style={{ marginTop: space.xs }}>
            {v.kicker}
          </AppText>
        ) : null}
        <AppText
          variant={dated ? 'display' : 'largeTitle'}
          figures
          style={{ textAlign: 'center', marginTop: v.kicker ? 0 : space.xs }}
        >
          {v.title}
        </AppText>
        {v.local ? (
          <AppText tone="textSecondary" figures style={{ textAlign: 'center' }}>
            {v.local}
          </AppText>
        ) : null}
        {v.ago ? (
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
              paddingHorizontal: space.md,
              paddingVertical: 5,
              borderRadius: radius.pill,
              backgroundColor: color.surface2,
              marginTop: space.xs,
            }}
          >
            <Ionicons name="time-outline" size={14} color={color.accent} />
            <AppText variant="caption" figures>
              {v.ago}
            </AppText>
          </View>
        ) : null}
        {v.detail ? (
          <AppText tone="textSecondary" style={{ textAlign: 'center', maxWidth: 320 }}>
            {v.detail}
          </AppText>
        ) : null}
        {savedLabel ? (
          <AppText variant="caption" tone="textTertiary" style={{ textAlign: 'center' }}>
            {savedLabel}
          </AppText>
        ) : null}
      </View>
    </View>
  )
}

/** One column of the stat strip. */
function Stat({
  label,
  children,
  spoken,
  last,
}: {
  label: string
  children: ReactNode
  spoken: string
  last?: boolean
}) {
  return (
    <View
      accessible
      accessibilityLabel={spoken}
      style={{
        flex: 1,
        minWidth: 0,
        gap: space.xs,
        paddingHorizontal: space.md,
        borderRightWidth: last ? 0 : 1,
        borderRightColor: color.hairline,
      }}
    >
      <AppText variant="label" tone="textTertiary">
        {label}
      </AppText>
      {children}
    </View>
  )
}

/** The SEVERAL windows on one time axis: each a bar at its place, the gaps between them visible. */
function MomentsAxis({ windows, width }: { windows: CheckResult['windows']; width: number }) {
  const starts = windows.map((w) => Date.parse(w.start))
  const ends = windows.map((w) => Date.parse(w.end) + 60_000)
  const lo = Math.min(...starts)
  const hi = Math.max(...ends)
  const pad = Math.max(5 * 60_000, (hi - lo) * 0.12)
  const x = (t: number) => ((t - (lo - pad)) / (hi - lo + 2 * pad)) * width
  const H = 44
  return (
    <Svg width={width} height={H} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Line x1={0} y1={H / 2} x2={width} y2={H / 2} stroke={color.hairline} strokeWidth={2} />
      {windows.map((w, i) => {
        const x0 = x(starts[i]!)
        const bw = Math.max(8, x(ends[i]!) - x0)
        return (
          <Rect
            key={i}
            x={x0}
            y={H / 2 - 12}
            width={bw}
            height={24}
            rx={6}
            fill={w.weaker_fit ? color.surface3 : color.several}
            stroke={color.several}
            strokeWidth={w.weaker_fit ? 1.5 : 0}
          />
        )
      })}
    </Svg>
  )
}

export function ResultView({
  result,
  offsetMinutes,
  savedLabel,
  actions,
}: {
  result: CheckResult
  offsetMinutes: OffsetSource
  savedLabel: string | null
  /** The route's round actions, shown under the hero. */
  actions?: ReactNode
}) {
  const a = result.state === 'DATED' ? result.bundle.after : null
  const { width } = useWindowDimensions()
  const [details, setDetails] = useState(false)
  const now = useNow()
  const since = a?.changeSince ?? null
  const view = resultView(result, 0)
  const card = a ? afterCard(a, 0) : null
  const rise = a?.largestRise
  const fall = a?.largestFall
  const reason = result.state === 'CANT_DATE' ? reasonText(result.reason) : null
  const inner = width - space.xl * 4

  return (
    <View style={{ gap: space.lg }}>
      <Hero result={result} offset={offsetMinutes} savedLabel={savedLabel} />
      {actions}

      {reason?.next ? (
        <Card style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
          <View
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              backgroundColor: color.surface2,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="bulb-outline" size={18} color={color.accent} />
          </View>
          <View style={{ flex: 1, gap: space.xs }}>
            <AppText variant="title">What to try</AppText>
            <AppText tone="textSecondary">{reason.next}</AppText>
          </View>
        </Card>
      ) : null}

      {result.state === 'SEVERAL' && result.windows.length ? (
        <Card style={{ gap: space.md }}>
          <AppText variant="title">Moments that fit</AppText>
          <MomentsAxis windows={result.windows} width={inner} />
          <View>
            {result.windows.map((w, i) => (
              <View
                key={i}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  paddingVertical: space.md,
                  borderTopWidth: 1,
                  borderTopColor: color.hairline,
                }}
              >
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: color.surface2,
                  }}
                >
                  <AppText variant="caption" figures style={{ fontSize: 12 }}>
                    {i + 1}
                  </AppText>
                </View>
                <AppText variant="bodyStrong" figures style={{ flex: 1 }}>
                  {utcShort(Date.parse(w.start), now)}
                </AppText>
                <AppText variant="caption" tone={w.weaker_fit ? 'several' : 'textSecondary'}>
                  {w.weaker_fit ? 'widened tolerances' : `${w.width_minutes} min`}
                </AppText>
              </View>
            ))}
          </View>
        </Card>
      ) : null}

      {result.state === 'DATED' && chartModel(result, 'all') ? (
        <Card style={{ padding: space.lg }}>
          <HeroChart result={result} />
        </Card>
      ) : null}

      {a?.then || a?.now ? (
        <Card style={{ flexDirection: 'row', paddingHorizontal: space.xs, paddingVertical: space.lg }}>
          {a.then ? (
            <Stat label="Then" spoken={`Price then: ${spokenUsd(usd(a.then.price))}`}>
              <Price value={a.then.price} size={18} />
            </Stat>
          ) : null}
          {a.now ? (
            <Stat
              label="Now"
              spoken={`Price now: ${spokenUsd(usd(a.now.price))}, at the check, ${utcShort(a.now.at * 1000, now)}`}
              last={since === null}
            >
              <Price value={a.now.price} size={18} />
            </Stat>
          ) : null}
          {since !== null ? (
            <Stat label="Since then" spoken={`Change since then: ${signedChange(since).spoken}`} last>
              <Change fraction={since} variant="stat" />
            </Stat>
          ) : null}
        </Card>
      ) : null}

      {card ? (
        <Card style={{ gap: 0 }}>
          <AppText variant="title" style={{ marginBottom: space.xs }}>
            After
          </AppText>
          {card.highest ? (
            <AfterRow
              label={card.highest.label}
              change={card.highest.change}
              when={`in the hour from ${utcShort(rise!.hour * 1000, now)}`}
            />
          ) : null}
          {card.lowest ? (
            <AfterRow
              label={card.lowest.label}
              change={card.lowest.change}
              when={`in the hour from ${utcShort(fall!.hour * 1000, now)}`}
            />
          ) : null}
          <AppText variant="caption" tone="textTertiary" style={{ marginTop: space.sm }}>
            {card.basis}
            {a && a.horizon.capped ? ' Covers the first 180 days after the window.' : ''}
            {a && a.then && a.hoursUsed < a.hoursInHorizon
              ? ` ${a.hoursInHorizon - a.hoursUsed} of ${a.hoursInHorizon} hours have no candle in the record.`
              : ''}
          </AppText>
        </Card>
      ) : null}

      {view.afterNote ? (
        <Card>
          <AppText tone="textSecondary">{view.afterNote}</AppText>
        </Card>
      ) : null}

      {a ? (
        <Card>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md }}>
            <View style={{ flex: 1, gap: space.xs }}>
              <AppText variant="title">Liquidity after</AppText>
              <AppText tone="textSecondary">{liquiditySummary(a.liquidity)}</AppText>
            </View>
            {a.liquidity.available ? (
              <Pressable
                onPress={() => setDetails((d) => !d)}
                accessibilityRole="button"
                accessibilityState={{ expanded: details }}
                style={{
                  minHeight: 44,
                  justifyContent: 'center',
                  paddingHorizontal: space.lg,
                  borderRadius: radius.pill,
                  backgroundColor: color.surface2,
                }}
              >
                <AppText variant="caption">{details ? 'Hide' : 'Details'}</AppText>
              </Pressable>
            ) : null}
          </View>
          {details ? (
            <AppText variant="caption" tone="textSecondary">
              {liquidityRow(a.liquidity, 0).note}
            </AppText>
          ) : null}
        </Card>
      ) : null}

      <View style={{ gap: space.xs, paddingHorizontal: space.xs, marginTop: space.sm }}>
        <Attribution />
        <AppText variant="caption" tone="textTertiary" figures>
          {`Analysed ${utcShort(Date.parse(result.analysis_time), now)}`}
        </AppText>
      </View>
    </View>
  )
}

function AfterRow({ label, change, when }: { label: string; change: number; when: string }) {
  const c = signedChange(change)
  const tone = c.tone === 'rise' ? color.rise : c.tone === 'fall' ? color.fall : color.textSecondary
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${c.spoken}, ${when}`}
      style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: space.md, gap: space.md }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.surface2,
        }}
      >
        <Ionicons name={c.tone === 'fall' ? 'arrow-down' : 'arrow-up'} size={18} color={tone} />
      </View>
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{label}</AppText>
        <AppText variant="caption" tone="textTertiary" figures>
          {when}
        </AppText>
      </View>
      <AppText variant="stat" figures style={{ color: tone }}>
        {`${c.arrow ? `${c.arrow} ` : ''}${pct(change)}`}
      </AppText>
    </View>
  )
}

export { stateColor }
