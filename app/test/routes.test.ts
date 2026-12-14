import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROUTES = fileURLToPath(new URL('../src/app', import.meta.url))
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? files(p) : /\.tsx$/.test(f) ? [p] : []
  })
}
const rel = (p: string) => relative(ROUTES, p).replace(/\\/g, '/')

describe('every screen route can render', () => {
  it('each route file under src/app exports a default component', () => {
    const missing = files(ROUTES)
      .filter((p) => !/^export default function \w+/m.test(readFileSync(p, 'utf8')))
      .map(rel)
    expect(missing).toEqual([])
  })

  it('the routes the app links to exist', () => {
    for (const r of ['check/[id].tsx', 'how/[id].tsx', 'receipt/[hash].tsx', 'sample/[key].tsx', '(tabs)/index.tsx'])
      expect(statSync(join(ROUTES, r)).size, r).toBeGreaterThan(0)
  })
})
