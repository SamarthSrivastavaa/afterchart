/**
 * "How we know" (T24): every item of B6 and B8 from the evidence bundle, as plain sections.
 * Each printed interval sits beside CoinGecko's range at the window; every candidate pool
 * appears, rejected ones with their reason; then the calls and the method version.
 * Pure: HowWeKnow.tsx renders these lists.
 */
import type { Bundle, CheckResult, EvidenceRow, Extraction, NumberField, PoolTrace } from '../api/types'
import { dateTimeText, dayDateText, plainDecimal, shortAddress, usd, type OffsetSource } from './format'
import { rejectionText } from './reasons'

export interface Line {
  label: string
  value: string
  note?: string | null
}

export interface Section {
  title: string
  /** One sentence on what this section shows. */
  intro: string
  lines: Line[]
}

const FIELD_LABELS: Record<string, string> = {
  price_usd: 'Price',
  market_cap_usd: 'Market cap',
  change_m5: '5m change',
  change_h1: '1h change',
  change_h6: '6h change',
  change_h24: '24h change',
  level: 'Price',
  m5: '5m change',
  h1: '1h change',
  h6: '6h change',
  h24: '24h change',
}

const STATUS: Record<NumberField['status'], string> = {
  read: 'read by both passes',
  unreadable: 'not read clearly (not used)',
  absent: 'not on this screenshot',
}

/** x to `digits` significant digits, rounded down (`dir` −1) or up (+1), so an interval never shrinks when shown. */
export function outward(x: number, digits: number, dir: -1 | 1): string {
  if (!Number.isFinite(x)) return '—'
  if (x === 0) return '0'
  const scale = 10 ** (digits - 1 - Math.floor(Math.log10(Math.abs(x))))
  // A value already on the grid (up to float noise) is shown as is.
  const exact = Math.round(x * scale) / scale
  const v =
    Math.abs(exact - x) <= Math.abs(x) * 1e-12
      ? exact
      : (dir < 0 ? Math.floor(x * scale) : Math.ceil(x * scale)) / scale
  return plainDecimal(Number(v.toPrecision(digits)), digits - 1 - Math.floor(Math.log10(Math.abs(v))))
}

export function intervalText(iv: [number, number], unit: 'usd' | 'pp'): string {
  const d = unit === 'usd' ? 6 : 4
  const a = outward(iv[0], d, -1)
  const b = outward(iv[1], d, 1)
  return unit === 'usd' ? `$${a} … $${b}` : `${a} … ${b} pp`
}

function printedSection(x: Extraction): Section {
  const keys = ['price_usd', 'market_cap_usd', 'change_m5', 'change_h1', 'change_h6', 'change_h24'] as const
  const lines: Line[] = []
  if (x.ticker.value || x.ticker.raw)
    lines.push({
      label: 'Pair',
      value:
        x.ticker.value && x.quote_symbol.value ? `${x.ticker.value} / ${x.quote_symbol.value}` : (x.ticker.raw ?? '—'),
      note: x.ticker.status === 'read' ? 'read by both passes' : 'not read clearly',
    })
  for (const k of keys) {
    const f = x[k]
    const unit = k.startsWith('change') ? 'pp' : 'usd'
    lines.push({
      label: FIELD_LABELS[k]!,
      value: f.raw ?? '—',
      note:
        f.status === 'read' && f.interval
          ? `${STATUS.read}; as an interval ${intervalText(f.interval, unit)}`
          : STATUS[f.status],
    })
  }
  for (const a of x.address_fragments) lines.push({ label: 'Address on screen', value: a.raw, note: null })
  return {
    title: 'What the screenshot shows',
    intro:
      'Each number is read twice (the whole image, then the header enlarged) and used only when both readings agree. A printed number stands for every value that rounds to it, so it becomes an interval.',
    lines,
  }
}

function candidatesSection(b: Bundle): Section | null {
  const c = b.candidates
  if (!c) return null
  const lines: Line[] = [
    ...c.candidates.map((p) => ({ label: `${p.name}`, value: shortAddress(p.pool), note: `${p.dex}; searched` })),
    ...c.rejected.map((p) => ({
      label: `${p.name}`,
      value: shortAddress(p.pool),
      note: `${p.dex}; not used: ${rejectionText(p.reason)}`,
    })),
  ]
  return {
    title: 'Which pool',
    intro: `${c.sameTickerTokens} token${c.sameTickerTokens === 1 ? '' : 's'} in CoinGecko's on-chain data share this ticker. Every pool found is listed; those not searched say why.`,
    lines,
  }
}

