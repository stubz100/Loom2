// U3d (D157, proto01_UI2 03 §7): World's Sketches — the brainstorm's pictures that belong to no one yet, in `bin/world/sketches`. Free
// pictures are made with Image's whole column (the full prompt, the Library's words, here only) in a Make context of their own; a sketch's
// *Prototype ▸* makes a draft entity of a class from it — the picture becomes its hero. RG1 (D187 Q1, D188): a hand and a feet framing
// to sketch hands and shoes freely — the reference framings' sentences, square, on Klein; the words are the author's own.
import { lazy, Suspense, useEffect, useState } from 'react'
import { api } from '../../api/client'
import { Help } from '../../frame/Help'
import { useSession } from '../../store/session'
import { PART_PX } from './make'
import { CommandButton } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import type { MenuItem } from '../../frame/commands'
import { makeContext, useGenerate } from '../../suites/generate/generateStore'
import { GenerateColumn } from '../../suites/generate/GenerateColumn'
import { BinGrid } from '../bin/BinGrid'
import { useSketches } from './sketches'
import type { Asset } from '../../api/types'
import '../../suites/generate/generate.css'
import '../bin/bin.css'
import { asBinThing, thingMenu } from '../bin/binMenus'
import { Pane, Properties } from '../../frame/Properties'

const SketchMotion = lazy(() => import('../../suites/animate/AnimateSuite').then((m) => ({ default: m.SketchMotion })))   // RS6c: the i2v form loads with it
const SketchMotionFoot = lazy(() => import('../../suites/animate/AnimateSuite').then((m) => ({ default: m.SketchMotionFoot })))

const MENU: MenuItem[] = [{ cmd: 'world.sketch.character' }, { cmd: 'world.sketch.prop' }, { cmd: 'world.sketch.place' }, { sep: true }, { cmd: 'world.sketch.trash' }]
/** D259 → WD1 (WF4): a sketch's own verbs (an entity prototyped from it), then the Bin's for the picture — Open in Edit, Upscale, New angle,
 *  Variations, For a shot ▸, Move to … the same as anywhere; its Trash stays the Sketches'. */
const sketchMenu = (a: Asset): MenuItem[] => thingMenu(asBinThing(a), MENU, ['bin.item.trash'])

// B2a's *From a stage* foot is gone (D186): a still of a stage is made in Clay's *Still* section, beside the scene it renders
/** RG1 (D187 Q1, D188): the framings a hand or the feet are sketched with — a chip fills the framing words with the reference's sentence and
 *  sets the square frame and Klein (E62 a: the clean close-up); nothing is queued, the words stay the author's to write. */
function SketchFramings() {
  const refs = useSession((s) => s.capabilities?.story?.references?.character)
  const words = useGenerate((s) => s.panel.tree.composition ?? '')
  const klein = useSession((s) => s.capabilities?.story?.model_id)
  const chips = ([['hand', 'a hand'], ['feet', 'feet & shoes']] as const).filter(([k]) => !!refs?.[k])
  if (!chips.length) return null
  const put = (k: 'hand' | 'feet') => {
    const g = useGenerate.getState()
    g.setTree({ composition: refs?.[k] ?? '' })
    g.set({ width: PART_PX, height: PART_PX, tier: 'custom' })
    if (klein && g.panel.model_id !== klein) g.setModel(klein)
  }
  return (
    <div className="w-field w-sketch-framing" data-testid="sketch-framings"><span>framing <Help text="A hand alone, palm to the camera, or the feet and shoes from the side — the words a character's hand or feet picture is made with, square, on Klein. Write the hand or the shoes in the prompt; nothing is queued here." /></span>
      <div className="w-chips left">{chips.map(([k, label]) => <button key={k} className={words.trim() === refs?.[k]?.trim() ? 'active' : ''} aria-pressed={words.trim() === refs?.[k]?.trim()} onClick={() => put(k)}>{label}</button>)}</div>
    </div>
  )
}

