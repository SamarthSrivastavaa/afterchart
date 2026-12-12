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
  /** Access to selected photos only (Android 14+, iOS), and no screenshot among them. */
  | { kind: 'limited' }
  | { kind: 'ready'; file: UploadFile }

async function newest(limited: boolean): Promise<LatestState> {
  const empty: LatestState = { kind: limited ? 'limited' : 'none' }
  const album = await MediaLibrary.getAlbumAsync('Screenshots')
  if (!album) return empty
  const page = await MediaLibrary.getAssetsAsync({
    album,
    first: 1,
    mediaType: ['photo'],
    sortBy: [['creationTime', false]],
  })
  const a = page.assets[0]
  if (!a) return empty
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
    return await newest(p.accessPrivileges === 'limited')
  } catch {
    return { kind: 'unknown' }
  }
}

/** Asks for photo access (only from the user's tap), then finds the newest screenshot. */
export async function request(): Promise<LatestState> {
  try {
    const p = await MediaLibrary.requestPermissionsAsync(false, ['photo'])
    if (!p.granted) return { kind: 'denied' }
    return await newest(p.accessPrivileges === 'limited')
  } catch {
    return { kind: 'unknown' }
  }
}

/** With access to selected photos only: the system picker to allow more, then look again. */
export async function allowMore(): Promise<LatestState> {
  try {
    await MediaLibrary.presentPermissionsPickerAsync(['photo'])
  } catch {
    // Not offered on this system: look again with what is allowed.
  }
  return status()
}
