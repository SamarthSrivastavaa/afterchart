/**
 * Exports the app icon, the Android adaptive icon layers, the splash image and every Android
 * launcher size from the mark drawn in code (app/src/theme/mark.json): no stock or generated art.
 * Uses sharp from backend/ (already a backend dependency).
 *
 *   cd backend && npx tsx ../scripts/export-icons.ts
 *
 * Writes app/assets/images/{icon, android-icon-foreground, android-icon-background,
 * android-icon-monochrome, splash-icon, favicon}.png (the paths app.json names),
 * app/assets/icons/android/mipmap-<density>/ic_launcher.png and app/assets/icons/play-store-512.png.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const repo = join(here, '..')
const require = createRequire(join(repo, 'backend', 'package.json'))
/** The part of sharp this script uses (sharp is resolved from backend/, where its types live). */
type Sharp = (input: Buffer) => {
  resize(w: number, h: number): { png(o: { compressionLevel: number }): { toBuffer(): Promise<Buffer> } }
}
const sharp = require('sharp') as Sharp

const S = 1024

/** The mark's one source (app/src/theme/mark.json), the same file ui/Mark.tsx draws from. */
interface MarkSpec {
  geometry: {
    before: string
    after: string
    cursor: { x: number; y: number }
    rail: { x: number; y: number; width: number; height: number }
  }
  colors: { bg: string; before: string; accent: string; accentDeep: string }
}
const spec = JSON.parse(readFileSync(join(repo, 'app', 'src', 'theme', 'mark.json'), 'utf8')) as MarkSpec
const G = spec.geometry
const C = spec.colors

/** The mark's strokes, scaled by `k` and centred on (cx, cy). `mono`: one colour (Android themed icons). */
function markGroup(k: number, cx: number, cy: number, mono = false): string {
  const t = `translate(${cx - 51 * k} ${cy - 50 * k}) scale(${k})`
  const before = mono ? '#FFFFFF' : C.before
  const after = mono ? '#FFFFFF' : 'url(#aurora)'
  const dot = mono ? '#FFFFFF' : C.accent
  return `<g transform="${t}">
    ${mono ? '' : `<rect x="${G.rail.x}" y="${G.rail.y}" width="${G.rail.width}" height="${G.rail.height}" rx="1.5" fill="${C.accent}" opacity="0.35"/>`}
    <path d="${G.before}" stroke="${before}" stroke-width="5" fill="none" stroke-linecap="round"/>
    <path d="${G.after}" stroke="${after}" stroke-width="6" fill="none" stroke-linecap="round"/>
    <circle cx="${G.cursor.x}" cy="${G.cursor.y}" r="7" fill="${dot}"/>
  </g>`
}

const defs = `<defs>
  <linearGradient id="aurora" x1="0" y1="0" x2="1" y2="1">
    <stop offset="0" stop-color="${C.accent}"/><stop offset="1" stop-color="${C.accentDeep}"/>
  </linearGradient>
  <radialGradient id="glow" cx="0.62" cy="0.4" r="0.5">
    <stop offset="0" stop-color="${C.accentDeep}" stop-opacity="0.45"/>
    <stop offset="1" stop-color="${C.accentDeep}" stop-opacity="0"/>
  </radialGradient>
</defs>`

const svg = (body: string, size = S) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${S} ${S}">${defs}${body}</svg>`

/** The aurora glow on true black: the icon's and the adaptive background's field. */
const field = `<rect width="${S}" height="${S}" fill="${C.bg}"/><rect width="${S}" height="${S}" fill="url(#glow)"/>`

const ART = {
  // Legacy and store icon: the field and the mark at about 62 % of the side.
  icon: svg(`${field}${markGroup(6.4, S / 2, S / 2)}`),
  // Adaptive layers: Android shows the middle 66 %, and masks it; the mark stays inside the safe zone.
  foreground: svg(markGroup(5.6, S / 2, S / 2)),
  background: svg(field),
  monochrome: svg(markGroup(5.6, S / 2, S / 2, true)),
  // The splash: the mark alone on the splash colour set in app.json.
  splash: svg(markGroup(8.2, S / 2, S / 2)),
}

async function png(svgText: string, size: number, out: string) {
  mkdirSync(dirname(out), { recursive: true })
  const buf = await sharp(Buffer.from(svgText)).resize(size, size).png({ compressionLevel: 9 }).toBuffer()
  writeFileSync(out, buf)
  console.log(`${out.replace(repo, '.')}  ${size}×${size}`)
}

const images = join(repo, 'app', 'assets', 'images')
const icons = join(repo, 'app', 'assets', 'icons')
await png(ART.icon, S, join(images, 'icon.png'))
await png(ART.foreground, S, join(images, 'android-icon-foreground.png'))
await png(ART.background, S, join(images, 'android-icon-background.png'))
await png(ART.monochrome, S, join(images, 'android-icon-monochrome.png'))
await png(ART.splash, S, join(images, 'splash-icon.png'))
await png(ART.icon, 48, join(images, 'favicon.png'))
const DENSITIES: [string, number][] = [
  ['mdpi', 48],
  ['hdpi', 72],
  ['xhdpi', 96],
  ['xxhdpi', 144],
  ['xxxhdpi', 192],
]
for (const [d, size] of DENSITIES) await png(ART.icon, size, join(icons, 'android', `mipmap-${d}`, 'ic_launcher.png'))
await png(ART.icon, 512, join(icons, 'play-store-512.png'))
