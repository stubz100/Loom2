// proto05 (D298): the band's first column — the prompt and nothing else: in one box, field by field (Tree), or as JSON. The camera, the light
// and the style are fields of the Tree and stand here only. `@` names somebody of the cast in any of them (names.ts).
import { Plus, X } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { CommandButton } from '../frame/CommandButton'
import { Help } from '../frame/Help'
import { useSession } from '../store/session'
import { Field, PreviewSection } from '../suites/generate/GenerateColumn'
import { honoursNegative, panelModelOf, useGenerate, type PromptMode } from '../suites/generate/generateStore'
import { alone, filled, sentences, showAs, showsField, wayNow, waysOf, writeSubject, type TreeKey } from './kinds'
import { MAKING, type Bar } from './names'
import { useStudio, type Kind } from './studioStore'
import { Named, Words } from './WordsBar'

const MODES: [PromptMode, string, string][] = [['text', 'Text', 'the words in one box'], ['tree', 'Tree', 'field by field: what is seen, the light, the camera'], ['json', 'JSON', 'the fields as JSON']]
const FIRST: Record<Kind, [string, string]> = {
  picture: ['the picture', 'the place, and what happens in it'],
  place: ['the place', 'what one sees there; nobody is in it'],
  character: ['who', 'age, face, hair, clothes, what they carry'],
  prop: ['the thing', 'what it is, what it is made of, its colours'],
}
const LIGHT: TreeKey[] = ['lighting', 'mood', 'style', 'background', 'composition', 'color_palette']

/** The fields of the Tree that belong together, foldable; folded, it says how many of them say something. */
function Group({ name, n, open, children }: { name: string; n: number; open?: boolean; children: ReactNode }) {
  return <details className="st-group" open={open}><summary>{name}{n ? <small> · {n} set</small> : null}</summary><div className="gen-form gen-tree">{children}</div></details>
}

/** One of several in a whole picture. */
function Somebody({ i }: { i: number }) {
  const s = useGenerate((g) => g.panel.tree.subjects?.[i]), n = i + 1
  const bar = useMemo<Bar>(() => ({ ...MAKING, id: `st-words-${i}`, text: () => useGenerate.getState().panel.tree.subjects?.[i]?.description ?? '', write: (description) => writeSubject(i, { description }) }), [i])
  if (!s) return null
  return <div className="st-somebody" role="group" aria-label={`somebody or something ${n}`}>
    <div className="st-row"><b>{n}</b><span className="spacer" /><button type="button" className="quiet" title="Take it out" aria-label={`take ${n} out`} onClick={() => useGenerate.getState().removeSubject(i)}><X size={12} /></button></div>
    <Named bar={bar} text={s.description} rows={2} label={`who or what is ${n}`} placeholder="who or what; @ names somebody of the cast" run="studio.make" />
    <div className="gen-form gen-tree"><Subject i={i} where /></div>
  </div>
}
function Subject({ i, where = false }: { i: number; where?: boolean }) {
  const s = useGenerate((g) => g.panel.tree.subjects?.[i]), set = (p: Parameters<typeof writeSubject>[1]) => writeSubject(i, p)
  return <>
    {(where || !!s?.position) && <Field section="prompt" label="where" field="subject.position" value={s?.position ?? ''} onChange={(position) => set({ position })} placeholder="in the picture: at the left, in front" />}
    <Field section="prompt" label="doing" field="subject.action" value={s?.action ?? ''} onChange={(action) => set({ action })} />
    <Field section="prompt" label="pose" field="subject.pose" value={s?.pose ?? ''} onChange={(pose) => set({ pose })} />
    <label htmlFor={`st-colours-${i}`}>its colours</label>
    <select id={`st-colours-${i}`} value={s?.color_match ?? 'exact'} onChange={(e) => set({ color_match: e.target.value })}><option value="exact">exactly as said</option><option value="approximate">about as said</option><option value="">not said</option></select>
  </>
}

