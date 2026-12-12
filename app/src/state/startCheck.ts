/**
 * Ways to start a check (Home and the centre sheet): the latest screenshot (photo permission asked
 * only here, on the tap) or one chosen from the gallery. Both send the original bytes (B3).
 * Only one check runs at a time: while one is running, starting another is refused ('busy').
 * Every outcome shows on Home: the latest-screenshot card's state, or a one-line notice.
 */
import * as ImagePicker from 'expo-image-picker'
import { router } from 'expo-router'
import { useCallback } from 'react'
import { normaliseType, type UploadFile } from '../api/client'
import { useSharedCheck } from './CheckContext'
import { allowMore, request, status, type LatestState } from './latestScreenshot'

export const GALLERY_FAILED =
  'The gallery could not be opened. Try again, or share the screenshot to Afterchart instead.'
export const PHOTOS_UNREADABLE =
  "Your screenshots couldn't be read just now. Try again, or choose one from the gallery."

export type StartOutcome = 'started' | 'cancelled' | 'failed' | 'busy' | LatestState['kind']

export function useStartCheck() {
  const { state, run, setLatest, setNotice } = useSharedCheck()
  const busy = state.phase === 'uploading' || state.phase === 'checking'

  const start = useCallback(
    (file: UploadFile) => {
      setNotice(null)
      router.navigate('/')
      void run(file)
    },
    [run, setNotice],
  )

  const fromGallery = useCallback(async (): Promise<StartOutcome> => {
    if (busy) return 'busy'
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      })
      const a = res.canceled ? null : res.assets[0]
      if (!a) return 'cancelled'
      start({ uri: a.uri, type: normaliseType(a.mimeType) || 'image/png', size: a.fileSize ?? null })
      return 'started'
    } catch {
      setNotice(GALLERY_FAILED)
      router.navigate('/')
      return 'failed'
    }
  }, [busy, start, setNotice])

  /** Shows a state that is not a file on Home: the card explains it, or the notice does. */
  const settle = useCallback(
    (s: LatestState): StartOutcome => {
      setLatest(s)
      if (s.kind === 'ready') {
        start(s.file)
        return 'started'
      }
      if (s.kind === 'unknown') setNotice(PHOTOS_UNREADABLE)
      router.navigate('/')
      return s.kind
    },
    [setLatest, setNotice, start],
  )

  /**
   * Asks for photo access if needed (this tap is the only place it is asked), then checks the
   * newest screenshot, picked at the moment of the tap (not when the card was last drawn).
   */
  const latest = useCallback(async (): Promise<StartOutcome> => {
    if (busy) return 'busy'
    const now = await status()
    return settle(now.kind === 'needs_permission' ? await request() : now)
  }, [busy, settle])

  /** With access to selected photos only: the system picker, then the newest allowed screenshot. */
  const widen = useCallback(async (): Promise<StartOutcome> => {
    const s = await allowMore()
    setLatest(s)
    return s.kind
  }, [setLatest])

  return { fromGallery, latest, widen, busy }
}
