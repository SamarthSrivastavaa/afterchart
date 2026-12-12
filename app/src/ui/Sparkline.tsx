/** A small line for list rows (v3): the result's real series, nothing drawn when there is none. */
import { useMemo } from 'react'
import Svg, { Path } from 'react-native-svg'
import { color } from '../theme/tokens'

export function Sparkline({
  points,
  width = 72,
  height = 28,
  tone = color.accent,
}: {
  points: readonly [number, number][] | null | undefined
  width?: number
  height?: number
  tone?: string
}) {
  const d = useMemo(() => {
    if (!points || points.length < 2) return null
    const t0 = points[0]![0]
    const t1 = points.at(-1)![0]
    const ps = points.map(([, p]) => p)
    const lo = Math.min(...ps)
    const hi = Math.max(...ps)
    return points
      .map(
        ([t, p], i) =>
          `${i ? 'L' : 'M'}${(((t - t0) / (t1 - t0 || 1)) * width).toFixed(1)} ${(2 + (1 - (p - lo) / (hi - lo || 1)) * (height - 4)).toFixed(1)}`,
      )
      .join(' ')
  }, [points, width, height])
  if (!d) return null
  return (
    <Svg width={width} height={height} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Path d={d} stroke={tone} strokeWidth={1.6} fill="none" strokeLinejoin="round" strokeLinecap="round" />
    </Svg>
  )
}
