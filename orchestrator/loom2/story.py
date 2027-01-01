"""Story (17, D85): the workspace's records under `story/`.

SY0 — the world (L1: logline, synopsis, styles, the spine's beats, the Flow's variables) and the style a generation carries.
SY1 — profiles (L2: a character, place or prop with versions; a version's reference set *is* an album group, its candidates another),
      the coverage vocabulary and presets that `Expand` plans into one T2I job per cell, and the profile mentions behind `@name`.
SY2 — shots (L3: a shot with versions; a version points at a stage camera and / or a clip, records its takes and owns one finalized clip —
      the gate is the project format's size; loom R62 / R166).
SY3 — the flow (L4: one flat graph of nodes — one file per node, a rebuildable `graph.json` index of positions, edges and the start
      (loom R74 / R139); validation is a list, play is the client's).
RC2a — the Shot node (D96, proto01_animate 31 §3b): a Dialogue or Shot node's file holds its shot (`NodeRecord.shot`), so the node and
      its shot are one record; the shot keeps its `sht_*` id (finals, cuts and job origins name it) and its own revision, found through the
      rebuildable `story/flow/shots.json`; a shot made elsewhere is a Shot node outside the routes. `Shot` stays the API's view of it.

A record is one JSON file written through fsio (temp → fsync → replace) with a `schema_version` and a `revision` the client sends back
on every replace (409 when stale, like documents and stages). Records are read on demand (small files), never cached across requests.

Styles (loom R104 as amended, 02 §7 lesson 7): a generation names one style by id; at submit (and preview) `look.resolve` stamps the
style's fragment on the recipe as `style_text`, and the graph builder appends it after the prompt — so the manifest records both the
id and the exact text that ran, and re-running a stored recipe uses the text it was made with, not today's fragment.
"""
from __future__ import annotations

import math
import re
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .fsio import StateError, atomic_move, atomic_write_json, new_id, plain_name, read_json, read_json_or, unlink, utc_now, utc_now_fine
from .models import registry
from .body import Body, ModelSkeleton
from .origin import JobOrigin
from .panorama import PlacePano
from .recipes import LOOK_SENTENCE, JointsHow, LoraRef
from .sides import PropSides
from .stages import PlaceSet, Pose, StageObject, check_pieces
from .shot_recipe import RecipeRun, ShotRecipe, add_run, default_template, stamps_for, step_of
from .params import p

if TYPE_CHECKING:
    from .catalogue import Catalogue
    from .groups import GroupStore
    from .recipes import T2I
    from .workspace import Workspace

WORLD_SCHEMA_VERSION = 1
PROFILE_SCHEMA_VERSION = 3                         # D93 (B4): 2 — a version holds a sheet (appearance, outfit, colours, marks) and a label, not one stub;
                                                   # proto01_UIcast CS1 (S3): 3 — a body's factors are of the adult dummy (body.rebase_body)
SHOT_SCHEMA_VERSION = 2                            # RC2a: 2 — the shot lives in its node's file (`Shot` is the API's view of it)
FLOW_SCHEMA_VERSION = 2                            # RC2a: 2 — a visual node's file holds its shot
_LOCK = threading.RLock()                          # RC2a: a node's fields and its shot share one file — every read-modify-write holds this
                                                   # (review K30 / K31: the world, the profiles and the Flow's index too)
_NAME = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")


def _read_present(p: Path) -> Any | None:
    """review K88: a record read, None when its file went between the listing and the read (a bind or a delete meanwhile); a corrupt
    one still raises."""
    try:
        return read_json(p)
    except StateError as e:
        if isinstance(e.__cause__, FileNotFoundError):
            return None
        raise

ProfileClass = Literal["character", "place", "prop"]
VersionState = Literal["open", "final"]


class StaleWorld(ValueError):
    """The client's change is based on an older revision (→ 409)."""


class VersionLocked(ValueError):
    """D93 (A2): a final profile version refuses new images (→ 423 with the reason)."""


class StaleProfile(ValueError):
    """The client's change is based on an older revision (→ 409)."""


class StaleShot(ValueError):
    """The client's change is based on an older revision (→ 409)."""


class StaleFlow(ValueError):
    """The client's change is based on an older revision (→ 409)."""


class GradeStep(BaseModel):
    """One adjustment of a look's grade: the picture editor's own, with its own settings."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    type: Literal["levels", "curves", "hue_saturation", "color_balance", "brightness_contrast", "exposure", "black_white", "invert"]
    params: dict[str, Any] = Field(default_factory=dict)
    opacity: float = Field(1.0, ge=0.0, le=1.0)
    on: bool = True


class StoryStyle(BaseModel):
    """One style of the world: the fragment a generation appends (17 §3a). D295 (2g): a whole look (look.py) — with pictures, LoRA files and a
    grade beside its words; the one with the star is the board's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    id: str = Field(default_factory=lambda: new_id("sty"))
    name: str
    fragment: str = ""                              # appended after the prompt, one style per generation
    group_id: str | None = None                     # an album group of reference images (optional; a later slice mentions it)
    pictures: list[str] = Field(default_factory=list, max_length=20)     # what it looks like, in this order
    shown: bool = False                                                  # D297: the models are shown them too. Off: they take the place in them along with the light
    sentence: str | None = Field(None, max_length=2000)                  # what the models are told about them; None: LOOK_SENTENCE
    loras: list[LoraRef] = Field(default_factory=list, max_length=4)
    grade: list[GradeStep] = Field(default_factory=list, max_length=20)  # laid over the board, never into the pictures

    def told(self) -> str:
        return LOOK_SENTENCE if self.sentence is None else self.sentence


class StoryBeat(BaseModel):
    """One line of the spine (loom L1 "story spine"): a Flow node is made from it by hand, never synced (loom R55)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("beat"))
    title: str
    line: str = ""


class StoryVariable(BaseModel):
    """A Flow variable (loom R135: bool or enum flags, nothing more in v1); conditions and actions read them by name."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    name: str
    type: Literal["bool", "enum"] = "bool"
    values: list[str] = Field(default_factory=list)   # enum only
    default: bool | str = False


class World(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = WORLD_SCHEMA_VERSION
    logline: str = ""
    synopsis: str = ""
    styles: list[StoryStyle] = Field(default_factory=list)
    default_style: str | None = None                # a style id Generate preselects (none = no style)
    sample_scene: str = ""                          # U2 (D157, G2): the Look's sample scene — the project's own (F3: a harbour story's styles were judged on an office); "" = Settings › Samples
    spine: list[StoryBeat] = Field(default_factory=list)
    variables: list[StoryVariable] = Field(default_factory=list)
    revision: int = 0
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


def check_world(w: World) -> None:
    """The invariants a saved world keeps: unique style ids and names, unique beat ids, variable names that are identifiers and unique,
    enum variables with values and a default among them, the default style present."""
    ids = [s.id for s in w.styles]
    if len(set(ids)) != len(ids):
        raise ValueError("style ids must be unique")
    names = [s.name.strip().lower() for s in w.styles]
    if any(not n for n in names):
        raise ValueError("a style needs a name")
    if len(set(names)) != len(names):
        raise ValueError("style names must be unique")
    if w.default_style is not None and w.default_style not in ids:
        raise ValueError(f"default style {w.default_style} is not one of the styles")
    from .look import check_grade
    for s in w.styles:
        check_grade(s.grade)
    bids = [b.id for b in w.spine]
    if len(set(bids)) != len(bids):
        raise ValueError("beat ids must be unique")
    vnames = [v.name for v in w.variables]
    if len(set(vnames)) != len(vnames):
        raise ValueError("variable names must be unique")
    for v in w.variables:
        if not _NAME.match(v.name):
            raise ValueError(f"variable {v.name!r}: a name is letters, digits and underscores, not starting with a digit")
        if v.type == "enum":
            if not v.values or len(set(v.values)) != len(v.values) or any(not x.strip() for x in v.values):
                raise ValueError(f"variable {v.name}: an enum needs distinct, non-empty values")
            if not isinstance(v.default, str) or v.default not in v.values:
                raise ValueError(f"variable {v.name}: the default must be one of its values")
        elif not isinstance(v.default, bool):
            raise ValueError(f"variable {v.name}: a bool's default is true or false")


# ---- profiles (SY1, 17 §3b) ----------------------------------------------------------------------------------------------------
class SheetColour(BaseModel):
    """D93 (B4): a colour bound to what it colours ("#C0392B" + "rain jacket") — the way Generate's Tree prompt binds colours (a hex code
    in front of its object); one without an object is kept on the sheet but not sent (a palette alone is weak)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    hex: str = Field("", pattern=r"^(#[0-9A-Fa-f]{6})?$")   # M1: blank until the author picks one (a new row used to start red) — not sent while blank
    object: str = Field("", max_length=80)


SHEET_FIELDS = ("appearance", "outfit", "colours", "marks", "body", "height_m")
# K (D157, Q6: a new version carries the sheet, the body, the A-pose references and the 3D model) — what new_version copied besides the sheet;
# not the test clip (that version's) nor the LoRA (D157: no LoRA)
MOUTH_SHAPES = ("rest", "MBP", "AI", "E", "O", "UW", "FV", "LTh", "CDG")   # FB5 (02 §4.5, E82): the mouth chart's shapes — rest, M B P, A I, E, O, U W,
                                                                             # F V, L Th, the rest of the consonants
MOUTH_KEYS = ("closeup", *MOUTH_SHAPES)
VERSION_CARRIED = ("anim_ref_asset_id", "anim_ref_back_asset_id", "anim_ref_side_asset_id", "anim_ref_note", "hand_ref_asset_id", "feet_ref_asset_id",
                   "hand_words", "feet_words", "hand_points", "feet_points", "hand_note", "feet_note", "body_fit_from", "body_points",
                   "shell_asset_id", "shell_from", "model_asset_id", "model_from", "model_sides", "sides", "mouth", "basis")
PART_WORDS = ("hand_words", "feet_words")       # RG1 (Q4): the hand and feet pictures' own words, patched like the sheet


class IdeaRef(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    idea_id: str
    variant_id: str


class MeshSettings(BaseModel):
    """RS2 (D197 G2, proto02 Q16): what an image → 3D job of this version runs with — its run form's fields, kept on the version so a
    re-make, the skeleton screen's *Make the shell ▶* and the shell queued by itself after a fit (D183) run what the form shows. The
    defaults are the measured ones (E14, D84: 1024 — "1536 is the template's own, slower"; 50 000 faces after DecimateMesh; seed 0)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str | None = None                        # None: the build's first offered image → 3D model
    resolution: Literal[1024, 1536] = 1024
    faces: int = Field(50000, ge=2000, le=700000)
    seed: int = Field(0, ge=0, le=2**31 - 1)
    texture: bool = True                               # D232: ImageToMesh's own (its declarations are the form's); defaults the template's
    structure_steps: int = Field(12, ge=4, le=40)
    structure_cfg: float = Field(7.5, ge=1.0, le=15.0)
    shape_steps: int = Field(20, ge=4, le=50)
    shape_cfg: float = Field(7.5, ge=1.0, le=15.0)
    detail_steps: int = Field(12, ge=4, le=40)
    detail_cfg: float = Field(7.5, ge=1.0, le=15.0)
    texture_steps: int = Field(12, ge=4, le=40)
    texture_cfg: float = Field(1.0, ge=1.0, le=10.0)
    remesh: int = Field(768, ge=256, le=1536)
    pad: float = Field(1.1, ge=1.0, le=1.6)
    refine: int = Field(3, ge=0, le=10)
    sides_lens_deg: float = Field(20.0, ge=1.0, le=120.0)   # D282: the four-sided model's


class SkeletonSettings(JointsHow):
    """S3 (D317): how a version's joints are read from its own 3D model, and whether that follows the making of a model by itself (the tick in *Make
    the 3D model*)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    after_model: bool = Field(True, json_schema_extra=p("find the skeleton when it is done"), description="The joints are read as soon as the 3D model is made. "
                              "Off: the model is made alone, and the skeleton is read or set later.")


class FitSettings(BaseModel):
    """D232 (proto01_rig 02 §11) → D233 (§12): what *Fit the body to the animation reference* and *Fit again* run with — every value of the
    calculation, kept on the version and used by the fit job and by every refit (the bench's points moved by hand). The run form shows the
    model, the person box, the sureness and the pull; the rack under it the rest, in groups (the read, the points, the measures, the figure,
    the pull, the limits, the solver, the checks, the sole). The defaults are what every fit so far ran with (T8; body.py's constants)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str | None = Field(None, description="The model that reads the body's points. None: the build's (SDPose).", json_schema_extra=p("model"))
    boxes: bool = Field(True, description="Read inside the person's box (RT-DETR's): the figure read at a larger size. Off: the whole picture "
                        "read at once — for a figure the box cuts.", json_schema_extra=p("person box"))
    conf: float = Field(0.3, ge=0.05, le=0.95, description="How sure the reader must be of a body point for it to count in a measure (0.3 is what "
                        "every fit so far used). Higher drops uncertain points — an ear under hair — so that measure keeps the body's own value.",
                        json_schema_extra=p("sureness", step=0.05))
    pull: float = Field(0.02, ge=0.0, le=0.5, description="How strongly each proportion is drawn toward its target (an adult's) against the picture "
                        "(0.02: about 2 % of a measure). 0 follows the picture wholly; more keeps a stylised figure nearer a human's.",
                        json_schema_extra=p("pull to adult", step=0.01))
    # D233: the rack — the read
    box_threshold: float = Field(0.4, ge=0.05, le=0.95, description="How sure the person detector (RT-DETR) must be to box a figure. Lower finds a "
                                 "figure it misses (a dark coat on a dark ground); higher keeps a second, half-seen figure out.",
                                 json_schema_extra=p("box threshold", step=0.05, more=True))
    max_people: int = Field(6, ge=1, le=12, description="How many figures the detector boxes at most; the fit uses the first (the largest), more "
                            "than one comparable figure refuses the fit (the checks' several figures).", json_schema_extra=p("people at most", step=1, more=True))
    # the points
    hand_conf: float = Field(0.3, ge=0.05, le=0.95, description="How sure a hand point (the wrist, the middle finger's base) must be for the palm "
                             "to be measured.", json_schema_extra=p("hand sureness", step=0.05, more=True))
    foot_conf: float = Field(0.3, ge=0.05, le=0.95, description="How sure a foot point (the big and small toe) must be for the toes to be measured.",
                             json_schema_extra=p("foot sureness", step=0.05, more=True))
    # the measures: how much each counts (0 leaves it out — its factor keeps the body's own)
    w_head: float = Field(1.0, ge=0.0, le=5.0, description="The head's size from ear to ear. 0: the head keeps its size (hair or a hood over the ears).",
                          json_schema_extra=p("head (ears)", step=0.1, more=True))
    w_head_neck: float = Field(1.0, ge=0.0, le=5.0, description="Nose to neck (the shoulders' middle): the neck's length.", json_schema_extra=p("nose to neck", step=0.1, more=True))
    w_torso: float = Field(1.0, ge=0.0, le=5.0, description="Neck to hips: the torso's length.", json_schema_extra=p("torso", step=0.1, more=True))
    w_shoulders: float = Field(1.0, ge=0.0, le=5.0, description="Shoulder to shoulder: their width (a coat's padding reads wider).", json_schema_extra=p("shoulders", step=0.1, more=True))
    w_hips: float = Field(1.0, ge=0.0, le=5.0, description="Hip to hip: their width (a skirt or a long coat hides them).", json_schema_extra=p("hips", step=0.1, more=True))
    w_legs: float = Field(1.0, ge=0.0, le=5.0, description="Hip to ankle, both legs' mean: the legs' length.", json_schema_extra=p("legs", step=0.1, more=True))
    w_arms: float = Field(1.0, ge=0.0, le=5.0, description="Shoulder to wrist, both arms' mean: the arms' length.", json_schema_extra=p("arms", step=0.1, more=True))
    w_palm: float = Field(1.0, ge=0.0, le=5.0, description="Wrist to the middle finger's base: the hands' size. 0: the hands keep their size.",
                          json_schema_extra=p("palm", step=0.1, more=True))
    w_elbow: float = Field(1.0, ge=0.0, le=5.0, description="Where the elbow sits along the arm (shoulder to elbow over shoulder to wrist).",
                           json_schema_extra=p("elbow's place", step=0.1, more=True))
    w_knee: float = Field(1.0, ge=0.0, le=5.0, description="Where the knee sits along the leg (hip to knee over hip to ankle).", json_schema_extra=p("knee's place", step=0.1, more=True))
    w_toes: float = Field(1.0, ge=0.0, le=5.0, description="Big toe to small toe: the feet's width. 0: the feet keep their size (shoes the reader misreads).",
                          json_schema_extra=p("toes", step=0.1, more=True))
    # the figure: what a measure means on the stage figure (measured on Stage, CS1)
    palm_per_leg: float = Field(0.147, ge=0.05, le=0.4, description="The stage figure's palm (wrist to the middle finger's base) per leg length at "
                                "hand size 1 (measured on Stage, CS1). Higher: the same picture gives smaller hands.", json_schema_extra=p("palm per leg", step=0.001, more=True))
    toes_per_leg: float = Field(0.058, ge=0.0, le=0.2, description="The stage figure's toes (big toe to small toe, from the front) per leg length at "
                                "foot size 1 (CS1). 0: the feet are not fitted.", json_schema_extra=p("toes per leg", step=0.001, more=True))
    ears_per_head: float = Field(0.19, ge=0.05, le=0.5, description="The stage figure's ear to ear at head size 1 (builders.ts: the ears at ±0.095). "
                                 "Higher: the same picture gives a smaller head.", json_schema_extra=p("ears per head", step=0.01, more=True))
    # the pull's targets
    home_elbow: float = Field(29 / 56, ge=0.3, le=0.7, description="Where the pull draws the elbow along the arm (the figure's own: 29/56).",
                              json_schema_extra=p("elbow target", step=0.01, more=True))
    home_knee: float = Field(44 / 87, ge=0.3, le=0.7, description="Where the pull draws the knee along the leg (the figure's own: 44/87).",
                             json_schema_extra=p("knee target", step=0.01, more=True))
    # the limits of a human (a humanoid takes the fields' own, wider ranges)
    head_min: float = Field(0.5, ge=0.2, le=3.0, description="The smallest head a human's fit gives (× an adult's).", json_schema_extra=p("head from", step=0.05, more=True))
    head_max: float = Field(2.5, ge=0.2, le=3.0, description="The largest head a human's fit gives.", json_schema_extra=p("head to", step=0.05, more=True))
    arms_min: float = Field(0.6, ge=0.3, le=2.0, description="The shortest arms a human's fit gives.", json_schema_extra=p("arms from", step=0.05, more=True))
    arms_max: float = Field(1.6, ge=0.3, le=2.0, description="The longest arms a human's fit gives.", json_schema_extra=p("arms to", step=0.05, more=True))
    legs_min: float = Field(0.5, ge=0.3, le=2.0, description="The shortest legs a human's fit gives.", json_schema_extra=p("legs from", step=0.05, more=True))
    legs_max: float = Field(1.6, ge=0.3, le=2.0, description="The longest legs a human's fit gives.", json_schema_extra=p("legs to", step=0.05, more=True))
    # the solver (Levenberg–Marquardt in log factors)
    max_step: float = Field(0.2, ge=0.02, le=1.0, description="The largest change of a factor in one step, in log units (0.2 ≈ 22 %). Smaller: "
                            "slower and steadier.", json_schema_extra=p("largest step", step=0.01, more=True))
    iterations: int = Field(300, ge=10, le=3000, description="How many steps the solver takes at most (it stops sooner when nothing moves).",
                            json_schema_extra=p("iterations", step=10, more=True))
    # the checks
    arms_close: float = Field(0.10, ge=0.0, le=0.3, description="A wrist nearer its hip than this share of the height (across the picture) means "
                              "the arms are held against the body: the fit refuses (D140, the shell would fuse them). 0: never refuses.",
                              json_schema_extra=p("arms close at", step=0.01, more=True))
    t_pose_deg: float = Field(70.0, ge=30.0, le=90.0, description="Both arms this far from hanging down (degrees) is a T-pose: fitted, but said.",
                              json_schema_extra=p("T-pose from", step=1, unit="°", more=True))
    several_share: float = Field(0.5, ge=0.1, le=1.0, description="A second figure found with at least this share of the first's sureness means "
                                 "the picture shows several: the fit refuses. 1: only an equal figure refuses.", json_schema_extra=p("several from", step=0.05, more=True))
    # the sole (D196)
    sole: bool = Field(True, description="The shoes lift the ankle: the sole read from the shell's figure under the picture's ankles. Off: the "
                       "ankle stands on the floor.", json_schema_extra=p("shoe sole", more=True))
    sole_max: float = Field(0.4, ge=0.0, le=1.0, description="The most the shoes lift the ankle (in the figure's units).", json_schema_extra=p("sole at most", step=0.05, more=True))
    # D236: the reference's stance (proxy.stanceOf) — the arms and legs as the A-pose holds them, read wherever the figure stands in it
    stance_conf: float = Field(0.3, ge=0.05, le=0.95, description="How sure a body point must be for the reference's stance to be read from it "
                               "(0.3); an arm or leg not seen stands as the A-pose's.", json_schema_extra=p("stance sureness", step=0.05, more=True))
    leg_stance_max: float = Field(25.0, ge=0.0, le=90.0, description="How far out from straight down a leg's stance is read (25°): a wide stance, not a "
                                  "split.", json_schema_extra=p("legs out at most", step=1, unit="°", more=True))
    # D234: Read the hands closer (E83) — benchState.readHandsCloser takes these
    closer_crop_px: int = Field(768, ge=256, le=2048, description="The size a hand's crop is read at on the engine (768 px, E83): larger reads "
                                "finer fingers, slower.", json_schema_extra=p("crop read at", step=64, unit="px", more=True))
    closer_margin: float = Field(1.6, ge=1.0, le=3.0, description="The crop round the hand's points and its wrist, × their extent (1.6): room for "
                                 "a finger the first read left short.", json_schema_extra=p("crop margin", step=0.1, more=True))
    closer_min: float = Field(0.06, ge=0.02, le=0.3, description="The crop's smallest side as a share of the picture's height (6 %): a hand read "
                              "as a few points still gets a hand's crop.", json_schema_extra=p("smallest crop", step=0.01, more=True))
    closer_inset: float = Field(1.0, ge=0.2, le=1.0, description="The first read's size in its canvas (1: the crop as it is).",
                                json_schema_extra=p("first read size", step=0.05, more=True))
    closer_inset2: float = Field(0.3, ge=0.0, le=1.0, description="The second read's size in its canvas when the first saw too few points (0.3, "
                                 "RG1's best for a lone hand); 0: no second read.", json_schema_extra=p("second read size", step=0.05, more=True))
    closer_enough: int = Field(15, ge=5, le=21, description="Seen points of 21 that are enough: no second read (15).", json_schema_extra=p("enough points", step=1, more=True))
    closer_accept: int = Field(10, ge=3, le=21, description="Seen points of 21 a closer read needs to replace the first (10); a point it does not "
                               "see keeps the first read's.", json_schema_extra=p("points to take it", step=1, more=True))
    closer_points: int = Field(5, ge=1, le=21, description="Seen points of 21 the first read must have for a hand to be read closer (5).",
                               json_schema_extra=p("points to try", step=1, more=True))

    @model_validator(mode="before")
    @classmethod
    def _d232_switches(cls, data: Any) -> Any:
        """D232's three switches (head, palm, toes) kept on a version read as D233's weights (off = 0)."""
        if isinstance(data, dict):
            data = dict(data)
            for old, new in (("head", "w_head"), ("palm", "w_palm"), ("toes", "w_toes")):
                if old in data:
                    was = data.pop(old)
                    if was is False and new not in data:
                        data[new] = 0.0
        return data

    def calc(self) -> Any:
        """The calculation's record (body.FitCalc) these settings make."""
        from .body import FitCalc
        return FitCalc(conf=self.conf, hand_conf=self.hand_conf, foot_conf=self.foot_conf, pull=self.pull,
                       weights={m: getattr(self, f) for f, m in FIT_WEIGHTS.items()},
                       palm_per_leg=self.palm_per_leg, toes_per_leg=self.toes_per_leg, ears_per_head=self.ears_per_head,
                       homes={"elbow": self.home_elbow, "knee": self.home_knee},
                       limits={"head": (self.head_min, self.head_max), "arms": (self.arms_min, self.arms_max), "legs": (self.legs_min, self.legs_max)},
                       max_step=self.max_step, iterations=self.iterations, arms_close=self.arms_close, t_pose_deg=self.t_pose_deg,
                       several_share=self.several_share, sole=self.sole, sole_max=self.sole_max)


class GuideSettings(BaseModel):
    """D234 (proto01_rig 02 §13; D229): the guide in the reference's stance — its lens, and the fit of the stage figure's hands to the
    reference's (stanceHands.ts: each hand's wrist turn, bend, sideways bend, spread, thumb and five curls by coordinate descent from four
    starting turns). Kept on the version; the bench's guide, Test in motion and the Shell view use it. The defaults are D229's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    lens_mm: float = Field(200.0, ge=18.0, le=600.0, description="The guide's lens (a 36 mm frame's): long and nearly flat like the A-pose picture "
                           "(200 mm, D229); shorter brings the camera nearer and the shoulders wider.", json_schema_extra=p("guide lens", step=5, unit="mm"))
    hands: bool = Field(True, description="The stage figure takes the reference's hands where it stands in the reference's stance. Off: the hands "
                        "at rest.", json_schema_extra=p("the reference's hands"))
    hand_points: int = Field(10, ge=3, le=21, description="Seen points of 21 a hand needs to be fitted (10).", json_schema_extra=p("points needed", step=1, more=True))
    passes: int = Field(80, ge=5, le=400, description="The fit's passes: each number tried a step up and down, the steps halved when none helps.",
                        json_schema_extra=p("passes", step=5, more=True))
    starts: int = Field(4, ge=1, le=8, description="How many starting turns of the wrist the fit tries (4: 0°, 90°, 180°, −90°); the wrist's turn "
                        "has more than one valley.", json_schema_extra=p("starting turns", step=1, more=True))
    start_curl: float = Field(0.2, ge=0.0, le=1.0, description="The fingers' curl the fit starts from (0.2).", json_schema_extra=p("starting curl", step=0.05, more=True))
    roll_min: float = Field(-180, ge=-180, le=180, description="The wrist's turn, its least (degrees).", json_schema_extra=p("turn from", step=5, unit="°", more=True))
    roll_max: float = Field(180, ge=-180, le=180, description="The wrist's turn, its most.", json_schema_extra=p("turn to", step=5, unit="°", more=True))
    roll_step: float = Field(30, ge=1, le=90, description="The turn's first step.", json_schema_extra=p("turn step", step=1, unit="°", more=True))
    flex_min: float = Field(-70, ge=-90, le=90, description="The wrist's bend, its least.", json_schema_extra=p("bend from", step=5, unit="°", more=True))
    flex_max: float = Field(70, ge=-90, le=90, description="The wrist's bend, its most.", json_schema_extra=p("bend to", step=5, unit="°", more=True))
    flex_step: float = Field(15, ge=1, le=45, description="The bend's first step.", json_schema_extra=p("bend step", step=1, unit="°", more=True))
    dev_min: float = Field(-35, ge=-60, le=60, description="The wrist's sideways bend, its least.", json_schema_extra=p("sideways from", step=5, unit="°", more=True))
    dev_max: float = Field(35, ge=-60, le=60, description="The wrist's sideways bend, its most.", json_schema_extra=p("sideways to", step=5, unit="°", more=True))
    dev_step: float = Field(10, ge=1, le=45, description="The sideways bend's first step.", json_schema_extra=p("sideways step", step=1, unit="°", more=True))
    spread_min: float = Field(-10, ge=-30, le=60, description="The fingers' spread, its least.", json_schema_extra=p("spread from", step=1, unit="°", more=True))
    spread_max: float = Field(35, ge=-30, le=60, description="The fingers' spread, its most.", json_schema_extra=p("spread to", step=1, unit="°", more=True))
    spread_step: float = Field(8, ge=1, le=30, description="The spread's first step.", json_schema_extra=p("spread step", step=1, unit="°", more=True))
    thumb_min: float = Field(-30, ge=-60, le=90, description="The thumb's swing, its least.", json_schema_extra=p("thumb from", step=5, unit="°", more=True))
    thumb_max: float = Field(45, ge=-60, le=90, description="The thumb's swing, its most.", json_schema_extra=p("thumb to", step=5, unit="°", more=True))
    thumb_step: float = Field(10, ge=1, le=45, description="The thumb's first step.", json_schema_extra=p("thumb step", step=1, unit="°", more=True))
    curl_min: float = Field(0.0, ge=0.0, le=1.0, description="Each finger's curl, its least (0: straight).", json_schema_extra=p("curl from", step=0.05, more=True))
    curl_max: float = Field(1.0, ge=0.0, le=1.0, description="Each finger's curl, its most (1: a fist).", json_schema_extra=p("curl to", step=0.05, more=True))
    curl_step: float = Field(0.25, ge=0.01, le=0.5, description="The curls' first step.", json_schema_extra=p("curl step", step=0.01, more=True))


FIT_WEIGHTS = {"w_head": "head_w", "w_head_neck": "head_neck", "w_torso": "torso", "w_shoulders": "shoulders", "w_hips": "hips", "w_legs": "leg",
               "w_arms": "arm", "w_palm": "palm", "w_elbow": "elbow_at", "w_knee": "knee_at", "w_toes": "toes"}   # D233: a weight → its measure


GONE_WORDS = frozenset({"crowd_start", "crowd_people", "crowd_motion", "walker_people", "walker_motion", "walker_who", "walker_fill", "loop_tail"})   # D213


SET_RACK_FIELDS = ("wall_share", "wall_far_m", "wall_top_m", "floor_drop_m", "snap_deg", "street_width_m", "corridor_width_m", "room_height_m",
                   "corridor_height_m", "street_height_m", "street_length_m", "pavement_m", "level_max_deg", "texel_room", "texel_corridor", "texel_street",
                   "texel_ground", "unseen_cos", "facade_cos", "ground_cos", "coarse_texels", "fill_min", "seam_band", "seam_min", "seam_max", "bar_min",
                   "bar_max", "bar_step", "bar_share", "clean_grow", "shadow_ratio", "shadow_side", "shadow_reach", "shadow_scale", "shadow_chroma",
                   "far_m", "clean_same", "thin_step", "thin_reach")   # D235


class SetRun(BaseModel):
    """RS2b (D197 G2, proto02 Q16): what a place's set jobs run with — its run forms' fields, kept on the version (the fit runs before
    there is a set). The defaults are the measured ones, each with its decision: the fit's relief `cut` at decimation 2 and MoGe's own
    reading of the lens (D120, D143); a Fill's expand 6 and feather 8 (W21); the clean's feather 8 (E57). D213: a crowd's refine and its
    loop went with D173's crowd — a record that kept them reads without them."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    lens_deg: float | None = Field(None, ge=20.0, le=150.0, json_schema_extra=p("lens °", step=1, none_as=0),   # the fit (the recipe's range, ImageToSet)
        description="The picture's horizontal field of view, 20–150°. 0: MoGe reads it from the picture (the default, D143); set it when you know "
        "the lens the picture was made with.")
    relief: Literal["cut", "sheet"] = Field("cut", json_schema_extra=p("relief", choices={"cut": ("cut", "torn at depth edges — the default"),
                                                                                         "sheet": ("sheet", "one sheet, stretched across the edges")}),
        description="How the depth map becomes a surface before the set is fitted to it. Cut tears it where the depth jumps (the default, D120: a "
        "sheet smears a thing in front across the wall behind it); sheet keeps one surface.")
    decimation: int = Field(2, ge=1, le=4, json_schema_extra=p("decimation", step=1),   # the fit: every n-th point of the map (the recipe's range)
        description="Every n-th point of the depth map is kept (1–4). 2 is the default; 1 is the finest and slower, more is coarser.")
    fill_expand: int = Field(6, ge=0, le=64, json_schema_extra=p("Fill expand", step=1),
        description="A face's Fill: the unseen part grown by this many pixels before it is painted. 6 is the measured default (W21).")
    fill_feather: int = Field(8, ge=0, le=64, json_schema_extra=p("Fill feather", step=1),
        description="A face's Fill: its edge softened over this many pixels. 8 is the measured default (W21).")
    clean_feather: int = Field(8, ge=0, le=64, json_schema_extra=p("clean feather", step=1),
        description="The clean of the set picture under its things that move: its edge softened over this many pixels. 8 is the default (E57).")
    texel_m: float | None = Field(None, ge=0.005, le=0.2, json_schema_extra=p("bake texel cm", unit="cm", step=0.5, none_as=0, scale=100),   # RS2c
        description="The bake: a face's texture pixel, in centimetres. 0: by the set's kind (D143: 1 cm a room, 2 cm a corridor, 4 cm a street or "
        "open ground — a larger face at a finer texel is a large texture to Fill). Bake again ▶ uses it.")
    words: dict[str, str] = Field(default_factory=dict, json_schema_extra=p("the words the jobs add"),   # RS2c — place_sets.SET_WORDS' keys; absent = the default
        description="The sentences the set's jobs add to their prompts, as the author rewrote them; a sentence not rewritten runs its default.")
    # D235 (.docs/racks 00 §2): every other value a place's set jobs calculate with — the rack beside the run forms; defaults the constants
    wall_share: float = Field(0.03, ge=0.0, le=0.5, json_schema_extra=p("wall's least share", step=0.01, more=True),
        description="A vertical plane holding fewer than this share of the standing points is clutter, not a wall (3 %).")
    wall_far_m: float = Field(25.0, ge=1.0, le=200.0, json_schema_extra=p("wall at most", step=1, unit="m", more=True),
        description="A vertical plane farther than this is a backdrop — hills, a skyline (25 m; E38 read the field's hills as 70 m walls).")
    wall_top_m: float = Field(1.8, ge=0.0, le=10.0, json_schema_extra=p("wall's lowest top", step=0.1, unit="m", more=True),
        description="A vertical plane ending lower is furniture or a fence, not a wall (1.8 m).")
    floor_drop_m: float = Field(0.5, ge=0.0, le=5.0, json_schema_extra=p("floor's least drop", step=0.1, unit="m", more=True),
        description="A floor nearer under the camera than this is a misread band of wall; the lowest points are tried instead (0.5 m).")
    snap_deg: float = Field(15.0, ge=0.0, le=45.0, json_schema_extra=p("square snap", step=1, unit="°", more=True),
        description="A wall within this of the square axes is taken as square (15°).")
    street_width_m: float = Field(5.0, ge=1.0, le=50.0, json_schema_extra=p("street from", step=0.5, unit="m", more=True),
        description="Two walls at least this far apart make a street (5 m).")
    corridor_width_m: float = Field(3.2, ge=0.5, le=20.0, json_schema_extra=p("corridor up to", step=0.1, unit="m", more=True),
        description="Two walls at most this far apart, running ahead, make a corridor (3.2 m).")
    room_height_m: float = Field(3.0, ge=1.5, le=30.0, json_schema_extra=p("a room's height", step=0.1, unit="m", more=True),
        description="A room's height when the picture does not show its ceiling (3 m).")
    corridor_height_m: float = Field(2.6, ge=1.5, le=30.0, json_schema_extra=p("a corridor's height", step=0.1, unit="m", more=True),
        description="A corridor's height when the picture does not show it (2.6 m).")
    street_height_m: float = Field(9.0, ge=2.0, le=100.0, json_schema_extra=p("a street's height", step=0.5, unit="m", more=True),
        description="A street's fronts' height when the picture does not show their tops (9 m).")
    street_length_m: float = Field(30.0, ge=5.0, le=500.0, json_schema_extra=p("a street's length", step=1, unit="m", more=True),
        description="How long a street is made, two thirds ahead of the camera (30 m).")
    pavement_m: float = Field(2.0, ge=0.0, le=10.0, json_schema_extra=p("pavement", step=0.1, unit="m", more=True),
        description="A street's pavement's width each side (2 m).")
    level_max_deg: float = Field(25.0, ge=0.0, le=60.0, json_schema_extra=p("steepest floor", step=1, unit="°", more=True),
        description="A floor steeper than this is not one (a wall, a slope): the set is not fitted to it (25°).")
    texel_room: float = Field(0.01, ge=0.002, le=0.2, json_schema_extra=p("room texel", step=0.5, unit="cm", scale=100, more=True),
        description="The bake's texture pixel on a room's faces when the bake texel is 0 (1 cm).")
    texel_corridor: float = Field(0.02, ge=0.002, le=0.2, json_schema_extra=p("corridor texel", step=0.5, unit="cm", scale=100, more=True),
        description="… on a corridor's (2 cm).")
    texel_street: float = Field(0.04, ge=0.002, le=0.2, json_schema_extra=p("street texel", step=0.5, unit="cm", scale=100, more=True),
        description="… on a street's (4 cm).")
    texel_ground: float = Field(0.04, ge=0.002, le=0.2, json_schema_extra=p("ground texel", step=0.5, unit="cm", scale=100, more=True),
        description="… on open ground's (4 cm).")
    unseen_cos: float = Field(0.05, ge=0.0, le=0.9, json_schema_extra=p("unseen under", step=0.01, more=True),
        description="A face's texel the picture sees at a cosine under this is unseen: the Fill paints it (0.05).")
    facade_cos: float = Field(0.7, ge=0.0, le=0.99, json_schema_extra=p("a facade unseen under", step=0.05, more=True),
        description="A street front's texel under this cosine is the Fill's too: its stalls, steps and awnings stand out from it (0.7, D170).")
    ground_cos: float = Field(0.35, ge=0.0, le=0.99, json_schema_extra=p("the ground unseen under", step=0.05, more=True),
        description="Outside a room, the ground's texel under this cosine is the Fill's too: what stands on it lies on it as a smear (0.35, D172).")
    coarse_texels: float = Field(2.0, ge=0.5, le=20.0, json_schema_extra=p("too coarse over", step=0.5, more=True),
        description="A texel seen through a picture pixel wider than this many texels is the Fill's too (2).")
    fill_min: float = Field(0.002, ge=0.0, le=0.5, json_schema_extra=p("worth a Fill from", step=0.001, more=True),
        description="A face with less than this share to fill keeps its bake (0.2 %).")
    seam_band: int = Field(12, ge=0, le=64, json_schema_extra=p("seam band", step=1, unit="px", more=True),
        description="A face filled in part: its fill's tone matched to the seen part's within this many pixels of the seam (12, D179).")
    seam_min: float = Field(0.02, ge=0.0, le=1.0, json_schema_extra=p("seam matched from", step=0.01, more=True),
        description="… when the share filled is at least this (2 %)")
    seam_max: float = Field(0.98, ge=0.0, le=1.0, json_schema_extra=p("seam matched to", step=0.01, more=True),
        description="… and at most this (98 %; a face filled whole has no seam).")
    bar_min: float = Field(0.03, ge=0.0, le=0.5, json_schema_extra=p("bar from", step=0.01, more=True),
        description="A band from the picture's edge at least this share of its height can be a letterbox bar (3 %).")
    bar_max: float = Field(0.2, ge=0.0, le=0.5, json_schema_extra=p("bar to", step=0.01, more=True),
        description="… and at most this share (20 %).")
    bar_step: float = Field(8.0, ge=0.0, le=100.0, json_schema_extra=p("bar edge step", step=1, more=True),
        description="The brightness step across a bar's edge, column by column (8 of 255).")
    bar_share: float = Field(0.9, ge=0.0, le=1.0, json_schema_extra=p("bar edge share", step=0.05, more=True),
        description="… in this share of the columns, on one row (90 %).")
    clean_grow: int = Field(14, ge=0, le=128, json_schema_extra=p("clean mask grown", step=1, unit="px", more=True),
        description="A thing's removal mask grown over its soft edge and contact shadow (14 px, E28b).")
    shadow_ratio: float = Field(0.72, ge=0.1, le=1.0, json_schema_extra=p("shadow darker than", step=0.01, more=True),
        description="A shadow is the surface at most this bright against the same surface lit round it (0.72, D124).")
    shadow_side: float = Field(1.5, ge=1.0, le=10.0, json_schema_extra=p("shadow side", step=0.1, more=True),
        description="One side's dark this many times the other's tells where the light comes from (1.5).")
    shadow_reach: float = Field(0.9, ge=0.0, le=5.0, json_schema_extra=p("shadow reach", step=0.1, more=True),
        description="How far a thing's shadow may reach from it, a share of the thing's width (0.9).")
    shadow_scale: int = Field(640, ge=128, le=4096, json_schema_extra=p("shadow search width", step=32, unit="px", more=True),
        description="The shadow search runs on the picture this wide (640 px).")
    shadow_chroma: float = Field(0.12, ge=0.0, le=1.0, json_schema_extra=p("shadow colour", step=0.01, more=True),
        description="How far a shadow's colour may stray from the surface it falls on (0.12).")
    far_m: float = Field(40.0, ge=1.0, le=1000.0, json_schema_extra=p("far away at", step=1, unit="m", more=True),
        description="A thing whose bottom is above the horizon stands this far out along its ray (40 m).")
    clean_same: float = Field(8.0, ge=0.0, le=255.0, json_schema_extra=p("clean painted back under", step=0.5, more=True),
        description="A clean whose things' pixels moved less than this (mean, of 255) painted them back (8, E58).")
    thin_step: float = Field(25.0, ge=0.0, le=255.0, json_schema_extra=p("thin part step", step=1, more=True),
        description="A thin part stands this many grey levels off its 9 px median (25, E57: a mast against fog).")
    thin_reach: float = Field(0.4, ge=0.0, le=2.0, json_schema_extra=p("thin part reach", step=0.05, more=True),
        description="… within this share of the thing's height of its mask (0.4).")

    @field_validator("words")
    @classmethod
    def _known_words(cls, v: dict[str, str]) -> dict[str, str]:
        from .place_sets import SET_WORDS
        v = {k: t for k, t in v.items() if k not in GONE_WORDS}             # D213: the crowd's and the walkers' sentences went with them
        bad = [k for k in v if k not in SET_WORDS]
        if bad:
            raise ValueError(f"no such sentence: {', '.join(bad)}")
        if any(len(t) > 800 for t in v.values()):
            raise ValueError("a sentence is at most 800 characters")
        return {k: t for k, t in v.items() if t.strip()}


def set_run(v: Any) -> "SetRun":
    """RS2b: the version's set-run settings, the measured defaults when it keeps none."""
    return getattr(v, "set_run", None) or SetRun()


class AnimTestSettings(BaseModel):
    """RS2c (D197 G2, Q16): what a character version's turn test runs with — its form's fields, kept on the version when it runs. The
    defaults are CA0's: the Draft preset, seed 0, the turn's own words."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    preset: str = Field("draft", json_schema_extra=p("preset", kind="choice"),
                        description="The model's preset. Draft is CA0's: the test shows whether the reference animates, not a final look.")
    seed: int = Field(0, ge=0, le=2**31 - 1, json_schema_extra=p("seed"), description="The seed of the test. 0 is what every test so far ran with.")
    prompt_text: str = Field("", max_length=400, json_schema_extra=p("words"),   # blank: "‹name› turns slowly on the spot, a full turn, arms relaxed, plain background"
                             description="What the turn is told. Blank: the words shown in the field, with the name.")


MESH_GRAPH_FIELDS = ("texture", "structure_steps", "structure_cfg", "shape_steps", "shape_cfg", "detail_steps", "detail_cfg", "texture_steps",
                     "texture_cfg", "remesh", "pad", "refine", "sides_lens_deg")


def mesh_recipe(v: "ProfileVersion", asset_id: str, variant: str | None, sides: dict[str, str] | None = None) -> dict[str, Any]:
    """RS2: the image → 3D recipe of a version's shell or model — its kept settings (`MeshSettings`, the defaults when it has none) on the
    model it names, else the build's first offered one. ValueError when the build offers none, or not the one named. D282: a model that reads
    an object's sides is offered only where they are given (a prop's own build: `sides`, the front among them)."""
    m = v.mesh or MeshSettings()
    offered = [s for s in registry.mesh_specs() if registry.offered(s, variant) and (sides is not None or not s.recipes.mesh_sides)]
    if not offered:
        raise ValueError("no image → 3D model is offered in this build (Pixal3D needs DINOv3, full only)")
    spec = next((s for s in offered if s.id == m.model_id), None) if m.model_id else offered[0]
    if spec is None:
        raise ValueError(f"{m.model_id!r} makes no 3D model in this build — one of: {', '.join(s.id for s in offered)}")
    if spec.recipes.mesh_sides:
        asset_id, own = sides["front"], {k: x for k, x in sides.items() if k != "front"}   # type: ignore[index]
    else:
        own = {}
    return {"kind": "image_to_mesh", "asset_id": asset_id, "sides": own, "model_id": spec.id, "resolution": m.resolution, "faces": m.faces, "seeds": [m.seed],
            **{k: getattr(m, k) for k in MESH_GRAPH_FIELDS}}             # D232: the graph's own values


BASIS_SHOWS = {"face": "the face", "front": "seen from the front", "side": "seen from the side", "back": "seen from behind", "detail": "a detail"}


class BasisPicture(BaseModel):
    """D295 (proto05 wave 2): one of the few pictures a version is drawn from. `shows`: a key of BASIS_SHOWS or the author's own words — said to the
    model with the picture; `cut_from`: the picture it was cut out of."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    asset_id: str
    shows: str = Field("", max_length=120)
    cut_from: str | None = None

    @property
    def said(self) -> str:
        return BASIS_SHOWS.get(self.shows, self.shows.strip())


