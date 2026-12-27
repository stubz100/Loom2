// U3 (D157, proto01_UI2 03): World — the entities, made and readied for Clay. The rail picks the class (or Look, Sketches), the header the
// entity and its version (and what it still owes; the author, 2026-10-29: its description is the Sheet's, its voice the Inspector's), the
// centre is the version's bin (one grid, roles as badges and filters), the Inspector the selected creation.
// U3a: the frame, the header, the bin and the Inspector; Make and Edit come into the left column in U3b. RS1 (D197, proto02 01 §4): the
// mode rail is Make · Edit · Clay — the entity's 3D is here again (WorldClay), one readiness line says the pictures and the 3D.
import { Pane, Properties } from '../../frame/Properties'
import { Box, MapPin, Palette, PenLine, User } from 'lucide-react'
import { lazy, memo, Suspense, useEffect } from 'react'
import { api } from '../../api/client'
import { CommandButton, MenuButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { command, isEnabled, runCommand, type MenuItem } from '../../frame/commands'
import { showMenu } from '../../frame/ContextMenu'
import { profileMenu } from '../../suites/story/storyCommands'
import { useSession } from '../../store/session'
import type { Profile } from '../../api/types'
import { navigate } from '../../frame/router'
import { useStory, type ProfileClass } from '../../suites/story/storyStore'
import { Part } from '../Part'
import { PromptBlock } from '../PromptBlock'
import { entityReadiness, type ReadyItem } from './readiness'
import { WorldMake } from './WorldMake'
import { ClayTabs, WorldBuilder, WorldClayCentre, WorldClayColumn, WorldClayInspector, worldClayObject } from './WorldClay'
import { CLASSES, CLASS_LABEL, ONE, passes, startWorld, useWorld, type BinItem, type RoleFilter, type WorldRail } from './worldStore'
import { MOUTH } from './mouth'
import { SIDES } from '../../suites/story/sidesStore'
import './worldCommands'
import './world.css'
import { NoProject } from '../NoProject'
import { asBinThing, thingMenu } from '../bin/binMenus'

/** D259: *For a shot ▸* on a picture of the entity's bin (a sep before it), none when it cannot go to a shot. */

// U3c: the editor loads on the first Edit (its Pixi code stays out of World until then); the voices block with its use.
const Voices = lazy(() => import('../../suites/story/VoicesBlock').then((m) => ({ default: m.VoicesBlock })))

const EditColumn = lazy(() => import('./WorldEdit').then((m) => ({ default: m.WorldEditColumn })))
const EditCentre = lazy(() => import('./WorldEdit').then((m) => ({ default: m.WorldEditCentre })))
const EditInspector = lazy(() => import('./WorldEdit').then((m) => ({ default: m.WorldEditInspector })))
// U3d: Look and Sketches (the style editor and Image's whole column load with them)
const LookColumn = lazy(() => import('./WorldLook').then((m) => ({ default: m.LookColumn })))
const LookCentre = lazy(() => import('./WorldLook').then((m) => ({ default: m.LookCentre })))
const LookInspector = lazy(() => import('./WorldLook').then((m) => ({ default: m.LookInspector })))
const SketchColumn = lazy(() => import('./WorldSketches').then((m) => ({ default: m.SketchColumn })))
const SketchCentre = lazy(() => import('./WorldSketches').then((m) => ({ default: m.SketchCentre })))
const SketchInspector = lazy(() => import('./WorldSketches').then((m) => ({ default: m.SketchInspector })))

const RAIL_ICON: Record<WorldRail, typeof User> = { character: User, prop: Box, place: MapPin, look: Palette, sketches: PenLine }
/** 03 §2: an item is its verb — the Cast command that makes it (they act on the entity the header shows: the Story store's selection). */
// D161: a picture item opens Make, whose A-pose section makes and picks it (a click here queues nothing); RS1: a 3D item opens Clay
const READY_VERB: Record<string, string> = { ...Object.fromEntries(['a_pose_front', 'a_pose_back', 'a_pose_side', 'hand_picture', 'feet_picture', 'reference', 'set_picture'].map((k) => [k, 'world.mode.make'])),
  carried: 'world.carried.prop', tpose: 'world.mode.make',                             // M4; W11
  ...Object.fromEntries(['body', 'shell', 'model', 'height', 'set', 'faces'].map((k) => [k, 'world.mode.clay'])) }
/** M3, M4: what a warning chip says on hover. */
const warnTitle = (x: ReadyItem) => (x.id === 'tpose'
  ? 'The A-pose holds its arms level (a T-pose), not about 30° out: the fit took it, but the shell and Wan Animate follow the arms as drawn — make candidates in Make\'s A-pose section'
  : x.id === 'carried'
  ? `${x.detail}: the A-pose leaves it out (its hands open, no props), so a performance has it only from the words and it comes and goes — a click makes it a World prop, which Clay's Hold ▸ puts in the hand`
  : `${x.detail} — made before the sheet said so: make it again, or set the colour back`)
const BADGE: Record<string, string> = { hero: '★', reference: 'ref', a_pose_front: 'A·F', a_pose_back: 'A·B', a_pose_side: 'A·S', hand_picture: 'hand', feet_picture: 'feet', set_picture: 'set', model: '3D', ...Object.fromEntries(MOUTH.map((m) => [`mouth_${m.key}`, m.key === 'closeup' ? '◎' : m.label.split(' ')[0].toLowerCase()]))}
const FILTERS: [RoleFilter, string][] = [['all', 'all'], ['hero', 'hero'], ['reference', 'references'], ['a_pose', 'A-pose'], ['set_picture', 'set'], ['model', 'model'], ['candidate', 'candidates']]

function Rail() {
  const rail = useWorld((s) => s.rail)
  const entry = (r: WorldRail, label: string) => {
    const Icon = RAIL_ICON[r]
    return <button key={r} className={`w-rail-btn${rail === r ? ' active' : ''}`} title={label} aria-label={label} data-rail={r} onClick={() => useWorld.getState().setRail(r)}
      onContextMenu={r === 'character' || r === 'prop' ? (e) => { useWorld.getState().setRail(r); showMenu(e, [{ cmd: 'world.lineup' }, { sep: true }, { cmd: 'world.entity.new' }]) } : undefined}><Icon size={18} /></button>   // RS1 (CW5): the class's line-up
  }
  return <nav className="w-rail" aria-label="World">{CLASSES.map((c) => entry(c, CLASS_LABEL[c]))}<span className="w-rail-sep" />{entry('look', 'Look')}{entry('sketches', 'Sketches')}</nav>
}

function Header() {
  const rail = useWorld((s) => s.rail)
  const profiles = useStory((s) => s.profiles)
  const p = useStory((s) => s.profiles.find((x) => x.id === s.profileId))
  const vid = useStory((s) => s.versionId)
  const bin = useWorld((s) => s.bin)
  const cls = rail as ProfileClass
  const mine = profiles.filter((x) => x.cls === cls)
  const entities = (): MenuItem[] => [...mine.map((x) => ({ label: x.name, checked: x.id === p?.id, run: () => useWorld.getState().pick(x.id) })), { sep: true }, { cmd: 'world.entity.new', label: `New ${ONE[cls]}…` }]
  if (!p) return (
    <div className="w-head">
      <div className="w-head-row"><MenuButton label={mine.length ? `Pick a ${ONE[cls]}` : `No ${ONE[cls]} yet`} items={entities} text /><CommandButton id="world.entity.new" /></div>
    </div>
  )
  const v = p.versions.find((x) => x.id === vid) ?? p.versions[0]
  const versions = (): MenuItem[] => [...p.versions.map((x) => ({ label: `${x.id}${x.label && x.label !== x.id ? ` · ${x.label}` : ''}${x.state === 'final' ? ' · final' : ''}`, checked: x.id === v.id, run: () => useWorld.getState().pick(p.id, x.id) })),
    { sep: true }, { cmd: 'world.version.new' }, { cmd: 'world.version.final' }]
  const refs = bin?.items.filter((x) => x.roles.includes('reference') || x.roles.includes('hero')).length ?? 0
  const prompt = (role: string) => bin?.items.find((x) => x.roles.includes(role))?.asset.prompt_text ?? null
  const r = entityReadiness(p, v, refs, { hero: prompt('hero'), a_pose_front: prompt('a_pose_front') })   // M3: what the pictures were made with; RS1: the pictures, then the 3D
  return (
    <div className="w-head" data-testid="world-header">
      <div className="w-head-row" onContextMenu={(e) => { e.preventDefault(); showMenu(e, profileMenu()) }}>{/* D255: the entity's verbs (Story's Cast list's, moved here) */}
        <MenuButton label={p.name} items={entities} text />
        <MenuButton label={`${v.id}${v.label && v.label !== v.id ? ` · ${v.label}` : ''}${v.state === 'final' ? ' · final' : ''}`} items={versions} text />
        <span className="spacer" /><CommandButton id="world.entity.new" />
      </div>
      <div className="w-ready" data-testid="world-readiness">
        {r.items.map((x) => {
          const verb = READY_VERB[x.id], c = verb ? command(verb) : undefined
          if (x.state === 'warn') return c ? <button key={x.id} className="w-ready-item warn" data-ready={x.id} disabled={!isEnabled(c)} title={warnTitle(x)} onClick={() => runCommand(verb!)}>⚠ {x.label}</button>
            : <span key={x.id} className="w-ready-item warn" data-ready={x.id} title={warnTitle(x)}>⚠ {x.label}</span>
          const text = <>{x.state === 'done' ? '✓' : x.state === 'owed' ? '○' : '–'} {x.label}{x.detail ? ` ${x.detail}` : ''}</>
          return c && x.state !== 'done' ? <button key={x.id} className={`w-ready-item ${x.state}`} data-ready={x.id} disabled={!isEnabled(c)} title={verb === 'world.mode.clay' ? `${x.label}: in Clay` : `${x.label}: in Make, below the sheet`} onClick={() => runCommand(verb!)}>{text}</button>
            : <span key={x.id} className={`w-ready-item ${x.state}`} data-ready={x.id} title={x.state === 'done' ? 'done' : x.state === 'owed' ? 'owed' : 'optional'}>{text}</span>
        })}
        <b className={`w-ready-line${r.owed ? '' : ' ok'}`}>{r.line}</b>
      </div>
    </div>
  )
}

/** FB5: the Bin's right-click — a picture into a slot of the mouth chart. */
const SIDES_MENU: MenuItem = { label: 'Use as a side of the prop', items: SIDES.map((s) => ({ cmd: `world.creation.side.${s.id}` })) }   // D282
const MOUTH_MENU: MenuItem = { label: 'Use in the mouth chart', items: MOUTH.map((m) => ({ cmd: `world.creation.mouth.${m.key}` })) }

/** JF6 (review J33, RQ3): Make's left column — the version's own pictures (its hero, references, A-pose and rig pictures, a set picture) as
 *  tiles, picked and right-clicked as in the Bin, so what the form is made from stays in view while Properties scrolls (D217). */
const OWN_ROLES = ['hero', 'reference', 'a_pose_front', 'a_pose_back', 'a_pose_side', 'hand_picture', 'feet_picture', 'set_picture', ...MOUTH.map((m) => `mouth_${m.key}`)]   // FB5: the mouth chart
function VersionPictures() {
  const bin = useWorld((s) => s.bin)
  const rank = (it: BinItem) => Math.min(...it.roles.map((r) => (OWN_ROLES.includes(r) ? OWN_ROLES.indexOf(r) : 99)))
  const own = (bin?.items ?? []).filter((it) => it.roles.some((r) => OWN_ROLES.includes(r))).sort((a, b) => rank(a) - rank(b))
  if (!own.length) return <span className="hint">no pictures picked yet <Help text="The hero, the references and the A-pose pictures show here once picked — right-click a picture in the Bin (centre) to pick it." /></span>
  return <div className="w-own" data-testid="world-own-pictures">{own.map((it) => <OwnTile key={it.asset.id} it={it} />)}</div>
}

const ROLE_WORDS: Record<string, string> = { hero: 'the hero', reference: 'a reference', a_pose_front: 'the A-pose front', a_pose_back: 'the A-pose back',
  a_pose_side: 'the A-pose side', hand_picture: 'the hand picture', feet_picture: 'the feet picture', set_picture: 'the set picture',
  ...Object.fromEntries(MOUTH.map((m) => [`mouth_${m.key}`, m.key === 'closeup' ? 'the mouth close-up' : `the mouth for ${m.label}`])) }
/** A tile of Make's left column — picked and right-clicked as the Bin's (its menu is the creation's), named by its role, not a second Bin tile
 *  (no data-id: the Bin's grid stays the one place a picture's tile is found by id). */
const OwnTile = memo(function OwnTile({ it }: { it: BinItem }) {
  const sel = useWorld((s) => s.selected === it.asset.id)
  const role = it.roles.find((r) => ROLE_WORDS[r]) ?? 'reference'
  const menu = (): MenuItem[] => [{ cmd: 'world.mode.edit' }, { sep: true }, { cmd: 'world.creation.hero' }, { cmd: 'world.creation.reference' }, { cmd: 'world.creation.candidate' },
    { cmd: 'world.creation.aposeFront' }, { cmd: 'world.creation.aposeBack' }, { cmd: 'world.creation.aposeSide' }, SIDES_MENU, MOUTH_MENU, { sep: true }, { cmd: 'world.creation.back' }]
  return (
    <button className={`w-own-tile${sel ? ' selected' : ''}`} data-own={it.asset.id} aria-label={ROLE_WORDS[role]} title={it.asset.prompt_text ?? ROLE_WORDS[role]}
      onClick={() => useWorld.getState().select(sel ? null : it.asset.id)} onContextMenu={(e) => { useWorld.getState().select(it.asset.id); showMenu(e, menu()) }}>
      <img src={api.thumbUrl(it.asset.id, 256)} alt="" draggable={false} />
      <span className="w-badge" aria-hidden="true">{BADGE[role] ?? ''}</span>
    </button>
  )
})

/** K83: a tile re-draws only when its own item or selection changes — a sheet keystroke re-rendered the whole grid. */
const Tile = memo(function Tile({ it }: { it: BinItem }) {
  const sel = useWorld((s) => s.selected === it.asset.id)
  const badge = it.roles.map((r) => BADGE[r]).find(Boolean)
  // WD1 (WF4): the entity's picks first, then the Bin's verbs for the picture (Upscale, New angle, Variations, For a shot ▸, Move to …) — the
  // same as anywhere; its Edit and its Trash stay the entity's (World › Edit; the hero is not trashed)
  const menu = (): MenuItem[] => thingMenu(asBinThing(it.asset, it.roles), [{ cmd: 'world.mode.edit' }, { sep: true }, { cmd: 'world.creation.hero' }, { cmd: 'world.creation.reference' }, { cmd: 'world.creation.candidate' },
    { cmd: 'world.creation.aposeFront' }, { cmd: 'world.creation.aposeBack' }, { cmd: 'world.creation.aposeSide' }, { cmd: 'world.creation.handPicture' }, { cmd: 'world.creation.feetPicture' }, { cmd: 'world.creation.setPicture' }, { cmd: 'world.creation.sky' }, SIDES_MENU, MOUTH_MENU, { sep: true }, { cmd: 'world.creation.trash' }, { cmd: 'world.creation.back' }], ['bin.item.edit', 'bin.item.trash'])
  return (
    <button className={`w-tile${sel ? ' selected' : ''}`} data-id={it.asset.id} title={it.asset.prompt_text ?? ''} onClick={() => useWorld.getState().select(sel ? null : it.asset.id)}
      onContextMenu={(e) => { useWorld.getState().select(it.asset.id); showMenu(e, menu()) }}>
      <img src={api.thumbUrl(it.asset.id, 256)} alt="" draggable={false} />
      {badge && <span className="w-badge">{badge}</span>}
    </button>
  )
})

function Bin() {
  const cls = useStory((s) => s.profiles.find((x) => x.id === s.profileId)?.cls)      // K83: the class and name, not the profile (a sheet keystroke)
  const name = useStory((s) => s.profiles.find((x) => x.id === s.profileId)?.name)
  const vid = useStory((s) => s.versionId)
  const bin = useWorld((s) => s.bin)
  const filter = useWorld((s) => s.filter)
  const loading = useWorld((s) => s.loading)
  if (!cls) return <div className="w-empty">Pick or make one in the header.</div>
  const items = (bin?.items ?? []).filter((x) => passes(x, filter))
  return (
    <div className="w-bin" data-testid="world-bin" onClick={(e) => { const t = e.target as HTMLElement; if (t === e.currentTarget || t.classList.contains('w-grid')) useWorld.getState().select(null) }}>{/* W12: a click around the pictures */}
      <div className="w-bin-head">
        <span className="w-path" title={bin?.path ?? ''}>bin/world/{cls}/{name}/{vid}</span>
        <span className="w-chips">{FILTERS.map(([f, l]) => <button key={f} className={filter === f ? 'active' : ''} onClick={() => useWorld.getState().setFilter(f)}>{l}</button>)}</span>
      </div>
      {items.length ? <div className="w-grid">{items.map((it) => <Tile key={it.asset.id} it={it} />)}</div>
        : <div className="w-empty">{loading ? 'Reading the bin…' : filter === 'all' ? 'Nothing made yet' : 'Nothing with this role'}</div>}
    </div>
  )
}

/** U3f (03 §5): the entity's facts — the shots that use it (and how), its versions (a click opens one), its voice, *Delete…*. */
function EntityFacts({ p, binCount }: { p: Profile; binCount: number }) {
  const uses = useStory((s) => s.castUses[p.id]?.uses)
  const vid = useStory((s) => s.versionId)
  useEffect(() => { void useStory.getState().loadCastUses(); void useStory.getState().loadVoices() }, [p.id])
  const HOW: Record<string, string> = { speaker: 'speaks', place: 'its place', figure: 'on its stage', prop: 'on its stage' }
  return (
    <section className="w-entity-facts" data-testid="world-inspector">
      <h4>{p.name}</h4>
      <div className="kv"><span>in the bin</span><span>{binCount}</span></div>
      <div className="w-facts" data-testid="world-uses"><span>used in shots</span>
        {uses?.length ? <ul>{uses.map((u) => <li key={u.shot_id}><button className="link" title={`Open ${u.name} in Story`} onClick={() => { navigate({ suite: 'story', tab: 'flow' }); void import('../shots/shotsStore').then((m) => m.useShots.getState().open(u.shot_id, 'performance')) }}>{u.name}</button>
          <small> · {u.how.map((h) => HOW[h] ?? h).join(', ')} · {u.version}</small></li>)}</ul> : <span className="w-val">none yet</span>}</div>
      <div className="w-facts"><span>versions</span><ul>{p.versions.map((x) => <li key={x.id}><button className={`link${x.id === vid ? ' active' : ''}`} onClick={() => useWorld.getState().pick(p.id, x.id)}>
        {x.id}{x.label && x.label !== x.id ? ` · ${x.label}` : ''}</button><small> · {x.state === 'final' ? 'final' : 'open'}{x.id === p.current ? ' · current' : ''}</small></li>)}</ul></div>
      {p.cls === 'character' && <Suspense fallback={null}><Voices p={p} /></Suspense>}
      <div className="w-verbs"><CommandButton id="story.cast.delete" text label={`Delete ${p.name}…`} /></div>
    </section>
  )
}

/** K9c (D217): Properties' Asset tab in World — the picked creation, its roles, its words and its verbs. */
function Creation() {
  const bin = useWorld((s) => s.bin)
  const selected = useWorld((s) => s.selected)
  const p = useStory((s) => s.profiles.find((x) => x.id === s.profileId))
  const it = bin?.items.find((x) => x.asset.id === selected)
  if (!p || !it) return <Pane />
  return (
    <Pane testId="world-inspector">
      <div className="w-verbs"><CommandButton id="world.creation.back" text label={`Back to ${p.name}`} /></div>{/* W12 */}
      <img className="w-preview" src={api.thumbUrl(it.asset.id, 512)} alt="" />
      <div className="kv"><span>roles</span><span>{it.roles.join(' · ') || '—'}</span></div>
      {it.asset.prompt_text && <PromptBlock text={it.asset.prompt_text} />}{/* W6, W13 */}
      <div className="w-verbs">
        <CommandButton id="world.mode.edit" text /><CommandButton id="world.creation.hero" text /><CommandButton id="world.creation.reference" text /><CommandButton id="world.creation.candidate" text /><CommandButton id="world.creation.trash" text />
      </div>
    </Pane>
  )
}

/** K9a–K9c (proto03 19 §2, D217): World's Properties. Make: **Entity** — the Make form (moved from the left column), then the entity's facts
 *  — and **Asset**, the picked creation (a pick shows it; *Back to …* lets it go). Clay: **Object** (the skeleton's parts, the bench's
 *  selection) where the part has one, and **Entity** — the builder's forms on Build (moved from the left column), then the facts. */
function WorldProperties({ clay }: { clay: boolean }) {
  const selected = useWorld((s) => s.selected)
  const binPick = useWorld((s) => s.binPick)
  const bin = useWorld((s) => s.bin)
  const clayTab = useWorld((s) => s.clayTab)
  const lineup = useWorld((s) => s.lineup)
  const clayPick = useWorld((s) => s.clayPick)
  const p = useStory((s) => s.profiles.find((x) => x.id === s.profileId))
  if (!p) return <Properties place="world" tabs={[]} />
  const facts = <EntityFacts p={p} binCount={bin?.items.length ?? 0} />
  const it = !clay && selected ? bin?.items.find((x) => x.asset.id === selected) : undefined
  const entity = { id: 'entity' as const, body: <Pane className="w-entity" testId="world-entity">{clay ? (clayTab === 'build' || clayTab === 'round' || clayTab === 'sky' || clayTab === 'sides' ? <WorldBuilder /> : null) : <WorldMake />}{facts}</Pane> }
  const tabs = clay
    ? [...(worldClayObject(clayTab, p.cls, lineup) ? [{ id: 'object' as const, body: <WorldClayInspector /> }] : []), entity]
    : [entity, ...(it ? [{ id: 'asset' as const, body: <Creation /> }] : [])]
  // JF4 (review J15, D217): in Clay a bench or skeleton pick shows Object (the key changes with the pick, so a tab chosen by hand holds only until then)
  const pick = clay ? (clayPick && worldClayObject(clayTab, p.cls, lineup) ? { tab: 'object' as const, key: `${p.id}|${clayPick}` } : null)
    : it && binPick ? { tab: 'asset' as const, key: `${p.id}|${it.asset.id}` } : null
  return <Properties place={clay ? `world.clay.${clayTab}` : 'world'} pick={pick} tabs={tabs} />
}

function ModeSwitch() {
  const mode = useWorld((s) => s.mode)
  useWorld((s) => s.selected)                                              // W59: Edit follows the picked picture
  useStory((s) => s.profileId)                                              // Clay follows the entity picked
  return <div className="w-mode segmented" role="group" aria-label="Make, Edit or Clay">
    <button className={mode === 'make' ? 'active' : ''} onClick={() => runCommand('world.mode.make')}>Make</button>
    <button className={mode === 'edit' ? 'active' : ''} disabled={mode !== 'edit' && !isEnabled(command('world.mode.edit')!)} title="Edit the selected creation" onClick={() => runCommand('world.mode.edit')}>Edit</button>
    <button className={mode === 'clay' ? 'active' : ''} data-mode="clay" disabled={mode !== 'clay' && !isEnabled(command('world.mode.clay')!)} title={command('world.mode.clay')?.hint} onClick={() => runCommand('world.mode.clay')}>Clay</button>
  </div>
}

export function WorldLayer() {
  const rail = useWorld((s) => s.rail)
  const mode = useWorld((s) => s.mode)
  const clayTab = useWorld((s) => s.clayTab)
  const project = useSession((s) => s.project)
  useEffect(() => startWorld(), [])
  if (!project?.open) return <div className="w-layer"><Rail /><section className="w-centre wide"><NoProject /></section></div>   // nothing reads before there is one
  const classRail = rail !== 'look' && rail !== 'sketches'
  const freeEdit = !classRail && mode === 'edit'                                    // B2a: a picture that is no entity's, in the editor
  const formsRight = classRail && (mode === 'make' || (mode === 'clay' && (clayTab === 'build' || clayTab === 'round' || clayTab === 'sky' || clayTab === 'sides')))   // K9c (D217): the forms are Properties' — it takes the width
  return (
    <div className={`w-layer${formsRight ? ' w-props-wide' : ''}`} data-testid="world-layer">
      <Rail />
      {classRail ? <>
        <section className="w-left"><Header /><ModeSwitch />{mode === 'clay' && <ClayTabs />}<div className="w-panel">{mode === 'edit' ? <Part label="Edit" quiet="line"><EditColumn /></Part>
          : mode === 'clay' ? <Part label="Clay" quiet="line"><WorldClayColumn /></Part> : <VersionPictures />}</div></section>{/* K9c (D217): Make's form and the builder are Properties' Entity tab */}
        <section className="w-centre" data-mode={mode}>{mode === 'edit' ? <Part label="Edit" fallback={<div className="w-empty">Loading the editor…</div>}><EditCentre /></Part>
          : mode === 'clay' ? <Part label="Clay" fallback={<div className="w-empty">Loading Clay…</div>}><WorldClayCentre empty={<Bin />} /></Part> : <Bin />}</section>
        {mode === 'edit' ? <Part label="Edit" quiet="hide" fallback={<aside className="w-insp" />}><EditInspector /></Part>
          : <WorldProperties clay={mode === 'clay'} />}
      </> : freeEdit ? <>
        <section className="w-left"><div className="w-panel"><Part label="Edit" quiet="line"><EditColumn /></Part></div></section>
        <section className="w-centre"><Part label="Edit" fallback={<div className="w-empty">Loading the editor…</div>}><EditCentre /></Part></section>
        <Part label="Edit" quiet="hide" fallback={<aside className="w-insp" />}><EditInspector /></Part>
      </> : <Suspense fallback={<section className="w-centre wide"><div className="w-empty">Loading…</div></section>}>
        {rail === 'look' ? <><section className="w-left"><div className="w-panel"><LookColumn /></div></section><section className="w-centre"><LookCentre /></section><LookInspector /></>
          : <><section className="w-left"><SketchColumn /></section><section className="w-centre"><SketchCentre /></section><SketchInspector /></>}
      </Suspense>}
    </div>
  )
}
