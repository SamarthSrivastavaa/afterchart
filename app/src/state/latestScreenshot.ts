/**
 * "Check your latest screenshot" (v3 Home): the newest image in the phone's Screenshots album.
 * Photo permission is requested only when the user taps (request()); on mount we only read the
 * current status (status()), which never prompts.
 *
 * The asset's creation time is used only to pick which image to offer. It is never sent and
 * never used in dating; the upload is the original bytes under a fixed name, and the server
 * reads the type from the bytes (CLAUDE.md: no file names, EXIF or file timestamps in dating).
 */
import * as MediaLibrary from 'expo-media-library/legacy'
import type { UploadFile } from '../api/client'

export type LatestState =
  | { kind: 'unknown' }
  | { kind: 'needs_permission' }
  | { kind: 'denied' }
  | { kind: 'none' }
  | { kind: 'ready'; file: UploadFile }

async function newest(): Promise<LatestState> {
  const album = await MediaLibrary.getAlbumAsync('Screenshots')
  if (!album) return { kind: 'none' }
  const page = await MediaLibrary.getAssetsAsync({
    album,
    first: 1,
    mediaType: ['photo'],
    sortBy: [['creationTime', false]],
  })
  const a = page.assets[0]
  if (!a) return { kind: 'none' }
  const info = await MediaLibrary.getAssetInfoAsync(a)
  const uri = info.localUri ?? a.uri
  // The type is decided by the server from the bytes; PNG is only the label of the upload part.
  return { kind: 'ready', file: { uri, type: 'image/png', size: null } }
}

/** The current state without prompting (Home's first render). */
export async function status(): Promise<LatestState> {
  try {
    const p = await MediaLibrary.getPermissionsAsync(false, ['photo'])
    if (!p.granted) return p.canAskAgain ? { kind: 'needs_permission' } : { kind: 'denied' }
    return await newest()
  } catch {
    return { kind: 'unknown' }
  }
}

/** Asks for photo access (only from the user's tap), then finds the newest screenshot. */
export async function request(): Promise<LatestState> {
  try {
    const p = await MediaLibrary.requestPermissionsAsync(false, ['photo'])
    if (!p.granted) return { kind: 'denied' }
    return await newest()
  } catch {
    return { kind: 'unknown' }
  }
}
