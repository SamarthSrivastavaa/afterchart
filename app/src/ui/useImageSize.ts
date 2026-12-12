/**
 * The natural size of an image as the phone displays it: a bundled asset knows its size; a file
 * URI is measured once (keyed on the URI string, so a new but equal source object does not
 * measure again). Null until known, and null when it cannot be measured.
 */
import { useEffect, useState } from 'react'
import { Image, type ImageSourcePropType } from 'react-native'

export function useImageSize(source: ImageSourcePropType | null | undefined): { width: number; height: number } | null {
  const asset = typeof source === 'number' ? Image.resolveAssetSource(source) : null
  const uri =
    source && typeof source === 'object' && !Array.isArray(source) && 'uri' in source
      ? ((source as { uri?: string }).uri ?? null)
      : null
  const [measured, setMeasured] = useState<{ uri: string; width: number; height: number } | null>(null)
  useEffect(() => {
    if (!uri) return
    let live = true
    Image.getSize(
      uri,
      (width, height) => {
        if (live) setMeasured({ uri, width, height })
      },
      () => undefined,
    )
    return () => {
      live = false
    }
  }, [uri])
  if (asset?.width && asset.height) return { width: asset.width, height: asset.height }
  return measured && measured.uri === uri ? { width: measured.width, height: measured.height } : null
}

/**
 * Whether boxes measured on the server's copy of the image (raw pixels) can be drawn on the
 * displayed one: same aspect within 2 %. A photo the phone shows rotated (EXIF) fails this, and
 * its outlines are then left out rather than drawn in the wrong place.
 */
export function sameAspect(a: { width: number; height: number }, b: { width: number; height: number }): boolean {
  if (!(a.width > 0 && a.height > 0 && b.width > 0 && b.height > 0)) return false
  return Math.abs(a.width / a.height - b.width / b.height) <= 0.02 * (b.width / b.height)
}
