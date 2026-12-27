// RS1 (D197, proto02 01 §4.2): World › Clay — the entity's 3D, where the entity is. The third mode beside Make and Edit, for the version in
// the header: a character's Figure (the body fitted to the A-pose, the shell), Skeleton (the rigging screen, D190), Poses (its own poses,
// made on the bench) and the bench's own things; a prop's Model; a place's Set. Moved whole from Clay's Library (C0, D181), which keeps the
// animations. The centre is the bench — the entity alone on a floor in Clay's own engine (D142's bench stage) — or the skeleton screen;
// an entity with nothing to stand on a bench yet shows its bin. D270: Set, Model and Figure draw the bench as a look (the viewport only); the
// Bench tab is gone — the line-up keeps the full stage.
import { Pane } from '../../frame/Properties'
import { lazy, Suspense, useEffect } from 'react'
import { http, unwrap } from '../../api/client'
import type { Profile } from '../../api/types'
import { CommandButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { useSession } from '../../store/session'
import { shellBlocked, useStory } from '../../suites/story/storyStore'
import { adjustKey } from '../../frame/adjustLast'
import { useRound } from '../../suites/story/roundStore'
import { Part } from '../Part'
import { benchShown, CLAY_TABS, useWorld } from './worldStore'

// the bench's parts load with it (three.js); the builders with the class
const ClayColumn = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: ({ tab }: { tab: string }) => <m.ClayColumn tab={tab} /> })))
const ClayStrip = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.Strip })))
const ClayStage = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.Stage })))
const StageLook = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.StageLook })))   // D270: the 3D view of Set, Model, Figure
const LookFold = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.LookFold })))
const SelectionInspector = lazy(() => import('../../suites/stage/StageParts').then((m) => ({ default: m.SelectionInspector })))
const SkeletonBench = lazy(() => import('../../suites/stage/SkeletonBench'))
const SkeletonParts = lazy(() => import('../../suites/stage/SkeletonBench').then((m) => ({ default: m.SkeletonParts })))
const RigPanel = lazy(() => import('../../suites/stage/RigPanel'))
const ClayPickReporter = lazy(() => import('./clayPick'))                   // JF4 (J15): the bench's pick for Properties
const CastBody = lazy(() => import('../../suites/story/CastBody').then((m) => ({ default: m.CastBody })))
const PropModel = lazy(() => import('../../suites/story/CastParts').then((m) => ({ default: m.PropModel })))
const AnimTestForm = lazy(() => import('../../suites/story/AnimTestForm').then((m) => ({ default: m.AnimTestForm })))   // RS2c: the turn test's run form
const MeshRunForm = lazy(() => import('../../suites/story/MeshRunForm').then((m) => ({ default: m.MeshRunForm })))   // RS2: the shell's run form
const PlaceRound = lazy(() => import('../../suites/story/PlaceRound').then((m) => ({ default: m.PlaceRound })))   // D279: a place all round
const PlaceSky = lazy(() => import('../../suites/story/PlaceSky').then((m) => ({ default: m.PlaceSky })))   // D281: its sky
const SkyPictures = lazy(() => import('../../suites/story/PlaceSky').then((m) => ({ default: m.SkyPictures })))
const SkyCentre = lazy(() => import('../../suites/story/PlaceSky').then((m) => ({ default: m.SkyCentre })))
const PropSides = lazy(() => import('../../suites/story/PropSides').then((m) => ({ default: m.PropSides })))   // D282: a prop's side pictures
const SidesPictures = lazy(() => import('../../suites/story/PropSides').then((m) => ({ default: m.SidesPictures })))
const SidesCentre = lazy(() => import('../../suites/story/PropSides').then((m) => ({ default: m.SidesCentre })))
const RoundPictures = lazy(() => import('../../suites/story/PlaceRound').then((m) => ({ default: m.RoundPictures })))
const RoundCentre = lazy(() => import('../../suites/story/RoundView').then((m) => ({ default: m.RoundCentre })))
const PlaceSetSection = lazy(() => import('../../suites/story/CastSet').then((m) => ({ default: m.PlaceSetSection })))

