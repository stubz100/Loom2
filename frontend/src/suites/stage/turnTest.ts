// CA0 (proto01_animate 01 step 2): the pose sequence of a test animation — one figure with the Cast version's body, in the reference's
// A-pose, turning once on the spot in front of a 35 mm camera that frames it whole. Rendered by the Stage's own pass renderer on a scratch
// document that is never saved (a detached canvas, as headless.ts), so the test sees the pose skeleton a shot on the stage would draw.
// Loaded lazily from Cast with the stage's code.
// proto01_UIcast CS1 (S4): the guide the shots use — the character's Detailed mannequin (hands and feet in the pose pass, the Simple dummy
// had none) — and the first frame in the reference's own stance (its arms' angles from the points the body was fitted to), then the turn.
import type { StageCamera, StageDoc, StageObject } from '../../api/types'
import type { Body } from './body'
import { StageEngine } from './engine'
import type { GuideSettings } from '../../api/types'
import { stanceHands } from './stanceHands'
import { stanceOf, type StancePoints } from './proxy'

/** D229: the lens the reference's stance is seen through — the bench's guide and Test in motion: long, nearly flat, as the A-pose picture is
 *  (a 35 mm lens on the bench's portrait frame saw 75° from 1.5 m and put char01's shoulders at 18 % of nose-to-ankle against the picture's
 *  11 %). */
export const GUIDE_LENS_MM = 200

export async function renderTurn(body: Body | null, frames: number, fps: number, w: number, h: number,
                                 onProgress?: (done: number, total: number) => void, points?: StancePoints, shell?: string | null,
                                 guide?: GuideSettings | null): Promise<{ blobs: Blob[]; keypoints: unknown[] }> {
  const height = body?.height_m ?? 1.75
  const hands = body && points ? await stanceHands(body, points as never, guide) : null   // D229: the reference's own hands in its stance (D234: the guide's fit)
  const lens = guide?.lens_mm ?? GUIDE_LENS_MM                                    // D234: the guide's rack
  // D229: a long lens on a 36 mm sensor: the vertical view at distance d is 2·d·tan(vfov/2); the figure fills about 70 % of the frame's height
  const vfov = 2 * Math.atan((36 / (w / h)) / 2 / lens)
  const dist = height / (0.7 * 2 * Math.tan(vfov / 2))
  const cam: StageCamera = { id: 'cam', name: 'Test', pos: [0, height * 0.55, dist], target: [0, height * 0.5, 0], roll: 0, focal_mm: lens, sensor_mm: 36 }
  const fig: StageObject = { id: 'fig', kind: 'mannequin', name: 'figure', preset: 'adult', asset_id: null, transform: { pos: [0, 0, 0], rot: [0, 0, 0], scale: [1, 1, 1] },
    parent: null, parent_joint: null, locked: false, visible: true, exact: true, colour_id: 1, pose: { preset: 'stand', joints: stanceOf(points), extra: hands?.extra ?? {}, ground: 0, pins: {}, contacts: {}, gaze: null }, billboard: false, profile_id: null, version: null, body: (body ?? null) as StageObject['body'], detail: body?.figure ?? 'female', path: null, shadow_proxy: shell ?? null, light: null, lens_deg: null, plate_asset_id: null, floor_y: null, plate_camera_id: null, level: null, things: [], things_document_id: null, height_m: null, place_set: null, view_layer: null, scatter: null, repeat: null, surfaces: {}, paint: null, paint_words: {}, pieces: [], walls_open: false, curves: null, pieces_out: false, piece_of: null, ground: null, sky: null }
  const doc = { schema_version: 1, id: 'turn-test', name: 'turn test', size: { w, h, fps }, objects: [fig], cameras: [cam], active_camera: 'cam',
    keyframes: { camera: {}, objects: {} }, range: { start: 0, end: frames - 1 }, passes: [], group_id: null, revision: 0, created_at: '', updated_at: '' } as unknown as StageDoc
  const seq = Array.from({ length: frames }, (_, i) => {
    const yaw = (360 * i) / (frames - 1)
    return { cam, doc: { ...doc, objects: [{ ...fig, transform: { ...fig.transform, rot: [0, yaw, 0] } }] } as StageDoc }
  })
  const engine = new StageEngine(document.createElement('canvas'), { onPick: () => undefined, onTransformed: () => undefined, onPosed: () => undefined })
  try {
    engine.sync(doc)
    return await engine.renderSequence(seq, w, h, 'pose', doc, onProgress)
  } finally { engine.dispose() }
}
