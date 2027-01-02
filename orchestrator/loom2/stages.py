"""Stages (P13 / ST1, 16 §12): a 3D blocking as a document `stages/<id>.json` — objects (figures, sets, props, image planes, meshes)
with transforms and poses, cameras in photographic units (focal mm on a 36 mm sensor), keyframes (ST4) and the passes rendered from
a camera (ST3) — assets by id, never embedded. Writes go through fsio; `revision` guards a PUT like a document's stack (409 on a
stale base). The frontend's engine (suites/stage/) renders from this document and never keeps project data of its own.
"""
from __future__ import annotations

import math
import os
import threading
from pathlib import Path
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .surface_paint import SurfacePaint

from .body import Body
from .fsio import atomic_write_json, new_id, plain_name, read_json, unlink, utc_now
from .params import p
from .workspace import SCENE_SECONDS_DEFAULT, SCENE_SECONDS_MAX, Workspace

STAGE_SCHEMA_VERSION = 5                           # 2 (D108): a set is architecture; schema 1's set blocks are read as props;
                                                   # 3 (proto01_UIcast CS1, S3): a figure's body is of the adult dummy (body.rebase_body);
                                                   # 4 (U5, D157 G8): clip blocks on the figures' tracks — today's baked keys stay as key layers
                                                   # 5 (RS8, G1): the preset sets and stand-ins retired — blocks of their bounds in their place
PART_KEYS_VERSION = 6                              # 6 (D315, proto05/19): a key that says what it holds — only a scene that has one is written as 6, for a
                                                   # loom2 before it would read such a key as one for the whole body
MOTION_ROWS_VERSION = 7                            # 7 (D315, proto05/23): motions over one another — only a scene with a bar that says what it moves, how it lies or
                                                   # has keys of its own is written as 7, for a loom2 before it would play that bar on the whole body
# D108: the blocks schema 1's set presets carried, now props of their own — (size w h d, foot x y z) in the set's frame (builders.ts)
SET_BLOCKS_V1: dict[str, list[tuple[tuple[float, float, float], tuple[float, float, float]]]] = {
    "room": [((1.2, 0.8, 0.8), (1.9, 0.0, -1.8)), ((0.45, 0.48, 0.45), (0.0, 0.0, 0.0))],
    "street": [((1.0, 2.2, 0.4), (-3.2, 0.0, -2.0))],
}
Kind = Literal["mannequin", "set", "prop", "plane", "mesh", "light", "scatter"]   # K7b: a scatter places figures (proto03 17 §2.2)

# review K50: one lock per stage file (and per one-of-a-kind stage: a bench, the line-up, the animation bench), across every StageStore —
# every read-modify-write of a stage holds its stage's lock, so an image set landing and the client's autosave take turns (the second
# sees the first's revision: a 409, not a lost edit). Slow work (a relief read) is done before the lock is taken.
_STAGE_LOCKS: dict[str, threading.RLock] = {}
_STAGE_LOCKS_GUARD = threading.Lock()


def _lock_for(path: Path) -> threading.RLock:
    key = os.path.normcase(os.path.abspath(path))
    with _STAGE_LOCKS_GUARD:
        lk = _STAGE_LOCKS.get(key)
        if lk is None:
            lk = _STAGE_LOCKS[key] = threading.RLock()
        return lk


def _frame(relief_path: Path | None, floor_y: float | None) -> tuple[dict | None, float | None]:
    """SC3d / SC3e: what `_level` reads from a relief (its levelling and its subject distance) at the set's floor — review K50: read before
    the stage's lock is taken (hundreds of ms)."""
    from .relief import frame_of_glb
    return frame_of_glb(relief_path, -(floor_y if floor_y is not None else -1.0)) if relief_path is not None else (None, None)


def _level(obj: "StageObject", cam: "StageCamera | None", relief_path: Path | None, frame: tuple[dict | None, float | None] | None = None) -> None:
    """SC3d: a picture set laid level by the floor fitted to its relief (`relief.frame_of_glb`, at the lift the engine gives it) — the set
    turned and raised (its transform), its picture camera where the picture was taken in that frame (pitched and, SC3f, rolled as the
    photograph's camera was); without a relief, too little floor or too steep a one, as it came (the floor's lift alone). SC3e: the camera looks at the
    distance whose depth pass holds the picture's depths (`relief.subject_distance`; 1 m when the relief cannot say). `frame`: `_frame`'s
    reading for the set's floor, read beforehand (review K50)."""
    level, subject = frame if frame is not None else _frame(relief_path, obj.floor_y)
    obj.transform = Transform(pos=list(level["pos"]), rot=list(level["rot"]), scale=[1.0, 1.0, 1.0]) if level else Transform()
    obj.level = {k: level[k] for k in ("pitch_deg", "roll_deg")} | {"residual": level["fit"]["residual"]} if level else None
    if cam is None:
        return
    if level:
        cam.pos, cam.target, cam.roll = list(level["camera"]["pos"]), list(level["camera"]["target"]), float(level["camera"].get("roll", 0.0))
    d = subject or 1.0
    fwd = [t - q for t, q in zip(cam.target, cam.pos)]
    n = math.sqrt(sum(v * v for v in fwd)) or 1.0
    cam.target = [round(q + v / n * d, 4) for q, v in zip(cam.pos, fwd)]


class StaleStage(ValueError):
    """A PUT based on an older revision than the document's (the API answers 409; the client reloads and re-applies)."""


class Transform(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    pos: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])
    rot: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0])      # degrees, yaw pitch roll as the Inspector shows them (Y X Z)
    scale: list[float] = Field(default_factory=lambda: [1.0, 1.0, 1.0])


PinEnd = Literal["r_hand", "l_hand", "r_foot", "l_foot"]
JointName = Literal["root", "spine", "neck", "head", "r_shoulder", "r_elbow", "l_shoulder", "l_elbow", "r_hip", "r_knee", "l_hip", "l_knee"]


class Contact(BaseModel):
    """AP1b (D141, proto01_UIcast 06 §2.9), the rest: what a pinned hand or foot is held to — a thing (the pin's point in its own
    transform's space, so the hand goes with the prop it rests on) or a figure's joint (that joint's frame: a hand on another's shoulder, or
    on the figure's own hip). `object_id` "self" is the figure itself, as a character's saved pose keeps a contact to its own joint; a
    stage's figure names the object. The point is `Pose.pins[end]`, read in that frame (frontend motion/contacts.ts)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    object_id: str
    joint: JointName | None = None


class Gaze(BaseModel):
    """AP1b, the rest: what the figure looks at — a thing (its origin), a figure (its face; `joint` "head" or none), or the active camera.
    The head turns to it with a third of the turn on the neck, within what a neck does (frontend motion/contact.ts aimHead); a saved
    pose keeps only a camera gaze (a thing of a stage means nothing on another)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    object_id: str | None = None
    joint: JointName | None = None
    camera: bool = False


