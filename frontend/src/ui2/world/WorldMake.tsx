// U3b (D157, proto01_UI2 03 §3): Make, scoped to the entity in the header. The Generate panel is this entity version's own (`makeContext`,
// U1): first seeded with the entity linked — a character or prop as the subject card, a place as the scene — and kept for it, so a return
// finds what was set. The entity is always the subject, its words the Sheet's: the Prompt's Tree mode is this picture's words and a
// framing per class; Text and JSON (FLUX.2's JSON prompt) are Image's own. The author, 2026-10-29: the column's settings stay — the
// references, the Look, the camera, the model with its sampling, LoRAs and encoder, the size and count, the prompt as sent. The foot runs
// the casting run: the pictures land as the version's candidates in its bin. D162: the framing row's chips (the class's framings and its
// reference framings — a character's A-pose front and back) fill the framing words, which the author may write; with a reference framing
// on, the run is that reference's make (its pictures land as candidates in the A-pose section, to pick from — C0: World = Make | Edit, the
// body, the model and the set are Clay's Library). A chip queues nothing. D169: a reference
// framing is a switch (`panel.ref_framing`) — its words may be edited and it stays on; a second click or a class framing turns it off.
import { useEffect } from 'react'
import { useSession } from '../../store/session'
import { castOrigin } from '../../suites/generate/subjectCast'
import { useGenerate } from '../../suites/generate/generateStore'
import { CameraSection, LookSection, ModelSection, PreviewSection, PromptSection, RefsSection, SizeSection } from '../../suites/generate/GenerateColumn'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { useStory } from '../../suites/story/storyStore'
import { CastSheet } from '../../suites/story/CastSheet'
import { WorldRefs } from './WorldRefs'
import { MouthChart } from './WorldMouth'
import { activeFraming, enterMake, FRAMINGS, linkEntity, partOf, REF_FRAMINGS, type RefFraming } from './make'
import { frameReference } from './refFraming'
import { sheetWords } from './refWords'
import '../../suites/generate/generate.css'
import '../../suites/story/story.css'

/** proto04_world WP13 (D273): this run's words, as the class speaks of itself. */
const NOTE_EG: Record<string, string> = { character: 'soaked, hood up', prop: 'scuffed, wet with rain', place: 'at dusk, after the rain, lamps lit' }

