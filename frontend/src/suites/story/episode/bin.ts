// D90 (B7, Y57): what the Episode's Shots bin offers and what a drop on the lane takes — pure, so the bin's +, the lane's drop and the
// drag ghost agree (D71). K8a (D214, Q14): a shot offers each of its outputs — its final, its draft, its animatic — as a strip of its own
// state; a card from the Shots bin lands stamped with its shot, a clip from anywhere else lands plain.
import type { DragItem, DragPayload, DropVerdict } from '../../../frame/drag'
import { laneDrop } from '../../../frame/dropRules'
import { RANK, type ShotOutput } from './outputs'

interface ShotLike { id: string; name: string; current: string; owner_node?: string | null; versions: { id: string; state: string; clip_id?: string | null }[] }
interface ClipLike { id: string; asset_id?: string | null }
export interface ShotStamp { id: string; version: string; node: string | null }

/** The version the Episode takes from a shot (Y57): the final one first, else the current. */
export function binVersion<V extends ShotLike['versions'][number]>(sh: { current: string; versions: V[] }): V | undefined {
  const cur = sh.versions.find((v) => v.id === sh.current)
  if (cur?.state === 'final') return cur
  return [...sh.versions].reverse().find((v) => v.state === 'final') ?? cur
}

type Outputs = Record<string, readonly ShotOutput[] | undefined>
/** The Shots bin's rows (K8a, D214): each output of each shot whose clip is in the project — by shot name, then final, draft, animatic. */
export function shotRows<S extends ShotLike, C extends ClipLike>(shots: S[], clips: C[], outputs: Outputs): { sh: S; out: ShotOutput; c: C }[] {
  return shots.flatMap((sh) => (outputs[sh.id] ?? []).flatMap((out) => { const c = clips.find((x) => x.id === out.clip_id); return c ? [{ sh, out, c }] : [] }))
    .sort((a, b) => (a.sh.id === b.sh.id ? RANK[b.out.state] - RANK[a.out.state] : a.sh.name.localeCompare(b.sh.name)))
}

/** The lane's drop: every clip to the end; a Shots-bin card stamped with the shot whose row offers that clip. */
export function laneTake<S extends ShotLike, C extends ClipLike>(p: DragPayload | DragItem[], clips: C[], shots: S[], outputs: Outputs = {}): { take: { clip: C; shot?: ShotStamp }[]; verdict: DropVerdict } {
  const base = laneDrop(p, clips)
  if (!base.verdict.ok) return { take: [], verdict: base.verdict }
  const rows = !Array.isArray(p) && p.from === 'shots-bin' ? shotRows(shots, clips, outputs) : []
  const take = base.take.map((clip) => { const r = rows.find((x) => x.c.id === clip.id); return r ? { clip, shot: { id: r.sh.id, version: r.out.version, node: r.sh.owner_node ?? null } } : { clip } })
  const stamped = take.filter((t) => t.shot).length
  const label = stamped ? (take.length === 1 ? `Add ${rows.find((x) => x.c.id === take[0].clip.id)?.sh.name ?? 'the shot'} to the end of the episode` : `Add ${take.length} shots to the episode`) : base.verdict.label
  return { take, verdict: { ok: true, label } }
}
