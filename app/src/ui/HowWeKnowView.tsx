/**
 * How we know, as a case file (v3 §8). Sections in reading order:
 * - the screenshot with the read regions outlined and numbered;
 * - what we read (printed → interval);
 * - which pool (real counts, then one row per pool with what happened to it);
 * - where it fits (the fit bar and each constraint ✓ / — / ✗, always with words);
 * - data used (collapsed), then the method-version footer.
 * Strings come from logic/caseFile.ts and logic/howWeKnow.ts; nothing here is computed from
 * anything but the bundle.
 */
import { Accordion } from 'heroui-native'
import { useState } from 'react'
import { Image, View, type ImageSourcePropType } from 'react-native'
import type { CheckResult } from '../api/types'
import { fitShare, poolCounts, poolRows, readTable, regionRect, type PoolRow, type ReadRow } from '../logic/caseFile'
import type { OffsetSource } from '../logic/format'
import { dataCallsView, evidenceTables, howWeKnow, type EvidenceTable, type Verdict } from '../logic/howWeKnow'
import { momentRange, utcShort, verdict } from '../logic/verdict'
import { color, hairline, radius, space } from '../theme/tokens'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'
import { StateBadge } from './StateBadge'
import { phoneZoneName } from './time'
import { useImageSize } from './useImageSize'

const VERDICT: Record<Verdict, { mark: string; word: string; tone: 'accent' | 'textSecondary' | 'several' }> = {
  fits: { mark: '✓', word: 'Fits', tone: 'accent' },
  not_checked: { mark: '—', word: 'Not checked', tone: 'textSecondary' },
  no_fit: { mark: '✗', word: 'No fit', tone: 'several' },
}

const TAG: Record<PoolRow['tone'], { fg: string; border: string }> = {
  match: { fg: color.accent, border: color.accent },
  searched: { fg: color.textSecondary, border: color.textTertiary },
  not_used: { fg: color.cantDate, border: color.hairline },
}

function Section({ title, intro, children }: { title: string; intro?: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.md, marginTop: space.lg }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="title" accessibilityRole="header">
          {title}
        </AppText>
        {intro ? (
          <AppText variant="caption" tone="textSecondary">
            {intro}
          </AppText>
        ) : null}
      </View>
      {children}
    </View>
  )
}

/** A numbered marker, the same on the screenshot outline and in its table row. */
function Marker({ n, size = 20 }: { n: number; size?: number }) {
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: color.accent,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <AppText
        variant="monoSmall"
        maxFontSizeMultiplier={1}
        style={{ color: color.onAccent, fontSize: 11, lineHeight: 13 }}
      >
        {String(n)}
      </AppText>
    </View>
  )
}

function Screenshot({
  source,
  regions,
}: {
  source: ImageSourcePropType | null | undefined
  regions: ReturnType<typeof readTable>['regions']
}) {
  const img = useImageSize(source)
  const [frame, setFrame] = useState<{ width: number; height: number } | null>(null)
  if (!source)
    return (
      <Card>
        <AppText variant="bodyStrong">The screenshot stays on the phone that checked it</AppText>
        <AppText variant="caption" tone="textSecondary">
          {regions.length
            ? `It is not stored with the result, so it is not shown here. The ${regions.length} regions read are listed below.`
            : 'It is not stored with the result, so it is not shown here.'}
        </AppText>
      </Card>
    )
  // Tall phone screenshots are shown whole, at most 420 high.
  const height = img && frame ? Math.min(420, Math.max(200, (frame.width * img.height) / img.width)) : 320
  return (
    <View style={{ gap: space.sm }}>
      <View
        onLayout={(e) => setFrame({ width: e.nativeEvent.layout.width, height })}
        accessible
        accessibilityRole="image"
        accessibilityLabel={
          regions.length
            ? `Your screenshot, with the ${regions.length} regions that were read outlined and numbered`
            : 'Your screenshot'
        }
        style={{
          height,
          borderRadius: radius.card,
          overflow: 'hidden',
          backgroundColor: color.surface1,
          borderWidth: hairline,
          borderColor: color.hairline,
        }}
      >
        <Image source={source} resizeMode="contain" style={{ width: '100%', height: '100%', opacity: 0.8 }} />
        {img && frame
          ? regions.map((g) => {
              const r = regionRect(img, { width: frame.width, height }, g.box)
              if (!r) return null
              return (
                <View key={g.marker} pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0 }}>
                  <View
                    style={{
                      position: 'absolute',
                      left: r.left - 3,
                      top: r.top - 3,
                      width: r.width + 6,
                      height: r.height + 6,
                      borderRadius: 6,
                      borderWidth: 1.5,
                      borderColor: color.accent,
                      backgroundColor: 'rgba(60,242,201,0.10)',
                    }}
                  />
                  <View style={{ position: 'absolute', left: Math.max(2, r.left - 12), top: Math.max(2, r.top - 12) }}>
                    <Marker n={g.marker} size={18} />
                  </View>
                </View>
              )
            })
          : null}
      </View>
      <AppText variant="caption" tone="textTertiary">
        {regions.length
          ? `${regions.length} region${regions.length === 1 ? '' : 's'} read, outlined and numbered as in the table below.`
          : 'No region outline was kept for this screenshot.'}
      </AppText>
    </View>
  )
}

