/** A signed change: arrow, sign and number in the rise/fall colour; read aloud in words. */
import { signedChange } from '../logic/change'
import type { TextVariant } from '../theme/type'
import { AppText } from './AppText'

export function Change({ fraction, variant = 'title' }: { fraction: number; variant?: TextVariant }) {
  const c = signedChange(fraction)
  const tone = c.tone === 'rise' ? 'rise' : c.tone === 'fall' ? 'fall' : 'textSecondary'
  return (
    <AppText variant={variant} tone={tone} figures accessibilityLabel={c.spoken}>
      {c.arrow ? `${c.arrow} ` : ''}
      {c.text}
    </AppText>
  )
}
