/**
 * Design tokens, v3 (docs/design.md, builder's "EXPERIENCE OVERHAUL v3"). The single source for
 * colour, space, shape and motion. global.css mirrors the colours for HeroUI Native;
 * test/theme.test.ts checks AA contrast, colour-blind separation and the CSS mirror.
 */
export const color = {
  /** True-black canvas and three soft card levels (elevation by tint, never shadows). */
  bg: '#030505',
  surface1: '#101312',
  surface2: '#161A19',
  surface3: '#1D2221',
  hairline: '#262C2B',
  text: '#F2F5F4',
  textSecondary: '#A6B0AD',
  textTertiary: '#808B88',
  /** Signature: the Seeker-like teal-mint aurora. Actions, DATED, the locked window, glows. */
  accent: '#3CF2C9',
  accentDeep: '#0EA5A0',
  onAccent: '#02110E',
  /** Rise is lime, not the accent hue (separate under all colour-vision simulations). */
  rise: '#B4E85A',
  fall: '#FF7468',
  several: '#F5B544',
  cantDate: '#8E9696',
} as const

export type ColorName = keyof typeof color

/** The three result states and their colour (CAN'T DATE is graphite, never red). */
export const stateColor = { DATED: color.accent, SEVERAL: color.several, CANT_DATE: color.cantDate } as const

/** The aurora gradient stops (accent → accentDeep), for primary actions, glows and the window band. */
export const aurora = [color.accent, color.accentDeep] as const

/** 4-point base, 8-point rhythm; cards breathe at 20–24. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const

export const radius = { card: 24, sheet: 28, chip: 16, button: 18, pill: 999 } as const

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
