/**
 * The result screen's content (T23), from a saved or live CheckResult. Pure: ResultView.tsx
 * only lays these strings out, so every state renders from a saved result in tests.
 */
import type { After, CheckResult, Liquidity } from '../api/types'
import { dateTimeText, durationText, pct, usd, usdCompact, type OffsetSource } from './format'
import { headline, type Headline } from './headline'
import { supportedLine } from '../config/sources'
import { reasonText, type ReasonText } from './reasons'

export const ATTRIBUTION = 'Data: CoinGecko'
export const BADGES = { DATED: 'DATED', SEVERAL: 'SEVERAL MOMENTS', CANT_DATE: "CAN'T DATE" } as const

export interface Row {
  /** Stable key for layout (never match on label text). */
  key?: 'change_since' | 'largest_rise' | 'largest_fall' | 'period' | 'liquidity'
  label: string
  value: string
  note: string | null
}

export interface ResultView {
  badge: (typeof BADGES)[keyof typeof BADGES]
  headline: Headline
  /** CAN'T DATE only: what the record shows and what to try. */
  reason: ReasonText | null
  /** `BONK / SOL` when both passes read it. */
  pair: string | null
  source: string | null
  /** THEN, NOW and AFTER rows (DATED only); empty otherwise. */
  then: Row | null
  now: Row | null
  after: Row[]
  /** The AFTER card: the highest and lowest hourly close after THEN, labelled by what they show. */
  afterCard: AfterCard | null
  /** NOW / THEN − 1, shown in the NOW card as "since THEN". */
  changeSince: number | null
  /** Why there is no AFTER panel, when there is none. */
  afterNote: string | null
  attribution: string
  analysed: string
}

export interface AfterMark {
  label: string
  /** Relative to THEN (0.25 = +25%). */
  change: number
  /** The hour of that close, UTC with local beside it. */
  when: string
}

export interface AfterCard {
  highest: AfterMark | null
  lowest: AfterMark | null
  /** Both come from the same hour (only one hour of data after THEN). */
  oneHour: boolean
  basis: string
}

/**
 * The record's highest and lowest hourly close after THEN (backend after.ts: largestRise is the
 * highest close, largestFall the lowest, both relative to THEN). Labelled by what they show:
 * a "highest" that is below THEN is "Never closed above THEN", never a rise.
 */
export function afterCard(a: After, offset: OffsetSource): AfterCard | null {
  if (!a.then || (!a.largestRise && !a.largestFall)) return null
  const mark = (e: After['largestRise'], up: boolean): AfterMark | null =>
    e
      ? {
          label: up
            ? e.change > 0
              ? 'Highest close after THEN'
              : 'Never closed above THEN'
            : e.change < 0
              ? 'Lowest close after THEN'
              : 'Never closed below THEN',
          change: e.change,
          when: `${up ? 'highest' : 'lowest'} hourly close, in the hour from ${dateTimeText(e.hour * 1000, offset)}`,
        }
      : null
  const oneHour = !!a.largestRise && !!a.largestFall && a.largestRise.hour === a.largestFall.hour
  return {
    highest: mark(a.largestRise, true),
    lowest: mark(a.largestFall, false),
    oneHour,
    basis: oneHour
      ? 'Only one hour of the record after THEN: both figures are that hour.'
      : 'Hourly closes, relative to THEN.',
  }
}

const AFTER_ERRORS: Record<string, string> = {
  search_budget_exceeded: 'What happened next could not be computed within this check’s data budget.',
  data_timeout: 'The market data for what happened next took too long to arrive.',
  data_unavailable: "CoinGecko's data for what happened next could not be reached.",
}

/**
 * B7's liquidity row. A truncated scan read events newest first and stopped before reaching
 * the window: the sum is then a lower bound (rounded down), the count is "at least", and the
 * largest is only the largest among the events read.
 */
export function liquidityRow(l: Liquidity, offset: OffsetSource): Row {
  if (!l.available)
    return { label: 'Liquidity removed', value: '—', note: "Liquidity events aren't available for this DEX." }
  const plural = l.events === 1 ? '' : 's'
  const tx = (h: string) => `transaction ${h.length > 12 ? `${h.slice(0, 6)}…${h.slice(-4)}` : h}`
  const parts = l.truncated
    ? [
        `At least ${l.events} withdrawal event${plural}: the record was read back to ${l.scannedBackTo === null ? 'the most recent events only' : dateTimeText(l.scannedBackTo * 1000, offset)}, not all the way to ${dateTimeText(l.coveredFrom * 1000, offset)}`,
        l.largest
          ? `Largest among those read ${usdCompact(l.largest.usd)} at ${dateTimeText(l.largest.at * 1000, offset)} (${tx(l.largest.txHash)})`
          : null,
      ]
    : [
        `${l.events} withdrawal event${plural} from ${dateTimeText(l.coveredFrom * 1000, offset)}`,
        l.largest
          ? `Largest ${usdCompact(l.largest.usd)} at ${dateTimeText(l.largest.at * 1000, offset)} (${tx(l.largest.txHash)})`
          : null,
      ]
  return {
    label: 'LP withdrawals recorded by CoinGecko',
    value: l.truncated ? `at least ${usdCompact(l.withdrawnUsd, 'down')}` : usdCompact(l.withdrawnUsd),
    note: [...parts.filter(Boolean), 'A measured sum of events; it does not show who withdrew or why.'].join('. '),
  }
}

