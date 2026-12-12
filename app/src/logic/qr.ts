/**
 * The receipt certificate's QR (v3 §10): the receipt page's address as a QR code (the `qr` package,
 * error correction M), turned into one SVG path of horizontal runs of dark modules in module
 * units. The view adds the quiet zone and draws dark on white so every scanner reads it. Pure.
 */
import { encodeQR } from 'qr'

export interface QrCode {
  /** Modules per side, without the quiet zone. */
  size: number
  /** Dark runs as [x, y, width] in modules. */
  runs: [number, number, number][]
  /** The runs as an SVG path in module units. */
  path: string
}

export function qrCode(text: string): QrCode {
  // The library needs a border of at least one module; it is stripped here (the view adds the quiet zone).
  const m = encodeQR(text, 'raw', { ecc: 'medium', border: 1 })
    .slice(1, -1)
    .map((row) => row.slice(1, -1))
  const runs: [number, number, number][] = []
  m.forEach((row, y) => {
    let x = 0
    while (x < row.length) {
      if (!row[x]) {
        x++
        continue
      }
      const start = x
      while (x < row.length && row[x]) x++
      runs.push([start, y, x - start])
    }
  })
  return { size: m.length, runs, path: runs.map(([x, y, w]) => `M${x} ${y}h${w}v1h-${w}z`).join('') }
}
