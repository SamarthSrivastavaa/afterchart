/** All text goes through here: the type scale, capped font scaling, and a token colour. */
import { Text, type TextProps } from 'react-native'
import { color, type ColorName } from '../theme/tokens'
import { text, textScaling, type TextVariant } from '../theme/type'

export interface AppTextProps extends TextProps {
  variant?: TextVariant
  tone?: ColorName
  /** Numbers: tabular figures inside running text. */
  figures?: boolean
}

export function AppText({ variant = 'body', tone = 'text', figures = false, style, ...rest }: AppTextProps) {
  return (
    <Text
      {...textScaling}
      {...rest}
      style={[text[variant], figures ? text.figure : null, { color: color[tone] }, style]}
    />
  )
}
