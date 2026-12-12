/** Method & accuracy (v3 §11). Built in its own step; until then, the benchmark's honest state. */
import { space } from '../../theme/tokens'
import { AppText } from '../../ui/AppText'
import { Card } from '../../ui/Card'
import { Screen } from '../../ui/Screen'

export default function Method() {
  return (
    <Screen>
      <AppText variant="largeTitle" accessibilityRole="header">
        Method
      </AppText>
      <Card style={{ gap: space.sm }}>
        <AppText variant="title">Benchmark publishes Dec 13</AppText>
        <AppText tone="textSecondary">
          The accuracy test runs once, after the method is frozen. Its numbers appear here when published.
        </AppText>
      </Card>
    </Screen>
  )
}
