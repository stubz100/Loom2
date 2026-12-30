// proto05 (03 §1 rules 2, 3, 7): the menu bar holds every command of the new version, a right-click at most ten entries of them, and
// nothing the new version shows uses a word its dictionary (08) retired.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Command, MenuItem } from '../frame/commands'

const SOURCES = import.meta.glob<string>(['./*.ts', './*.tsx', '!./*.test.ts'], { query: '?raw', import: 'default', eager: true })
const RETIRED = ['panel', 'still', 'shot key', 'storyboard card', 'try', 'scrap', 'candidate', 'variation', 'idea', 'hero', 'reference', 'role', 'reference set', 'entity', 'entities',
  'profile', 'asset', 'stage', 'scene', 'blocking', 'clay pass', 'depth pass', 'guide video', 'shell', 'draft', 'composition', 'final', 'output', 'performance', 'process', 'post', 'frames', 'world', 'flow']
const retired = (s: string) => RETIRED.filter((w) => new RegExp(`(^|[^\\w/.-])${w}(s|es)?(?![\\w/.-]*[\\w/])`, 'i').test(s))

/** Words a reader of the window sees, read from the sources: text between tags, tooltips, placeholders, names for a screen reader, messages. */
function visible(src: string): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"])\/\/ .*$/gm, '$1')
  return [...[...code.matchAll(/(?<![=-])>([^<>{}=;()]*[A-Za-z]{3}[^<>{}=;()]*)</g)].map((m) => m[1]),
    ...[...code.matchAll(/\b(?:title|placeholder|aria-label|label|hint|text|okLabel)(?:=|: )(?:"([^"]+)"|'([^']+)')/g)].map((m) => m[1] ?? m[2]),
    ...[...code.matchAll(/toast\((?:'([^']+)'|`([^`]+)`)/g)].map((m) => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, '…'))].map((s) => s.trim())
}

let menus: typeof import('./menus'), commands: typeof import('../frame/commands')
beforeAll(async () => { menus = await import('./menus'); await import('./studioCommands'); await import('./castCommands'); await import('../suites/edit/editCommands'); await import('../frame/globalCommands'); commands = await import('../frame/commands') })
const flat = (items: MenuItem[]): MenuItem[] => items.flatMap((i) => ('items' in i && i.items ? [i, ...flat(i.items as MenuItem[])] : [i]))
const ids = (items: MenuItem[]) => flat(items).flatMap((i) => ('cmd' in i ? [i.cmd] : []))
const all = () => menus.MENUS.flatMap((m) => m.items())

describe('the menu bar', () => {
  it('holds every command of the new version and of the picture tools, or says why not', () => {
    const shown = new Set(ids(all())), missing = commands.allCommands().filter((c: Command) => (c.scope === 'studio' || c.scope === 'edit') && !shown.has(c.id) && !menus.LEFT_OUT[c.id]).map((c) => c.id)
    expect(missing).toEqual([])
  })
  it('names only commands there are, each left-out one too', () => {
    const gone = [...ids(all()), ...Object.keys(menus.LEFT_OUT)].filter((id) => !commands.command(id))
    expect(gone).toEqual([])
  })
  it('gives a reason with every command that cannot be used', () => {
    menus.giveReasons()
    const silent = [...new Set(ids(all()))].map((id) => commands.command(id)!).filter((c) => (c.scope === 'studio' || c.scope === 'edit') && c.when && !c.why).map((c) => c.id)
    expect(silent).toEqual([])
  })
})

describe('the right-click menus', () => {
  it('have at most ten entries, all of them in the menu bar as well', () => {
    const src = SOURCES['./menus.ts'], bar = new Set(ids(all()))
    for (const name of ['sketchMenu', 'keyframeMenu', 'pileMenu', 'memberMenu', 'castTileMenu', 'basisMenu', 'pictureMenu', 'lookMenu', 'lookTileMenu', 'lookPictureMenu']) {
      const body = src.slice(src.indexOf(`export const ${name}`)).split(/\n(?=export const)/)[0], top = body.replace(/items: usable\(\[[^\]]*\]\)/g, '')
      const cmds = [...top.matchAll(/cmd: '([^']+)'/g)].map((m) => m[1])
      expect(cmds.length + [...top.matchAll(/label: '/g)].length, name).toBeLessThanOrEqual(10)                    // a submenu is one
      expect(cmds.filter((c) => !bar.has(c)), name).toEqual([])
    }
  })
})

describe('the words', () => {
  it('no menu entry uses a retired one', () => {
    const labels = menus.MENUS.flatMap((m) => [m.label, ...flat(m.items()).flatMap((i) => ('sep' in i ? [] : [('label' in i && i.label) || ('cmd' in i ? commands.command(i.cmd)?.label : '') || '']))])
    expect(labels.filter((l) => retired(l).length).map((l) => `${l} (${retired(l).join(', ')})`)).toEqual([])
  })
  it('no text of the new version uses one', () => {
    const bad = Object.entries(SOURCES).flatMap(([p, s]) => visible(s).filter((t) => retired(t).length).map((t) => `${p}: ${t} (${retired(t).join(', ')})`))
    expect(bad).toEqual([])
  })
})
