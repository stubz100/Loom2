// proto04_world PW2c (D273, D269): a block's faces painted from words by Fill (GPU, a job a face). Here: which faces a click paints and from
// what words, each face's picture for the job (clear where it is to be painted: the whole face, or what a cast did not reach), and what
// becomes of a face's marker when its job is over — `settledPaints` puts the painted picture on it, or lets it go (the server's
// surface_paint.settle does the same for a scene not open here). Every setting is the block's own (`StageObject.paint`, Properties' Paint).
import { api, http, sha256Hex, unwrap } from '../../api/client'
import type { Job, StageDoc, StageObject } from '../../api/types'
import { blockFaces } from './project'
import { BOX_FACES, boxFaceSize, SURFACE_START, type BlockFace, type Surface } from './surface'

export type SurfacePaint = NonNullable<StageObject['paint']>
/** The form's rows, in order; the model's card, the sentence, the references, the LoRAs and the encoder have controls of their own
 *  (PaintFold). Together they are every setting the server declares (paint.test.ts). */
export const PAINT_FIELDS = ['what', 'texel_m', 'lit', 'seed', 'prompt_mode', 'max_pixels', 'min_size', 'margin_pct', 'expand', 'feather', 'blend', 'seam_band', 'ref_max_px', 'te_device'] as const
export const PAINT_OWN = ['model_id', 'sentence', 'sentence_level', 'refs', 'loras', 'te_id'] as const

/** What the model picked can run: an encoder only where it pairs, its place only where it can move, no more references than it takes —
 *  a setting kept for another model waits on the block. */
export function runnable(paint: SurfacePaint, cap: { te_options?: { id: string; default?: boolean; gguf?: boolean }[] | null; max_refs?: number | null } | undefined): SurfacePaint {
  const opts = cap?.te_options ?? []
  const te_id = opts.some((o) => o.id === paint.te_id) ? paint.te_id : null
  const te = opts.find((o) => (te_id ? o.id === te_id : o.default))
  return { ...paint, te_id, te_device: te?.gguf ? null : paint.te_device, refs: (paint.refs ?? []).slice(0, cap?.max_refs ?? 0) }
}

export type FaceKey = 'all' | BlockFace
const MAX_PX = 2048, MIN_PX = 64                                             // as the server's (surface_paint.MIN_PX) and the set's bake

/** The faces the words name: each with words of its own, and — when *all its faces* has words — every other one with those. */
export function facesToPaint(words: Record<string, string>): { face: BlockFace; words: string }[] {
  return BOX_FACES.map((face) => ({ face, words: (words[face]?.trim() || words.all?.trim() || '') })).filter((x) => x.words)
}

/** A face's picture size: its texels, the longer side at most 2048 and the shorter at least 64. */
export function facePx(w: number, h: number, texel: number): { px: [number, number]; texel: number } {
  const t = Math.max(texel, Math.max(w, h) / MAX_PX)
  return { px: [Math.max(MIN_PX, Math.round(w / t)), Math.max(MIN_PX, Math.round(h / t))], texel: +t.toFixed(5) }
}

async function faceImage(o: StageObject, face: BlockFace, paint: SurfacePaint): Promise<{ blob: Blob; texel: number }> {
  const s = (o.surfaces ?? {})[face]
  if (paint.what === 'unseen' && s?.kind === 'projected' && s.source_asset_id && s.camera) {        // the cast again, clear where it does not reach
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.src = api.assetUrl(s.source_asset_id)
    await img.decode()
    const { bakeFaces } = await import('./setBake')
    const [b] = await bakeFaces([blockFaces(o).find((f) => f.id === face)!], img, s.camera, paint.texel_m, MAX_PX)
    return { blob: b.texture, texel: b.texel_m }
  }
  const [w, h] = boxFaceSize(face, o.transform.scale), { px, texel } = facePx(w, h, paint.texel_m)
  const c = document.createElement('canvas')
  c.width = px[0]; c.height = px[1]
  c.getContext('2d')
  const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('the face could not be drawn'))), 'image/png'))
  return { blob, texel }
}

/** The jobs queued: face → job id. */
export async function queuePaint(stageId: string, o: StageObject, faces: { face: BlockFace; words: string }[], paint: SurfacePaint): Promise<Record<string, string>> {
  const body = []
  for (const f of faces) {
    const { blob, texel } = await faceImage(o, f.face, paint)
    const sha = await sha256Hex(await blob.arrayBuffer())
    await api.putBlob(sha, blob)
    body.push({ face: f.face, image: sha, words: f.words, texel_m: texel })
  }
  return (await unwrap(http.POST('/stages/{st_id}/surface-paint', { params: { path: { st_id: stageId } }, body: { object_id: o.id, faces: body, paint } }))).jobs
}

/** The block's surfaces with each face marked by its job — what it shows now stays until the paint lands. */
export function marked(surfaces: Record<string, Surface>, jobs: Record<string, string>): Record<string, Surface> {
  const next = { ...surfaces }
  for (const [face, id] of Object.entries(jobs)) next[face] = { ...(next[face] ?? { ...SURFACE_START, kind: 'painted' as const }), paint_job_id: id }
  return next
}

/** The objects with every marker of a job that is over settled; the same array when none was. A job not known here stays a marker (the
 *  server settles it when the scene is saved or read). */
export function settledPaints(objects: StageDoc['objects'], jobs: Record<string, Job>): StageDoc['objects'] {
  let any = false
  const out = objects.map((o) => {
    const faces = Object.entries(o.surfaces ?? {}).filter(([, s]) => s.paint_job_id && ['done', 'failed', 'cancelled'].includes(jobs[s.paint_job_id]?.status ?? ''))
    if (!faces.length) return o
    any = true
    const next: Record<string, Surface> = { ...o.surfaces }
    for (const [face, s] of faces) {
      const landed = (jobs[s.paint_job_id!].result as { surface?: Surface } | null)?.surface
      if (landed) next[face] = landed
      else if (s.kind === 'painted' && !s.asset_id) delete next[face]
      else next[face] = { ...s, paint_job_id: null }
    }
    return { ...o, surfaces: next }
  })
  return any ? out : objects
}
