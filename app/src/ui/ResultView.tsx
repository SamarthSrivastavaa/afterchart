/**
 * The Result screen's content (T23): headline first, then the state, the timeline (when and
 * where in the searched history), THEN / NOW / AFTER, and the way to "How we know". Every string
 * comes from resultView() and timelineView(); this file only lays them out (docs/design.md).
 */
import { useWindowDimensions, View } from 'react-native'
import type { CheckResult } from '../api/types'
import { SUPPORTED_SOURCES } from '../config/sources'
import { speakPrices, spokenUsd, type OffsetSource } from '../logic/format'
import { signedChange } from '../logic/change'
import { figuresLayout, receiptAllowed, resultView, type Row } from '../logic/result'
import { timelineView } from '../logic/timeline'
import { space } from '../theme/tokens'
import { ActionButton } from './ActionButton'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'
import { Change } from './Change'
import { Figure } from './Figure'
import { StateBadge } from './StateBadge'
import { Timeline } from './Timeline'

function RowLine({ row }: { row: Row }) {
  return (
    <View
      accessible
      accessibilityLabel={`${row.label}: ${row.value}${row.note ? `. ${row.note}` : ''}`}
      style={{ gap: space.xs, paddingVertical: space.xs }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' }}>
        <AppText tone="textSecondary" style={{ flexShrink: 1 }}>
          {row.label}
        </AppText>
        <AppText variant="title" figures>
          {row.value}
        </AppText>
      </View>
      {row.note ? (
        <AppText variant="caption" tone="textTertiary">
          {row.note}
        </AppText>
      ) : null}
    </View>
  )
}

export interface ResultActions {
  onHowWeKnow: () => void
  onReceipt?: () => void
  onRunAgain?: () => void
}

export function ResultView({
  result,
  offsetMinutes,
  savedLabel,
  actions,
}: {
  result: CheckResult
  /** The phone's offset, as a number or per moment (ui/time.ts phoneOffsetMinutes). */
  offsetMinutes: OffsetSource
  savedLabel: string | null
  actions: ResultActions
}) {
  const v = resultView(result, offsetMinutes, SUPPORTED_SOURCES)
  const tl = timelineView(result, offsetMinutes)
  const { width, fontScale } = useWindowDimensions()
  const card = v.afterCard
  const layout = figuresLayout([v.then?.value ?? '', v.now?.value ?? ''], fontScale, width)
  const inRow = layout === 'row'
  const since = v.changeSince !== null ? signedChange(v.changeSince) : null
  const detail = v.after.filter((r) => r.key === 'period' || r.key === 'liquidity')

  return (
    <View style={{ gap: space.lg }}>
      <View style={{ gap: space.sm }}>
        {savedLabel ? (
          <AppText variant="caption" tone="textSecondary">
            {savedLabel}
          </AppText>
        ) : null}
        {v.pair ? (
          <AppText variant="label" tone="textSecondary">
            {v.pair}
            {v.source ? ` · ${v.source}` : ''}
          </AppText>
        ) : null}
        <AppText variant="headline" accessibilityRole="header">
          {v.headline.title}
        </AppText>
        {v.headline.lines.map((l, i) => (
          <AppText key={i} tone="textSecondary" figures>
            {l}
          </AppText>
        ))}
        <StateBadge state={result.state} />
      </View>

      {v.reason?.next ? (
        <Card>
          <AppText variant="label" tone="textSecondary">
            What to try
          </AppText>
          <AppText>{v.reason.next}</AppText>
        </Card>
      ) : null}

      {tl ? (
        <Card>
          <AppText variant="label" tone="textSecondary">
            Searched history
          </AppText>
          <Timeline view={tl} />
        </Card>
      ) : null}

      {v.then || v.now ? (
        <View style={{ flexDirection: inRow ? 'row' : 'column', gap: space.md }}>
          {v.then ? (
            <Figure
              label="THEN"
              value={v.then.value}
              note={v.then.note}
              inRow={inRow}
              spoken={`Price then: ${spokenUsd(v.then.value)}. ${speakPrices(v.then.note ?? '')}`}
            />
          ) : null}
          {v.now ? (
            <Figure
              label="NOW"
              value={v.now.value}
              note={v.now.note}
              inRow={inRow}
              spoken={`Price now: ${spokenUsd(v.now.value)}${since ? `, ${since.spoken} since then` : ''}. ${speakPrices(v.now.note ?? '')}`}
              extra={
                v.changeSince !== null ? (
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.xs, flexWrap: 'wrap' }}>
                    <Change fraction={v.changeSince} />
                    <AppText variant="caption" tone="textSecondary">
                      since THEN
                    </AppText>
                  </View>
                ) : null
              }
            />
          ) : null}
        </View>
      ) : null}

      {card ? (
        <Card
          accessible
          accessibilityLabel={`After the screenshot. ${[card.highest, card.lowest]
            .filter((m) => m !== null)
            .map((m) => `${m.label}: ${signedChange(m.change).spoken}, ${m.when}`)
            .join('. ')}. ${card.basis}`}
        >
          <AppText variant="label" tone="textSecondary">
            AFTER
          </AppText>
          {[card.highest, card.lowest].map((m) =>
            m ? (
              <View key={m.label} style={{ gap: space.xs, paddingVertical: space.xs }}>
                <AppText tone="textSecondary">{m.label}</AppText>
                <Change fraction={m.change} variant="display" />
                <AppText variant="caption" tone="textTertiary" figures>
                  {m.when}
                </AppText>
              </View>
            ) : null,
          )}
          <AppText variant="caption" tone="textTertiary">
            {card.basis}
          </AppText>
        </Card>
      ) : null}

      {v.afterNote ? (
        <Card>
          <AppText tone="textSecondary">{v.afterNote}</AppText>
        </Card>
      ) : null}

      {detail.length ? (
        <Card>
          {detail.map((r) => (
            <RowLine key={r.key ?? r.label} row={r} />
          ))}
        </Card>
      ) : null}

      <View style={{ gap: space.sm }}>
        <ActionButton
          label="How we know"
          kind="secondary"
          onPress={actions.onHowWeKnow}
          hint="Shows each printed number beside CoinGecko's record"
        />
        {actions.onReceipt && receiptAllowed(result) ? (
          <ActionButton label="Create a receipt" kind="ghost" onPress={actions.onReceipt} />
        ) : null}
        {actions.onRunAgain ? <ActionButton label="Run again live" kind="ghost" onPress={actions.onRunAgain} /> : null}
      </View>

      <View style={{ gap: space.xs }}>
        <Attribution />
        <AppText variant="caption" tone="textTertiary">
          {v.analysed}
        </AppText>
      </View>
    </View>
  )
}
