/** Text styles (docs/design.md, "Type"). Numbers always use tabular figures. */
import type { TextStyle } from 'react-native'
import { MAX_FONT_SCALE } from './tokens'

const TABULAR: TextStyle['fontVariant'] = ['tabular-nums']

export const text = {
  display: { fontSize: 34, lineHeight: 40, fontWeight: '600', fontVariant: TABULAR },
  headline: { fontSize: 22, lineHeight: 28, fontWeight: '600' },
  title: { fontSize: 17, lineHeight: 24, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 22, fontWeight: '400' },
  label: { fontSize: 12, lineHeight: 16, fontWeight: '600', letterSpacing: 0.6, textTransform: 'uppercase' },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '400' },
  mono: { fontSize: 13, lineHeight: 18, fontWeight: '400', fontFamily: 'monospace' },
  /** Any number inside running text. */
  figure: { fontVariant: TABULAR },
} as const satisfies Record<string, TextStyle>

export type TextVariant = keyof typeof text

/** Props every Text gets: scaling capped at 130 %. */
export const textScaling = { allowFontScaling: true, maxFontSizeMultiplier: MAX_FONT_SCALE } as const
