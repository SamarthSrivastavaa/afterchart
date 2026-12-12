/**
 * The share card (v3 §7): a 9:16 image of one result, made on the phone. Everything on it comes
 * from the result: the verdict sentence (the same deterministic template as the Result screen,
 * in UTC only, since the image travels), THEN / NOW / change from AFTER when it exists, the real
 * series when the bundle has one, and a saved sample's label. Pure.
 */
import type { CheckResult } from '../api/types'
import { signedChange } from './change'
import { usd } from './format'
import { verdict } from './verdict'

export interface ShareFigure {
  label: string
  value: string
  tone?: 'rise' | 'fall' | 'neutral'
}

export interface ShareCardModel {
  state: CheckResult['state']
  badge: string
  pair: string | null
  /** `Taken Dec 5, 09:20–09:23 UTC`, or the state's sentence. */
  headline: string
  detail: string | null
  figures: ShareFigure[]
  series: { points: [number, number][]; window: { start: number; end: number } } | null
  /** "Saved sample · analysed …" when the result is a saved sample; null otherwise. */
  saved: string | null
  attribution: 'Data: CoinGecko'
  tagline: 'Every chart has an after'
  /** The same in one line, for when an image cannot be shared. */
  message: string
}

const plain = (s: string) => s.replace(/⁠/g, '').replace(/ /g, ' ')

export function shareCard(r: CheckResult, nowMs: number, savedLabel: string | null): ShareCardModel {
  const v = verdict(r, 0, nowMs)
  const x = r.bundle.extraction
  const pair = x?.ticker.value && x.quote_symbol.value ? `${x.ticker.value} / ${x.quote_symbol.value}` : null
  const headline = plain(v.kicker ? `${v.kicker} ${v.title}` : v.title)
  const a = r.state === 'DATED' ? r.bundle.after : null
  const figures: ShareFigure[] = []
  if (a?.then) figures.push({ label: 'THEN', value: usd(a.then.price) })
  if (a?.now) figures.push({ label: 'NOW', value: usd(a.now.price) })
  const change = a?.changeSince != null && a.then && a.now ? signedChange(a.changeSince) : null
  if (change) figures.push({ label: 'Since THEN', value: change.text, tone: change.tone })
  const chart = r.state === 'DATED' ? (r.bundle.chart ?? null) : null
  const series = chart && chart.points.length >= 2 ? chart : null

  const lead = pair ? `${pair}: ${headline.charAt(0).toLowerCase()}${headline.slice(1)}` : headline
  const figs =
    a?.then && a.now ? ` THEN ${usd(a.then.price)}, NOW ${usd(a.now.price)}${change ? ` (${change.text})` : ''}.` : ''
  const message = `${lead}.${v.detail ? ` ${v.detail}` : ''}${figs}${savedLabel ? ` ${savedLabel}.` : ''} Data: CoinGecko. Every chart has an after.`

  return {
    state: r.state,
    badge: v.badge,
    pair,
    headline,
    detail: v.detail,
    figures,
    series,
    saved: savedLabel,
    attribution: 'Data: CoinGecko',
    tagline: 'Every chart has an after',
    message,
  }
}
