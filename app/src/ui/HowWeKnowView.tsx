/**
 * How we know (T24): the evidence behind a result, in reading order. What the screenshot shows,
 * then each printed number beside CoinGecko's record at the window (✓ / — / ✗, always with
 * words), which pool and why the others were not used, where the search looked, and the record
 * itself (method version, hashes, data calls collapsed). Strings come from logic/howWeKnow.ts.
 */
import { Accordion } from 'heroui-native'
import { View } from 'react-native'
import type { CheckResult } from '../api/types'
import {
  candidatesView,
  dataCallsView,
  evidenceTables,
  howWeKnow,
  type EvidenceTable,
  type Line,
  type Verdict,
} from '../logic/howWeKnow'
import type { OffsetSource } from '../logic/format'
import { color, space } from '../theme/tokens'
import { AppText } from './AppText'
import { Attribution } from './Attribution'
import { Card } from './Card'

const VERDICT: Record<Verdict, { mark: string; word: string; tone: 'accent' | 'textSecondary' | 'several' }> = {
  fits: { mark: '✓', word: 'fits', tone: 'accent' },
  not_checked: { mark: '—', word: 'not checked', tone: 'textSecondary' },
  no_fit: { mark: '✗', word: 'no fit', tone: 'several' },
}

function SectionTitle({ title, intro }: { title: string; intro?: string }) {
  return (
    <View style={{ gap: space.xs, marginTop: space.sm }}>
      <AppText variant="title" accessibilityRole="header">
        {title}
      </AppText>
      {intro ? (
        <AppText variant="caption" tone="textSecondary">
          {intro}
        </AppText>
      ) : null}
    </View>
  )
}

function LineRow({ line, last }: { line: Line; last: boolean }) {
  return (
    <View
      accessible
      accessibilityLabel={`${line.label}: ${line.value}${line.note ? `. ${line.note}` : ''}`}
      style={{
        gap: space.xs,
        paddingVertical: space.sm,
        borderBottomWidth: last ? 0 : 1,
        borderBottomColor: color.hairline,
      }}
    >
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: space.md, flexWrap: 'wrap' }}>
        <AppText tone="textSecondary" style={{ flexShrink: 1 }}>
          {line.label}
        </AppText>
        <AppText figures style={{ flexShrink: 1, textAlign: 'right' }}>
          {line.value}
        </AppText>
      </View>
      {line.note ? (
        <AppText variant="caption" tone="textTertiary">
          {line.note}
        </AppText>
      ) : null}
    </View>
  )
}

function Evidence({ table }: { table: EvidenceTable }) {
  return (
    <Card>
      <AppText variant="label" tone="textSecondary">
        {table.title}
      </AppText>
      <AppText variant="caption" tone="textTertiary" figures>
        {table.subtitle}
      </AppText>
      {table.caveat ? (
        <AppText variant="caption" tone="several">
          {table.caveat}
        </AppText>
      ) : null}
      {table.rows.map((r, i) => {
        const v = VERDICT[r.verdict]
        return (
          <View
            key={r.field}
            accessible
            accessibilityLabel={r.spoken}
            style={{
              gap: space.xs,
              paddingVertical: space.sm,
              borderTopWidth: i === 0 ? 0 : 1,
              borderTopColor: color.hairline,
            }}
          >
            <View
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: space.md }}
            >
              <AppText variant="title">{r.field}</AppText>
              <AppText variant="label" tone={v.tone}>
                {`${v.mark} ${v.word}`}
              </AppText>
            </View>
            <AppText figures>
              <AppText tone="textSecondary">Printed </AppText>
              {r.printed}
              <AppText tone="textTertiary">{'  →  '}</AppText>
              {r.interval}
            </AppText>
            <AppText figures>
              <AppText tone="textSecondary">CoinGecko </AppText>
              {r.record}
            </AppText>
          </View>
        )
      })}
    </Card>
  )
}

