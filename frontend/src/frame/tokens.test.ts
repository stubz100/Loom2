// JF5 (proto03_rev 03; review J26): every `var(--x)` without a fallback names a custom property something defines — in a stylesheet
// (`--x:`, the themes in frame.css first) or from code (`'--x'` set as a style or with setProperty). `--fg1` and `--bg` were used in 15
// places and defined nowhere: the declaration fell to `unset`, so hover and active states never showed and the Flow's minimap mask was a
// grey slab on the dark canvas.
import { describe, expect, it } from 'vitest'

interface Entry { name: string; isDirectory(): boolean }
interface Fs { readdirSync(p: string, o: { withFileTypes: true }): Entry[]; readFileSync(p: string, e: 'utf8'): string }
declare const process: { cwd(): string }                                         // Vitest runs from frontend/

/** The app's stylesheets and sources (not the tests, the spikes or the generated API types), as text. Node's fs through an untyped
 *  import: Vitest does not serve stylesheets as raw text, and the app's tsconfig has no Node types. */
async function sources(): Promise<[string, string][]> {
  const fs = (await import(/* @vite-ignore */ ['node', 'fs'].join(':'))) as Fs
  const out: [string, string][] = []
  const walk = (dir: string, rel: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (e.name !== 'spikes') walk(`${dir}/${e.name}`, `${rel}${e.name}/`); continue }
      if (/\.(css|tsx?)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) && e.name !== 'schema.d.ts') out.push([rel + e.name, fs.readFileSync(`${dir}/${e.name}`, 'utf8')])
    }
  }
  walk(`${process.cwd()}/src`, '')
  return out
}

describe('JF5 (J26): the colour tokens and every other custom property', () => {
  it('every var(--x) without a fallback names one that is defined', async () => {
    const all = await sources()
    expect(all.filter(([p]) => p === 'frame/frame.css')).toHaveLength(1)       // the themes were read
    const defined = new Set<string>()
    for (const [, s] of all) {
      for (const m of s.matchAll(/(--[\w-]+)\s*:/g)) defined.add(m[1])            // a stylesheet's definition
      for (const m of s.matchAll(/['"`](--[\w-]+)['"`]/g)) defined.add(m[1])     // set from code (a style key, setProperty)
    }
    const missing: string[] = []
    for (const [p, s] of all) {
      for (const m of s.matchAll(/var\((--[\w-]+)\s*\)/g)) {                    // no fallback after the name
        if (!defined.has(m[1])) missing.push(`${p}: ${m[1]}`)
      }
    }
    expect(missing).toEqual([])
  })
})
