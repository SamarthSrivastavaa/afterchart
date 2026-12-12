/**
 * Text styles, v3 (docs/design.md, "Type"). Inter for the interface; JetBrains Mono for every
 * number (tabular by design). Weights come from the font file, not fontWeight (Android renders
 * bundled static fonts by family name).
 */
import type { TextStyle } from 'react-native'
import { font, MAX_FONT_SCALE } from './tokens'

export const text = {
  /** Hero numbers (prices, changes): mono, large; decimals are drawn lighter by <Price>. */
  hero: { fontFamily: font.monoMedium, fontSize: 40, lineHeight: 46, letterSpacing: -0.5 },
  /** Older name for hero (kept while screens move to v3). */
  display: { fontFamily: font.monoMedium, fontSize: 34, lineHeight: 40 },
  /** Stat tiles. */
  stat: { fontFamily: font.monoMedium, fontSize: 24, lineHeight: 30 },
  largeTitle: { fontFamily: font.bold, fontSize: 30, lineHeight: 36, letterSpacing: -0.4 },
  headline: { fontFamily: font.semibold, fontSize: 22, lineHeight: 28, letterSpacing: -0.2 },
  title: { fontFamily: font.semibold, fontSize: 17, lineHeight: 24 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: font.medium, fontSize: 15, lineHeight: 22 },
  label: { fontFamily: font.semibold, fontSize: 12, lineHeight: 16, letterSpacing: 0.6, textTransform: 'uppercase' },
  caption: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  mono: { fontFamily: font.mono, fontSize: 13, lineHeight: 18 },
  monoSmall: { fontFamily: font.mono, fontSize: 12, lineHeight: 16 },
  /** Any number inside running text. */
  figure: { fontFamily: font.mono },
} as const satisfies Record<string, TextStyle>

export type TextVariant = keyof typeof text

/** Props every Text gets: scaling capped at 130 %. */
export const textScaling = { allowFontScaling: true, maxFontSizeMultiplier: MAX_FONT_SCALE } as const
