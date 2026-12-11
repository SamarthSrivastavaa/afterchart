/** Errors and refusals: a friendly title, one line of reason, one action. Neutral, never alarm red. */
import { View } from 'react-native'
import { space } from '../theme/tokens'
import { ActionButton } from './ActionButton'
import { AppText } from './AppText'
import { Card } from './Card'

export function Notice({
  title,
  reason,
  action,
}: {
  title: string
  reason: string
  action?: { label: string; onPress: () => void }
}) {
  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <AppText variant="title" accessibilityRole="header">
          {title}
        </AppText>
        <AppText tone="textSecondary">{reason}</AppText>
      </View>
      {action ? <ActionButton label={action.label} onPress={action.onPress} kind="secondary" /> : null}
    </Card>
  )
}
