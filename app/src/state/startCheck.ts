/**
 * Ways to start a check (Home and the centre sheet): the latest screenshot (photo permission asked
 * only here, on the tap) or one chosen from the gallery. Both send the original bytes (B3).
 */
import * as ImagePicker from 'expo-image-picker'
import { router } from 'expo-router'
import { useCallback } from 'react'
import { normaliseType } from '../api/client'
import { useSharedCheck } from './CheckContext'
import { request, type LatestState } from './latestScreenshot'

export function useStartCheck() {
  const { run } = useSharedCheck()

  const fromGallery = useCallback(async (): Promise<'started' | 'cancelled' | 'failed'> => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      })
      const a = res.canceled ? null : res.assets[0]
      if (!a) return 'cancelled'
      router.navigate('/')
      void run({ uri: a.uri, type: normaliseType(a.mimeType) || 'image/png', size: a.fileSize ?? null })
      return 'started'
    } catch {
      return 'failed'
    }
  }, [run])

  /** Asks for photo access if needed (this tap is the only place it is asked), then checks the newest screenshot. */
  const latest = useCallback(async (): Promise<LatestState> => {
    const s = await request()
    if (s.kind === 'ready') {
      router.navigate('/')
      void run(s.file)
    }
    return s
  }, [run])

  return { fromGallery, latest, run }
}
