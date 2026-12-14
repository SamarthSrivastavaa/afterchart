/**
 * The Afterchart mark, drawn in code (no stock art): a soft black tile, a thin line that turns
 * into the aurora at one locked moment, and the cursor dot. The same geometry is exported as the
 * app icon and splash by scripts/export-icons.ts (geometry in theme/mark.ts).
 */
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg'
import { MARK_GEOMETRY } from '../theme/mark'
import { color } from '../theme/tokens'

export { MARK_GEOMETRY }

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
          <Stop offset="0" stopColor={color.accent} />
          <Stop offset="1" stopColor={color.accentDeep} />
        </LinearGradient>
      </Defs>
      {tile ? (
        <Rect
          x={0}
          y={0}
          width={100}
          height={100}
          rx={28}
          fill={color.surface1}
          stroke={color.hairline}
          strokeWidth={2}
        />
      ) : null}
      <Path d={MARK_GEOMETRY.before} stroke={color.textTertiary} strokeWidth={5} fill="none" strokeLinecap="round" />
      <Path d={MARK_GEOMETRY.after} stroke="url(#aurora)" strokeWidth={6} fill="none" strokeLinecap="round" />
      <Rect {...MARK_GEOMETRY.rail} rx={1.5} fill={color.accent} opacity={0.35} />
      <Circle cx={MARK_GEOMETRY.cursor.x} cy={MARK_GEOMETRY.cursor.y} r={7} fill={color.accent} />
    </Svg>
  )
}
