/**
 * One of THEN / NOW / AFTER: a label, the number as the hero, and a short note. The value wraps
 * rather than shrinking or being cut off (a price is never shown truncated); the card reads as
 * one sentence to a screen reader, its extra figure included.
 */
import type { ReactNode } from 'react'
import { View } from 'react-native'
import { space } from '../theme/tokens'
import { AppText } from './AppText'
import { Card } from './Card'

export function Figure({
  label,
  value,
  note,
  extra,
  spoken,
  inRow,
}: {
  label: string
  value: string
  note?: string | null
  extra?: ReactNode
  /** The whole card in words, e.g. "Price then: 0.002119 dollars. Median of 3 minute closes". */
  spoken: string
  inRow: boolean
}) {
  return (
    <Card style={inRow ? { flex: 1, minWidth: 0 } : null} accessible accessibilityLabel={spoken}>
      <AppText variant="label" tone="textSecondary">
        {label}
      </AppText>
      <AppText variant="display">{value}</AppText>
      {extra ? <View style={{ gap: space.xs }}>{extra}</View> : null}
      {note ? (
        <AppText variant="caption" tone="textTertiary">
          {note}
        </AppText>
      ) : null}
    </Card>
  )
}
