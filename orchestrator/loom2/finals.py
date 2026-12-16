"""D111 (PS5, proto01_animate 16): the final shot — a finished Stage scene split into layers and made into the shot. A **final** is a record
`finals/<id>/final.json` with one layer per entity of the scene (the plate, each bound figure, each prop, the shadows) and, beside it, each
layer's passes as PNG sequences at the shot's rate (`finals/<id>/<layer>/<pass>/0000.png …`), rendered by Stage (the client) and uploaded
as content-addressed blobs. Later steps add each layer's own frames (PS5b–c), its mattes (PS5d) and the assembly (PS5e) to the same tree.
Files are truth: the record is written through fsio with its schema version; the folders are the layers.
"""
from __future__ import annotations

import functools
import shutil
import threading
import uuid
from pathlib import Path, PurePosixPath
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .fsio import atomic_write_json, new_id, plain_name, read_json, utc_now
from .recipes import RenderSettings
from .workspace import Workspace
from .params import p

FINAL_SCHEMA_VERSION = 1
FINAL_PLATE_SURFACE = "final_plate"               # PS5b: origin.surface of the plate's Stage shot; ref = the final's id
FINAL_LAYER_SURFACE = "final_layer"               # PS5c: origin.surface of a character layer's batch; ref = the final, payload {layer, batch, batches, seed}
FINAL_PLATE_PATH_SURFACE = "final_plate_path"     # CA3 (D130): origin.surface of the plate generated along the path; ref = the final's id
FINAL_PLATE_KEY_SURFACE = "final_plate_key"       # PF1 (D135): origin.surface of a filled plate's keyframe Fill; ref = the final, payload {frame}
BATCH, CARRY = 77, 5                              # E23a W1: 77-frame batches, the last 5 frames carried into the next (72 new)
CHARACTER_TAIL = "moving exactly as the pose shows. Plain studio background, static camera."
PLATE_LEAD = "The place is empty: there are no people and no objects in it."   # E28: a plate without the lead grew people; U4d (F38): not "the room … bare walls and floor" on a street
PLATE_PATH_TAIL = "The camera moves slowly through the place; nothing in it moves."   # CA3: E34's clip prompt ended on the camera's move
PLATE_LEAD_PEOPLE = "The place has only the people the clay shows, no one else and no objects."   # D184 (C5): a plate with the extras on it
PLATE_PATH_TAIL_PEOPLE = "The people walk as the sequence shows; the camera moves slowly through the place."
BEAT_SECONDS = 5                                  # D184 (C5): the generated plate's anchor stills — one every five seconds and the last frame
PLATE_PATH_MAX = 257                               # CA3: LTX-2.3's longest clip (I2V.frames) — a longer plate is projected
FILL_LEAD = ("Continue the surrounding surfaces seamlessly with the same materials and the same light; add nothing that is not already "
             "there. The place:")                  # PF1 (D135, E35d): a keyframe's Fill continues the place's surfaces, it does not re-describe it
KEY_FILL_MIN = 0.002                               # PF1: a keyframe whose bad share is below this is the keyframe as projected (no Fill)
LayerKind = Literal["plate", "figure", "prop", "shadows", "footage", "step", "view"]   # RS6a: `footage` — a final made from one take; K4d: `step` — a Post graph's node; K7a: `view` — a view layer's objects alone
LayerMethod = Literal["projected", "generated", "filled", "picture", "set", "move", "rendered", "drawn", "stage", "take", "graph"]
LayerStatus = Literal["passes", "queued", "running", "done", "failed"]
MAX_FRAMES = 721                                   # 30 s at 24 fps (D96: ≈ 30 s a Shot, a warning beyond)
# the passes each kind of layer brings from Stage (PS5a); a pass with one frame is a still (the plate's frame-0 render)
LAYER_PASSES: dict[str, tuple[str, ...]] = {
    "plate": ("depth", "clay"),                    # the bare set through every frame's camera (its depth: the masks' base; its lit clay: the shadows' base)
    "figure": ("pose", "depth"),                   # the figure alone (with the set): the pose guide, and its depth (its mask against the bare set's)
    "prop": ("beauty", "depth"),                   # the prop alone (with the set): its 3D model rendered (R1), and its depth
    "shadows": ("clay",),                          # everything, lit: the shadows over the bare set's lit clay
    "footage": (),                                 # RS6a: a take's own frames, nothing from Stage
    "step": (),                                    # K4d: a Post graph node's frames, where the graph keeps them
    "view": ("clay", "depth", "pose"),             # K7a (proto03 17): a view layer's objects alone on grey — what a Scene pass node reads of it
}
DEFAULT_METHOD: dict[str, str] = {"plate": "projected", "figure": "move", "prop": "rendered", "shadows": "stage", "footage": "take", "step": "graph", "view": "stage"}
TAKE_RATES = (16, 24)                              # RS6a: the rates a final is made at (F16 is conformed to 24 at the render)


def picture_plate(st: Any) -> str | None:
    """SC3e (D120): the picture a stage's plate is — its first visible picture set's (clean) picture — or None (the plate is projected:
    PS5b's Klein still of the bare set). A set from an image already is the place: the plate is that picture through its relief."""
    o = next((o for o in st.objects if o.kind == "set" and o.preset == "image" and o.visible and o.plate_asset_id), None)
    return o.plate_asset_id if o is not None else None


def built_plate(st: Any) -> str | None:
    """CW7 (proto01_UIcast 04 §5): the picture a stage's built set was skinned from — its first visible built set with a baked face — or
    None. The plate is then the set rendered through each frame's camera (method `set`): no Klein still, no projection to smear, no drift."""
    o = next((o for o in st.objects if o.kind == "set" and o.preset == "built" and o.visible and o.place_set is not None
              and any(f.texture_asset_id for f in o.place_set.faces)), None)
    if o is None:
        return None
    return o.place_set.sources[0].asset_id if o.place_set.sources else next(f.texture_asset_id for f in o.place_set.faces if f.texture_asset_id)


class PerformSettings(BaseModel):
    """RS6d (D197 G2, proto02 05 A31): how a character layer is performed — Wan Animate's preset, how hard the pose sequence holds it (the
    guide's strength), which of the character's views it is performed from (`auto`: D158 / D175's choice by the frames — the back when they
    mostly face away, the side in profile, else the front) and the words after the character's sheet. Kept on the layer (Q16); none: these
    defaults, which every performance before RS6d ran with."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    preset: str = Field("draft", max_length=40, json_schema_extra=p("preset", kind="choice"),
                        description="Wan Animate's preset — Draft is what every performance ran with (E23a: the faithful pose at the least time).")
    pose_strength: float = Field(1.0, ge=0.2, le=2.0, json_schema_extra=p("pose", step=0.05),
                                 description="How hard the pose sequence holds the figure — 1 follows it exactly; lower lets the model move on its own.")
    reference: Literal["auto", "front", "back", "side"] = Field("auto", json_schema_extra=p("view", choices={
        "auto": ("by the frames", "D158 / D175: the back when most frames face away, the side in profile, else the front"),
        "front": ("front", None), "back": ("back", None), "side": ("side", None)}),
        description="Which of the character's views it is performed from. By the frames is the choice made for you: the back view when most "
        "frames face away, the side view in profile, else the front.")
    tail: str = Field(CHARACTER_TAIL, max_length=600, json_schema_extra=p("words"),
                      description="The words after the character's sheet — what the take is told about the motion and the frame. Blank: the words shown.")
    # D238: the figure's window (D163) — Wan Animate's portrait (480 × 848) round the figure, frame by frame
    window_smooth: int = Field(9, ge=1, le=49, json_schema_extra=p("window smoothed over", step=2, unit="frames", more=True),
                               description="The window's centre and height smoothed over this many frames (9): steadier, never cutting the figure.")
    window_top: float = Field(0.10, ge=0.0, le=1.0, json_schema_extra=p("room above", step=0.01, more=True),
                              description="Room above the figure's highest point, a share of its height (10 %: the skull over the eyes and ears).")
    window_bottom: float = Field(0.05, ge=0.0, le=1.0, json_schema_extra=p("room below", step=0.01, more=True),
                                 description="Room below the ankles (5 %).")
    window_margin: float = Field(1.15, ge=1.0, le=3.0, json_schema_extra=p("room all round", step=0.05, unit="×", more=True),
                                 description="The window round the figure, all round (×1.15).")


class PlateRun(BaseModel):
    """RS6h (D197 G2, A28 · A29 · B25): how the plate is made where it is generated or filled — along the path: LTX-2.3's preset, how hard
    the bare set's depth holds it, how hard the anchor stills hold it (D184), the sentence before the place and the one after it (none: the
    plate's own, with or without the people the clay shows); its keyframe Fills: how far each grows past what the still never saw and how
    soft its edge (D135's 48 and 32 px), and the sentence before the place (none: FILL_LEAD). Kept on the plate layer."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    path_preset: str = Field("draft", max_length=40, json_schema_extra=p("preset", kind="choice"),
                             description="Along the path: LTX's preset — the guide's measured Draft (D130).")
    path_strength: float = Field(1.0, ge=0.2, le=2.0, json_schema_extra=p("depth", step=0.05),
                                 description="Along the path: how hard the bare set's depth holds LTX (1 as every generated plate).")
    beat_strength: float = Field(1.0, ge=0.0, le=1.0, json_schema_extra=p("anchors", step=0.05),
                                 description="Along the path: how hard the anchor stills hold the place (D184; 1 as before).")
    path_lead: str | None = Field(None, max_length=600, json_schema_extra=p("before"),
                                  description="Along the path: the sentence before the place — blank: the plate's own (shown).")
    path_tail: str | None = Field(None, max_length=600, json_schema_extra=p("after"),
                                  description="Along the path: the sentence after the place — blank: the plate's own (shown).")
    fill_expand: int = Field(48, ge=0, le=256, json_schema_extra=p("fill grows", step=1),
                             description="A keyframe Fill: how far (px) past what the still never saw it paints (D135's 48).")
    fill_feather: int = Field(32, ge=0, le=128, json_schema_extra=p("fill edge", step=1), description="A keyframe Fill: how soft its edge (px; D135's 32).")
    fill_lead: str | None = Field(None, max_length=600, json_schema_extra=p("fill words"),
                                  description="A keyframe Fill: the sentence before the place — blank: continue the surfaces, add nothing (shown).")
    # D238 (.docs/racks 00 §5): the plate's calculation — the anchors along a generated plate, and the projected plate's keyframes (the page's)
    beat_seconds: float = Field(5.0, ge=0.5, le=60.0, json_schema_extra=p("an anchor every", step=0.5, unit="s", more=True),
                                description="A generated plate: an anchor still every this many seconds, and the last frame (D184: 5 s).")
    key_fill_min: float = Field(0.002, ge=0.0, le=0.5, json_schema_extra=p("keyframe Filled from", step=0.001, more=True),
                                description="A projected keyframe whose share of bad pixels is below this keeps its projection, no Fill (0.2 %).")
    key_bad: float = Field(0.08, ge=0.0, le=1.0, json_schema_extra=p("next keyframe past", step=0.01, more=True),
                           description="A frame past this share of bad pixels becomes the next keyframe (8 %, E35d).")
    heal_left: float = Field(0.005, ge=0.0, le=0.5, json_schema_extra=p("heal until", step=0.001, more=True),
                             description="The heal goes on until no frame keeps more than this share of bad pixels (0.5 %).")
    seen_cos: float = Field(0.05, ge=0.0, le=0.9, json_schema_extra=p("not seen under", step=0.01, more=True),
                            description="A surface a keyframe sees at a cosine under this is not seen by it (outside its view or edge-on, 0.05).")
    graze_cos: float = Field(0.34, ge=0.0, le=0.99, json_schema_extra=p("grazing under", step=0.01, more=True),
                             description="Seen below this cosine (70°) …")
    magnified: float = Field(2.0, ge=1.0, le=10.0, json_schema_extra=p("magnified past", step=0.1, unit="×", more=True),
                             description="… and more than this many times as head-on from the frame: magnified, bad (2×).")
    stack: int = Field(3, ge=1, le=8, json_schema_extra=p("keyframes per frame", step=1, more=True),
                       description="The keyframes a frame is made from (3).")


