// proto04_world PW3 (D275): World › Set's *Pieces* — what stands with the place's own set (or makes the place alone): each piece's place, turn and
// size, shown or not, a block's surfaces, a repeat's numbers, the way to its own build. Added here: a block, a 3D model from the Bin, another
// place's set; everything else — a picture's relief, aligning, painting, casting — is done in Clay (*Take its pieces apart*, *Make a place of
// them…*, *Add them to the place*) and shows here. Kept on the place's version (`pieces`), every scene that shows it following.
import type { Profile, StageObject } from '../../api/types'
import { MenuButton } from '../../frame/CommandButton'
import { Help } from '../../frame/Help'
import { say } from '../../frame/say'
import { pieceKind } from '../stage/pieces'
import { savePieces } from '../stage/placePieces'
import { BlockSurfaces } from '../stage/SurfaceFields'
import { newId, thingOf } from '../stage/stageStore'
import { askPicture } from '../stage/surfacePick'
import { useStory } from './storyStore'

type Version = Profile['versions'][number]
type Vec3 = [number, number, number]

/** `onOpen`: where another place whose set stands here is opened (the new version's Cast; today's World without it). */
export function PlacePieces({ p, v, onOpen }: { p: Profile; v: Version; onOpen?: (id: string) => void }) {
  const profiles = useStory((s) => s.profiles)
  const pieces = (v.pieces ?? []) as StageObject[]
  const save = (edit: (cur: StageObject[]) => StageObject[]) => void savePieces(p.id, v.id, edit)
  const patch = (id: string, f: Partial<StageObject>) => save((cur) => cur.map((x) => (x.id === id ? { ...x, ...f } : x)))
  const add = (kind: StageObject['kind'], f: Partial<StageObject>) => save((cur) => [...cur, thingOf(kind, { id: newId(kind), ...f, name: f.name ?? `${kind === 'prop' ? 'Block' : 'Model'} ${cur.filter((x) => x.kind === kind).length + 1}` })])
  const others = profiles.filter((x) => x.cls === 'place' && x.id !== p.id).flatMap((x) => { const w = x.versions.find((y) => y.id === x.current); return w?.place_set && !w.pieces?.length ? [{ x, w }] : [] })
  return (
    <section className="place-pieces" data-testid="place-pieces">
      <h4 className="set-run-head">Pieces <span className="hint">{pieces.length || 'none'}</span>
        <Help text={say("A place may be several pieces shown as one background: blocks, 3D models, pictures' reliefs, other places' sets — beside its own set or without one. Put them together in Clay: pick things and Make a place of them, or Add them to the place; Take its pieces apart to work on them there, and Put its pieces back. Here each one's place, turn and size are fields.", "A place can be several things shown as one background: blocks, 3D models, pictures standing in depth, the sets of other places, beside its own set or without one. In a keyframe's clay things can be picked and made a place, or added to one, and its pieces taken apart to work on them there. Here each has its place, its turn and its size.")} />
        <MenuButton label="Add a piece" text items={() => [{ label: 'A block', run: () => add('prop', { preset: 'block' }) },
          { label: 'A 3D model from the Bin…', run: () => askPicture(`A piece of ${p.name}`, (id) => add('mesh', { asset_id: id }), 'it stands on the floor in the middle of the place', 'mesh') },
          ...(others.length ? [{ label: "Another place's set", items: others.map(({ x, w }) => ({ label: x.name, run: () => add('set', { preset: 'built', name: x.name, profile_id: x.id, version: null, place_set: w.place_set }) })) }] : [])]} /></h4>
      {pieces.map((o) => {
        const t = o.transform, place = (k: 'pos' | 'rot' | 'scale', i: number, x: number) => { const n = [...t[k]] as Vec3; n[i] = x; patch(o.id, { transform: { ...t, [k]: n } }) }
        const nums = (k: 'pos' | 'rot' | 'scale', label: string, step: number, min?: number) => <div className="piece-nums"><span>{label}</span>{['x', 'y', 'z'].map((a, i) =>
          <input key={`${a}${t[k][i]}`} type="number" step={step} min={min} defaultValue={+t[k][i].toFixed(3)} aria-label={`${o.name}: ${label} ${a}`}
            onBlur={(e) => { const x = Number(e.target.value); if (Number.isFinite(x) && (min === undefined || x >= min) && Math.abs(x - t[k][i]) > 1e-4) place(k, i, x) }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} />)}</div>
        const from = o.kind === 'set' && o.preset === 'built' ? profiles.find((x) => x.id === o.profile_id) : undefined
        return (
          <details key={o.id} className="piece-row" data-piece={o.id} data-kind={o.kind}>
            <summary>{o.name} <span className="hint">· {pieceKind(o)}{o.visible ? '' : ' · hidden'}</span></summary>
            <label className="kv"><span>name</span><input type="text" key={o.name} defaultValue={o.name} maxLength={80} aria-label={`${o.name}: its name`} onBlur={(e) => { const n = e.target.value.trim(); if (n && n !== o.name) patch(o.id, { name: n }) }}
              onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
            <label className="kv"><span>shown</span><input type="checkbox" checked={o.visible} onChange={(e) => patch(o.id, { visible: e.target.checked })} /></label>
            {nums('pos', 'place m', 0.1)}{nums('rot', 'turn °', 1)}{nums('scale', o.kind === 'prop' ? 'size m' : 'scale', 0.05, 0.001)}
            {o.kind === 'prop' && <BlockSurfaces surfaces={o.surfaces ?? {}} name={o.name} onChange={(surfaces) => patch(o.id, { surfaces })} />}
            <div className="verbs">
              {from && <button type="button" className="cmd-btn text" title="Its own set: its picture, fit, faces and every setting" onClick={() => (onOpen ? onOpen(from.id) : useStory.getState().selectProfile(from.id))}>{say(`Open ${from.name} ▸`)}</button>}
              <button type="button" className="cmd-btn text" onClick={() => save((cur) => cur.filter((x) => x.id !== o.id))}>Remove</button>
            </div>
          </details>
        )
      })}
    </section>
  )
}
