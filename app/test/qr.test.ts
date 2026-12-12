import decodeQR from 'qr/decode.js'
import { describe, expect, it } from 'vitest'
import { qrCode } from '../src/logic/qr'

/** Draws the path's modules to an RGBA bitmap (dark on white, 4-module quiet zone) and decodes it. */
function roundTrip(text: string): string {
  const q = qrCode(text)
  const px = 6
  const quiet = 4
  const side = (q.size + quiet * 2) * px
  const data = new Uint8ClampedArray(side * side * 4).fill(255)
  for (const [x, y, w] of q.runs)
    for (let yy = (y + quiet) * px; yy < (y + quiet + 1) * px; yy++)
      for (let xx = (x + quiet) * px; xx < (x + quiet + w) * px; xx++) {
        const i = (yy * side + xx) * 4
        data[i] = data[i + 1] = data[i + 2] = 0
      }
  return decodeQR({ width: side, height: side, data })
}

describe('receipt QR', () => {
  it('encodes the receipt page address, and decodes back to exactly it', () => {
    const url = `https://afterchart.example/r/${'a'.repeat(64)}`
    expect(roundTrip(url)).toBe(url)
  })

  it('the SVG path covers exactly the dark modules, as horizontal runs', () => {
    const q = qrCode('https://x.test/r/abc')
    expect(q.size).toBeGreaterThanOrEqual(21)
    expect(q.path.startsWith('M')).toBe(true)
    const dark = q.runs.reduce((a, [, , w]) => a + w, 0)
    expect(dark).toBeGreaterThan(0)
    expect(q.path.match(/M/g)!.length).toBe(q.runs.length)
  })
})
