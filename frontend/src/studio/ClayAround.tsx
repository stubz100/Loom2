// proto05 wave 2, step 2f (D295): one member's clay in its own colours, turned by dragging (the wheel goes closer and farther) or by the
// buttons beside it. What it shows is what a picture taken from it will show. Loaded only when somebody's clay is looked at: three.js with it.
import { useEffect, useRef, useState } from 'react'
import { aroundOf, cameraAround, REACH, type Around, type Box } from '../suites/stage/around'
import { memberAlone } from '../suites/stage/clayPicture'
import { StageEngine } from '../suites/stage/engine'

const same = (a: Around, b: Around) => Math.abs(a.turn - b.turn) < 0.2 && Math.abs(a.tilt - b.tilt) < 0.2 && Math.abs(a.reach - b.reach) < 0.01

export default function ClayAround({ member, version, view, onView, ground, aspect, width, name }: { member: string; version: string | null; view: Around; onView: (v: Around) => void; ground: string; aspect: number; width: number; name: string }) {
  const host = useRef<HTMLCanvasElement>(null), at = useRef<{ e: StageEngine; box: Box | null; told: Around | null }>(null)
  const [state, setState] = useState<'reading' | 'there' | 'none'>('reading')
  const w = Math.round(width), h = Math.round(width / aspect), latest = useRef({ onView, view, aspect })
  useEffect(() => { latest.current = { onView, view, aspect } })
  useEffect(() => {
    const canvas = host.current
    if (!canvas) return
    let gone = false, late: ReturnType<typeof setTimeout> | undefined
    const moved = () => {                                                                     // by hand: told once the hand rests, so a drag is one change
      const s = at.current
      if (!s?.box) return
      clearTimeout(late)
      late = setTimeout(() => { const p = s.e.freePose(), v = aroundOf(s.box!, p.pos, p.target, latest.current.aspect); if (!same(v, latest.current.view)) { s.told = v; latest.current.onView(v) } }, 120)
    }
    const e = new StageEngine(canvas, { onPick: () => undefined, onTransformed: () => undefined, onPosed: () => undefined, onFreeCameraMoved: moved })
    e.orbit.enablePan = false
    at.current = { e, box: null, told: null }
    setState('reading')
    void memberAlone(member, version).then(async (doc) => {
      if (gone) return
      if (!doc) { setState('none'); return }
      e.sync(doc); await e.settled()
      if (gone) return
      at.current!.box = e.boxOf('alone')
      place(at.current!, latest.current.view, latest.current.aspect)
      e.start(); setState('there')
    }).catch(() => { if (!gone) setState('none') })
    return () => { gone = true; clearTimeout(late); at.current = null; e.dispose() }
  }, [member, version])
  useEffect(() => { at.current?.e.resize(w, h); if (at.current) place(at.current, latest.current.view, aspect) }, [w, h, aspect, state])
  useEffect(() => { at.current?.e.showPlain(ground) }, [ground, state])
  useEffect(() => { const s = at.current; if (s && !(s.told && same(s.told, view))) place(s, view, aspect); if (s) s.told = null }, [view, aspect])
  return <div className="st-around" data-state={state} style={{ width: w, height: h, background: ground }}><canvas ref={host} style={{ width: w, height: h }} aria-label={`${name}’s clay — drag to turn it`} title="Drag to turn it, the wheel goes closer" />
    {state !== 'there' && <span>{state === 'none' ? 'no clay of them yet' : 'reading …'}</span>}</div>
}
function place(s: { e: StageEngine; box: Box | null }, v: Around, aspect: number): void {
  if (!s.box) return
  const full = cameraAround(s.box, { ...v, reach: 1 }, aspect), d = Math.hypot(...[0, 1, 2].map((i) => full.pos[i] - full.target[i]))
  s.e.orbit.minDistance = d * REACH.min; s.e.orbit.maxDistance = d * REACH.max
  s.e.freeThrough(cameraAround(s.box, v, aspect))
}
