/**
 * The Result screen (v3 §6): the verdict card first (state, one deterministic sentence, UTC once,
 * local time underneath with the zone, how long ago), then the hero chart of the real series,
 * then THEN / NOW / change-since tiles, "After" as clean rows, and the liquidity row in one line
 * with Details. The action bar (How we know, Create receipt, share) is the route's footer.
 */
import { LinearGradient } from 'expo-linear-gradient'
import { useEffect, useState } from 'react'
import { Pressable, useWindowDimensions, View } from 'react-native'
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
import { GlassArt } from './GlassArt'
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

const GLOW: Record<CheckResult['state'], [string, string]> = {
  DATED: ['rgba(60,242,201,0.22)', 'rgba(14,165,160,0.02)'],
  SEVERAL: ['rgba(245,181,68,0.16)', 'rgba(245,181,68,0.01)'],
  CANT_DATE: ['rgba(142,150,150,0.12)', 'rgba(142,150,150,0.01)'],
}

function VerdictCard({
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
  const x = result.bundle.extraction
  const pair = x?.ticker.value && x.quote_symbol.value ? `${x.ticker.value} / ${x.quote_symbol.value}` : null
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
      <LinearGradient
        colors={GLOW[result.state]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={{ position: 'absolute', inset: 0 }}
      />
      <View
        style={{ padding: space.xxl, gap: space.sm }}
        accessible
        accessibilityLabel={[v.badge, v.title, v.local, v.ago, v.detail].filter(Boolean).join('. ')}
      >
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: space.md }}>
          <StateBadge state={result.state} />
          {pair ? (
            <AppText variant="label" tone="textSecondary" numberOfLines={1} style={{ flexShrink: 1 }}>
              {pair}
            </AppText>
          ) : null}
        </View>
        {v.kicker ? (
          <AppText variant="label" tone="textSecondary" style={{ marginTop: space.xs }}>
            {v.kicker}
          </AppText>
        ) : null}
        <AppText variant="headline" style={v.kicker ? null : { marginTop: space.xs }}>
          {v.title}
        </AppText>
        {v.local ? (
          <AppText tone="textSecondary" figures>
            {v.local}
          </AppText>
        ) : null}
        {v.ago ? (
          <AppText variant="caption" tone="accent">
            {v.ago}
          </AppText>
        ) : null}
        {v.detail ? <AppText tone="textSecondary">{v.detail}</AppText> : null}
        {savedLabel ? (
          <AppText variant="caption" tone="textSecondary" style={{ marginTop: space.xs }}>
            {savedLabel}
          </AppText>
        ) : null}
      </View>
    </View>
  )
}

function Tile({ label, children, spoken }: { label: string; children: React.ReactNode; spoken: string }) {
  return (
    <Card style={{ flex: 1, minWidth: 0, padding: space.lg }} accessible accessibilityLabel={spoken}>
      <AppText variant="label" tone="textSecondary">
        {label}
      </AppText>
      {children}
    </Card>
  )
}

export function ResultView({
  result,
  offsetMinutes,
  savedLabel,
}: {
  result: CheckResult
  offsetMinutes: OffsetSource
  savedLabel: string | null
}) {
  const a = result.state === 'DATED' ? result.bundle.after : null
  const { width, fontScale } = useWindowDimensions()
  const stackTiles = width < 360 || fontScale > 1.15
  const [details, setDetails] = useState(false)
  const now = useNow()
  const since = a?.changeSince ?? null
  const view = resultView(result, 0)
  const card = a ? afterCard(a, 0) : null
  const rise = a?.largestRise
  const fall = a?.largestFall

  return (
    <View style={{ gap: space.lg }}>
      <VerdictCard result={result} offset={offsetMinutes} savedLabel={savedLabel} />

      {result.state === 'CANT_DATE' && reasonText(result.reason).next ? (
        <Card style={{ gap: space.md }}>
          <View style={{ alignItems: 'center' }}>
            <GlassArt kind="empty" width={Math.min(300, width - space.lg * 2 - space.xl * 2)} height={120} />
          </View>
          <AppText variant="label" tone="textSecondary">
            What to try
          </AppText>
          <AppText>{reasonText(result.reason).next}</AppText>
        </Card>
      ) : null}

      {result.state === 'SEVERAL' ? (
        <Card>
          <AppText variant="label" tone="textSecondary">
            Moments that fit
          </AppText>
          {result.windows.map((w, i) => (
            <View
              key={i}
              style={{
                flexDirection: 'row',
                justifyContent: 'space-between',
                paddingVertical: space.sm,
                borderTopWidth: i ? 1 : 0,
                borderTopColor: color.hairline,
              }}
            >
              <AppText figures>{utcShort(Date.parse(w.start), now)}</AppText>
              <AppText variant="caption" tone={w.weaker_fit ? 'several' : 'textSecondary'}>
                {w.weaker_fit ? 'widened tolerances' : `${w.width_minutes} min`}
              </AppText>
            </View>
          ))}
        </Card>
      ) : null}

      {result.state === 'DATED' && chartModel(result, 'all') ? (
        <Card style={{ padding: space.xl }}>
          <HeroChart result={result} />
        </Card>
      ) : null}

      {a?.then || a?.now ? (
        <View style={{ flexDirection: stackTiles ? 'column' : 'row', gap: space.md }}>
          {a.then ? (
            <Tile label="THEN" spoken={`Price then: ${spokenUsd(usd(a.then.price))}`}>
              <Price value={a.then.price} size={22} />
            </Tile>
          ) : null}
          {a.now ? (
            <Tile
              label="NOW"
              spoken={`Price now: ${spokenUsd(usd(a.now.price))}, at the check, ${utcShort(a.now.at * 1000, now)}`}
            >
              <Price value={a.now.price} size={22} />
              <AppText variant="caption" tone="textTertiary" figures>
                {`at the check, ${utcShort(a.now.at * 1000, now)}`}
              </AppText>
            </Tile>
          ) : null}
          {since !== null ? (
            <Tile label="Since THEN" spoken={`Change since then: ${signedChange(since).spoken}`}>
              <Change fraction={since} variant="stat" />
            </Tile>
          ) : null}
        </View>
      ) : null}

      {card ? (
        <Card>
          <AppText variant="label" tone="textSecondary">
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
          <AppText variant="caption" tone="textTertiary">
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
              <AppText variant="label" tone="textSecondary">
                Liquidity after
              </AppText>
              <AppText>{liquiditySummary(a.liquidity)}</AppText>
            </View>
            {a.liquidity.available ? (
              <Pressable
                onPress={() => setDetails((d) => !d)}
                accessibilityRole="button"
                accessibilityState={{ expanded: details }}
                style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: space.sm }}
              >
                <AppText variant="bodyStrong" tone="accent">
                  {details ? 'Hide' : 'Details'}
                </AppText>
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

      <View style={{ gap: space.xs, paddingHorizontal: space.xs }}>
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
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${c.spoken}, ${when}`}
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: space.sm,
        gap: space.md,
      }}
    >
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong">{label}</AppText>
        <AppText variant="caption" tone="textTertiary" figures>
          {when}
        </AppText>
      </View>
      <AppText variant="stat" tone={c.tone === 'rise' ? 'rise' : c.tone === 'fall' ? 'fall' : 'textSecondary'}>
        {`${c.arrow ? `${c.arrow} ` : ''}${pct(change)}`}
      </AppText>
    </View>
  )
}

export { stateColor }
