/**
 * A change shown with its sign, an arrow and words, never by colour alone (docs/design.md).
 * `tone` picks the colour; the text carries the meaning.
 */
import { pct } from './format'

export interface SignedChange {
  /** `+25.0%` or `−12.3%` (true minus sign). */
  text: string
  arrow: '▲' | '▼' | ''
  tone: 'rise' | 'fall' | 'neutral'
  /** For screen readers: `up 25.0 percent`. */
  spoken: string
}

export function signedChange(fraction: number): SignedChange {
  const text = pct(fraction)
  const digits = text.replace(/^[+−-]/, '').replace('%', ' percent')
  if (text === pct(0) || /^[+−-]?0(\.0+)?%$/.test(text))
    return { text, arrow: '', tone: 'neutral', spoken: `no change, ${digits}` }
  return fraction > 0
    ? { text, arrow: '▲', tone: 'rise', spoken: `up ${digits}` }
    : { text, arrow: '▼', tone: 'fall', spoken: `down ${digits}` }
}