class MatteSettings(BaseModel):
    """RS6g (D197 G2, A32): a character layer's matte — what SAM 3 looks for in its frames and how sure it must be (E22 / E23b's `person`
    at 0.4). The mode is the build's (SAM 3 by text under `full`, BiRefNet's subject matte under `open`). Kept on the layer: its automatic
    matte after a performance and *Matte it again* run it."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    text: str = Field("person", min_length=1, max_length=120, json_schema_extra=p("matte"),
                      description="What SAM 3 looks for in the layer's frames — a person, by default; a word for something else the character is (a robot, a dog).")
    threshold: float = Field(0.4, ge=0.05, le=0.95, json_schema_extra=p("sure", step=0.05),
                             description="How sure SAM 3 must be — 0.4 is E23b's; lower takes more, higher less.")
    stray_cover: float = Field(0.5, ge=0.0, le=1.0, json_schema_extra=p("strays under", step=0.05, more=True),   # D238
                               description="A matte strays from its figure when it covers less than this share of the figure's silhouette (50 %, E43) — then it is made again by the other model.")
    stray_ratio: float = Field(2.5, ge=1.0, le=20.0, json_schema_extra=p("strays over", step=0.1, unit="×", more=True),
                               description="… or is more than this many times the silhouette (2.5×).")


class FinalLayer(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    kind: LayerKind
    name: str
    object_id: str | None = None                   # the Stage object (a figure, a prop); None for the plate and the shadows
    method: LayerMethod
    profile_id: str | None = None                  # a figure's character or a prop's Cast prop (D93, D110), and its version
    version: str | None = None
    passes: dict[str, int] = Field(default_factory=dict)       # pass name → frames on disk
    keypoints: bool = False                        # a figure's per-frame COCO-18 keypoints are in keypoints.json (PS5c: where it starts; D107: its soles)
    status: LayerStatus = "passes"
    error: str | None = None
    still_asset_id: str | None = None              # PS5b: the plate's still (a Klein Stage shot of the bare set at frame 0); SC3e: the set's picture
    clip_id: str | None = None                     # CA3 (D130): the plate generated along the path — its LTX clip (frames resized and trimmed into frames/)
    extras: list[dict[str, Any]] = Field(default_factory=list)   # D184 (C5): the figures on the plate, not layers — [{object_id, profile_id, version, name}]
    beats: list[dict[str, Any]] = Field(default_factory=list)    # D184 (C5): the generated plate's anchor stills — [{frame, asset_id, job_id}] by frame (E59 e)
    prompt: str | None = None                      # PF1 (D135): the plate's place prompt (its still's) — the keyframes' Fills continue its surfaces
    model_id: str | None = None                    # D186: the plate's model (the Still's card) — its still, its anchors and its keyframes' Fills run on it
    keys: list[dict[str, Any]] = Field(default_factory=list)   # PF1: the filled plate's keyframes — [{frame, asset_id, filled, job_id, heal}] by frame
    heal: bool = False                             # PF1 (Q29): the frames between keyframes healed by small keyframes of their own
    frames_done: int = 0                           # the layer's own sequence on disk (`frames/`): the projected plate, a character's performance …
    start: int = Field(0, ge=0)                     # D216 (K8e): the first frame the figure is whole in view — its performance begins there, the frames before it empty
    job_ids: list[str] = Field(default_factory=list)   # the jobs that made (or make) the layer
    seed: int = 0                                  # PS5c: a character layer's performance seed (a re-take takes another)
    perform: PerformSettings | None = None         # RS6d (A31): its performance's settings as last run (none: the defaults)
    matte: MatteSettings | None = None             # RS6g (A32): its matte's settings (none: E23b's `person` at 0.4)
    plate_run: PlateRun | None = None              # RS6h (A28 · A29): the plate's path and Fills (none: the defaults every plate ran with)
    reference_asset_id: str | None = None          # PS5c: the animation reference placed where the figure starts (E23c: no ghost)
    guide_asset_id: str | None = None              # PS5c: the pose sequence as one video; CA3: the plate's depth sequence
    batches: list[dict[str, Any]] = Field(default_factory=list)   # PS5c: [{k, job_id, clip_id}] in order
    takes: list[dict[str, Any]] = Field(default_factory=list)     # D118 (AE4a): the layer's passes — [{id, preset, strength, model_id, job_id, frames, seed, made_at}]
    source: str | None = None                                      # D118: the take the layer shows (its frames under passes/<id>/), None = the original frames
    body: dict[str, Any] | None = None             # CS3 (proto01_UIcast 06 §2.10): a figure layer's body as its guide was drawn (the figure's own: Cast's then)
    body_hashes: list[str] = Field(default_factory=list)   # CS3: per frame, the body the guide was drawn with (skeleton keys sampled) — Stage says *the skeleton changed* where they differ
    window: list[list[float]] | None = None        # D163 (E43): per frame [x0, y0, scale] of the window the figure is performed in (the whole figure at WINDOW); [] at the frame; None not decided yet (a final made before D163: its next run decides)
    matte_check: dict[str, Any] | None = None      # D163: the matte against the figure's Stage silhouette — {frames, strays (frame indices), cover_min, ratio_max}
    then_owed: bool = False                        # D164: its face work (the face pass or lip-sync, as owed.py finds it) is queued after its matte
    window_keys: list[dict[str, float]] | None = None   # D165: the author's window keys {frame, cx, cy, h} in the frame's pixels; None automatic, [] none (at the frame)
    head_keys: list[dict[str, float]] | None = None     # D165: the author's head-box keys {frame, cx, cy, side}; None tracked, [] none (no face work)
    window_sig: str | None = None                  # D165: the windows its performance was made in (boxes.sig) — a window changed since says so
    matte_retry: bool = False                      # D164: its matte strayed and was made once more by the other model (the better one kept)
    frames_from: str | None = None                 # K4d: a step's frames where its graph keeps them (a folder relative to the project — never copied)
    state: str | None = None                       # K4d: a step's take as its graph stands — done, or stale (something it reads changed since)


class ProcessingLayer(BaseModel):
    """D118 (AE4e): a pass over the flattened stack from a layer down — the composition rendered with only that layer and the ones below
    it, the pass's frames frozen as footage the composition shows right above that layer (`processing/<id>/frames/`). The composition
    says it is stale when the layers below changed since (their signature)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str                                        # proc_<above> (the first step on a layer), else proc_<hex> (PO2a: every run its own)
    above: str                                     # the final layer it sits above: that layer and everything below went into it
    preset: str
    strength: float
    model_id: str
    job_id: str
    frames: int
    made_at: str
    signature: str                                 # the layers below as rendered (compositions.below_signature)
    below: list[int] = Field(default_factory=list) # the engine layers that went in, top to bottom
    pick: list[float] | None = None                # D208 (PO5b): a Face step's person [x, y, frame] in the Post's pixels — Run again picks them again
    widen: list[int] | None = None                 # D224 (PO4b): a Widen step's room [left, top, right, bottom]: its frames are the grown canvas, placed so the picture lines up
    ref_asset: str | None = None                   # D208: … the character's picture it was made from (none: their own face)
    speaker: str | None = None                     # PO5c (D218): a Lip-sync step's speaker — whose laid lines drove the mouth
    mouth: str | None = None                       # PO5c: … and its mouth (the talking head, or the lip-sync model) — Run again repeats both


class Final(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = FINAL_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("fin"))
    name: str = "Final"
    stage_id: str
    camera_id: str
    stage_revision: int
    range: dict[str, int]                          # the Stage frames (24 fps) it covers: {start, end}
    rate: Literal[16, 24] = 16                     # D102: F16 (RIFE to 24 at the end) or F24
    size: dict[str, int]                           # the layers' size: {w, h} (the pose-driven model's, Draft first, D18)
    frames: int                                    # frames per sequence at the rate
    depth: dict[str, float] | None = None          # D167 (W43): the depth range every depth pass of it shares ({near, far}, metres); None: before D167
    shot_id: str | None = None                     # the Story shot it is made for (its take lands there, PS5e)
    shot_version: str | None = None                # D125 (A1): that shot's version (the For chip's); None in a final made before it — the current one
    stamps: dict[str, str] = Field(default_factory=dict)          # RC1: what it read of its stage, part by part (shot_graph.stage_stamps); empty before RC1
    layers: list[FinalLayer] = Field(default_factory=list)
    processing: list[ProcessingLayer] = Field(default_factory=list)   # D118 (AE4e): the passes over the stack below a layer
    clip_id: str | None = None                     # PS5e: the assembled shot
    from_clip: str | None = None                   # RS6a (D197, PG12): made from one take (a One pass, image-to-video or Speaking clip) — its one
                                                   #   `footage` layer is that clip's frames; no plate, no shadows, nothing to perform or assemble
    draft_kept: bool = False                       # K4e: made a graph from a final made before K4 — its draft is still the layers it had (the plate,
                                                   #   the figures, the shadows … or the take's footage), until the draft graph's output takes their place
    from_graph: str | None = None                  # K4d (D210): written from this Post graph — a `step` layer per node of its chain, the draft at the
                                                   #   bottom, each showing its node's frames where the graph keeps them (no copy)
    assembly: dict[str, Any] | None = None         # PS5e: what the assembly did (offsets, occlusions, time, the conform)
    assembled_at: str | None = None
    render: RenderSettings = Field(default_factory=RenderSettings)   # AE5: the finished shot's render settings and output modules
    draft_rev: int = 0                             # PO1a (D204): how many times the draft was brought in again (a take's final: its footage replaced in place)
    revision: int = 0
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


