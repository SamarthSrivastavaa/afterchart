/**
 * Design tokens (docs/design.md). The single source for colour, space, shape and motion.
 * global.css mirrors the colours onto HeroUI Native's variables; test/theme.test.ts keeps
 * the two in step and checks WCAG AA contrast.
 */
export const color = {
  bg: '#0B0D10',
  surface1: '#12161B',
  surface2: '#191E25',
  surface3: '#212732',
  hairline: '#2A313B',
  text: '#F1F3F6',
  textSecondary: '#A9B2BE',
  textTertiary: '#7F8997',
  accent: '#7DA6FF',
  onAccent: '#0B0D10',
  rise: '#3FD49A',
  fall: '#FF7A7A',
  several: '#F2B84B',
  cantDate: '#9AA3AF',
} as const

export type ColorName = keyof typeof color

/** The three result states and their colour (docs/design.md: CAN'T DATE is grey, never red). */
export const stateColor = { DATED: color.accent, SEVERAL: color.several, CANT_DATE: color.cantDate } as const

/** 8-point grid. */
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const

export const radius = { card: 14, sheet: 16, chip: 999 } as const

export const hairline = 1

/** Minimum touch target and the primary button height (dp). */
export const touch = { min: 44, primary: 52 } as const

/** Motion (ms); every animation is skipped when the system asks for reduced motion. */
export const motion = { fast: 150, base: 200, lock: 250 } as const

/** Text scales with the system setting up to this factor (docs/design.md, dynamic type). */
export const MAX_FONT_SCALE = 1.3
/** Above this font scale, or below this width, the THEN / NOW / AFTER cards stack. */
export const STACK_FONT_SCALE = 1.15
export const STACK_WIDTH_DP = 360
