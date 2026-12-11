/**
 * Share intake (T22): Telegram, Photos or any app → Share → Afterchart lands here
 * (+native-intent.ts). The shared image is checked (single image shares: app.json); anything
 * else is refused clearly. A second share while this screen is open is not picked up: share
 * again from the other app once this check has finished.
 * The server checks the type again from the bytes, so an empty or odd MIME type from the
 * sharing app is not refused here.
 */
import { router } from 'expo-router'
import { useIncomingShare } from 'expo-sharing'
import { useEffect, useRef } from 'react'
import { ACCEPTED_TYPES, normaliseType } from '../api/client'
import { ERRORS, type ErrorView } from '../logic/errors'
import { useCheck } from '../state/useCheck'
import { CheckingView } from '../ui/CheckingView'
import { ErrorNotice } from '../ui/ErrorNotice'
import { ResultSkeleton } from '../ui/Loading'
import { Screen } from '../ui/Screen'

const SHARE_FAILED: ErrorView = {
  title: "Couldn't open the shared image",
  what: 'Android did not hand the shared screenshot to Afterchart.',
  next: 'Share it again, or choose it from the gallery on the home screen.',
  retry: false,
}

/** An image type the server accepts; a missing or unknown one is sent as PNG for the server to check from the bytes. */
const typeFor = (mime: string | null | undefined) => {
  const t = normaliseType(mime)
  return ACCEPTED_TYPES[t] ? t : t === '' || t === 'image/*' ? 'image/png' : t
}

export default function HandleShare() {
  const { sharedPayloads, resolvedSharedPayloads, isResolving, error } = useIncomingShare()
  const { state, run } = useCheck()
  const started = useRef(false)

  const image = resolvedSharedPayloads.find((p) => p.contentType === 'image')
  const uri =
    image && 'contentUri' in image && typeof image.contentUri === 'string' && image.contentUri ? image.contentUri : null
  useEffect(() => {
    if (started.current || isResolving || !image || !uri) return
    started.current = true
    const size = (image as { contentSize?: number | null }).contentSize ?? null
    void run({ uri, type: typeFor(image.contentMimeType), size })
  }, [image, uri, isResolving, run])

  useEffect(() => {
    if (state.phase !== 'done') return
    // Keep Home under the result. The shared payload is not cleared here: clearing deletes the
    // cached copy, and a receipt may still publish this image (review, Dec 11). The next share
    // replaces it. PLACEHOLDER(T22): confirm on the Seeker that the URI stays readable (MERGE.md).
    router.replace('/')
    router.push({ pathname: '/check/[id]', params: { id: state.result.id } })
  }, [state])

  const home = () => router.replace('/')
  // useIncomingShare starts unresolved: payloads waiting to be resolved count as loading.
  const opening = isResolving || (sharedPayloads.length > 0 && resolvedSharedPayloads.length === 0 && !error)
  const failed = !opening && state.phase === 'idle' && (error || !uri)
  return (
    <Screen>
      {opening ? <ResultSkeleton label="Opening the shared image" /> : null}
      {failed ? <ErrorNotice error={error || image ? SHARE_FAILED : ERRORS.unsupported_type} onHome={home} /> : null}
      {state.phase !== 'idle' && state.phase !== 'done' ? (
        <CheckingView
          state={state}
          onRetry={state.phase === 'error' ? () => void run(state.file) : undefined}
          onHome={home}
        />
      ) : null}
    </Screen>
  )
}