def frames_at(start: int, end: int, rate: int) -> list[float]:
    """The Stage times (in 24 fps frames) a final samples: every frame at F24, every 1.5th at F16 (D102: the motion resampled, not cut)."""
    if end < start:
        return []
    step = 24 / rate
    n = int((end - start) / step + 1e-6) + 1
    return [round(start + i * step, 4) for i in range(n)]


def plate_method_check(method: str, frames: int) -> None:
    """The plate is projected (PS5b), projected and filled (PF1, D135), generated along the path (CA3, D130: at most LTX's longest clip),
    a picture set's picture (SC3e) or a built set rendered (CW7)."""
    if method not in ("projected", "filled", "generated", "picture", "set"):
        raise ValueError(f"the plate is projected, projected and filled, generated along the path, a picture set's picture or a built set (not {method!r})")
    if method == "generated" and frames > PLATE_PATH_MAX:
        raise ValueError(f"a plate generated along the path is at most {PLATE_PATH_MAX} frames (LTX-2.3's longest clip); this final has {frames} — project it")


def check(f: Final) -> None:
    if not 2 <= f.frames <= MAX_FRAMES:
        raise ValueError(f"a final has 2 to {MAX_FRAMES} frames (it has {f.frames})")
    if f.size.get("w", 0) < 128 or f.size.get("h", 0) < 128:
        raise ValueError("the layers' size is at least 128 × 128 (the video models' smallest)")
    ids = [x.id for x in f.layers]
    if len(set(ids)) != len(ids):
        raise ValueError("layer ids must be unique")
    if f.from_graph:                                                        # K4d: a step per node of the Post graph's chain
        if not f.draft_kept and (not f.layers or any(x.kind != "step" for x in f.layers)):
            raise ValueError("a final written from a graph has a step layer per node of its chain")
        for x in f.layers:
            if x.kind != "step":                                            # K4e: the draft's layers kept from before
                continue
            d = PurePosixPath(x.frames_from or "")
            if not x.frames_from or d.is_absolute() or ".." in d.parts or ":" in x.frames_from:
                raise ValueError(f"layer {x.id}: its frames are a folder inside the project")
        return
    if f.from_clip:                                                         # RS6a: one footage layer, the take's frames
        if [(x.id, x.kind) for x in f.layers] != [("footage", "footage")]:
            raise ValueError("a final made from a take has one layer: its footage")
        return
    if any(x.kind in ("footage", "step") for x in f.layers):
        raise ValueError("a footage layer is a final made from a take's own, a step layer a graph's")
    for kind in ("plate", "shadows"):
        if sum(1 for x in f.layers if x.kind == kind) != 1:
            raise ValueError(f"a final has one {kind} layer")
        if next(x for x in f.layers if x.kind == kind).id != kind:            # V42: the routes and finishers find them by id
            raise ValueError(f"the {kind} layer's id is {kind!r}")
    for x in f.layers:
        if x.kind in ("figure", "prop") and not x.object_id:
            raise ValueError(f"layer {x.id}: a {x.kind} layer names its Stage object")
        if x.kind == "view" and not x.id.startswith("view_"):                 # K7a: a Scene pass node names it `view_<id>`
            raise ValueError(f"layer {x.id}: a view layer's id is view_<its id>")
        if x.kind == "plate":
            plate_method_check(x.method, f.frames)
        for name in LAYER_PASSES[x.kind]:
            if x.passes.get(name) not in (f.frames,):
                raise ValueError(f"layer {x.id}: its {name} pass has {x.passes.get(name, 0)} frames, the final {f.frames}")


def plan_batches(n: int, start: int = 0) -> list[dict[str, int]]:
    """A performance of n frames in Wan Animate's batches (E23a, W1): one batch of n frames (the model's 4k + 1 grid, at least 9) when it
    fits, else 77-frame batches, each after the first carrying the previous one's last 5 frames and reading the pose guide from where
    those 5 began (offsets 0, 77, 149, …: 72 new frames each). The last batch is only as long as the frames still owed plus the carry, on
    the grid and at least 9 (AE4's follow-up, 2026-10-22: a second batch of 77 frames for the 4 an 81-frame shot needs cost ≈ 4 min a pass).
    D216 (K8e): `start` — a figure first whole in view at that frame is performed from there: the batches cover the frames from `start`, each
    reading the pose guide from its offset shifted by `start`."""
    if start:
        return [{**b, "offset": b["offset"] + start} for b in plan_batches(max(1, n - start))]
    if n <= BATCH:
        m = max(9, n)
        return [{"frames": m + (-(m - 1) % 4), "offset": 0}]
    count = 1 + -(-(n - BATCH) // (BATCH - CARRY))
    out = [{"frames": BATCH, "offset": 0 if k == 0 else BATCH + (BATCH - CARRY) * (k - 1)} for k in range(count)]
    owed = n - (BATCH + (BATCH - CARRY) * (count - 2))               # the new frames the last batch still has to make
    m = max(9, owed + CARRY)
    out[-1]["frames"] = min(BATCH, m + (-(m - 1) % 4))
    return out


def stitch(batches: list[list[Path]], n: int) -> list[Path]:
    """The batches' frames as one sequence: the first batch whole, every later one without the frames it carried; n frames."""
    out: list[Path] = []
    for k, frames in enumerate(batches):
        out += frames if k == 0 else frames[CARRY:]
    if len(out) < n:
        raise ValueError(f"the batches made {len(out)} frames, the final needs {n}")
    return out[:n]


def to_lab(rgb: "np.ndarray") -> "np.ndarray":
    """sRGB (uint8) to CIE Lab (D65) — the colour distance the key and the assembly measure in."""
    import numpy as np
    c = rgb.astype(np.float32) / 255.0
    c = np.where(c > 0.04045, ((c + 0.055) / 1.055) ** 2.4, c / 12.92)
    xyz = c @ np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]], dtype=np.float32).T
    xyz /= np.array([0.95047, 1.0, 1.08883], dtype=np.float32)
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    return np.stack([116 * f[..., 1] - 16, 500 * (f[..., 0] - f[..., 1]), 200 * (f[..., 1] - f[..., 2])], axis=-1)


def central_blob(m: "np.ndarray") -> "np.ndarray":
    """The blob of a mask that holds its middle (the set pixel nearest the set pixels' median) — the figure, without specks of the ground
    the key let through. PIL's flood fill (no scipy here)."""
    import numpy as np
    from PIL import Image, ImageDraw
    ys, xs = np.nonzero(m)
    if not len(ys):
        return m
    my, mx = np.median(ys), np.median(xs)
    i = int(np.argmin((ys - my) ** 2 + (xs - mx) ** 2))
    im = Image.fromarray((m * 255).astype(np.uint8)).copy()                # its own pixels: fromarray may share a read-only buffer
    ImageDraw.floodfill(im, (int(xs[i]), int(ys[i])), 128, thresh=0)
    return np.asarray(im) == 128


def cutout(ref: Path) -> tuple["np.ndarray", "np.ndarray", tuple[int, int, int]]:
    """A character off its animation reference's plain ground (CA0 makes it on one): pixels ΔE > 14 from the border's median (Lab), the
    largest blob, softened (E23c's key). Returns the cropped image, its alpha and the ground colour. D163 (W47): the blob is taken on the
    key grown by 2 px and cut back to the key — a collar the colour of the ground (Ines's grey knit, ΔE 10–12) no longer parts the head."""
    import numpy as np
    from PIL import Image, ImageFilter
    a = np.asarray(Image.open(ref).convert("RGB"))
    lab = to_lab(a)
    border = np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]])
    m = np.linalg.norm(lab - np.median(border, axis=0), axis=-1) > 14
    grown = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)), dtype=np.uint8) > 127
    m = central_blob(grown) & m
    if not m.any():
        raise ValueError("no figure stands out from the reference's ground")
    alpha = np.asarray(Image.fromarray((m * 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5)).filter(ImageFilter.GaussianBlur(0.8)), dtype=np.float32) / 255.0
    ys, xs = np.nonzero(alpha > 0.5)
    ground = tuple(int(v) for v in np.median(np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]]), axis=0))
    return a[ys.min():ys.max() + 1, xs.min():xs.max() + 1], alpha[ys.min():ys.max() + 1, xs.min():xs.max() + 1], ground   # type: ignore[return-value]


# ---- D158 (E42): a figure turned away from the camera is performed from behind ----
BACK_WORDS = "seen from behind, facing away from the camera"          # E42 measured "… walking away …"; the walk is the guide's, not the words'


def faces_away(kp: list[list[float]] | None) -> bool:
    """D158: a frame's figure has its back to the camera — its right eye on the image's right of its left one (the head's own facing), or,
    an eye out of frame, its right shoulder right of its left (COCO-18: 2 / 5 the shoulders, 14 / 15 the eyes). The client's twin is
    passes.ts `facesAway`."""
    if not kp or len(kp) < 16:
        return False
    re_, le = kp[14], kp[15]
    if re_[2] and le[2]:
        return re_[0] > le[0]
    rs, ls = kp[2], kp[5]
    return bool(rs[2] and ls[2] and rs[0] > ls[0])


SIDE_PROFILE, AWAY_PROFILE = 0.25, 0.6                                  # D166 (E44): the ears' spread against the nose–neck length