class ProfileVersion(BaseModel):
    """One version of a profile (loom §3.4): its reference set is an album group (`group_id`), its expansion candidates another; `open`
    is editable and expandable, `final` locks the group and the fields (a retake is a new version). `trigger` and `lora` wait for the
    LoRA wave (D25). D93 (B4): the version holds a character sheet — appearance (the look), outfit, bound colours and marks — composed into
    the clause a mention and a linked subject carry (`compose_sheet`); a version is a costume, an age or a look, named by its `label`.
    Schema 1 had one free-text `stub`: it is read as the appearance (the file is rewritten at the next save)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    label: str = Field("", max_length=40)             # D93 (B5): "rain gear", "winter" — the version chip's words; its id when blank
    state: VersionState = "open"
    group_id: str
    candidates_group_id: str | None = None
    hero_asset_id: str | None = None
    appearance: str = Field("", max_length=1000)      # the look: face, hair, build (schema 1's stub)
    outfit: str = Field("", max_length=400)           # the default clothes; a shot may wear another (SubjectShot.outfit)
    colours: list[SheetColour] = Field(default_factory=list, max_length=12)
    marks: str = Field("", max_length=400)            # distinguishing features: a scar, a tattoo, glasses
    trigger: str | None = None
    lora: str | None = None
    body: Body | None = None                      # CA0: a character's body for its Stage dummy (None = the default adult); places and props have none
    anim_ref_asset_id: str | None = None          # CA0 (01 step 2): the animation reference — full body, A-pose, 16:9, plain ground (a prop: alone, ¾ view)
    anim_ref_back_asset_id: str | None = None     # CA0: its optional back view (a shot that starts with the character turned away)
    anim_ref_side_asset_id: str | None = None     # D175 (E54): its optional side view, facing left (a character performed in profile)
    hand_ref_asset_id: str | None = None          # RG1 (D187 R1): its hand picture — a right hand alone, palm to the camera (hands.py), picked by hand
    feet_ref_asset_id: str | None = None          # RG1 (D188 F1): its feet picture — the feet and shoes from the side, from the knees down
    hand_words: str = Field("", max_length=400)   # RG1 (Q4): the hand picture's own words (skin, nails, claws, rings, gloves) — blank: the sheet's (hands.sheet_words)
    feet_words: str = Field("", max_length=400)   # RG1 (D188): the feet picture's own words (the shoes, the hems, bare feet)
    hand_points: dict[str, Any] | None = None     # RG1: what the hand's read saw — {from, canvas, hand: 21 × [x, y, c], report} (the Hands view's points, RG3)
    feet_points: dict[str, Any] | None = None     # RG1: what the feet's read saw — {from, canvas, foot: [big toe, small toe, heel], ankle, leg, floor, report}
    hand_note: str | None = None                  # RG1: why the last hand read failed (a sentence); None = fine or not read
    feet_note: str | None = None                  # RG1: why the last feet read failed
    body_fit_from: str | None = None              # CA1b (D104): the animation reference the body was last fitted to (an asset id); None = by hand
    mouth: dict[str, str] = Field(default_factory=dict)   # FB5 (D222 FQ5): the mouth chart — `closeup` (the head close-up the shapes are made on) and
                                                          # a shape key of MOUTH_SHAPES → its picture (the close-up with that mouth), each picked by hand
    body_points: dict[str, Any] | None = None     # proto01_UIcast CS1: SDPose's person on that reference ({canvas, pose, hand_left, hand_right, feet}) —
                                                  # the turn test's stance (S4), the skeleton bench's points (CS2)
    anim_ref_note: str | None = None              # S8: what the fit saw wrong in the reference's stance ("arms_close"); None = fine or not fitted
    anim_test_clip_id: str | None = None          # CA0: the last test animation of the reference (a turn on the spot, Wan Animate) — a clip id
    anim_test: AnimTestSettings | None = None     # RS2c (G2, Q16): the turn test's run form; None = the defaults
    set_run: SetRun | None = None                 # RS2b (G2, Q16): a place's set jobs' run forms (the fit, the Fills, the clean); None = the defaults
    mesh: MeshSettings | None = None              # RS2 (G2, Q16): the image → 3D run form's settings (the shell's, a prop's model's); None = the defaults
    fit: FitSettings | None = None                # D232: the body fit's settings (its run form); None = the defaults
    guide: GuideSettings | None = None            # D234: the guide's lens and hand fit (its rack); None = the defaults
    body_fit_report: dict[str, dict[str, float]] | None = None   # D232: the last fit's measures — the reference's value against the fitted figure's
    shell_asset_id: str | None = None             # CS2 (D136 U6): a character version's shell — the image → 3D model of its animation reference, the clay
    shell_from: str | None = None                 #   its figures are drawn in (bound to the skeleton); the reference it was made from (a newer one marks it stale)
    skeleton_how: SkeletonSettings | None = None  # S3 (D317): how the joints are read from that 3D model; None = the defaults. The joints stand on the body
    skeleton_read: dict[str, Any] | None = None   # S3: what the last reading found: {of, at, joints, off_cm, sides, lost}, to go back to and to see how sure
    poses: dict[str, Pose] = Field(default_factory=dict)   # AP1b (D141): the character's own poses, fitted to this body in the pose editor —
                                                  # by name; one named as a starter pose ("crouch") stands in for it on this character's figures
    model_asset_id: str | None = None             # D110 (PS2): a prop version's 3D model (a Catalogue mesh, image → mesh, stood upright)
    model_from: str | None = None                 # D110: the image it was made from (an asset id); another reference now marks it stale
    model_sides: dict[str, str] = Field(default_factory=dict)   # D282: the side pictures it was built from (empty: from one picture); others now mark it stale
    sides: PropSides | None = None                # D282: a prop version's four side pictures and how they are framed (sides.py)
    height_m: float | None = Field(None, gt=0.0, le=100.0)   # CW4 (03 §4): a prop's height in metres — its model is scaled to it in Stage (prefilled from its words)
    place_set: PlaceSet | None = None             # CW6 (04 §2; D143): a place version's set — fitted to its set picture, baked, filled (place_sets.py)
    pieces: list[StageObject] = Field(default_factory=list, max_length=200)   # PW3 (D275): what stands with the set (or makes the place alone), each in the place's frame
    pano: PlacePano | None = None                 # D279: a place all round — its panorama, its surface and each step's settings (panorama.py)
    basis: list[BasisPicture] | None = Field(None, max_length=24)   # D295: what the models are shown of it, in this order; None = its reference set
    derived_from: str | None = None
    from_idea: IdeaRef | None = None              # CW1 (D136 U1): the idea and variant *Keep ▶* made this version from (the idea records it too)
    created_at: str = Field(default_factory=utc_now)
    locked_at: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _from_stub(cls, data: Any) -> Any:
        """Schema 1 (and a client still sending `stub`): the stub is the appearance; the label defaults to the id."""
        if isinstance(data, dict):
            data = dict(data)
            stub = data.pop("stub", None)
            if isinstance(stub, str) and "appearance" not in data:
                data["appearance"] = stub
            if not str(data.get("label") or "").strip():
                data["label"] = data.get("id") or ""
        return data

    @property
    def stub(self) -> str:
        """The clause a mention of this version carries (loom R112) — since D93 (B4) the composed sheet."""
        return compose_sheet(self)


def _clause(s: str | None) -> str:
    return (s or "").strip().strip(",;").rstrip(".").strip()


_WORN = re.compile(r"(?i)^(wearing|in|dressed|clad)\b")


def compose_sheet(v: ProfileVersion, shot: Any = None, name: str = "", cls: str = "character") -> str:
    """D93 (B4) the composition rule — one clause, its parts joined by ", ": the appearance; the outfit (this shot's when it has one, else
    the sheet's; "wearing …" unless it says so itself); the bound colours as "<HEX> <object>" (those without an object are not sent); the
    marks; this shot's line. Empty → the name (the model then sees only the name, and the card says so). The shared cases in
    tests/fixtures/sheet_compose.json hold the client's copy (frontend generate/sheet.ts) to the same rule. D93 (C6): a place or a prop
    wears nothing — its outfit (the sheet's or a shot's) is not sent; the appearance is its look, the colours and marks apply."""
    worn = cls == "character"
    outfit = (_clause(getattr(shot, "outfit", "") if shot is not None else "") or _clause(v.outfit)) if worn else ""
    colours = ", ".join(f"{c.hex.upper()} {_clause(c.object)}" for c in v.colours if c.hex and _clause(c.object))   # M1: a colour not picked yet is not sent
    parts = [_clause(v.appearance), outfit if not outfit or _WORN.match(outfit) else f"wearing {outfit}", colours, _clause(v.marks),
             _clause(getattr(shot, "note", "") if shot is not None else "")]
    return ", ".join(p for p in parts if p) or name.strip()


class Profile(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = PROFILE_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("prf"))
    name: str
    cls: ProfileClass = "character"
    current: str
    versions: list[ProfileVersion] = Field(default_factory=list)
    voice_id: str | None = None                   # CN2: the character's voice (story/voices/) — the Flow's lines of this speaker take it
    revision: int = 0
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)

    @model_validator(mode="before")
    @classmethod
    def _migrate(cls, data: Any) -> Any:
        """D93 (B4): a schema-1 record reads as schema 2 (each version's stub → its appearance, ProfileVersion._from_stub); CS1 (S3): a
        schema-2 record's bodies read as the adult dummy's (body.rebase_body); nothing is written by a read — the next save writes the new
        shape."""
        if isinstance(data, dict) and int(data.get("schema_version") or 1) < PROFILE_SCHEMA_VERSION:
            from .body import rebase_body
            versions = data.get("versions")
            if isinstance(versions, list):
                data = {**data, "versions": [{**v, "body": rebase_body(v["body"])} if isinstance(v, dict) and isinstance(v.get("body"), dict) else v
                                             for v in versions]}
            data = {**data, "schema_version": PROFILE_SCHEMA_VERSION}
        return data

    def version(self, vid: str | None = None) -> ProfileVersion:
        want = vid or self.current
        v = next((x for x in self.versions if x.id == want), None)
        if v is None:
            raise KeyError(f"profile {self.id} has no version {want}")
        return v


def check_profile(p: Profile) -> None:
    if not p.name.strip():
        raise ValueError("a profile needs a name")
    ids = [v.id for v in p.versions]
    if not ids or len(set(ids)) != len(ids):
        raise ValueError("a profile has at least one version and their ids are unique")
    if p.current not in ids:
        raise ValueError(f"current version {p.current} is not one of the versions")
    if p.cls != "character" and any(v.body is not None for v in p.versions):
        raise ValueError("only a character has a body (CA0) — a place or a prop has none")
    if p.cls != "prop" and any(v.model_asset_id is not None for v in p.versions):
        raise ValueError("only a prop has a 3D model (D110) — a character has its body, a place its set")
    if p.cls != "prop" and any(v.sides is not None for v in p.versions):
        raise ValueError("only a prop has side pictures (D282)")
    if p.cls != "place" and any(v.pieces for v in p.versions):
        raise ValueError("only a place has pieces (D275)")
    if p.cls != "place" and any(v.place_set is not None for v in p.versions):
        raise ValueError("only a place has a set (CW6)")


# ---- shots (SY2, 17 §3c) ------------------------------------------------------------------------------------------------------------
class ShotTake(BaseModel):
    """Something tried for a shot version: an image (a stage-shot result, a Catalogue image) or a clip; the version picks one of each."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["image", "clip"]
    id: str
    at: str = Field(default_factory=utc_now)
    source: Literal["made", "bin"] = "made"       # D259 (proto04_UI UQ2): "bin" — a picture or clip brought from the Bin, not made for the shot (not of its clay)


class Animatic(BaseModel):
    """C3 (D181, 04 §4.3, §4.6; Q6): Record ▶'s clip — the scene's lit clay through the shot's camera over its range, frame-stepped on the
    CPU; stamped with the scene's revision so the row can say *stale*. The storyboard's first deliverable; Episode cuts it (U7) when the
    version has no clip of its own."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    clip_id: str
    asset_id: str | None = None                   # the proxy's Catalogue asset (the Bin's tile, the row's player)
    frames: int
    fps: int
    size: dict[str, int] = Field(default_factory=dict)
    stage_id: str
    stage_revision: int
    recorded_at: str = Field(default_factory=utc_now)


# ---- RS4c (D197, proto02 01 §5.4; PG9): the forms a shot is made with, kept on its version — the Still's (Clay), the stage clip's and Image
# to video's (Process). They lived in the browser (the Still's and the clip's not even across a reload; Image to video's once per project).
# Every field is a form's own; the job's recipe checks the values at submit, these only keep them. Unknown fields are refused.
class StillRef(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    asset_id: str
    note: str | None = Field(None, max_length=500)


class StillSettings(BaseModel):
    """Clay's Still: the method, the model (none: the method's measured default), the words, the references, the count and the tier."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    method: str = Field("clay", max_length=40)
    model_id: str | None = None
    te_id: str | None = Field(None, max_length=120)   # RS6j (D31): the model's encoder (none: its preset's)
    prompt_text: str = Field("", max_length=4000)
    refs: list[StillRef] = Field(default_factory=list, max_length=16)
    count: int = Field(1, ge=1, le=8)
    tier: Literal["draft", "full"] = "draft"
    use_as_is: bool = False


class ClipSettings(BaseModel):
    """Process's stage clip: LTX's IC-LoRA on a pass (`guided`, depth or pose) or Wan Animate on the pose (`animate`), and its start frame."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    method: Literal["guided", "animate"] = "guided"
    guide: Literal["depth", "pose"] = "depth"
    start: str | None = None
    preset: str = Field("draft", max_length=40)     # RS6g (A38): the model's preset, the guide's strength and the seed, as the clip runs them
    strength: float = Field(1.0, ge=0.2, le=2.0)
    seed: int = Field(0, ge=0)


class I2VBeat(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    frame: int = Field(ge=0)
    asset_id: str
    strength: float = Field(ge=0, le=1)


class I2VCamera(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    move: str = Field(max_length=40)
    speed: float = Field(1.0, ge=0, le=4)


class I2VSettings(BaseModel):
    """Process's Image to video panel, as the panel holds it (`animateStore.AnimPanel`)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    start: str | None = None
    end: str | None = None
    prompt: str = Field("", max_length=4000)
    negative: str = Field("", max_length=4000)
    use_negative: bool = False
    model_id: str = Field("", max_length=120)
    preset: str = Field("draft", max_length=40)
    steps: int | None = Field(None, ge=1, le=200)
    cfg: float | None = Field(None, ge=0, le=30)
    shift: float | None = Field(None, ge=0, le=30)
    split: int | None = Field(None, ge=1, le=59)    # RS6i (B13): Wan's preset values, as the panel holds them
    cfg_low: float | None = Field(None, ge=0, le=30)
    lora_high: bool | None = None
    lora_low: bool | None = None
    tier: Literal["draft", "hd", "custom"] = "draft"
    orientation: Literal["landscape", "portrait", "square"] = "landscape"
    width: int = Field(832, ge=64, le=4096)
    height: int = Field(480, ge=64, le=4096)
    frames: int = Field(81, ge=1, le=2000)
    fps: int = Field(16, ge=1, le=120)
    seed_mode: Literal["random", "fixed", "increment"] = "random"
    seed: int = Field(1, ge=0)
    count: int = Field(1, ge=1, le=16)
    beats: list[I2VBeat] = Field(default_factory=list, max_length=32)
    camera: I2VCamera | None = None
    loras: list[LoraRef] = Field(default_factory=list, max_length=4)   # D198: Wan's slots, each on its expert


class ShotSettings(BaseModel):
    """RS4c: a version's kept forms — none of a part: the form's defaults (nothing kept yet)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    still: StillSettings | None = None
    clip: ClipSettings | None = None
    i2v: I2VSettings | None = None


class ShotKeyPicture(BaseModel):
    """D246 (KY2): a picture of a shot key — drawn from its passes by the Still's model (`drawn`) or saved from Edit (`edited`); D259: a
    picture of the Bin given to it (`bin`, not of its clay); `stamp` the key's clay stamp it was made from (a key taken again since leaves it
    behind its clay)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    asset_id: str
    kind: Literal["drawn", "edited", "bin"] = "drawn"
    stamp: str = Field("", max_length=128)
    made_at: str = Field(default_factory=utc_now)