function evidenceLine(r: EvidenceRow, anyFit: boolean): Line {
  const data = r.data
    ? `${intervalText(r.data, r.unit)} (checked at ${r.checked} minute${r.checked === 1 ? '' : 's'})`
    : anyFit
      ? 'not checked: the record has no candle for it at the minutes that fit'
      : 'no minute of this window fits every number for this pool'
  return {
    label: FIELD_LABELS[r.field]!,
    value: `printed ${intervalText(r.printed, r.unit)}`,
    note: `CoinGecko at the window: ${data}; compared with the printed interval widened to ${intervalText(r.widened, r.unit)}`,
  }
}

function fingerprintSections(b: Bundle, offset: OffsetSource): Section[] {
  return (b.evidence ?? []).map((e, i, all) => ({
    title: all.length > 1 ? `Fingerprint, window ${i + 1} of ${all.length}` : 'Fingerprint',
    intro: `Each printed number beside the range CoinGecko's minute candles give for pool ${shortAddress(e.pool)} from ${dateTimeText(Date.parse(e.start), offset)} to ${dateTimeText(Date.parse(e.end) + 60_000, offset)}, over the ${e.fittingMinutes} of ${e.minutes} minutes where every number fits at that same minute.${e.weaker_fit ? ` This window fits only with the tolerances widened ${e.toleranceFactor}×, so it is listed as a possibility, not a match.` : ''}`,
    lines: e.rows.map((r) => evidenceLine(r, e.fittingMinutes > 0)),
  }))
}

/** What happened to each candidate pool in the search, in plain words. */
const STATUS_TEXT: Record<PoolTrace['status'], string> = {
  searched: 'searched',
  ruled_out: 'no day fits these numbers',
  days_only: 'days fit; not searched further',
  not_reached: 'not reached',
  too_many_hours: 'too many matching hours to narrow down',
  incomplete: 'too many hours without a record to narrow down',
  no_data: 'no record for the period',
}

function searchSection(b: Bundle, offset: OffsetSource): Section | null {
  if (!b.search.length) return null
  return {
    title: 'Where it looked',
    intro: 'Day by day, then hour by hour, then minute by minute, keeping only the periods where every number can fit.',
    lines: b.search.map((t) => ({
      label: shortAddress(t.pool),
      value: STATUS_TEXT[t.status] ?? t.status,
      note: [
        t.searchedFrom !== null && t.searchedTo !== null
          ? `UTC days ${dayDateText(t.searchedFrom * 1000)} to ${dayDateText(t.searchedTo * 1000)}`
          : null,
        `${t.feasibleDays.length} day${t.feasibleDays.length === 1 ? '' : 's'} and ${t.feasibleHours.length} hour${t.feasibleHours.length === 1 ? '' : 's'} could fit`,
        `${t.calls} data call${t.calls === 1 ? '' : 's'}`,
      ]
        .filter(Boolean)
        .join('; '),
    })),
  }
}

function afterSection(b: Bundle): Section | null {
  const a = b.after
  if (!a) return null
  return {
    title: 'What happened next: definitions',
    intro: a.then
      ? `THEN is ${usd(a.then.price)}, the median of ${a.then.minutes} minute closes in the window.`
      : 'THEN could not be computed.',
    lines: Object.entries(a.definitions).map(([k, v]) => ({ label: k.replace(/_/g, ' '), value: v })),
  }
}

function recordSection(r: CheckResult, offset: OffsetSource): Section {
  const b = r.bundle
  return {
    title: 'The record',
    intro:
      'Everything above is in the evidence bundle; its hash identifies it, and the method version names the exact code and settings.',
    lines: [
      { label: 'Method version', value: String(b.method_version) },
      { label: 'Analysed', value: dateTimeText(Date.parse(b.analysis_time), offset) },
      {
        label: 'Data calls',
        value: String(b.data_calls.length),
        note: b.data_calls.length
          ? [...new Set(b.data_calls.map((c) => c.path.replace(/\/[1-9A-HJ-NP-Za-km-z]{32,44}/g, '/…')))].join(', ')
          : null,
      },
      { label: 'Bundle hash', value: r.bundle_hash },
      { label: 'Image hash (SHA-256)', value: String(b.image_sha256) },
      { label: 'Data', value: 'CoinGecko' },
    ],
  }
}

export function howWeKnow(r: CheckResult, offset: OffsetSource): Section[] {
  const b = r.bundle
  return [
    ...(b.extraction ? [printedSection(b.extraction)] : []),
    ...[candidatesSection(b)].filter((s): s is Section => s !== null),
    ...fingerprintSections(b, offset),
    ...[searchSection(b, offset), afterSection(b)].filter((s): s is Section => s !== null),
    recordSection(r, offset),
  ]
}