def head_facing(kp: list[list[float]] | None) -> tuple[str, str]:
    """D166 (E44): a head read by its ears before its eyes — `side` (a profile: under SIDE_PROFILE, neither front nor away), `away_profile`
    (turned away past the side: under AWAY_PROFILE with the eyes mirrored), else D158's `away` / `front`; and the near side, the one the
    nose points to (facing the image's right shows the figure's right). Without the nose, the neck and both ears, D158 decides. The
    client's twin is passes.ts `headFacing`."""
    import math
    mirrored = faces_away(kp)
    if not kp or len(kp) < 18 or not all(kp[i][2] for i in (0, 1, 16, 17)):
        return ("away" if mirrored else "front"), "right"
    nose, neck, er, el = kp[0], kp[1], kp[16], kp[17]
    r = abs(er[0] - el[0]) / max(1e-6, math.hypot(nose[0] - neck[0], nose[1] - neck[1]))
    near = "right" if nose[0] > (er[0] + el[0]) / 2 else "left"
    if r < SIDE_PROFILE:
        return "side", near
    if r < AWAY_PROFILE and mirrored:
        return "away_profile", near
    return ("away" if mirrored else "front"), near


def drawn_points(kp: list) -> list:
    """D158 / D166: the points the pose guide draws — only the head points a camera would see. Away: no nose, no eyes (the ears and the
    shoulders stay); a side profile: the nose, the near eye and the near ear; a profile turned away: the nose and the near ear. The client's
    twin is passes.ts `drawnPoints`."""
    kind, near = head_facing(kp)
    far_eye, far_ear = (15, 17) if near == "right" else (14, 16)
    hide = {"away": (0, 14, 15), "side": (far_eye, far_ear), "away_profile": (14, 15, far_ear)}.get(kind, ())
    return [[p[0], p[1], 0.0] if i in hide else list(p) for i, p in enumerate(kp)]


def mostly_away(kps: list) -> bool:
    """D158: a layer performed from behind — more than half of its frames face away (one reference and one prompt serve the layer). D166: a
    side profile faces neither way, so it does not count; a profile turned away does."""
    frames = [head_facing(k)[0] in ("away", "away_profile") for k in kps if k]
    return bool(frames) and sum(frames) * 2 > len(frames)


def mostly_side(kps: list) -> str | None:
    """D175 (E54): the way a layer faces when its head reads as a side profile (D166's `side`) on more than half of its frames — `left` or
    `right` (the way the nose points, the majority) — else None."""
    faced = [head_facing(k) for k in kps if k]
    sides = [near for kind, near in faced if kind == "side"]
    if not faced or len(sides) * 2 <= len(faced):
        return None
    return "right" if sides.count("right") > sides.count("left") else "left"


def reference_chosen(v: Any, kps: list, choice: str) -> tuple[str | None, bool, str | None, bool]:
    """RS6d (A31): the reference the author chose — `auto` is D158 / D175's (`reference_for`); the back or the side asked for must exist
    (ValueError says which is missing); the side is mirrored to the way the frames face when they read as a profile."""
    if choice == "auto":
        return reference_for(v, kps)
    if choice == "front":
        return v.anim_ref_asset_id, False, None, False
    if choice == "back":
        if not v.anim_ref_back_asset_id:
            raise ValueError("the character has no back view yet — make it in World, or let the frames choose (auto)")
        return v.anim_ref_back_asset_id, True, None, False
    side = getattr(v, "anim_ref_side_asset_id", None)
    if not side:
        raise ValueError("the character has no side view yet — make it in World, or let the frames choose (auto)")
    facing = mostly_side(kps) if kps else None
    return side, False, facing or "left", facing == "right"


def reference_for(v: Any, kps: list) -> tuple[str | None, bool, str | None, bool]:
    """D158 / D175: the animation reference a character layer is performed from — the back view when most frames face away (D158), else
    the side view when most read as a side profile and the version has one (D175; made facing left, so mirrored when the layer faces
    right), else the front. (asset id, from behind, the side's facing or None, mirrored)."""
    behind = mostly_away(kps)
    if behind and v.anim_ref_back_asset_id:
        return v.anim_ref_back_asset_id, True, None, False
    facing = None if behind else mostly_side(kps)
    side = getattr(v, "anim_ref_side_asset_id", None)
    if facing and side:
        return side, behind, facing, facing == "right"
    return v.anim_ref_asset_id, behind, None, False


def whole_in_view(kp: list[list[float]] | None, w: int, h: int) -> bool:
    """D216: the figure stands whole in the frame — its nose, hips and ankles seen, at least 24 px tall, its feet inside — as `place_reference`
    needs it to place the reference by."""
    import numpy as np
    if not kp or len(kp) < 14:
        return False
    k = np.array(kp, dtype=np.float32)
    if (k[[0, 8, 10, 11, 13], 2] <= 0).any():
        return False
    feet = (k[10, :2] + k[13, :2]) / 2
    return float(np.linalg.norm(k[0, :2] - feet)) >= 24 and 0 <= feet[0] < w and 0 <= feet[1] <= h * 1.05


def first_in_view(kps: list, w: int, h: int) -> int | None:
    """D216 (E76c): the first frame the figure is whole in view, None when it never is — a passer-by who comes in late is performed from
    there (the reference placed by that frame's pose), not from frame 0's empty pose."""
    return next((i for i, kp in enumerate(kps) if whole_in_view(kp, w, h)), None)


def place_reference(ref: Path, kp: list[list[float]] | None, w: int, h: int, out: Path, mirror: bool = False) -> bool:
    """E23c (D105): the animation reference placed where the figure starts — its cut-out scaled to the figure's height in the first frame
    (nose to ankles is 0.86 of the reference's figure) with its feet on the figure's, on the reference's own ground — so Wan Animate leaves
    no standing copy of the reference behind (the ghost). False (nothing written) when the figure is not whole in the first frame."""
    import numpy as np
    from PIL import Image
    if not kp or len(kp) < 14:
        return False
    k = np.array(kp, dtype=np.float32)
    needed = [0, 8, 10, 11, 13]                                             # nose, the hips, the ankles (COCO-18)
    if (k[needed, 2] <= 0).any():
        return False
    feet = (k[10, :2] + k[13, :2]) / 2
    tall = float(np.linalg.norm(k[0, :2] - feet))
    if tall < 24 or not (0 <= feet[0] < w and 0 <= feet[1] <= h * 1.05):
        return False
    img, alpha, ground = cutout(ref)
    if mirror:                                                              # D175: the side view turned to face the way the layer walks
        img, alpha = img[:, ::-1].copy(), alpha[:, ::-1].copy()
    hh = max(8, int(tall / 0.86))
    ww = max(4, int(img.shape[1] * hh / img.shape[0]))
    pi = np.asarray(Image.fromarray(img).resize((ww, hh), Image.LANCZOS), dtype=np.float32)
    pa = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).resize((ww, hh), Image.LANCZOS), dtype=np.float32)[..., None] / 255.0
    canvas = np.full((h, w, 3), ground, dtype=np.float32)
    cx = float((k[8, 0] + k[11, 0]) / 2)
    x0, y0 = int(cx - ww / 2), int(feet[1] + 0.045 * tall - hh)
    sx0, sy0, sx1, sy1 = max(0, -x0), max(0, -y0), min(ww, w - x0), min(hh, h - y0)
    if sx1 <= sx0 or sy1 <= sy0:
        return False
    reg = canvas[y0 + sy0:y0 + sy1, x0 + sx0:x0 + sx1]
    canvas[y0 + sy0:y0 + sy1, x0 + sx0:x0 + sx1] = reg * (1 - pa[sy0:sy1, sx0:sx1]) + pi[sy0:sy1, sx0:sx1] * pa[sy0:sy1, sx0:sx1]
    out.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.clip(canvas, 0, 255).astype(np.uint8)).save(out)
    return True


# ---- D163 (E43): a character layer performed in its own window ----
WINDOW = (480, 848)                               # Wan Animate's portrait at the final's pixel count (848 × 480); D146 measured full figures there
WINDOW_SMOOTH = 9                                 # the window's centre and height smoothed over this many frames (heads.SMOOTH)
WINDOW_TOP, WINDOW_BOTTOM, WINDOW_MARGIN = 0.10, 0.05, 1.15   # above the highest point (the skull over the eyes and ears), below the ankles, all round
STRAY_COVER, STRAY_RATIO = 0.5, 2.5               # a matte strays from its figure when it covers < half its silhouette or is > 2.5× it (E43: working ≥ 0.8, ≤ 1.5×)
LIMBS = [(1, 2), (1, 5), (2, 3), (3, 4), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10), (1, 11), (11, 12), (12, 13), (1, 0), (0, 14), (14, 16), (0, 15), (15, 17)]
POSE_COLOURS = [(255, 0, 0), (255, 85, 0), (255, 170, 0), (255, 255, 0), (170, 255, 0), (85, 255, 0), (0, 255, 0), (0, 255, 85), (0, 255, 170), (0, 255, 255),
                (0, 170, 255), (0, 85, 255), (0, 0, 255), (85, 0, 255), (170, 0, 255), (255, 0, 255), (255, 0, 170), (255, 0, 85)]
HAND_EDGES = [(0, 1), (1, 2), (2, 3), (3, 4), (0, 5), (5, 6), (6, 7), (7, 8), (0, 9), (9, 10), (10, 11), (11, 12), (0, 13), (13, 14), (14, 15), (15, 16),
              (0, 17), (17, 18), (18, 19), (19, 20)]


def figure_windows(kps: list, n: int, run: Any = None) -> list[list[float]]:
    """[x0, y0, scale] per frame: a WINDOW round all 18 of the figure's points (in the frame or not — Stage projects them all), the skull
    and the soles added, a margin all round, widened for spread arms; its centre smoothed and its height the largest over WINDOW_SMOOTH
    frames, so the smoothing never cuts the figure. `scale` is window pixels per frame pixel."""
    import numpy as np
    g = (lambda k, d: getattr(run, k, d) if run is not None else d)  # noqa: E731   D238: the layer's window rack (its PerformSettings)
    top_k, bottom_k, margin_k = g("window_top", WINDOW_TOP), g("window_bottom", WINDOW_BOTTOM), g("window_margin", WINDOW_MARGIN)
    ww, wh = WINDOW
    cs, hs, boxes = [], [], []
    for i in range(n):
        k = np.array(kps[min(i, len(kps) - 1)], dtype=float).reshape(-1, 3)[:18, :2]
        (x0, y0), (x1, y1) = k.min(axis=0), k.max(axis=0)
        tall = max(8.0, float(y1 - y0))
        y0, y1 = y0 - top_k * tall, y1 + bottom_k * tall
        boxes.append((float(x0), float(y0), float(x1), float(y1)))
        cs.append(((x0 + x1) / 2, (y0 + y1) / 2))
        hs.append(max((y1 - y0) * margin_k, (x1 - x0) * margin_k * wh / ww))
    c, hh = np.array(cs), np.array(hs)
    pad, out = int(g("window_smooth", WINDOW_SMOOTH)) // 2, []
    for i in range(n):
        a, b = max(0, i - pad), min(n, i + pad + 1)
        cx, cy = (float(v) for v in c[a:b].mean(axis=0))
        h = float(hh[a:b].max())
        w = h * ww / wh
        e = 0.02 * h                                                        # a fast figure: the smoothed centre shifted just enough to hold it
        bx0, by0, bx1, by1 = boxes[i][0] - e, boxes[i][1] - e, boxes[i][2] + e, boxes[i][3] + e
        cx = min(max(cx, bx1 - w / 2), bx0 + w / 2)
        cy = min(max(cy, by1 - h / 2), by0 + h / 2)
        out.append([round(cx - w / 2, 2), round(cy - h / 2, 2), round(wh / h, 5)])
    return out


