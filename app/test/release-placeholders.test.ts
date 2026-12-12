import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const SRC = fileURLToPath(new URL('../src', import.meta.url))
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx)$/.test(f) ? [p] : []
  })
}
const rel = (p: string) => relative(SRC, p).replace(/\\/g, '/')
const isDev = (p: string) => rel(p).startsWith('dev/') || rel(p).startsWith('app/dev/')

/** Values that exist only in synthetic or test data. */
const MARKERS = [/\btx1\b/, /TestPoo1{4,}/, /TestPair2{4,}/, /'chk-1'/, /Synthetic example/]

describe('no placeholder can render in a release build (v3 must-fix)', () => {
  it('no non-dev source imports dev or test code', () => {
    const bad = files(SRC)
      .filter((p) => !isDev(p))
      .filter(
        (p) =>
          /from '(\.\.\/)+(dev|test)\/|from '\.\.\/\.\.\/test\//.test(readFileSync(p, 'utf8')) ||
          /from '(\.\.\/)+dev\//.test(readFileSync(p, 'utf8')),
      )
      .map(rel)
    expect(bad).toEqual([])
  })

  it('no synthetic marker appears outside dev code', () => {
    const hits = files(SRC)
      .filter((p) => !isDev(p))
      .flatMap((p) => MARKERS.filter((m) => m.test(readFileSync(p, 'utf8'))).map((m) => `${rel(p)}: ${m}`))
    expect(hits).toEqual([])
  })

  it('the gallery route renders nothing outside development', () => {
    const g = readFileSync(join(SRC, 'app/dev/gallery.tsx'), 'utf8')
    expect(g).toMatch(/if \(!__DEV__\)/)
    for (const p of files(SRC).filter((x) => !isDev(x))) {
      const s = readFileSync(p, 'utf8')
      if (s.includes("'/dev/gallery'")) expect(s, rel(p)).toMatch(/__DEV__ \?/)
    }
  })
})
