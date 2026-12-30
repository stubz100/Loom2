// D93 (C8): a Stage figure bound to a Cast character — the Inspector's character (the Cast's characters as hero tiles, "no character", a
// pinned version beside) and the Outliner's tag (who the figure is). The right-click "Bind to a character ▸" is stageCommands.ts bindItems.
import { useEffect } from 'react'
import { Help } from '../../frame/Help'
import { api, http, unwrap } from '../../api/client'
import { useSession } from '../../store/session'
import type { Profile, StageObject } from '../../api/types'
import { CommandButton, CommandRow } from '../../frame/CommandButton'
import { showMenu } from '../../frame/ContextMenu'
import { PresetPanel } from '../../frame/PresetPanel'
import { PresetIcons, type PresetIcon } from '../../frame/PresetIcons'
import { fieldGlyph } from '../../frame/presetGlyphs'
import { profilesForMentions, useStory } from '../story/storyStore'
import { st, useStage } from './stageStore'
import { castPropMenu } from '../story/castProp'

/** D93 (C8): the hero of the version a figure wears, as a thumbnail URL. */
function heroOf(p: Profile | undefined, vid?: string | null): string | null {
  const v = p?.versions.find((x) => x.id === (vid && p.versions.some((y) => y.id === vid) ? vid : p.current))
  return v?.hero_asset_id ? api.thumbUrl(v.hero_asset_id, 256) : null
}

/** D93 (C8): the character a figure is bound to, on its Outliner row — the hero and the name (and the version when pinned). */
export function BoundTag({ o }: { o: StageObject }) {
  const p = useStory((x) => x.profiles.find((y) => y.id === o.profile_id))
  const prop = o.kind === 'mesh'                                                    // D110 (PS3): a mesh bound to a Cast prop
  const place = o.kind === 'set'                                                    // CW7: a built set bound to a Cast place
  const pic = place ? (o.place_set?.sources[0]?.asset_id ?? null) : null
  const img = place ? (pic ? api.thumbUrl(pic, 256) : heroOf(p, o.version)) : prop ? (p ? propThumb(p, o.version) : null) : heroOf(p, o.version)
  const what = place ? 'place' : prop ? 'prop' : 'character'
  return <span className="bound-tag" title={p ? `bound to ${p.name}${o.version ? ` ${o.version}` : ''} — ${place ? 'its set follows the version (refitted, baked or filled in World)' : prop ? 'its 3D model follows the version' : 'its references and sheet go into the frame'}` : `bound to a ${what} no longer in Story`}>
    {img ? <img src={img} alt="" /> : <span className="glyph">{fieldGlyph(what)}</span>}{p?.name ?? 'gone'}{o.version ? ` · ${o.version}` : ''}</span>
}