class Pose(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    preset: str | None = None
    joints: dict[str, list[float]] = Field(default_factory=dict)         # joint name → [x, y, z] degrees (ST2 edits them; ST1 keeps presets)
    extra: dict[str, list[float]] = Field(default_factory=dict)          # CA1: the Detailed level's own bones (fingers, wrists, feet …) → [x, y, z] degrees on their rest
    ground: float = 0.0                            # AP1 (D141): the root dropped this much (metres; < 0 raises it) so the pose stands on its feet
    # AP1b: the pose editor's pins — a hand or a foot held at [x, y, z] metres in the figure's own space while the rest of the pose changes
    # (frontend motion/contact.ts)
    pins: dict[PinEnd, Annotated[list[float], Field(min_length=3, max_length=3)]] = Field(default_factory=dict)
    contacts: dict[PinEnd, Contact] = Field(default_factory=dict)   # AP1b, the rest: the frame a pin is read in (none: the figure's own space)
    gaze: Gaze | None = None                       # AP1b, the rest: what the figure looks at (None: the pose's own head)


class LightSpec(BaseModel):
    """D110 (PS4): a light of the 3D scene — a sun from the object's position towards `target`, its strength, colour, the softness of its
    shadow's edge and whether it casts one (the first three that do). A light object without one shines as E23c's key did (2.3, white,
    hard shadows, aimed a metre above the origin), so earlier stages keep their look."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    intensity: float = Field(2.3, ge=0.0, le=20.0)
    colour: str = Field("#ffffff", pattern=r"^#[0-9A-Fa-f]{6}$")
    softness: float = Field(0.3, ge=0.0, le=1.0)     # 0 = a hard edge; 1 = the softest the shadow map gives
    shadows: bool = True
    target: list[float] = Field(default_factory=lambda: [0.0, 1.0, 0.0])


class SetThing(BaseModel):
    """D123 (SC3c-2): a thing the author picked on a picture set's picture — SAM 3's points and the mask they found (a Catalogue `mask`
    asset at the picture's size), the relief and floor it was picked on (the placement reads them), and what was made of it (SC3c-3)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    id: str = Field(default_factory=lambda: new_id("thg"))
    name: str
    mask_asset_id: str
    points: list[dict[str, int]] = Field(default_factory=list)   # {x, y, label}: picture pixels; label 1 = the thing, 0 = not it
    relief_asset_id: str | None = None             # the set's relief when it was picked (the original picture's point map)
    floor_y: float | None = None                   # the set's floor then (its relief's frame → the stage's)
    mesh_asset_id: str | None = None               # SC3c-3: its Pixal3D model
    object_id: str | None = None                   # SC3c-3: the prop it stands as on the stage
    placed: Transform | None = None                # SC3f: the transform the prop was stood with (a rebuild re-stands it while it still has it)


SetKind = Literal["room", "street", "corridor", "ground"]


class SourceCamera(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    pos: list[float]
    target: list[float]
    roll: float = 0.0
    focal_mm: float = 35.0
    sensor_mm: float = 36.0


class SurfaceCast(BaseModel):
    """D283: one cast a surface's bake holds — the picture, the camera it was cast from, and what it reached: `seen` (what the camera sees:
    towards it, and hidden by nothing of the thing itself nor of `behind`, the things cast onto with it), `facing` (every part towards it) or
    `all`; no part turned more than `angle_deg` from it (not for `all`)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    source_asset_id: str
    camera: SourceCamera
    reach: Literal["seen", "facing", "all"] = "seen"
    angle_deg: float = Field(85.0, gt=0.0, le=90.0)
    behind: list[str] = Field(default_factory=list, max_length=200)
    in_place: bool = False                         # D300 (3e): the camera stands in the frame of the place the thing is a piece or a face of, not in a scene's


class Surface(BaseModel):
    """PW2a (D273, D269): what a face shows — a flat colour, or a Bin picture tiled on it at a size in metres, offset and turned; lit by the
    scene's lights, or as the picture is (unlit: the picture carries its own light). Shown in the viewport and the beauty pass; the clay,
    depth and pose passes stay clay (the still and the plate still paint the scene, D186). Every value the author's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["colour", "picture", "projected", "painted"] = "colour"   # PW2b: projected — a picture cast from a camera, baked into the face; PW2c: painted — from words, by Fill
    colour: str = Field("#9a9a9a", pattern=r"^#[0-9a-fA-F]{6}$")   # a picture's tint too (white: as it is)
    asset_id: str | None = None                    # the picture (kind picture)
    tile_m: list[float] = Field(default_factory=lambda: [1.0, 1.0], min_length=2, max_length=2)   # one tile's width × height on the face
    offset_m: list[float] = Field(default_factory=lambda: [0.0, 0.0], min_length=2, max_length=2)
    rotation_deg: float = Field(0.0, ge=-360.0, le=360.0)
    lit: bool = True
    source_asset_id: str | None = None             # PW2b (projected): the picture cast onto the face — `asset_id` is the face it baked
    camera: SourceCamera | None = None             # PW2b: the camera it was cast from (the scene's frame), so it can be cast again
    texel_m: float | None = Field(None, gt=0.0, le=1.0)   # PW2b: the bake's texel
    casts: list[SurfaceCast] = Field(default_factory=list, max_length=40)   # D283 (projected): every cast the bake holds, the first first — one over another keeps what it does not reach
    layout: Literal["own", "triangles"] = "own"    # D283: how the bake lies on a 3D model — on the model's own texture layout, or a patch a triangle
    model_asset_id: str | None = None              # D283: the 3D model the bake was made for (another model shows its own texture)
    words: str = Field("", max_length=1000)        # PW2c (painted): what the face was painted as
    paint_job_id: str | None = None                # PW2c: the face's paint while it runs — the job's picture takes its place (surface_paint.settle)
    under: "Surface | None" = None                 # D300 (3e, projected): what it showed before the first cast; None: what is there without a surface of its own

    def pictures(self) -> set[str]:
        """Every picture of the Bin it needs: what it shows, what was cast on it, what lies under that."""
        own = {self.asset_id, self.source_asset_id, *(c.source_asset_id for c in self.casts)}
        return {x for x in own if x} | (self.under.pictures() if self.under is not None else set())

    @field_validator("tile_m")
    @classmethod
    def _tile(cls, v: list[float]) -> list[float]:
        if not all(0.01 <= x <= 100.0 for x in v):
            raise ValueError("a tile is 0.01–100 m each way")
        return v

    @field_validator("offset_m")
    @classmethod
    def _offset(cls, v: list[float]) -> list[float]:
        import math
        if not all(math.isfinite(x) and abs(x) <= 100.0 for x in v):
            raise ValueError("a tile's offset is within ±100 m")
        return v

    @model_validator(mode="after")
    def _picture(self) -> "Surface":
        if self.kind == "picture" and not self.asset_id:
            raise ValueError("a picture surface names its picture")
        if self.kind == "projected" and not (self.asset_id and self.source_asset_id and self.camera is not None):
            raise ValueError("a projected surface names its bake, the picture cast and the camera it was cast from")
        if self.kind == "painted" and not (self.asset_id or self.paint_job_id):
            raise ValueError("a painted surface names its picture, or the job painting it")
        if self.under is not None and (self.kind != "projected" or self.under.kind == "projected"):
            raise ValueError("only a cast lies over another surface, and that one is no cast")
        return self


class GroundPath(BaseModel):
    """PW4 (D276): a strip drawn on a ground — its middle line in metres from the ground's middle (x, z in its own frame), its width and what
    it shows (tiled along it). Fewer than two points: being drawn."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str = Field("Path", min_length=1, max_length=80)
    points: list[list[float]] = Field(default_factory=list, max_length=200)
    width: float = Field(1.5, ge=0.02, le=100.0)
    smooth: bool = True                            # a curve through its points; off: straight between them
    lift: float = Field(0.02, ge=0.0, le=2.0)      # metres above the ground
    surface: Surface = Field(default_factory=lambda: Surface(colour="#6b6b6b"))
    visible: bool = True

    @field_validator("points")
    @classmethod
    def _xz(cls, v: list[list[float]]) -> list[list[float]]:
        import math
        if any(len(q) != 2 or not all(math.isfinite(c) for c in q) for q in v):
            raise ValueError("a path's point is x, z on the ground")
        return v


GROUND_SAMPLES_MAX = 97


class GroundSpec(BaseModel):
    """PW4 (D276): a ground's shape — a block of `preset ground`, its scale its width and depth in metres (and its heights' factor). Made by
    formula (hills, dunes, terraces: the same settings, the same ground), or by `heights` (0–1, `n` × `n`, rows from the back) taken from a
    picture's brightness or from what stood there; `strength` is the metres between its lowest and its highest. No GPU."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    shape: Literal["flat", "hills", "dunes", "terraces", "heights"] = "hills"
    strength: float = Field(1.5, ge=0.0, le=500.0)
    size_m: float = Field(8.0, ge=0.1, le=1000.0)  # a hill's or a dune's width
    detail: int = Field(3, ge=1, le=6)             # finer shapes on the large ones
    direction_deg: float = Field(0.0, ge=-360.0, le=360.0)   # dunes: the way the wind blows
    steps: int = Field(5, ge=2, le=40)             # terraces
    seed: int = Field(1, ge=0, le=2_147_483_647)
    level_m: float = Field(3.0, ge=0.0, le=1000.0) # a level middle, this far from it
    level_soft_m: float = Field(4.0, ge=0.0, le=1000.0)      # … and the way out of it to the full shape
    samples: int = Field(65, ge=9, le=257)         # points a side the ground is drawn with
    n: int = Field(0, ge=0, le=GROUND_SAMPLES_MAX)
    heights: list[float] = Field(default_factory=list, max_length=GROUND_SAMPLES_MAX ** 2)
    invert: bool = False                           # heights upside down (a picture's dark parts high)
    smooth: int = Field(0, ge=0, le=20)            # the heights evened out, this many passes
    from_asset_id: str | None = None               # the picture they were read from
    from_name: str = Field("", max_length=200)     # … or what stood there
    paths: list[GroundPath] = Field(default_factory=list, max_length=40)

    @model_validator(mode="after")
    def _heights(self) -> "GroundSpec":
        import math
        if len(self.heights) != self.n * self.n or any(not math.isfinite(h) or not -0.001 <= h <= 1.001 for h in self.heights):
            raise ValueError("a ground's heights are n × n values within 0–1")
        if self.shape == "heights" and self.n < 2:
            raise ValueError("a ground of heights needs them — take its shape from a picture, or from what stands there")
        return self


class SkySpec(BaseModel):
    """PW4 (D276): a sky — a set of `preset sky`, behind everything, its turn the object's own. Three colours, or a picture: a `dome` (the whole
    sphere, twice as wide as high) or a `band` (`span_deg` wide, its horizon at `horizon` of its height; the colours above and below it). A
    haze takes what stands far into its colour. Shown in the viewport and the beauty pass."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["colours", "dome", "band"] = "colours"
    top: str = Field("#4f7fb8", pattern=r"^#[0-9a-fA-F]{6}$")
    horizon_colour: str = Field("#cfdce6", pattern=r"^#[0-9a-fA-F]{6}$")
    below: str = Field("#8a8478", pattern=r"^#[0-9a-fA-F]{6}$")
    asset_id: str | None = None
    span_deg: float = Field(120.0, ge=10.0, le=360.0)
    horizon: float = Field(0.5, ge=0.0, le=1.0)    # of the picture's height, from its top
    blend_deg: float = Field(6.0, ge=0.0, le=60.0) # a band's edges into the colours
    brightness: float = Field(1.0, ge=0.0, le=4.0)
    haze: bool = False
    haze_colour: str = Field("#cfdce6", pattern=r"^#[0-9a-fA-F]{6}$")
    haze_from: float = Field(20.0, ge=0.0, le=5000.0)
    haze_to: float = Field(120.0, ge=0.1, le=10000.0)

    @model_validator(mode="after")
    def _ok(self) -> "SkySpec":
        if self.kind != "colours" and not self.asset_id:
            raise ValueError("a dome or a band shows a picture: name it")
        if self.haze_to <= self.haze_from:
            raise ValueError("the haze ends farther than it begins")
        return self


BLOCK_FACES = ("all", "top", "bottom", "front", "back", "left", "right")   # PW2a: a block's faces ('all' under the others)


class SetFace(BaseModel):
    """CW6 (04 §2, §4): a built set's face — what it shows (a Catalogue image of the face straight on: its Fill once filled, else its bake),
    the bake and its coverage, its texel size, how much the picture saw, and the material its Fill names (D143). D213: a face's crowd (D173)
    and walkers (D174) were removed — a record that has them reads without them."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    texture_asset_id: str | None = None
    baked_asset_id: str | None = None              # the picture projected onto the face from its camera (stage/setBake.ts)
    coverage_asset_id: str | None = None           # per texel: red the cosine the picture saw it at, green its pixel in texels ÷ 8
    texel_m: float = Field(0.01, gt=0.0, le=1.0)
    seen: float | None = Field(None, ge=0.0, le=1.0)   # the share of texels the picture saw
    bad: float | None = Field(None, ge=0.0, le=1.0)    # the share the Fill takes (unseen, or seen through a pixel over two texels wide)
    filled: bool = False
    material: str = Field("", max_length=200)      # D143: named for the face's Fill ("pale ochre plaster"); blank: the face's noun
    fill_job_id: str | None = None                 # the face's Fill while it runs


class SetSource(BaseModel):
    """CW6: a picture a built set was skinned from, and the camera it was matched to (in the set's frame)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    asset_id: str
    camera: SourceCamera
    relief_asset_id: str | None = None             # MoGe's relief it was fitted from (set_fit.py)
    assumed: list[str] = Field(default_factory=list)   # what the picture did not show and the fit guessed (back, front, left, right, height, length…)
    lens_deg: float | None = None
    made_at: str = Field(default_factory=utc_now)


class PlaceThing(BaseModel):
    """D180 (W60): a part of a built set that moves — picked on the set picture (SAM 3's points and the mask they found), cut out (`card`: its
    pixels with the mask as alpha, cropped), standing where the picture shows it (`base`: the bottom centre on the set's floor, in the set's
    frame; its width and height there; turned to face the picture's camera); and what it is made into — the card itself, or (`mesh_asset_id`)
    a 3D model of the cut-out. Clay places either as a stage object of its own, so it can be keyed."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("pth"))
    name: str
    mask_asset_id: str
    card_asset_id: str
    points: list[dict[str, int]] = Field(default_factory=list)
    base: list[float]                              # [x, y, z] in the set's frame: where its bottom centre stands
    width_m: float
    height_m: float
    yaw_deg: float = 0.0                           # turned to face the picture's camera
    mesh_asset_id: str | None = None               # its 3D model (image → 3D on the cut-out)
    mesh_job_id: str | None = None                 # the model's job in flight
    cleaned: bool = False                          # the set picture is cleaned under it (its painted copy gone from the faces once baked again)


class SetBlock(BaseModel):
    """K8c (D215, proto03 18 §4.1): a block of a built set — its bottom centre, width × height × depth in metres, its turn about the vertical
    (radians) and the side facing the space, which is the face `id` (baked, filled and named as a face is). A set keeps its own blocks once
    the author edits them (K8d); until then its kind lays them (frontend `placeSet.blocksOf`)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(min_length=1, max_length=80)
    part: str = Field(min_length=1, max_length=40)
    pos: list[float] = Field(min_length=3, max_length=3)
    size: list[float] = Field(min_length=3, max_length=3)
    yaw: float = 0.0
    inner: Literal["px", "nx", "py", "ny", "pz", "nz"]

    @field_validator("size")
    @classmethod
    def _positive(cls, v: list[float]) -> list[float]:
        if any(not (0.0 < x <= 1000.0) for x in v):
            raise ValueError("a block's size is above 0 and at most 1000 m each way")
        return v


class PlaceSet(BaseModel):
    """CW6 (04 §2): a place's set — a room, a street, a corridor or open ground, its sizes and parts (frontend placeSet.ts lays its faces
    out), its baked faces and the pictures they came from."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: SetKind = "room"
    sizes: dict[str, float] = Field(default_factory=dict)
    parts: dict[str, bool] = Field(default_factory=dict)
    faces: list[SetFace] = Field(default_factory=list)
    sources: list[SetSource] = Field(default_factory=list)
    baked_key: str | None = None                   # what the faces were baked for (setOverlay.bakeKey: the set and its camera); another → bake again
    things: list[PlaceThing] = Field(default_factory=list)   # D180 (W60): its parts that move, picked on the set picture
    things_document_id: str | None = None          # D180: the set picture's own document the things are found on (SAM 3's points)
    clean_job_id: str | None = None                # D180: the clean under the things while it runs
    surfaces: dict[str, Surface] = Field(default_factory=dict)   # PW2a (D273): a face's colour or tiled picture by face id, shown in place of its bake

    @field_validator("surfaces")
    @classmethod
    def _surfaces(cls, v: dict[str, Surface]) -> dict[str, Surface]:
        if len(v) > 400 or any(not (1 <= len(k) <= 80) for k in v):
            raise ValueError("a set's surfaces are keyed by its face ids")
        return v
    keep_fills_key: str | None = None              # D180: the picture was cleaned since the bake for this key — a bake for it again keeps the Fills
    model_id: str | None = None                    # D186: the set's painting model (the Library's card): its Fills and cleans. None = the defaults
    blocks: list[SetBlock] | None = Field(None, max_length=200)   # K8c (D215): the set's own blocks (K8d); None: the ones its kind lays

    @field_validator("blocks")
    @classmethod
    def _one_face_a_block(cls, v: list[SetBlock] | None) -> list[SetBlock] | None:
        if v is not None and len({b.id for b in v}) != len(v):
            raise ValueError("two blocks share an id — each block's inner side is a face of its own")
        return v


class JointCurves(BaseModel):
    """S3c (D318, .docs/proto05/22): how a figure goes from one key to the next, and how far the handles of its curves go."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    calm: bool = Field(True, description="Its joints follow their curves, told from the middle of what each can reach; off: the shortest turn from key to key, as before")
    stop: bool = Field(True, description="A handle that is pulled in the curves stops at how far the joint goes; no key that is there is ever changed by it")
    limits: dict[str, list[tuple[float, float]]] = Field(default_factory=dict, description="By joint: how far each of its three curves goes, from and to in degrees from rest; a joint that is not named goes as far as a human's")

    @model_validator(mode="after")
    def _ordered(self) -> "JointCurves":
        if len(self.limits) > 60:
            raise ValueError("more joints than a figure has")
        for joint, three in self.limits.items():
            if len(three) != 3 or any(not (-360.0 <= lo <= hi <= 360.0) for lo, hi in three):
                raise ValueError(f"{joint}: three pairs of degrees, each from the smaller to the larger")
        return self


class StageObject(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    kind: Kind
    name: str
    preset: str | None = None                      # mannequin: adult | child; set: image | built | lineup (RS8: room · street · deck · empty retired); prop: block (RS8: the stand-ins retired)
    asset_id: str | None = None                    # plane: the Catalogue image; mesh: the GLB asset (P18)
    transform: Transform = Field(default_factory=Transform)
    parent: str | None = None
    parent_joint: Literal["r_hand", "l_hand"] | None = None   # D129 (HP1): held — `parent` is the figure, the transform is local to that hand
    locked: bool = False
    visible: bool = True
    colour_id: int = 0                             # the object-ID mask colour (ST3)
    pose: Pose | None = None                       # figures
    billboard: bool = True                         # planes face the camera
    profile_id: str | None = None                  # D93 (C8): a figure bound to a Cast character — its references and sheet go into the frame; D110 (PS3): a mesh bound to a Cast prop (its model follows the version)
    version: str | None = None                     # D93 (C8): the character's version (a costume) the figure wears; None = the current one (a prop's version for a mesh)
    body: Body | None = None                       # CA0: the bound version's body, copied when bound and kept in step by the client (None = the preset's dummy)
    detail: Literal["male", "female"] | None = None   # CA1: the Detailed level — the starter set's skinned mannequin follows the figure; U18 (CS1): every
                                                      # figure has one (a stored None reads as ♀, the Simple dummy retired); other kinds None
    shadow_proxy: str | None = None                # E23d (D105): a mesh asset shaped like the character, bound to the figure, that casts its shadow
    exact: bool = True                             # D184 (C5): in a final the figure is its own layer, performed on its references (exact); off: on the plate, an extra
    path: list[list[float]] | None = None          # CA1: the figure's floor path, [x, z] points clicked on the floor (a library clip walks it)
    light: LightSpec | None = None                 # D110 (PS4): a light object's settings (None = E23c's key)
    lens_deg: float | None = None                  # SC3 (D120): an image set (preset `image`, asset_id the relief): the picture's horizontal field of view
    plate_asset_id: str | None = None              # SC3: the picture the relief was made from (the plate at the picture's camera)
    floor_y: float | None = None                   # SC3: where the relief's floor sits under the picture's camera (metres, negative); the set is raised by it
    plate_camera_id: str | None = None             # SC3: the camera that took the picture, added with the set
    level: dict[str, float] | None = None          # SC3d: how the picture set was laid level (pitch, the sideways tilt left, the fit's residual)
    things: list[SetThing] = Field(default_factory=list)   # D123 (SC3c): the things the author picked on the picture
    things_document_id: str | None = None          # D123: the set's own document (its picture), where SAM 3 finds them and the plate is cleaned
    height_m: float | None = Field(None, gt=0.0, le=100.0)   # CW4: a mesh's model scaled to this height (metres); None = the GLB's own size
    place_set: PlaceSet | None = None              # CW6: a built set (kind set, preset `built`): its kind, sizes, parts and baked faces
    walls_open: bool = False                       # D304 (4d): its walls, ceiling, fronts and backdrop are left out where they are seen from behind (a wall taken out of a film set): a camera outside looks into the room
    view_layer: str | None = None                  # K7a (proto03 17): the view layer it is rendered in; None = Main (the scene as a final splits it)
    scatter: "ScatterSpec | None" = None           # K7b (proto03 17 §2.2): a scatter's settings (kind scatter): instances of entities, expanded by the client
    repeat: "RepeatSpec | None" = None             # PW1 (D272): copies of a set, prop, mesh or plane in a row or a grid, expanded by the client (repeat.ts)
    surfaces: dict[str, Surface] = Field(default_factory=dict)   # PW2a (D273): a block's faces' colours or tiled pictures, by face (BLOCK_FACES)
    paint: SurfacePaint | None = None              # PW2c: what its faces are painted with (Properties' Paint); None = the defaults
    paint_words: dict[str, str] = Field(default_factory=dict)   # PW2c: each face's words, 'all' for every face with none of its own
    pieces: list["StageObject"] = Field(default_factory=list, max_length=200)   # PW3 (D275): a place's set — what stands with it, in its frame (copied from the place's version, kept in step by the client)
    ground: GroundSpec | None = None               # PW4 (D276): a block of preset `ground` — its shape and its paths
    sky: SkySpec | None = None                     # PW4 (D276): a set of preset `sky`
    curves: JointCurves | None = None              # S3c (D318): a figure's calm curves and their limits; None: it goes from key to key as it always did
    pieces_out: bool = False                       # PW3: its pieces are taken apart in this scene (things of their own) until they are put back
    piece_of: str | None = None                    # PW3: the set object whose pieces were taken apart, this one of them

    @model_validator(mode="after")
    def _repeat_kind(self) -> "StageObject":
        if self.repeat is not None and self.kind in ("mannequin", "light", "scatter"):
            raise ValueError("a figure, a light or a scatter is not repeated (a Scatter places figures)")
        if (self.ground is not None) != (self.kind == "prop" and self.preset == "ground"):
            raise ValueError("a ground is a block of preset ground with its shape")
        if (self.sky is not None) != (self.kind == "set" and self.preset == "sky"):
            raise ValueError("a sky is a set of preset sky with its settings")
        if self.pieces and not (self.kind == "set" and self.preset == "built"):
            raise ValueError("only a place's set holds pieces")
        check_pieces(self.pieces)
        if self.kind == "mesh":
            if any(k != "all" or s.kind != "projected" or not s.model_asset_id for k, s in self.surfaces.items()):
                raise ValueError("a 3D model shows its own texture, or a picture cast onto it (surface 'all', its bake naming the model)")
        elif self.surfaces and self.kind != "prop":
            raise ValueError("faces' surfaces are a block's or a 3D model's (a set's are its place's)")
        if self.ground is not None and set(self.surfaces) - {"all", "top"}:
            raise ValueError("a ground has one face, its top")
        if any(k not in BLOCK_FACES or len(w) > 1000 for k, w in self.paint_words.items()):
            raise ValueError(f"a face's words are at most 1000 characters, by face: {', '.join(BLOCK_FACES)}")
        if any(k not in BLOCK_FACES for k in self.surfaces):
            raise ValueError(f"a block's faces are {', '.join(BLOCK_FACES)}")
        return self


PIECE_KINDS = ("set", "prop", "mesh", "plane")   # PW3 (D275): scenery


def check_pieces(pieces: "list[StageObject]") -> None:
    """D275: a place's pieces are scenery — a block, a 3D model, an image plane, a set (a picture's relief, another place's built set) — each
    itself without pieces, every id once. ValueError says which is not."""
    seen: set[str] = set()
    for o in pieces:
        still = o.kind == "scatter" and o.scatter is not None and o.scatter.what == "things"   # PW4 (D276): a place's trees, its rocks
        if (o.kind not in PIECE_KINDS and not still) or o.parent_joint:
            raise ValueError(f"{o.name}: a place's piece is scenery (a block, a 3D model, an image plane or a set)")
        if o.pieces or o.pieces_out:
            raise ValueError(f"{o.name} has pieces of its own: a place with pieces is not itself a piece")
        if o.kind == "set" and o.preset == "built" and o.place_set is None:
            raise ValueError(f"{o.name}: a place's set that is a piece needs its set")
        if o.id in seen:
            raise ValueError(f"piece {o.id} is there twice")
        seen.add(o.id)


class StageCamera(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str = "Camera"
    pos: list[float] = Field(default_factory=lambda: [0.0, 1.5, 4.0])
    target: list[float] = Field(default_factory=lambda: [0.0, 1.0, 0.0])
    roll: float = 0.0
    focal_mm: float = 35.0
    sensor_mm: float = 36.0                        # D81: full-frame horizontal


class StageRange(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    start: int = 0
    end: int = 120


Purpose = Literal["stage", "bench", "lineup", "animation", "keyframe"]   # D182 (C2b): the animation bench stays out of the pickers too; D300: a keyframe's arrangement


class StageBound(BaseModel):
    """D142: the Cast version a bench stage is for."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    profile_id: str
    version: str


class BlockSource(BaseModel):
    """U5 (G8): what a clip block plays — a clip of a motion library file (`id` the file's, `clip` its name) or a saved animation
    template (`id` the template's; `clip` empty). S4 (proto05/23): `own` — the block's own `keys`; `id` is empty, `clip` its name."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["library", "template", "own"]
    id: str
    clip: str = ""


MotionPart = Literal["place", "body", "head", "r_arm", "l_arm", "r_hand", "l_hand", "r_leg", "l_leg"]   # jointNames.ts BODY_PARTS, and the spot
MOTION_ROWS_MAX = 32


class ScatterEntity(BaseModel):
    """K7b: one entity a scatter draws its instances from — a World character as a figure is bound to one (its version, its body and its
    shell copied when picked, kept in step by the client as a bound figure's are)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    profile_id: str
    version: str | None = None
    body: Body | None = None
    shell: str | None = None                       # the shell asset (a figure's `shadow_proxy`)
    detail: Literal["male", "female"] | None = None


class ScatterSpec(BaseModel):
    """K7b (proto03 17 §2.2, 04 §6.1): instances of entities placed over an area or along a path, by count and seed, each playing one of the
    actions (looped along its heading) at its own offset and speed. The instances are ordinary figures the client expands the scatter into
    whenever it samples the scene (scatter.ts); nothing here or downstream knows they are a crowd (G7). The same seed gives the same instances."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    entities: list[ScatterEntity] = Field(default_factory=list, max_length=16)   # none: plain mannequins
    where: Literal["area", "path"] = "area"
    points: list[list[float]] = Field(default_factory=lambda: [[-2.0, -2.0], [2.0, -2.0], [2.0, -5.0], [-2.0, -5.0]], max_length=64)   # [x, z] on the floor; fewer than an area's 3 or a path's 2: none placed yet (being drawn)
    count: int = Field(6, ge=1, le=500)            # figures: at most 200
    seed: int = Field(1, ge=0, le=2_147_483_647)
    actions: list[BlockSource] = Field(default_factory=list, max_length=8)        # none: they stand
    heading: Literal["path", "towards", "away", "across"] = "towards"            # path: along it (where = path); else against the camera
    spread: float = Field(20.0, ge=0.0, le=180.0)                                  # degrees about the heading
    offset: int = Field(24, ge=0, le=240)                                          # each instance's start, within this many frames
    speed: list[float] = Field(default_factory=lambda: [0.85, 1.15], min_length=2, max_length=2)
    foot_lock: bool = True                                                         # the clips' feet planted as they step (a gliding clip: off), as a clip block's
    follow_ground: bool = True                                                     # D286: the feet go with a shaped ground, the legs bent to it
    # PW4 (D276): things in place of figures — each instance one of them by the seed, standing still on the ground's shape; scenery
    what: Literal["figures", "things"] = "figures"
    things: "list[StageObject]" = Field(default_factory=list, max_length=16)
    size: list[float] = Field(default_factory=lambda: [0.9, 1.1], min_length=2, max_length=2)   # each one's size, times this range
    spacing: float = Field(0.0, ge=0.0, le=50.0)   # metres kept between them (as far as the place allows)
    sink: float = Field(0.0, ge=-10.0, le=10.0)    # metres into the ground
    tilt: float = Field(0.0, ge=0.0, le=1.0)       # 0 upright, 1 square to the slope
    jitter: float = Field(1.0, ge=0.0, le=1.0)     # along a path: 0 evenly spaced, 1 as they fall
    across: float = Field(0.3, ge=0.0, le=50.0)    # along a path: metres to either side of it

    @field_validator("size")
    @classmethod
    def _sizes(cls, v: list[float]) -> list[float]:
        if not (0.01 <= v[0] <= v[1] <= 100.0):
            raise ValueError("a scattered thing's size is a range within 0.01–100")
        return v

    @field_validator("points")
    @classmethod
    def _xz(cls, v: list[list[float]]) -> list[list[float]]:
        import math
        if any(len(p) != 2 or not all(math.isfinite(c) for c in p) for p in v):
            raise ValueError("a scatter's point is x, z on the floor")
        return v

    @field_validator("speed")
    @classmethod
    def _speeds(cls, v: list[float]) -> list[float]:
        if not (0.25 <= v[0] <= v[1] <= 4.0):
            raise ValueError("a scatter's speed is a range within 0.25–4")
        return v

    @model_validator(mode="after")
    def _area_or_path(self) -> "ScatterSpec":
        if self.heading == "path" and self.where != "path":
            raise ValueError("a scatter heads along a path only when it is placed along one")
        if self.what == "figures" and self.count > 200:
            raise ValueError("a scatter has at most 200 figures (500 things)")
        check_pieces(self.things)
        if any(o.kind not in ("prop", "mesh", "plane") or o.ground is not None for o in self.things):
            raise ValueError("a scatter takes blocks, 3D models and image planes")
        return self


class MotionBlock(BaseModel):
    """U5 (D157 G8; proto01_UI2 04 §3.2, 06 §2.4): a clip kept as a block on a figure's track — not baked into keys, so changing its
    path, loop count or speed re-flows it. The client evaluates it (retarget, foot lock, the path) into frames that play under the
    figure's key layer; `length` is the frames it last came to (the timeline draws it before it is evaluated again)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("blk"))
    source: BlockSource
    start: int = Field(0, ge=0)                     # the stage frame it begins on
    trim_in: float = Field(0.0, ge=0.0)             # seconds into the clip
    trim_out: float | None = Field(None, ge=0.0)    # seconds; None = the clip's end
    loops: int = Field(1, ge=0, le=30)              # 0 = as many as the figure's path needs (a walk loop along it)
    speed: float = Field(1.0, ge=0.25, le=4.0)
    blend_in: int = Field(6, ge=0, le=48)           # frames it eases in from what came before
    blend_out: int = Field(0, ge=0, le=48)
    in_place: bool = False
    foot_lock: bool = True
    ground: bool = True                             # D141: the planted foot on the floor
    follow_ground: bool = False                     # D286: on a shaped ground the feet go with it (off: level, as before)
    mirror: bool = False
    path: bool = False                              # walks the figure's floor path
    length: int = Field(0, ge=0)
    # S4 (D315, proto05/23 §2): without any of these a block plays as it always did
    parts: list[MotionPart] | None = None           # what it moves; None: everything
    row: int = Field(0, ge=0, lt=MOTION_ROWS_MAX)   # the lowest is 0; on a joint two blocks move the upper row wins
    lies: Literal["instead", "on_top"] = "instead"  # its joints replace what is below, or how far it goes is added to it
    strength: float = Field(1.0, ge=0.0, le=2.0)    # over 1 only on top
    hands: bool = False                             # a library clip's wrists and fingers too
    keys: list[dict[str, Any]] = Field(default_factory=list, max_length=4000)   # frames from its start: an own block's keys, or the corrections laid over a clip

    def over(self) -> bool:
        """Does it say anything a block before S4 could not?"""
        return bool(self.parts is not None or self.row or self.lies != "instead" or self.strength != 1.0 or self.hands or self.keys or self.source.kind == "own")


HEX = r"^#[0-9a-fA-F]{6}$"


class SketchStroke(BaseModel):
    """K5b (proto03 15, D212): one stroke as the mouse drew it — its points in the scene (world space, as Grease Pencil keeps them), laid on
    the plane facing the camera it was drawn through; its width in the pass's pixels; its colour."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    points: list[list[float]] = Field(min_length=2, max_length=4000)
    width: float = Field(3.0, ge=0.5, le=48.0)
    colour: str = Field("#e8a33d", pattern=HEX)

    @field_validator("points")
    @classmethod
    def _xyz(cls, v: list[list[float]]) -> list[list[float]]:
        if any(len(p) != 3 or not all(math.isfinite(x) for x in p) for p in v):
            raise ValueError("a stroke's points are x, y, z in the scene")
        return v


class SketchKey(BaseModel):
    """K5c: a layer's drawing from a frame on — it holds until the layer's next key (Grease Pencil's rule)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    frame: int = Field(0, ge=0)
    strokes: list[SketchStroke] = Field(default_factory=list, max_length=2000)


class SketchLayer(BaseModel):
    """K5b: a sketch layer of the scene — its name, colour and whether it shows; its keys in frame order."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(pattern=r"^[A-Za-z0-9_]{1,40}$")
    name: str = Field("Sketch", min_length=1, max_length=80)
    colour: str = Field("#e8a33d", pattern=HEX)
    shown: bool = True
    keys: list[SketchKey] = Field(default_factory=list, max_length=2000)

    @field_validator("keys")
    @classmethod
    def _order(cls, v: list[SketchKey]) -> list[SketchKey]:
        frames = [k.frame for k in v]
        if len(set(frames)) != len(frames):
            raise ValueError("a sketch layer has one key per frame")
        return sorted(v, key=lambda k: k.frame)


class RepeatSpec(BaseModel):
    """PW1 (D272, D269): live copies of one thing — `count` along a step (metres, on the thing's own axes: x across, y up, z depth, turned
    with it), `rows` of them a row step apart, each copy turned a further `turn` degrees; a seeded jitter of place and turn on top. The copies
    are the thing itself again (its model, its look), expanded by the client wherever the scene is read (repeat.ts); a change to the thing
    or to these settings shows in every copy. Every setting is the author's: nothing is baked."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    count: int = Field(3, ge=1, le=100)            # along the step, the thing itself the first
    step: list[float] = Field(default_factory=lambda: [1.0, 0.0, 0.0], min_length=3, max_length=3)
    rows: int = Field(1, ge=1, le=50)
    row_step: list[float] = Field(default_factory=lambda: [0.0, 0.0, 1.0], min_length=3, max_length=3)
    turn: float = Field(0.0, ge=-360.0, le=360.0)  # degrees more per copy along the row
    jitter: float = Field(0.0, ge=0.0, le=10.0)    # metres, across and in depth
    jitter_turn: float = Field(0.0, ge=0.0, le=180.0)
    seed: int = Field(1, ge=0, le=2_147_483_647)

    @field_validator("step", "row_step")
    @classmethod
    def _finite(cls, v: list[float]) -> list[float]:
        import math
        if not all(math.isfinite(c) and abs(c) <= 100.0 for c in v):
            raise ValueError("a repeat's step is x, y, z metres within ±100")
        return v

    @model_validator(mode="after")
    def _size(self) -> "RepeatSpec":
        if self.count * self.rows > 500:
            raise ValueError("a repeat makes at most 500 copies")
        return self


class ViewLayer(BaseModel):
    """K7a (proto03 17 §2.1, 03 §3.1): a part of the scene rendered apart — its objects alone (clay, depth, pose on grey) as one layer of a
    final, and out of Main's passes (Blender's exclusion). `shown` is the viewport's eye only: a hidden view layer still renders."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(pattern=r"^[A-Za-z0-9_]{1,40}$")
    name: str = Field("View layer", min_length=1, max_length=80)
    shown: bool = True


StageObject.model_rebuild()                        # K7b: `scatter` names ScatterSpec, defined after it


class StageLanes(BaseModel):
    """D247: the timeline's lanes as the author left them — lanes hidden (their keys still play), groups collapsed to one summary row, and
    empty lanes the author added (a thing's clips, skeleton or a property, before it has keys). Ids are the timeline's lane and group ids."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    hidden: list[str] = Field(default_factory=list, max_length=400)
    collapsed: list[str] = Field(default_factory=list, max_length=400)
    added: list[str] = Field(default_factory=list, max_length=400)

    @field_validator("hidden", "collapsed", "added")
    @classmethod
    def _ids(cls, v: list[str]) -> list[str]:
        if any(not x or len(x) > 160 for x in v):
            raise ValueError("a lane id is 1–160 characters")
        return list(dict.fromkeys(v))


class Taken(BaseModel):
    """D304 (4d): what one keyframe's clay gave the scene of its shot — as it was then, how it was laid over the rest (turned about the
    upright, in degrees, then moved), and which of its things is which here."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    keyframe: str
    arrangement: str
    revision: int = 0
    lined: Literal["same", "place", "people", "as_is"] = "as_is"
    turn: float = 0.0
    move: list[float] = Field(default_factory=lambda: [0.0, 0.0, 0.0], min_length=3, max_length=3)
    things: dict[str, str] = Field(default_factory=dict)


class FromKeyframes(BaseModel):
    """D304 (4d): the scene of a shot made out of the clay of its keyframes — how they are laid over each other (`auto`: by the place, else by
    the people in both, else as they are), how everything goes from one to the next, and whether somebody who is not in all of them is there
    throughout or only from the keyframe that has them until one that does not. `taken`: what each gave."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    line_up: Literal["auto", "place", "people", "as_is"] = Field("auto", description="Each keyframe's clay has a floor of its own. They are turned and moved until what is in both stands in one place.",
                                                                 json_schema_extra=p("laid over each other by", choices={
        "auto": ("what fits", "the place when it is in both, else the people who are in both, else as they are"), "place": ("the place", None), "people": ("the people in both", None), "as_is": ("nothing, as they are", None)}))
    ease: Literal["smooth", "ease", "linear", "hold"] = Field("smooth", description="How the camera and everybody go from one keyframe to the next. Each key can be changed later.", json_schema_extra=p("from one to the next", choices={
        "smooth": ("smooth", "through the keyframes without a stop"), "ease": ("eased", "slowly out of one and into the next"), "linear": ("straight", "at one speed"), "hold": ("held", "each stays until the next one, then it jumps")}))
    others: Literal["while", "throughout"] = Field("while", description="Somebody or something that not every keyframe has. A place, the ground, the sky and the lights are always there.", json_schema_extra=p("who is not in all of them", choices={
        "while": ("is there while a keyframe has them", None), "throughout": ("is there throughout", None)}))
    walls: Literal["open", "whole"] = Field("open", description="Laid into one place, the camera of a keyframe can stand outside its room, behind a wall. Left out, it looks into the room. The place has the same setting, for later.", json_schema_extra=p("walls seen from behind", choices={
        "open": ("are left out", None), "whole": ("are there", "grey on their outside")}))
    taken: list[Taken] = Field(default_factory=list, max_length=64)


class Stage(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = STAGE_SCHEMA_VERSION
    id: str
    name: str = "Stage"
    purpose: Purpose = "stage"                     # D142: a stage, a Cast version's bench, or the line-up (CW5) — the last two stay out of the pickers
    bound: StageBound | None = None                # D142: a bench's Cast version
    size: dict[str, int] = Field(default_factory=lambda: {"w": 1920, "h": 1080, "fps": 24})   # from the project format (D18)
    objects: list[StageObject] = Field(default_factory=list)
    cameras: list[StageCamera] = Field(default_factory=list)
    active_camera: str | None = None
    keyframes: dict[str, Any] = Field(default_factory=lambda: {"camera": {}, "objects": {}})  # ST4
    tracks: dict[str, list[MotionBlock]] = Field(default_factory=dict)                         # U5 (G8): each figure's clip blocks, by its object id
    range: StageRange = Field(default_factory=StageRange)
    length: int = Field(0, ge=0)                                                               # C3 (D181, Q4): the scene's length in frames — the timeline is 0 … length − 1 and the ranges lie inside; 0: a scene from before C3 (scene_length reads it)
    passes: list[dict[str, Any]] = Field(default_factory=list)                                 # ST3: {camera_id, revision, size, assets, keypoints, legend, rendered_at}
    ambient: float | None = Field(None, ge=0.0, le=5.0)                                        # D110 (PS4): the sky light's strength; None = 0.85 with lights, 1.1 without
    sketch: list[SketchLayer] = Field(default_factory=list, max_length=32)                     # K5b (proto03 15): the strokes drawn over the blocking, layer by layer, keyed
    view_layers: list[ViewLayer] = Field(default_factory=list, max_length=16)                  # K7a (proto03 17): the parts rendered apart; Main is not listed
    lanes: StageLanes = Field(default_factory=StageLanes)                                       # D247: the timeline's lanes — hidden, collapsed, added
    from_keyframes: FromKeyframes | None = None                                                # D304 (4d): the scene of a shot made from keyframes: what their clay gave
    group_id: str | None = None                                                                # ST3: the album page the passes and shots are placed on (server-set)
    revision: int = 0
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)

    @model_validator(mode="after")
    def _view_layers_named(self) -> "Stage":
        """K7a: one view layer per id, and an object names only a view layer the scene has (a layer removed takes its objects back to Main
        in the same edit)."""
        ids = [v.id for v in self.view_layers]
        if len(ids) != len(set(ids)):
            raise ValueError("two view layers share an id")
        bad = sorted({o.view_layer for o in self.objects if o.view_layer and o.view_layer not in ids})
        if bad:
            raise ValueError(f"objects name view layers the scene does not have: {', '.join(bad)}")
        return self


REFERENCE_HEIGHT_M = 1.75                         # CW4: the figure a prop's bench and the line-up stand beside it for scale


def place_view(v: Any) -> dict[str, Any] | None:
    """Where a place version is looked at from: the camera its set's picture was taken with (CW6), else — a place all round (D279) — the
    middle of its panorama at the eye height it stands by, looking ahead. None: neither."""
    ps = v.place_set
    if ps is not None and ps.sources:
        c = ps.sources[0].camera
        return {"pos": list(c.pos), "target": list(c.target), "roll": c.roll, "focal_mm": c.focal_mm, "sensor_mm": c.sensor_mm}
    pano = getattr(v, "pano", None)
    o = next((x for x in (getattr(v, "pieces", None) or []) if pano is not None and x.id == pano.piece_id), None)
    if o is None or o.floor_y is None:
        return None
    x, y, z = o.transform.pos
    eye = round(y - o.floor_y * o.transform.scale[1], 3)
    d = StageCamera(id="cam")
    return {"pos": [x, eye, z], "target": [x, eye, round(z - 1.0, 3)], "roll": 0.0, "focal_mm": d.focal_mm, "sensor_mm": d.sensor_mm}


def bench_objects(profile: Any, v: Any) -> tuple[list[StageObject], float]:
    """D142: what a bench holds — a character's figure bound to the version (its body, shell, mannequin), or a prop's model bound to it at its
    height with an unbound 1.75 m figure beside it; and the height to frame."""
    if profile.cls == "character":
        h = v.body.height_m if v.body else REFERENCE_HEIGHT_M
        fig = StageObject(id=new_id("fig"), kind="mannequin", name=profile.name, preset="adult", profile_id=profile.id, version=v.id, body=v.body,
                          detail=(v.body.figure if v.body else "female"), shadow_proxy=v.shell_asset_id, pose=Pose(preset="stand"), colour_id=1)
        return [fig], h
    if profile.cls == "prop":
        if not v.model_asset_id:
            raise ValueError("the prop has no 3D model yet — make or import it first, then its bench shows it at its height")
        h = float(v.height_m or 1.0)
        mesh = StageObject(id=new_id("mesh"), kind="mesh", name=profile.name, asset_id=v.model_asset_id, profile_id=profile.id, version=v.id,
                           height_m=h, colour_id=1)
        ref = StageObject(id=new_id("fig"), kind="mannequin", name="1.75 m for scale", preset="adult", detail="female", pose=Pose(preset="stand"),
                          transform=Transform(pos=[round(-0.6 - 0.25 * h, 3), 0.0, 0.0]), colour_id=2)
        return [mesh, ref], max(h, REFERENCE_HEIGHT_M)
    ps, pieces = v.place_set, list(getattr(v, "pieces", None) or [])
    if ps is None and not pieces:
        raise ValueError("the place has no set yet — Build the set ▶ on its page in World, or make it of pieces in Clay")
    built = StageObject(id=new_id("set"), kind="set", name=profile.name, preset="built", locked=True, profile_id=profile.id, version=v.id,
                        place_set=ps.model_copy(deep=True) if ps is not None else None, pieces=[x.model_copy(deep=True) for x in pieces], colour_id=1)
    at = [0.0, 0.0, 0.0]
    view = place_view(v)
    if view is not None:                                                                              # CW6: a figure 2.5 m ahead of the picture's camera, on the floor
        pos, target = view["pos"], view["target"]
        fx, fz = target[0] - pos[0], target[2] - pos[2]
        n = math.hypot(fx, fz) or 1.0
        at = [round(pos[0] + 2.5 * fx / n, 3), 0.0, round(pos[2] + 2.5 * fz / n, 3)]
    ref = StageObject(id=new_id("fig"), kind="mannequin", name="1.75 m for scale", preset="adult", detail="female", pose=Pose(preset="stand"),
                      transform=Transform(pos=at), colour_id=2)
    return [built, ref], REFERENCE_HEIGHT_M


def migrate(raw: dict[str, Any]) -> dict[str, Any]:
    """Read a stored document at the current schema. 1 → 2 (D108): each room or street set gives its blocks to the stage as `block` props
    where they stood (the set's position, yaw and scale applied; Stage's transforms are world ones), so an old shot keeps its look.
    2 → 3 (CS1, S3): each figure's body reads as the adult dummy's (body.rebase_body), every point where it was; (U18) a figure without a
    Detailed mannequin gets the ♀ one."""
    v = int(raw.get("schema_version", 1))
    if v >= STAGE_SCHEMA_VERSION:
        return raw
    if v < 2:
        raw = _migrate_sets(raw)
    if v < 3:
        from .body import rebase_body

        def figure(o: dict[str, Any]) -> dict[str, Any]:
            if isinstance(o.get("body"), dict):
                o = {**o, "body": rebase_body(o["body"])}
            if o.get("kind") == "mannequin" and not o.get("detail"):
                o = {**o, "detail": "female"}                      # U18: the Simple dummy retired — every figure the Detailed mannequin
            return o
        raw = {**raw, "objects": [figure(o) if isinstance(o, dict) else o for o in (raw.get("objects") or [])]}
    if v < 5:                                                      # 4 → 5 (RS8): the retired kinds as blocks (retired_presets)
        from .retired_presets import retire
        objs, keys, _notes = retire(list(raw.get("objects") or []), raw.get("keyframes"))
        raw = {**raw, "objects": objs, "keyframes": keys}
    return {**raw, "schema_version": STAGE_SCHEMA_VERSION}         # 3 → 4 (U5): no blocks yet; the baked keys are the key layers


def _migrate_sets(raw: dict[str, Any]) -> dict[str, Any]:
    """1 → 2 (D108): the set blocks as props."""
    objs = list(raw.get("objects") or [])
    used = {int(o.get("colour_id", 0)) for o in objs}
    ids = {o.get("id") for o in objs}
    for o in list(objs):
        if o.get("kind") != "set" or o.get("preset") not in SET_BLOCKS_V1:
            continue
        tf = o.get("transform") or {}
        pos, rot, scl = tf.get("pos", [0, 0, 0]), tf.get("rot", [0, 0, 0]), tf.get("scale", [1, 1, 1])
        yaw = math.radians(float(rot[1]))
        for n, (size, foot) in enumerate(SET_BLOCKS_V1[o["preset"]], 1):
            x, y, z = foot[0] * scl[0], foot[1] * scl[1], foot[2] * scl[2]
            wx, wz = x * math.cos(yaw) + z * math.sin(yaw), -x * math.sin(yaw) + z * math.cos(yaw)
            colour = next(c for c in range(1, 256) if c not in used)
            used.add(colour)
            bid = f"prop_{o['id']}_{n}"
            while bid in ids:
                bid += "_"
            ids.add(bid)
            objs.append({"id": bid, "kind": "prop", "name": f"{o.get('name') or 'Set'} block {n}", "preset": "block",
                         "transform": {"pos": [pos[0] + wx, pos[1] + y, pos[2] + wz], "rot": [0.0, float(rot[1]), 0.0],
                                       "scale": [size[0] * scl[0], size[1] * scl[1], size[2] * scl[2]]},
                         "locked": bool(o.get("locked", False)), "visible": bool(o.get("visible", True)), "colour_id": colour})
    return {**raw, "objects": objs, "schema_version": 2}


def scene_length(st: Stage) -> int:
    """C3 (Q4): the scene's length in frames — as set, or for a scene from before C3 the larger of its range and the default (F37: a
    length set never grows by itself; one never set reads as what the scene already spans)."""
    fps = max(1, int(st.size.get("fps", 24)))
    return st.length or max(st.range.end + 1, SCENE_SECONDS_DEFAULT * fps)


def part_keys(keyframes: dict[str, Any]) -> bool:
    """D315 (proto05/19 §3): is there a key that holds only a part of what it is on — some joints, the place? ValueError: one that says it wrongly."""
    found = False
    for keys in (keyframes.get("objects") or {}).values():
        for k in keys or []:
            held = k.get("holds") if isinstance(k, dict) else None
            if held is None:
                continue
            if not isinstance(held, list) or not all(isinstance(h, str) for h in held):
                raise ValueError(f"the key at frame {k.get('frame')}: what it holds is a list of names")
            found = True
    return found


def motion_rows(tracks: dict[str, list[MotionBlock]]) -> bool:
    """D315 (proto05/23 §2): is there a block that moves only a part, lies over another or has keys of its own?"""
    return any(b.over() for blocks in tracks.values() for b in blocks)


def check_block(b: MotionBlock) -> None:
    """What a block of S4 may say: some part, at most full strength unless it lies on top, and keys with a frame each, in order, inside it."""
    if b.parts is not None and (not b.parts or len(set(b.parts)) != len(b.parts)):
        raise ValueError(f"block {b.id}: what it moves is one or more parts, each once")
    if b.strength > 1 and b.lies != "on_top":
        raise ValueError(f"block {b.id}: more than its full strength only lies on top of what is below")
    if b.source.kind == "own" and b.length < 1:
        raise ValueError(f"block {b.id}: a block with keys of its own is at least one frame long")
    frames = [k.get("frame") for k in b.keys]
    if any(not isinstance(f, int) or isinstance(f, bool) or f < 0 for f in frames) or any(b2 <= a for a, b2 in zip(frames, frames[1:])):
        raise ValueError(f"block {b.id}: its keys have a frame each, counted from its start, one after another")
    if b.source.kind == "own" and frames and frames[-1] >= b.length:
        raise ValueError(f"block {b.id}: a key lies after its end")
    part_keys({"objects": {b.id: b.keys}})


def check(st: Stage) -> None:
    """The invariants a saved document keeps: unique ids, parents that exist and never cycle, the active camera present, a 36 mm
    sensor is the default but any positive one is allowed, focal lengths in the lens range; C3 (Q4): the length within the cap and the
    range inside it."""
    fps = max(1, int(st.size.get("fps", 24)))
    if st.length > SCENE_SECONDS_MAX * fps:
        raise ValueError(f"a scene is at most {SCENE_SECONDS_MAX} s long ({SCENE_SECONDS_MAX * fps} frames at {fps} fps)")
    if st.length and st.range.end >= st.length:
        raise ValueError(f"the range runs to frame {st.range.end} but the scene is {st.length} frames long — lengthen the scene first (F37: its length never grows by itself)")
    if st.purpose == "keyframe" and (any(st.tracks.values()) or any(any(rows.values()) for rows in st.keyframes.values() if isinstance(rows, dict))):
        raise ValueError("a keyframe's arrangement does not move")           # D300: movement is the Shot room's
    part_keys(st.keyframes)
    for o in st.objects:
        if o.kind == "set" and o.preset == "built" and o.place_set is None and not (o.pieces or o.pieces_out or o.profile_id):
            raise ValueError(f"object {o.id}: a built set needs its place_set (CW6), or its pieces (D275)")
    ids = [o.id for o in st.objects]
    if len(set(ids)) != len(ids):
        raise ValueError("object ids must be unique")
    by = {o.id: o for o in st.objects}
    for oid, blocks in st.tracks.items():                              # U5 (G8): a track belongs to a figure on the stage
        if oid not in by or by[oid].kind != "mannequin":
            raise ValueError(f"a track of clip blocks belongs to a figure on the stage ({oid} is not one)")
        if len({b.id for b in blocks}) != len(blocks):
            raise ValueError(f"the blocks of {by[oid].name}'s track have unique ids")
        for b in blocks:
            if b.trim_out is not None and b.trim_out <= b.trim_in:
                raise ValueError(f"block {b.id}: it ends after it starts in its clip")
            check_block(b)
    for o in st.objects:
        seen = {o.id}
        p = o.parent
        while p:
            if p not in by:
                raise ValueError(f"object {o.id}: parent {p} is not in the stage")
            if p in seen:
                raise ValueError(f"object {o.id}: parents form a cycle")
            seen.add(p)
            p = by[p].parent
        if len(o.transform.pos) != 3 or len(o.transform.rot) != 3 or len(o.transform.scale) != 3:
            raise ValueError(f"object {o.id}: a transform has three components each")
        if o.light is not None and (o.kind != "light" or len(o.light.target) != 3):
            raise ValueError(f"object {o.id}: light settings belong to a light, aimed at an [x, y, z] point")   # D110 (PS4)
        if o.parent_joint is not None and (o.parent is None or by[o.parent].kind != "mannequin" or o.kind not in ("mesh", "prop", "plane")):
            raise ValueError(f"object {o.id}: a held thing is a prop (a 3D model, a stand-in or an image plane) in a figure's hand")   # D129 (HP1)
        if o.profile_id is not None and not (o.kind in ("mannequin", "mesh") or (o.kind == "set" and o.preset == "built")):
            raise ValueError(f"object {o.id}: only a figure (to a character), a 3D model (to a prop) or a built set (to a place) is bound")   # D93 (C8), D110 (PS3), CW6
    cids = [c.id for c in st.cameras]
    if len(set(cids)) != len(cids):
        raise ValueError("camera ids must be unique")
    if st.active_camera is not None and st.active_camera not in cids:
        raise ValueError(f"active camera {st.active_camera} is not in the stage")
    for c in st.cameras:
        if not (4.0 <= c.focal_mm <= 1200.0) or c.sensor_mm <= 0:
            raise ValueError(f"camera {c.id}: focal {c.focal_mm} mm on a {c.sensor_mm} mm sensor is out of range")
    if st.size.get("w", 0) <= 0 or st.size.get("h", 0) <= 0 or st.size.get("fps", 0) <= 0:
        raise ValueError("size needs positive w, h and fps")
    from .retired_presets import retired
    for o in st.objects:                                               # RS8 (G1): read as blocks (migrate), never written again
        if retired({"kind": o.kind, "preset": o.preset}):
            raise ValueError(f"object {o.id}: the {o.preset or 'empty'} {'stand-in' if o.kind == 'prop' else 'set'} is retired (RS8) — use a block")


_REVISIONS: dict[str, tuple[tuple[int, int], int]] = {}


class StageStore:
    def __init__(self, ws: Workspace) -> None:
        self.ws = ws
        self.dir = ws.stages_dir
        self.dir.mkdir(parents=True, exist_ok=True)

    def path(self, st_id: str) -> Path:
        return self.dir / f"{plain_name(st_id)}.json"

    def default_size(self) -> dict[str, int]:
        """RS0b (proto02 PG26): the size and rate a stage is made at when none is asked — the project's format (D18), as Clay's *New stage…*
        always took it; a stage made by *New shot*, a re-scene, a bench or the line-up got 1920×1080 at 24 written here whatever the project.
        A workspace without a project record (a bench in a test) keeps that fallback."""
        try:
            fmt = self.ws.load().format
        except Exception:  # noqa: BLE001 — no project record: the format's own defaults
            return {"w": 1920, "h": 1080, "fps": 24}
        return {"w": fmt.width, "h": fmt.height, "fps": fmt.fps}

    def get(self, st_id: str) -> Stage | None:
        p = self.path(st_id)
        return Stage.model_validate(migrate(read_json(p))) if p.is_file() else None

    def list(self) -> list[Stage]:
        out = [Stage.model_validate(migrate(read_json(p))) for p in self.dir.glob("stg_*.json")]
        return sorted(out, key=lambda t: t.updated_at, reverse=True)

    def save(self, st: Stage) -> None:
        st.schema_version = MOTION_ROWS_VERSION if motion_rows(st.tracks) else PART_KEYS_VERSION if part_keys(st.keyframes) else STAGE_SCHEMA_VERSION
        atomic_write_json(self.path(st.id), st.model_dump())

    def revision(self, st_id: str) -> int | None:
        """D304: where a scene stands, read from its file only when the file changed."""
        p = self.path(st_id)
        try:
            at = p.stat()
        except OSError:
            return None
        key, mark = str(p), (at.st_mtime_ns, at.st_size)
        had = _REVISIONS.get(key)
        if had is None or had[0] != mark:
            had = _REVISIONS[key] = (mark, int(read_json(p).get("revision", 0)))
        return had[1]

    def lock(self, st_id: str) -> threading.RLock:
        """Review K50: the stage's lock — held across a read-modify-write of its document."""
        return _lock_for(self.path(st_id))

    def _kind_lock(self, kind: str) -> threading.RLock:
        """Review K50 / K91: the lock of a one-of-a-kind stage (found by a search, then made or remade): a bench, the line-up, the
        animation bench — two requests at once find the same one, never make two."""
        return _lock_for(self.dir / f"#{kind}")

    def bench(self, profile: Any, version_id: str, size: dict[str, int] | None = None) -> tuple[Stage, bool]:
        """D142: a Cast version's bench — made once and kept (the author's camera and light stay): a character's figure bound to it, or a
        prop's model at its height with a 1.75 m figure beside it for scale. (stage, made now). Review K91: the search and the making under
        one lock (two opens at once make one bench)."""
        with self._kind_lock("bench"):
            return self._bench(profile, version_id, size)

    def _bench(self, profile: Any, version_id: str, size: dict[str, int] | None) -> tuple[Stage, bool]:
        for st in self.list():
            if st.purpose == "bench" and st.bound is not None and st.bound.profile_id == profile.id and st.bound.version == version_id:
                return self._picture_camera(st, profile, version_id)
        v = profile.version(version_id)
        objects, h = bench_objects(profile, v)
        d = max(1.2, h * 2.0)
        cam = StageCamera(id=new_id("cam"), name="Bench camera", pos=[round(d * 0.3, 3), round(h * 0.6, 3), round(d, 3)], target=[0.0, round(h * 0.5, 3), 0.0])
        if profile.cls == "place" and (view := place_view(v)) is not None:   # CW6: the set seen from where its picture was taken; D279: a place all round from its middle
            cam = StageCamera(id=new_id("cam"), name="The picture's camera", **view)
        st = Stage(id=new_id("stg"), name=f"Bench · {profile.name} {v.id}", purpose="bench", bound=StageBound(profile_id=profile.id, version=v.id),
                   size=size or self.default_size(), objects=objects, cameras=[cam], active_camera=cam.id)
        check(st)
        self.save(st)
        return st, True

    def _picture_camera(self, st: Stage, profile: Any, version_id: str) -> tuple[Stage, bool]:
        """D270: a place's bench is its Set tab's 3D view — it looks through the set picture's camera as the set has it now (built again,
        refitted, or a picture found after a starter was laid), not as it was when the bench was made; the author's other cameras stay.
        (stage, changed)."""
        if profile.cls != "place":
            return st, False
        v = profile.version(version_id)
        want = place_view(v)
        if want is None:
            return st, False
        with self.lock(st.id):                                                 # read again and written as one change: a save of the open bench at the same
            st = self.get(st.id) or st                                         # moment put the old camera back over this one (found 2026-12-27)
            cams = list(st.cameras)
            at = next((i for i, x in enumerate(cams) if x.name == "The picture's camera"), None)
            if at is not None:
                cur = cams[at]
                if all(getattr(cur, k) == want[k] for k in want):
                    return st, False
                cams[at] = cur.model_copy(update=want)
                st = st.model_copy(update={"cameras": cams, "revision": st.revision + 1})
            else:
                cam = StageCamera(id=new_id("cam"), name="The picture's camera", **want)
                st = st.model_copy(update={"cameras": [cam, *cams], "active_camera": cam.id, "revision": st.revision + 1})
            check(st)
            self.save(st)
            return self.get(st.id) or st, True

    def scene_stage(self, name: str, place: Any = None, size: dict[str, int] | None = None) -> Stage:
        """U2 (D157, G12): a new scene's stage — the World place's built set (its current version's) seen from the camera its picture was
        taken from (CW6), else an empty stage with one camera at eye level."""
        v = place.version(place.current) if place is not None else None
        if v is None or (v.place_set is None and not v.pieces):
            return self.create(name)
        objects, _ = bench_objects(place, v)
        objects = [o for o in objects if o.kind == "set"]                     # W35: the bench's 1.75 m figure is for the bench, not a shot's cast
        cam = StageCamera(id=new_id("cam"), name="Camera 1", **(place_view(v) or {}))
        size = size or self.default_size()
        length = self.new_length(size)                                        # C3 (Q4): the project's default length
        st = Stage(id=new_id("stg"), name=name.strip() or "Stage", size=size, objects=objects, cameras=[cam], active_camera=cam.id, length=length, range=StageRange(start=0, end=length - 1))
        check(st)
        self.save(st)
        return st

    def lineup(self, entries: list[dict[str, Any]], size: dict[str, int] | None = None) -> Stage:
        """CW5 (02 §7): the line-up — the characters and props picked side by side on a neutral floor before a wall with 0.5 m marks,
        one camera framing them; the project's one line-up stage, made again each time (*Send to a stage ▸* keeps what should stay).
        `entries`: {name, kind: figure|mesh, profile_id?, version?, body?, shell?, asset_id?, height_m?} in order, left to right."""
        objects: list[StageObject] = []
        x, tallest, gap = 0.0, REFERENCE_HEIGHT_M, 0.35
        widths = []
        for e in entries:
            if e["kind"] == "figure":
                body = e.get("body")
                h = float((body or {}).get("height_m") or REFERENCE_HEIGHT_M) if isinstance(body, dict) else (body.height_m if body else REFERENCE_HEIGHT_M)
                widths.append(0.55 * h / REFERENCE_HEIGHT_M + gap)
            else:
                h = float(e.get("height_m") or 1.0)
                widths.append(max(0.5, 0.7 * h) + gap)
            tallest = max(tallest, h)
        total = sum(widths)
        x = -total / 2
        for k, (e, w) in enumerate(zip(entries, widths)):
            at = Transform(pos=[round(x + w / 2, 3), 0.0, 0.0])
            x += w
            if e["kind"] == "figure":
                body = e.get("body")
                fig = body if body is None or isinstance(body, Body) else Body.model_validate(body)
                objects.append(StageObject(id=new_id("fig"), kind="mannequin", name=e["name"], preset="adult", profile_id=e.get("profile_id"),
                                           version=e.get("version"), body=fig, detail=(fig.figure if fig else "female"), shadow_proxy=e.get("shell"),
                                           pose=Pose(preset="stand"), transform=at, colour_id=(k % 12) + 1))
            else:
                objects.append(StageObject(id=new_id("mesh"), kind="mesh", name=e["name"], asset_id=e["asset_id"], profile_id=e.get("profile_id"),
                                           version=e.get("version"), height_m=float(e.get("height_m") or 1.0), transform=at, colour_id=(k % 12) + 1))
        wall = StageObject(id=new_id("set"), kind="set", name="Line-up (0.5 m marks)", preset="lineup", locked=True,
                           transform=Transform(scale=[round(max(0.35, (total + 1.5) / 8.0), 3), 1.0, 1.0]))   # the wall as wide as the row (8 m at 1)
        d = max(2.5, total * 0.95, tallest * 2.0)
        cam = StageCamera(id=new_id("cam"), name="Line-up camera", pos=[0.0, round(tallest * 0.6, 3), round(d, 3)], target=[0.0, round(tallest * 0.5, 3), 0.0])
        with self._kind_lock("lineup"):                                     # review K50: found and remade as one change
            cur = next((s for s in self.list() if s.purpose == "lineup"), None)
            st = Stage(id=cur.id if cur else new_id("stg"), name="Line-up", purpose="lineup", size=size or self.default_size(),
                       objects=[wall, *objects], cameras=[cam], active_camera=cam.id, revision=(cur.revision + 1) if cur else 0,
                       created_at=cur.created_at if cur else utc_now())
            check(st)
            with self.lock(st.id):
                self.save(st)
            return st

    def animation_bench(self, name: str, frames: int, size: dict[str, int] | None = None) -> Stage:
        """D182 (C2b): the animation bench — the project's one stage of purpose `animation`, made again each time: a figure standing at
        the origin, facing +Z, one camera framing it from the front and a little to the side, the range the animation's frames."""
        with self._kind_lock("animation"):                                  # review K50: found and remade as one change
            cur = next((s for s in self.list() if s.purpose == "animation"), None)
            fig = StageObject(id=new_id("fig"), kind="mannequin", name="Figure", preset="adult", detail="female", pose=Pose(preset="stand"), colour_id=1)
            cam = StageCamera(id=new_id("cam"), name="Bench camera", pos=[1.4, 1.2, 3.6], target=[0.0, 0.9, 0.0])
            st = Stage(id=cur.id if cur else new_id("stg"), name=f"Animation · {name.strip() or 'Animation'}"[:120], purpose="animation",
                       size=size or self.default_size(), objects=[fig], cameras=[cam], active_camera=cam.id,
                       range=StageRange(start=0, end=max(1, frames - 1)), revision=(cur.revision + 1) if cur else 0)
            check(st)
            with self.lock(st.id):
                self.save(st)
            return st

    def new_length(self, size: dict[str, int], seconds: float | None = None) -> int:
        """C3 (Q4): a new scene's length in frames — `seconds`, else the project's default (project.json's scene_seconds)."""
        if seconds is None:
            try:
                seconds = self.ws.load().scene_seconds
            except Exception:  # noqa: BLE001 — a workspace without a project record (a bench in a test): the default
                seconds = SCENE_SECONDS_DEFAULT
        return max(2, round(float(seconds) * max(1, int(size.get("fps", 24)))))

    def create(self, name: str = "Stage", size: dict[str, int] | None = None, seconds: float | None = None) -> Stage:
        """A new stage with one camera (35 mm, eye level) looking at the origin — a shot is always framed by something. C3 (Q4): its length
        is `seconds`, else the project's default; the range is the whole scene."""
        cam = StageCamera(id=new_id("cam"), name="Camera 1")
        size = size or self.default_size()
        length = self.new_length(size, seconds)
        st = Stage(id=new_id("stg"), name=name.strip() or "Stage", size=size, cameras=[cam], active_camera=cam.id, length=length, range=StageRange(start=0, end=length - 1))
        self.save(st)
        return st

    def put(self, st_id: str, data: dict[str, Any]) -> Stage:
        """Replace the document from a client body based on `revision` (409 when stale); id, schema and timestamps are the server's.
        Review K50: checked and written under the stage's lock."""
        with self.lock(st_id):
            cur = self.get(st_id)
            if cur is None:
                raise KeyError(st_id)
            base = data.get("revision")
            if base is not None and int(base) != cur.revision:
                raise StaleStage(f"the stage is at revision {cur.revision}, the change is based on {base} — reload it first")
            keep = ("name", "size", "objects", "cameras", "active_camera", "keyframes", "tracks", "range", "length", "passes", "ambient", "sketch", "view_layers", "lanes", "from_keyframes")   # K5b: the sketch; K7a; D247: the lanes
            merged = {**cur.model_dump(), **{k: v for k, v in data.items() if k in keep}, "id": st_id, "schema_version": STAGE_SCHEMA_VERSION,
                      "revision": cur.revision + 1, "created_at": cur.created_at, "updated_at": utc_now()}
            alive = {o.get("id") for o in merged.get("objects") or [] if isinstance(o, dict)}
            merged["tracks"] = {k: v for k, v in (merged.get("tracks") or {}).items() if k in alive}   # U5: a figure removed takes its track
            held = {o.id: o.things_document_id for o in cur.objects if o.things_document_id}
            for o in merged.get("objects") or []:                          # review K91: a picture set's own document is the server's pointer,
                if isinstance(o, dict) and not o.get("things_document_id") and held.get(o.get("id")):   # written without a new revision (set_things.
                    o["things_document_id"] = held[o["id"]]                # ensure_document): a client that never saw it keeps it
            st = Stage.model_validate(merged)
            check(st)
            self.save(st)
            return st

    def add_image_set(self, st_id: str, asset_id: str, plate_id: str, lens_deg: float | None, floor_y: float | None, relief_path: Path | None = None) -> Stage:
        """SC3 (D120): the relief as a locked set standing on the floor (raised by the floor's depth under the picture's camera) and the
        picture's camera at that height looking down −Z with the lens, made the active one — the shot the picture already is."""
        from .relief import DEFAULT_LENS_DEG, focal_mm_for
        if not self.path(st_id).is_file():
            raise KeyError(st_id)
        lens = float(lens_deg) if lens_deg else DEFAULT_LENS_DEG
        floor = float(floor_y) if floor_y is not None and -4.0 <= floor_y <= -0.05 else -1.0
        frame = _frame(relief_path, round(floor, 3))                       # review K50: the relief read first, outside the lock
        with self.lock(st_id):
            st = self.get(st_id)
            if st is None:
                raise KeyError(st_id)
            n = sum(1 for o in st.objects if o.kind == "set" and o.preset == "image") + 1
            suffix = f" {n}" if n > 1 else ""
            cam = StageCamera(id=new_id("cam"), name=f"Picture camera{suffix}", pos=[0.0, round(-floor, 3), 0.0], target=[0.0, round(-floor, 3), -1.0],
                              focal_mm=focal_mm_for(lens), sensor_mm=36.0)
            obj = StageObject(id=new_id("set"), kind="set", name=f"Picture set{suffix}", preset="image", asset_id=asset_id, plate_asset_id=plate_id,
                              lens_deg=round(lens, 2), floor_y=round(floor, 3), plate_camera_id=cam.id, locked=True, colour_id=(len(st.objects) % 12) + 1)
            _level(obj, cam, relief_path, frame)
            st.objects.append(obj)
            st.cameras.append(cam)
            st.active_camera = cam.id
            st.revision += 1
            st.updated_at = utc_now()
            check(st)
            self.save(st)
            return st

    def replace_image_set(self, st_id: str, set_id: str, asset_id: str, lens_deg: float | None, floor_y: float | None, plate_id: str | None = None,
                          relief_path: Path | None = None) -> Stage:
        """SC3b (D120): a picture set rebuilt in place — a corrected lens gives a new relief: the set takes it, its lens and its floor, and its
        picture camera goes back to where the picture was taken (the floor's height, looking down −Z, the new lens). The old relief stays in
        the Catalogue. KeyError for a missing stage or set; ValueError for an object that is not a picture set."""
        def floor_of(o: StageObject) -> float:
            return float(floor_y) if floor_y is not None and -4.0 <= floor_y <= -0.05 else (o.floor_y if o.floor_y is not None else -1.0)
        _, was = self.picture_set(st_id, set_id)
        floor = floor_of(was)
        frame = _frame(relief_path, round(floor, 3))                       # review K50: the relief read first, outside the lock …
        with self.lock(st_id):
            st, obj = self.picture_set(st_id, set_id)                      # … the set as it is now
            if floor_of(obj) != floor:                                     # its floor moved meanwhile (rare): read again for it
                floor = floor_of(obj)
                frame = _frame(relief_path, round(floor, 3))
            return self._replace_image_set(st, obj, asset_id, lens_deg, floor, plate_id, relief_path, frame)

    def _replace_image_set(self, st: Stage, obj: StageObject, asset_id: str, lens_deg: float | None, floor: float, plate_id: str | None,
                           relief_path: Path | None, frame: tuple[dict | None, float | None]) -> Stage:
        from .relief import DEFAULT_LENS_DEG, focal_mm_for
        lens = float(lens_deg) if lens_deg else (obj.lens_deg or DEFAULT_LENS_DEG)
        obj.asset_id, obj.lens_deg, obj.floor_y = asset_id, round(lens, 2), round(floor, 3)
        if plate_id:                                                                # D123 (SC3c-3): rebuilt from the clean plate — the set's picture now
            obj.plate_asset_id = plate_id
        else:                                                                       # D123: the same picture at a corrected lens — the things not made yet
            for t in obj.things:                                                    # are stood on the new relief (the clean plate's has no things in it)
                if not t.mesh_asset_id:
                    t.relief_asset_id, t.floor_y = asset_id, obj.floor_y
        cam = next((c for c in st.cameras if c.id == obj.plate_camera_id), None)
        if cam is not None:
            cam.pos, cam.target, cam.focal_mm, cam.roll = [0.0, round(-floor, 3), 0.0], [0.0, round(-floor, 3), -1.0], focal_mm_for(lens), 0.0
        _level(obj, cam, relief_path, frame)
        st.revision += 1
        st.updated_at = utc_now()
        check(st)
        self.save(st)
        return st

    def picture_set(self, st_id: str, set_id: str) -> tuple[Stage, StageObject]:
        """D123: a stage and one of its picture sets — KeyError for a missing stage or set, ValueError for an object that is not one."""
        st = self.get(st_id)
        if st is None:
            raise KeyError(st_id)
        obj = next((o for o in st.objects if o.id == set_id), None)
        if obj is None:
            raise KeyError(set_id)
        if obj.kind != "set" or obj.preset != "image":
            raise ValueError(f"{set_id} is not a picture set")
        return st, obj

    def edit_picture_set(self, st_id: str, set_id: str, fn: Any, bump: bool = True) -> Stage:
        """D123: a server-side change to a picture set (`fn(stage, set)`), saved at a new revision (the client reloads). Review K50: under
        the stage's lock — `fn` does no slow work (read what it needs first). Review K91: `bump` False writes a server pointer the client
        never sends back (the set's own document) at the same revision — its next autosave is no 409, and `put` keeps the pointer."""
        with self.lock(st_id):
            st, obj = self.picture_set(st_id, set_id)
            fn(st, obj)
            if bump:
                st.revision += 1
                st.updated_at = utc_now()
            check(st)
            self.save(st)
            return st

    def set_passes(self, st_id: str, entry: dict[str, Any], group_id: str | None) -> Stage:
        """ST3: record the passes rendered for one camera (replacing that camera's earlier entry) and the stage's album page; a server-side
        change, so the revision moves — the client takes the returned document. Review K50: under the stage's lock."""
        with self.lock(st_id):
            cur = self.get(st_id)
            if cur is None:
                raise KeyError(st_id)
            passes = [p for p in cur.passes if p.get("camera_id") != entry.get("camera_id")] + [entry]
            st = cur.model_copy(update={"passes": passes, "group_id": group_id or cur.group_id, "revision": cur.revision + 1, "updated_at": utc_now()})
            self.save(st)
            return st

    def set_guide(self, st_id: str, camera_id: str, kind: str, guide: dict[str, Any], group_id: str | None) -> Stage:
        """ST4: record a camera's rendered pass sequence under its passes entry (`guides[kind]`), making the entry when the stills were
        never rendered; the revision moves like set_passes. Review K50: under the stage's lock."""
        with self.lock(st_id):
            cur = self.get(st_id)
            if cur is None:
                raise KeyError(st_id)
            passes = [dict(p) for p in cur.passes]
            entry = next((p for p in passes if p.get("camera_id") == camera_id), None)
            if entry is None:
                entry = {"camera_id": camera_id, "revision": guide.get("revision", cur.revision), "size": guide.get("size"), "assets": {}, "keypoints": [], "legend": {}}
                passes.append(entry)
            entry.setdefault("guides", {})[kind] = guide
            st = cur.model_copy(update={"passes": passes, "group_id": group_id or cur.group_id, "revision": cur.revision + 1, "updated_at": utc_now()})
            self.save(st)
            return st

    def set_sketch_keys(self, st_id: str, camera_id: str, layer: str, renders: dict[int, dict[str, Any]], group_id: str | None) -> Stage:
        """D250 (KY4b): a sketch layer's keys as drawn through a camera — each frame's picture and the hash of the strokes it was drawn from
        (`sketch_strokes`), kept under the camera's passes entry (`sketch_keys[layer][frame]`); a frame drawn again replaces its own."""
        with self.lock(st_id):
            cur = self.get(st_id)
            if cur is None:
                raise KeyError(st_id)
            passes = [dict(p) for p in cur.passes]
            entry = next((p for p in passes if p.get("camera_id") == camera_id), None)
            if entry is None:
                entry = {"camera_id": camera_id, "revision": cur.revision, "size": None, "assets": {}, "keypoints": [], "legend": {}}
                passes.append(entry)
            sk = {k: dict(v) for k, v in (entry.get("sketch_keys") or {}).items()}
            sk[layer] = {**sk.get(layer, {}), **{str(f): r for f, r in renders.items()}}
            entry["sketch_keys"] = sk
            st = cur.model_copy(update={"passes": passes, "group_id": group_id or cur.group_id, "revision": cur.revision + 1, "updated_at": utc_now()})
            self.save(st)
            return st

    def delete(self, st_id: str) -> bool:
        p = self.path(st_id)
        with self.lock(st_id):
            if not p.is_file():
                return False
            unlink(p, missing_ok=True)
            return True


def sketch_strokes(stage: Stage, layer: str, frame: int) -> str | None:
    """D250 (KY4b): a sketch key's strokes as a hash (the drawing it shows; None: no key at that frame) — what a drawn picture of it was made from."""
    import hashlib
    import json
    lay = next((x for x in stage.sketch if x.id == layer), None)
    key = next((k for k in (lay.keys if lay else []) if k.frame == frame), None)
    if key is None:
        return None
    return hashlib.sha256(json.dumps([s.model_dump() for s in key.strokes], sort_keys=True).encode("utf-8")).hexdigest()[:16]


def encode_guide(frames: list[Path], out: Path, fps: int) -> None:
    """ST4: the per-frame PNGs as one near-lossless h264 (crf 10, yuv420p — the E11 guide encoding); odd sizes lose a row / column."""
    import av
    import numpy as np
    from PIL import Image

    out.parent.mkdir(parents=True, exist_ok=True)
    tmp = out.with_suffix(".tmp.mp4")
    with Image.open(frames[0]) as im:
        w, h = im.size
    w, h = w - w % 2, h - h % 2
    with av.open(str(tmp), "w", format="mp4", options={"movflags": "+faststart"}) as container:
        stream = container.add_stream("libx264", rate=fps)
        stream.width, stream.height, stream.pix_fmt = w, h, "yuv420p"
        stream.options = {"crf": "10", "preset": "veryfast", "g": "24"}
        for i, f in enumerate(frames):
            with Image.open(f) as im:
                arr = np.ascontiguousarray(np.asarray(im.convert("RGB"))[:h, :w])
            vf = av.VideoFrame.from_ndarray(arr, format="rgb24")
            vf.pts = i
            for pkt in stream.encode(vf):
                container.mux(pkt)
        for pkt in stream.encode():
            container.mux(pkt)
    tmp.replace(out)