type Version = Profile['versions'][number]
const useEntity = (): { p: Profile | undefined; v: Version | undefined } => {
  const p = useStory((s) => s.profiles.find((x) => x.id === s.profileId))
  const vid = useStory((s) => s.versionId)
  return { p, v: p ? p.versions.find((x) => x.id === vid) ?? p.versions[0] : undefined }
}

/** The parts of Clay for the entity's class (a character: Figure · Skeleton · Poses · Bench). */
export function ClayTabs() {
  const tab = useWorld((s) => s.clayTab)
  const lineup = useWorld((s) => s.lineup)
  const { p } = useEntity()
  if (!p) return null
  return <div className="w-mode w-clay-tabs segmented" role="group" aria-label="The parts of Clay" data-testid="world-clay-tabs">
    {CLAY_TABS[p.cls].map((t) => <button key={t.id} type="button" className={tab === t.id && !lineup ? 'active' : ''} aria-pressed={tab === t.id && !lineup} data-tab={t.id} title={t.hint}
      onClick={() => useWorld.getState().setClayTab(t.id)}>{t.label}</button>)}
  </div>
}

const ON_THE_WAY = ['queued', 'running', 'staged'] as string[]
/** D183 (C2c): the characters whose shell is owed — a fitted body on an A-pose, no shell yet, none on its way — made in one go, each a
 *  Pixal3D job after the other; a scene's figure wears its shell when it lands. */
function MakeShells() {
  const profiles = useStory((s) => s.profiles)
  const making = useSession((s) => Object.values(s.jobs).filter((j) => j.origin?.surface === 'character_shell' && ON_THE_WAY.includes(j.status))
    .map((j) => `${j.origin!.ref}/${(j.origin!.payload as { version?: string } | null)?.version ?? ''}`).join(' '))
  const owed = profiles.filter((x) => x.cls === 'character').flatMap((x) => x.versions.filter((y) => !y.shell_asset_id && y.body_fit_from && y.anim_ref_asset_id && y.anim_ref_note !== 'arms_close').map((y) => ({ p: x, v: y })))
    .filter(({ p, v }) => !making.split(' ').includes(`${p.id}/${v.id}`))
  if (owed.length < 2) return null                                           // one owed is this page's own Make the shell ▶
  const go = async () => {
    let n = 0
    for (const { p, v } of owed) {
      try { await unwrap(http.POST('/story/profiles/{pid}/versions/{vid}/shell', { params: { path: { pid: p.id, vid: v.id } } })); n++ }
      catch (e) { useSession.getState().toast(`${p.name}'s shell: ${(e as { detail?: string }).detail ?? e}`, 'error') }
    }
    if (n) useSession.getState().toast(`${n} shell${n === 1 ? '' : 's'} queued — about four minutes each, one after another`, 'info')
  }
  return <button type="button" className="quiet" data-testid="make-shells" onClick={() => void go()}
    title={`${owed.map((x) => x.p.name).join(', ')} — Pixal3D makes each shell from its A-pose picture in the background; a scene's figure wears it when it lands (D183)`}>Make every owed shell ({owed.length})</button>
}

/** JF4 (review J12): why the shell cannot be made again now — cast.shell.make's check for that version. */
function shellAgainWhy(pid: string, vid: string): string | null {
  const v = useStory.getState().profiles.find((x) => x.id === pid)?.versions.find((x) => x.id === vid)
  if (!v) return 'the version is gone'
  if (!useSession.getState().capabilities?.mesh?.model_id) return 'no image-to-3D model in this build'
  return shellBlocked(v)
}

/** K9f (proto03 19 §4): the shell's form at Properties' foot for the version it last made — its ▶ (adjust.redo) makes it again. */
function LastShell({ pid, vid }: { pid: string; vid: string }) {
  const p = useStory((s) => s.profiles.find((x) => x.id === pid))
  const v = p?.versions.find((x) => x.id === vid)
  if (!p || !v) return <span className="hint">The version is gone.</span>
  return <MeshRunForm p={p} v={v} testId="shell-run-form-last"><CommandButton id="adjust.redo" className="primary adjust-redo" text label={`Make ${p.name}'s shell ▶`} /></MeshRunForm>
}

