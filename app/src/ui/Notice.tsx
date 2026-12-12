/**
 * Errors, refusals and empty states (v3 §13): a lit glass illustration drawn in code, a title, one
 * line of reason, a primary and a secondary action. Neutral, never alarm red.
 */
import { View, useWindowDimensions } from 'react-native'
import { space } from '../theme/tokens'
import { ActionButton } from './ActionButton'
import { AppText } from './AppText'
import { Card } from './Card'
import { GlassArt, type GlassKind } from './GlassArt'

export interface NoticeAction {
  label: string
  onPress: () => void
}

export function Notice({
  title,
  reason,
  action,
  secondary,
  art = 'error',
}: {
  title: string
  reason: string
  action?: NoticeAction
  secondary?: NoticeAction
  art?: GlassKind
}) {
  const { width } = useWindowDimensions()
  return (
    <Card style={{ gap: space.lg, alignItems: 'stretch' }}>
      <View style={{ alignItems: 'center' }}>
        <GlassArt kind={art} width={Math.min(320, width - space.lg * 2 - space.xl * 2)} height={140} />
      </View>
      <View style={{ gap: space.xs }}>
        <AppText variant="title" accessibilityRole="header" style={{ textAlign: 'center' }}>
          {title}
        </AppText>
        <AppText tone="textSecondary" style={{ textAlign: 'center' }}>
          {reason}
        </AppText>
      </View>
      {action ? <ActionButton label={action.label} onPress={action.onPress} /> : null}
      {secondary ? <ActionButton label={secondary.label} onPress={secondary.onPress} kind="ghost" /> : null}
    </Card>
  )
}
