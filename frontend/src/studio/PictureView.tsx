// proto05 wave 1 (03 §2.3): a picture open in the middle — the tools at its left, the picked tool's options above it, its layers at the right,
// the board under it, and over it the framing: the part the film sees. The picture editor itself is the one loom2 has. Wave 2 (2c): what is
// picked in it has a bar at its foot, and the Cast stands beside the layers.
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { CommandButton } from '../frame/CommandButton'
import { setCanvasMenu, setShowAi } from '../suites/edit/editCommands'
import { EditParts, EditSuite } from '../suites/edit/EditSuite'
import { useEditor, versionSaved } from '../suites/edit/editorStore'
import { savedVersion } from './actions'
import { BoardStrip } from './Board'
import { keyframeOf, numberOf, useBoard } from './boardStore'
import { memberOf, useCast } from './castStore'
import { dragFraming, framingHeight, type Framing, type Grip } from './framing'
import { Beside } from './Beside'
import { ChangeBasis } from './ChangeBasis'
import { CountNote } from './CountForm'
import { Side } from './KeyframePanel'
import { pictureMenu } from './menus'
import { followPicks, usePick } from './pick'
import { PickBar, PickOptions } from './PickBar'
import { PictureHead } from './PictureHead'
import { sideNow, useStudio } from './studioStore'
import { toolName, Tools } from './Tools'
import { CastTab } from './WhoIsIn'
import { ChangeWords } from './WordsBar'
import { inChange } from './names'
import { aiNames } from '../suites/edit/aiRecipes'

const ClayView = lazy(() => import('./ClayView'))

/** The framing over the picture: a line around it and the rest dimmed; in hand, its inside moves it and its corners size it. */
function FramingOver({ kid }: { kid: string }) {
  const board = useBoard((s) => s.view)
  const k = board ? keyframeOf(kid) : null
  const doc = useEditor((s) => s.doc), zoom = useEditor((s) => s.zoom), pan = useEditor((s) => s.pan)
  const hand = useStudio((s) => s.reframing)
  const [held, setHeld] = useState<Framing | null>(null)
  const latest = useRef<Framing | null>(null)
  if (!k || !doc || !board) return null
  const f = held ?? k.framing, w = doc.w, h = doc.h, a = board.aspect
  const x = pan.x + f.x * w * zoom, y = pan.y + f.y * h * zoom, W = f.width * w * zoom, H = framingHeight(f.width, w, h, a) * h * zoom
  const grab = (grip: Grip) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.preventDefault(); e.stopPropagation()
    const x0 = e.clientX, y0 = e.clientY, from = k.framing
    const move = (ev: PointerEvent) => { latest.current = dragFraming(from, grip, (ev.clientX - x0) / (w * zoom), (ev.clientY - y0) / (h * zoom), w, h, a); setHeld(latest.current) }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); if (latest.current) void useBoard.getState().change(kid, { framing: latest.current }, true); latest.current = null; setHeld(null) }
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
  }
  return (
    <div className={`st-framing${hand ? ' hand' : ''}`} data-testid="framing">
      <div className="st-framing-box" style={{ left: x, top: y, width: W, height: H }} onPointerDown={hand ? grab('move') : undefined}>
        {hand && (['nw', 'ne', 'sw', 'se'] as const).map((g) => <i key={g} className={g} onPointerDown={grab(g)} aria-label={`corner ${g}`} />)}
      </div>
    </div>
  )
}

export default function PictureView() {
  const opened = useStudio((s) => s.opened), framing = useStudio((s) => s.framing), side = useStudio(sideNow)
  const doc = useEditor((s) => s.doc), dirty = useEditor((s) => s.docDirty)
  const tool = useEditor((s) => s.tool)
  const kept = useStudio((s) => s.column)
  const beside = useStudio((s) => (s.making === 'this' ? null : s.beside))
  const tab = useStudio((s) => s.making) === 'this' ? 'change' : kept                                   // the making bar's *This picture* is this column's last tab
  const setTab = (t: 'about' | 'layers' | 'cast') => useStudio.setState({ column: t, making: 'new' })
  useBoard((s) => s.view)
  const of = useCast((s) => (s.view && opened?.basisOf ? memberOf(opened.basisOf.member)?.name ?? null : null))
  useEffect(() => { versionSaved.add(savedVersion); return () => { versionSaved.delete(savedVersion) } }, [])
  useEffect(() => { setCanvasMenu(pictureMenu); setShowAi(() => useStudio.setState({ making: 'this', reframing: false })); aiNames.of = inChange; const off = followPicks(); return () => { aiNames.of = null; setCanvasMenu(null); setShowAi(null); off(); void useCast.getState().look(null) } }, [])
  const shown = opened?.picture ?? null, again = usePick((s) => !!s.again)
  useEffect(() => { void useCast.getState().look(shown) }, [shown])
  const n = opened?.keyframe ? numberOf(opened.keyframe) : 0
  if (side !== 'picture') return <div className="st-picture"><Suspense fallback={<div className="st-empty">Opening the clay …</div>}><ClayView /></Suspense></div>
  return (
    <div className="st-picture">
      <Tools />
      <section className="st-canvas">
        <PictureHead>
          {n ? <><CommandButton id="studio.framing.show" active={framing} /><CommandButton id="studio.framing.move" /></> : <CommandButton id="studio.keep" text />}{shown && <CountNote picture={shown} />}
          <span className="spacer" />
          <button className="primary" disabled={!doc} onClick={() => void useEditor.getState().saveVersion()} title="Save (Ctrl+S)">{dirty ? 'Save •' : 'Save'}</button>
        </PictureHead>
        <div className="st-options"><b className="st-tool-name">{toolName(tool)}</b>{tool === 'ai' ? <PickOptions /> : <EditParts.ToolOptions tools={false} />}</div>
        <div className="strip st-zoom"><EditSuite.Strip /></div>
        <div className="st-stage"><EditSuite.Stage />{framing && opened?.keyframe && <FramingOver kid={opened.keyframe} />}<PickBar /></div>
        <BoardStrip />
      </section>
      <aside className={`st-side${beside || tab === 'change' || (tab === 'cast' && again) ? ' wide' : ''}`}>{beside ? <Beside /> : <>
        <div className="tabs2"><button className={tab === 'about' ? 'active' : ''} onClick={() => setTab('about')}>{n ? 'keyframe' : of ? 'basis' : 'sketch'}</button><button className={tab === 'layers' ? 'active' : ''} onClick={() => setTab('layers')}>layers</button><button className={tab === 'cast' ? 'active' : ''} onClick={() => setTab('cast')}>cast</button><button className={tab === 'change' ? 'active' : ''} onClick={() => useStudio.setState({ making: 'this' })}>change</button></div>
        {tab === 'about' ? <Side /> : tab === 'cast' ? <CastTab /> : tab === 'change' ? <div className="st-layers" data-testid="change-picture"><EditParts.AiTab words={ChangeWords} basis={ChangeBasis} /></div> : <div className="st-layers"><EditSuite.Inspector /></div>}</>}
      </aside>
    </div>
  )
}