/** D93 (C8): the Inspector's character of a figure — the Cast's characters as hero tiles and "none"; a pinned version (a costume) beside. */
export function FigureCharacter({ o }: { o: StageObject }) {
  const profiles = useStory((x) => x.profiles)
  const loaded = useStory((x) => x.profilesLoaded)
  useEffect(() => { if (!loaded) profilesForMentions() }, [loaded])
  const chars = profiles.filter((p) => p.cls === 'character')
  const p = o.profile_id ? profiles.find((x) => x.id === o.profile_id) : undefined
  const still = useStage((s) => s.current?.purpose === 'keyframe')
  if (still) return <Who o={o} p={p} all={chars} none="nobody in particular" onPick={(id, v) => st().bindFigure(o.id, id, v)}>
    {p && <div className="kv"><span>body</span><span className="hint">{o.shadow_proxy ? 'their own 3D body' : 'a plain one: there is no 3D body of them yet'}{o.body ? ` · ${o.body.height_m.toFixed(2)} m` : ''}</span></div>}</Who>
  const items: PresetIcon[] = [...chars.map((c): PresetIcon => ({ id: c.id, label: c.name, hint: `${c.current} — its reference images and sheet go into this figure's place in the frame`, icon: fieldGlyph('character'), img: heroOf(c) })),
    { id: NONE, label: 'no character', hint: 'a grey figure the prompt describes', icon: fieldGlyph('free') }]
  return (
    <>
      <div className="kv"><span>character</span><span className="hint">{p ? p.name : chars.length ? 'pick who this figure is' : 'no characters yet — make one in World'}{p && <Help text="Its reference images and sheet go into the frame, figure by figure, left to right." />}</span></div>
      {p                                                                                   /* M8: a bound figure shows who it is — not the tiles Figures + shows, a second click there re-bound it */
        ? <div className="verbs"><button type="button" className="quiet" data-verb="rebind" title={`Bind this figure to another character instead of ${p.name} (Figures + adds a figure)`}
            onClick={(e) => showMenu(e, [...chars.filter((c) => c.id !== p.id).map((c) => ({ label: c.name, run: () => st().bindFigure(o.id, c.id) })), { cmd: 'stage.figure.unbind' }])}>Change ▾</button></div>
        : <PresetIcons label="the figure's character" size={40} items={items} selected={NONE} onPick={(id) => st().bindFigure(o.id, id === NONE ? null : id)}
            onContext={(id, e) => { if (id === NONE) return; useStory.getState().selectProfile(id); showMenu(e, [{ cmd: 'story.cast.openInStory' }]) }} />}
      {p && p.versions.length > 1 && <div className="kv"><span>version</span><select value={o.version ?? ''} aria-label="the character's version" onChange={(e) => st().bindFigure(o.id, p.id, e.target.value || null)}>
        <option value="">current ({p.current})</option>{p.versions.map((v) => <option key={v.id} value={v.id}>{v.label && v.label !== v.id ? `${v.id} · ${v.label}` : v.id}</option>)}</select></div>}
      {p && <div className="kv"><span>body</span><span className="hint">{o.body
        ? `from World — ${o.body.height_m.toFixed(2)} m · ${o.body.build}${o.body.attachments.length ? ` · ${o.body.attachments.map((a) => a.kind).join(', ')}` : ''}`
        : 'the default dummy (no body on its sheet in World)'}</span></div>}{/* CA0: the sheet's body shapes this figure */}
      {p && <ShellLine o={o} p={p} />}{/* D183 (C2c): a character in Clay is its shell */}
      {p && <div className="kv" data-testid="figure-exact"><span>in a final</span><span className="hint"><label title="On: its own layer — performed by Wan Animate on its references and matted over the plate (D184). Off: on the plate as an extra, drawn by the plate's own model from the clay — cheaper, its identity loose.">
        <input type="checkbox" aria-label="exact — its own layer" checked={(o as { exact?: boolean }).exact !== false} onChange={(e) => st().updateObject(o.id, { exact: e.target.checked } as never)} /> {(o as { exact?: boolean }).exact !== false ? 'exact — its own layer' : 'on the plate — an extra'}</label></span></div>}
      {p && <div className="verbs"><CommandRow ids={['stage.figure.unbind', 'stage.figure.openInCast', 'stage.figure.skeleton', 'stage.object.freeCopy']} /></div>}
      {p && <div className="verbs" aria-label="skeleton keys"><CommandRow ids={['stage.skeleton.hold', 'stage.skeleton.cast']} /></div>}{/* CS3: a change of body in a shot is a key */}
      {!p && <div className="verbs"><CommandButton id="stage.object.prototype" text /></div>}{/* CW3: a free figure into an idea */}
    </>
  )
}
const NONE = '__none'

