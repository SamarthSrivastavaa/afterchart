/** "Data: CoinGecko" and the time-zone note: on every screen that shows market data. */
import { ATTRIBUTION } from '../logic/result'
import { AppText } from './AppText'

export function Attribution({ extra }: { extra?: string | null }) {
  return (
    <AppText variant="caption" tone="textTertiary" accessibilityRole="text">
      {`${ATTRIBUTION}. Times in UTC, with this phone's local time beside them.${extra ? ` ${extra}` : ''}`}
    </AppText>
  )
}
