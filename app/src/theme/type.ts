/**
 * Text styles, v4 (UI polish, Dec 14). Inter everywhere, numbers in Inter with tabular figures
 * (big clean numerals, like a trading app); JetBrains Mono only for hashes and keys. Weights come
 * from the font file, not fontWeight (Android renders bundled static fonts by family name).
 */
import type { TextStyle } from 'react-native'
import { font, MAX_FONT_SCALE } from './tokens'

const tabular: TextStyle['fontVariant'] = ['tabular-nums']

export const text = {
  /** Hero numbers (prices, the dated time): large, tight; decimals are drawn lighter by <Price>. */
  hero: { fontFamily: font.semibold, fontSize: 40, lineHeight: 46, letterSpacing: -1.2, fontVariant: tabular },
  /** Older name for hero. */
  display: { fontFamily: font.semibold, fontSize: 32, lineHeight: 38, letterSpacing: -0.8, fontVariant: tabular },
  /** Stat values. */
  stat: { fontFamily: font.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3, fontVariant: tabular },
  largeTitle: { fontFamily: font.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  headline: { fontFamily: font.semibold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3 },
  title: { fontFamily: font.semibold, fontSize: 16, lineHeight: 22, letterSpacing: -0.1 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: font.medium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: font.medium, fontSize: 11, lineHeight: 14, letterSpacing: 0.9, textTransform: 'uppercase' },
  caption: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: font.mono, fontSize: 13, lineHeight: 18 },
  monoSmall: { fontFamily: font.mono, fontSize: 12, lineHeight: 16 },
  /** Any number inside running text: the same family, tabular figures. */
  figure: { fontVariant: tabular },
} as const satisfies Record<string, TextStyle>

export type TextVariant = keyof typeof text

/** Props every Text gets: scaling capped at 130 %. */
export const textScaling = { allowFontScaling: true, maxFontSizeMultiplier: MAX_FONT_SCALE } as const
