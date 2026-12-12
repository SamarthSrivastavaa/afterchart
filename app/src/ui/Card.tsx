/** A surface: elevation by tint (surface1 by default), a 1 px hairline, the card radius, 20 padding (v3). */
import { View, type ViewProps } from 'react-native'
import { color, hairline, radius, space } from '../theme/tokens'

export function Card({ level = 1, style, ...rest }: ViewProps & { level?: 1 | 2 }) {
  return (
    <View
      {...rest}
      style={[
        {
          backgroundColor: level === 1 ? color.surface1 : color.surface2,
          borderColor: color.hairline,
          borderWidth: hairline,
          borderRadius: radius.card,
          padding: space.xl,
          gap: space.sm,
        },
        style,
      ]}
    />
  )
}
