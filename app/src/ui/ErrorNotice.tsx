/**
 * A service error (not a result), as a lit state: title, what happened and what to do, a primary
 * and a secondary action, so no error is a dead end. Offline offers what works without the server:
 * the saved samples, or the case files on this phone.
 */
import { router } from 'expo-router'
import { ERRORS, type ErrorView } from '../logic/errors'
import { SAMPLES } from '../samples'
import { Notice, type NoticeAction } from './Notice'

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
  const offline = error === ERRORS.offline
  const retry = error.retry && onRetry ? { label: 'Try again', onPress: onRetry } : null
  const home = onHome ? { label: 'Back to home', onPress: onHome } : null
  const sample = SAMPLES.samples[0]
  const offlineAction: NoticeAction = sample
    ? {
        label: 'Open a saved sample',
        onPress: () => router.push({ pathname: '/check/[id]', params: { id: sample.result.id, sample: sample.key } }),
      }
    : { label: 'Open case files', onPress: () => router.navigate('/cases') }
  const primary = retry ?? home ?? undefined
  const secondary = offline ? offlineAction : retry ? (home ?? undefined) : undefined
  return (
    <Notice
      art={offline ? 'offline' : 'error'}
      title={error.title}
      reason={`${error.what} ${retryText ?? error.next}`}
      action={primary}
      secondary={secondary}
    />
  )
}
