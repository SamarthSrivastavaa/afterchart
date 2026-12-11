/**
 * A service error (not a result): title, what happened and what to do, and one action. When that
 * action is "Try again", a quiet "Back to home" link stays available so no error is a dead end.
 */
import { Pressable } from 'react-native'
import type { ErrorView } from '../logic/errors'
import { touch } from '../theme/tokens'
import { AppText } from './AppText'
import { Notice } from './Notice'

export function ErrorNotice({
  error,
  retryText,
  onRetry,
  onHome,
}: {
  error: ErrorView
  retryText?: string | null
  onRetry?: () => void
  onHome?: () => void
}) {
  const retry = error.retry && onRetry
  const action = retry
    ? { label: 'Try again', onPress: onRetry }
    : onHome
      ? { label: 'Back to home', onPress: onHome }
      : undefined
  return (
    <>
      <Notice title={error.title} reason={`${error.what} ${retryText ?? error.next}`} action={action} />
      {retry && onHome ? (
        <Pressable
          onPress={onHome}
          accessibilityRole="link"
          style={{ minHeight: touch.min, justifyContent: 'center', alignSelf: 'center' }}
        >
          <AppText tone="textSecondary">Back to home</AppText>
        </Pressable>
      ) : null}
    </>
  )
}