export function SketchColumn() {
  const pv = useGenerate((s) => s.preview)
  const count = useGenerate((s) => s.panel.count)
  const [what, setWhat] = useState<'pictures' | 'motion'>('pictures')
  const selected = useSketches((s) => s.selected)
  useEffect(() => { makeContext.enter('world/sketches') }, [])
  const secs = pv?.estimate.seconds ? Math.round(pv.estimate.seconds * count) : null
  return (
    <div className="w-sketch-col" data-testid="world-sketches" data-what={what}>
      <div className="segmented w-sketch-what" role="group" aria-label="what to make">{/* RS6c (D197 Q8): a motion test from any picture, here only */}
        <button type="button" className={what === 'pictures' ? 'active' : ''} aria-pressed={what === 'pictures'} onClick={() => setWhat('pictures')}>Pictures</button>
        <button type="button" className={what === 'motion' ? 'active' : ''} aria-pressed={what === 'motion'} onClick={() => setWhat('motion')}
          title="Image to video from any picture — a mood test, no shot's (a shot's clips are made in Clay › Draft)">Motion test</button>
        <Help text="A motion test makes a clip from any picture — a sketch, a reference — to try a mood; it lands here, in the Sketches, and is no shot's take until you give it to one (right-click ▸ For a shot)." />
      </div>
      {what === 'pictures' ? <>
        <SketchFramings />
        <div className="w-sketch-gen"><GenerateColumn tab="prompt" /></div>
        <div className="w-foot"><CommandButton id="world.sketch.make" text label={`Make ${count} sketch${count === 1 ? '' : 'es'} ▶${secs ? ` ≈ ${secs < 90 ? `${secs} s` : `${Math.round(secs / 60)} min`}` : ''}`} /></div>
      </> : <Suspense fallback={<div className="w-empty">Loading the motion test…</div>}>
        <div className="w-sketch-gen"><SketchMotion start={selected} /></div>
        <div className="w-foot"><SketchMotionFoot /></div>
      </Suspense>}
    </div>
  )
}

const keyOf = (a: Asset) => a.id
const more = () => void useSketches.getState().more()

export function SketchCentre() {
  const items = useSketches((s) => s.items)
  const selected = useSketches((s) => s.selected)
  const loading = useSketches((s) => s.loading)
  useEffect(() => { void useSketches.getState().load() }, [])
  return (
    <div className="w-bin">
      <div className="w-bin-head"><span className="w-path">bin/world/sketches</span><span className="spacer" /><CommandButton id="world.ideas.fold" text /></div>
      {items.length ? <BinGrid items={items} keyOf={keyOf} onEnd={more} render={(a) => (   /* B4: windowed, a page at a time — every free thing lives here */
        <button className={`w-tile${selected === a.id ? ' selected' : ''}`} data-id={a.id} title={a.prompt_text ?? ''} onClick={() => useSketches.getState().select(a.id)}
          onContextMenu={(e) => { useSketches.getState().select(a.id); showMenu(e, sketchMenu(a)) }}>
          <img src={api.thumbUrl(a.id, 256)} alt="" draggable={false} />
        </button>)} />
        : <div className="w-empty">{loading ? 'Reading the sketches…' : 'No sketches yet'}</div>}
    </div>
  )
}

/** proto04_UI WF22 (WD1): the Sketches' right column is Properties, as every place's — the picked sketch its Asset tab (the Project tab one
 *  click away; nothing picked: says so). */
export function SketchInspector() {
  const items = useSketches((s) => s.items)
  const selected = useSketches((s) => s.selected)
  const a = items.find((x) => x.id === selected)
  const body = a ? (
    <Pane testId="world-sketch-inspector">
      <img className="w-preview" src={api.thumbUrl(a.id, 512)} alt="" />
      {a.prompt_text && <div className="w-prompt-block"><span>prompt</span><p className="w-prompt" title={a.prompt_text}>{a.prompt_text}</p></div>}
      <div className="w-verbs"><CommandButton id="world.sketch.character" text /><CommandButton id="world.sketch.prop" text /><CommandButton id="world.sketch.place" text /><CommandButton id="world.sketch.trash" text /></div>
    </Pane>
  ) : null
  return <Properties place="world.sketches" tabs={body ? [{ id: 'asset', body }] : []} pick={a ? { tab: 'asset', key: a.id } : null} />
}
