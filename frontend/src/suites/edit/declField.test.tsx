// K1e (D210, proto03 11): a declared row of Edit's AI grid — its label and help from the declaration, a choice's labels and hints, a value
// shown scaled (pixels stored, megapixels shown), a number with no default blank as the model's; setting the default stores null.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it } from 'vitest'
import type { Capabilities } from '../../api/types'
import { useSession } from '../../store/session'
import { DeclField } from './DeclField'

let host: HTMLDivElement | null = null
afterEach(() => { host?.remove(); host = null; useSession.setState({ capabilities: null } as never) })
const mount = (el: React.ReactElement) => { host = document.createElement('div'); document.body.appendChild(host); const r = createRoot(host); act(() => r.render(el)); return host }

describe('K1e: DeclField', () => {
  it('draws a choice, a scaled number and a blank-as-the-model number from their declarations', () => {
    useSession.setState({ capabilities: { params: { i2i: [
      { key: 'te_device', label: 'encoder on', help: 'Where the text encoder runs.', kind: 'choice', default: null, options: [{ value: 'default', label: 'the GPU', hint: 'as measured' }, { value: 'cpu', label: 'the CPU', hint: 'out of VRAM' }] },
      { key: 'steps', label: 'steps', help: "Blank: the model's.", kind: 'number', default: null, min: 1, max: 200, step: 1 },
      { key: 'max_pixels', label: 'engine size', help: 'In megapixels.', kind: 'number', default: 1048576, min: 65536, max: 4194304, step: 0.25, unit: 'MP', scale: 1 / 1048576 }] } } as unknown as Capabilities })
    let te: string | number | boolean | null = null, steps: string | number | boolean | null = 3
    const h = mount(<div><DeclField kind="i2i" k="te_device" value={null} onChange={(v) => { te = v }} />
      <DeclField kind="i2i" k="steps" value={null} onChange={(v) => { steps = v }} />
      <DeclField kind="i2i" k="max_pixels" value={null} onChange={() => undefined} /></div>)
    const choice = h.querySelector('[data-decl="i2i.te_device"]')!
    expect([...choice.querySelectorAll('button')].map((b) => `${b.textContent}:${b.title}:${b.classList.contains('active')}`)).toEqual(['the GPU:as measured:true', 'the CPU:out of VRAM:false'])
    expect(h.querySelector('[data-help]')!.getAttribute('title')).toBe('Where the text encoder runs.')
    act(() => { choice.querySelectorAll('button')[1].click() })
    expect(te).toBe('cpu')
    const s = h.querySelector<HTMLInputElement>('[data-decl="i2i.steps"]')!
    expect([s.value, s.placeholder]).toEqual(['', "the model's"])
    expect(steps).toBe(3)
    const mp = h.querySelector('[data-decl="i2i.max_pixels"]')!
    expect([Number(mp.querySelector('input')!.value), mp.textContent]).toEqual([1, 'MP▾'])               // 1 048 576 px shown as 1 MP
  })
})
