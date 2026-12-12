/**
 * Glassy, lit illustrations drawn in code (v3 onboarding and states; no stock or generated art).
 * Each is a frosted panel on true black, one aurora glow behind it, and a line shape that says
 * the idea: a screenshot being shared, a moment locked in a window, the after drawn to NOW.
 * The lines are illustrations, not data, and carry no numbers. Decorative: hidden from screen readers.
 */
import {
  BlurMask,
  Canvas,
  Circle,
  Group,
  LinearGradient,
  Path,
  Rect,
  RoundedRect,
  Skia,
  vec,
} from '@shopify/react-native-skia'
import { useMemo } from 'react'
import { View } from 'react-native'
import { color } from '../theme/tokens'

export type GlassKind = 'share' | 'match' | 'after' | 'empty' | 'offline' | 'error'

/** A smooth illustrative line through (0..1, 0..1) knots, scaled to a box. */
function wave(x: number, y: number, w: number, h: number, knots: readonly [number, number][]) {
  const b = Skia.PathBuilder.Make()
  knots.forEach(([kx, ky], i) => {
    const px = x + kx * w
    const py = y + ky * h
    if (i === 0) b.moveTo(px, py)
    else {
      const [qx, qy] = knots[i - 1]!
      const mx = x + ((qx + kx) / 2) * w
      b.cubicTo(mx, y + qy * h, mx, py, px, py)
    }
  })
  return b.build()
}

const KNOTS: readonly [number, number][] = [
  [0, 0.7],
  [0.12, 0.55],
  [0.24, 0.62],
  [0.36, 0.35],
  [0.48, 0.45],
  [0.58, 0.3],
  [0.7, 0.5],
  [0.82, 0.4],
  [1, 0.2],
]

/** A frosted panel: a faint white gradient fill and a light hairline edge. */
function Glass({ x, y, w, h, r }: { x: number; y: number; w: number; h: number; r: number }) {
  return (
    <Group>
      <RoundedRect x={x} y={y} width={w} height={h} r={r}>
        <LinearGradient start={vec(x, y)} end={vec(x + w, y + h)} colors={['#FFFFFF1F', '#FFFFFF08']} />
      </RoundedRect>
      <RoundedRect x={x + 0.5} y={y + 0.5} width={w - 1} height={h - 1} r={r} style="stroke" strokeWidth={1}>
        <LinearGradient start={vec(x, y)} end={vec(x + w, y + h)} colors={['#FFFFFF40', '#FFFFFF0A']} />
      </RoundedRect>
    </Group>
  )
}

export function GlassArt({ kind, width, height = 240 }: { kind: GlassKind; width: number; height?: number }) {
  const w = Math.max(0, width)
  const h = height
  const art = useMemo(() => {
    if (w <= 0) return null
    const cx = w / 2
    const glow = { cx: cx + w * 0.12, cy: h * 0.4, r: Math.min(w, h) * 0.32 }
    if (kind === 'share') {
      const pw = Math.min(124, w * 0.36)
      const ph = pw * 1.75
      const px = cx - pw / 2 - w * 0.08
      const py = (h - ph) / 2
      return {
        glow,
        panels: [{ x: px, y: py, w: pw, h: ph, r: 18 }],
        dim: null,
        bright: wave(px + 14, py + ph * 0.3, pw - 28, ph * 0.3, KNOTS),
        band: null,
        dot: { x: px + pw + w * 0.14, y: h / 2, r: 18, ring: true },
      }
    }
    if (kind === 'match' || kind === 'after') {
      const gx = w * 0.08
      const gw = w * 0.84
      const gy = h * 0.18
      const gh = h * 0.64
      const line = wave(gx + 16, gy + 20, gw - 32, gh - 40, KNOTS)
      const bandX = gx + 16 + (gw - 32) * 0.42
      return {
        glow,
        panels: [{ x: gx, y: gy, w: gw, h: gh, r: 24 }],
        dim: kind === 'after' ? line : null,
        bright: kind === 'match' ? line : null,
        band: { x: bandX, y: gy + 10, w: (gw - 32) * 0.1, h: gh - 20 },
        clipFrom: kind === 'after' ? bandX : null,
        dot:
          kind === 'after'
            ? { x: gx + gw - 16, y: gy + 20 + (gh - 40) * 0.2, r: 5, ring: true }
            : { x: bandX + (gw - 32) * 0.05, y: gy + 20 + (gh - 40) * 0.42, r: 5, ring: true },
      }
    }
    // States: a smaller panel with a flat or broken line.
    const pw = Math.min(220, w * 0.7)
    const ph = h * 0.5
    const px = cx - pw / 2
    const py = (h - ph) / 2
    const flat: readonly [number, number][] =
      kind === 'error'
        ? [
            [0, 0.6],
            [0.3, 0.5],
            [0.45, 0.62],
          ]
        : [
            [0, 0.55],
            [0.5, 0.5],
            [1, 0.55],
          ]
    return {
      glow: { ...glow, cx },
      panels: [
        { x: px + 14, y: py - 14, w: pw - 28, h: ph, r: 18 },
        { x: px, y: py, w: pw, h: ph, r: 20 },
      ],
      dim: wave(px + 20, py + ph * 0.25, pw - 40, ph * 0.5, flat),
      bright: null,
      band: null,
      dot: kind === 'offline' ? { x: px + pw - 24, y: py + 22, r: 5, ring: false } : null,
    }
  }, [kind, w, h])

  return (
    <View
      style={{ width: w, height: h }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
    >
      {art ? (
        <Canvas style={{ width: w, height: h }}>
          {/* The one glow. */}
          <Circle cx={art.glow.cx} cy={art.glow.cy} r={art.glow.r} color={color.accentDeep} opacity={0.35}>
            <BlurMask blur={48} style="normal" />
          </Circle>
          {art.panels.map((p, i) => (
            <Glass key={i} {...p} />
          ))}
          {art.band ? (
            <Rect
              x={art.band.x}
              y={art.band.y}
              width={art.band.w}
              height={art.band.h}
              color={color.accent}
              opacity={0.22}
            />
          ) : null}
          {art.dim ? (
            <Path path={art.dim} style="stroke" strokeWidth={2} strokeCap="round" color={color.textTertiary} />
          ) : null}
          {art.dim && 'clipFrom' in art && art.clipFrom !== null && art.clipFrom !== undefined ? (
            <Group clip={Skia.XYWHRect(art.clipFrom, 0, w, h)}>
              <Path path={art.dim} style="stroke" strokeWidth={2.5} strokeCap="round" color={color.accent} />
            </Group>
          ) : null}
          {art.bright ? (
            <Path path={art.bright} style="stroke" strokeWidth={2.5} strokeCap="round" color={color.accent} />
          ) : null}
          {art.dot ? (
            <Group>
              {art.dot.ring ? (
                <Circle cx={art.dot.x} cy={art.dot.y} r={art.dot.r * 2.4} color={color.accent} opacity={0.25}>
                  <BlurMask blur={8} style="normal" />
                </Circle>
              ) : null}
              <Circle
                cx={art.dot.x}
                cy={art.dot.y}
                r={art.dot.r}
                color={kind === 'offline' ? color.several : color.accent}
              />
            </Group>
          ) : null}
        </Canvas>
      ) : null}
    </View>
  )
}