function Tree({ kind }: { kind: Kind }) {
  const p = useGenerate((g) => g.panel), t = p.tree, g = useGenerate.getState(), has = (k: TreeKey) => showsField(kind, t, k), one = alone(kind)
  useSession((s) => s.capabilities)
  const ways = waysOf(kind, sentences(), p), now = wayNow(ways, t), c = t.camera ?? {}, [label, hint] = FIRST[kind], subjects = t.subjects ?? []
  const set = (patch: Partial<typeof t>) => g.setTree(patch), cam = (patch: Partial<typeof c>) => g.setCamera(patch), pal = t.color_palette ?? []
  return <>
    <label htmlFor="st-words">{label}</label>
    <Named bar={MAKING} text={one ? subjects[0]?.description ?? '' : t.scene ?? ''} rows={3} label="words" placeholder={hint} run="studio.make" />
    {ways.length > 0 && <div className="st-ways"><label>shown <Help text="Writes how it is shown into the fields below, where the words can be changed; the ones a body, a model or a set can be made from set the shape as well. A second click takes the sentence out." /></label>
      <div className="chip-row">{ways.map((w) => <button key={w.id} type="button" className={w.id === now ? 'active' : ''} aria-pressed={w.id === now} onClick={() => showAs(w)}>{w.label}</button>)}</div></div>}
    {one ? <>{has('scene') && !!t.scene?.trim() && <div className="gen-form gen-tree"><Field section="prompt" label="the place" field="scene" value={t.scene} onChange={(scene) => set({ scene })} /></div>}
      <Group name="Doing and pose" n={[subjects[0]?.position, subjects[0]?.action, subjects[0]?.pose].filter((x) => x?.trim()).length}><Subject i={0} /></Group></>
      : has('subjects') && <div className="st-people"><label>in it</label>{subjects.map((_, i) => <Somebody key={i} i={i} />)}
        <button type="button" className="quiet st-add" onClick={g.addSubject}><Plus size={12} /> somebody or something</button></div>}
    {one && subjects.length > 1 && subjects.slice(1).map((_, i) => <Somebody key={i + 1} i={i + 1} />)}
    <Group name="Light and style" n={filled(t, LIGHT)} open>
      <Field section="look" label="light" field="lighting" value={t.lighting ?? ''} onChange={(lighting) => set({ lighting })} />
      <Field section="look" field="mood" value={t.mood ?? ''} onChange={(mood) => set({ mood })} />
      <Field section="look" label="art style" field="style" value={t.style ?? ''} onChange={(style) => set({ style })} placeholder="beside the look, which is at the right" />
      {has('background') && <Field section="look" field="background" value={t.background ?? ''} onChange={(background) => set({ background })} />}
      <Field section="look" label="arranged" field="composition" value={t.composition ?? ''} multiline={(t.composition ?? '').length > 60} rows={3} onChange={(composition) => set({ composition })} placeholder="how it fills the picture" />
      <label>colours</label>
      <div className="swatches">{pal.map((x, i) => <span key={i} className="swatch" style={{ background: x }} title={x}><input type="color" aria-label={`colour ${i + 1}`} value={/^#[0-9a-f]{6}$/i.test(x) ? x : '#888888'} onChange={(e) => set({ color_palette: pal.map((y, n) => (n === i ? e.target.value.toUpperCase() : y)) })} />
        <button type="button" className="quiet x" aria-label={`take colour ${i + 1} out`} title="Take it out" onClick={() => set({ color_palette: pal.filter((_, n) => n !== i) })}><X size={10} /></button></span>)}
        <button type="button" title="Add a colour" aria-label="add a colour" onClick={() => set({ color_palette: [...pal, '#F2A93B'] })}><Plus size={12} /></button></div>
    </Group>
    <Group name="Camera" n={filled(t, ['camera'])}>
      <Field section="camera" label="shot size" field="camera.distance" value={c.distance ?? ''} onChange={(distance) => cam({ distance })} />
      <Field section="camera" label="angle" field="camera.angle" value={c.angle ?? ''} onChange={(angle) => cam({ angle })} />
      <Field section="camera" label="lens" field="camera.lens" value={c.lens ?? ''} onChange={(lens) => cam({ lens })} />
      <Field section="camera" label="depth of field" field="camera.depth_of_field" value={c.depth_of_field ?? ''} onChange={(depth_of_field) => cam({ depth_of_field })} />
      <Field section="camera" label="aperture" field="camera.f-number" value={c['f-number'] ?? ''} onChange={(v) => cam({ 'f-number': v })} />
    </Group>
    <Group name="A sentence before the fields" n={p.text.trim() ? 1 : 0}><textarea className="full" rows={2} value={p.text} aria-label="a sentence before the fields" placeholder="also what stands under Text" onChange={(e) => g.set({ text: e.target.value })} /></Group>
  </>
}

/** Text ↔ Tree ↔ JSON, carrying what was written where that is possible. */
function change(to: PromptMode): void {
  const g = useGenerate.getState(), from = g.panel.prompt_mode
  if (to === 'json' && from === 'tree') g.treeToJson()
  else if (to !== 'tree' || from !== 'json' || g.jsonToTree()) { if (useGenerate.getState().panel.prompt_mode !== to) g.set({ prompt_mode: to }) }
}

export function PromptColumn() {
  const kind = useStudio((s) => s.kind), p = useGenerate((g) => g.panel), pv = useGenerate((g) => g.preview), wrong = useGenerate((g) => g.previewError), caps = useSession((s) => s.capabilities), cap = caps?.models[panelModelOf(p, caps)], n = pv?.word_count ?? 0
  return (
    <section className="st-col-part st-prompt" aria-label="the prompt">
      <div className="st-row"><div className="segmented" role="group" aria-label="how the prompt is written">{MODES.map(([m, label, hint]) => <button key={m} type="button" className={p.prompt_mode === m ? 'active' : ''} aria-pressed={p.prompt_mode === m} title={hint} onClick={() => change(m)}>{label}</button>)}</div>
        <CommandButton id="studio.name" /><span className="spacer" /><small className={`counter${n >= 30 && n <= 80 ? ' ok' : n > 120 ? ' warn' : ''}`}>{n === 1 ? 'one word' : `${n} words`}</small></div>
      {p.prompt_mode === 'text' ? <Words /> : p.prompt_mode === 'tree' ? <Tree kind={kind} />
        : <><Named bar={MAKING} text={p.json_text} rows={12} label="words" placeholder="{ }" run="studio.make" /><div className="st-row"><button type="button" onClick={() => { try { useGenerate.getState().set({ json_text: JSON.stringify(JSON.parse(p.json_text || '{}'), null, 2) }) } catch { /* what is wrong stands below */ } }}>Set it out in lines</button></div>
          {wrong && <p className="st-facts" role="alert">{wrong}</p>}</>}
      {(!cap || honoursNegative(cap)) && <Group name="What should not be in it" n={p.negative.trim() ? 1 : 0}><Field section="prompt" label="not" field="negative" value={p.negative} onChange={(negative) => useGenerate.getState().set({ negative })} /></Group>}
      <PreviewSection />
    </section>
  )
}