function TableHead({ left, right }: { left: string; right: string }) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: space.md,
        paddingBottom: space.sm,
        borderBottomWidth: hairline,
        borderBottomColor: color.hairline,
      }}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <AppText variant="label" tone="textTertiary">
        {left}
      </AppText>
      <AppText variant="label" tone="textTertiary" style={{ textAlign: 'right', flexShrink: 1 }}>
        {right}
      </AppText>
    </View>
  )
}

function ReadLine({ row, last }: { row: ReadRow; last: boolean }) {
  const used = row.status === 'read'
  return (
    <View
      accessible
      accessibilityLabel={row.spoken}
      style={{
        gap: 2,
        paddingVertical: space.md,
        borderBottomWidth: last ? 0 : hairline,
        borderBottomColor: color.hairline,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        {row.marker ? <Marker n={row.marker} /> : <View style={{ width: 20 }} />}
        <AppText tone={used ? 'text' : 'textTertiary'} style={{ flexShrink: 1 }}>
          {row.label}
        </AppText>
        <View style={{ flex: 1 }} />
        <AppText
          variant="bodyStrong"
          figures
          tone={used ? 'text' : 'textTertiary'}
          style={{ flexShrink: 1, textAlign: 'right' }}
        >
          {row.printed}
        </AppText>
      </View>
      {row.interval ? (
        <AppText variant="mono" tone="textSecondary" style={{ textAlign: 'right' }}>
          {`→ ${row.interval}`}
        </AppText>
      ) : null}
      {row.note ? (
        <AppText variant="caption" tone="textTertiary" style={{ textAlign: 'right' }}>
          {row.note}
        </AppText>
      ) : null}
    </View>
  )
}

function Funnel({ steps }: { steps: ReturnType<typeof poolCounts> }) {
  const max = Math.max(1, ...steps.map((s) => s.count))
  return (
    <View
      accessible
      accessibilityLabel={steps.map((s) => `${s.count} ${s.label}`).join(', then ')}
      style={{ gap: space.sm }}
    >
      {steps.map((s, i) => {
        const lastStep = i === steps.length - 1
        return (
          <View key={s.label} style={{ gap: space.xs }}>
            <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: space.sm }}>
              <AppText variant="stat" figures tone={lastStep ? 'accent' : 'text'} style={{ minWidth: 36 }}>
                {String(s.count)}
              </AppText>
              <AppText tone="textSecondary" style={{ flexShrink: 1 }}>
                {s.label}
              </AppText>
            </View>
            <View style={{ height: 4, borderRadius: 2, backgroundColor: color.surface3, overflow: 'hidden' }}>
              <View
                style={{
                  width: `${Math.max(s.count > 0 ? 3 : 0, (s.count / max) * 100)}%`,
                  height: '100%',
                  borderRadius: 2,
                  backgroundColor: lastStep ? color.accent : color.textTertiary,
                }}
              />
            </View>
          </View>
        )
      })}
    </View>
  )
}

