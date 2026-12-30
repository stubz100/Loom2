// The engine that renders for a job — a still's passes, a guide, a final's layers, the animatic, the plate projected. It is apart from the
// Clay view's on purpose: a render moves the scene through its frames, and the view stays the author's to turn and edit meanwhile; it also
// renders with no view on screen (D95, AN1). Never started: no loop, no pointer. The models are shared with the view's engine
// (glbCache.ts). It is made when a render needs it and ends when none has for a while.
// (From 2026-10-29 on, a comment swallowed the view's own registration and most renders came here by accident; since D284 all do.)
import { sampleDoc } from './anim'
import { StageEngine } from './engine'
import { useStage } from './stageStore'

export const IDLE_MS = 60_000
let engine: StageEngine | null = null
let running = 0
let idle: ReturnType<typeof setTimeout> | undefined

/** A render on the hidden engine, of whatever document it is given. */
export async function withHidden<T>(render: (e: StageEngine) => Promise<T>): Promise<T> {
  clearTimeout(idle)
  running++
  engine ??= new StageEngine(document.createElement('canvas'), { onPick: () => undefined, onTransformed: () => undefined, onPosed: () => undefined })
  try { return await render(engine) } finally {
    if (!--running) idle = setTimeout(() => { engine?.dispose(); engine = null }, IDLE_MS)
  }
}

/** Install the renderers of the open scene. Returns whether they are available. */
export function ensureHeadless(): boolean {
  const s = useStage.getState()
  if (s.passRenderer && s.sequenceRenderer) return true
  if (!s.current) return false
  useStage.setState({
    passRenderer: (cam, w, h) => {
      const s = useStage.getState()
      if (!s.current) return Promise.reject(new Error('no scene is open'))
      const doc = sampleDoc(s.current, s.frame), frame = s.frame                      // K5d: the sketch at the playhead; V80: the document at it
      return withHidden((e) => e.renderPasses(cam, w, h, doc, frame))
    },
    sequenceRenderer: (fr, w, h, kind, restore, progress, depth) => withHidden((e) => e.renderSequence(fr, w, h, kind, restore, progress, depth)),
    depthRanger: (fr, restore) => withHidden((e) => e.depthRangeOf(fr, restore)),
    plateProjector: (fr, w, h, plate, proj, aspect, restore, progress, coverage) => withHidden((e) => e.renderProjected(fr, w, h, plate, proj, aspect, restore, progress, coverage)),
  })
  return true
}
