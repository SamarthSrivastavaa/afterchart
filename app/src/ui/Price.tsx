/**
 * A hero price (v3): the whole part strong, the decimals lighter and smaller, tiny prices with a
 * small subscript zero count ($0.0₄4211), all in JetBrains Mono. Read aloud in words.
 */
import { Text, type TextStyle } from 'react-native'
import { priceParts, spokenUsd, usd } from '../logic/format'
import { color, font } from '../theme/tokens'
import { textScaling } from '../theme/type'

export function Price({ value, size = 40, tone = color.text }: { value: number; size?: number; tone?: string }) {
  const p = priceParts(value)
  const strong: TextStyle = {
    fontFamily: font.monoMedium,
    fontSize: size,
    lineHeight: Math.round(size * 1.15),
    color: tone,
    letterSpacing: -0.5,
  }
  const light: TextStyle = { fontFamily: font.monoLight, fontSize: Math.round(size * 0.62), color: tone, opacity: 0.72 }
  return (
    <Text
      {...textScaling}
      accessibilityLabel={spokenUsd(usd(value))}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.7}
      style={strong}
    >
      {p.sign}
      {p.whole}
      <Text style={light}>
        {p.point}
        {p.zeros ? (
          <>
            {p.zeros.lead}
            <Text style={{ fontSize: Math.round(size * 0.4) }}>{p.zeros.count}</Text>
          </>
        ) : null}
        {p.decimals}
      </Text>
    </Text>
  )
}