def layer_window(kps: list | None, n: int, size: tuple[int, int] | None = None, run: Any = None) -> list[list[float]]:
    """D163: the window a figure layer is performed in — when it gives the figure at least the frame's pixels on every frame (every figure
    but a close shot cut by the frame, which stays at the frame); else none. D216 (K8e): with the frame's size, judged from the figure's
    first frame whole in view — the frames before it are not performed (a passer-by the camera passed close by before he came in, E76c),
    and hold that frame's window."""
    if not kps or n <= 0:
        return []
    s = (first_in_view(kps[:n], *size) or 0) if size else 0
    wins = figure_windows(kps[s:], n - s, run)
    wins = [wins[0]] * s + wins
    return wins if min(w[2] for w in wins[s:]) >= 1.0 else []


def to_window(points: list | None, win: list[float]) -> list[list[float]]:
    """Frame points ([x, y, visible]) in a window's pixels; a point is drawn when it lies in the window (in the frame or not)."""
    x0, y0, s = win
    ww, wh = WINDOW
    out = []
    for p in points or []:
        u, v = (p[0] - x0) * s, (p[1] - y0) * s
        out.append([u, v, 1.0 if (0 <= u < ww and 0 <= v < wh) else 0.0])
    return out


def window_wholebody(wb: dict[str, Any] | None, win: list[float]) -> dict[str, Any] | None:
    """A Detailed figure's hands and feet (passes.ts WholeBody) in a window's pixels."""
    return {k: to_window(wb.get(k), win) for k in ("feet", "left", "right")} if wb else None


def _hue(h: float) -> tuple[int, int, int]:
    i, f = int(h * 6), h * 6 - int(h * 6)
    r, g, b = [(1, f, 0), (1 - f, 1, 0), (0, 1, f), (0, 1 - f, 1), (f, 0, 1), (1, 0, 1 - f)][i % 6]
    return round(r * 255), round(g * 255), round(b * 255)


