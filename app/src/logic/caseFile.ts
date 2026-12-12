/**
 * How we know as a case file (v3 §8), from the evidence bundle only:
 * - what was read, numbered to match the outlines drawn on the screenshot;
 * - which pool, as counts the record holds and one row per pool;
 * - where it fits, as the share of window minutes where every number fits.
 * Nothing here is estimated: a step the record does not hold is left out.
 */
import type { Box, CheckResult, Extraction, NumberField, WindowEvidence } from '../api/types'
import type { FunnelStep } from './funnel'
import { intervalText } from './howWeKnow'
import { shortAddress } from './format'
import { rejectionText } from './reasons'

const NUMBER_FIELDS = [
  ['price_usd', 'Price', 'usd'],
  ['market_cap_usd', 'Market cap', 'usd'],
  ['change_m5', '5m change', 'pp'],
  ['change_h1', '1h change', 'pp'],
  ['change_h6', '6h change', 'pp'],
  ['change_h24', '24h change', 'pp'],
] as const

export interface ReadRow {
  key: string
  label: string
  /** As printed on the screenshot. */
  printed: string
  /** The interval the printed text stands for; null for the pair and for what was not used. */
  interval: string | null
  status: 'read' | 'unreadable'
  /** The number of its outline on the screenshot, when the parser kept a box for it. */
  marker: number | null
  note: string | null
  spoken: string
}

export interface Region {
  marker: number
  label: string
  box: Box
}

export interface ReadTable {
  rows: ReadRow[]
  regions: Region[]
  /** One line naming the fields the screenshot does not show; null when none are missing. */
  absent: string | null
}

const UNREAD_NOTE = 'Not read clearly, so not used'

export function readTable(x: Extraction | null): ReadTable {
  if (!x) return { rows: [], regions: [], absent: null }
  const rows: ReadRow[] = []
  const regions: Region[] = []
  const absent: string[] = []
  const mark = (label: string, box: Box | null | undefined, read: boolean): number | null => {
    if (!read || !box) return null
    const marker = regions.length + 1
    regions.push({ marker, label, box })
    return marker
  }

  if (x.ticker.status !== 'absent') {
    const read = x.ticker.status === 'read'
    const printed =
      read && x.ticker.value && x.quote_symbol.value
        ? `${x.ticker.value} / ${x.quote_symbol.value}`
        : (x.ticker.raw ?? '—')
    const marker = mark('Pair', x.ticker.box, read)
    rows.push({
      key: 'pair',
      label: 'Pair',
      printed,
      interval: null,
      status: read ? 'read' : 'unreadable',
      marker,
      note: read ? null : UNREAD_NOTE,
      spoken: read
        ? `Pair${marker ? `, outline ${marker}` : ''}: ${printed}`
        : `Pair: printed ${printed}, not read clearly, so not used`,
    })
  }

  for (const [key, label, unit] of NUMBER_FIELDS) {
    const f: NumberField = x[key]
    if (f.status === 'absent') {
      absent.push(label)
      continue
    }
    const printed = f.raw ?? '—'
    if (f.status === 'read' && f.interval) {
      const marker = mark(label, f.box, true)
      const interval = intervalText(f.interval, unit)
      rows.push({
        key,
        label,
        printed,
        interval,
        status: 'read',
        marker,
        note: null,
        spoken: `${label}${marker ? `, outline ${marker}` : ''}: printed ${printed}, stands for ${interval.replace(' … ', ' to ')}`,
      })
    } else {
      rows.push({
        key,
        label,
        printed,
        interval: null,
        status: 'unreadable',
        marker: null,
        note: UNREAD_NOTE,
        spoken: `${label}: printed ${printed}, not read clearly, so not used`,
      })
    }
  }
  return { rows, regions, absent: absent.length ? `Not on this screenshot: ${absent.join(', ')}` : null }
}

/**
 * Where a box falls in a frame showing the image with resizeMode "contain" (scaled to fit,
 * centred). Null when either size is unknown or the box does not fit the image.
 */
