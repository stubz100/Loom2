// Review K95 → RS3 (D197 Q2b): a shot is its scene — the header says the scene's frames and sets nothing (they are set on Clay's timeline);
// a final version made before RS3 with a range of its own says that one as its own.
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'

const scene = vi.hoisted(() => ({ setRange: vi.fn(async () => undefined) }))
vi.mock('./scene', async (orig) => ({ ...(await orig<typeof import('./scene')>()), setRange: scene.setRange }))
const { RangeField } = await import('./ShotHeader')

let host: HTMLDivElement | null = null
let root: ReturnType<typeof createRoot> | null = null
afterEach(() => { if (root) act(() => root!.unmount()); host?.remove(); host = null; root = null; scene.setRange.mockClear() })
const render = (el: React.ReactElement) => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); act(() => root!.render(el)); return host }

describe("the shot's frames (K95 → RS3)", () => {
  it("says the scene's frames and has nothing to type", () => {
    const h = render(<RangeField start={0} end={47} fps={24} whole />)
    expect(h.querySelectorAll('input')).toHaveLength(0)
    expect(h.textContent).toBe('frames 0–47 · 2.0 s')
    expect(scene.setRange).not.toHaveBeenCalled()
  })
  it("says an old final version's own range as its own", () => {
    const h = render(<RangeField start={24} end={71} fps={24} whole={false} />)
    expect(h.textContent).toBe('frames 24–71 · 2.0 s · its own')
  })
})