/** The entity's builder — the body with its fit and shell; a prop's model and height; a place's set. K9c (D217): Properties' Entity tab. */
export function WorldBuilder() {
  const { p, v } = useEntity()
  if (!p || !v) return null
  return <Suspense fallback={null}><Builder p={p} v={v} /></Suspense>
}

function Builder({ p, v }: { p: Profile; v: Version }) {
  const tab = useWorld((s) => s.clayTab)
  return (
    <div className="w-sheet cast-page" data-testid="world-clay-builder">
      {p.cls === 'character' && <Part label="The body" quiet="line"><section className="w-build-body"><h3>Body <Help text="The figure Clay draws the character with: its height, build and proportions fitted to the A-pose front (picked in Make), its shell (the 3D model of the A-pose) and its skeleton." /></h3>
        <CastBody p={p} v={v} />
        <h3>Shell <Help text="The 3D model of the A-pose front, made in the background: the clay the character's figures are drawn in. The form is what runs — also when a fitted body queues the shell by itself (D183)." /></h3>
        <MeshRunForm p={p} v={v} testId="shell-run-form" adjust={{ key: adjustKey.shell(p.id, v.id), label: 'Make the shell ▶', thing: p.name, Form: () => <LastShell pid={p.id} vid={v.id} />,
          redo: { label: 'Make the shell again ▶', why: () => shellAgainWhy(p.id, v.id), run: () => void useStory.getState().makeShell({ pid: p.id, vid: v.id }) } }}><CommandButton id="cast.shell.make" text /><MakeShells /></MeshRunForm>
        <h3>Test <Help text="The turn test: the figure turning on the spot, performed from the A-pose on the shots' own guide — a GPU job; its cost is asked first." /></h3>
        <AnimTestForm p={p} v={v}><CommandButton id="story.cast.testAnimRef" text /></AnimTestForm></section></Part>}
      {p.cls === 'prop' && tab === 'sides' && <Part label="Four sides" quiet="line" fallback={<section className="prop-sides" />}><PropSides p={p} v={v} /></Part>}
      {p.cls === 'prop' && tab !== 'sides' && <Part label="The model" quiet="line"><PropModel p={p} v={v} /></Part>}
      {p.cls === 'place' && tab === 'round' && <Part label="All round" quiet="line" fallback={<section className="place-round" />}><PlaceRound p={p} v={v} /></Part>}
      {p.cls === 'place' && tab === 'sky' && <Part label="Sky" quiet="line" fallback={<section className="place-round" />}><PlaceSky p={p} v={v} /></Part>}
      {p.cls === 'place' && tab !== 'round' && tab !== 'sky' && <Part label="The set" quiet="line" fallback={<section className="place-set" />}><PlaceSetSection p={p} v={v} /></Part>}
    </div>
  )
}

/** Clay's left column: the skeleton panel, or the bench's own column (Poses is its Motion section). K9c (D217): the builder's forms are
 *  Properties' Entity tab. */
export function WorldClayColumn() {
  const tab = useWorld((s) => s.clayTab)
  const look = useRound((s) => s.view === 'look')
  const { p, v } = useEntity()
  if (!p || !v) return <span className="hint">Pick or make one in the header.</span>
  if (tab === 'skeleton' && p.cls === 'character') return <Part label="The skeleton panel" fallback={<div className="w-empty">Loading…</div>}><RigPanel /></Part>
  if (tab === 'poses' || tab === 'bench') return <Suspense fallback={null}><ClayColumn tab={tab === 'poses' ? 'motion' : 'scene'} /></Suspense>   // 'bench': the line-up's
  if (tab === 'round') return <Suspense fallback={null}><RoundPictures p={p} v={v} />{look && benchShown(p, v, tab) ? <LookFold /> : null}</Suspense>   // D279
  if (tab === 'sky') return <Suspense fallback={null}><SkyPictures p={p} v={v} />{look && benchShown(p, v, tab) ? <LookFold /> : null}</Suspense>   // D281
  if (tab === 'sides') return <Suspense fallback={null}><SidesPictures p={p} v={v} /></Suspense>   // D282
  if (tab === 'build' && benchShown(p, v, tab)) return <Suspense fallback={null}><LookFold /></Suspense>                // D270: the 3D view's settings
  return null
}

