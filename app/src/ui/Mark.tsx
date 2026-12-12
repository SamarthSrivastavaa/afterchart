/**
 * The Afterchart mark, drawn in code (no stock art): a soft black tile, a thin line that turns
 * into the aurora at one locked moment, and the cursor dot. The same geometry is exported as the
 * app icon and splash by scripts/export-icons.ts (MARK_SVG).
 */
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'

/** The mark in a 100 × 100 box: the before (grey), the after (aurora), the cursor. */
export const MARK_GEOMETRY = {
  before: 'M14 62 C24 60 28 48 36 50 C44 52 46 64 52 58',
  after: 'M52 58 C58 52 62 36 70 38 C78 40 80 30 88 26',
  cursor: { x: 52, y: 58 },
} as const

export function Mark({ size = 36, tile = true }: { size?: number; tile?: boolean }) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Defs>
        <LinearGradient id="aurora" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0" stopColor="#3CF2C9" />
          <Stop offset="1" stopColor="#0EA5A0" />
        </LinearGradient>
      </Defs>
      {tile ? (
        <Rect x={0} y={0} width={100} height={100} rx={28} fill="#101312" stroke="#262C2B" strokeWidth={2} />
      ) : null}
      <Path d={MARK_GEOMETRY.before} stroke="#808B88" strokeWidth={5} fill="none" strokeLinecap="round" />
      <Path d={MARK_GEOMETRY.after} stroke="url(#aurora)" strokeWidth={6} fill="none" strokeLinecap="round" />
      <Rect x={50.5} y={16} width={3} height={70} rx={1.5} fill="#3CF2C9" opacity={0.35} />
      <Circle cx={MARK_GEOMETRY.cursor.x} cy={MARK_GEOMETRY.cursor.y} r={7} fill="#3CF2C9" />
    </Svg>
  )
}
