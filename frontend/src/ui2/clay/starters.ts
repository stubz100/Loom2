// proto04_UI WF12 / D260: the Draft's starters as tiles — what each needs (✓ / ✗, and the command that gets it when it is missing), what it
// makes, and whether it runs on the GPU — the same list for an empty draft (it starts the draft) and for one that has nodes (*＋ Add a way ▾*:
// the starter's nodes beside the ones there). Pure: the tiles and the menu read it, a Vitest walks it.
import type { I2vCaps, ShotVersion } from '../../api/types'

export type StarterKind = 'one_pass' | 'from_still' | 'from_sketch' | 'from_keys' | 'from_keys_depth' | 'from_references' | 'layered' | 'speaking' | 'empty'

export interface Need { label: string; ok: boolean; fix?: { cmd: string; label: string } }
export interface StarterTile {
  kind: StarterKind
  label: string
  makes: string              // a few words: what it gives
  gpu: boolean
  needs: Need[]
  /** the command that starts a new draft with it, and the one that adds it beside a draft's nodes (D260) */
  newCmd: string
  addCmd: string
}

const scene = (v: Pick<ShotVersion, 'stage_id'>): Need => ({ label: 'a scene', ok: !!v.stage_id, fix: v.stage_id ? undefined : { cmd: 'shots.scene.new', label: 'New scene' } })
const still = (v: Pick<ShotVersion, 'frame_asset_id'>): Need => ({ label: 'a still', ok: !!v.frame_asset_id,
  fix: v.frame_asset_id ? undefined : { cmd: 'clay.still.fromBin', label: 'pick one in the Bin' } })
const keys = (v: Pick<ShotVersion, 'keys'>): Need => ({ label: 'shot keys', ok: (v.keys?.length ?? 0) > 0,
  fix: v.keys?.length ? undefined : { cmd: 'clay.mode.scene', label: 'take them in Scene' } })

const voiced = (has: boolean): Need => ({ label: 'a voiced line', ok: has, fix: has ? undefined : { cmd: 'clay.mode.scene', label: "voice it in Scene's Lines lane" } })

/** D267: how far the shot's final shot is — its layers rendered (the scene split), its plate made. */
export interface LayeredState { layers: boolean; plate: boolean }
const layeredNeeds = (l: LayeredState): Need[] => [
  { label: "the scene's layers", ok: l.layers, fix: l.layers ? undefined : { cmd: 'clay.layered.layers', label: 'make them' } },
  { label: 'the plate', ok: l.plate, fix: l.plate || !l.layers ? undefined : { cmd: 'clay.layered.plate', label: 'make it' } },
]

/** D278 (KY7): the model a clip from pictures runs on — null where this build has none, and the tile is not there. */
export type ReferenceModel = Pick<NonNullable<I2vCaps['references']>, 'short' | 'confirmed' | 'missing'> | null | undefined
const referenceNeeds = (m: NonNullable<ReferenceModel>): Need[] => [
  { label: 'its licence', ok: m.confirmed, fix: m.confirmed ? undefined : { cmd: 'global.settings', label: 'tick it under Licences' } },
  ...(m.missing.length ? [{ label: "the model's files", ok: false, fix: { cmd: 'global.suite.models', label: 'fetch them' } }] : []),
]

/** The starters for a shot's version, in the order the tiles show them. `voicedLine`: the shot has a line with a voice (D263's Speaking);
 *  `layered`: its final shot's state (D267 — Draft makes it). */
export function starterTiles(v: Pick<ShotVersion, 'stage_id' | 'frame_asset_id' | 'keys'>, voicedLine = false, layered: LayeredState = { layers: false, plate: false },
  references: ReferenceModel = null): StarterTile[] {
  const t = (kind: StarterKind, label: string, makes: string, gpu: boolean, needs: Need[], newCmd: string): StarterTile =>
    ({ kind, label, makes, gpu, needs, newCmd, addCmd: `clay.draft.add.${kind}` })
  return [
    t('one_pass', 'One pass', "the scene's passes → a picture → a clip on the clay's depth", true, [scene(v)], 'clay.draft.new.onePass'),
    t('from_still', 'From a still', "the shot's still → a clip", true, [still(v)], 'clay.draft.new.fromStill'),
    t('from_sketch', 'From a sketch', "the strokes on the scene → a picture → a clip", true, [scene(v)], 'clay.draft.new.fromSketch'),
    t('from_keys', 'From keys', 'the keys held at their frames → a clip', true, [keys(v)], 'clay.draft.new.fromKeys'),
    t('from_keys_depth', "From keys, with the clay's depth", "the keys and the clay's depth between them → a clip", true, [keys(v), scene(v)], 'clay.draft.new.fromKeysDepth'),
    ...(references ? [t('from_references', 'From references', 'pictures of who and what it shows → a clip that starts on none of them', true, referenceNeeds(references), 'clay.draft.new.fromReferences')] : []),
    t('layered', 'Layered', 'the plate and each figure performed, matted and composed', true, [scene(v), ...layeredNeeds(layered)], 'clay.draft.new.layered'),
    t('speaking', 'Speaking (experimental)', 'the still speaking a voiced line (one window, English)', true, [still(v), voiced(voicedLine)], 'clay.draft.new.speaking'),
    t('empty', 'Empty', 'no nodes — build it in the node editor', false, [], 'clay.draft.new'),
  ]
}

/** D263: a line of the shot with words and a voice — what Speaking speaks. */
export const hasVoicedLine = (lines: readonly { text: string; audio_asset_id?: string | null }[] | undefined): boolean =>
  !!lines?.some((l) => l.text.trim() && !!l.audio_asset_id)

/** Every need met. */
export const ready = (s: Pick<StarterTile, 'needs'>): boolean => s.needs.every((n) => n.ok)