export function HowWeKnowView({ result, offsetMinutes }: { result: CheckResult; offsetMinutes: OffsetSource }) {
  const sections = howWeKnow(result, offsetMinutes)
  const printed = sections.find((s) => s.title === 'What the screenshot shows')
  const looked = sections.find((s) => s.title === 'Where it looked')
  const defs = sections.find((s) => s.title.startsWith('What happened next'))
  const record = sections.find((s) => s.title === 'The record')
  const tables = evidenceTables(result, offsetMinutes)
  const cands = candidatesView(result.bundle)
  const calls = dataCallsView(result.bundle, offsetMinutes)
  const footer = (record?.lines ?? []).filter((l) => l.label !== 'Data calls' && l.label !== 'Data')

  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="headline" accessibilityRole="header">
          How we know
        </AppText>
        <AppText tone="textSecondary">
          Every number on the screenshot, beside CoinGecko&apos;s record at the moment it fits.
        </AppText>
      </View>

      {printed ? (
        <>
          <SectionTitle title={printed.title} intro={printed.intro} />
          <Card>
            {printed.lines.map((l, i) => (
              <LineRow key={`${l.label}${i}`} line={l} last={i === printed.lines.length - 1} />
            ))}
          </Card>
        </>
      ) : null}

      {tables.length ? (
        <>
          <SectionTitle
            title="Beside the record"
            intro="Each printed number as an interval, and CoinGecko's range at the minutes where every number fits. ✓ fits, — not checked, ✗ no fit."
          />
          {tables.map((t) => (
            <Evidence key={t.title} table={t} />
          ))}
        </>
      ) : null}

      {cands ? (
        <>
          <SectionTitle title="Which pool" intro={cands.intro} />
          <Card>
            {cands.used.length ? (
              <AppText variant="label" tone="textSecondary">
                Matched the screenshot
              </AppText>
            ) : null}
            {cands.used.map((c, i) => (
              <LineRow
                key={`u${i}`}
                line={{ label: c.name, value: c.pool, note: `${c.dex}; ${c.reason}` }}
                last={i === cands.used.length - 1 && !cands.notUsed.length}
              />
            ))}
            {cands.notUsed.length ? (
              <AppText variant="label" tone="textSecondary" style={{ marginTop: space.sm }}>
                Not used
              </AppText>
            ) : null}
            {cands.notUsed.map((c, i) => (
              <LineRow
                key={`n${i}`}
                line={{ label: c.name, value: c.pool, note: `${c.dex}; ${c.reason}` }}
                last={i === cands.notUsed.length - 1}
              />
            ))}
            {!cands.used.length && !cands.notUsed.length ? (
              <AppText tone="textSecondary">No pool was found for this ticker.</AppText>
            ) : null}
          </Card>
        </>
      ) : null}

      {looked ? (
        <>
          <SectionTitle title={looked.title} intro={looked.intro} />
          <Card>
            {looked.lines.map((l, i) => (
              <LineRow key={`${l.label}${i}`} line={l} last={i === looked.lines.length - 1} />
            ))}
          </Card>
        </>
      ) : null}

      {defs ? (
        <>
          <SectionTitle title={defs.title} intro={defs.intro} />
          <Card>
            {defs.lines.map((l, i) => (
              <LineRow key={l.label} line={l} last={i === defs.lines.length - 1} />
            ))}
          </Card>
        </>
      ) : null}

      <Card>
        <Accordion selectionMode="single" isCollapsible hideSeparator>
          <Accordion.Item value="calls">
            <Accordion.Trigger accessibilityLabel={`Data calls, ${calls.length}`}>
              <AppText variant="title">{`Data calls (${calls.length})`}</AppText>
              <Accordion.Indicator />
            </Accordion.Trigger>
            <Accordion.Content>
              {calls.length ? (
                calls.map((c, i) => (
                  <View key={i} style={{ paddingVertical: space.xs }}>
                    <AppText variant="mono" tone="textSecondary">
                      {c.what}
                    </AppText>
                    <AppText variant="caption" tone="textTertiary">
                      {c.at}
                    </AppText>
                  </View>
                ))
              ) : (
                <AppText tone="textSecondary">No data call was needed for this result.</AppText>
              )}
            </Accordion.Content>
          </Accordion.Item>
        </Accordion>
      </Card>

      <View style={{ gap: space.xs, marginTop: space.sm }}>
        {footer.map((l) => (
          <AppText key={l.label} variant={l.label.includes('hash') ? 'mono' : 'caption'} tone="textTertiary" selectable>
            {`${l.label}: ${l.value}`}
          </AppText>
        ))}
        <Attribution />
      </View>
    </View>
  )
}
