import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { color, space, touch } from '../src/theme/tokens'

/** WCAG 2.x relative luminance and contrast ratio. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

describe('design tokens (docs/design.md)', () => {
  it('text and every semantic colour reach WCAG AA (4.5:1) on bg, surface1 and surface2', () => {
    for (const fg of [
      'text',
      'textSecondary',
      'textTertiary',
      'accent',
      'rise',
      'fall',
      'several',
      'cantDate',
    ] as const) {
      for (const bg of ['bg', 'surface1', 'surface2'] as const)
        expect(contrast(color[fg], color[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(color.onAccent, color.accent)).toBeGreaterThanOrEqual(4.5)
    // Documented exception: tertiary text is never used on surface3.
    expect(contrast(color.textTertiary, color.surface3)).toBeLessThan(4.5)
  })

  it('surfaces are near-black, never pure black, and rise by tint', () => {
    expect(color.bg).not.toBe('#000000')
    const l = [color.bg, color.surface1, color.surface2, color.surface3].map(luminance)
    expect([...l].sort((a, b) => a - b)).toEqual(l)
  })

  it('rise and fall differ in lightness too (colour-blind safe), and CANT_DATE is grey, not red', () => {
    expect(luminance(color.rise) - luminance(color.fall)).toBeGreaterThan(0.1)
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.cantDate.slice(i, i + 2), 16))
    expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(32)
  })

  it('8-point grid and 44 dp touch targets', () => {
    expect(Object.values(space).every((v) => v % 4 === 0)).toBe(true)
    expect(touch.min).toBeGreaterThanOrEqual(44)
  })

  it('global.css carries the same colours for HeroUI, in both variants', () => {
    const css = readFileSync(new URL('../src/global.css', import.meta.url), 'utf8')
    const pairs: Array<[string, string]> = [
      ['--background', color.bg],
      ['--surface', color.surface1],
      ['--surface-secondary', color.surface2],
      ['--surface-tertiary', color.surface3],
      ['--foreground', color.text],
      ['--muted', color.textSecondary],
      ['--accent', color.accent],
      ['--accent-foreground', color.onAccent],
      ['--success', color.rise],
      ['--danger', color.fall],
      ['--warning', color.several],
      ['--border', color.hairline],
    ]
    for (const [v, hex] of pairs)
      expect(
        css.match(new RegExp(`\\s${v}: (#[0-9A-Fa-f]{6});`, 'g'))?.map((m) => m.split(': ')[1]!.slice(0, 7)),
        v,
      ).toEqual([hex, hex])
  })
})