export function WorldMake() {
  const p = useStory((s) => s.profiles.find((x) => x.id === s.profileId))
  const vid = useStory((s) => s.versionId)
  const panel = useGenerate((s) => s.panel)
  const pv = useGenerate((s) => s.preview)
  const refs = useSession((s) => s.capabilities?.story?.references)
  useEffect(() => { if (p && vid) enterMake(p.cls, p.id, vid) }, [p?.id, p?.cls, vid])        // eslint-disable-line react-hooks/exhaustive-deps
  const linked = p?.cls === 'place' ? !!panel.tree.scene_link : (panel.tree.subjects ?? []).some((s) => s.profile_id === p?.id)
  useEffect(() => { if (p && vid && panel.prompt_mode === 'tree' && !linked) linkEntity(p.cls, p.id, vid) }, [panel.prompt_mode, linked])   // eslint-disable-line react-hooks/exhaustive-deps -- back from JSON
  if (!p || !vid) return null
  const v = p.versions.find((x) => x.id === vid)
  const g = useGenerate.getState()
  const i = (panel.tree.subjects ?? []).findIndex((s) => s.profile_id === p.id)
  const note = p.cls === 'place' ? panel.tree.scene_link?.note ?? '' : i >= 0 ? panel.tree.subjects![i].shot_note ?? '' : ''
  const setNote = (t: string) => (p.cls === 'place' ? g.setSceneLink({ note: t }) : i >= 0 && g.setSubject(i, { shot_note: t }))
  const open = v?.state === 'open'
  const words = panel.tree.composition ?? ''
  const active = panel.prompt_mode === 'tree' ? activeFraming(p.cls, words, refs, panel.ref_framing) : null
  const reference = active?.ref ?? null
  const refFramings = REF_FRAMINGS[p.cls].filter((f) => !!refs?.[p.cls]?.[f.side])
  const frameRef = (f: RefFraming) => {                                 // D162: the server's sentence — nothing is queued; D177: an A-pose's frame is a 2:3 portrait
    if (active?.id === f.id) { g.set({ ref_framing: null }); return }  // D169: a second click turns it off, the words stay
    frameReference(p.cls, f.side)                                       // RS2: one way in (the commands' too)
  }
  const sky = reference?.id === 'sky'                                  // D281
  const part = reference ? partOf(reference.id) : null                 // RG1 (D187, D188): a hand or feet picture — its own words, not the sheet's
  const partField = part === 'hand' ? 'hand_words' : 'feet_words'
  const ownWords = v && part ? (v[partField] ?? '') : ''
  const fromSheet = v && part ? sheetWords(v.appearance, v.outfit, v.marks, part) : ''
  const run = async () => {
    if (reference) {                                                    // a reference framing: that reference's make, its pictures Build's candidates
      const gid = await useStory.getState().ensureCandidates(p.id, vid)
      if (gid) await g.generate(false, { suite: 'story', surface: 'anim_ref', ref: p.id, payload: { version: vid, side: reference.side, group_id: gid } },
        { text: ` — they land as ${p.name}'s ${reference.label} candidates: pick them below the sheet` })
      return
    }
    if (p.cls !== 'place' && i >= 0 && panel.prompt_mode === 'tree') { await g.castLook(i); return }   // the casting run renders the sheet
    const gid = await useStory.getState().ensureCandidates(p.id, vid)                                  // a place, or Text / JSON as written
    if (gid) await g.generate(false, castOrigin(p.id, vid, gid), { text: ` — they land as ${p.name}'s candidates` })
  }
  const secs = pv?.estimate.seconds ? Math.round(pv.estimate.seconds * panel.count) : null
  const tree = (
    <div className="w-make-tree">
      {part ? <label className="w-field" data-testid="part-words"><span>{part === 'hand' ? 'the hand' : 'the feet'} <Help text={part === 'hand'
        ? "The hand picture's own words: the skin, the fingers, the nails or claws, rings, gloves. The sheet and the references are not sent — they draw the whole person (E62). Blank: the sheet's words about the hands, shown greyed."
        : "The feet picture's own words: the shoes or boots, the heels, the hems, bare feet. The sheet and the references are not sent. Blank: the sheet's words about the feet, shown greyed."} /></span>
        <textarea rows={2} value={ownWords} aria-label={`${part} words`} disabled={!open} placeholder={fromSheet || (part === 'hand' ? 'long bony grey fingers with black claws' : 'black riding boots with a 5 cm heel')}
          onChange={(e) => useStory.getState().setSheet({ [partField]: e.target.value })} /></label>
      : <label className="w-field"><span>{sky ? 'the sky' : 'this picture'} <Help text={sky ? "What the sky is like. The place's sheet, its pictures and the look of its name are not sent: they would draw the place." : `Words for this run only, after the sheet above (${NOTE_EG[p.cls]}).`} /></span>
        <textarea rows={2} value={note} aria-label="this picture only" placeholder={sky ? 'low grey rain clouds, a break of light on the left' : NOTE_EG[p.cls]} onChange={(e) => setNote(e.target.value)} /></label>}
      <div className="w-field"><span>framing <Help text="A chip fills the framing words; write your own instead. Nothing is queued here. An A-pose (or a prop's reference view, a place's set picture) is a switch: on, the next run makes that reference, 16:9, its pictures landing below the sheet to pick from. Its words may be edited and it stays on; click it again to turn it off. A set picture looks down the place (its set is fitted to the floor and the walls receding); the side a shot faces is painted in Clay's Library." /></span>
        <div className="w-framing"><div className="w-chips left">
          {FRAMINGS[p.cls].map((f) => <button key={f.id} className={active?.id === f.id ? 'active' : ''} aria-pressed={active?.id === f.id} onClick={() => { g.set({ ref_framing: null }); g.setTree({ ...f.tree, camera: { ...panel.tree.camera, ...(f.tree.camera ?? {}) } }) }}>{f.label}</button>)}
          {refFramings.map((f) => <button key={f.id} className={active?.id === f.id ? 'active' : ''} aria-pressed={active?.id === f.id} onClick={() => frameRef(f)}
            title={active?.id === f.id ? `on: the run makes ${p.name}'s ${f.label} — click to turn it off` : partOf(f.id) ? `the run makes ${p.name}'s ${f.label} picture from its own words (not the sheet), square, on Klein; picked below the sheet, it is read at once` : `the run makes ${p.name}'s ${f.label}, ${p.cls === 'character' ? 'a tall 2:3 frame' : '16:9'}${p.cls === 'place' ? '' : ', without the Look'}; its pictures land below the sheet, to pick from`}>{f.label}</button>)}
        </div>
        <textarea rows={2} value={words} aria-label="framing words" placeholder="your own framing — three-quarter view from below, the head turned away …" onChange={(e) => g.setTree({ composition: e.target.value })} /></div></div>
    </div>
  )
  return (
    <div className="w-make" data-testid="world-make">
      <div className="w-make-body gen-column">
        {v && <section className="gen-sec w-make-sheet" id="gen-sec-sheet" data-testid="world-sheet"><h4 className="gen-sec-head"><span>Sheet</span><span className="spacer" /><Help text="The words every picture of it carries — a @mention and every linked subject carry them too. The body, the model and the set are made from the pictures in Clay's Library." /></h4>
          <CastSheet p={p} v={v} /></section>}{/* D161: the words and the pictures made from them, one tab */}
        {v && <section className="gen-sec w-make-refs" id="gen-sec-refs"><WorldRefs p={p} v={v} /></section>}
        {v && p.cls === 'character' && <section className="gen-sec w-make-mouth" id="gen-sec-mouth"><MouthChart p={p} v={v} /></section>}{/* FB5 (D222 FQ5) */}{/* D161 → C0 (Q2): the A-pose stays a World picture, picked by hand */}
        <PromptSection tree={tree} />
        <RefsSection />
        <LookSection />
        <CameraSection />
        <ModelSection />
        <SizeSection />
        <PreviewSection />
      </div>
      <div className="w-foot">
        <button className="primary" disabled={!open} onClick={() => void run()}
          title={!open ? `${p.name} ${vid} is final — make a new version` : reference ? `${panel.count} ${reference.label} pictures of ${p.name}; they land below the sheet to pick from` : `${panel.count} pictures of ${p.name}; they land as its candidates`}>
          {reference ? `Make ${p.name}'s ${reference.label} ▶` : p.cls === 'place' ? `Make pictures of ${p.name} ▶` : `Give ${p.name} a look ▶`}{/* proto04_world WP13 (D273): a place's own words */}{secs ? ` ≈ ${secs < 90 ? `${secs} s` : `${Math.round(secs / 60)} min`}` : ''}</button>
        {p.cls === 'place' && <CommandButton id="cast.place.round.open" text />}{/* D279 */}
        {pv?.estimate.refs_fit === 'spill' && <span className="spill" title="the references do not fit beside the model and run from shared memory">refs spill VRAM</span>}
      </div>
    </div>
  )
}