SHOT_KEY_SURFACE = "shot_key"                      # D246 (KY2): origin.surface of a key drawn by the Still's model — payload {shot_id, version, key_id}


class ShotKey(BaseModel):
    """D246 (KY1, proto04_keys): a moment of the shot's blocking kept as a key of the version — its frame on the scene's timeline, the
    camera it was taken through, the scene's passes there (assets, as the Still's), and the clay's stamp at that frame as the page
    sampled it (a key whose clay changed since shows out of date). Drawn from the clay, or — the author's choice (KQ5) — from a sketch
    layer's drawing at that frame. KY2 draws it into a picture."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("key"))
    frame: int = Field(0, ge=0)
    camera_id: str | None = None
    size: dict[str, int] | None = None
    passes: dict[str, str] = Field(default_factory=dict)          # pass name → asset id
    stamp: str = Field("", max_length=128)
    source: Literal["clay", "sketch"] = "clay"
    sketch_layer: str | None = Field(None, max_length=40)
    taken_at: str = Field(default_factory=utc_now)
    pictures: list[ShotKeyPicture] = Field(default_factory=list, max_length=32)   # KY2: its pictures, oldest first — its versions
    picture: str | None = None                     # KY2: the picture in use (an asset of `pictures`); None: the key is still clay
    strength: float | None = Field(None, ge=0.1, le=1.0)   # D252: how strongly a model holds it (None: its context's default; a shot's first key is held at 1)


SHOT_KEYS_MAX = 64
SHOT_FRAMES_MAX = 36_000                           # D304: ten minutes at 60 — a bound for a slip of the hand, not a length to aim at


class ShotMoment(BaseModel):
    """D304: a keyframe of the board standing at a frame of the shot; `strength`: how strongly a model holds it (None: its default)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    keyframe: str
    frame: int = Field(..., ge=0)
    strength: float | None = Field(None, ge=0.1, le=1.0)


class ShotTime(BaseModel):
    """D304 (proto05 14): a shot made from keyframes — its rate, its length and the moment each keyframe stands at, in the order of the
    frames. The first stands at 0; no two share a frame; none stands past the end."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    fps: int = Field(24, ge=8, le=60)
    frames: int = Field(..., ge=1, le=SHOT_FRAMES_MAX)
    moments: list[ShotMoment] = Field(..., min_length=1, max_length=SHOT_KEYS_MAX)

    @model_validator(mode="after")
    def _in_order(self) -> "ShotTime":
        self.moments = sorted(self.moments, key=lambda m: m.frame)
        at = [m.frame for m in self.moments]
        if at[0] != 0:
            raise ValueError("the shot begins with its first keyframe")
        if len(set(at)) != len(at):
            raise ValueError("two keyframes stand at the same moment")
        if at[-1] >= self.frames:
            raise ValueError("a keyframe stands past the end of the shot")
        if len({m.keyframe for m in self.moments}) != len(at):
            raise ValueError("a keyframe stands once in a shot")
        return self


class ShotVersion(BaseModel):
    """One version of a shot (loom R62): where it is made (a stage camera, or nothing — a clip from Animate), the frame and the one clip it
    owns, every take tried; `final` fixes the clip the Flow and the Episode bind (one per version, loom R166). `stage_revision` is the
    stage's revision when the frame or clip was taken — a later edit of the stage makes the version stale (advisory)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    state: VersionState = "open"
    stage_id: str | None = None
    camera_id: str | None = None
    stage_revision: int | None = None
    frame_asset_id: str | None = None
    clip_id: str | None = None
    takes: list[ShotTake] = Field(default_factory=list)
    derived_from: str | None = None
    created_at: str = Field(default_factory=utc_now)
    finalized_at: str | None = None
    recipe: ShotRecipe | None = None              # RC0 (D96, 05 §4): the steps that made the frame and the clip, their runs and stamps (shot_recipe.py)
    range: dict[str, int] | None = None           # U2 (D157, G6): the frames of its scene's timeline it covers {start, end}; None: the stage's range
    words: str = Field("", max_length=2000)       # U4d (G13): this shot only — the author's extra words for its pictures (shot_prompt.py)
    method: Literal["layered", "one_pass", "start_still", "speaking"] | None = None   # U6c (04 §4): how Performance makes it; None = layered
    stage_stamps: dict[str, str] | None = None    # D178 (W56): the stage as it read it, part by part (shot_graph.stage_stamps), at `stamps_revision`
    stamps_revision: int | None = None
    animatic: Animatic | None = None              # C3 (D181, §4.6, Q6): the lit clay recorded through the camera, a clip under the shot's home
    settings: ShotSettings | None = None          # RS4c (D197, PG9): the Still's, the stage clip's and Image to video's forms, kept on the version
    draft_graph_id: str | None = None             # K3b (D210, proto03 13): the version's draft — a node graph of the project's (`graphs/<id>.json`)
    post_graph_id: str | None = None              # K4b (D210, D204; proto03 14): the version's Post — a graph reading the draft's output (one way)
    keys: list[ShotKey] = Field(default_factory=list, max_length=SHOT_KEYS_MAX)   # D246 (KY1): the shot's keys, in frame order — one per frame
    key_seed: int | None = Field(None, ge=1, le=2**31 - 1)   # D248: the seed every key of the shot is drawn with (None: none drawn yet)
    time: ShotTime | None = None                  # D304: made from keyframes of the board, each at its moment (board_shots.py); None: a shot of today's version


def version_stage_stale(v: ShotVersion, stage: Any) -> bool:
    """D178 (W56): the version is stale when the stage moved on in a part it reads — its own camera and keys, the set and lights, a figure or
    a prop — not when another shot's camera moved (a scene's coverage). A version stamped before D178, or at another revision, reads the
    revision as before."""
    if stage is None or v.stage_id != stage.id or v.stage_revision is None or stage.revision <= v.stage_revision:
        return False
    if v.stage_stamps is not None and v.stamps_revision == v.stage_revision and v.camera_id:
        from .shot_graph import stage_stamps
        return stage_stamps(stage, v.camera_id) != v.stage_stamps
    return True


class Shot(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = SHOT_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("sht"))
    name: str
    owner_node: str | None = None                 # RC2a: the node that holds it (every shot has one; a shot made elsewhere is a Shot node outside the routes)
    current: str
    versions: list[ShotVersion] = Field(default_factory=list)
    revision: int = 0
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)

    def version(self, vid: str | None = None) -> ShotVersion:
        want = vid or self.current
        v = next((x for x in self.versions if x.id == want), None)
        if v is None:
            raise KeyError(f"shot {self.id} has no version {want}")
        return v


def check_shot(s: Shot) -> None:
    if not s.name.strip():
        raise ValueError("a shot needs a name")
    ids = [v.id for v in s.versions]
    if not ids or len(set(ids)) != len(ids):
        raise ValueError("a shot has at least one version and their ids are unique")
    if s.current not in ids:
        raise ValueError(f"current version {s.current} is not one of the versions")
    for v in s.versions:
        if (v.stage_id is None) != (v.camera_id is None):
            raise ValueError(f"version {v.id}: a stage source names both the stage and the camera")
        if v.range is not None and not (0 <= int(v.range.get("start", -1)) <= int(v.range.get("end", -2))):
            raise ValueError(f"version {v.id}: a range is {{start, end}} with 0 ≤ start ≤ end")


def next_camera_name(name: str, names: list[str]) -> str:
    """W32: a copy's name — the base with the next free number ("Camera 1" → "Camera 2"), not the name with a number added ("Camera 1 2",
    then "Camera 1 2 2"); a name of its own keeps it ("Wide" → "Wide 2")."""
    base = re.sub(r"\s+\d+$", "", name).strip() or "Camera"
    taken = [int(m.group(1)) for n in names if (m := re.fullmatch(rf"{re.escape(base)}\s+(\d+)", n))]
    return f"{base} {max([1, *taken]) + 1}"


def copy_scene(ws: Any, stage_id: str, name: str) -> Any:
    """RS3 (D197 Q2): a scene copied whole for another shot — its set, props, lights, figures, cameras and keys, its blocks, its range and
    length; not its rendered passes. RC2f's *Make its stage independent* and *Another angle* (a shot is its scene, strictly)."""
    from .stages import StageStore
    stages = StageStore(ws)
    st = stages.get(stage_id)
    if st is None:
        raise KeyError(stage_id)
    copy = stages.create(name, dict(st.size))
    src = st.model_dump(mode="json")
    try:                                           # JF3 (review J6): every field a scene is made of (SCENE_COPIED) — the sketch and view layers were left behind
        return stages.put(copy.id, {"revision": copy.revision, **{k: src[k] for k in SCENE_COPIED}})
    except Exception:
        stages.delete(copy.id)                     # no empty stage left behind when the copy is refused
        raise


# JF3 (review J6): the fields copy_scene carries over — every Stage field but the record's own (id, name, revision, timestamps), what is
# rendered from it (passes) and where it is filed (group_id, purpose, bound); `size` goes through create(). tests/test_graph_fixes_jf3.py
# fails on a Stage field in neither list.
SCENE_COPIED = ("objects", "cameras", "active_camera", "keyframes", "tracks", "range", "length", "ambient", "sketch", "view_layers", "lanes", "from_keyframes")
SCENE_NOT_COPIED = ("schema_version", "id", "name", "size", "revision", "created_at", "updated_at", "passes", "group_id", "purpose", "bound")


def copy_camera(ws: Any, stage_id: str, camera_id: str) -> tuple[Any, Any]:
    """A camera of the stage copied as a new one ("Camera 1 2"), its keys with it — a shot's own camera (U2, G6: a camera serves one shot).
    (the stage as saved, the copy)."""
    from .stages import StageStore
    stages = StageStore(ws)
    st = stages.get(stage_id)
    cam = next((c for c in st.cameras if c.id == camera_id), None) if st is not None else None
    if st is None or cam is None:
        raise ValueError(f"the stage or its camera {camera_id} does not exist")
    copy = cam.model_copy(update={"id": new_id("cam"), "name": next_camera_name(cam.name, [c.name for c in st.cameras])})
    keys = dict(st.keyframes or {})
    camkeys = dict(keys.get("camera") or {})
    if camera_id in camkeys:
        camkeys[copy.id] = [dict(x) if isinstance(x, dict) else x for x in camkeys[camera_id]]
    keys["camera"] = camkeys
    st = stages.put(st.id, {"revision": st.revision, "cameras": [*[c.model_dump() for c in st.cameras], copy.model_dump()], "keyframes": keys})
    return st, copy


FORMAT_GRID = 32                                  # the video models' size grids (Wan ×16, LTX ×32, 11 §3c): a Full clip is 1920×1088 or 1920×1056


def below_format(clip_w: int, clip_h: int, fmt_w: int, fmt_h: int) -> bool:
    """A clip smaller than the project format beyond the video models' grid (11 §3c: LTX Full is 1920×1088 → 1080, the export crops) —
    D125: a delivery note of the export's checklist, not a reason to refuse *Mark final*."""
    return abs(clip_w - fmt_w) > FORMAT_GRID or abs(clip_h - fmt_h) > FORMAT_GRID


def finalize_reason(v: ShotVersion, clip_w: int | None, clip_h: int | None, fmt_w: int, fmt_h: int) -> str | None:
    """Why the version cannot be marked final, or None. D125 (#6): approval is the author's decision at any size — the version needs its
    clip, and a clip below the project format is the export checklist's note (`below_format`), not a refusal: no video route renders the
    format (Wan HD 1280×720, LTX HD 1280×704, finals at the pose-driven model's size), so the old size gate left nothing to approve. fps
    is conformed at export (D27). `fmt_w` / `fmt_h` stay in the signature for the callers."""
    del fmt_w, fmt_h
    if v.state == "final":
        return None
    if not v.clip_id:
        return "no clip yet — Make clip ▸, then use a take as its clip"
    if clip_w is None or clip_h is None:
        return f"clip {v.clip_id} is gone"
    return None


# ---- the flow (SY3, 17 §3d) ----------------------------------------------------------------------------------------------------------
# U2 (D157, G5): one Shot node type — a Dialogue is a Shot with lines. A file or a client naming `dialogue` reads as `shot` (node_type).
NodeType = Literal["start", "hub", "choice", "condition", "action", "shot", "jump", "comment"]
NODE_TYPES: tuple[str, ...] = ("start", "hub", "choice", "condition", "action", "shot", "jump", "comment")
VISUAL_TYPES = ("shot",)                           # the nodes that bind a shot (loom R134)
VISUAL_LABEL = {"shot": "Shot"}                    # D125 (#4): the name of an untitled visual node's shot


def node_type(t: str) -> str:
    """U2 (G5): a node type as loom2 keeps it — the Dialogue of before D157 is a Shot (its lines kept)."""
    return "shot" if t == "dialogue" else t


def has_lines(n: Any) -> bool:
    """U2 (G5): a Shot with words to speak — what "a Dialogue node" meant before (voicing, lip-sync, the speakers, the board's Lines)."""
    return n is not None and n.type == "shot" and any(ln.text.strip() for ln in n.lines)
FLOW_PORTS = ("out", "then", "else")               # plus "opt:<option id>" on a Choice


class FlowLine(BaseModel):
    """One line of a Dialogue node: the speaker is a profile (its mention), the text the line (loom R152: the subtitles come from these)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    speaker: str | None = None
    text: str = ""
    audio_asset_id: str | None = None             # CN2 (19 §3b): the spoken line — an audio asset, set by the tts job
    audio_text: str | None = None                 # the text it was spoken from (≠ text: stale — voice it again)
    speed: float | None = Field(None, ge=0.5, le=2.0)   # RS4b (D197 Q19, A41): the line's pace on the draft tier (none: 1.0); the cloning tier speaks at its own
    audio_speed: float | None = None              # the pace it was spoken at on the draft tier (none: not known — an older line, or the cloning tier)


def line_stale(ln: FlowLine) -> bool:
    """A voiced line its record no longer matches: its words changed, or (RS4b) its pace since the draft tier spoke it."""
    return bool(ln.audio_asset_id) and (ln.audio_text != ln.text.strip() or (ln.audio_speed is not None and (ln.speed or 1.0) != ln.audio_speed))


class FlowOption(BaseModel):
    """A Choice's option: its own out-port (`opt:<id>`), an optional requirement on a variable, the variables it sets (loom R135)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("opt"))
    label: str = ""
    require: dict[str, Any] | None = None          # {var, value}
    set: list[dict[str, Any]] = Field(default_factory=list)   # [{var, value}]


