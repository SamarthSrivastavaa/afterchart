import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { color, radius, space, touch } from '../src/theme/tokens'

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const rgb = (hex: string) => [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number]
const luminance = (hex: string) => {
  const [r, g, b] = rgb(hex)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Machado et al. 2009, severity 1.0 (linear RGB). */
const CVD: Record<string, number[][]> = {
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}
function lab([r, g, b]: number[]): number[] {
  const X = (0.4124 * r! + 0.3576 * g! + 0.1805 * b!) / 0.95047
  const Y = 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  const Z = (0.0193 * r! + 0.1192 * g! + 0.9505 * b!) / 1.08883
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116)
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))]
}
const simulate = (hex: string, m: number[][]) => m.map((row) => Math.min(1, Math.max(0, row[0]! * rgb(hex)[0] + row[1]! * rgb(hex)[1] + row[2]! * rgb(hex)[2])))
const deltaE = (a: string, b: string, m: number[][]) => {
  const [x, y] = [lab(simulate(a, m)), lab(simulate(b, m))]
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!)
}

describe('design tokens v3 (docs/design.md)', () => {
  it('text and every semantic colour reach WCAG AA (4.5:1) on the canvas and the first two card levels', () => {
    for (const fg of ['text', 'textSecondary', 'textTertiary', 'accent', 'rise', 'fall', 'several', 'cantDate'] as const) {
      for (const bg of ['bg', 'surface1', 'surface2'] as const) expect(contrast(color[fg], color[bg]), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
    expect(contrast(color.onAccent, color.accent)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(color.onAccent, color.accentDeep)).toBeGreaterThanOrEqual(4.5)
  })

  it('the accent and rise stay distinct for colour-blind users (ΔE ≥ 30 in every simulation)', () => {
    for (const [k, m] of Object.entries(CVD)) expect(deltaE(color.accent, color.rise, m), k).toBeGreaterThanOrEqual(30)
    // Rise and fall always carry a sign and an arrow too; their colours still differ (ΔE ≥ 20).
    for (const [k, m] of Object.entries(CVD)) expect(deltaE(color.rise, color.fall, m), k).toBeGreaterThanOrEqual(20)
  })

  it('true-black canvas, cards rising by tint; CAN’T DATE graphite, never red', () => {
    expect(luminance(color.bg)).toBeLessThan(0.003)
    const l = [color.bg, color.surface1, color.surface2, color.surface3].map(luminance)
    expect([...l].sort((a, b) => a - b)).toEqual(l)
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.cantDate.slice(i, i + 2), 16))
    expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(16)
  })

  it('card radius 24–28, chips 16, padding 20–24, 44 dp touch targets', () => {
    expect(radius.card).toBeGreaterThanOrEqual(24)
    expect(radius.sheet).toBeLessThanOrEqual(28)
    expect(radius.chip).toBe(16)
    expect([space.xl, space.xxl]).toEqual([20, 24])
    expect(touch.min).toBeGreaterThanOrEqual(44)
  })

  it('global.css carries the same colours for HeroUI, in both variants', () => {
    const css = readFileSync(new URL('../src/global.css', import.meta.url), 'utf8')
    const pairs: Array<[string, string]> = [
      ['--background', color.bg], ['--surface', color.surface1], ['--surface-secondary', color.surface2], ['--surface-tertiary', color.surface3],
      ['--foreground', color.text], ['--muted', color.textSecondary], ['--accent', color.accent], ['--accent-foreground', color.onAccent],
      ['--success', color.rise], ['--danger', color.fall], ['--warning', color.several], ['--border', color.hairline],
    ]
    for (const [v, hex] of pairs) expect(css.match(new RegExp(`\\s${v}: (#[0-9A-Fa-f]{6});`, 'g'))?.map((m) => m.split(': ')[1]!.slice(0, 7)), v).toEqual([hex, hex])
  })

  it('fonts are bundled with their licences', () => {
    for (const f of ['Inter-Regular', 'Inter-SemiBold', 'Inter-Bold', 'JetBrainsMono-Regular', 'JetBrainsMono-Medium']) {
      expect(readFileSync(new URL(`../assets/fonts/${f}.ttf`, import.meta.url)).length, f).toBeGreaterThan(100_000)
    }
    expect(readFileSync(new URL('../assets/fonts/Inter-LICENSE.txt', import.meta.url), 'utf8')).toMatch(/SIL Open Font License/i)
    expect(readFileSync(new URL('../assets/fonts/JetBrainsMono-OFL.txt', import.meta.url), 'utf8')).toMatch(/SIL Open Font License/i)
  })
})