function PoolLine({ p, last }: { p: PoolRow; last: boolean }) {
  const t = TAG[p.tone]
  return (
    <View
      accessible
      accessibilityLabel={`${p.name}, ${p.dex}, pool ${p.pool}: ${p.tag}. ${p.reason}`}
      style={{
        gap: space.xs,
        paddingVertical: space.md,
        borderBottomWidth: last ? 0 : hairline,
        borderBottomColor: color.hairline,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <AppText variant="bodyStrong" style={{ flexShrink: 1 }} numberOfLines={2}>
          {p.name}
        </AppText>
        <View style={{ flex: 1 }} />
        <View
          style={{
            borderWidth: 1,
            borderColor: t.border,
            borderRadius: radius.chip,
            paddingHorizontal: space.sm,
            paddingVertical: 2,
          }}
        >
          <AppText variant="label" style={{ color: t.fg }}>
            {p.tag}
          </AppText>
        </View>
      </View>
      <AppText variant="monoSmall" tone="textTertiary">{`${p.dex} · ${p.pool}`}</AppText>
      <AppText variant="caption" tone="textSecondary">
        {p.reason}
      </AppText>
    </View>
  )
}

function FitCard({ table, fit, when }: { table: EvidenceTable; fit: ReturnType<typeof fitShare>; when: string }) {
  const weaker = !!table.caveat
  return (
    <Card style={{ padding: space.xl, gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="label" tone="textSecondary">
          {table.title}
        </AppText>
        <AppText variant="bodyStrong" figures>
          {when}
        </AppText>
      </View>
      <View accessible accessibilityLabel={fit.text} style={{ gap: space.xs }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: color.surface3, overflow: 'hidden' }}>
          <View
            style={{
              width: `${fit.fraction * 100}%`,
              height: '100%',
              borderRadius: 3,
              backgroundColor: weaker ? color.several : color.accent,
            }}
          />
        </View>
        <AppText variant="caption" tone="textSecondary">
          {fit.text}
        </AppText>
      </View>
      {table.caveat ? (
        <AppText variant="caption" tone="several">
          {table.caveat}
        </AppText>
      ) : null}
      <View>
        <TableHead left="Printed number" right="CoinGecko at the window" />
        {table.rows.map((r, i) => {
          const v = VERDICT[r.verdict]
          return (
            <View
              key={r.field}
              accessible
              accessibilityLabel={r.spoken}
              style={{
                gap: 2,
                paddingVertical: space.md,
                borderBottomWidth: i === table.rows.length - 1 ? 0 : hairline,
                borderBottomColor: color.hairline,
              }}
            >
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <AppText variant="bodyStrong" style={{ flexShrink: 1 }}>
                  {r.field}
                </AppText>
                <View style={{ flex: 1 }} />
                <AppText variant="label" tone={v.tone}>{`${v.mark} ${v.word}`}</AppText>
              </View>
              <AppText variant="mono" tone="textSecondary">
                {r.interval}
              </AppText>
              <AppText
                variant="mono"
                tone={r.verdict === 'fits' ? 'text' : 'textTertiary'}
                style={{ textAlign: 'right' }}
              >
                {r.record}
              </AppText>
            </View>
          )
        })}
      </View>
    </Card>
  )
}

export function HowWeKnowView({
  result,
  offsetMinutes,
  image,
}: {
  result: CheckResult
  offsetMinutes: OffsetSource
  /** The screenshot, when this phone still has it (the user's own check, or a saved sample). */
  image?: ImageSourcePropType | null
}) {
  const [now] = useState(() => Date.now())
  const b = result.bundle
  const v = verdict(result, offsetMinutes, now, phoneZoneName)
  const read = readTable(b.extraction)
  const counts = poolCounts(result)
  const pools = poolRows(result)
  const tables = evidenceTables(result, offsetMinutes)
  const sections = howWeKnow(result, offsetMinutes)
  const looked = sections.find((s) => s.title === 'Where it looked')
  const defs = sections.find((s) => s.title.startsWith('What happened next'))
  const record = sections.find((s) => s.title === 'The record')
  const calls = dataCallsView(b, offsetMinutes)
  const footer = (record?.lines ?? []).filter((l) => l.label !== 'Data calls' && l.label !== 'Data')
  const x = b.extraction
  const pair = x?.ticker.value && x.quote_symbol.value ? `${x.ticker.value} / ${x.quote_symbol.value}` : null

  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.sm }}>
        <AppText variant="label" tone="textTertiary">
          Case file
        </AppText>
        <AppText variant="largeTitle" accessibilityRole="header">
          How we know
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
          <StateBadge state={result.state} />
          {pair ? (
            <AppText variant="bodyStrong" tone="textSecondary">
              {pair}
            </AppText>
          ) : null}
        </View>
        <AppText variant="bodyStrong" figures>
          {v.kicker ? `${v.kicker} ${v.title}` : v.title}
        </AppText>
      </View>

      <Section title="The screenshot">
        <Screenshot source={image} regions={read.regions} />
      </Section>

      {read.rows.length ? (
        <Section
          title="What we read"
          intro="Each number is read twice and used only when both readings agree. A printed number stands for every value that rounds to it, so it becomes an interval."
        >
          <Card style={{ padding: space.xl, gap: 0 }}>
            <TableHead left="Field" right="Printed → stands for" />
            {read.rows.map((r, i) => (
              <ReadLine key={r.key} row={r} last={i === read.rows.length - 1} />
            ))}
            {read.absent ? (
              <AppText variant="caption" tone="textTertiary" style={{ marginTop: space.sm }}>
                {read.absent}
              </AppText>
            ) : null}
          </Card>
        </Section>
      ) : null}

      {b.candidates ? (
        <Section title="Which pool" intro="Every pool CoinGecko lists for this ticker, and what happened to each.">
          <Card style={{ padding: space.xl, gap: space.lg }}>
            {counts.length ? <Funnel steps={counts} /> : null}
            {pools.length ? (
              <View>
                {pools.map((p, i) => (
                  <PoolLine key={`${p.tone}${p.pool}${i}`} p={p} last={i === pools.length - 1} />
                ))}
              </View>
            ) : (
              <AppText tone="textSecondary">No pool was found for this ticker.</AppText>
            )}
          </Card>
        </Section>
      ) : null}

      {tables.length ? (
        <Section
          title="Where it fits"
          intro="Each printed interval beside CoinGecko's range at the minutes where every number fits at once. ✓ fits, — not checked, ✗ no fit."
        >
          {tables.map((t, i) => {
            const e = b.evidence![i]!
            const when = `${momentRange(Date.parse(e.start), Date.parse(e.end) + 60_000, 0, now)} UTC`
            return <FitCard key={t.title} table={t} fit={fitShare(e)} when={when} />
          })}
        </Section>
      ) : null}

      <Section title="Data used">
        <Card style={{ paddingVertical: space.xs }}>
          <Accordion selectionMode="single" isCollapsible hideSeparator>
            {looked ? (
              <Accordion.Item value="search">
                <Accordion.Trigger accessibilityLabel="The search, step by step">
                  <AppText variant="bodyStrong">The search, step by step</AppText>
                  <Accordion.Indicator />
                </Accordion.Trigger>
                <Accordion.Content>
                  <AppText variant="caption" tone="textSecondary">
                    {looked.intro}
                  </AppText>
                  {looked.lines.map((l, i) => (
                    <View key={`${l.label}${i}`} style={{ paddingVertical: space.sm, gap: 2 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md }}>
                        <AppText variant="mono">{l.label}</AppText>
                        <AppText variant="caption" tone="textSecondary" style={{ flexShrink: 1, textAlign: 'right' }}>
                          {l.value}
                        </AppText>
                      </View>
                      {l.note ? (
                        <AppText variant="caption" tone="textTertiary">
                          {l.note}
                        </AppText>
                      ) : null}
                    </View>
                  ))}
                </Accordion.Content>
              </Accordion.Item>
            ) : null}
            <Accordion.Item value="calls">
              <Accordion.Trigger accessibilityLabel={`Data calls, ${calls.length}`}>
                <AppText variant="bodyStrong">{`Data calls (${calls.length})`}</AppText>
                <Accordion.Indicator />
              </Accordion.Trigger>
              <Accordion.Content>
                {calls.length ? (
                  calls.map((c, i) => (
                    <View key={i} style={{ paddingVertical: space.xs }}>
                      <AppText variant="monoSmall" tone="textSecondary">
                        {c.what}
                      </AppText>
                      <AppText variant="caption" tone="textTertiary">
                        {utcShort(Date.parse(b.data_calls[i]!.fetched_at), now)}
                      </AppText>
                    </View>
                  ))
                ) : (
                  <AppText tone="textSecondary">No data call was needed for this result.</AppText>
                )}
              </Accordion.Content>
            </Accordion.Item>
            {defs ? (
              <Accordion.Item value="defs">
                <Accordion.Trigger accessibilityLabel="Definitions of THEN, NOW and after">
                  <AppText variant="bodyStrong">Definitions</AppText>
                  <Accordion.Indicator />
                </Accordion.Trigger>
                <Accordion.Content>
                  <AppText variant="caption" tone="textSecondary">
                    {defs.intro}
                  </AppText>
                  {defs.lines.map((l) => (
                    <View key={l.label} style={{ paddingVertical: space.sm, gap: 2 }}>
                      <AppText variant="label" tone="textTertiary">
                        {l.label}
                      </AppText>
                      <AppText variant="caption">{l.value}</AppText>
                    </View>
                  ))}
                </Accordion.Content>
              </Accordion.Item>
            ) : null}
          </Accordion>
        </Card>
      </Section>

      <View
        style={{
          gap: space.xs,
          marginTop: space.lg,
          paddingTop: space.lg,
          borderTopWidth: hairline,
          borderTopColor: color.hairline,
        }}
      >
        {footer.map((l) => (
          <View key={l.label} style={{ gap: 2 }}>
            <AppText variant="label" tone="textTertiary">
              {l.label}
            </AppText>
            <AppText variant="monoSmall" tone="textSecondary" selectable>
              {l.label === 'Analysed' ? utcShort(Date.parse(b.analysis_time), now) : l.value}
            </AppText>
          </View>
        ))}
        <Attribution />
      </View>
    </View>
  )
}