class FlowCondition(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    var: str = ""
    op: Literal["eq", "ne"] = "eq"
    value: bool | str = True


class FlowNode(BaseModel):
    """One node of the flow, one file (loom R139). The fields a type uses: Dialogue `lines` (+ its shot), Shot its shot, Choice
    `options`, Condition `cond`, Action `set`, Jump `target`, Comment `text`; Start and Hub carry a title. RC2a: `shot_id` /
    `shot_version` are the id and current version of the shot inside the node's file (`NodeRecord`)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = FLOW_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("node"))
    type: NodeType = "shot"
    title: str = ""
    lines: list[FlowLine] = Field(default_factory=list)
    options: list[FlowOption] = Field(default_factory=list)
    cond: FlowCondition | None = None
    set: list[dict[str, Any]] = Field(default_factory=list)
    target: str | None = None
    text: str = ""
    shot_id: str | None = None
    shot_version: str | None = None
    board_group_id: str | None = None             # D90 (02 §4.2): the node's board — an album group (references, mood, places); its cover on the card
    place_id: str | None = None                   # D93 (C7): where — a Cast place (Dialogue / Shot nodes); Make frame links Generate's scene to it
    beat_id: str | None = None                    # D125 (S4): the spine beat it was made from (Make the Flow from the spine skips a beat already made)
    speaker_versions: dict[str, str] = Field(default_factory=dict)   # D93 follow-up: a speaker's pinned version (profile id → version id); absent = current — Make frame uses it unless the shot's stage binds another
    colour: str | None = None
    scene_id: str | None = None                   # RC2c: the scene group it is framed in (`story/flow/scenes.json`)
    own: list[Literal["cast"]] = Field(default_factory=list)   # RC2f: the parts it keeps for itself in its scene (else linked: the scene's)
    revision: int = 0
    created_at: str = Field(default_factory=utc_now_fine)   # JF6 (J37): the order shots are made in
    updated_at: str = Field(default_factory=utc_now)

    @field_validator("type", mode="before")
    @classmethod
    def _one_shot_type(cls, v: Any) -> Any:
        return node_type(v) if isinstance(v, str) else v


class FlowEdge(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True, populate_by_name=True)
    from_: str = Field(alias="from")
    port: str = "out"
    to: str


class FlowPlacement(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    x: float = 0.0
    y: float = 0.0


class FlowGraph(BaseModel):
    """The thin index (loom R139): where the nodes sit, the edges, the start — rebuilt from the node files when missing or disagreeing."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = FLOW_SCHEMA_VERSION
    nodes: list[FlowPlacement] = Field(default_factory=list)
    edges: list[FlowEdge] = Field(default_factory=list)
    start: str | None = None
    revision: int = 0
    updated_at: str = Field(default_factory=utc_now)


class ShotPart(BaseModel):
    """RC2a: a Dialogue or Shot node's shot, kept in the node's file — its versions, the current one (the version the node shows) and its
    own revision (the shot's edits are guarded apart from the node's). The `sht_*` id stays: finals, cuts, job origins and Catalogue
    manifests name it."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("sht"))
    current: str = "v1"
    versions: list[ShotVersion] = Field(default_factory=lambda: [ShotVersion(id="v1")])
    revision: int = 0
    created_at: str = Field(default_factory=utc_now_fine)   # JF6 (J37): the order shots are made in
    updated_at: str = Field(default_factory=utc_now)

    def version(self, vid: str | None = None) -> ShotVersion:
        want = vid or self.current
        v = next((x for x in self.versions if x.id == want), None)
        if v is None:
            raise KeyError(f"shot {self.id} has no version {want}")
        return v

    def untouched(self) -> bool:
        """One open version with nothing in it — no source, frame, clip, take or run: a node's fresh shot, dropped or replaced freely."""
        if len(self.versions) != 1:
            return False
        v = self.versions[0]
        return v.state == "open" and not (v.stage_id or v.frame_asset_id or v.clip_id or v.takes or v.time or (v.recipe and any(s.runs for s in v.recipe.steps)))


class NodeRecord(FlowNode):
    """RC2a: a node's file — the node and, for a Dialogue or Shot node, its shot (one record, so the two pointers that could disagree
    before are gone). `shot_id` / `shot_version` are written beside it for readers of the file; a file before RC2a (schema 1) keeps its
    pointers until the migration joins the shot."""
    shot: ShotPart | None = None

    @model_validator(mode="after")
    def _sync(self) -> NodeRecord:
        if self.shot is not None:
            self.shot_id, self.shot_version = self.shot.id, self.shot.current
        elif self.schema_version >= 2:
            self.shot_id = self.shot_version = None
        return self

    def as_node(self) -> FlowNode:
        return FlowNode.model_validate({**self.model_dump(exclude={"shot"}), "shot_id": self.shot.id if self.shot else None,
                                        "shot_version": self.shot.current if self.shot else None})

    def as_shot(self) -> Shot:
        if self.shot is None:
            raise KeyError(f"node {self.id} has no shot")
        p = self.shot
        return Shot(id=p.id, name=self.title.strip() or VISUAL_LABEL.get(self.type, "Shot"), owner_node=self.id, current=p.current, versions=p.versions,
                    revision=p.revision, created_at=p.created_at, updated_at=p.updated_at)


# ---- scene groups (RC2c, proto01_animate 31 §3b) ----------------------------------------------------------------------------------------
SCENES_SCHEMA_VERSION = 3                          # U2 (D157, G6): 2 — a scene owns its stage (`Scene.stage_id`); U4: 3 — every shot a camera of its own on it


class Scene(BaseModel):
    """RC2c (D96, 05 §3): a scene group — a frame around Shots in the Flow (a dialogue in shot / reverse-shot is several Shots, one
    scene). A node names its scene (`FlowNode.scene_id`); the scene keeps its name, colour and what its Shots share (RC2f)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("scn"))
    name: str
    colour: str | None = None
    cast_versions: dict[str, str] = Field(default_factory=dict)   # RC2f: the versions its Shots wear (linked); a node with `own` cast keeps its own
    stage_id: str | None = None                   # U2 (D157, G6): the scene's stage — its shots are cameras on it
    words: str = Field("", max_length=1000)       # U4d (G13): the scene's words for its shots' pictures — time of day, weather, the air
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


class SceneBook(BaseModel):
    """`story/flow/scenes.json`: the scene records (their members are the nodes that name them)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = SCENES_SCHEMA_VERSION
    scenes: list[Scene] = Field(default_factory=list)
    revision: int = 0


class StaleScenes(ValueError):
    """The client's change is based on an older revision of the scenes (→ 409)."""


# ---- Shot templates (RC2e, 06 O2) -------------------------------------------------------------------------------------------------------
SHOT_TEMPLATES_SCHEMA_VERSION = 1


class TemplateLine(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    speaker: str | None = None
    text: str = ""


class TemplateCamera(BaseModel):
    """A template's camera — its lens, its place and its keys as they were on the source stage (a new camera on the stage it is used on)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    name: str = "Camera"
    pos: list[float]
    target: list[float]
    roll: float = 0.0
    focal_mm: float = 35.0
    sensor_mm: float = 36.0
    keys: list[dict[str, Any]] = Field(default_factory=list)


class ShotTemplate(BaseModel):
    """RC2e (06 O2: "saved templates in the Library, like ComfyUI's workflow templates"): a Shot kept to start others from — its kind, its
    lines (the words, not the voice), its line, its route and its camera. The scene's parts (the stage, the place, the cast) come from where
    it is used."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("stp"))
    name: str
    node_type: Literal["shot"] = "shot"              # U2 (G5): one Shot node type (a template of a Dialogue keeps its lines)

    @field_validator("node_type", mode="before")
    @classmethod
    def _one_shot_type(cls, v: Any) -> Any:
        return node_type(v) if isinstance(v, str) else v
    lines: list[TemplateLine] = Field(default_factory=list)
    text: str = ""
    route: str | None = None
    camera: TemplateCamera | None = None
    from_node: str | None = None
    created_at: str = Field(default_factory=utc_now)


class ShotTemplateBook(BaseModel):
    """`story/shot_templates.json` — the World's Shot templates (its *Presets*, beside the Library and the saved panels)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = SHOT_TEMPLATES_SCHEMA_VERSION
    templates: list[ShotTemplate] = Field(default_factory=list)
    revision: int = 0


def node_ports(n: FlowNode) -> list[str]:
    """The out-ports a node offers: a Choice one per option, a Condition then / else, a Jump and a Comment none, the rest one."""
    if n.type == "choice":
        return [f"opt:{o.id}" for o in n.options]
    if n.type == "condition":
        return ["then", "else"]
    if n.type in ("jump", "comment"):
        return []
    return ["out"]


def validate_flow(graph: FlowGraph, nodes: dict[str, FlowNode], variables: list[str], shots: dict[str, Shot] | None = None) -> list[dict[str, Any]]:
    """Advisory problems (17 §3d): no Start / several, a Choice without options, a dangling edge or Jump, an edge from a port the node
    does not have, an unreachable node, a visual node without a shot or with a non-final version, a variable nobody declared."""
    out: list[dict[str, Any]] = []
    starts = [n for n in nodes.values() if n.type == "start"]
    if not starts:
        out.append({"code": "no_start", "node_id": None, "message": "no Start node — the play has nowhere to begin"})
    elif len(starts) > 1:
        for n in starts[1:]:
            out.append({"code": "many_starts", "node_id": n.id, "message": "a second Start — one flow has one entry"})
    for e in graph.edges:
        if e.from_ not in nodes or e.to not in nodes:
            out.append({"code": "dangling_edge", "node_id": e.from_ if e.from_ in nodes else None, "message": f"an edge to or from a node that is gone ({e.from_} → {e.to})"})
        elif e.port not in node_ports(nodes[e.from_]):
            out.append({"code": "bad_port", "node_id": e.from_, "message": f"{nodes[e.from_].title or e.from_}: no port {e.port!r}"})
    for n in nodes.values():
        if n.type == "choice" and not n.options:
            out.append({"code": "no_options", "node_id": n.id, "message": f"{n.title or 'a Choice'} has no options"})
        if n.type == "jump" and (not n.target or n.target not in nodes):
            out.append({"code": "dangling_jump", "node_id": n.id, "message": f"{n.title or 'a Jump'} points at nothing"})
        if n.type == "condition" and n.cond and n.cond.var and n.cond.var not in variables:
            out.append({"code": "unknown_var", "node_id": n.id, "message": f"{n.title or 'a Condition'} reads {n.cond.var!r}, not a World variable"})
        for s in n.set:
            if s.get("var") and s["var"] not in variables:
                out.append({"code": "unknown_var", "node_id": n.id, "message": f"{n.title or n.type} sets {s['var']!r}, not a World variable"})
        for o in n.options:
            if o.require and o.require.get("var") and o.require["var"] not in variables:
                out.append({"code": "unknown_var", "node_id": n.id, "message": f"option {o.label!r} requires {o.require['var']!r}, not a World variable"})
            for s in o.set:
                if s.get("var") and s["var"] not in variables:
                    out.append({"code": "unknown_var", "node_id": n.id, "message": f"option {o.label!r} sets {s['var']!r}, not a World variable"})
        if n.type in VISUAL_TYPES:
            if not n.shot_id:
                out.append({"code": "no_shot", "node_id": n.id, "message": f"{n.title or n.type} has no shot — bind or spawn one"})
            elif shots is not None:
                sh = shots.get(n.shot_id)
                if sh is None:
                    out.append({"code": "shot_gone", "node_id": n.id, "message": f"{n.title or n.type}: its shot {n.shot_id} is gone"})
                else:
                    try:
                        v = sh.version(n.shot_version)
                        if v.state != "final":
                            out.append({"code": "shot_open", "node_id": n.id, "message": f"{n.title or n.type}: {sh.name} {v.id} is not final yet (advisory)"})
                    except KeyError:
                        out.append({"code": "shot_gone", "node_id": n.id, "message": f"{n.title or n.type}: {sh.name} has no version {n.shot_version}"})
    # reachability from the start (Jumps count as edges; Comments are never reached and never flagged)
    if starts:
        seen: set[str] = set()
        todo = [starts[0].id]
        while todo:
            cur = todo.pop()
            if cur in seen or cur not in nodes:
                continue
            seen.add(cur)
            for e in graph.edges:
                if e.from_ == cur and e.to in nodes:
                    todo.append(e.to)
            if nodes[cur].type == "jump" and nodes[cur].target in nodes:
                todo.append(nodes[cur].target)   # type: ignore[arg-type]
        for n in nodes.values():
            if n.id not in seen and n.type != "comment":
                out.append({"code": "unreachable", "node_id": n.id, "message": f"{n.title or n.type} cannot be reached from the Start"})
    return out


# ---- coverage (loom kb-loom-p1 §7.1) ---------------------------------------------------------------------------------------------
SHOTS: list[tuple[str, str]] = [("close-up", "a close-up of the face"), ("portrait", "a head-and-shoulders portrait"),
                                ("waist-up", "a waist-up medium shot"), ("full-body", "a full-body shot")]
ANGLES: list[tuple[str, str]] = [("front", "seen from the front"), ("three-quarter left", "a three-quarter view from the left"),
                                 ("three-quarter right", "a three-quarter view from the right"), ("profile left", "in profile from the left"),
                                 ("profile right", "in profile from the right"), ("back", "seen from behind")]
EXPRESSIONS: list[str] = ["neutral", "smile", "serious", "sad", "surprised"]
_SHOT = dict(SHOTS)
_ANGLE = dict(ANGLES)
_A = [a for a, _ in ANGLES]
FRONT3 = _A[:3]                                   # front and the two three-quarters
FRONT5 = _A[:5]                                   # … and the two profiles

# a preset is rows of (shot, angles, expressions, seeds); its cells are the product (loom R111: matched to how much detail the asset needs)
PRESETS: dict[str, dict[str, Any]] = {
    "comprehensive": {"label": "Comprehensive", "hint": "every cell, several seeds — a main character", "rows": [
        ("close-up", FRONT5, EXPRESSIONS, 1), ("close-up", FRONT3, ["neutral", "smile", "serious"], 1),
        ("portrait", FRONT5, EXPRESSIONS, 1), ("waist-up", _A, ["neutral", "smile", "serious"], 1), ("full-body", _A, ["neutral"], 2)]},
    "full": {"label": "Full coverage", "hint": "the default for a main or supporting character", "rows": [
        ("close-up", FRONT3, ["neutral", "smile", "serious"], 1), ("close-up", _A[3:5], ["neutral"], 1),
        ("portrait", _A[:4], ["neutral", "smile"], 1), ("portrait", ["front"], ["sad", "surprised"], 1),
        ("waist-up", _A, ["neutral"], 1), ("waist-up", FRONT3, ["smile"], 1), ("full-body", [*FRONT3, "back"], ["neutral"], 1),
        ("close-up", ["front"], ["neutral"], 2)]},
    "portrait": {"label": "Portrait-heavy", "hint": "dialogue-led characters: faces and expressions", "rows": [
        ("close-up", FRONT5, EXPRESSIONS, 1), ("portrait", FRONT3, ["neutral"], 1), ("waist-up", ["front"], ["neutral"], 1)]},
    "fullbody": {"label": "Full-body / outfit", "hint": "costume and proportions", "rows": [
        ("full-body", _A, ["neutral"], 2), ("waist-up", _A, ["neutral", "smile", "serious"], 1), ("portrait", _A, ["neutral"], 1),
        ("close-up", FRONT3, ["neutral", "smile"], 1)]},
    "npc": {"label": "NPC-lite", "hint": "a bit part: enough to recognise", "rows": [
        ("close-up", FRONT3, ["neutral", "smile"], 1), ("portrait", FRONT3, ["neutral"], 1), ("waist-up", FRONT5, ["neutral"], 1),
        ("full-body", [*FRONT3, "back"], ["neutral"], 1)]},
}


def preset_cells(preset: str) -> list[dict[str, Any]]:
    """The cells of a preset in order: `{shot, angle, expression, take}` — `take` numbers the seeds of one cell."""
    rows = PRESETS.get(preset)
    if rows is None:
        raise ValueError(f"unknown preset {preset!r}; one of {', '.join(PRESETS)}")
    out = []
    for shot, angles, expressions, seeds in rows["rows"]:
        for a in angles:
            for e in expressions:
                for t in range(seeds):
                    out.append({"shot": shot, "angle": a, "expression": e, "take": t + 1})
    return out


def cell_sentence(cell: dict[str, Any]) -> str:
    """What a cell asks for, as the prompt's sentence: 'a waist-up medium shot, a three-quarter view from the left, neutral expression'."""
    return f"{_SHOT.get(cell['shot'], cell['shot'])}, {_ANGLE.get(cell['angle'], cell['angle'])}, {cell['expression']} expression"


def expand_spec(variant: str, model_id: str | None = None):
    """The model Expand, the animation references and an idea's clay run on in this build: D186 — the Make column's card when it names a
    FLUX.2-family model that takes references (it draws the same person from the hero); else the one that renders a stage's clay
    reference (D78 — Klein 9B under `full`, 4B under `open`, measured at 12 s warm); failing that, the variant's t2i default."""
    pick = registry.get(model_id or "")
    if pick is not None and pick.graph in registry.FLUX_GRAPHS and pick.recipes.t2i and pick.inputs.refs_max >= 1 and registry.offered(pick, variant):
        return pick
    for spec in registry.stage_specs():
        if spec.recipes.stage == "clay" and registry.offered(spec, variant):
            return spec
    return registry.get(registry.default_model("t2i"))


def part_spec(variant: str, model_id: str | None = None):
    """D190: the model a hand or feet picture is made on — the skeleton panel's card, any text-to-image model the build offers (the picture
    is made from words alone, no references); none named, the clay-reference model (E62 a measured Klein 9B for the clean close-up)."""
    pick = registry.get(model_id or "")
    if pick is not None and pick.recipes.t2i and registry.offered(pick, variant):
        return pick
    return expand_spec(variant)


def plan_expand(profile: Profile, version: ProfileVersion, preset: str, variant: str, *, seeds_per_cell: int = 1, width: int, height: int,
                style_id: str | None = None, tier: str | None = None, group_id: str) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """One T2I recipe per cell (× seeds), each with the hero as reference 1 and the cell's sentence after the stub, and the job origin that
    places the result on the candidates group and records the cell (17 §3b). The style is resolved by the queue like any submit."""
    if version.state != "open":
        raise ValueError(f"version {version.id} is locked — expand a new version")
    if not version.hero_asset_id:
        raise ValueError("the version has no hero image yet — make one the hero first")
    spec = expand_spec(variant)
    if spec is None:
        raise ValueError("no model to expand with in this build")
    out = []
    stub = compose_sheet(version, name=profile.name)                    # D93 (B4): the version's sheet, composed
    for cell in preset_cells(preset):
        for s in range(max(1, int(seeds_per_cell))):
            c = {**cell, "take": (cell["take"] - 1) * max(1, int(seeds_per_cell)) + s + 1}
            recipe = {"kind": "t2i", "model_id": spec.id, "prompt_mode": "text", "prompt_text": f"{stub}. {cell_sentence(c)}.",
                      "width": width, "height": height, "seeds": [0], "refs": [{"asset_id": version.hero_asset_id, "note": profile.name}],
                      "style_id": style_id, "tier": tier}
            origin = {"suite": "story", "surface": "expand", "ref": profile.id, "payload": {"version": version.id, "cell": c, "group_id": group_id, "preset": preset}}
            out.append((recipe, origin))
    return out


BODY_FIT_SURFACE = "body_fit"                    # CA1b (D104): origin.surface of a keypoints job that fits a version's body; payload {version}
HAND_FIT_SURFACE = "hand_fit"                    # RG1 (D187): origin.surface of a keypoints job reading a version's hand picture; payload {version, from}
FEET_FIT_SURFACE = "feet_fit"                    # RG1 (D188): … its feet picture (else its A-pose side view); payload {version, from}
PART_FIT_SURFACES = {HAND_FIT_SURFACE: "hand", FEET_FIT_SURFACE: "feet"}


def part_words(v: ProfileVersion, part: str) -> str:
    """RG1 (Q4): a hand or feet picture's words — the author's own, else the sheet's clauses about the hand or the feet (hands.sheet_words)."""
    from .hands import sheet_words
    own = (v.hand_words if part == "hand" else v.feet_words).strip()
    return own or sheet_words(v.appearance, v.outfit, v.marks, "hand" if part == "hand" else "feet")


def part_source(v: ProfileVersion, part: str) -> str | None:
    """RG1: the picture a hand or the feet are read from — the hand picture, the feet picture. D190: only what the author picked; the A-pose
    side view serves when it is picked as the feet picture (E62 c: a side-view figure reads its feet at 0.78–0.92)."""
    return v.hand_ref_asset_id if part == "hand" else v.feet_ref_asset_id


def part_fit_recipe(v: ProfileVersion, part: str) -> dict[str, Any]:
    """RG1 (E62 a, c): SDPose without person boxes, on the picture shrunk into its canvas (a hand to 30 %, a feet picture to 40 %; a full
    figure as it is), with BiRefNet's subject matte beside it (the fingers' widths, the floor)."""
    from .hands import FEET_INSET, HAND_INSET
    src = part_source(v, part)
    if not src:
        raise ValueError(f"make the {part} picture first: the {'hand is' if part == 'hand' else 'feet are'} read from it")
    whole = src in (v.anim_ref_asset_id, v.anim_ref_back_asset_id, v.anim_ref_side_asset_id)   # D190: an A-pose picked as the feet picture is a whole figure
    inset = 1.0 if whole else HAND_INSET if part == "hand" else FEET_INSET
    return {"kind": "keypoints", "asset_id": src, "boxes": False, "inset": inset, "matte": True}


def part_fit_origin(pid: str, vid: str, part: str, source: str) -> JobOrigin:
    return JobOrigin(suite="story", surface=HAND_FIT_SURFACE if part == "hand" else FEET_FIT_SURFACE, ref=pid, payload={"version": vid, "from": source})


def queue_part_fit(queue: Any, p: Any, vid: str, part: str) -> Any:
    """RG1: read a character version's hand (or feet) from its picture — one short keypoints job; the finisher writes the shape on the body.
    Returns the job."""
    if p.cls != "character":
        raise ValueError("only a character has hands and feet to read")
    v = p.version(vid)
    recipe = part_fit_recipe(v, part)
    return queue.submit(recipe, origin=part_fit_origin(p.id, v.id, part, recipe["asset_id"]))[0]


def body_fit_origin(pid: str, vid: str, fit: FitSettings | None = None, alone: bool = False) -> JobOrigin:
    """D232: the settings the fit runs with travel with the job (the finisher fits with what the form showed when it was queued). `alone`
    (D300, 3d): no 3D body is queued after it; the new version has a button of its own for that (D269)."""
    return JobOrigin(suite="story", surface=BODY_FIT_SURFACE, ref=pid, payload={"version": vid, "fit": (fit or FitSettings()).model_dump(), **({"alone": True} if alone else {})})


def body_fit_recipe(v: "ProfileVersion", asset_id: str) -> dict[str, Any]:
    """D232: the keypoint read of a body fit — the version's model and person box (FitSettings)."""
    f = v.fit or FitSettings()
    return {"kind": "keypoints", "asset_id": asset_id, "boxes": f.boxes, "box_threshold": f.box_threshold, "max_people": f.max_people,
            **({"model_id": f.model_id} if f.model_id else {})}


def fit_with(measured_of: Any, person: dict, body: Body, f: FitSettings | None) -> tuple[Body, dict[str, dict[str, float]]]:
    """D232 → D233: the body fitted to one person with the version's settings — `measured_of(person, c=…)` is reference_ratios; every value
    of the calculation the settings' (FitSettings.calc). ValueError as reference_ratios'."""
    from .body import fit_body
    c = (f or FitSettings()).calc()
    return fit_body(measured_of(person, c=c), body, body.locks, c=c)


def fit_if_untouched(queue: Any, p: Any, vid: str, asset_id: str) -> bool:
    """D161: the front the author picked for a character whose body was never touched is fitted at once (a keypoints job) — what a make's
    first result did before the pick was the author's. True when queued."""
    v = p.version(vid)
    if p.cls != "character" or v.body_fit_from is not None or (v.body is not None and v.body != Body()):
        return False
    queue.submit(body_fit_recipe(v, asset_id), origin=body_fit_origin(p.id, v.id, v.fit))
    return True


def shell_after_fit(queue: Any, p: Any, vid: str, variant: str | None) -> bool:
    """D183 (C2c): a character in Clay is its shell, always — so a body fitted queues the version's shell by itself (Pixal3D, the next job in
    the queue) when it has none, the reference allows one (D139) and the build offers an image → 3D; True when queued. The shell's own
    finisher writes it on the version when it lands."""
    from .models import registry
    v = p.version(vid)
    if p.cls != "character" or v.shell_asset_id or shell_blocked(v) is not None:
        return False
    try:
        recipe = mesh_recipe(v, v.anim_ref_asset_id, variant)                 # RS2: the version's own settings, as its run form shows them
    except ValueError:
        return False
    queue.submit(recipe, origin=shell_origin(p.id, v.id, v.anim_ref_asset_id))
    return True


PROP_MODEL_SURFACE = "prop_model"              # D110 (PS2): origin.surface of an image → mesh job made for a prop version; payload {version, from}


def prop_model_origin(pid: str, vid: str, source: str) -> JobOrigin:
    return JobOrigin(suite="story", surface=PROP_MODEL_SURFACE, ref=pid, payload={"version": vid, "from": source})


SHELL_SURFACE = "character_shell"              # CS2: origin.surface of an image → mesh job made for a character version's shell; payload {version, from}


def shell_blocked(v: ProfileVersion) -> str | None:
    """D139: why a character version's shell cannot be made from its animation reference now (None: it can). The shell is made only
    from an A-pose picture: arms held against the body come out fused to it, and no binding parts them again. The fit reads the stance
    (S8's check, from SDPose's own points)."""
    if not v.anim_ref_asset_id:
        return "make the animation reference first: the shell is made from it"
    if v.anim_ref_note == "arms_close":
        return ("the animation reference holds its arms against the body, and Pixal3D would make them part of it: draw the reference "
                "again in the A-pose (arms about 30° out), fit the body, then make the shell")
    if not v.body_points or v.body_fit_from != v.anim_ref_asset_id:
        return "fit the body to the animation reference first: the fit reads its stance, and the shell needs the A-pose"
    return None


ARMS_DOWN = ("the animation reference holds its arms against the body: the body is fitted only on an A-pose, with the fingers straight "
             "and spread (D140) — draw the reference again, then fit")


NOT_WHOLE = ("the animation reference does not show the whole figure, head to feet (the fit needs the nose, the neck, the hips and the "
             "ankles): pick or make one that does — Build's Make A-pose candidates ▶ frames the whole figure")
SEVERAL = ("the animation reference shows more than one figure (W11): Wan Animate would be given them all — pick or make one with the "
           "character alone")


def fit_blocked(v: ProfileVersion) -> str | None:
    """D140: why the body cannot be fitted to the version's animation reference now (None: it can) — only on an A-pose picture; an
    arms-down one is known once a fit has read it (the note). W9: so is one that is cut (no whole figure: "not_whole")."""
    if not v.anim_ref_asset_id:
        return "make the animation reference first: the body is fitted to it"
    return {"arms_close": ARMS_DOWN, "not_whole": NOT_WHOLE, "several": SEVERAL}.get(v.anim_ref_note or "")


def shell_from_arms_down(v: ProfileVersion) -> bool:
    """D139: the version's shell was made from the reference it has now, and that reference holds its arms against the body."""
    return bool(v.shell_asset_id and v.shell_from and v.shell_from == v.anim_ref_asset_id and v.anim_ref_note == "arms_close")


def shell_origin(pid: str, vid: str, source: str, skeleton: bool = False) -> JobOrigin:
    """`skeleton` (S3, D317): its joints are read as soon as it is made."""
    return JobOrigin(suite="story", surface=SHELL_SURFACE, ref=pid, payload={"version": vid, "from": source, **({"skeleton": True} if skeleton else {})})


def shell_box(catalogue: Any, v: ProfileVersion) -> list | None:
    """D196: the figure box (the matte's cut-out, D140) the version's shell was made with — the picture's soles; None without a shell."""
    rec = catalogue.get(v.shell_asset_id) if v.shell_asset_id else None
    box = (rec.params or {}).get("figure_box") if rec is not None else None
    return box if isinstance(box, list) else None


def with_sole(body: Body, points: dict[str, Any] | None, picture: str | None, shell_from: str | None, box: list | None,
              fit: FitSettings | None = None) -> Body:
    """D196: the body standing in its shell's shoes — the sole measured when the shell was made from the picture the body is fitted to,
    else 0 (no shell to meet, or one from another picture: the skeleton keeps the bare dummy's ankle). D233: the fit's sole settings."""
    from .body import sole_of
    sole = sole_of(points, box, body, (fit or FitSettings()).calc()) if picture and shell_from == picture else 0.0
    return body if body.sole == sole else Body.model_validate({**body.model_dump(), "sole": sole})


def model_source(v: ProfileVersion) -> str | None:
    """D110: the image a prop's model is made from — its animation reference (the prop alone, a three-quarter view), else its hero."""
    return v.anim_ref_asset_id or v.hero_asset_id


ANIM_REF_SURFACE = "anim_ref"                    # CA0: origin.surface of an animation-reference job; payload {version, side, group_id}
AnimRefSide = Literal["front", "back", "side", "hand", "feet"]   # RG1 (D187, D188): the hand and the feet pictures beside the A-pose
PART_PX = 1024                                   # RG1: a hand or feet picture is square at 1024² (E62 a measured it there: Klein 21–24 s warm)
ANIM_REF_HEIGHT = 720                            # CA0: the Draft height a reference's project frame is taken at


def _snap16(x: float) -> int:
    """A side as a multiple of 16, at least 64 — rounded half up, as `make.ts`'s `snap` (JavaScript's Math.round) does."""
    return max(64, math.floor(x / 16 + 0.5) * 16)


def anim_ref_frame(cls: str, side: str, fmt_width: int, fmt_height: int) -> tuple[int, int]:
    """RS0b (D177, proto02 PG22): the frame an animation reference is made at — the frame Make's reference framing sets (`make.ts` refFrame),
    so the buttons and Make agree: a character's A-pose (front, back, side) a 2:3 portrait of about the pixels of the project's frame at the
    Draft height (`to23`; FLUX.2 at 16:9 cut a standing figure at the thighs); a prop's view and a set picture the project's frame at that
    height; a hand or feet picture square at PART_PX."""
    if side in ("hand", "feet"):
        return PART_PX, PART_PX
    h = ANIM_REF_HEIGHT
    w = max(64, round(h * fmt_width / fmt_height / 16) * 16)                    # CA0's project frame, as the route always took it
    if cls != "character":
        return w, h
    tall = _snap16(math.sqrt(w * h * 3 / 2))
    return _snap16(tall * 2 / 3), tall


PROP_SIDE_LOOK = ("The very same object, the same shape, proportions, materials, colours, wear and parts, on a plain light grey background, soft even "
                  "studio light, a long lens at the object's middle height, the whole object in frame, centred, no perspective distortion.")
PROP_SIDE_SENTENCES: dict[str, str] = {
    "side_front": "This object seen exactly from the front, square on. ",
    "side_left": "This object seen exactly from its side: the camera has gone a quarter turn round it to the right, so the side at the right of the front view now faces the camera. ",
    "side_back": "This object seen exactly from behind, square on: the camera has gone half a turn round it, only its back is visible. ",
    "side_right": "This object seen exactly from its side: the camera has gone a quarter turn round it to the left, so the side at the left of the front view now faces the camera. ",
}


def anim_ref_sentence(cls: str, side: str) -> str:
    """CA0 (01 step 2, §10): what an animation reference shows — for a character the whole figure in a neutral A-pose (arms a little away
    from the body, so they do not merge with the torso; D140: the fingers straight and spread, so the fit reads the whole hand), centred and
    padded in the 16:9 frame on a plain ground, the back view the same from behind; for a prop the object alone in a three-quarter view;
    CW6 (D143): for a place its set picture — the place empty, from eye level, its floor and walls in view (people would bake onto the walls)."""
    if side == "sky":                                                       # D281: a wide sky, with the picture's own words after it — never the place's
        return ("The sky alone over a low, straight, level horizon: a very wide view from eye level with the camera level, the horizon a quarter "
                "of the picture's height above its bottom edge, only bare distant land below it, no buildings, no trees, no people, no frame, no text.")
    if cls == "place":
        return ("The place itself, empty: a wide view from eye level, the camera level and about 1.6 m above the ground, the floor and the walls "
                "(or the ground and the buildings' fronts) in view from side to side, nobody in it, no animals, nothing moving, nothing standing in "
                "the middle of the floor, even light, the picture filling the whole frame edge to edge with no black bars, no text.")   # W65
    if side in ("hand", "feet"):                                            # RG1 (D187, D188): a hand or the feet alone (E62's sentence)
        from .hands import FEET_SENTENCE, HAND_SENTENCE
        return HAND_SENTENCE if side == "hand" else FEET_SENTENCE
    if side == "side":                                                      # D175 (E54): what hangs behind (a braid, a hood) is seen
        return ("Full-body character reference, seen from the side in profile, facing left, standing in a neutral A-pose with both arms held "
                "straight a little away from the body, the feet slightly apart, the whole figure from the top of the head to the feet visible and "
                "centred with space around it, the hair and anything that hangs behind fully visible, on a plain light grey studio background, "
                "soft even light, no props, no other people, no text.")
    if side in PROP_SIDE_SENTENCES:                                          # D282: a prop's side pictures (E-W2's words), the front as a reference
        return PROP_SIDE_SENTENCES[side] + PROP_SIDE_LOOK
    if cls == "prop":
        return ("The object alone, a three-quarter view, the whole object visible and centred with space around it, "
                "on a plain light grey studio background, soft even light, no other objects, no text.")
    view = "seen from directly behind, the back of the figure" if side == "back" else "facing the camera, front view"
    hands = ("the wrists straight, the fingers in line with the forearms and spread apart" if side == "back"
             else "the palms turned toward the camera, the wrists straight, the fingers in line with the forearms and spread apart")   # D140: not bent back at the wrist
    return (f"Full-body character reference, {view}, standing in a neutral A-pose with both arms held straight about 30 degrees away from "   # D140: the hands' 21 points read
            f"the body, {hands}, clear of the clothes, the feet slightly apart, the whole figure from the top of the head to the "
            "feet visible and centred with space around it, on a plain light grey studio background, soft even light, no props, no other "
            "people, no text.")


def plan_anim_ref(profile: Profile, version: ProfileVersion, side: str, variant: str, *, width: int, height: int, count: int, group_id: str,
                  style_id: str | None = None, model_id: str | None = None) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """CA0: the T2I jobs that make a version's animation reference — the clay-reference model (as Expand: Klein 9B under `full`, 4B under
    `open`), the version's sheet composed (its colours bound) and its reference set as an @mention (pinned to the version, so its LoRA rides
    along and RC0 stamps it), the reference sentence, one seed each. The results land on the version's candidates page; the first becomes
    the reference while the version has none (the finisher). CW6 (D143): a place's is its set picture, the empty place its set is fitted to."""
    if side in ("back", "side", "hand", "feet") and profile.cls != "character":
        raise ValueError(f"only a character has a {side} {'picture' if side in ('hand', 'feet') else 'view'}")
    spec = part_spec(variant, model_id) if side in ("hand", "feet") else expand_spec(variant, model_id)   # D186: the Make column's card when it takes references; D190: a part's, any t2i
    if spec is None:
        raise ValueError("no model in this build makes an animation reference")
    if side in ("hand", "feet"):                                         # RG1 (E62 a): the words about the hand or the shoes alone — no
        from .hands import part_prompt                                    # mention (its references drew the whole person), no sheet, no Look
        prompt = part_prompt(side, part_words(version, side))             # type: ignore[arg-type]
        return [({"kind": "t2i", "model_id": spec.id, "prompt_mode": "text", "prompt_text": prompt, "width": PART_PX, "height": PART_PX, "seeds": [i],
                  "style_id": None, "tier": "draft", "mentions": []},
                 {"suite": "story", "surface": ANIM_REF_SURFACE, "ref": profile.id, "payload": {"version": version.id, "side": side, "group_id": group_id}})
                for i in range(max(1, min(4, int(count))))]
    sheet = compose_sheet(version, name=profile.name, cls=profile.cls)
    lead = f"{sheet}. " if sheet else f"{profile.name}. "
    out = []
    for i in range(max(1, min(4, int(count)))):
        recipe = {"kind": "t2i", "model_id": spec.id, "prompt_mode": "text", "prompt_text": lead + anim_ref_sentence(profile.cls, side),
                  "width": width, "height": height, "seeds": [i], "style_id": style_id if profile.cls == "place" else None, "tier": "draft",   # D176: a reference leaves the Look out
                  "mentions": [{"group_id": "", "name": profile.name, "profile_id": profile.id, "version": version.id}]}
        origin = {"suite": "story", "surface": ANIM_REF_SURFACE, "ref": profile.id, "payload": {"version": version.id, "side": side, "group_id": group_id}}
        out.append((recipe, origin))
    return out


# ---- the store · shots (SY2; RC2a: inside their nodes) ---------------------------------------------------------------------------------
class _ShotMixin:
    """StoryStore's shots. RC2a (proto01_animate 31 §3b): a shot lives in its node's file (`NodeRecord.shot`), found by its `sht_*` id
    through the rebuildable index `story/flow/shots.json`; every shot has a node — one made elsewhere is a Shot node outside the routes.
    The `Shot` these methods return is the view the API kept (its name the node's title, `owner_node` the node)."""

    dir: Path

    def _shot_index(self, rebuild: bool = False) -> dict[str, str]:
        p = self.flow_dir / "shots.json"                         # type: ignore[attr-defined]
        if not rebuild:
            d = read_json_or(p, {})
            idx = d.get("shots") if isinstance(d, dict) else None
            if isinstance(idx, dict):
                return idx
        with _LOCK:
            d = read_json_or(p, {})
            had = d.get("shots") if isinstance(d, dict) else None
            idx = {r.shot.id: r.id for r in self._records().values() if r.shot is not None}   # type: ignore[attr-defined]
            if idx != had:                                       # review K88: an unknown shot id rebuilds, but writes only an index that changed
                self.flow_dir.mkdir(parents=True, exist_ok=True)     # type: ignore[attr-defined]
                atomic_write_json(p, {"schema_version": 1, "shots": idx})
        return idx

    def _index_set(self, sid: str, nid: str | None) -> None:
        with _LOCK:
            idx = dict(self._shot_index())
            if nid is None:
                idx.pop(sid, None)
            else:
                idx[sid] = nid
            atomic_write_json(self.flow_dir / "shots.json", {"schema_version": 1, "shots": idx})   # type: ignore[attr-defined]

    def _holder(self, sid: str) -> NodeRecord | None:
        """The node record holding the shot, or None (the index is rebuilt once when it names none or the wrong node)."""
        for rebuild in (False, True):
            nid = self._shot_index(rebuild).get(sid)
            r = self._record(nid) if nid else None               # type: ignore[attr-defined]
            if r is not None and r.shot is not None and r.shot.id == sid:
                return r
        return None

    def shot(self, sid: str) -> Shot | None:
        r = self._holder(sid)
        return r.as_shot() if r is not None else None

    def shots(self) -> list[Shot]:
        out = [r.as_shot() for r in self._records().values() if r.shot is not None]   # type: ignore[attr-defined]
        return sorted(out, key=lambda s: s.updated_at, reverse=True)

    def _stamped(self, r: NodeRecord) -> NodeRecord:
        """D178 (W56): each version whose stage revision is the stage's revision now (it was just taken or set) gets the stage's stamps, part
        by part; one stamped already at its revision, or behind the stage (a copy, a migration), is left as it is."""
        if r.shot is None or not any(v.stage_id and v.camera_id and v.stage_revision is not None and v.stamps_revision != v.stage_revision for v in r.shot.versions):
            return r
        from .shot_graph import stage_stamps
        from .stages import StageStore
        stages, out = StageStore(self.ws), []                                   # type: ignore[attr-defined]
        for v in r.shot.versions:
            if v.stage_id and v.camera_id and v.stage_revision is not None and v.stamps_revision != v.stage_revision:
                st = stages.get(v.stage_id)
                if st is not None and st.revision == v.stage_revision:
                    v = v.model_copy(update={"stage_stamps": stage_stamps(st, v.camera_id), "stamps_revision": st.revision})
            out.append(v)
        return r.model_copy(update={"shot": r.shot.model_copy(update={"versions": out})})

    def set_animatic(self, sid: str, vid: str, a: Animatic | None) -> Shot:
        """C3: the version's animatic — the newest recording (an earlier one stays a clip in the Bin; files are truth). Review K30: read,
        changed and written under the lock (a take landing meanwhile stays)."""
        def apply(part: ShotPart, r: NodeRecord) -> ShotPart:
            part.version(vid).animatic = a
            return part
        return self._change_part(sid, apply)

    def save_shot(self, s: Shot) -> None:
        """A shot's view written back as it is: its versions and current version into its node, its name as the node's title."""
        with _LOCK:
            r = self._holder(s.id)
            if r is None or r.shot is None:
                raise KeyError(s.id)
            part = r.shot.model_copy(update={"versions": s.versions, "current": s.current, "revision": s.revision, "updated_at": s.updated_at})
            self._save_record(r.model_copy(update={"shot": part, "title": s.name if s.name != r.as_shot().name else r.title}))   # type: ignore[attr-defined]

    def _change_part(self, sid: str, fn: Any) -> Shot:
        """Read the shot's node, let `fn(part, record)` return the new part (or raise), bump the shot's revision, write the node once."""
        with _LOCK:
            r = self._holder(sid)
            if r is None:
                raise KeyError(sid)
            part = fn(r.shot.model_copy(deep=True), r)           # type: ignore[union-attr]
            part = part.model_copy(update={"revision": r.shot.revision + 1, "updated_at": utc_now()})   # type: ignore[union-attr]
            check_shot(r.model_copy(update={"shot": part}).as_shot())
            r = r.model_copy(update={"shot": part})
            self._save_record(r)                                 # type: ignore[attr-defined]
            return r.as_shot()

    def create_shot(self, name: str, *, stage_id: str | None = None, camera_id: str | None = None, stage_revision: int | None = None,
                    clip_id: str | None = None, frame_asset_id: str | None = None, source: str = "made", time: ShotTime | None = None) -> Shot:
        """A shot made elsewhere (*New shot from this camera…*, *Make a shot from this clip…*): version 1 pointing at a stage camera and / or
        holding a clip or a frame (each given one is also its first take). RC2a: it is a Shot node outside the routes, beside the graph."""
        name = name.strip()
        if not name:
            raise ValueError("a shot needs a name")
        takes = [ShotTake(kind="image", id=frame_asset_id, source=source)] if frame_asset_id else []   # type: ignore[arg-type]
        if clip_id:
            takes.append(ShotTake(kind="clip", id=clip_id, source=source))                            # type: ignore[arg-type]
        if stage_id and (other := self.scene_owner(stage_id, but=None)) is not None:   # RS3 (D197 Q2): a scene is one shot's, strictly
            raise ValueError(f"that stage is the scene of {other} — a shot's scene is its own: another angle copies it")
        if stage_id and camera_id:
            camera_id, rev = self._own_camera(stage_id, camera_id, None)
            stage_revision = rev if rev is not None else stage_revision
        v = ShotVersion(id="v1", stage_id=stage_id, camera_id=camera_id, stage_revision=stage_revision if stage_id else None, frame_asset_id=frame_asset_id, clip_id=clip_id, takes=takes, time=time)
        part = ShotPart(versions=[v])
        check_shot(Shot(id=part.id, name=name, current="v1", versions=[v]))
        r = self._new_bare_node(name, part)                      # type: ignore[attr-defined]
        return r.as_shot()

    def patch_shot(self, sid: str, data: dict[str, Any]) -> Shot:
        """Name (the node's title), the current version (the one the node shows), and an open version's frame / clip from a client body
        based on `revision` (409 when stale). `owner_node` (kept from the API before RC2a): None moves the shot out to a node of its own
        (*Release*: the node keeps its lines and gets a fresh shot), another node's id moves it there (*Bind*)."""
        with _LOCK:
            r = self._holder(sid)
            if r is None:
                raise KeyError(sid)
            base = data.get("revision")
            if base is not None and int(base) != r.shot.revision:            # type: ignore[union-attr]
                raise StaleShot(f"the shot is at revision {r.shot.revision}, the change is based on {base} — reload it first")   # type: ignore[union-attr]
            if "owner_node" in data:
                own = data["owner_node"]
                if own is None and not self._bare(r):                         # type: ignore[attr-defined]
                    self.unbind_shot(r.id)                                    # type: ignore[attr-defined]
                elif own is not None and own != r.id:
                    self.bind_shot(own, sid)                                  # type: ignore[attr-defined]
                r = self._holder(sid)
                assert r is not None and r.shot is not None
            if "name" in data:
                name = str(data["name"] or "").strip()
                if not name:
                    raise ValueError("a shot needs a name")
                if name != r.as_shot().name:
                    r = r.model_copy(update={"title": name, "revision": r.revision + 1, "updated_at": utc_now()})
            part = r.shot.model_copy(deep=True)                               # type: ignore[union-attr]
            for patch in data.get("versions") or []:
                v = next((x for x in part.versions if x.id == patch.get("id")), None)
                if v is None:
                    raise ValueError(f"no version {patch.get('id')!r}")
                if v.state != "open" and any(k in patch for k in ("frame_asset_id", "clip_id", "stage_id", "camera_id", "range", "words", "method")):
                    raise ValueError(f"version {v.id} is final — its frame and clip are fixed; make a new version")
                for k in ("frame_asset_id", "clip_id", "stage_id", "camera_id", "stage_revision", "range", "words", "method"):
                    if k in patch:
                        setattr(v, k, patch[k])
            part = part.model_copy(update={"current": data.get("current", part.current), "revision": part.revision + 1, "updated_at": utc_now()})
            r = r.model_copy(update={"shot": part})
            check_shot(r.as_shot())
            self._save_record(r)                                              # type: ignore[attr-defined]
            return r.as_shot()

    def set_source(self, sid: str, vid: str, stage_id: str | None, camera_id: str | None, stage_revision: int | None) -> Shot:
        """D125 (S11): an open version pointed at a stage camera (*Link a stage camera…*, *Block it on a stage…*, Animate's *Use this camera
        for <shot>*), or at none; its stills and clips then come back by the camera (record_stage_result). The recipe's default template
        follows the source (RC0: `stage` for a stage camera's shot) unless one was chosen."""
        if (stage_id is None) != (camera_id is None):
            raise ValueError("a stage source names both the stage and the camera")
        if stage_id:                                                          # U4 (06 §2.3): a bench or the line-up is no shot's scene
            from .stages import StageStore
            st = StageStore(self.ws).get(stage_id)                            # type: ignore[attr-defined]
            if st is not None and st.purpose != "stage":
                raise ValueError(f"{st.name} is a {'bench' if st.purpose == 'bench' else 'line-up'}, not a scene — a shot looks through a stage's camera")
        with _LOCK:
            held = self._holder(sid)                                          # review K88: a final version refuses before a camera is copied for it
            if held is None or held.shot is None:
                raise KeyError(sid)
            if held.shot.version(vid).state != "open":
                raise ValueError(f"{held.as_shot().name} {vid} is final — make a new version to change its source")
            if stage_id and (other := self.scene_owner(stage_id, but=sid)) is not None:   # RS3 (D197 Q2): a scene is one shot's, strictly
                raise ValueError(f"that stage is the scene of {other} — a shot's scene is its own: another angle copies it")
            if stage_id and camera_id:                                        # U2 (G6): a camera serves one shot — another's is copied for this one
                camera_id, rev = self._own_camera(stage_id, camera_id, sid)
                stage_revision = rev if rev is not None else stage_revision

            def apply(part: ShotPart, r: NodeRecord) -> ShotPart:
                v = part.version(vid)
                if v.state != "open":
                    raise ValueError(f"{r.as_shot().name} {vid} is final — make a new version to change its source")
                upd = {"stage_id": stage_id, "camera_id": camera_id, "stage_revision": stage_revision if stage_id else None}
                return part.model_copy(update={"versions": [x.model_copy(update=upd) if x.id == vid else x for x in part.versions]})
            s = self._change_part(sid, apply)
            holder = self._holder(sid)                                        # type: ignore[attr-defined]
            if stage_id and holder is not None and holder.scene_id:
                self._scene_stage(holder.scene_id, stage_id, only_if_none=True)   # type: ignore[attr-defined]
            return s

    def _camera_users(self, stage_id: str, camera_id: str) -> set[str]:
        """U2 (G6): the shots any version of which looks through this stage camera."""
        return {r.shot.id for r in self._records().values()                        # type: ignore[attr-defined]
                if r.shot is not None and any(v.stage_id == stage_id and v.camera_id == camera_id for v in r.shot.versions)}

    def _own_camera(self, stage_id: str, camera_id: str, sid: str | None) -> tuple[str, int | None]:
        """U2 (G6): the camera a shot may look through — this one when no other shot does, else a copy made for it (coverage: a new camera
        where the other stood). (the camera, the stage's new revision when a copy was made)."""
        from .stages import StageStore
        if not (self._camera_users(stage_id, camera_id) - ({sid} if sid else set())) or StageStore(self.ws).get(stage_id) is None:   # type: ignore[attr-defined]
            return camera_id, None                                            # free, or a stage that is gone (nothing to copy; the link is advisory)
        st, copy = copy_camera(self.ws, stage_id, camera_id)               # type: ignore[attr-defined]
        return copy.id, st.revision

    def set_shot_settings(self, sid: str, vid: str, parts: dict[str, Any]) -> Shot:
        """RS4c (PG9): the forms of an open version, part by part — a part given replaces that part (null clears it: the form's defaults again);
        a part left out is kept. A final version keeps the forms it was made with."""
        unknown = set(parts) - {"still", "clip", "i2v"}
        if unknown:
            raise ValueError(f"unknown settings part {sorted(unknown)[0]!r}")
        checked = ShotSettings.model_validate(parts)                    # each part checked before the record is touched

        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = next((x for x in part.versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"{sid} has no version {vid}")
            if v.state != "open":
                raise ValueError(f"version {vid} is final — its forms are the ones it was made with; a new version takes them further")
            cur = v.settings.model_dump() if v.settings else {}
            merged = ShotSettings.model_validate({**cur, **{k: getattr(checked, k).model_dump() if getattr(checked, k) is not None else None for k in parts}})
            nv = v.model_copy(update={"settings": None if merged == ShotSettings() else merged})
            return part.model_copy(update={"versions": [nv if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def set_shot_time(self, sid: str, vid: str, time: ShotTime, revision: int | None = None) -> Shot:
        """D304: the open version's keyframes, their moments, its length and rate (409 when the shot moved on)."""
        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            if revision is not None and revision != part.revision:
                raise StaleShot(f"the shot is at revision {part.revision}, the change is based on {revision} — reload it first")
            v = part.version(vid)
            if v.state != "open":
                raise ValueError(f"version {vid} is final — a new version takes it further")
            nv = v.model_copy(update={"time": time})
            return part.model_copy(update={"versions": [nv if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def _change_keys(self, sid: str, vid: str, fn: Any) -> Shot:
        """D246: the open version's keys changed by `fn(keys) -> keys` — kept in frame order, one per frame; a final version keeps its own."""
        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = next((x for x in part.versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"{sid} has no version {vid}")
            if v.state != "open":
                raise ValueError(f"version {vid} is final — its keys are the ones it was made with; a new version takes them further")
            keys = sorted(fn(list(v.keys)), key=lambda k: k.frame)
            frames = [k.frame for k in keys]
            if len(frames) != len(set(frames)):
                raise ValueError("a shot has one key per frame — another key is on that frame")
            if len(keys) > SHOT_KEYS_MAX:
                raise ValueError(f"a shot keeps at most {SHOT_KEYS_MAX} keys")
            nv = v.model_copy(update={"keys": keys})
            return part.model_copy(update={"versions": [nv if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def set_shot_key(self, sid: str, vid: str, key: ShotKey) -> Shot:
        """D246 (KY1): a key taken (a new one) or taken again (the same id: its frame, passes and stamp replaced)."""
        def fn(ks: list[ShotKey]) -> list[ShotKey]:
            old = next((k for k in ks if k.id == key.id), None)            # KY2: taken again, its pictures stay (behind its new clay)
            nk = key.model_copy(update={"pictures": old.pictures, "picture": old.picture}) if old is not None and not key.pictures else key
            if old is not None and nk.strength is None:                 # D252: its strength kept across Take again
                nk = nk.model_copy(update={"strength": old.strength})
            return [k for k in ks if k.id != key.id] + [nk]
        return self._change_keys(sid, vid, fn)

    def move_shot_key(self, sid: str, vid: str, kid: str, frame: int) -> Shot:
        """D246: a key moved to another frame (its passes stay; the page shows it out of date when the clay there differs)."""
        def fn(ks: list[ShotKey]) -> list[ShotKey]:
            if not any(k.id == kid for k in ks):
                raise KeyError(f"no key {kid}")
            return [k.model_copy(update={"frame": max(0, int(frame))}) if k.id == kid else k for k in ks]
        return self._change_keys(sid, vid, fn)

    def set_key_strength(self, sid: str, vid: str, kid: str, strength: float | None) -> Shot:
        """D252: how strongly a model holds the key (None: its context's default)."""
        def fn(ks: list[ShotKey]) -> list[ShotKey]:
            if not any(k.id == kid for k in ks):
                raise KeyError(f"no key {kid}")
            return [k.model_copy(update={"strength": None if strength is None else round(float(strength), 2)}) if k.id == kid else k for k in ks]
        return self._change_keys(sid, vid, fn)

    def add_key_picture(self, sid: str, vid: str, kid: str, pic: ShotKeyPicture, use: bool = True) -> Shot:
        """D246 (KY2): a picture of a key — drawn or edited — kept among its versions (the oldest dropped past 32); `use` makes it the one
        in use. An asset already among them is used again, not added twice."""
        def fn(ks: list[ShotKey]) -> list[ShotKey]:
            k = next((x for x in ks if x.id == kid), None)
            if k is None:
                raise KeyError(f"no key {kid}")
            pics = [x for x in k.pictures if x.asset_id != pic.asset_id] + [pic]
            nk = k.model_copy(update={"pictures": pics[-32:], "picture": pic.asset_id if use or k.picture is None else k.picture})
            return [nk if x.id == kid else x for x in ks]
        return self._change_keys(sid, vid, fn)

    def use_key_picture(self, sid: str, vid: str, kid: str, asset_id: str | None) -> Shot:
        """D246 (KY2): one of a key's pictures in use again (None: the key back to its clay)."""
        def fn(ks: list[ShotKey]) -> list[ShotKey]:
            k = next((x for x in ks if x.id == kid), None)
            if k is None:
                raise KeyError(f"no key {kid}")
            if asset_id is not None and not any(x.asset_id == asset_id for x in k.pictures):
                raise ValueError(f"{asset_id} is not a picture of that key")
            return [k.model_copy(update={"picture": asset_id}) if x.id == kid else x for x in ks]
        return self._change_keys(sid, vid, fn)

    def set_key_seed(self, sid: str, vid: str, seed: int | None) -> Shot:
        """D248: the seed a shot's keys are drawn with (None: a new one on the next draw). A final version keeps its own."""
        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = next((x for x in part.versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"{sid} has no version {vid}")
            if v.state != "open":
                raise ValueError(f"version {vid} is final — its keys' seed is the one they were drawn with")
            nv = v.model_copy(update={"key_seed": seed})
            return part.model_copy(update={"versions": [nv if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def remove_shot_keys(self, sid: str, vid: str, kids: list[str] | None) -> Shot:
        """D246: keys removed (None: every key of the version). Their pass assets stay in the Bin."""
        def fn(ks: list[ShotKey]) -> list[ShotKey]:
            if kids is not None and not all(any(k.id == x for k in ks) for x in kids):
                raise KeyError("no such key")
            return [] if kids is None else [k for k in ks if k.id not in kids]
        return self._change_keys(sid, vid, fn)

    def set_shot_draft(self, sid: str, vid: str, graph_id: str | None, method: str | None = None) -> Shot:
        """K3b: the version's draft graph named (None: none). A final version keeps the draft it was made with — K3d: it gets its first one
        (the migration: a draft built from what it ran), never another. D263: `method` — the starter the draft was made from is the open
        version's method (Process's cards set it before they were retired)."""
        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = next((x for x in part.versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"{sid} has no version {vid}")
            if v.state != "open" and v.draft_graph_id is not None:
                raise ValueError(f"version {vid} is final — its draft is the one it was made with")
            nv = v.model_copy(update={"draft_graph_id": graph_id, **({"method": method} if method and v.state == "open" else {})})
            return part.model_copy(update={"versions": [nv if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def set_shot_post(self, sid: str, vid: str, graph_id: str | None) -> Shot:
        """K4b: the version's Post graph named (None: none)."""
        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = next((x for x in part.versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"{sid} has no version {vid}")
            nv = v.model_copy(update={"post_graph_id": graph_id})
            return part.model_copy(update={"versions": [nv if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def new_shot_version(self, sid: str) -> Shot:
        """A copy of the current version's pointers (the source, the frame and the clip — no files, no takes), open, now the current one."""
        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            src = part.version()
            n = max(int(v.id[1:]) for v in part.versions if v.id[1:].isdigit()) + 1
            v = ShotVersion(id=f"v{n}", stage_id=src.stage_id, camera_id=src.camera_id, stage_revision=src.stage_revision, frame_asset_id=src.frame_asset_id,
                            clip_id=src.clip_id, derived_from=src.id, recipe=src.recipe.model_copy(deep=True) if src.recipe else None,   # RC0: the plan and its history carry over
                            range=dict(src.range) if src.range else None, words=src.words, method=src.method,   # K: the shot's own range, words and method …
                            stage_stamps=dict(src.stage_stamps) if src.stage_stamps else None, stamps_revision=src.stamps_revision,   # … and D178's stamps (no false stale)
                            settings=src.settings.model_copy(deep=True) if src.settings else None,   # RS4c: and the forms it was made with
                            time=src.time.model_copy(deep=True) if src.time else None)   # D304: and its keyframes with their moments
            return part.model_copy(update={"versions": [*part.versions, v], "current": v.id})
        return self._change_part(sid, apply)

    def add_take(self, sid: str, vid: str, kind: str, ref_id: str, *, use: bool | None = None, stage_revision: int | None = None,
                 source: str = "made") -> Shot:
        """Record a take on an open version; `use` makes it the frame or the clip (None: only when that slot is still empty). D259: `source`
        "bin" — brought from the Bin, not made for the shot (the shot says its still or clip is not of its clay)."""
        if kind not in ("image", "clip"):
            raise ValueError("a take is an image or a clip")
        if source not in ("made", "bin"):
            raise ValueError("a take is made for the shot or brought from the Bin")

        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = part.version(vid)
            if v.state != "open":
                raise ValueError(f"version {vid} is final")
            takes = [t for t in v.takes if not (t.kind == kind and t.id == ref_id)] + [ShotTake(kind=kind, id=ref_id, source=source)]   # type: ignore[arg-type]
            upd: dict[str, Any] = {"takes": takes}
            slot = "frame_asset_id" if kind == "image" else "clip_id"
            if use or (use is None and getattr(v, slot) is None):
                upd[slot] = ref_id
                if stage_revision is not None:
                    upd["stage_revision"] = stage_revision
            return part.model_copy(update={"versions": [x.model_copy(update=upd) if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def record_run(self, sid: str, vid: str, recipe: dict[str, Any], *, outputs: list[str], job_id: str | None, seconds: float | None,
                   stage_id: str | None = None, stage_revision: int | None = None) -> Shot | None:
        """RC0 (D96): a job's run on the version's step for it — the resolved recipe, its stamps, its outputs and its wall time. None when the
        version is final or no step takes the job's kind (nothing recorded)."""
        cur = self.shot(sid)
        if cur is None:
            raise KeyError(sid)
        v0 = cur.version(vid)
        where = step_of(recipe, v0.frame_asset_id)
        if v0.state != "open" or where is None:
            return None
        stamps = stamps_for(recipe, frame_asset_id=v0.frame_asset_id, stage_id=stage_id, stage_revision=stage_revision, story=self)
        run = RecipeRun(job_id=job_id, kind=str(recipe.get("kind") or "?"), settings=recipe, stamps=stamps, outputs=outputs,
                        seconds=round(seconds, 1) if seconds is not None else None)

        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = part.version(vid)
            r = add_run(v.recipe, default_template(v.stage_id), where[0], where[1], run)
            return part.model_copy(update={"versions": [x.model_copy(update={"recipe": r}) if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def set_template(self, sid: str, vid: str, template: str) -> Shot:
        """RC0: the version's recipe follows another template (its runs stay)."""
        from .shot_recipe import TEMPLATES
        if template not in TEMPLATES:
            raise ValueError(f"no recipe template {template!r}")

        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = part.version(vid)
            r = (v.recipe or ShotRecipe()).model_copy(update={"template": template})
            return part.model_copy(update={"versions": [x.model_copy(update={"recipe": r}) if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def finalize_shot(self, sid: str, vid: str, clip_size: tuple[int, int] | None, fmt: tuple[int, int]) -> Shot:
        cur = self.shot(sid)
        if cur is None:
            raise KeyError(sid)
        if cur.version(vid).state == "final":
            return cur

        def apply(part: ShotPart, _r: NodeRecord) -> ShotPart:
            v = part.version(vid)
            why = finalize_reason(v, clip_size[0] if clip_size else None, clip_size[1] if clip_size else None, fmt[0], fmt[1])
            if why:
                raise ValueError(why)
            return part.model_copy(update={"versions": [x.model_copy(update={"state": "final", "finalized_at": utc_now()}) if x.id == vid else x for x in part.versions]})
        return self._change_part(sid, apply)

    def delete_shot(self, sid: str) -> bool:
        """RC2a: a bare Shot node outside the routes goes with its shot; a node in the story keeps its lines and place and gets a fresh,
        empty shot (its old shot's files stay in the Catalogue)."""
        with _LOCK:
            r = self._holder(sid)
            if r is None:
                return False
            scenes = {v.stage_id for v in (r.shot.versions if r.shot is not None else []) if v.stage_id}   # RS3 (D197 Q2): its scene goes with it
            if self._bare(r):                                     # type: ignore[attr-defined]
                self.delete_node(r.id, delete_shot=True)          # type: ignore[attr-defined]
            else:
                fresh = ShotPart()
                self._save_record(r.model_copy(update={"shot": fresh, "revision": r.revision + 1, "updated_at": utc_now()}))   # type: ignore[attr-defined]
                self._index_set(sid, None)
                self._index_set(fresh.id, r.id)
            from .stages import StageStore
            stages = StageStore(self.ws)                          # type: ignore[attr-defined]
            for st_id in scenes:                                  # … unless another shot's version still looks at it (an old shared scene's finals)
                if self.scene_owner(st_id, but=None) is None and not any(v.stage_id == st_id for x in self._records().values() if x.shot is not None for v in x.shot.versions):
                    st = stages.get(st_id)
                    if st is not None and (st.purpose or "stage") == "stage":
                        stages.delete(st_id)
            return True

    def scene_owner(self, stage_id: str, *, but: str | None) -> str | None:
        """RS3 (D197 Q2): the name of the shot whose current version looks at this scene (`but` that shot left out), else None."""
        for x in self._records().values():
            if x.shot is None or x.shot.id == but:
                continue
            v = x.shot.version()
            if v is not None and v.stage_id == stage_id:
                return x.as_shot().name or x.shot.id
        return None

    def record_stage_result(self, stage_id: str, camera_id: str, kind: str, ref_id: str, stage_revision: int | None,
                            run: dict[str, Any] | None = None, skip: str | None = None, use: bool | None = None) -> list[Shot]:
        """A stage camera's result (ST3's frame, ST4's clip) becomes a take of every shot whose current open version points at that
        camera — and its frame / clip when that slot is still empty (17 §3c: ST4's "Story L3 link"). RC0: with `run` ({recipe, job_id,
        seconds}), the job is recorded on the version's recipe too. `use` False: a take that never fills the slot by itself (a final's
        assembly, D125)."""
        out = []
        for s in self.shots():
            v = s.version()
            if v.state == "open" and v.stage_id == stage_id and v.camera_id == camera_id and s.id != skip:   # skip: the shot the job was made for records it itself
                s = self.add_take(s.id, v.id, kind, ref_id, use=use, stage_revision=stage_revision)
                if run is not None:
                    s = self.record_run(s.id, v.id, run["recipe"], outputs=[ref_id], job_id=run.get("job_id"), seconds=run.get("seconds"),
                                        stage_id=stage_id, stage_revision=stage_revision) or s
                out.append(s)
        return out


# ---- Cast readiness (D125 S5, proto01_UIcomp 04 §3.3) ----------------------------------------------------------------------------
class CastUse(BaseModel):
    """A shot that uses a Cast profile: how (a Dialogue line's speaker, the node's place, a stage figure or a mesh bound to it) and the
    route of its current version (the recipe template), which say what the shot needs from the profile's version (Cast's readiness row)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    shot_id: str
    name: str
    version: str
    route: str
    how: list[Literal["speaker", "place", "figure", "prop"]]


def cast_uses(shots: list[Shot], nodes: dict[str, FlowNode], stages: dict[str, Any]) -> dict[str, list[CastUse]]:
    """Every profile's uses, by the shots' current versions: the node that binds the shot (its lines' speakers, its place) and the version's
    stage (a visible object bound to a profile — a figure, else a prop's mesh). `stages` maps a stage id to its record."""
    by_shot = {n.shot_id: n for n in nodes.values() if n.shot_id}
    out: dict[str, list[CastUse]] = {}
    for s in shots:
        v = s.version()
        how: dict[str, set[str]] = {}
        n = by_shot.get(s.id) or (nodes.get(s.owner_node) if s.owner_node else None)
        if n is not None:
            for line in n.lines:
                if line.speaker:
                    how.setdefault(line.speaker, set()).add("speaker")
            if n.place_id:
                how.setdefault(n.place_id, set()).add("place")
        st = stages.get(v.stage_id) if v.stage_id else None
        for o in getattr(st, "objects", []) or []:
            if o.profile_id and o.visible:
                how.setdefault(o.profile_id, set()).add("figure" if o.kind == "mannequin" else "place" if o.kind == "set" else "prop")   # V27: a built set bound to a place
        route = (v.recipe.template if v.recipe else None) or default_template(v.stage_id)
        for pid, h in how.items():
            out.setdefault(pid, []).append(CastUse(shot_id=s.id, name=s.name, version=v.id, route=route, how=sorted(h)))   # type: ignore[arg-type]
    return out


# ---- makers in context (D90, 02 §5) ----------------------------------------------------------------------------------------------
FOR_SHOT = "for_shot"                             # origin.surface of a job made for a shot version ("Make frame ▸" / "Make clip ▸"); payload {shot_id, version}


def for_shot_target(payload: dict[str, Any] | None) -> tuple[str, str] | None:
    """The shot and version a for-shot origin names, or None when its payload does not."""
    p = payload or {}
    sid, vid = p.get("shot_id"), p.get("version")
    return (sid, vid) if isinstance(sid, str) and sid and isinstance(vid, str) and vid else None


def check_for_shot(store: StoryStore, payload: dict[str, Any] | None) -> Shot:
    """At submit: the results of a for-shot job become takes of an open version — the shot and the version exist, the version is open."""
    t = for_shot_target(payload)
    if t is None:
        raise ValueError("a job made for a shot names the shot and its version (origin.payload {shot_id, version})")
    s = store.shot(t[0])
    if s is None:
        raise ValueError(f"shot {t[0]} does not exist")
    try:
        v = s.version(t[1])
    except KeyError as e:
        raise ValueError(str(e.args[0])) from None
    if v.state != "open":
        raise ValueError(f"{s.name} {v.id} is final — its frame and clip are fixed; make a new version for more takes")
    return s


# ---- the store ---------------------------------------------------------------------------------------------------------------------
class _FlowMixin:
    """StoryStore's flow records: one file per node under `story/flow/nodes/` (RC2a: a Dialogue or Shot node's file holds its shot), the
    index `story/flow/graph.json`."""

    dir: Path

    @property
    def flow_dir(self) -> Path:
        return self.dir / "flow"

    def node_path(self, nid: str) -> Path:
        return self.flow_dir / "nodes" / f"{plain_name(nid)}.json"

    def _record(self, nid: str) -> NodeRecord | None:
        p = self.node_path(nid)
        raw = _read_present(p) if p.is_file() else None          # review K88: deleted between the check and the read (a bind, a delete)
        return NodeRecord.model_validate(raw) if raw is not None else None

    def _records(self) -> dict[str, NodeRecord]:
        d = self.flow_dir / "nodes"
        if not d.is_dir():
            return {}
        out = {}
        for p in d.glob("node_*.json"):
            raw = _read_present(p)                               # review K88: a node file gone since the listing is no node, not a 500
            if raw is None:
                continue
            r = NodeRecord.model_validate(raw)
            out[r.id] = r
        return out

    def _save_record(self, r: NodeRecord) -> NodeRecord:
        r = self._stamped(r)                                                    # D178: a version taken at the stage's revision now keeps its parts
        r = NodeRecord.model_validate({**r.model_dump(), "schema_version": FLOW_SCHEMA_VERSION})   # the shot's id and current version written beside it
        (self.flow_dir / "nodes").mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.node_path(r.id), r.model_dump())
        return r

    def flow_node(self, nid: str) -> FlowNode | None:
        r = self._record(nid)
        return self._view(r, self._scene_map()) if r is not None else None

    def flow_nodes(self) -> dict[str, FlowNode]:
        scenes = self._scene_map()
        return {nid: self._view(r, scenes) for nid, r in self._records().items()}

    def _scene_map(self) -> dict[str, Scene]:
        p = self.flow_dir / "scenes.json"
        return {s.id: s for s in SceneBook.model_validate(read_json_or(p, {})).scenes} if p.is_file() else {}

    @staticmethod
    def _linked(r: FlowNode, scenes: dict[str, Scene]) -> Scene | None:
        """RC2f: the scene whose Cast pins the node wears (it is in one and keeps no cast of its own), else None."""
        return scenes.get(r.scene_id) if r.scene_id and "cast" not in r.own else None

    def _view(self, r: NodeRecord, scenes: dict[str, Scene]) -> FlowNode:
        n = r.as_node()
        s = self._linked(r, scenes)
        return n.model_copy(update={"speaker_versions": dict(s.cast_versions)}) if s is not None else n

    def save_node(self, n: FlowNode) -> None:
        """A node's own fields written as they are, its shot kept."""
        with _LOCK:
            cur = self._record(n.id)
            self._save_record(NodeRecord.model_validate({**n.model_dump(), "shot": cur.shot.model_dump() if cur is not None and cur.shot is not None else None}))

    def save_graph(self, g: FlowGraph) -> None:
        self.flow_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.flow_dir / "graph.json", g.model_dump(by_alias=True))

    def flow_graph(self, nodes: dict[str, FlowNode] | None = None) -> FlowGraph:
        """The index, made to agree with the node files: a node without a placement gets one (laid out in a row after the others), a
        placement or edge of a gone node is dropped, the start is the first Start node when the index names none that exists.
        Review K31: the repair runs under the lock against the node files read there — a snapshot taken before (`nodes`, kept for the
        callers) could miss a node made meanwhile and drop its placement and edges."""
        return self.flow_state()[0]

    def flow_state(self) -> tuple[FlowGraph, dict[str, FlowNode]]:
        """Review K31: the index and the nodes read together under the lock (the index repaired against these very nodes) — what the Flow's
        GET and its validation answer from."""
        with _LOCK:
            nodes = self.flow_nodes()
            p = self.flow_dir / "graph.json"
            g = FlowGraph.model_validate(read_json_or(p, {}))
            known = {pl.id for pl in g.nodes}
            placements = [pl for pl in g.nodes if pl.id in nodes]
            changed = len(placements) != len(g.nodes)
            for i, nid in enumerate(sorted(n for n in nodes if n not in known)):
                placements.append(FlowPlacement(id=nid, x=40.0 + 220.0 * (len(placements) % 6), y=40.0 + 140.0 * (len(placements) // 6)))
                changed = True
            edges = [e for e in g.edges if e.from_ in nodes and e.to in nodes]
            changed = changed or len(edges) != len(g.edges)
            start = g.start if g.start in nodes and nodes[g.start].type == "start" else next((n.id for n in sorted(nodes.values(), key=lambda n: n.created_at) if n.type == "start"), None)
            changed = changed or start != g.start
            if changed:
                g = g.model_copy(update={"nodes": placements, "edges": edges, "start": start, "revision": g.revision + (1 if p.is_file() else 0), "updated_at": utc_now()})
                self.save_graph(g)
            return g, nodes

    def _bare(self, r: NodeRecord, g: FlowGraph | None = None) -> bool:
        """RC2a: a Shot node that is nothing but its shot — outside the routes (no edge in or out, not the start), no lines, text, beat,
        place or board. A shot made elsewhere is one; *Bind* takes its shot into another node and it goes."""
        if r.type != "shot" or r.lines or r.text.strip() or r.beat_id or r.place_id or r.board_group_id:
            return False
        g = g or self.flow_graph()
        return g.start != r.id and not any(e.from_ == r.id or e.to == r.id for e in g.edges)

    def _new_bare_node(self, title: str, part: ShotPart, near: tuple[float, float] | None = None) -> NodeRecord:
        """RC2a: a Shot node outside the routes holding `part` — at `near`, else in the column right of the graph, under the bare nodes
        already there."""
        with _LOCK:
            g = self.flow_graph()
            if near is not None:
                x, y = near
            else:
                recs = self._records()
                routed = [pl for pl in g.nodes if pl.id in recs and not self._bare(recs[pl.id], g)]
                bare = [pl for pl in g.nodes if pl.id in recs and self._bare(recs[pl.id], g)]
                x = (max(pl.x for pl in routed) + 280.0) if routed else 40.0
                y = (max(pl.y for pl in bare if pl.x >= x - 1.0) + 140.0) if any(pl.x >= x - 1.0 for pl in bare) else (min((pl.y for pl in routed), default=40.0))
            r = self._save_record(NodeRecord(type="shot", title=title.strip() or "Shot", shot=part))
            g = g.model_copy(update={"nodes": [*[p for p in g.nodes if p.id != r.id], FlowPlacement(id=r.id, x=x, y=y)], "revision": g.revision + 1, "updated_at": utc_now()})
            self.save_graph(g)
            self._index_set(part.id, r.id)                       # type: ignore[attr-defined]
            return r

    def _placed(self, nid: str, dy: float = 0.0) -> tuple[float, float] | None:
        pl = next((p for p in self.flow_graph().nodes if p.id == nid), None)
        return (pl.x, pl.y + dy) if pl is not None else None

    def create_node(self, type_: str, title: str = "", x: float = 0.0, y: float = 0.0, *, with_shot: bool = True, **fields: Any) -> FlowNode:
        """A node and its placement. D125 (#4) / RC2a: a Dialogue or Shot node is made with its shot inside it (`with_shot` False: none)."""
        type_ = node_type(type_)
        if type_ not in NODE_TYPES:
            raise ValueError(f"unknown node type {type_!r}; one of {', '.join(NODE_TYPES)}")
        fields = {k: v for k, v in fields.items() if k in ("lines", "options", "cond", "set", "target", "text", "colour", "beat_id")}
        r = NodeRecord(type=type_, title=title.strip() or {"start": "Start", "hub": "Hub", "comment": "Note"}.get(type_, ""),
                       shot=ShotPart() if type_ in VISUAL_TYPES and with_shot else None, **fields)
        with _LOCK:
            g = self.flow_graph()                                    # before the file exists, so the index does not place it twice
            r = self._save_record(r)
            g = g.model_copy(update={"nodes": [*[p for p in g.nodes if p.id != r.id], FlowPlacement(id=r.id, x=x, y=y)], "start": g.start or (r.id if type_ == "start" else None),
                                     "revision": g.revision + 1, "updated_at": utc_now()})
            self.save_graph(g)
            if r.shot is not None:
                self._index_set(r.shot.id, r.id)                 # type: ignore[attr-defined]
        return self._view(r, self._scene_map())

    def patch_node(self, nid: str, data: dict[str, Any]) -> FlowNode:
        """A node's own fields from a client body based on `revision` (409 when stale). RC2a: its shot is in the same file and keeps its
        own revision; a node turned into a non-visual type drops an empty shot and refuses one with work in it; one turned visual gets one."""
        with _LOCK:
            cur = self._record(nid)
            if cur is None:
                raise KeyError(nid)
            base = data.get("revision")
            if base is not None and int(base) != cur.revision:
                raise StaleFlow(f"the node is at revision {cur.revision}, the change is based on {base} — reload it first")
            keep = ("type", "title", "lines", "options", "cond", "set", "target", "text", "colour", "board_group_id", "place_id", "speaker_versions")
            linked = self._linked(cur, self._scene_map())
            if linked is not None and isinstance(data.get("speaker_versions"), dict):   # RC2f: a linked Shot's pins are its scene's
                was, now = dict(linked.cast_versions), dict(data["speaker_versions"])
                pins = {**was, **{k: v for k, v in now.items() if was.get(k) != v}}
                for k in [k for k in was if k not in now]:
                    pins.pop(k, None)
                if pins != was:
                    self._set_scene_pins(linked.id, pins)
                data = {k: v for k, v in data.items() if k != "speaker_versions"}
            merged = {**cur.model_dump(), **{k: v for k, v in data.items() if k in keep}, "id": nid, "schema_version": FLOW_SCHEMA_VERSION,
                      "revision": cur.revision + 1, "created_at": cur.created_at, "updated_at": utc_now()}
            r = NodeRecord.model_validate(merged)
            if "lines" in data:                                         # CN2: a client that did not see the tts job's stamp keeps it on a line whose text it left alone
                for i, ln in enumerate(r.lines):
                    if i < len(cur.lines) and ln.audio_asset_id is None and cur.lines[i].audio_asset_id and cur.lines[i].text == ln.text:
                        ln.audio_asset_id, ln.audio_text, ln.audio_speed = cur.lines[i].audio_asset_id, cur.lines[i].audio_text, cur.lines[i].audio_speed
            if r.type not in NODE_TYPES:
                raise ValueError(f"unknown node type {r.type!r}")
            dropped = None
            if r.type not in VISUAL_TYPES and r.shot is not None:
                if not r.shot.untouched():
                    raise ValueError(f"{cur.title or VISUAL_LABEL.get(cur.type, 'the node')} has a shot with work in it — release the shot to a node "
                                     "of its own or delete it, then change the type")
                dropped, r = r.shot.id, r.model_copy(update={"shot": None})
            elif r.type in VISUAL_TYPES and r.shot is None and cur.type not in VISUAL_TYPES:   # turned visual: it gets its shot
                r = r.model_copy(update={"shot": ShotPart()})
            r = self._save_record(r)
            if dropped:
                self._index_set(dropped, None)                   # type: ignore[attr-defined]
            elif r.shot is not None and (cur.shot is None or cur.shot.id != r.shot.id):
                self._index_set(r.shot.id, r.id)                 # type: ignore[attr-defined]
            g = self.flow_graph()                                    # the start may move with the type; an edge from a port that is gone goes too
            edges = [e for e in g.edges if e.from_ != nid or e.port in node_ports(r)]
            if len(edges) != len(g.edges):
                self.save_graph(g.model_copy(update={"edges": edges, "revision": g.revision + 1, "updated_at": utc_now()}))
            return self._view(r, self._scene_map())

    def set_line_audio(self, nid: str, index: int, asset_id: str | None, text: str | None, speed: float | None = None) -> FlowNode:
        """CN2: the tts job's stamp on a line (the audio asset and the text it spoke) — server-side, no revision bump: the line's words are
        the client's, the voice is the job's (patch_node keeps the stamp a client did not see)."""
        with _LOCK:
            cur = self._record(nid)
            if cur is None:
                raise KeyError(nid)
            if not 0 <= index < len(cur.lines):
                raise KeyError(f"{nid} has no line {index}")
            lines = [ln.model_copy() for ln in cur.lines]
            lines[index].audio_asset_id, lines[index].audio_text, lines[index].audio_speed = asset_id, text, speed   # RS4b: the pace it was spoken at (draft tier)
            return self._view(self._save_record(cur.model_copy(update={"lines": lines, "updated_at": utc_now()})), self._scene_map())

    def clear_voice(self, vid: str) -> list[Profile]:
        """CN2: a deleted voice leaves every profile that had it."""
        out = []
        for p in self.profiles():                                # type: ignore[attr-defined]
            if p.voice_id == vid:
                out.append(self.patch_profile(p.id, {"voice_id": None}))   # type: ignore[attr-defined]
        return out

    def delete_node(self, nid: str, delete_shot: bool = False) -> Shot | None:
        """The node file goes, its placement and edges with it. RC2a: its shot is deleted with it (`delete_shot`, its files stay in the
        Catalogue), or moved to a Shot node of its own where the node stood and returned; an empty shot simply goes."""
        with _LOCK:
            cur = self._record(nid)
            if cur is None:
                raise KeyError(nid)
            released = None
            if cur.shot is not None:
                if delete_shot or cur.shot.untouched():
                    self._index_set(cur.shot.id, None)           # type: ignore[attr-defined]
                else:
                    released = self._new_bare_node(cur.as_shot().name, cur.shot, near=self._placed(nid)).as_shot()
            unlink(self.node_path(nid))
            self.flow_graph()
            if cur.scene_id:
                self._prune_book()
            return released

    def put_graph(self, data: dict[str, Any]) -> FlowGraph:
        """Positions, edges and the start from a client body based on `revision` (409 when stale); edges must join existing nodes on
        ports they offer. Review K31: read, checked and written under the lock (a node made meanwhile keeps its placement)."""
        with _LOCK:
            return self._put_graph(data)

    def _put_graph(self, data: dict[str, Any]) -> FlowGraph:
        cur, nodes = self.flow_state()
        base = data.get("revision")
        if base is not None and int(base) != cur.revision:
            raise StaleFlow(f"the graph is at revision {cur.revision}, the change is based on {base} — reload it first")
        placements = [FlowPlacement.model_validate(p) for p in data.get("nodes", [pl.model_dump() for pl in cur.nodes])]
        placements = [p for p in placements if p.id in nodes]
        for nid in nodes:
            if not any(p.id == nid for p in placements):
                placements.append(next((p for p in cur.nodes if p.id == nid), FlowPlacement(id=nid)))
        edges = [FlowEdge.model_validate(e) for e in data.get("edges", [e.model_dump(by_alias=True) for e in cur.edges])]
        for e in edges:
            if e.from_ not in nodes or e.to not in nodes:
                raise ValueError(f"edge {e.from_} → {e.to}: a node is missing")
            if e.port not in node_ports(nodes[e.from_]):
                raise ValueError(f"edge from {e.from_}: no port {e.port!r}")
        seen: set[tuple[str, str]] = set()
        kept: list[FlowEdge] = []
        for e in edges:                                           # one edge per out-port (a port leads to one node)
            if (e.from_, e.port) in seen:
                continue
            seen.add((e.from_, e.port))
            kept.append(e)
        start = data.get("start", cur.start)
        if start is not None and (start not in nodes or nodes[start].type != "start"):
            raise ValueError("the start must be a Start node")
        g = cur.model_copy(update={"nodes": placements, "edges": kept, "start": start, "revision": cur.revision + 1, "updated_at": utc_now()})
        self.save_graph(g)
        return g

    def bind_shot(self, nid: str, shot_id: str, version: str | None = None) -> tuple[FlowNode, Shot]:
        """The node shows a version of its own shot, or takes a shot made elsewhere (RC2a: the shot of a bare Shot node outside the routes,
        which then goes). The node's own shot, if it has work in it, moves out to a node of its own — nothing is lost. A shot of another
        node in the story is refused: a shot is one node (*New Shot from this Shot* copies one)."""
        with _LOCK:
            n = self._record(nid)
            if n is None:
                raise KeyError(nid)
            if n.type not in VISUAL_TYPES:
                raise ValueError(f"a {n.type} node does not bind a shot")
            if n.shot is not None and n.shot.id == shot_id:
                if version is not None and version != n.shot.current:
                    n.shot.version(version)
                    part = n.shot.model_copy(update={"current": version, "revision": n.shot.revision + 1, "updated_at": utc_now()})
                    n = self._save_record(n.model_copy(update={"shot": part}))
                return self._view(n, self._scene_map()), n.as_shot()
            donor = self._holder(shot_id)                        # type: ignore[attr-defined]
            if donor is None or donor.shot is None:
                raise KeyError(shot_id)
            if not self._bare(donor):
                raise ValueError(f"{donor.as_shot().name} is the shot of another node in the story — a shot is one node (RC2); "
                                 "New Shot from this Shot copies it")
            part = donor.shot
            if version is not None:
                part.version(version)
            part = part.model_copy(update={"current": version or part.current, "revision": part.revision + 1, "updated_at": utc_now()})
            if n.shot is not None and not n.shot.untouched():
                self._new_bare_node(n.as_shot().name, n.shot, near=self._placed(nid, 160.0))
            elif n.shot is not None:
                self._index_set(n.shot.id, None)                 # type: ignore[attr-defined]
            title = n.title if n.title.strip() else donor.title
            n = self._save_record(n.model_copy(update={"shot": part, "title": title, "revision": n.revision + 1, "updated_at": utc_now()}))
            self._index_set(part.id, n.id)                       # type: ignore[attr-defined]
            unlink(self.node_path(donor.id))
            self.flow_graph()
            return self._view(n, self._scene_map()), n.as_shot()

    def give_shot(self, nid: str) -> FlowNode:
        """A visual node made without a shot (`with_shot` False) gets an empty one; a node with one keeps it."""
        with _LOCK:
            n = self._record(nid)
            if n is None:
                raise KeyError(nid)
            if n.type not in VISUAL_TYPES:
                raise ValueError(f"a {n.type} node has no shot")
            if n.shot is None:
                n = self._save_record(n.model_copy(update={"shot": ShotPart(), "revision": n.revision + 1, "updated_at": utc_now()}))
                self._index_set(n.shot.id, n.id)                 # type: ignore[attr-defined, union-attr]
            return self._view(n, self._scene_map())

    def unbind_shot(self, nid: str) -> tuple[FlowNode, Shot | None]:
        """RC2a: the node's shot moves out to a Shot node of its own beside it (returned) and the node gets a fresh, empty shot; an empty
        shot stays (there is nothing to move)."""
        with _LOCK:
            n = self._record(nid)
            if n is None:
                raise KeyError(nid)
            if n.shot is None or n.shot.untouched():
                return self._view(n, self._scene_map()), None
            released = self._new_bare_node(n.as_shot().name, n.shot, near=self._placed(nid, 160.0)).as_shot()
            fresh = ShotPart()
            n = self._save_record(n.model_copy(update={"shot": fresh, "revision": n.revision + 1, "updated_at": utc_now()}))
            self._index_set(fresh.id, n.id)                      # type: ignore[attr-defined]
            return self._view(n, self._scene_map()), released

    # -- scene groups (RC2c) --
    def scene_book(self) -> SceneBook:
        return SceneBook.model_validate(read_json_or(self.flow_dir / "scenes.json", {}))

    def _save_book(self, b: SceneBook) -> SceneBook:
        b = b.model_copy(update={"schema_version": SCENES_SCHEMA_VERSION})
        self.flow_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.flow_dir / "scenes.json", b.model_dump())
        return b

    def scenes(self) -> list[dict[str, Any]]:
        """Each scene with its members (the nodes naming it, in the Flow's placement order); a scene left without nodes is not listed."""
        recs = self._records()
        g = self.flow_graph()
        order = {p.id: i for i, p in enumerate(sorted(g.nodes, key=lambda p: (p.y, p.x)))}
        out = []
        for s in self.scene_book().scenes:
            members = sorted((r.id for r in recs.values() if r.scene_id == s.id), key=lambda nid: order.get(nid, 1 << 30))
            if members:
                out.append({**s.model_dump(), "node_ids": members})
        return out

    def _join(self, node_ids: list[str], scene_id: str | None) -> None:
        """Nodes into a scene (or out of any). RC2f: a node brings its Cast pins — the scene takes them when it has none; a node whose pins
        differ from the scene's keeps them as its own (nothing chosen is lost); leaving, a linked node keeps the scene's pins as its own."""
        for nid in node_ids:
            r = self._record(nid)
            if r is None:
                raise KeyError(nid)
            if r.scene_id == scene_id:
                continue
            upd: dict[str, Any] = {"scene_id": scene_id, "revision": r.revision + 1, "updated_at": utc_now()}
            old = self._linked(r, self._scene_map())
            if old is not None:                                  # leaving a scene it was linked to: its pins become its own
                upd["speaker_versions"] = dict(old.cast_versions)
            pins = upd.get("speaker_versions", r.speaker_versions)
            new = self._scene_map().get(scene_id) if scene_id else None
            if new is not None:
                if not new.cast_versions and pins:
                    self._set_scene_pins(new.id, dict(pins))
                    upd["own"] = [x for x in r.own if x != "cast"]
                elif pins and pins != new.cast_versions:
                    upd["own"] = sorted({*r.own, "cast"})
                else:
                    upd["own"] = [x for x in r.own if x != "cast"]
            else:
                upd["own"] = [x for x in r.own if x != "cast"]
            self._save_record(r.model_copy(update=upd))

    def _set_scene_pins(self, sid: str, pins: dict[str, str]) -> None:
        b = self.scene_book()
        self._save_book(b.model_copy(update={"scenes": [s.model_copy(update={"cast_versions": pins, "updated_at": utc_now()}) if s.id == sid else s for s in b.scenes],
                                             "revision": b.revision + 1}))

    def own_part(self, nid: str, part: str, own: bool) -> FlowNode:
        """RC2f: *Make independent* — the node keeps the scene's Cast pins as its own from now on (`own`); *Use the scene's* — its own pins go
        and it wears the scene's again."""
        if part != "cast":
            raise ValueError(f"no part {part!r} to keep apart (the stage is the shot's: Make its stage independent; the grade is the cut's)")
        with _LOCK:
            r = self._record(nid)
            if r is None:
                raise KeyError(nid)
            s = self._scene_map().get(r.scene_id) if r.scene_id else None
            if s is None:
                raise ValueError("the node is in no scene — its Cast pins are its own already")
            if own:
                r = r.model_copy(update={"own": sorted({*r.own, "cast"}), "speaker_versions": dict(s.cast_versions) if "cast" not in r.own else r.speaker_versions})
            else:
                r = r.model_copy(update={"own": [x for x in r.own if x != "cast"], "speaker_versions": {}})
            r = self._save_record(r.model_copy(update={"revision": r.revision + 1, "updated_at": utc_now()}))
            return self._view(r, self._scene_map())

    def own_stage(self, sid: str, vid: str) -> Shot:
        """RC2f: *Make its stage independent* — the stage this version shares with other Shots copied (its set, props, lights, figures, cameras
        and keys; not its rendered passes), and the version pointed at the copy with the same camera."""
        from .stages import StageStore
        cur = self.shot(sid)                                     # type: ignore[attr-defined]
        if cur is None:
            raise KeyError(sid)
        v = cur.version(vid)
        if v.state != "open":
            raise ValueError(f"{cur.name} {vid} is final — make a new version to change its stage")
        if not v.stage_id or not v.camera_id:
            raise ValueError("the version is on no stage")
        stages = StageStore(self.ws)                             # type: ignore[attr-defined]
        st = stages.get(v.stage_id)
        if st is None:
            raise KeyError(v.stage_id)
        copy = copy_scene(self.ws, st.id, f"{st.name} · {cur.name}")      # type: ignore[attr-defined]
        return self.set_source(sid, vid, copy.id, v.camera_id, copy.revision)   # type: ignore[attr-defined]

    def _prune_book(self) -> None:
        """A scene no node names any more goes."""
        b = self.scene_book()
        used = {r.scene_id for r in self._records().values() if r.scene_id}
        keep = [s for s in b.scenes if s.id in used]
        if len(keep) != len(b.scenes):
            self._save_book(b.model_copy(update={"scenes": keep, "revision": b.revision + 1}))

    def _scene_stage(self, scene_id: str, stage_id: str | None, *, only_if_none: bool = False) -> None:
        """U2 (G6): the scene's stage (a shot linked to a stage claims it for a scene that has none). RS3 (D197 Q10): a Flow group is a
        *sequence* — it groups shots and owns no scene — so nothing links it to a stage any more; clearing one (the migration) still works."""
        if stage_id is not None:
            return
        with _LOCK:
            b = self.scene_book()
            hit = next((s for s in b.scenes if s.id == scene_id), None)
            if hit is None or hit.stage_id == stage_id or (only_if_none and hit.stage_id):
                return
            scenes = [s.model_copy(update={"stage_id": stage_id, "updated_at": utc_now()}) if s.id == scene_id else s for s in b.scenes]
            self._save_book(b.model_copy(update={"scenes": scenes, "revision": b.revision + 1}))

    def migrate_u2_scenes(self) -> list[str]:
        """U2 (D157, G6), once — a book of schema 1: each scene whose Shots look at one stage owns it now. Then U4 (06 §2.3), once — a book
        before schema 3, or none yet: every shot is a camera of its own on its scene's stage (`_u4_scenes`); nothing else is touched."""
        path = self.flow_dir / "scenes.json"
        with _LOCK:
            raw = read_json_or(path, None)
            if raw is not None and not isinstance(raw, dict):
                return []
            was = int(raw.get("schema_version", 1)) if raw is not None else 0
            if was >= SCENES_SCHEMA_VERSION:
                return []
            notes: list[str] = []
            if raw is not None and was < 2:
                b = SceneBook.model_validate(raw)
                recs = self._records()
                owned = 0
                scenes = []
                for s in b.scenes:
                    stages = {r.shot.version().stage_id for r in recs.values() if r.scene_id == s.id and r.shot is not None} - {None}
                    if s.stage_id is None and len(stages) == 1:
                        s = s.model_copy(update={"stage_id": next(iter(stages))})
                        owned += 1
                    scenes.append(s)
                self._save_book(b.model_copy(update={"scenes": scenes}))
                if owned:
                    notes.append(f"U2: {owned} scene owns its stage now" if owned == 1 else f"U2: {owned} scenes own their stage now")
            notes += self._u4_scenes()
            if not path.is_file():
                self._save_book(self.scene_book())                            # the mark that it ran: a stageless shot made later (the old UI's New shot) is left as made
            return notes

    def _u4_scenes(self) -> list[str]:
        """U4 (D157, 06 §2.3): an older project brought into "a shot is a camera on its scene's stage", once.

        - Shots that look through one camera: the first in the Flow (a shot whose current version is final first) keeps it; each other shot's open
          versions get a copy of it, keys and all (coverage, as *New shot in the same scene* makes).
        - A Shot whose current version is open and has no stage: its scene's stage with a new camera at eye level when the scene has one,
          else a stage of its own (the place's built set, else an empty one) for its scene — a scene of its own when it is in none.

        A camera added changes nothing any other camera sees, so the stages are written at their revision: nothing made through them goes
        stale (the frames, the clips, the passes and the finals keep their stamps). A final version is a fixed record and keeps its source."""
        from .stages import StageCamera, StageStore
        stages = StageStore(self.ws)                                          # type: ignore[attr-defined]
        at = {p.id: (p.y, p.x) for p in self.flow_graph().nodes}            # the Flow's reading order, as the scenes list their members
        recs = sorted(self._records().values(), key=lambda r: (*at.get(r.id, (float("inf"), float("inf"))), r.shot.created_at if r.shot else ""))
        shots = [r for r in recs if r.shot is not None]
        if not shots:
            return []

        def quiet_camera(st: Any, cam: Any) -> Any:
            st = st.model_copy(update={"cameras": [*st.cameras, cam]})
            stages.save(st)
            return st

        def repoint(r: NodeRecord, fn: Any) -> NodeRecord:
            r = self._record(r.id) or r                                       # as it is now (a shot may be repointed twice)
            vs = [fn(v) if v.state == "open" else v for v in r.shot.versions]   # type: ignore[union-attr]
            part = r.shot.model_copy(update={"versions": vs, "revision": r.shot.revision + 1, "updated_at": utc_now()})   # type: ignore[union-attr]
            return self._save_record(r.model_copy(update={"shot": part}))

        split = 0
        users: dict[tuple[str, str], list[NodeRecord]] = {}
        for r in shots:
            for key in {(v.stage_id, v.camera_id) for v in r.shot.versions if v.stage_id and v.camera_id}:   # type: ignore[union-attr]
                users.setdefault(key, []).append(r)                           # type: ignore[arg-type]
        for (stage_id, camera_id), rs in users.items():
            st = stages.get(stage_id)
            if len(rs) < 2 or st is None:
                continue
            keeper = next((r for r in rs if r.shot.version().state == "final"), rs[0])   # type: ignore[union-attr]
            for r in rs:
                if r is keeper or not any(v.state == "open" and v.stage_id == stage_id and v.camera_id == camera_id for v in r.shot.versions):   # type: ignore[union-attr]
                    continue
                cam = next(c for c in st.cameras if c.id == camera_id) if any(c.id == camera_id for c in st.cameras) else None
                if cam is None:
                    break
                copy = cam.model_copy(update={"id": new_id("cam"), "name": next_camera_name(cam.name, [c.name for c in st.cameras])})   # W32
                keys = dict(st.keyframes or {})
                camkeys = dict(keys.get("camera") or {})
                if camera_id in camkeys:
                    camkeys[copy.id] = [dict(x) if isinstance(x, dict) else x for x in camkeys[camera_id]]
                keys["camera"] = camkeys
                st = st.model_copy(update={"keyframes": keys})
                st = quiet_camera(st, copy)
                repoint(r, lambda v, c=copy: v.model_copy(update={"camera_id": c.id}) if v.stage_id == stage_id and v.camera_id == camera_id else v)
                split += 1

        given, kept_final = 0, 0
        book = self.scene_book()
        for r in [x for x in self._records().values() if x.shot is not None]:
            v = r.shot.version()                                              # type: ignore[union-attr]
            if v.stage_id:
                continue
            if v.state != "open":
                kept_final += 1
                continue
            name = r.title.strip() or VISUAL_LABEL.get(r.type, "Shot")
            scene = next((s for s in book.scenes if s.id == r.scene_id), None) if r.scene_id else None
            st = stages.get(scene.stage_id) if scene is not None and scene.stage_id else None
            if st is not None and st.purpose == "stage":                      # RS3 (D197 Q2): a copy of its sequence's scene, not a camera on it
                st = copy_scene(self.ws, st.id, f"{st.name} · {name}")      # type: ignore[attr-defined]
                cam = next((c for c in st.cameras if c.id == st.active_camera), st.cameras[0])
            else:
                prof = self.profile(r.place_id) if r.place_id else None       # type: ignore[attr-defined]
                st = stages.scene_stage(scene.name if scene is not None else name, prof if prof is not None and prof.cls == "place" else None)
                cam = st.cameras[0]
                if scene is None:
                    scene = Scene(name=name)
                    book = self._save_book(book.model_copy(update={"scenes": [*book.scenes, scene], "revision": book.revision + 1}))
                    self._join([r.id], scene.id)
                    r = self._record(r.id) or r
                book = self.scene_book()
                book = self._save_book(book.model_copy(update={"scenes": [s.model_copy(update={"stage_id": st.id, "updated_at": utc_now()}) if s.id == scene.id else s for s in book.scenes],
                                                              "revision": book.revision + 1}))
            cur = v.id
            repoint(r, lambda x, s=st, c=cam: x.model_copy(update={"stage_id": s.id, "camera_id": c.id, "stage_revision": s.revision}) if x.id == cur else x)
            given += 1
        notes = []
        if given:
            notes.append(f"U4: {given} shot{'s' if given != 1 else ''} without a stage got a camera of {'their' if given != 1 else 'its'} own on {'their' if given != 1 else 'its'} scene's stage")
        if split:
            notes.append(f"U4: {split} shot{'s' if split != 1 else ''} sharing a camera got {'their' if split != 1 else 'its'} own (a copy, keys and all)")
        if kept_final:
            notes.append(f"U4: {kept_final} final shot{'s' if kept_final != 1 else ''} without a stage kept {'their' if kept_final != 1 else 'its'} record — a new version can be blocked on one")
        return notes

    def make_shot(self, title: str = "", *, after: str | None = None, scene: str = "new", place_id: str | None = None,
                  at: tuple[float, float] | None = None, connect: bool = True) -> FlowNode:
        """U2 (D157, G12; 04 §7 *New shot*): a Shot node with its scene, the scene's stage and a camera of its own, in one call, placed and
        connected after `after` (between it and the node it led to). `scene="same"`: coverage — a new camera on the scene of the shot
        before, its camera copied with its keys. `"new"`: a new scene and stage — the World place's set (`place_id`, else the shot before's
        place) seen from its picture's camera, else an empty stage. W30: `at` puts the node where the Flow's canvas was right-clicked, and
        `connect=False` leaves it unconnected (the shot before still gives the scene, the place and the camera)."""
        from .stages import StageStore
        if scene not in ("new", "same"):
            raise ValueError("a new shot is in a new scene or the same scene as the shot before")
        with _LOCK:
            prev = self._record(after) if after else None
            if after and prev is None:
                raise KeyError(after)
            g = self.flow_graph()
            beside = next((p for p in g.nodes if prev is not None and p.id == prev.id), None)
            if at is not None:
                x, y = float(at[0]), float(at[1])
            else:
                x, y = (beside.x + 340.0, beside.y) if beside is not None else (40.0, 40.0)
                while any(abs(p.x - x) < 120 and abs(p.y - y) < 120 for p in g.nodes):
                    y += 240.0
            stages = StageStore(self.ws)                                      # type: ignore[attr-defined]
            if scene == "same":                                               # RS3 (D197 Q2): another angle — a copy of the shot before's scene, its camera with it
                pv = prev.shot.version() if prev is not None and prev.shot is not None else None
                if pv is None or not pv.stage_id or not pv.camera_id:
                    raise ValueError("the shot before has no scene on a stage — make the shot in a new scene")
                st = copy_scene(self.ws, pv.stage_id, title.strip() or f"{prev.title or 'Shot'} · another angle")   # type: ignore[attr-defined, union-attr]
                cam = next(c for c in st.cameras if c.id == pv.camera_id)
                place, scene_id = prev.place_id, prev.scene_id               # type: ignore[union-attr]
            else:
                place = place_id or (prev.place_id if prev is not None else None)
                prof = self.profile(place) if place else None                # type: ignore[attr-defined]
                if place and (prof is None or prof.cls != "place"):
                    raise ValueError(f"{place} is not a World place")
                st = stages.scene_stage(title.strip() or (prof.name if prof is not None else "Scene"), prof)
                cam, scene_id = st.cameras[0], None
            n = self.create_node("shot", title, x, y)
            if place:
                n = self.patch_node(n.id, {"place_id": place})
            if scene_id is None or not any(s.id == scene_id for s in self.scene_book().scenes):
                scene_id = self.create_scene(title.strip() or (self.profile(place).name if place else "Scene"), [n.id] if scene == "new" or prev is None else [prev.id, n.id]).id   # type: ignore[attr-defined]
            else:
                self._join([n.id], scene_id)
            self._scene_stage(scene_id, st.id, only_if_none=True)
            self.set_source(n.shot_id, "v1", st.id, cam.id, st.revision)    # type: ignore[attr-defined, arg-type]
            if connect and not any(r.type == "start" for r in self._records().values()):   # C4 (P25): a Flow made from the storyboard has a Start — the route Episode walks begins there
                g = self.flow_graph()
                head = prev.id if prev is not None and not any(e.to == prev.id for e in g.edges) else n.id   # the chain's first node, else this one
                hx, hy = next(((p.x, p.y) for p in g.nodes if p.id == head), (x, y))
                start = self.create_node("start", "Start", hx - 340.0, hy, with_shot=False)
                g = self.flow_graph()
                self.put_graph({"revision": g.revision, "edges": [*[e.model_dump(by_alias=True) for e in g.edges], {"from": start.id, "port": "out", "to": head}]})
            if connect and prev is not None and prev.type in ("start", "hub", "shot", "action"):
                g = self.flow_graph()
                nxt = [e for e in g.edges if e.from_ == prev.id and e.port == "out"]
                keep = [e for e in g.edges if e not in nxt]
                edges = [*keep, FlowEdge.model_validate({"from": prev.id, "port": "out", "to": n.id}),
                         *[FlowEdge.model_validate({"from": n.id, "port": "out", "to": e.to}) for e in nxt]]
                self.put_graph({"revision": g.revision, "edges": [e.model_dump(by_alias=True) for e in edges]})
            out = self.flow_node(n.id)
            assert out is not None
            return out

    def rescene(self, sid: str, vid: str, scene: str, *, like: str | None = None, place_id: str | None = None) -> Shot:
        """U4 (D157, 04 §2.1, the header's scene menu): an open version's scene changed. `"new"`: a new scene and its stage (the World
        place's set — `place_id`, else the node's place — seen from its picture's camera, else an empty stage), the node in it alone.
        `"same"`: the scene of the Shot `like` (the shot before on the route), the node joining it, with a copy of that shot's camera."""
        from .stages import StageStore
        if scene not in ("new", "same"):
            raise ValueError("a shot's scene is a new one or the same as the shot before")
        with _LOCK:
            holder = self._holder(sid)                                        # type: ignore[attr-defined]
            if holder is None:
                raise KeyError(sid)
            if holder.shot is None or holder.shot.version(vid).state != "open":
                raise ValueError(f"{holder.as_shot().name} {vid} is final — make a new version to change its scene")
            if scene == "same":
                other = self._record(like) if like else None
                ov = other.shot.version() if other is not None and other.shot is not None else None
                if ov is None or not ov.stage_id or not ov.camera_id:
                    raise ValueError("the shot before has no scene on a stage")
                if other.scene_id:                                            # type: ignore[union-attr]
                    self._join([holder.id], other.scene_id)                   # type: ignore[union-attr]
                old_stage = holder.shot.version(vid).stage_id
                copy = copy_scene(self.ws, ov.stage_id, f"{holder.title.strip() or 'Shot'} · like {other.title or 'the shot before'}")   # RS3 (Q2): its own copy
                out = self.set_source(sid, vid, copy.id, ov.camera_id, copy.revision)
                if old_stage and old_stage != copy.id:
                    self._drop_bare_stage(old_stage)
                return out
            place = place_id or holder.place_id
            prof = self.profile(place) if place else None                    # type: ignore[attr-defined]
            if place_id and (prof is None or prof.cls != "place"):
                raise ValueError(f"{place_id} is not a World place")
            name = holder.title.strip() or (prof.name if prof is not None and prof.cls == "place" else "Scene")
            old_stage = holder.shot.version(vid).stage_id
            st = StageStore(self.ws).scene_stage(name, prof if prof is not None and prof.cls == "place" else None)   # type: ignore[attr-defined]
            if place_id and holder.place_id != place_id:
                self.patch_node(holder.id, {"place_id": place_id})
            s = self.create_scene(name, [holder.id])
            self._scene_stage(s.id, st.id)
            out = self.set_source(sid, vid, st.id, st.cameras[0].id, st.revision)
            if old_stage and old_stage != st.id:
                self._drop_bare_stage(old_stage)                              # C4 (P13): the bare stage the shot leaves goes with it
            return out

    def _drop_bare_stage(self, stage_id: str) -> bool:
        """C4 (propo02 P13): a stage with nothing on it (a camera only) that no shot version looks through and no scene names any more is
        deleted — *New shot in a new scene* then *A new scene at a World place* left one behind per shot."""
        from .stages import StageStore
        stages = StageStore(self.ws)                                          # type: ignore[attr-defined]
        st = stages.get(stage_id)
        if st is None or st.purpose != "stage" or st.objects:
            return False
        if any(v.stage_id == stage_id for r in self._records().values() if r.shot is not None for v in r.shot.versions):
            return False
        if any(sc.stage_id == stage_id for sc in self.scene_book().scenes):
            return False
        return stages.delete(stage_id)

    def create_scene(self, name: str, node_ids: list[str]) -> Scene:
        """A scene around the nodes (they leave the scene they were in)."""
        name = name.strip()
        if not name:
            raise ValueError("a scene needs a name")
        if not node_ids:
            raise ValueError("a scene is made around at least one node")
        with _LOCK:
            for nid in node_ids:
                if self._record(nid) is None:
                    raise KeyError(nid)
            b = self.scene_book()
            s = Scene(name=name)
            self._save_book(b.model_copy(update={"scenes": [*b.scenes, s], "revision": b.revision + 1}))
            self._join(node_ids, s.id)
            self._prune_book()
            return s

    def patch_scene(self, sid: str, data: dict[str, Any]) -> Scene:
        with _LOCK:
            b = self.scene_book()
            base = data.get("revision")
            if base is not None and int(base) != b.revision:
                raise StaleScenes(f"the scenes are at revision {b.revision}, the change is based on {base} — reload them first")
            cur = next((s for s in b.scenes if s.id == sid), None)
            if cur is None:
                raise KeyError(sid)
            upd = {k: v for k, v in data.items() if k in ("name", "colour", "words")}
            if "name" in upd and not str(upd["name"] or "").strip():
                raise ValueError("a scene needs a name")
            s = Scene.model_validate({**cur.model_dump(), **upd, "updated_at": utc_now()})   # K15: validated — model_copy wrote 1000+ words that broke every read
            self._save_book(b.model_copy(update={"scenes": [s if x.id == sid else x for x in b.scenes], "revision": b.revision + 1}))
            return s

    def scene_members(self, sid: str, add: list[str], remove: list[str]) -> None:
        """Nodes join the scene (leaving their own) or leave it; a scene left empty goes."""
        with _LOCK:
            if not any(s.id == sid for s in self.scene_book().scenes):
                raise KeyError(sid)
            self._join(add, sid)
            self._join([nid for nid in remove if (r := self._record(nid)) is not None and r.scene_id == sid], None)
            self._prune_book()

    def delete_scene(self, sid: str) -> bool:
        """The frame goes; its nodes stay where they are, in no scene."""
        with _LOCK:
            if not any(s.id == sid for s in self.scene_book().scenes):
                return False
            self._join([r.id for r in self._records().values() if r.scene_id == sid], None)
            b = self.scene_book()
            self._save_book(b.model_copy(update={"scenes": [s for s in b.scenes if s.id != sid], "revision": b.revision + 1}))
            return True

    def new_shot_from(self, nid: str) -> FlowNode:
        """RC2c / O2 (06 §3, proto01_animate 31): *New Shot from this Shot* — a sibling in the source's sequence (one is made around the two
        when it has none, named after its place, else its title): the place, the pinned Cast versions, the board stay shared. RS3 (D197 Q2):
        *another angle* — its scene is a copy of the source's (a shot is its scene, strictly; later edits of either reach not the other),
        with the source's camera and keys. Copied as starting points: its lines (with their voice), the recipe's route; no takes."""
        from .stages import StageStore
        with _LOCK:
            src = self._record(nid)
            if src is None:
                raise KeyError(nid)
            if src.type not in VISUAL_TYPES or src.shot is None:
                raise ValueError("a Shot is made from a Dialogue or Shot node with its shot")
            v = src.shot.version()
            stage_id = camera_id = None
            stage_revision = None
            if v.stage_id and v.camera_id:
                st = StageStore(self.ws).get(v.stage_id)          # type: ignore[attr-defined]
                if st is not None and any(c.id == v.camera_id for c in st.cameras):   # RS3 (D197 Q2): another angle — a copy of the scene, its camera with it
                    base0 = re.sub(r" · \d+$", "", src.title.strip()) or VISUAL_LABEL[src.type]
                    st = copy_scene(self.ws, v.stage_id, f"{st.name} · {base0} (another angle)")   # type: ignore[attr-defined]
                    stage_id, camera_id, stage_revision = st.id, v.camera_id, st.revision
            titles = {r.title for r in self._records().values()}
            base = re.sub(r" · \d+$", "", src.title.strip()) or VISUAL_LABEL[src.type]
            k = 2
            while f"{base} · {k}" in titles:
                k += 1
            recipe = ShotRecipe(template=v.recipe.template) if v.recipe and v.recipe.template else None
            part = ShotPart(versions=[ShotVersion(id="v1", stage_id=stage_id, camera_id=camera_id, stage_revision=stage_revision, recipe=recipe)])
            scene_id = src.scene_id
            if scene_id is None or not any(s.id == scene_id for s in self.scene_book().scenes):
                place = self.profile(src.place_id) if src.place_id else None     # type: ignore[attr-defined]
                scene_id = self.create_scene(place.name if place is not None else base, [src.id]).id
            if stage_id:
                self._scene_stage(scene_id, stage_id, only_if_none=True)     # U2 (G6): the scene owns the stage its shots look at
            g = self.flow_graph()
            at = next((p for p in g.nodes if p.id == nid), None)
            x, y = (at.x, at.y + 240.0) if at is not None else (40.0, 40.0)
            while any(abs(p.x - x) < 120 and abs(p.y - y) < 120 for p in g.nodes):
                y += 240.0
            r = NodeRecord(type=src.type, title=f"{base} · {k}", lines=[ln.model_copy() for ln in src.lines], place_id=src.place_id, board_group_id=src.board_group_id,
                           colour=src.colour, scene_id=scene_id, shot=part)                  # RC2f: linked by default — it wears the scene's Cast pins
            r = self._save_record(r)
            g = self.flow_graph()
            self.save_graph(g.model_copy(update={"nodes": [*[p for p in g.nodes if p.id != r.id], FlowPlacement(id=r.id, x=x, y=y)], "revision": g.revision + 1, "updated_at": utc_now()}))
            self._index_set(part.id, r.id)                       # type: ignore[attr-defined]
            return self._view(r, self._scene_map())

    # -- Shot templates (RC2e) --
    def shot_templates(self) -> ShotTemplateBook:
        return ShotTemplateBook.model_validate(read_json_or(self.dir / "shot_templates.json", {}))

    def _save_templates(self, b: ShotTemplateBook) -> ShotTemplateBook:
        b = b.model_copy(update={"schema_version": SHOT_TEMPLATES_SCHEMA_VERSION, "revision": b.revision + 1})
        atomic_write_json(self.dir / "shot_templates.json", b.model_dump())
        return b

    def save_shot_template(self, nid: str, name: str) -> ShotTemplate:
        """*Save as a template…*: the node's kind, lines and line, its shot's route and its camera (with the camera's keys)."""
        from .stages import StageStore
        name = name.strip()
        if not name:
            raise ValueError("a template needs a name")
        with _LOCK:
            r = self._record(nid)
            if r is None:
                raise KeyError(nid)
            if r.type not in VISUAL_TYPES or r.shot is None:
                raise ValueError("a template is saved from a Dialogue or Shot node")
            v = r.shot.version()
            cam = None
            if v.stage_id and v.camera_id:
                st = StageStore(self.ws).get(v.stage_id)          # type: ignore[attr-defined]
                c = next((x for x in st.cameras if x.id == v.camera_id), None) if st is not None else None
                if st is not None and c is not None:
                    keys = list(((st.keyframes or {}).get("camera") or {}).get(c.id) or [])
                    cam = TemplateCamera(name=c.name, pos=list(c.pos), target=list(c.target), roll=c.roll, focal_mm=c.focal_mm, sensor_mm=c.sensor_mm, keys=keys)
            t = ShotTemplate(name=name, node_type=r.type, lines=[TemplateLine(speaker=ln.speaker, text=ln.text) for ln in r.lines], text=r.text,   # type: ignore[arg-type]
                             route=(v.recipe.template if v.recipe and v.recipe.template else default_template(v.stage_id)), camera=cam, from_node=nid)
            b = self.shot_templates()
            self._save_templates(b.model_copy(update={"templates": [*b.templates, t]}))
            return t

    def rename_shot_template(self, tid: str, name: str) -> ShotTemplate:
        name = name.strip()
        if not name:
            raise ValueError("a template needs a name")
        with _LOCK:
            b = self.shot_templates()
            t = next((x for x in b.templates if x.id == tid), None)
            if t is None:
                raise KeyError(tid)
            t = t.model_copy(update={"name": name})
            self._save_templates(b.model_copy(update={"templates": [t if x.id == tid else x for x in b.templates]}))
            return t

    def delete_shot_template(self, tid: str) -> bool:
        with _LOCK:
            b = self.shot_templates()
            if not any(x.id == tid for x in b.templates):
                return False
            self._save_templates(b.model_copy(update={"templates": [x for x in b.templates if x.id != tid]}))
            return True

    def new_shot_from_template(self, tid: str, near: str | None = None, x: float | None = None, y: float | None = None) -> FlowNode:
        """*New Shot from a template*: a node of the template's kind with its lines and line, its shot on the template's route; used beside a
        node (`near`), it joins that node's sequence and, when that node's shot is on a stage, gets a copy of that scene (RS3, D197 Q2: a
        shot is its scene) with the template's camera added (its keys with it)."""
        from .stages import StageStore
        with _LOCK:
            t = next((x for x in self.shot_templates().templates if x.id == tid), None)
            if t is None:
                raise KeyError(tid)
            src = self._record(near) if near else None
            if near and src is None:
                raise KeyError(near)
            stage_id = camera_id = None
            stage_revision = None
            sv = src.shot.version() if src is not None and src.shot is not None else None
            if t.camera is not None and sv is not None and sv.stage_id:
                stages = StageStore(self.ws)                     # type: ignore[attr-defined]
                st = stages.get(sv.stage_id)
                if st is not None:
                    st = copy_scene(self.ws, st.id, f"{st.name} · {t.name}")   # type: ignore[attr-defined]
                    names = [c.name for c in st.cameras]
                    label = t.camera.name if t.camera.name not in names else next_camera_name(t.camera.name, names)   # W32
                    cam = {"id": new_id("cam"), "name": label, "pos": t.camera.pos, "target": t.camera.target, "roll": t.camera.roll,
                           "focal_mm": t.camera.focal_mm, "sensor_mm": t.camera.sensor_mm}
                    keys = dict(st.keyframes or {})
                    camkeys = dict(keys.get("camera") or {})
                    if t.camera.keys:
                        camkeys[cam["id"]] = [dict(k_) for k_ in t.camera.keys]
                    keys["camera"] = camkeys
                    st = stages.put(st.id, {"revision": st.revision, "cameras": [*[c.model_dump() for c in st.cameras], cam], "keyframes": keys})
                    stage_id, camera_id, stage_revision = st.id, cam["id"], st.revision
            recipe = ShotRecipe(template=t.route) if t.route else None
            part = ShotPart(versions=[ShotVersion(id="v1", stage_id=stage_id, camera_id=camera_id, stage_revision=stage_revision, recipe=recipe)])
            g = self.flow_graph()
            if x is None or y is None:
                at = next((p for p in g.nodes if p.id == near), None) if near else None
                x, y = (at.x + 280.0, at.y) if at is not None else (40.0, 40.0)
                while any(abs(p.x - x) < 120 and abs(p.y - y) < 120 for p in g.nodes):
                    y += 240.0
            r = NodeRecord(type=t.node_type, title=t.name, lines=[FlowLine(speaker=ln.speaker, text=ln.text) for ln in t.lines], text=t.text,
                           place_id=src.place_id if src is not None else None, scene_id=src.scene_id if src is not None else None, shot=part)
            r = self._save_record(r)
            g = self.flow_graph()
            self.save_graph(g.model_copy(update={"nodes": [*[p for p in g.nodes if p.id != r.id], FlowPlacement(id=r.id, x=float(x), y=float(y))], "revision": g.revision + 1, "updated_at": utc_now()}))
            self._index_set(part.id, r.id)                       # type: ignore[attr-defined]
            return self._view(r, self._scene_map())

    def migrate_rc2(self) -> list[str]:
        """RC2a's migration, once (proto01_animate 31 §3b): each node's shot joins its file (the owner the shot names first, then a node
        pointing at a shot nobody owns; a visual node left without one gets a fresh shot), a shot without a node becomes a Shot node
        outside the routes, the old files move to `story/shots-rc2/`. The notes for the open's recovery list."""
        d = self.dir / "shots"
        files = sorted(d.glob("sht_*.json")) if d.is_dir() else []
        if not files:
            return []
        with _LOCK:
            notes: list[str] = []
            shots: dict[str, Shot] = {}
            for p in files:
                try:
                    s = Shot.model_validate(read_json(p))
                    shots[s.id] = s
                except Exception:                                # noqa: BLE001 — a broken file is kept, not lost
                    notes.append(f"RC2: the shot file {p.name} could not be read — kept in story/shots-rc2")
            recs = sorted(self._records().values(), key=lambda r: r.created_at)
            owner: dict[str, str] = {}
            for r in recs:                                       # the node the shot names as its owner
                if r.shot is None and r.type in VISUAL_TYPES and r.shot_id in shots and shots[r.shot_id].owner_node == r.id and r.shot_id not in owner:
                    owner[r.shot_id] = r.id
            for r in recs:                                       # then a node pointing at a shot nobody owns
                if (r.shot is None and r.type in VISUAL_TYPES and r.shot_id in shots and r.shot_id not in owner and r.id not in owner.values()
                        and shots[r.shot_id].owner_node in (None, r.id)):
                    owner[r.shot_id] = r.id
            by_node = {nid: sid for sid, nid in owner.items()}
            for r in recs:
                if r.shot is not None:
                    continue
                if r.id in by_node:
                    s = shots[by_node[r.id]]
                    defaults = {VISUAL_LABEL.get(r.type, ""), "Dialogue"}                   # U2 (G5): a Dialogue's untitled name, of before
                    title = r.title if r.title.strip() and r.title.strip() not in defaults else (s.name.strip() or r.title)
                    current = r.shot_version if r.shot_version in [v.id for v in s.versions] else s.current
                    part = ShotPart(id=s.id, current=current, versions=s.versions, revision=s.revision, created_at=s.created_at, updated_at=s.updated_at)
                    self._save_record(r.model_copy(update={"shot": part, "title": title}))
                elif r.type in VISUAL_TYPES:
                    if r.shot_id:
                        notes.append(f"RC2: {r.title or VISUAL_LABEL[r.type]} pointed at a shot that is gone or another node's — it has a fresh shot")
                    self._save_record(r.model_copy(update={"shot": ShotPart()}))
                else:
                    self._save_record(r)
            orphans = sorted((s for sid, s in shots.items() if sid not in owner), key=lambda s: s.created_at)
            for s in orphans:
                self._new_bare_node(s.name, ShotPart(id=s.id, current=s.current, versions=s.versions, revision=s.revision, created_at=s.created_at, updated_at=s.updated_at))
            self._shot_index(rebuild=True)                       # type: ignore[attr-defined]
            keep = self.dir / "shots-rc2"
            keep.mkdir(exist_ok=True)
            for p in files:
                atomic_move(p, keep / p.name)
            try:
                d.rmdir()
            except OSError:
                pass
            joined = len(owner)
            notes.insert(0, f"RC2: {joined} shot{'s' if joined != 1 else ''} joined {'their' if joined != 1 else 'its'} Flow node"
                            f"{'s' if joined != 1 else ''}" + (f"; {len(orphans)} without a node became {'Shot nodes' if len(orphans) != 1 else 'a Shot node'} outside the routes" if orphans else "")
                            + " (the old files are in story/shots-rc2).")
            return notes


class StoryStore(_ShotMixin, _FlowMixin):
    def __init__(self, ws: Workspace) -> None:
        self.ws = ws
        self.dir = ws.story_dir
        self.dir.mkdir(parents=True, exist_ok=True)
        self.profiles_dir = self.dir / "profiles"
        self.migrated: list[str] = self.migrate_rc2() if (self.dir / "shots").is_dir() else []   # RC2a: once, at the first open after it
        self.migrated += self.migrate_u2_scenes()                                                # U2 (G6): once, a book of schema 1

    # -- world --
    @property
    def world_path(self) -> Path:
        return self.dir / "world.json"

    def world(self) -> World:
        """The world; an empty one at revision 0 until the first save (nothing is written by a read)."""
        return World.model_validate(read_json_or(self.world_path, {}))

    def put_world(self, data: dict[str, Any]) -> World:
        """Replace the world from a client body based on `revision` (409 when stale); schema and timestamps are the server's. Review K30:
        under the lock — two PUTs on one revision cannot both pass."""
        with _LOCK:
            cur = self.world()
            base = data.get("revision")
            if base is not None and int(base) != cur.revision:
                raise StaleWorld(f"the world is at revision {cur.revision}, the change is based on {base} — reload it first")
            keep = ("logline", "synopsis", "styles", "default_style", "spine", "variables", "sample_scene")   # U2 (G2): the Look's sample scene
            merged = {**cur.model_dump(), **{k: v for k, v in data.items() if k in keep}, "schema_version": WORLD_SCHEMA_VERSION,
                      "revision": cur.revision + 1, "created_at": cur.created_at, "updated_at": utc_now()}
            w = World.model_validate(merged)
            check_world(w)
            atomic_write_json(self.world_path, w.model_dump())
            return w

    def change_looks(self, change: Any) -> World:
        """D295 (2g): one change to the styles or to which one is the board's: `change(world)` edits it in place, under the lock. A page
        changes one part of one look at a time, so nothing is based on a revision here."""
        with _LOCK:
            w = self.world()
            change(w)
            w = World.model_validate({**w.model_dump(), "revision": w.revision + 1, "updated_at": utc_now()})
            check_world(w)
            atomic_write_json(self.world_path, w.model_dump())
            return w

    def style(self, style_id: str) -> StoryStyle | None:
        return next((s for s in self.world().styles if s.id == style_id), None)

    # -- profiles --
    def profile_path(self, pid: str) -> Path:
        return self.profiles_dir / f"{plain_name(pid)}.json"

    def profile(self, pid: str) -> Profile | None:
        p = self.profile_path(pid)
        raw = _read_present(p) if p.is_file() else None          # review K88: a profile deleted between the check and the read is none
        return Profile.model_validate(raw) if raw is not None else None

    def profiles(self) -> list[Profile]:
        if not self.profiles_dir.is_dir():
            return []
        out = [Profile.model_validate(raw) for raw in map(_read_present, self.profiles_dir.glob("prf_*.json")) if raw is not None]
        return sorted(out, key=lambda p: p.updated_at, reverse=True)

    def save_profile(self, p: Profile) -> None:
        self.profiles_dir.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.profile_path(p.id), p.model_dump())

    def _change_profile(self, pid: str, fn: Any) -> Any:
        """Review K30: every read-modify-write of a profile — read under `_LOCK`, `fn(cur)` returns the changed profile (or raises; None:
        nothing to change, None is returned), its revision bumped and its time stamped, written once. A job's product landing (a Fill's
        face, a fit, a shell) and the author's sheet edit take turns: neither writes over the other, and two edits on one revision cannot
        both pass the revision check."""
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            p = fn(cur)
            if p is None:
                return None
            p = Profile.model_validate({**p.model_dump(), "revision": cur.revision + 1, "updated_at": utc_now()})
            self.save_profile(p)
            return p

    def _change_version(self, pid: str, vid: str, fn: Any) -> Any:
        """Review K30: one version of a profile changed under the lock — `fn(v, cur)` changes the version's copy in place (or raises;
        returns False: nothing to change, None is returned)."""
        def apply(cur: Profile) -> Profile | None:
            versions = [v.model_copy() for v in cur.versions]
            v = next((x for x in versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"no version {vid!r}")
            if fn(v, cur) is False:
                return None
            return Profile.model_validate({**cur.model_dump(), "versions": [x.model_dump() for x in versions]})
        return self._change_profile(pid, apply)

    def create_profile(self, name: str, cls: ProfileClass, groups: GroupStore, hero_asset_id: str | None = None, stub: str = "", **sheet: Any) -> Profile:
        """A profile with version 1: its reference set is a new album group named after it; the hero (when given) goes onto that page
        as its cover and first reference — moved when it is nobody's (Unprocessed, the Sketches, the Imports), else a copy (review K36,
        D93 A2: copied, never taken — a final version's locked set keeps its picture). D93 (B4): `sheet` holds the version's appearance /
        outfit / colours / marks / label; `stub` is the appearance (the schema-1 word, still taken)."""
        name = name.strip()
        if not name:
            raise ValueError("a profile needs a name")
        fields = {k: x for k, x in sheet.items() if k in (*SHEET_FIELDS, "label") and x is not None}
        fields.setdefault("appearance", stub.strip())                    # D93 (A9): empty by default — the name alone describes nothing
        if cls == "prop" and fields.get("height_m") is None:               # CW4: a prop's height from its words (a cup 0.1 m, a door 2.1 m), else 1 m
            from .sizes import prop_height
            fields["height_m"] = prop_height(name, fields.get("appearance"))
        stub_v = ProfileVersion.model_validate({"id": "v1", "group_id": "-", **fields})   # a bad colour is refused before the group is made
        from .bins import is_free, version_home
        if hero_asset_id:                                                  # review K36: the hero settled before the home and its set are made
            rec = groups.cat.get(hero_asset_id)
            if rec is None or rec.trashed_at is not None or rec.kind != "image":
                raise ValueError("the hero must be an image in the Catalogue")
            if not is_free(groups, groups.parent.get(("asset", hero_asset_id))):
                dup = groups.cat.duplicate(hero_asset_id)
                if dup is None:
                    raise ValueError("the hero could not be copied (its file is missing)")
                hero_asset_id = dup.id
        draft = Profile(name=name, cls=cls, current="v1", versions=[stub_v])
        h = version_home(groups, draft, "v1")                                     # U2 (G1): the version's home in the Bin, its reference set inside
        g = groups.create(f"{name} · v1", parent_id=h.id, kind="role", role="reference")
        if hero_asset_id:
            groups.move([("asset", hero_asset_id)], g.id)
            groups.update(g.id, cover_id=hero_asset_id)
        v = ProfileVersion.model_validate({"id": "v1", "group_id": g.id, "hero_asset_id": hero_asset_id, **fields})
        p = Profile(id=draft.id, name=name, cls=cls, current="v1", versions=[v])
        check_profile(p)
        self.save_profile(p)
        return p

    def patch_profile(self, pid: str, data: dict[str, Any]) -> Profile:
        """Name, class, the current version, and an open version's sheet / hero from a client body based on `revision` (409 when stale).
        D93 (B4): a version's sheet fields (`stub` is taken as the appearance) are read-only once it is final; its label is not (a name, not
        the look). Review K30: the revision checked and the profile written under the lock."""
        def apply(cur: Profile) -> Profile:
            base = data.get("revision")
            if base is not None and int(base) != cur.revision:
                raise StaleProfile(f"the profile is at revision {cur.revision}, the change is based on {base} — reload it first")
            versions = [v.model_copy() for v in cur.versions]
            for patch in data.get("versions") or []:
                v = next((x for x in versions if x.id == patch.get("id")), None)
                if v is None:
                    raise ValueError(f"no version {patch.get('id')!r}")
                patch = {("appearance" if k == "stub" else k): x for k, x in patch.items()}
                if v.state != "open" and any(k in patch for k in (*SHEET_FIELDS, *PART_WORDS, "hero_asset_id")):
                    raise ValueError(f"version {v.id} is locked — its fields are read-only; make a new version")
                i = versions.index(v)
                versions[i] = ProfileVersion.model_validate({**v.model_dump(), **{k: patch[k] for k in (*SHEET_FIELDS, *PART_WORDS, "hero_asset_id", "label") if k in patch}})
            merged = {**cur.model_dump(), **{k: v for k, v in data.items() if k in ("name", "cls", "current", "voice_id")}, "versions": [v.model_dump() for v in versions],
                      "id": pid, "schema_version": PROFILE_SCHEMA_VERSION, "created_at": cur.created_at}
            p = Profile.model_validate(merged)
            check_profile(p)
            return p
        return self._change_profile(pid, apply)

    def set_anim_ref(self, pid: str, vid: str, side: str, asset_id: str | None, *, only_if_empty: bool = False) -> Profile | None:
        """CA0: a version's animation reference (front) or back view — the author's pick, or the first result of a make (`only_if_empty`).
        No revision guard and a final version takes it too, like its LoRA: the reference is the version's product, not an edit of its sheet.
        None when `only_if_empty` and the slot is taken. Review K30: under the lock (`_change_version`), as every setter below."""
        field = {"back": "anim_ref_back_asset_id", "side": "anim_ref_side_asset_id",                 # D175: the side view
                 "hand": "hand_ref_asset_id", "feet": "feet_ref_asset_id"}.get(side, "anim_ref_asset_id")   # RG1: the hand and feet pictures

        def apply(v: ProfileVersion, cur: Profile) -> bool:
            if only_if_empty and getattr(v, field):
                return False
            if side in ("back", "side", "hand", "feet") and cur.cls != "character":
                raise ValueError(f"only a character has a {side} {'picture' if side in ('hand', 'feet') else 'view'}")
            setattr(v, field, asset_id)
            if side == "front" and asset_id != v.body_fit_from:
                v.anim_ref_note = None                               # S8: the note was about the reference it replaces
            if side == "hand" and asset_id != (v.hand_points or {}).get("from"):
                v.hand_note = None                                   # RG1: the note was about the picture it replaces
            if side == "feet" and asset_id != (v.feet_points or {}).get("from"):
                v.feet_note = None
            return True
        return self._change_version(pid, vid, apply)

    def set_mouth(self, pid: str, vid: str, key: str, asset_id: str | None) -> Profile:
        """FB5 (D222 FQ5): a slot of a character version's mouth chart — its close-up or a shape's picture — the author's pick; None clears
        it. A product of the version like its references: no revision guard, a final version takes it too."""
        if key not in MOUTH_KEYS:
            raise ValueError(f"the mouth chart has no {key!r} ({', '.join(MOUTH_KEYS)})")

        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "character":
                raise ValueError("only a character has a mouth chart")
            m = dict(v.mouth)
            if asset_id:
                m[key] = asset_id
            else:
                m.pop(key, None)
            v.mouth = m
        return self._change_version(pid, vid, apply)

    def set_model(self, pid: str, vid: str, asset_id: str | None, source: str | None, sides: dict[str, str] | None = None) -> Profile:
        """D110 (PS2): a prop version's 3D model and the image it was made from (None clears both). A product of the version like its
        animation reference: no revision guard, a final version takes it too."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "prop":
                raise ValueError("only a prop has a 3D model")
            v.model_asset_id, v.model_from = asset_id, (source if asset_id else None)
            v.model_sides = dict(sides or {}) if asset_id else {}                    # D282
        return self._change_version(pid, vid, apply)

    def set_place_set(self, pid: str, vid: str, ps: PlaceSet | None, revision: int | None = None) -> Profile:
        """CW6: a place version's set (None clears it) — a fit landing, a bake, or the author's edit, which names the profile's revision it
        was based on (409 when stale: a Fill landed meanwhile). A product of the version like its model: a final version takes it too."""
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            if cur.cls != "place":
                raise ValueError("only a place has a set (a character has its body, a prop its 3D model)")
            if revision is not None and revision != cur.revision:
                raise StaleProfile(f"the profile is at revision {cur.revision}, the change is based on {revision} — reload it first")
            versions = [v.model_copy() for v in cur.versions]
            v = next((x for x in versions if x.id == vid), None)
            if v is None:
                raise KeyError(f"no version {vid!r}")
            v.place_set = ps
            p = Profile.model_validate({**cur.model_dump(), "versions": [x.model_dump() for x in versions], "revision": cur.revision + 1, "updated_at": utc_now()})
            self.save_profile(p)
            return p

    def set_pieces(self, pid: str, vid: str, pieces: list[StageObject], revision: int | None = None) -> Profile:
        """PW3 (D275): a place version's pieces, whole — the author's edit, naming the revision it was based on (409 when stale)."""
        check_pieces(pieces)
        if any(o.kind == "set" and o.profile_id == pid for o in pieces):
            raise ValueError("a place is not a piece of itself")
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            if cur.cls != "place":
                raise ValueError("only a place has pieces (D275)")
            if revision is not None and revision != cur.revision:
                raise StaleProfile(f"the profile is at revision {cur.revision}, the change is based on {revision} — reload it first")

            def apply(v: ProfileVersion, _cur: Profile) -> None:
                v.pieces = pieces
            return self._change_version(pid, vid, apply)

    def change_sides(self, pid: str, vid: str, fn: Any) -> Profile:
        """D282: a prop version's side pictures changed under the lock — `fn(sides)` returns the changed ones. A product of the version like
        its model: a final version takes it too."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "prop":
                raise ValueError("only a prop has side pictures (D282)")
            v.sides = PropSides.model_validate(fn(v.sides or PropSides()).model_dump())
        return self._change_version(pid, vid, apply)

    def change_pano(self, pid: str, vid: str, fn: Any) -> Profile:
        """D279: a place version's panorama record changed under the lock — `fn(pano)` returns the changed one (a landing, a setting, a pick)."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "place":
                raise ValueError("only a place is made all round (D279)")
            v.pano = PlacePano.model_validate(fn(v.pano or PlacePano()).model_dump())
        return self._change_version(pid, vid, apply)

    def stand_pano(self, pid: str, vid: str, piece: Any) -> Profile:
        """D279: the surface stood in the place — its piece laid again where it stood, else added; the pieces and the record in one write."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            pano = v.pano or PlacePano()
            old = next((o for o in v.pieces if o.id == pano.piece_id), None)
            new = piece(old)
            v.pieces = [new if o is old else o for o in v.pieces] if old is not None else [*v.pieces, new]
            check_pieces(v.pieces)
            v.pano = pano.model_copy(update={"piece_id": new.id})
        return self._change_version(pid, vid, apply)

    def update_face(self, pid: str, vid: str, fid: str, **upd: Any) -> Profile:
        """CW6: one face of a place version's set changed in place (a Fill queued, landed or stopped) — read again, so the author's edits stay."""
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            ps = cur.version(vid).place_set
            if ps is None or not any(f.id == fid for f in ps.faces):
                raise KeyError(f"the set has no face {fid!r}")
            faces = [f.model_copy(update=upd) if f.id == fid else f for f in ps.faces]
            return self.set_place_set(pid, vid, ps.model_copy(update={"faces": faces}))

    def set_baked_faces(self, pid: str, vid: str, faces: list[SetFace], key: str) -> Profile:
        """V23: a bake landed — its faces written into the set *as it is now* (read again under the lock), not into the one the bake was
        started from: the kind, sizes, parts and camera are the current ones, the bake's faces are the set's faces (a fit leaves none;
        the bake makes them), a face the set already had keeps its material and its Fill marker, and `baked_key` says what the bake was
        for (the page's *changed since the bake* when the set moved on meanwhile — no 409, nothing lost)."""
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            ps = cur.version(vid).place_set
            if ps is None:
                raise ValueError("the set is gone — Build the set ▶ first")
            had = {f.id: f for f in ps.faces}
            merged = [f.model_copy(update={"material": had[f.id].material, "fill_job_id": had[f.id].fill_job_id})
                      if f.id in had else f for f in faces]
            return self.set_place_set(pid, vid, ps.model_copy(update={"faces": merged, "baked_key": key, "keep_fills_key": None}))   # D180: a bake is the one after a clean

    def set_fitted_body(self, pid: str, vid: str, body: Body, asset_id: str, points: dict[str, Any] | None = None, note: str | None = None,
                        report: dict[str, dict[str, float]] | None = None) -> Profile:
        """CA1b (D104): the version's body fitted to its animation reference (SDPose's proportions), with the points it was fitted to and what
        the stance check saw (CS1: S4, S8). Like the reference itself, a product of the version (no revision guard, a final version too).
        D232: the fit's report kept beside it (the run form shows it)."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            v.body, v.body_fit_from, v.body_points, v.anim_ref_note = body, asset_id, points, note
            if report is not None:
                v.body_fit_report = report
        return self._change_version(pid, vid, apply)

    def set_part_fit(self, pid: str, vid: str, part: str, *, shape: Any = None, points: dict[str, Any] | None = None, note: str | None = None) -> Profile:
        """RG1: a hand (or the feet) read from its picture — the shape on the body (the right one; a left the author unlinked stays its own,
        Q2), the points read on the version; or, when the read failed, only the note why (`shape` None: the last good read stays). A product
        of the version like the fitted body (no revision guard, a final version too)."""
        from .hands import Feet, Hands

        def apply(v: ProfileVersion, cur: Profile) -> None:
            if shape is not None:
                body = v.body or Body()
                if part == "hand":
                    body = body.model_copy(update={"hand_shape": Hands(right=shape, left=body.hand_shape.left if body.hand_shape else None)})
                    v.hand_points = points
                else:
                    body = body.model_copy(update={"foot_shape": Feet(right=shape, left=body.foot_shape.left if body.foot_shape else None)})
                    v.feet_points = points
                v.body = Body.model_validate(body.model_dump())
            if part == "hand":
                v.hand_note = note
            else:
                v.feet_note = note
        return self._change_version(pid, vid, apply)

    def refit_part(self, pid: str, vid: str, part: str, points: dict[str, Any]) -> Profile:
        """RG3 (R4, F4): a hand (or a foot) fitted again on the CPU to points the author dragged on its picture — the hand's 21, or the foot's
        big toe, small toe and heel with its ankle, its leg and the floor the read kept. The count, the claws, the widths (no matte), the
        stiff sole and a placement by hand stay; SDPose's own points are kept beside (`sdpose`) to go back to."""
        from .hands import fit_foot, fit_hand
        cur = self.profile(pid)
        if cur is None:
            raise KeyError(pid)
        v = cur.version(vid)
        old = (v.hand_points if part == "hand" else v.feet_points) or {}
        flat = lambda rows: [float(x) for r in rows for x in (list(r) + [1.0, 1.0, 1.0])[:3]]  # noqa: E731
        body = v.body
        if part == "hand":
            hand = points.get("hand") or []
            if len(hand) != 21:
                raise ValueError("a hand is refitted to its 21 points")
            shape, report, pts = fit_hand([{"hand_right_keypoints_2d": flat(hand)}], None, body.hand_shape.right if body is not None and body.hand_shape else None)
            new = {**old, "hand": pts, "report": report, "sdpose": old.get("sdpose") or old.get("hand")}
        else:
            foot = points.get("foot") or []
            if len(foot) != 3:
                raise ValueError("a foot is refitted to its big toe, its small toe and its heel")
            pose = [[0.0, 0.0, 0.0] for _ in range(18)]
            leg = points.get("leg") or ([None, None, points["ankle"]] if points.get("ankle") else None)
            for i, q in zip((8, 9, 10), leg or []):
                if q:
                    pose[i] = list(q)
            person = {"foot_keypoints_2d": [0.0] * 9 + flat(foot), "pose_keypoints_2d": flat(pose)}
            shape, report, got = fit_foot([person], None, body.foot_shape.right if body is not None and body.foot_shape else None, points.get("floor", old.get("floor")))
            new = {**old, **got, "report": report, "sdpose": old.get("sdpose") or {k: old.get(k) for k in ("foot", "ankle", "leg", "floor")}}
        return self.set_part_fit(pid, vid, part, shape=shape, points=new)

    def set_stance_note(self, pid: str, vid: str, note: str | None) -> Profile:
        """D140: what a fit read of the reference's stance, when it fitted nothing (an arms-down picture): the body, its points and the
        picture it was fitted to stay as they were."""
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "anim_ref_note", note))

    def set_pose(self, pid: str, vid: str, name: str, pose: Pose | None) -> Profile:
        """AP1b (D141): one of a character version's own poses saved under `name` (None deletes it). The version's product like its shell:
        no revision guard, a final version takes it too (a pose fitted later does not change the look)."""
        name = name.strip()

        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "character":
                raise ValueError("only a character has poses")
            if not name or len(name) > 60:
                raise ValueError("a pose's name is 1–60 characters")
            v.poses = {k: x for k, x in v.poses.items() if k != name} | ({name: pose} if pose is not None else {})
        return self._change_version(pid, vid, apply)

    def set_kept_from_idea(self, pid: str, vid: str, ref: dict[str, str], *, anim_ref_asset_id: str | None = None, body: Body | None = None,
                           body_points: dict[str, Any] | None = None, note: str | None = None, shell_asset_id: str | None = None) -> Profile:
        """CW1: a version made by *Keep ▶* — where it came from, and the variant's clay carried over: the A-pose picture as its animation
        reference, the body fitted to it with its points, the shell made from it."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            v.from_idea = IdeaRef.model_validate(ref)
            if anim_ref_asset_id:
                v.anim_ref_asset_id = anim_ref_asset_id
            if body is not None:                                       # fitted to that picture — or (Prototype ▸ on a figure in Clay) by hand
                v.body, v.body_fit_from, v.body_points, v.anim_ref_note = body, anim_ref_asset_id, body_points if anim_ref_asset_id else None, note
            if shell_asset_id:
                v.shell_asset_id, v.shell_from = shell_asset_id, anim_ref_asset_id
        return self._change_version(pid, vid, apply)

    def set_shell(self, pid: str, vid: str, asset_id: str | None, source: str | None, figure_box: list | None = None) -> Profile:
        """CS2: a character version's shell and the reference it was made from (None clears both). A product of the version like its
        animation reference: no revision guard, a final version takes it too. D196: the body takes the sole the shell's picture shows
        (`figure_box`, the matte's cut-out) when the body was fitted to that picture; a shell cleared takes it off."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "character":
                raise ValueError("only a character has a shell (a prop has its 3D model)")
            v.shell_asset_id, v.shell_from = asset_id, (source if asset_id else None)
            if v.body is not None:
                v.body = with_sole(v.body, v.body_points, v.body_fit_from, v.shell_from, figure_box, v.fit)
        return self._change_version(pid, vid, apply)

    def set_model_joints(self, pid: str, vid: str, of: str, joints: dict[str, Any], only: set[str] | None, report: dict[str, Any], over_hand: bool = False) -> Profile:
        """S3 (D317): what a reading found in the version's 3D model, on its body; what a hand has set stays (model_joints.kept). A product of the
        version like its model: no revision guard, a final version takes it too."""
        from .model_joints import kept

        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "character":
                raise ValueError("only a character has a skeleton")
            body = v.body or Body()
            before = v.skeleton_read if v.skeleton_read and v.skeleton_read.get("of") == of else None
            if only is not None and (body.skeleton is None or body.skeleton.of != of):
                raise ValueError("the skeleton changed while the hands were read: read them again")
            sk = kept(body.skeleton, of, joints, over_hand, only)
            read = {**((before or {}).get("joints") or {}), **{j: [round(float(x), 5) for x in p] for j, p in joints.items()}} if only is not None else \
                {j: [round(float(x), 5) for x in p] for j, p in joints.items()}
            both = {k: {**((before or {}).get(k) or {}), **(report.get(k) or {})} if only is not None else report.get(k) or {} for k in ("off_cm", "sides")}
            hands = {"r_hand", "l_hand"}
            lost = report.get("lost") or [] if only is None else sorted((set((before or {}).get("lost") or []) - hands) | (set(report.get("lost") or []) & hands))
            v.skeleton_read = {"of": of, "at": report.get("at"), "joints": read, **both, "lost": lost}
            v.body = Body.model_validate({**body.model_dump(), "skeleton": sk.model_dump()})
        return self._change_version(pid, vid, apply)

    def change_skeleton(self, pid: str, vid: str, move: dict[str, list[float]], back: list[str] | None, start: dict[str, Any] | None = None) -> Profile:
        """S3: joints set by hand (`move`, in the model's own frame), joints put back where the reading had them (`back`; an empty list: all), or a
        skeleton begun from elsewhere (`start`: the flat picture's, whole)."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "character":
                raise ValueError("only a character has a skeleton")
            body = v.body or Body()
            now = body.skeleton
            if start is not None:
                if not v.shell_asset_id:
                    raise ValueError("there is no 3D model yet: the joints are set in it")
                now = ModelSkeleton.model_validate({**start, "of": v.shell_asset_id})
            if now is None:
                raise ValueError("there is no skeleton yet: read it from the 3D model, or begin from the picture")
            joints, by_hand = {**now.joints, **move}, set(now.by_hand) | set(move)
            if back is not None:
                read = (v.skeleton_read or {}) if (v.skeleton_read or {}).get("of") == now.of else {}
                was = read.get("joints") or {}
                todo = back or sorted(by_hand)
                if missing := [j for j in todo if j not in was]:
                    raise ValueError(f"never read from this 3D model: {', '.join(missing)}")
                joints |= {j: was[j] for j in todo}
                by_hand -= set(todo)
            v.body = Body.model_validate({**body.model_dump(), "skeleton": {**now.model_dump(), "joints": joints, "by_hand": sorted(by_hand)}})
        return self._change_version(pid, vid, apply)

    def drop_skeleton(self, pid: str, vid: str) -> Profile:
        """S3: no skeleton of its own: the figure has its own sizes again, as before."""
        def apply(v: ProfileVersion, cur: Profile) -> Any:
            if v.body is None or v.body.skeleton is None:
                return False
            v.body = Body.model_validate({**v.body.model_dump(), "skeleton": None})
        return self._change_version(pid, vid, apply) or self.profile(pid)  # type: ignore[return-value]

    def set_skeleton_how(self, pid: str, vid: str, settings: SkeletonSettings | None) -> Profile:
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "skeleton_how", settings))

    def set_anim_test_settings(self, pid: str, vid: str, settings: "AnimTestSettings | None") -> Profile:
        """RS2c (Q16): the version's turn-test settings, as its form sent them."""
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "anim_test", settings))

    def set_set_run(self, pid: str, vid: str, run: SetRun | None) -> Profile:
        """RS2b (Q16): a place version's set-run settings, as its forms sent them (None: back to the defaults)."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            if cur.cls != "place":
                raise ValueError("only a place has a set")
            v.set_run = run
        return self._change_version(pid, vid, apply)

    def set_guide_settings(self, pid: str, vid: str, settings: GuideSettings | None) -> Profile:
        """D234: the version's guide settings, as its rack sent them (None: back to the defaults). No revision guard, like the fit's."""
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "guide", settings))

    def set_fit_settings(self, pid: str, vid: str, settings: FitSettings | None) -> Profile:
        """D232: the version's body-fit settings, as its run form sent them (None: back to the defaults). No revision guard: a setting of
        a product, like the mesh's."""
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "fit", settings))

    def set_mesh_settings(self, pid: str, vid: str, settings: MeshSettings | None) -> Profile:
        """RS2 (Q16): the version's image → 3D settings, as its run form sent them (None: back to the defaults). No revision guard: a
        setting of a product, like its shell."""
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "mesh", settings))

    def set_anim_test(self, pid: str, vid: str, clip_id: str | None) -> Profile:
        """CA0: the version's latest test animation (a clip). No revision guard, a final version too (a product, like its reference)."""
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "anim_test_clip_id", clip_id))

    def version_of_album(self, gid: str) -> tuple[Profile, ProfileVersion] | None:
        """D122: the Cast version whose reference set is this album page, if any (an album trained on goes to its version)."""
        for p in self.profiles():
            for v in p.versions:
                if v.group_id == gid:
                    return p, v
        return None

    def set_version_lora(self, pid: str, vid: str, lora: str | None, trigger: str | None) -> Profile:
        """LT2: the trainer's promotion (and a delete's clearing) — server-side, no revision guard; a locked version takes it too (the LoRA is
        the version's product, not an edit of its reference set)."""
        def apply(v: ProfileVersion, cur: Profile) -> None:
            v.lora, v.trigger = lora, trigger
        return self._change_version(pid, vid, apply)

    def clear_lora(self, lid: str) -> list[Profile]:
        """Every version pointing at a deleted LoRA loses its slot (the trigger stays — a retrain reuses it)."""
        out = []
        for p in self.profiles():
            if any(v.lora == lid for v in p.versions):
                for v in p.versions:
                    if v.lora == lid:
                        out.append(self.set_version_lora(p.id, v.id, None, v.trigger))
        return out

    def new_version(self, pid: str, groups: GroupStore) -> Profile:
        """A full copy of the current version (loom R53 / R58): the reference set duplicated (its assets copied — an asset lives on one page,
        D34), the fields copied, `derived_from` stamped; the copy becomes the current version, open. Review K30: under the lock from the
        read to the write (two at once would both be v{n}; a product landing meanwhile stays)."""
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            src = cur.version()
            n = max(int(v.id[1:]) for v in cur.versions if v.id[1:].isdigit()) + 1
            g = groups.duplicate_group(src.group_id)
            groups.update(g.id, name=f"{cur.name} · v{n}")
            from .bins import as_role, home
            base = f"world/{cur.cls}/{cur.id}"
            as_role(groups, g.id, home(groups, f"{base}/v{n}", {base: cur.name}), "reference")   # U2 (G1): the new version's home, its copy inside
            g = groups.groups[g.id]
            carried = {*SHEET_FIELDS, "poses", "place_set", "pieces", "pano", *VERSION_CARRIED}                         # K (D157 Q6): the A-pose references, the fit, the shell, the model too
            v = ProfileVersion.model_validate({**src.model_dump(include=carried), "id": f"v{n}", "group_id": g.id,   # D93 (B4): the sheet copied, a label of its own; AP1b: the poses fitted to its body; CW6: a place's set
                                               "hero_asset_id": g.cover_id if src.hero_asset_id else None, "derived_from": src.id})
            if v.place_set is not None and any(f.fill_job_id for f in v.place_set.faces):          # V24: a Fill running on the source stays the source's
                v = v.model_copy(update={"place_set": v.place_set.model_copy(update={"faces": [f.model_copy(update={"fill_job_id": None}) for f in v.place_set.faces]})})
            p = cur.model_copy(update={"versions": [*cur.versions, v], "current": v.id, "revision": cur.revision + 1, "updated_at": utc_now()})
            check_profile(p)
            self.save_profile(p)
            return p

    def lock_version(self, pid: str, vid: str, groups: GroupStore) -> Profile:
        """The version becomes final: its reference group is locked (every mutation route answers 423), its fields read-only; mentions keep
        resolving to it. Review K30: under the lock."""
        with _LOCK:
            cur = self.profile(pid)
            if cur is None:
                raise KeyError(pid)
            v = cur.version(vid)
            if v.state == "final":
                return cur
            if not v.hero_asset_id:
                raise ValueError("a version without a hero cannot be locked")
            groups.set_locked(v.group_id, True)
            versions = [x.model_copy(update={"state": "final", "locked_at": utc_now()}) if x.id == vid else x for x in cur.versions]
            return self._change_profile(pid, lambda c: c.model_copy(update={"versions": versions}))

    def set_basis(self, pid: str, vid: str, basis: list[BasisPicture] | None, revision: int | None, cat: Catalogue) -> Profile:
        """D295: the pictures a version is drawn from, in the order the models get them (None: its reference set again). They stay where they are
        in the Bin."""
        ids = [b.asset_id for b in basis or []]
        if len(set(ids)) != len(ids):
            raise ValueError("a picture is in the basis once")
        recs = {r.id: r for r in cat.get_many(ids)}

        def put(v: ProfileVersion, cur: Profile) -> None:
            if revision is not None and revision != cur.revision:
                raise StaleProfile(f"the profile is at revision {cur.revision}, the change is based on {revision} — reload it first")
            if v.state != "open":
                raise VersionLocked(f"{cur.name} {v.label or v.id} is final — its look is fixed; make a new version to change its basis")
            had = {b.asset_id for b in v.basis or []}
            if bad := [i for i in ids if i not in had and ((r := recs.get(i)) is None or r.trashed_at is not None or r.kind != "image")]:
                raise ValueError(f"not a picture of this project: {', '.join(bad)}")
            v.basis = basis
        return self._change_version(pid, vid, put)

    def set_candidates(self, pid: str, vid: str, group_id: str) -> Profile:
        return self._change_version(pid, vid, lambda v, cur: setattr(v, "candidates_group_id", group_id))   # review K30

    def ensure_candidates(self, pid: str, vid: str | None, groups: GroupStore) -> tuple[Profile, str, bool]:
        """The version's candidates page — made on first use (Expand, a casting run from Generate, "as a candidate"): (profile, its id, made).
        Review K30: checked and made under the lock (two first uses at once make one page)."""
        with _LOCK:
            p = self.profile(pid)
            if p is None:
                raise KeyError(pid)
            v = p.version(vid)
            if v.candidates_group_id and v.candidates_group_id in groups.groups:
                return p, v.candidates_group_id, False
            from .bins import version_home
            gid = groups.create(f"{p.name} · {v.id} · candidates", parent_id=version_home(groups, p, v.id).id, kind="role", role="candidates").id   # U2 (G1)
            return self.set_candidates(pid, v.id, gid), gid, True

    def add_assets(self, pid: str, vid: str | None, ids: list[str], role: Literal["hero", "reference", "candidate"], groups: GroupStore,
                   cat: Catalogue) -> dict[str, Any]:
        """D93 (A2) "Add to character ▸": images into a version — the hero (it joins the reference set as its cover), the reference set or the
        candidates page. An image from Unprocessed or from this version's own candidates page moves; one that lives on any other page (an
        album page, another profile's set) is copied and the original stays where it is — said in the reply, never taken silently. A final
        version refuses (VersionLocked)."""
        p = self.profile(pid)
        if p is None:
            raise KeyError(pid)
        v = p.version(vid)
        if v.state != "open":
            raise VersionLocked(f"{p.name} {v.id} is final — its look is fixed; make a new version to add to it")
        if not ids:
            raise ValueError("no images given")
        if role == "hero" and len(ids) != 1:
            raise ValueError("one image is the hero")
        for aid in ids:
            r = cat.get(aid)
            if r is None or r.trashed_at is not None or r.kind != "image":
                raise ValueError(f"{aid} is not an image in the Catalogue")
        made = False
        if role == "candidate":
            p, target, made = self.ensure_candidates(pid, v.id, groups)
            v = p.version(v.id)
        else:
            target = v.group_id
        own = {v.candidates_group_id} - {None, target}
        from .bins import is_free
        out, moved, copied, already = [], [], {}, []
        for aid in dict.fromkeys(ids):
            where = groups.parent.get(("asset", aid))
            if where == target:
                already.append(aid); out.append(aid)
            elif where in own or is_free(groups, where):                     # B4 (D159): from the Sketches or Imports, as from Unprocessed
                groups.move([("asset", aid)], target)
                moved.append(aid); out.append(aid)
            else:
                dup = cat.duplicate(aid)
                if dup is None:
                    raise ValueError(f"{aid} could not be copied")
                groups.move([("asset", dup.id)], target)
                copied[aid] = dup.id; out.append(dup.id)
        if role == "hero":
            groups.update(target, cover_id=out[0])

            def hero(x: ProfileVersion, cur: Profile) -> None:              # review K30: into the profile as it is now, under the lock
                if x.state != "open":
                    raise VersionLocked(f"{cur.name} {x.id} is final — its look is fixed; make a new version to add to it")
                x.hero_asset_id = out[0]
            p = self._change_version(pid, v.id, hero)
        return {"profile": p, "group_id": target, "role": role, "asset_ids": out, "moved": moved, "copied": copied, "already": already, "made_page": made}

    def delete_profile(self, pid: str, groups: GroupStore | None = None) -> bool:
        """The record goes; its groups and images stay in the album (unlocked again)."""
        with _LOCK:
            p = self.profile(pid)
            if p is None:
                return False
            if groups is not None:
                for v in p.versions:
                    if v.group_id in groups.groups and groups.groups[v.group_id].locked:
                        groups.set_locked(v.group_id, False)
            unlink(self.profile_path(pid), missing_ok=True)            # review K88: fsio's retries (a reader holding the file on Windows)
            return True


def style_of(recipe: T2I, store: StoryStore | None) -> StoryStyle | None:
    """The style a recipe asks for and has not read yet (D85); look.resolve puts it in."""
    if not recipe.style_id or recipe.style_text is not None:
        return None
    if store is None:
        raise ValueError("a style needs an open project")
    s = store.style(recipe.style_id)
    if s is None:
        raise ValueError(f"style {recipe.style_id} does not exist")
    return s