// ---- structured views for the How we know screen (T24 design) ----------------------------

const PRINTED_KEY: Record<
  EvidenceRow['field'],
  keyof Pick<Extraction, 'price_usd' | 'change_m5' | 'change_h1' | 'change_h6' | 'change_h24'>
> = {
  level: 'price_usd',
  m5: 'change_m5',
  h1: 'change_h1',
  h6: 'change_h6',
  h24: 'change_h24',
}

export type Verdict = 'fits' | 'not_checked' | 'no_fit'

export interface EvidenceTableRow {
  field: string
  /** As printed on the screenshot (`$0.002119`, `+25.80%`). */
  printed: string
  /** The interval that printed text stands for. */
  interval: string
  /** CoinGecko's range at the window's fitting minutes, or why there is none. */
  record: string
  verdict: Verdict
  /** For screen readers, the whole row in one sentence. */
  spoken: string
}

export interface EvidenceTable {
  title: string
  /** When and which pool, in words (UTC and local). */
  subtitle: string
  /** Shown for a window that fits only with widened tolerances. */
  caveat: string | null
  rows: EvidenceTableRow[]
}

/**
 * One table per listed window: printed value → interval → CoinGecko's range, and a verdict.
 * ✓ (fits): CoinGecko's range at the minutes where every number fits overlaps the interval
 * widened by the method's tolerance. — (not_checked): the record has no candle for it there.
 * ✗ (no_fit): no minute of the window fits every number (only in listed near-misses).
 */
export function evidenceTables(r: CheckResult, offset: OffsetSource): EvidenceTable[] {
  const x = r.bundle.extraction
  return (r.bundle.evidence ?? []).map((e, i, all) => ({
    title: all.length > 1 ? `Window ${i + 1} of ${all.length}` : 'At the dated window',
    subtitle: `${dateTimeText(Date.parse(e.start), offset)} to ${dateTimeText(Date.parse(e.end) + 60_000, offset)}, pool ${shortAddress(e.pool)}; ${e.fittingMinutes} of ${e.minutes} minutes fit every number`,
    caveat: e.weaker_fit
      ? `Fits only with the tolerances widened ${e.toleranceFactor}×: listed as a possibility, not a match.`
      : null,
    rows: e.rows.map((row) => {
      const label = FIELD_LABELS[row.field]!
      const printed = x?.[PRINTED_KEY[row.field]].raw ?? '—'
      const interval = intervalText(row.printed, row.unit)
      const verdict: Verdict = e.fittingMinutes === 0 ? 'no_fit' : row.data ? 'fits' : 'not_checked'
      const record = row.data
        ? `${intervalText(row.data, row.unit)} over ${row.checked} minute${row.checked === 1 ? '' : 's'}`
        : verdict === 'not_checked'
          ? 'no candle at the fitting minutes'
          : 'no minute fits every number'
      const said = verdict === 'fits' ? 'fits' : verdict === 'not_checked' ? 'not checked' : 'does not fit'
      return {
        field: label,
        printed,
        interval,
        record,
        verdict,
        spoken: `${label}: printed ${printed}, interval ${interval}, CoinGecko ${record}: ${said}`,
      }
    }),
  }))
}

export interface CandidateItem {
  name: string
  dex: string
  pool: string
  /** Plain words: why a pool was not used, or what the search found in it. */
  reason: string | null
}

export function candidatesView(b: Bundle): { intro: string; used: CandidateItem[]; notUsed: CandidateItem[] } | null {
  const c = b.candidates
  if (!c) return null
  return {
    intro: `${c.sameTickerTokens} token${c.sameTickerTokens === 1 ? '' : 's'} in CoinGecko's on-chain data share this ticker. Every pool found is listed, with what happened to it.`,
    used: c.candidates.map((p) => {
      const t = b.search.find((x) => x.pool === p.pool)
      return {
        name: p.name,
        dex: p.dex,
        pool: shortAddress(p.pool),
        reason: t ? STATUS_TEXT[t.status] : 'not searched: the check ended before the search',
      }
    }),
    notUsed: c.rejected.map((p) => ({
      name: p.name,
      dex: p.dex,
      pool: shortAddress(p.pool),
      reason: rejectionText(p.reason),
    })),
  }
}

/** The data calls, newest last: what was asked (addresses shortened) and when (UTC and local). */
export function dataCallsView(b: Bundle, offset: OffsetSource): { what: string; at: string }[] {
  return b.data_calls.map((c) => ({
    what: c.path.replace(/[1-9A-HJ-NP-Za-km-z]{32,44}/g, (a) => shortAddress(a)),
    at: dateTimeText(Date.parse(c.fetched_at), offset),
  }))
}