def draw_pose(kp: list, w: int, h: int, wholebody: dict[str, Any] | None = None) -> "Image.Image":
    """D163: passes.ts `drawPose` on the server — a pose pass is a 2D drawing of projected points, so the guide in a window is these points
    cropped and scaled. Limbs as ellipses at 0.6 alpha, the points as discs, the stroke scaled to the picture; D158: a figure facing away
    shows no nose and no eyes, D166 a profile its near side only; D101: a Detailed figure's feet (discs) and hands (hue edges, blue discs)."""
    import numpy as np
    from PIL import Image, ImageDraw
    r = max(3, round(min(w, h) / 180))
    pts = drawn_points(kp)                                                  # D158 / D166: the head points a camera would see
    base = np.zeros((h, w, 3), dtype=np.float32)
    t = np.linspace(0, 2 * np.pi, 36, endpoint=False)
    for k, (a, b) in enumerate(LIMBS):
        if a >= len(pts) or b >= len(pts) or not (pts[a][2] and pts[b][2]):
            continue
        (x1, y1), (x2, y2) = pts[a][:2], pts[b][:2]
        mx, my, half, ang = (x1 + x2) / 2, (y1 + y2) / 2, float(np.hypot(x2 - x1, y2 - y1)) / 2, float(np.arctan2(y2 - y1, x2 - x1))
        poly = [(mx + half * np.cos(q) * np.cos(ang) - r * np.sin(q) * np.sin(ang), my + half * np.cos(q) * np.sin(ang) + r * np.sin(q) * np.cos(ang)) for q in t]
        bx0, by0 = max(0, int(min(p[0] for p in poly)) - 1), max(0, int(min(p[1] for p in poly)) - 1)
        bx1, by1 = min(w, int(max(p[0] for p in poly)) + 2), min(h, int(max(p[1] for p in poly)) + 2)
        if bx1 <= bx0 or by1 <= by0:
            continue
        m = Image.new("L", (bx1 - bx0, by1 - by0), 0)
        ImageDraw.Draw(m).polygon([(x - bx0, y - by0) for x, y in poly], fill=255)
        a_ = np.asarray(m, dtype=np.float32)[..., None] / 255.0 * 0.6
        reg = base[by0:by1, bx0:bx1]
        base[by0:by1, bx0:bx1] = reg * (1 - a_) + np.array(POSE_COLOURS[k], dtype=np.float32) * a_
    img = Image.fromarray(np.clip(base + 0.5, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(img)
    disc = lambda x, y, col: d.ellipse((x - r, y - r, x + r, y + r), fill=col)  # noqa: E731
    for k, p in enumerate(pts[:18]):
        if p[2]:
            disc(p[0], p[1], POSE_COLOURS[k])
    if wholebody:
        for k, p in enumerate(wholebody.get("feet") or []):
            if p[2]:
                disc(p[0], p[1], POSE_COLOURS[k % len(POSE_COLOURS)])
        line = max(1, round(r / 2))
        for hand in (wholebody.get("right") or [], wholebody.get("left") or []):
            for k, (a, b) in enumerate(HAND_EDGES):
                if a < len(hand) and b < len(hand) and hand[a][2] and hand[b][2]:
                    d.line([tuple(hand[a][:2]), tuple(hand[b][:2])], fill=_hue(k / len(HAND_EDGES)), width=line)
            for p in hand:
                if p[2]:
                    disc(p[0], p[1], (0, 0, 255))
    return img


def paste_back(img: "Image.Image", win: list[float], fw: int, fh: int, fill: Any) -> "Image.Image":
    """D163: a window's picture back into the frame — at the window's size, scaled by 1 / scale, placed at (x0, y0), what falls outside
    the frame dropped."""
    from PIL import Image
    x0, y0, s = win
    if img.size != WINDOW:
        img = img.resize(WINDOW, Image.LANCZOS)
    w, h = max(1, round(WINDOW[0] / s)), max(1, round(WINDOW[1] / s))
    canvas = Image.new(img.mode, (fw, fh), fill)
    canvas.paste(img.resize((w, h), Image.LANCZOS), (round(x0), round(y0)))
    return canvas


def matte_check(store: "FinalStore", f: "Final", lid: str, name: str = "matte") -> dict[str, Any] | None:
    """D163: a character layer's matte against its figure's Stage silhouette (|layer depth − plate depth| > eps, as the assembly) frame by
    frame — a frame *strays* when the matte covers < STRAY_COVER of the silhouette or is > STRAY_RATIO × it (W46's matte was 319× its
    figure, W58's 11×). None when the passes to measure with are missing. `name`: the folder (D164: `matte_retry`, the other model's)."""
    import numpy as np
    from PIL import Image
    from .final_assembly import DEPTH_EPS
    dep, bare, mat = store.pass_dir(f.id, lid, "depth"), store.pass_dir(f.id, "plate", "depth"), store.pass_dir(f.id, lid, name)
    if not (dep.is_dir() and bare.is_dir() and mat.is_dir()):
        return None
    gray = lambda p: np.asarray(Image.open(p).convert("L"), dtype=np.float32) / 255.0  # noqa: E731
    strays, covers, ratios, seen = [], [], [], 0
    start = next((x.start for x in f.layers if x.id == lid), 0)               # D216: before its first frame in view the layer is empty by design
    ms = next((x.matte for x in f.layers if x.id == lid), None)                # D238: the layer's matte rack
    cover_min, ratio_max = getattr(ms, "stray_cover", STRAY_COVER) if ms else STRAY_COVER, getattr(ms, "stray_ratio", STRAY_RATIO) if ms else STRAY_RATIO
    for i in range(start, f.frames):
        a, b, m = dep / f"{i:04d}.png", bare / f"{i:04d}.png", mat / f"{i:04d}.png"
        if not (a.is_file() and b.is_file() and m.is_file()):
            continue
        sil = np.abs(gray(a) - gray(b)) > DEPTH_EPS
        if not sil.any():
            continue
        mm = gray(m) > 0.5
        if mm.shape != sil.shape:
            continue
        seen += 1
        cover, ratio = float((mm & sil).sum() / sil.sum()), float(mm.sum() / sil.sum())
        covers.append(cover)
        ratios.append(ratio)
        if cover < cover_min or ratio > ratio_max:
            strays.append(i)
    if not seen:
        return None
    return {"frames": seen, "strays": strays, "cover_min": round(min(covers), 2), "ratio_max": round(max(ratios), 1)}


def plate_fill_prompt(place: str | None, lead: str | None = None) -> str:
    """PF1 (D135): a keyframe Fill's prompt — the lead (continue the surfaces, add nothing; RS6h: the author's when written), then the place
    as the author wrote it."""
    return f"{(lead or '').strip() or FILL_LEAD} {(place or '').strip()}".strip()


def plate_path_frames(n: int) -> int:
    """CA3 (D130): the clip a plate generated along the path is — the final's frames on LTX's 8k + 1 grid (trimmed back to n after)."""
    return n + (-(n - 1) % 8)


def plate_path_size(f: "Final", height: int, mult: int = 64) -> tuple[int, int]:
    """CA3: the clip's size — the video model's height (E34 measured 1024 × 576) at the final's aspect, on the guided clip's grid (LTX's
    IC-LoRA: ×64, the rig's 992 × 576 was refused); the frames are resized to the final's size when they land."""
    short = max(128, height - height % mult)                           # K: the model's short side on the final's short side (a 9:16 final got 320 × 576)
    W, H = f.size["w"], f.size["h"]
    if W >= H:
        return max(128, round(short * W / H / mult) * mult), short
    return short, max(128, round(short * H / W / mult) * mult)


def plate_path_guide(depth: list[Path], w: int, h: int, n: int, out: Path, fps: int) -> None:
    """CA3: the plate's depth pass (the bare set through every frame's camera) as the clip's guide — each frame at the clip's size, the
    last held to n frames (LTX's grid), one near-lossless video (stages.encode_guide)."""
    from PIL import Image

    from .stages import encode_guide
    tmp = out.parent / "_guide"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    paths = []
    for i, src in enumerate(depth):
        with Image.open(src) as im:
            im.convert("RGB").resize((w, h), Image.LANCZOS).save(tmp / f"{i:04d}.png")
        paths.append(tmp / f"{i:04d}.png")
    paths += [paths[-1]] * (n - len(paths))
    try:
        encode_guide(paths, out, fps)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


def plate_path_recipe(f: "Final", model_id: str, still_id: str, guide_id: str, prompt: str, size: tuple[int, int], seed: int,
                      beats: list[dict[str, Any]] | None = None, people: bool = False, run: "PlateRun | None" = None) -> dict[str, Any]:
    """CA3 (D130, E34): the plate generated along the path — LTX-2.3 from the plate's still, the bare set's depth through the IC-LoRA from
    frame 0 (Stage's guided method), at the final's rate, Draft. D184 (C5): with the extras on it the lead and the tail say so, and the
    anchor stills landed at the beats hold the place (and them) along the way — LTX keyframe beats at the clip's frame for each (E59 e)."""
    place = prompt.strip().rstrip(".")
    n = plate_path_frames(f.frames)
    pr = run or PlateRun()                                                     # RS6h: the plate's own settings
    lead, tail = (PLATE_LEAD_PEOPLE, PLATE_PATH_TAIL_PEOPLE) if people else (PLATE_LEAD, PLATE_PATH_TAIL)
    lead, tail = (pr.path_lead or "").strip() or lead, (pr.path_tail or "").strip() or tail
    r: dict[str, Any] = {"kind": "i2v", "model_id": model_id, "start_asset": still_id, "prompt_text": f"{lead} {place + '. ' if place else ''}{tail}",
                         "frames": n, "fps": f.rate, "width": size[0], "height": size[1], "preset": pr.path_preset, "seeds": [seed],
                         "guide": {"asset_id": guide_id, "kind": "depth", "strength": pr.path_strength}}
    landed = [b for b in (beats or []) if b.get("asset_id") and 0 < int(b.get("frame", 0)) < f.frames]
    if landed:
        # K: the clip is trimmed to the final's first frames (the guide holds its last) — clip frame i is final frame i; scaled, an anchor
        # landed up to 7 frames late against a later view (F 82: the beat for 80 at 87)
        r["beats"] = [{"frame": min(n - 1, int(b["frame"])), "asset_id": b["asset_id"], "strength": pr.beat_strength} for b in landed]
    return r


def plate_beats_wanted(f: "Final", run: Any = None) -> list[int]:
    """D184 (C5): the frames (indices into the final's frames) a generated plate anchors with a still besides its first — one every
    BEAT_SECONDS, and the last frame unless a beat is within half a second of it; none for a plate shorter than a second."""
    if f.frames <= f.rate:
        return []
    step = max(1, int(round((getattr(run, "beat_seconds", BEAT_SECONDS) if run is not None else BEAT_SECONDS) * f.rate)))   # D238: the plate's rack
    beats = list(range(step, f.frames - 1, step))
    last = f.frames - 1
    if not beats or last - beats[-1] > f.rate // 2:
        beats.append(last)
    return beats


def plate_still_text(words: str, extra: str, people: bool) -> str:
    """The plate's still: the lead first (no people and no objects — or, D184, only the people the clay shows), the shot's own words, the
    author's extra."""
    lead = PLATE_LEAD_PEOPLE if people else PLATE_LEAD
    return " ".join(x for x in (lead, words, extra if extra not in words else "") if x)


def character_recipe(f: "Final", layer: "FinalLayer", model_id: str, prompt: str, batch: dict[str, int], clip_id: str | None) -> dict[str, Any]:
    """One batch of a character layer: Wan Animate Move (Draft) on the layer's pose guide, with its placed reference, at the final's size
    and rate — D163: at the window's when the layer is performed in one; a later batch continues the previous one (E23a W1)."""
    w, h = WINDOW if layer.window else (f.size["w"], f.size["h"])
    s = layer.perform or PerformSettings()                                    # RS6d (A31): the layer's own settings
    return {"kind": "i2v", "model_id": model_id, "start_asset": layer.reference_asset_id, "prompt_text": prompt, "frames": batch["frames"], "fps": f.rate,
            "width": w, "height": h, "preset": s.preset, "seeds": [layer.seed],
            "guide": {"asset_id": layer.guide_asset_id, "kind": "pose", "strength": s.pose_strength},
            "chain": {"clip_id": clip_id, "carry": CARRY, "offset": batch["offset"]}}


_LOCK = threading.RLock()                        # V34: one writer at a time across route threads and finishers (get → patch → save is atomic)


def _locked(fn):
    @functools.wraps(fn)
    def inner(self, *a, **k):
        with _LOCK:
            return fn(self, *a, **k)
    return inner


class FinalStore:
    """The finals on disk (`finals/<id>/final.json` and the layers' folders). V34: every read-modify-write of a record runs under one
    lock, so a finisher landing while a route writes loses nothing; a job is appended with `add_job`, never from a copy read before the
    submit. The composition beside it has its own revision (the client's); the record needs none for these writes."""

    def __init__(self, ws: Workspace) -> None:
        self.ws = ws
        self.dir = ws.path / "finals"
        self.dir.mkdir(parents=True, exist_ok=True)

    def folder(self, fid: str) -> Path:
        return self.dir / plain_name(fid)

    def path(self, fid: str) -> Path:
        return self.folder(fid) / "final.json"

    def pass_dir(self, fid: str, layer: str, name: str) -> Path:
        # review K89: every segment a plain name — a pass named `..` (or a layer id from a body) resolved outside the final and was rmtree'd
        return self.folder(fid).joinpath(plain_name(layer), *(plain_name(x) for x in name.split("/")))

    def frames_dir(self, fid: str, lid: str) -> Path:
        """D118: where the layer's frames are — a take's `passes/<id>/` when one is its source, else its own `frames/`."""
        f = self.get(fid)
        layer = next((x for x in f.layers if x.id == lid), None) if f else None
        if layer is not None and layer.frames_from:                         # K4d: where its graph keeps them (check: inside the project)
            return self.ws.path / layer.frames_from
        if layer is not None and layer.source and any(t.get("id") == layer.source for t in layer.takes):
            return self.pass_dir(fid, lid, f"passes/{layer.source}")
        return self.pass_dir(fid, lid, "frames")

    def processing_dir(self, fid: str, pid: str) -> Path:
        """D118 (AE4e): a processing layer's folder — `in/` (the stack below, rendered) and `frames/` (the pass's result)."""
        return self.folder(fid) / "processing" / plain_name(pid)       # review K89

    def next_processing_id(self, f: Final, above: str) -> str:
        """PO2a (D204, proto02 08 R1): a new processing layer's id — every run of a step is a layer of its own beside the earlier attempts
        (never written over them). The first step on a final layer keeps AE4e's `proc_<layer>`; any other (a second attempt, a step started
        from another step) a fresh one. A folder already there (a job before this one, still running) counts as taken."""
        taken = {p.id for p in f.processing} | {d.name for d in (self.folder(f.id) / "processing").glob("*") if d.is_dir()}
        first = f"proc_{above}"
        if not above.startswith("proc_") and first not in taken and plain_name(first) not in taken:
            return first
        while True:
            pid = f"proc_{uuid.uuid4().hex[:8]}"
            if pid not in taken:
                return pid

    @_locked
    def set_processing(self, fid: str, rec: ProcessingLayer) -> Final:
        """D118 (AE4e): a processing layer recorded (replaced by id when run again); the record's revision moves."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        f.processing = [p for p in f.processing if p.id != rec.id] + [rec]
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def remove_processing(self, fid: str, pid: str) -> Final:
        """D118 (AE4e): a processing layer dropped (its folder too); the composition takes its layer out on the next sync."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        if not any(p.id == pid for p in f.processing):
            raise KeyError(f"{fid} has no processing layer {pid}")
        shutil.rmtree(self.processing_dir(fid, pid), ignore_errors=True)
        f.processing = [p for p in f.processing if p.id != pid]
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    def matte_dir(self, fid: str, lid: str) -> Path:
        """D118 (AE4c): where a character layer's matte is — the shown take's own `matte/` when the pass changed her silhouette (the face
        pass does), else the layer's `matte/` (PS5d)."""
        f = self.get(fid)
        layer = next((x for x in f.layers if x.id == lid), None) if f else None
        if f is not None and layer is not None and layer.source and any(t.get("id") == layer.source for t in layer.takes):
            d = self.pass_dir(fid, lid, f"passes/{layer.source}/matte")
            if len(list(d.glob("*.png"))) == f.frames:
                return d
        return self.pass_dir(fid, lid, "matte")

    def sweep_unfinished(self, fid: str, lid: str, live: set[str] | None = None) -> int:
        """D118 (AE4c): the folders of passes that never became takes (a chain that failed in the engine) dropped; how many. K: never the
        folder of a pass still queued or running (`live`: their take ids) — a second pass on the layer swept the first's plan mid-chain."""
        f = self.get(fid)
        layer = next((x for x in f.layers if x.id == lid), None) if f else None
        if layer is None:
            return 0
        root = self.pass_dir(fid, lid, "passes")
        keep = {t.get("id") for t in layer.takes}
        n = 0
        for d in root.glob("take_*") if root.is_dir() else []:
            if d.is_dir() and d.name not in keep and d.name not in (live or set()):
                shutil.rmtree(d, ignore_errors=True)
                n += 1
        return n

    @_locked
    def add_take(self, fid: str, lid: str, take: dict[str, Any], use: bool = True) -> Final:
        """D118: a pass's result recorded on the layer, and shown as its source when `use`."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None:
            raise KeyError(f"{fid} has no layer {lid}")
        layer.takes = [t for t in layer.takes if t.get("id") != take["id"]] + [take]
        return self.update_layer(fid, lid, takes=layer.takes, source=take["id"] if use else layer.source)

    @_locked
    def set_source(self, fid: str, lid: str, take_id: str | None) -> Final:
        """D118: the layer shows this take (its frames must be on disk), or its original frames with None."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None:
            raise KeyError(f"{fid} has no layer {lid}")
        if take_id is not None:
            if not any(t.get("id") == take_id for t in layer.takes):
                raise KeyError(f"{lid} has no take {take_id}")
            if len(list(self.pass_dir(fid, lid, f"passes/{take_id}").glob("*.png"))) != f.frames:
                raise ValueError(f"the take {take_id} has no frames on disk")
        return self.update_layer(fid, lid, source=take_id)

    @_locked
    def retire_takes(self, fid: str, lid: str, **patch: Any) -> tuple[Final, str | None]:
        """D164: a layer performed again — the takes made on its earlier performance stay but are retired (`stale`: its face work is owed
        again) and the layer shows its own frames; with the take it showed, if any."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None:
            raise KeyError(f"{fid} has no layer {lid}")
        was = layer.source
        return self.update_layer(fid, lid, takes=[{**t, "stale": True} for t in layer.takes], source=None, **patch), was

    @_locked
    def remove_take(self, fid: str, lid: str, take_id: str) -> Final:
        """D118: a take dropped (its frames too); the source falls back to the original when it was this one."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None or not any(t.get("id") == take_id for t in layer.takes):
            raise KeyError(f"{lid} has no take {take_id}")
        shutil.rmtree(self.pass_dir(fid, lid, f"passes/{take_id}"), ignore_errors=True)
        return self.update_layer(fid, lid, takes=[t for t in layer.takes if t.get("id") != take_id], source=None if layer.source == take_id else layer.source)

    def get(self, fid: str) -> Final | None:
        p = self.path(fid)
        return Final.model_validate(read_json(p)) if p.is_file() else None

    def list(self, stage_id: str | None = None) -> list[Final]:
        out = [Final.model_validate(read_json(p)) for p in self.dir.glob("fin_*/final.json")]
        return sorted([f for f in out if stage_id is None or f.stage_id == stage_id], key=lambda f: f.created_at, reverse=True)

    def save(self, f: Final) -> None:
        atomic_write_json(self.path(f.id), f.model_dump())

    def create(self, data: dict[str, Any], passes: dict[str, dict[str, list[Path]]], keypoints: dict[str, Any], wholebody: dict[str, Any] | None = None) -> Final:
        """A final from its record and, per layer and pass, the frame files (blobs, in order; one file may stand for many frames — a still
        camera's identical renders). The folders are written first, the record last: a failed copy leaves no record. D163: a figure's hands
        and feet (Stage's WholeBody per frame) are kept with its keypoints, and its window is found from them."""
        f = Final.model_validate({**data, "id": new_id("fin"), "schema_version": FINAL_SCHEMA_VERSION, "revision": 0, "created_at": utc_now(), "updated_at": utc_now()})
        wholebody = wholebody or {}
        for x in f.layers:
            x.passes = {name: len(files) for name, files in passes.get(x.id, {}).items()}
            x.keypoints = x.id in keypoints
            if x.kind == "figure":
                x.window = layer_window(keypoints.get(x.id), f.frames, (f.size["w"], f.size["h"]), x.perform)   # D238: the layer's window rack
        check(f)
        try:
            for x in f.layers:
                for name, files in passes.get(x.id, {}).items():
                    d = self.pass_dir(f.id, x.id, name)
                    d.mkdir(parents=True, exist_ok=True)
                    for i, src in enumerate(files):
                        shutil.copyfile(src, d / f"{i:04d}.png")
                if x.id in keypoints:
                    atomic_write_json(self.folder(f.id) / x.id / "keypoints.json", {"schema_version": 1, "frames": keypoints[x.id], "wholebody": wholebody.get(x.id) or []})
            self.save(f)
        except Exception:
            shutil.rmtree(self.folder(f.id), ignore_errors=True)
            raise
        return f

    @staticmethod
    def kept_layers(old: Final, new: Final) -> set[str]:
        """PO1b (D204): which of `old`'s layers a rebuild to `new` keeps as made — none when the frames themselves moved (the range, the rate,
        the size, the camera); else a figure or a prop whose own object kept its stamp, the plate when the set and its figures on the plate
        did. The shadows are drawn again every time (a clay render, no GPU)."""
        if (old.range, old.rate, old.size, old.frames, old.camera_id, old.depth) != (new.range, new.rate, new.size, new.frames, new.camera_id, new.depth):
            return set()
        if not old.stamps or old.stamps.get("camera") != new.stamps.get("camera"):
            return set()
        same = lambda k: old.stamps.get(k) is not None and old.stamps.get(k) == new.stamps.get(k)   # noqa: E731
        keep: set[str] = set()
        by_id = {x.id: x for x in new.layers}
        for x in old.layers:
            y = by_id.get(x.id)
            if y is None or y.kind != x.kind:
                continue
            if x.kind in ("figure", "prop") and x.object_id and same(f"object:{x.object_id}"):
                keep.add(x.id)
            elif x.kind == "plate" and same("set") and x.method == y.method and [e.get("object_id") for e in x.extras] == [e.get("object_id") for e in y.extras]                     and all(same(f"object:{e.get('object_id')}") for e in x.extras):
                keep.add(x.id)
        return keep

    @_locked
    def rebuild(self, fid: str, data: dict[str, Any], passes: dict[str, dict[str, list[Path]]], keypoints: dict[str, Any], wholebody: dict[str, Any] | None = None) -> tuple[Final, list[str]]:
        """PO1b (D204, proto02 08 §7.2): the shot's one layered build made again in place — never a new final. The record takes the new
        scene's reading (range, size, camera, stamps …); a layer whose part of the scene kept its stamp keeps everything it was made with
        (its performance, its matte, its takes); the others take their new passes and owe their making again (their earlier takes kept,
        retired as D164 does); layers gone from the scene go; the assembly is owed. Its id, name, shot, processing layers and render settings
        stay, so the shot's Post is the same. Returns the record and the layers made again."""
        old = self.get(fid)
        if old is None:
            raise KeyError(fid)
        if old.from_clip:
            raise ValueError("a final made from a take is not rebuilt from the scene — its Post takes a new take")
        wholebody = wholebody or {}
        new = Final.model_validate({**old.model_dump(), **{k: v for k, v in data.items() if k not in ("id", "name", "shot_id", "shot_version")},
                                    "processing": [p.model_dump() for p in old.processing]})
        for x in new.layers:
            x.passes = {name: len(files) for name, files in passes.get(x.id, {}).items()}
            x.keypoints = x.id in keypoints
            if x.kind == "figure":
                x.window = layer_window(keypoints.get(x.id), new.frames, (new.size["w"], new.size["h"]), x.perform)
        keep = self.kept_layers(old, new)
        olds = {x.id: x for x in old.layers}
        layers: list[FinalLayer] = []
        for x in new.layers:
            prev = olds.get(x.id)
            if x.id in keep and prev is not None:
                layers.append(prev.model_copy(update={"name": x.name}))
                continue
            if prev is not None:                                              # made again: its earlier takes kept, retired; its own work dropped
                x.takes = [{**t, "stale": True} for t in prev.takes]
                for k in ("perform", "matte", "plate_run", "window_keys", "head_keys", "seed", "prompt", "model_id", "heal"):
                    setattr(x, k, getattr(prev, k))
                if x.kind == "figure" and x.window_keys is not None:      # JF3 (review J17): the author's keyed windows (D165), not D163's rule
                    from .boxes import layer_windows
                    x.window = layer_windows(x, keypoints.get(x.id), new.frames, (new.size["w"], new.size["h"]))
            layers.append(x)
        new.layers = layers
        check(new)
        redo = [x.id for x in new.layers if x.id not in keep]
        for x in new.layers:
            if x.id in keep:
                continue
            for sub in ("frames", "window", "matte", "matte_comp", "guide"):
                shutil.rmtree(self.pass_dir(fid, x.id, sub), ignore_errors=True)
            for name, files in passes.get(x.id, {}).items():
                d = self.pass_dir(fid, x.id, name)
                nd = d.with_name(name + ".new")
                shutil.rmtree(nd, ignore_errors=True)
                nd.mkdir(parents=True)
                for i, src in enumerate(files):
                    shutil.copyfile(src, nd / f"{i:04d}.png")
                shutil.rmtree(d, ignore_errors=True)
                nd.rename(d)
            if x.id in keypoints:
                atomic_write_json(self.folder(fid) / x.id / "keypoints.json", {"schema_version": 1, "frames": keypoints[x.id], "wholebody": wholebody.get(x.id) or []})
        for gone in set(olds) - {x.id for x in new.layers}:
            shutil.rmtree(self.folder(fid) / plain_name(gone), ignore_errors=True)
        new.assembled_at = None                                               # the assembly is owed (its last result stays until then)
        new.draft_rev = old.draft_rev + 1
        new.revision = old.revision + 1
        new.updated_at = utc_now()
        self.save(new)
        return new, redo

    @_locked
    def set_passes(self, fid: str, lid: str, passes: dict[str, list[Path]], keypoints: list[Any] | None, body: dict[str, Any] | None,
                   body_hashes: list[str], wholebody: list[Any] | None = None) -> Final:
        """CS3: a character layer's passes drawn again (the skeleton changed) — its pass folders and keypoints replaced, the body they were
        drawn with recorded. The frames it performed stay: a re-take from a batch replaces the ones after it. D163: its window found again."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None:
            raise KeyError(f"{fid} has no layer {lid}")
        if layer.kind != "figure":
            raise ValueError("only a character layer's passes are drawn again")
        counts = {name: len(files) for name, files in passes.items()}
        for name in LAYER_PASSES["figure"]:
            if counts.get(name) != f.frames:
                raise ValueError(f"its {name} pass has {counts.get(name, 0)} frames, the final {f.frames}")
        if body_hashes and len(body_hashes) != f.frames:
            raise ValueError(f"{len(body_hashes)} body hashes for {f.frames} frames")
        for name, files in passes.items():
            d = self.pass_dir(fid, lid, name)
            new = d.with_name(name + ".new")
            shutil.rmtree(new, ignore_errors=True)
            new.mkdir(parents=True)
            for i, src in enumerate(files):
                shutil.copyfile(src, new / f"{i:04d}.png")
            shutil.rmtree(d, ignore_errors=True)
            new.rename(d)
        if keypoints is not None:
            atomic_write_json(self.folder(fid) / lid / "keypoints.json", {"schema_version": 1, "frames": keypoints, "wholebody": wholebody or []})
            layer.keypoints = True
            from .boxes import layer_windows
            layer.window = layer_windows(layer, keypoints, f.frames, (f.size["w"], f.size["h"]))       # D165: the author's keys survive the redraw
        layer.passes, layer.body, layer.body_hashes = counts, body, list(body_hashes)
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def update_layer(self, fid: str, lid: str, **patch: Any) -> Final:
        """One layer's fields changed (its status, still, jobs, frames done); the record's revision moves."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None:
            raise KeyError(f"{fid} has no layer {lid}")
        for k, v in patch.items():
            setattr(layer, k, v)
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def add_job(self, fid: str, lid: str, job_id: str, **patch: Any) -> Final:
        """V34: a job appended to the layer's `job_ids` as they are *now* (a keyframe's Fill landing between the route's read and its write
        used to be overwritten), with the rest of the patch."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        layer = next((x for x in f.layers if x.id == lid), None)
        if layer is None:
            raise KeyError(f"{fid} has no layer {lid}")
        return self.update_layer(fid, lid, job_ids=[*layer.job_ids, job_id], **patch)

    def set_frames(self, fid: str, lid: str, files: list[Path], status: str = "done", still_asset_id: str | None = None, into: str = "frames") -> Final:
        """A layer's own sequence (`frames/`), one file per frame at the final's count; the layer is done (or runs on: a character's matte).
        SC3e: `still_asset_id` names the picture the frames were rendered from (a picture set's plate). D163: a character performed in its
        window lands `into` "window/frames" at the window's size; its matte pastes it back into `frames/`."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        if len(files) != f.frames:
            raise ValueError(f"the layer's frames are {len(files)}, the final has {f.frames}")
        d = self.pass_dir(fid, lid, into)
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
        for i, src in enumerate(files):
            shutil.copyfile(src, d / f"{i:04d}.png")
        return self.update_layer(fid, lid, frames_done=len(files), status=status, error=None, **({"still_asset_id": still_asset_id} if still_asset_id else {}))

    def create_from_clip(self, data: dict[str, Any], frames: list[Path]) -> Final:
        """RS6a (PG12): a final from one take — its footage layer the clip's frames (copied: the take may be deleted later), already
        "assembled" (there is nothing to perform or matte), so the composition is made from it at once."""
        f = Final.model_validate({**data, "id": new_id("fin"), "schema_version": FINAL_SCHEMA_VERSION, "revision": 0, "created_at": utc_now(), "updated_at": utc_now(),
                                  "layers": [FinalLayer(id="footage", kind="footage", name=data.get("name") or "the take", method="take", status="done").model_dump()]})
        if len(frames) != f.frames:
            raise ValueError(f"the take has {len(frames)} frames, the final {f.frames}")
        check(f)
        try:
            d = self.pass_dir(f.id, "footage", "frames")
            d.mkdir(parents=True, exist_ok=True)
            for i, src in enumerate(frames):
                shutil.copyfile(src, d / f"{i:04d}.png")
            f.layers[0].frames_done = f.frames
            f.clip_id, f.assembly, f.assembled_at = f.from_clip, {"stack": [], "from_clip": f.from_clip}, utc_now()
            self.save(f)
        except Exception:
            shutil.rmtree(self.folder(f.id), ignore_errors=True)
            raise
        return f

    @staticmethod
    def _graph_layers(chain: list[Any]) -> list[FinalLayer]:
        return [FinalLayer(id=x.node, kind="step", name=x.name, method="graph", frames_from=x.dir, frames_done=x.frames, status="done", state=x.state)
                for x in chain]

    def create_from_graph(self, data: dict[str, Any], chain: list[Any]) -> Final:
        """K4d (D210): a final written from a Post graph — a step layer per node of its chain (nodegraph.chain), the draft at the bottom; its
        size, rate and length the draft's. Nothing is copied: the layers show the graph's own frames."""
        if not chain:
            raise ValueError("the Post graph has nothing to compose")
        base = chain[0]
        if base.rate not in TAKE_RATES:
            raise ValueError(f"the draft runs at {base.rate} fps; a final is made at {' or '.join(map(str, TAKE_RATES))}")
        f = Final.model_validate({**data, "id": new_id("fin"), "schema_version": FINAL_SCHEMA_VERSION, "revision": 0, "created_at": utc_now(), "updated_at": utc_now(),
                                  "rate": base.rate, "size": {"w": base.size[0], "h": base.size[1]}, "frames": base.frames,
                                  "layers": [x.model_dump() for x in self._graph_layers(chain)]})
        f.assembly, f.assembled_at = {"stack": [], "from_graph": f.from_graph}, utc_now()
        check(f)
        self.save(f)
        return f

    @_locked
    def set_graph(self, fid: str, chain: list[Any], rebase: bool = False) -> Final:
        """K4d: a graph final brought up to its graph as it stands — its layers the chain's now (a step added, one gone, each one's frames,
        their state), its size, rate and length the draft's; `draft_rev` moves when the draft's frames changed. K4e: a final whose draft is
        kept from before keeps those layers and its size, rate and length (the chain then starts above the draft); with `rebase` the draft
        graph's output takes their place."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        if not f.from_graph:
            raise ValueError("only a final written from a graph follows its graph")
        if rebase:
            f.draft_kept = False
        if not chain and not f.draft_kept:
            raise ValueError("the Post graph has nothing to compose")
        new = self._graph_layers(chain)
        if f.draft_kept:
            f.layers = [x for x in f.layers if x.kind != "step"] + new
        else:
            base = chain[0]
            if base.rate not in TAKE_RATES:
                raise ValueError(f"the draft runs at {base.rate} fps; a final is made at {' or '.join(map(str, TAKE_RATES))}")
            was = {x.id: (x.frames_from, x.frames_done) for x in f.layers}
            if rebase or was.get(new[0].id) != (new[0].frames_from, new[0].frames_done) or (f.rate, f.frames) != (base.rate, base.frames):
                f.draft_rev += 1
            f.layers = new
            f.rate, f.frames, f.size = base.rate, base.frames, {"w": base.size[0], "h": base.size[1]}   # type: ignore[assignment]
        f.assembly, f.assembled_at = {"stack": [], "from_graph": f.from_graph}, utc_now()
        check(f)
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def redraft(self, fid: str, clip_id: str, frames: list[Path], size: dict[str, int], rate: int) -> tuple[Final, str | None]:
        """PO1a (D204): a take's final brought up to the shot's new take in place — the footage layer's frames replaced (written beside, then
        swapped), its size, rate and length the new take's; the takes made on the old frames retired as D164 retires a re-performed layer's
        (kept, `stale`, the layer showing its own frames again); `draft_rev` moves, so the processing layers over it read stale."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        if not f.from_clip:
            raise ValueError("only a final made from a take takes a new take in place")
        d = self.pass_dir(fid, "footage", "frames")
        new = d.with_name("frames.new")
        shutil.rmtree(new, ignore_errors=True)
        new.mkdir(parents=True)
        for i, src in enumerate(frames):
            shutil.copyfile(src, new / f"{i:04d}.png")
        was_rate, was_size, was_frames = f.rate, dict(f.size), f.frames
        f.rate, f.size, f.frames = rate, dict(size), len(frames)            # type: ignore[assignment]
        try:
            check(f)
        except ValueError:
            shutil.rmtree(new, ignore_errors=True)
            f.rate, f.size, f.frames = was_rate, was_size, was_frames
            raise
        shutil.rmtree(d, ignore_errors=True)
        new.rename(d)
        layer = f.layers[0]
        was = layer.source
        layer.takes = [{**t, "stale": True} for t in layer.takes]
        layer.source, layer.frames_done = None, len(frames)
        f.from_clip = f.clip_id = clip_id
        f.assembly, f.assembled_at = {"stack": [], "from_clip": clip_id}, utc_now()
        f.draft_rev += 1
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f, was

    @_locked
    def set_result(self, fid: str, clip_id: str, stats: dict[str, Any]) -> Final:
        """PS5e: the assembled shot (a clip) and what the assembly did."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        f.clip_id, f.assembly, f.assembled_at = clip_id, stats, utc_now()
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def set_key(self, fid: str, key: dict[str, Any]) -> Final:
        """PF1: a filled plate's keyframe recorded (replacing the one at its frame), the keyframes kept in frame order."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        plate = next(x for x in f.layers if x.id == "plate")
        plate.keys = sorted([k for k in plate.keys if k.get("frame") != key["frame"]] + [key], key=lambda k: k["frame"])
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def key_landed(self, fid: str, frame: int, job_id: str, asset_id: str) -> Final | None:
        """PF1: a keyframe's Fill landed — its asset on the keyframe the job was made for (None when the plate was made again meanwhile)."""
        f = self.get(fid)
        plate = next((x for x in f.layers if x.id == "plate"), None) if f else None
        k = next((k for k in plate.keys if k.get("frame") == frame and k.get("job_id") == job_id), None) if plate else None
        if k is None:
            return None
        k["asset_id"] = asset_id
        f.revision += 1
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def set_render(self, fid: str, settings: RenderSettings) -> Final:
        """AE5: the render settings — the record's revision stays (they change what the next render writes, not what the shot is made of)."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        f.render = settings
        f.updated_at = utc_now()
        self.save(f)
        return f

    @_locked
    def set_clip(self, fid: str, clip_id: str) -> Final:
        """AE1: the finished shot (the composition rendered) is the final's clip now; the record's revision stays, so its composition
        stays fresh (a render changes nothing it was made from)."""
        f = self.get(fid)
        if f is None:
            raise KeyError(fid)
        f.clip_id = clip_id
        f.updated_at = utc_now()
        self.save(f)
        return f

    def keypoints(self, fid: str, lid: str) -> list:
        p = self.folder(fid) / lid / "keypoints.json"
        return list(read_json(p).get("frames") or []) if p.is_file() else []

    def wholebody(self, fid: str, lid: str) -> list:
        """D163: a figure's hands and feet per frame (Stage's WholeBody, None for a figure without them), as its keypoints were stored."""
        p = self.folder(fid) / lid / "keypoints.json"
        return list(read_json(p).get("wholebody") or []) if p.is_file() else []

    @_locked
    def delete(self, fid: str) -> bool:
        """Review K89: under the records' lock, and atomic — the folder renamed away first (a writer landing after it finds no final), then
        removed; a removal that fails part-way leaves a hidden `.deleted-*` folder, never a half final."""
        d = self.folder(fid)
        if not (d / "final.json").is_file():
            return False
        gone = d.with_name(f".deleted-{d.name}-{new_id('x')}")
        d.replace(gone)
        shutil.rmtree(gone, ignore_errors=True)
        return True
