/**
 * A hero price: the whole part strong, the decimals lighter, tiny prices with a small subscript
 * zero count ($0.0₄4211), in Inter with tabular figures. Read aloud in words.
 */
import { Text, type TextStyle } from 'react-native'
import { priceParts, spokenUsd, usd } from '../logic/format'
import { color, font } from '../theme/tokens'
import { textScaling } from '../theme/type'

export function Price({ value, size = 40, tone = color.text }: { value: number; size?: number; tone?: string }) {
  const p = priceParts(value)
  const strong: TextStyle = {
    fontFamily: font.semibold,
    fontSize: size,
    lineHeight: Math.round(size * 1.18),
    color: tone,
    letterSpacing: -size * 0.03,
    fontVariant: ['tabular-nums'],
  }
  const light: TextStyle = { fontFamily: font.regular, color: tone, opacity: 0.55 }
  return (
    <Text
      {...textScaling}
      accessibilityLabel={spokenUsd(usd(value))}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      style={strong}
    >
      {p.sign}
      {p.whole}
      <Text style={light}>
        {p.point}
        {p.zeros ? (
          <>
            {p.zeros.lead}
            <Text style={{ fontSize: Math.round(size * 0.5) }}>{p.zeros.count}</Text>
          </>
        ) : null}
        {p.decimals}
      </Text>
    </Text>
  )
}
