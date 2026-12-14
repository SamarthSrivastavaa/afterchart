/**
 * Design tokens, v3 (docs/design.md, builder's "EXPERIENCE OVERHAUL v3"). The single source for
 * colour, space, shape and motion. global.css mirrors the colours for HeroUI Native;
 * test/theme.test.ts checks AA contrast, colour-blind separation and the CSS mirror.
 */
export const color = {
  /** Pure-black canvas and three neutral card levels (elevation by tint, never shadows). */
  bg: '#000000',
  surface1: '#0F0F0F',
  surface2: '#181818',
  surface3: '#222222',
  hairline: '#262626',
  text: '#FFFFFF',
  textSecondary: '#A3A3A3',
  textTertiary: '#878787',
  /** Signature: one electric lime. Primary actions, DATED, the locked window. Used sparingly. */
  accent: '#CBFB45',
  accentDeep: '#A6DB21',
  onAccent: '#0A0A0A',
  /** Rise is mint, not the accent hue (separate under all colour-vision simulations). */
  rise: '#3CF2C9',
  fall: '#FF6B5E',
  several: '#F5B544',
  cantDate: '#939393',
} as const

export type ColorName = keyof typeof color

/** The three result states and their colour (CAN'T DATE is graphite, never red). */
export const stateColor = { DATED: color.accent, SEVERAL: color.several, CANT_DATE: color.cantDate } as const

/** The aurora gradient stops (accent → accentDeep), for primary actions, glows and the window band. */
export const aurora = [color.accent, color.accentDeep] as const

/** 4-point base, 8-point rhythm; cards breathe at 20–24. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const

export const radius = { card: 24, sheet: 28, chip: 16, button: 999, pill: 999 } as const

/** Translucent accent tints (lime) for glows, the window band and selected states. */
export const tint = {
  accent08: 'rgba(203,251,69,0.08)',
  accent14: 'rgba(203,251,69,0.14)',
  accent22: 'rgba(203,251,69,0.22)',
} as const

export const hairline = 1

/** Minimum touch target, primary button height, tab bar height and the raised centre button (dp). */
export const touch = { min: 44, primary: 56, tabBar: 64, centre: 64 } as const

/** Motion (ms); every animation has a reduced-motion fallback. */
export const motion = { fast: 150, base: 220, lock: 320, intro: 2000, introShort: 800 } as const

/** Text scales with the system setting up to this factor. */
export const MAX_FONT_SCALE = 1.3

/** Bundled font families (expo-font embeds them by file name). */
export const font = {
  regular: 'Inter-Regular',
  medium: 'Inter-Medium',
  semibold: 'Inter-SemiBold',
  bold: 'Inter-Bold',
  monoLight: 'JetBrainsMono-Light',
  mono: 'JetBrainsMono-Regular',
  monoMedium: 'JetBrainsMono-Medium',
} as const
