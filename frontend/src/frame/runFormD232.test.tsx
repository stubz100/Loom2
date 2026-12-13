// D232 (proto01_rig 02 §11): the run form's on / off toggle (a bool field — the shell's texture, the fit's person box and measures) and its
// *more* fold (the further settings — Pixal3D's stages — kept out of sight until asked, rule 11); the toggle hands its value back flipped.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { paramDefaults, paramFields } from './params'
import { RunForm } from './RunForm'

let host: HTMLDivElement | null = null
let root: { unmount: () => void } | null = null
afterEach(() => { act(() => root?.unmount()); host?.remove(); host = null; root = null })

const PARAMS = [
  { key: 'faces', label: 'faces', kind: 'number', default: 50000, min: 2000, max: 700000, step: 1000, role: 'setting', declared: true },
  { key: 'texture', label: 'texture', help: 'Off: the shape only.', kind: 'toggle', default: true, role: 'setting', declared: true },
  { key: 'shape_steps', label: 'shape steps', kind: 'number', default: 20, min: 4, max: 50, step: 1, role: 'setting', declared: true, more: true },
  { key: 'remesh', label: 'remesh', kind: 'number', default: 768, min: 256, max: 1536, step: 64, role: 'setting', declared: true, more: true },
] as never

describe('D232: the run form', () => {
  it('draws a toggle, folds the further settings behind more, and hands the flipped value back', () => {
    const fields = paramFields(PARAMS, ['faces', 'texture', 'shape_steps', 'remesh'])
    expect(fields.map((f) => [f.key, f.kind, !!f.more])).toEqual([['faces', 'number', false], ['texture', 'toggle', false], ['shape_steps', 'number', true], ['remesh', 'number', true]])
    expect(paramDefaults(PARAMS, ['texture', 'remesh'])).toEqual({ texture: true, remesh: 768 })
    const onChange = vi.fn()
    host = document.createElement('div'); document.body.appendChild(host)
    const r = createRoot(host); root = r
    act(() => r.render(<RunForm testId="f" models={[]} model={null} onModel={() => undefined} fields={fields} values={{ faces: 50000, texture: true, shape_steps: 20, remesh: 768 }} onChange={onChange} />))
    expect([...host.querySelectorAll('[data-field]')].map((x) => x.getAttribute('data-field'))).toEqual(['faces', 'texture'])
    const more = host.querySelector<HTMLButtonElement>('[data-testid="run-more"]')!
    expect(more.textContent).toBe('more ▾ (2)')
    act(() => more.click())
    expect([...host.querySelectorAll('[data-field]')].map((x) => x.getAttribute('data-field'))).toEqual(['faces', 'texture', 'shape_steps', 'remesh'])
    const t = host.querySelector<HTMLButtonElement>('[data-field="texture"] button')!
    expect([t.textContent, t.getAttribute('aria-pressed')]).toEqual(['on', 'true'])
    act(() => t.click())
    expect(onChange).toHaveBeenCalledWith('texture', false)
  })
})
