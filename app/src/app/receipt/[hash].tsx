/** Receipt (T31). PLACEHOLDER(T31): the signing flow is built after the result screens. */
import { router } from 'expo-router'
import { Notice } from '../../ui/Notice'
import { Screen } from '../../ui/Screen'

export default function ReceiptScreen() {
  return (
    <Screen>
      <Notice
        title="Receipts are not in this build yet"
        reason="Signing a receipt for this result comes in a later build of the app."
        action={{ label: 'Back to the result', onPress: () => router.back() }}
      />
    </Screen>
  )
}