/** Clay's centre: the bench (opened for the version when it changes), the skeleton screen, or — nothing to stand on a bench yet — `empty`. */
export function WorldClayCentre({ empty }: { empty: React.ReactNode }) {
  const tab = useWorld((s) => s.clayTab)
  const lineup = useWorld((s) => s.lineup)
  const benchFor = useWorld((s) => s.benchFor)
  const { p, v } = useEntity()
  const look = useRound((s) => s.view === 'look')
  const can = tab !== 'sides' && benchShown(p, v, tab) && ((tab !== 'round' && tab !== 'sky') || look)            // D279: the picture first; its 3D view when asked for
  const key = p && v ? `${p.id}/${v.id}` : null
  const camKey = p?.cls === 'place' ? JSON.stringify([v?.place_set?.sources[0]?.camera ?? null, v?.pieces?.find((x) => x.id === v.pano?.piece_id)?.transform ?? null]) : ''   // D270: the set built again moves the look's camera
  useEffect(() => { if (tab !== 'skeleton' && !lineup && can) void useWorld.getState().ensureBench() }, [key, tab, lineup, can])
  useEffect(() => { if (camKey && (tab === 'build' || tab === 'round' || tab === 'sky') && !lineup && can) void useWorld.getState().ensureBench(true) }, [camKey])   // eslint-disable-line react-hooks/exhaustive-deps
  if (tab === 'skeleton' && p?.cls === 'character') return <Part label="The skeleton bench" fallback={<div className="w-empty">Loading the bench…</div>}><div className="w-skeleton" data-testid="world-skeleton"><SkeletonBench /></div><Suspense fallback={null}><ClayPickReporter skeleton /></Suspense></Part>
  if (!lineup && tab === 'round' && p && v) return <Suspense fallback={<div className="w-empty">Loading…</div>}><RoundCentre p={p} v={v} look={can ? (benchFor === key ? <StageLook within /> : <div className="w-empty">Opening the 3D view…</div>) : null} /></Suspense>
  if (!lineup && tab === 'sky' && v) return <Suspense fallback={<div className="w-empty">Loading…</div>}><SkyCentre v={v} look={can ? (benchFor === key ? <StageLook within /> : <div className="w-empty">Opening the 3D view…</div>) : null} /></Suspense>
  if (!lineup && tab === 'sides' && v) return <Suspense fallback={<div className="w-empty">Loading…</div>}><SidesCentre v={v} /></Suspense>   // D282
  if (!lineup && !can) return <>{empty}</>
  if (!lineup && benchFor !== key) return <div className="w-empty">Opening the 3D view…</div>
  if (!lineup && tab === 'build') return <Suspense fallback={<div className="w-empty">Loading the 3D view…</div>}><div className="w-edit-stage w-look" data-testid="world-clay"><StageLook /></div></Suspense>   // D270: a look, not a second scene editor
  return <Suspense fallback={<div className="w-empty">Loading Clay…</div>}><div className="strip w-edit-strip"><ClayStrip /></div><div className="w-edit-stage" data-testid="world-clay" data-lineup={lineup || undefined}><ClayStage /></div><ClayPickReporter skeleton={false} /></Suspense>
}

/** Clay's Object tab: the skeleton screen's parts, the bench's selected thing (Poses, Bench, the line-up); none on the builder. */
export function worldClayObject(tab: string, cls: string | undefined, lineup: boolean): boolean {
  return (tab === 'skeleton' && cls === 'character') || tab === 'poses' || tab === 'bench' || lineup
}

export function WorldClayInspector() {
  const tab = useWorld((s) => s.clayTab)
  const lineup = useWorld((s) => s.lineup)
  const { p } = useEntity()
  if (tab === 'skeleton' && p?.cls === 'character') return <Part label="The skeleton bench" quiet="hide" fallback={<Pane />}><Pane><SkeletonParts /></Pane></Part>
  if (tab === 'poses' || tab === 'bench' || lineup) return <Part label="The selection" quiet="hide" fallback={<Pane />}><Pane testId="world-clay-inspector"><SelectionInspector /></Pane></Part>
  return null
}