export function regionRect(
  image: { width: number; height: number },
  frame: { width: number; height: number },
  b: Box,
): { left: number; top: number; width: number; height: number } | null {
  if (!(image.width > 0 && image.height > 0 && frame.width > 0 && frame.height > 0)) return null
  // Boxes are in the server's raw pixels; one outside the displayed image means the phone shows it
  // rotated (EXIF), so the outline would land in the wrong place: leave it out.
  if (b.x1 > image.width * 1.01 || b.y1 > image.height * 1.01) return null
  const s = Math.min(frame.width / image.width, frame.height / image.height)
  const dx = (frame.width - image.width * s) / 2
  const dy = (frame.height - image.height * s) / 2
  return { left: dx + b.x0 * s, top: dy + b.y0 * s, width: (b.x1 - b.x0) * s, height: (b.y1 - b.y0) * s }
}

const plural = (n: number, one: string, many: string) => (n === 1 ? one : many)

/** Counts from the bundle: tokens sharing the ticker → pools found → searched → matched (or fitting). */
export function poolCounts(r: Pick<CheckResult, 'state' | 'windows' | 'bundle'>): FunnelStep[] {
  const c = r.bundle.candidates
  if (!c) return []
  const ticker = r.bundle.extraction?.ticker.value ?? null
  const steps: FunnelStep[] = [
    {
      count: c.sameTickerTokens,
      label: `${plural(c.sameTickerTokens, 'token', 'tokens')}${ticker ? ` named ${ticker}` : ''}`,
    },
  ]
  const found = c.candidates.length + c.rejected.length
  steps.push({ count: found, label: `${plural(found, 'pool', 'pools')} found` })
  const searched = r.bundle.search.filter((t) => t.status !== 'not_reached').length
  if (r.bundle.search.length) steps.push({ count: searched, label: 'searched' })
  const pools = new Set(r.windows.flatMap((w) => w.pools)).size
  if (r.state === 'DATED') steps.push({ count: pools, label: plural(pools, 'match', 'matching pools') })
  else if (r.state === 'SEVERAL')
    steps.push({ count: pools, label: plural(pools, 'fits a listed moment', 'fit a listed moment') })
  return steps
}

const TRACE_TEXT: Record<string, string> = {
  searched: 'Searched day, hour and minute',
  ruled_out: 'No day fits these numbers',
  days_only: 'Days fit; not searched further',
  not_reached: 'Not reached',
  too_many_hours: 'Too many matching hours to narrow down',
  incomplete: 'Too many hours without a record to narrow down',
  no_data: 'No record for the period',
}

export interface PoolRow {
  name: string
  dex: string
  pool: string
  tone: 'match' | 'searched' | 'not_used'
  tag: string
  reason: string
}

/** One row per pool: the ones the answer names first, then the others searched, then those not used. */
export function poolRows(r: Pick<CheckResult, 'state' | 'windows' | 'bundle'>): PoolRow[] {
  const c = r.bundle.candidates
  if (!c) return []
  const named = new Set(r.windows.flatMap((w) => w.pools))
  const matchTag = r.state === 'DATED' ? 'Match' : 'Fits'
  const used = c.candidates.map((p): PoolRow => {
    const t = r.bundle.search.find((x) => x.pool === p.pool)
    const hit = named.has(p.pool)
    return {
      name: p.name,
      dex: p.dex,
      pool: shortAddress(p.pool),
      tone: hit ? 'match' : 'searched',
      tag: hit ? matchTag : 'Searched',
      reason: t ? (TRACE_TEXT[t.status] ?? t.status) : 'Not searched: the check ended first',
    }
  })
  const notUsed = c.rejected.map((p): PoolRow => ({
    name: p.name,
    dex: p.dex,
    pool: shortAddress(p.pool),
    tone: 'not_used',
    tag: 'Not used',
    reason: rejectionText(p.reason),
  }))
  return [...used.filter((p) => p.tone === 'match'), ...used.filter((p) => p.tone !== 'match'), ...notUsed]
}

/** The fit bar: the share of the window's minutes at which every printed number fits. */
export function fitShare(e: Pick<WindowEvidence, 'fittingMinutes' | 'minutes'>): {
  fraction: number
  text: string
} {
  const fraction = e.minutes > 0 ? Math.min(1, Math.max(0, e.fittingMinutes / e.minutes)) : 0
  return {
    fraction,
    text: `${e.fittingMinutes} of ${e.minutes} ${plural(e.minutes, 'minute', 'minutes')} fit every number`,
  }
}