function afterRows(a: After, offset: OffsetSource): Row[] {
  const rows: Row[] = []
  if (a.changeSince !== null)
    rows.push({ key: 'change_since', label: 'Change since', value: pct(a.changeSince), note: 'NOW / THEN − 1' })
  const ext = (key: 'largest_rise' | 'largest_fall', label: string, e: After['largestRise']) =>
    e &&
    rows.push({
      key,
      label,
      value: pct(e.change),
      note: `hour starting ${dateTimeText(e.hour * 1000, offset)}; based on hourly closes`,
    })
  ext('largest_rise', 'Highest hourly close after THEN', a.largestRise)
  ext('largest_fall', 'Lowest hourly close after THEN', a.largestFall)
  const span = durationText(a.horizon.to - a.horizon.from)
  // Hours are only counted when THEN exists (no THEN: no hourly series was used).
  const missing = a.then ? a.hoursInHorizon - a.hoursUsed : 0
  rows.push({
    key: 'period',
    label: 'Period',
    value: a.horizon.capped ? `first 180 days after the window` : span,
    note:
      [
        a.horizon.capped ? `the full period is longer than 180 days` : null,
        missing > 0 ? `${missing} of ${a.hoursInHorizon} hours have no candle in the record` : null,
      ]
        .filter(Boolean)
        .join('; ') || null,
  })
  rows.push({ key: 'liquidity', ...liquidityRow(a.liquidity, offset) })
  return rows
}

/** Results the server does not store (a data source timed out or was unreachable) cannot get a receipt. */
const TRANSIENT = new Set(['data_timeout', 'data_unavailable'])
export function receiptAllowed(r: Pick<CheckResult, 'reason' | 'bundle'>): boolean {
  return !TRANSIENT.has(r.reason ?? '') && !TRANSIENT.has(r.bundle.after_error ?? '')
}

/**
 * A live check of an image the server has already checked returns that stored result (B4
 * cache by image SHA-256): say so, rather than present it as fresh.
 */
export function cachedNote(r: Pick<CheckResult, 'cached' | 'analysis_time'>, offset: OffsetSource): string | null {
  return r.cached
    ? `This image was already checked on ${dateTimeText(Date.parse(r.analysis_time), offset)}; showing that result. NOW and AFTER are as of then.`
    : null
}

/** An unsupported screenshot names the supported apps (E). */
function withSources(t: ReasonText, code: string | null, supported: readonly string[] | undefined): ReasonText {
  return code === 'unsupported_source'
    ? { what: t.what, next: `${supportedLine(supported)} ${t.next ?? ''}`.trim() }
    : t
}

export function resultView(r: CheckResult, offset: OffsetSource, supported?: readonly string[]): ResultView {
  const x = r.bundle.extraction
  const pair = x && x.ticker.value && x.quote_symbol.value ? `${x.ticker.value} / ${x.quote_symbol.value}` : null
  const a = r.state === 'DATED' ? r.bundle.after : null
  const printed = x?.price_usd.status === 'read' ? x.price_usd.raw : null
  return {
    badge: BADGES[r.state],
    headline: headline(r, offset),
    reason: r.state === 'CANT_DATE' ? withSources(reasonText(r.reason), r.reason, supported) : null,
    pair,
    source: r.source,
    then: a?.then
      ? {
          label: 'THEN',
          value: usd(a.then.price),
          note: `median of ${a.then.minutes} minute close${a.then.minutes === 1 ? '' : 's'} in the window${printed ? `; the screenshot shows ${printed}` : ''}`,
        }
      : null,
    now: a?.now ? { label: 'NOW', value: usd(a.now.price), note: `at ${dateTimeText(a.now.at * 1000, offset)}` } : null,
    after: a ? afterRows(a, offset) : [],
    afterCard: a ? afterCard(a, offset) : null,
    changeSince: a?.changeSince ?? null,
    afterNote:
      r.state !== 'DATED'
        ? null
        : !a
          ? (AFTER_ERRORS[r.bundle.after_error ?? ''] ?? 'What happened next is not available for this result.')
          : !a.then
            ? a.thenMissing === 'non_positive_price'
              ? "The record's minute closes inside the window are not positive prices, so THEN and the changes after it are not computed."
              : 'The record has no minute candles inside the window, so THEN and the changes after it are not computed.'
            : null,
    attribution: ATTRIBUTION,
    analysed: `Analysed ${dateTimeText(Date.parse(r.analysis_time), offset)}`,
  }
}

/**
 * THEN and NOW side by side only when both values fit on one line in half the screen: about
 * (width / 2 − 50) dp of text per card, at roughly 20 dp per display-size character times the
 * font scale. Otherwise stacked, so a price never wraps mid-number or is cut off.
 */
export function figuresLayout(values: readonly string[], fontScale: number, widthDp: number): 'row' | 'stack' {
  const maxChars = Math.floor((widthDp / 2 - 50) / (20 * fontScale))
  return values.some((v) => v.length > maxChars) ? 'stack' : 'row'
}

/** The liquidity row in one line (v3); the full account stays behind "Details" (liquidityRow). */
export function liquiditySummary(l: Liquidity): string {
  if (!l.available) return 'Not available for this DEX'
  if (l.events === 0) return 'No LP withdrawals recorded after the window'
  const plus = l.truncated ? '+' : ''
  return `${l.truncated ? 'At least ' : ''}${usdCompact(l.withdrawnUsd, l.truncated ? 'down' : 'nearest')} withdrawn in ${l.events}${plus} event${l.events === 1 && !plus ? '' : 's'}`
}