/** D300: in a keyframe's arrangement — who (or what) of the cast it is, in which version; nothing about shots, finals or World. */
function Who({ o, p, all, none, onPick, children }: { o: StageObject; p: Profile | undefined; all: Profile[]; none: string; onPick: (id: string | null, version: string | null) => void; children?: React.ReactNode }) {
  return <>
    <div className="kv"><span>who</span><select value={p?.id ?? ''} aria-label="who of the cast it is" onChange={(e) => onPick(e.target.value || null, null)}><option value="">{none}</option>{all.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
    {p && p.versions.length > 1 && <div className="kv"><span>version</span><select value={o.version ?? ''} aria-label="their version" onChange={(e) => onPick(p.id, e.target.value || null)}>
      <option value="">what the name means now</option>{p.versions.map((v) => <option key={v.id} value={v.id}>{v.label || v.id}</option>)}</select></div>}
    {children}</>
}

const ON_THE_WAY = ['queued', 'running', 'staged'] as string[]
/** D183 (C2c): the figure's shell — here, on its way (its job queued or running), or owed with the way to make it; a figure without
 *  it is a ghost in the viewport until it lands. */
function ShellLine({ o, p }: { o: StageObject; p: Profile }) {
  const v = p.versions.find((x) => x.id === (o.version ?? p.current)) ?? p.versions[0]
  const making = useSession((s) => Object.values(s.jobs).some((j) => j.origin?.surface === 'character_shell' && j.origin?.ref === p.id
    && ((j.origin?.payload as { version?: string } | null | undefined)?.version ?? null) === (v?.id ?? null) && ON_THE_WAY.includes(j.status)))
  if (!v) return null
  const why = !v.anim_ref_asset_id ? 'needs its A-pose picture — in World' : v.anim_ref_note === 'arms_close' ? 'the A-pose holds its arms close — draw it again in World'
    : !v.body_fit_from ? 'fit the body first — Clay › Library › Figures' : null
  const make = async () => {
    try { await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/shell', { params: { path: { pid: p.id, vid: v.id } } })); useSession.getState().toast(`${p.name}'s shell queued — about four minutes`, 'info') }
    catch (e) { useSession.getState().toast(`Shell: ${(e as { detail?: string }).detail ?? e}`, 'error') }
  }
  return <div className="kv" data-testid="figure-shell"><span>shell</span>{o.shadow_proxy ? <span className="hint">its shell — the figure is drawn in it</span>
    : making ? <span className="hint">on its way — a ghost until it lands</span>
    : why ? <span className="hint">owed: {why}</span>
    : <button type="button" className="quiet" data-verb="make-shell" title="Pixal3D makes the shell from the A-pose picture, about four minutes in the background; the figure wears it when it lands" onClick={() => void make()}>Make the shell ▶</button>}</div>
}

// ---- D110 (PS3): props from Story · Cast — a mesh bound to a Cast prop, its version's 3D model following ----------------------------
/** The picture of a prop version: its model's view, else its hero. */
function propThumb(p: Profile, vid?: string | null): string | null {
  const v = p.versions.find((x) => x.id === (vid && p.versions.some((y) => y.id === vid) ? vid : p.current))
  const id = v?.model_asset_id ?? v?.hero_asset_id
  return id ? api.thumbUrl(id, 256) : null
}
const openProp = (id: string) => void import('../../store/origin').then((m) => m.goToStory({ tab: 'cast', id }))   // D125: a prop is a class of Cast

/** PW1 (D272): World's props as library tiles — a prop without its 3D model yet is marked and opens in World. */
export function propTiles(profiles: Profile[]): PresetIcon[] {
  return profiles.filter((p) => p.cls === 'prop').map((p) => { const m = p.versions.find((v) => v.id === p.current)?.model_asset_id
    return { id: p.id, label: p.name, icon: fieldGlyph('prop'), img: propThumb(p),
      hint: m ? "its 3D model, bound to the prop (its version's model follows) — click: the floor in the camera's frame; drag: where the mouse points" : 'no 3D model yet — opens in World to make one', badge: m ? undefined : '!' } })
}
/** PW1: a World prop placed at a point (its model, bound), or opened in World when it has no model yet. */
export function addProp(id: string, at: number[]): void {
  const p = useStory.getState().profiles.find((x) => x.id === id && x.cls === 'prop')
  if (!p) return
  if (p.versions.find((v) => v.id === p.current)?.model_asset_id) st().placeProp(p.id, at); else openProp(p.id)
}

/** Animate's library: the Cast props, each placed (its 3D model, bound to the prop) at the viewport's centre with a click; one without a
 *  model yet opens in Story · Cast to make it. */
export function LibraryProps({ centre }: { centre: () => number[] }) {
  const profiles = useStory((x) => x.profiles)
  const loaded = useStory((x) => x.profilesLoaded)
  useEffect(() => { if (!loaded) profilesForMentions() }, [loaded])
  const props = profiles.filter((p) => p.cls === 'prop')
  const modelOf = (p: Profile) => p.versions.find((v) => v.id === p.current)?.model_asset_id
  const items: PresetIcon[] = props.map((p) => ({ id: p.id, label: p.name, icon: fieldGlyph('prop'), img: propThumb(p),
    hint: modelOf(p) ? "its 3D model at the viewport's centre, bound to the prop (its version's model follows)" : 'no 3D model yet — opens in World to make one', badge: modelOf(p) ? undefined : '!' }))
  const place = (id: string) => { const p = props.find((x) => x.id === id); if (!p) return; if (modelOf(p)) st().placeProp(p.id, centre()); else openProp(p.id) }
  return <PresetPanel label="World's props" items={items} showText onPick={place} empty="None yet — make one in World: its images first, then its 3D model." title="A World prop's 3D model at the viewport's centre, bound to the prop"
    onContext={(id, e) => { e.preventDefault(); const p = props.find((x) => x.id === id); if (p) showMenu(e, [{ label: 'Place in the scene', run: () => place(id), disabled: !modelOf(p) }, { label: 'Open in World', run: () => openProp(id) }]) }} />
}

const heightWords = (h: number | null) => (h != null ? `${h.toFixed(2)} m` : 'its own size')   // CW4
/** The Inspector's prop of a mesh: the Cast props with a model as tiles and "no prop"; a pinned version beside. */
export function MeshProp({ o }: { o: StageObject }) {
  const profiles = useStory((x) => x.profiles)
  const loaded = useStory((x) => x.profilesLoaded)
  useEffect(() => { if (!loaded) profilesForMentions() }, [loaded])
  const props = profiles.filter((p) => p.cls === 'prop' && p.versions.some((v) => v.model_asset_id))
  const p = o.profile_id ? profiles.find((x) => x.id === o.profile_id) : undefined
  const ver = p?.versions.find((v) => v.id === (o.version ?? p.current))
  const still = useStage((s) => s.current?.purpose === 'keyframe')
  if (still) return <Who o={o} p={p} all={props} none="a 3D model of its own" onPick={(id, v) => st().bindProp(o.id, id, v)}>
    <div className="kv"><span>height</span>{p ? <span className="hint">{heightWords(o.height_m ?? ver?.height_m ?? null)}, the same everywhere</span>
      : <span><input type="number" key={`h${o.height_m ?? ''}`} defaultValue={o.height_m ?? ''} min={0.01} max={100} step={0.05} placeholder="its own size" aria-label="its height in metres"
        onBlur={(e) => { const v = e.target.value.trim(), h = v ? Number(v) : null; if (h !== (o.height_m ?? null) && (h === null || h > 0)) st().setHeight(o.id, h) }} onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /> m</span>}</div></Who>
  const items: PresetIcon[] = [...props.map((c): PresetIcon => ({ id: c.id, label: c.name, hint: `${c.current} — its 3D model, made in World`, icon: fieldGlyph('prop'), img: propThumb(c) })),
    { id: NONE, label: 'no prop', hint: 'a mesh of its own, not a World prop', icon: fieldGlyph('free') }]
  return (
    <>
      <div className="kv"><span>prop</span><span className="hint">{p ? `${p.name} — ${ver?.model_asset_id ? 'its version\'s 3D model follows' : 'this version has no 3D model yet (the mesh stays)'}` : props.length ? 'bind it to a World prop' : 'no props with a 3D model yet'}</span></div>
      <PresetIcons label="the mesh's prop" size={40} items={items} selected={o.profile_id ?? NONE} onPick={(id) => st().bindProp(o.id, id === NONE ? null : id)}
        onContext={(id, e) => { if (id !== NONE) showMenu(e, [{ label: 'Open in World', run: () => openProp(id) }]) }} />
      {p && p.versions.length > 1 && <div className="kv"><span>version</span><select value={o.version ?? ''} aria-label="the prop's version" onChange={(e) => st().bindProp(o.id, p.id, e.target.value || null)}>
        <option value="">current ({p.current})</option>{p.versions.map((v) => <option key={v.id} value={v.id}>{v.label && v.label !== v.id ? `${v.id} · ${v.label}` : v.id}{v.model_asset_id ? '' : ' (no model)'}</option>)}</select></div>}
      <div className="kv"><span>height</span>{p                                                       /* CW4 (03 §4): the model at a height in metres */
        ? <span className="hint">{heightWords(o.height_m ?? ver?.height_m ?? null)} — the prop's, set in World</span>
        : <span><input type="number" key={`h${o.height_m ?? ''}`} defaultValue={o.height_m ?? ''} min={0.01} max={100} step={0.05} placeholder="its own size" aria-label="the mesh's height in metres"
            onBlur={(e) => { const v = e.target.value.trim(), h = v ? Number(v) : null; if (h !== (o.height_m ?? null) && (h === null || h > 0)) st().setHeight(o.id, h) }}
            onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} /> m</span>}</div>
      {p && <div className="verbs"><button className="quiet" onClick={() => openProp(p.id)} title="The prop's page in World: its model, its height, its bench">Edit in World</button><CommandButton id="stage.object.freeCopy" text /></div>}
      {!p && o.asset_id && <div className="verbs"><button className="quiet" data-verb="cast-prop" title="A new World prop with this model (bound here), or this model for a prop you have"
        onClick={(e) => { const id = o.asset_id!; const a = useStage.getState().meshes.find((m) => m.id === id)
          showMenu(e, castPropMenu({ id, parents: a?.parents ?? [] }, (pid) => st().bindProp(o.id, pid)).items) }}>Make it a Cast prop ▾</button><CommandButton id="stage.object.prototype" text /></div>}   {/* proto01_UIcast CF8; CW3: or an idea */}
    </>
  )
}
