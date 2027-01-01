"""CA0 (D94, proto01_animate 01 §9): a character's body — on its Cast version's sheet (story.ProfileVersion.body) and copied onto the Stage
figure bound to that version (stages.StageObject.body), where it shapes the dummy: height, build, proportions, rigid attachments.

proto01_UIcast CS1 (D136, D137): ×1 is an adult (S3 — the dummy's neck 12 cm at 1.75 m, the head's pivot at the jaw), the elbows', knees',
hips' and feet's own factors (S5, S6), the figure (♀ / ♂: the Detailed mannequin, the Simple dummy retired, U18), the rest hand (S2) and a
fit that stays human unless the picture insists (S7)."""
from __future__ import annotations

import math
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from .hands import Feet, Hands
from .params import p

BodyBuild = Literal["slim", "average", "broad", "heavy"]
AttachmentKind = Literal["tail", "horns", "ears", "wings", "antennae", "hat", "backpack", "other"]
BodyJoint = Literal["root", "spine", "head", "r_shoulder", "l_shoulder", "r_elbow", "l_elbow"]
FigureKind = Literal["female", "male"]
HandPresetName = Literal["open", "relaxed", "fist", "point", "grip", "pinch"]
ELBOW_AT = 29 / 56               # the upper arm's share of the arm (builders.ts: 0.29 + 0.27 at ×1)
JOINT_KEYS = frozenset(("root", "spine", "neck", "head", "r_shoulder", "r_elbow", "l_shoulder", "l_elbow", "r_hip", "r_knee", "l_hip", "l_knee",
                        "r_wrist", "l_wrist", "r_ankle", "l_ankle"))   # D183: the twelve joints and the four ends a hand can place on the shell
KNEE_AT = 44 / 87                # the thigh's share of the leg (0.44 + 0.43)
SOLE_MAX = 0.4                   # D196: the most a shoe lifts the ankle (dummy units ≈ metres at 1.75 m; char01's work boots 0.12)


class BodyAttachment(BaseModel):
    """CA0 (01 §9b N1): a rigid part that follows a joint of the figure — a tail, horns, folded wings. Shown on the Stage dummy and in its
    clay and depth passes; not in the pose pass (Wan Animate guesses its motion from the reference)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: AttachmentKind
    joint: BodyJoint | None = None                # None = the kind's own place (horns, ears, antennae, hat → head; wings, backpack → spine; tail → root)
    size: float = Field(1.0, ge=0.2, le=3.0)
    note: str = Field("", max_length=80)


class HandRest(BaseModel):
    """S2 (proto01_UIcast 03 §3.1): the character's hands at rest — what every pose of its Detailed figure starts from (a key's hand preset
    still turns them): a preset's curl, scaled. The GLB's own flat, fanned hand is never the rest."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    preset: HandPresetName = "relaxed"
    curl: float = Field(1.0, ge=0.0, le=1.6)      # × the preset's curl (0: the open hand)
    spread: float = Field(0.0, ge=-10.0, le=30.0)  # CS2: the fingers fanned (degrees at the knuckles, the index's way out; − closes them)
    thumb: float = Field(0.0, ge=-30.0, le=40.0)   # CS2: the thumb opened from the palm (degrees)


class FigureMotion(BaseModel):
    """D236 (.docs/racks 00 §3): how the figure moves in scenes (frontend motion/contact.ts) — the defaults what every scene ran with (T8).
    On the body, so every stage figure bound to the version carries it."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    ease_frames: int = Field(2, ge=0, le=24, description="A clip's stances' heights eased over this many frames each side when the feet are "
                             "kept on the floor (2).", json_schema_extra=p("ease over", step=1, unit="frames"))
    under_mm: float = Field(3.0, ge=0.0, le=100.0, description="A foot this far under the floor is bent up onto it (3 mm).",
                            json_schema_extra=p("foot under the floor from", step=0.5, unit="mm"))
    gaze_yaw: float = Field(80.0, ge=0.0, le=180.0, description="How far the head turns sideways to look at something (80°).",
                            json_schema_extra=p("look sideways up to", step=1, unit="°"))
    gaze_up: float = Field(35.0, ge=0.0, le=90.0, description="How far the head tips up to look (35°).", json_schema_extra=p("look up to", step=1, unit="°"))
    gaze_down: float = Field(45.0, ge=0.0, le=90.0, description="How far the head tips down to look (45°).", json_schema_extra=p("look down to", step=1, unit="°"))
    clear_step: float = Field(3.0, ge=0.5, le=20.0, description="The arms are swung clear of a broad torso in steps of this many degrees (3°).",
                              json_schema_extra=p("arms cleared in steps of", step=0.5, unit="°"))
    clear_max: float = Field(45.0, ge=0.0, le=120.0, description="… at most this far (45°); 0 never clears them.",
                             json_schema_extra=p("arms cleared up to", step=1, unit="°"))
    clear_margin_cm: float = Field(2.0, ge=0.0, le=20.0, description="How far the arm keeps off the torso when cleared (2 cm).",
                                   json_schema_extra=p("arm off the torso by", step=0.5, unit="cm"))


FINGERS = ("thumb", "index", "middle", "ring", "pinky")
# S3 (D315, D316): loom2's one skeleton (frontend jointNames.ts): 52 joints, and the points that turn nothing but are drawn in the openpose
TRUNK_JOINTS = ("root", "spine", "waist", "chest", "neck", "head")
LIMB_JOINTS = ("collar", "shoulder", "elbow", "wrist", "hip", "knee", "ankle", "ball")
BODY_JOINTS = (*TRUNK_JOINTS, *(f"{s}_{j}" for s in "rl" for j in LIMB_JOINTS))
HAND_JOINTS = {s: tuple(f"{s}_{f}{k}" for f in FINGERS for k in (1, 2, 3, "_tip")) for s in "rl"}
SKELETON_POINTS = ("nose", "r_eye", "l_eye", "r_ear", "l_ear", *(f"{s}_{k}" for s in "rl" for k in ("toe", "small", "heel")))
SKELETON_NAMES = frozenset((*BODY_JOINTS, *HAND_JOINTS["r"], *HAND_JOINTS["l"], *SKELETON_POINTS))


class ModelSkeleton(BaseModel):
    """S3 (D316, D317): where the joints stand in somebody's own 3D model: shares of the model's height, the floor at y 0, x and z from the middle
    of its box; it faces +z, its left is at +x. Read from the model (model_joints.py), taken over from the flat picture's fit, or set by hand. The
    figure's tree, the binding, the openpose and the posing are made from it (modelSkeleton.ts); a body without it is what it was before.
    `kind`: a human's 52 joints; skeletons of one's own come later and bring their tree with them."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["human"] = "human"
    of: str                                        # the 3D model (an asset id) the joints were set in; another model now: they belong to the one before
    how: Literal["model", "picture"] = "model"     # where they began: read from the model, or the flat picture's fit
    joints: dict[str, list[float]]
    by_hand: list[str] = Field(default_factory=list, max_length=100)   # the ones a hand has set: a reading leaves them, unless it is told otherwise
    nose_y: float = Field(gt=0.2, le=1.2)          # the height the nose was first read at: the figure's size hangs on it, and a dot pulled changes no size

    @field_validator("joints")
    @classmethod
    def _joints(cls, v: dict[str, list[float]]) -> dict[str, list[float]]:
        for k, xyz in v.items():
            if k not in SKELETON_NAMES:
                raise ValueError(f"not a joint of the skeleton: {k!r}")
            if len(xyz) != 3 or any(not isinstance(x, (int, float)) or not math.isfinite(x) or abs(x) > 1.5 for x in xyz):
                raise ValueError(f"{k}: three numbers in the model's own frame")
        if missing := [j for j in (*BODY_JOINTS, "nose") if j not in v]:
            raise ValueError(f"the skeleton lacks: {', '.join(missing)}")
        for names in HAND_JOINTS.values():
            if 0 < sum(n in v for n in names) < len(names):
                raise ValueError("a hand has all of its fingers' joints or none")
        return {k: [round(float(x), 5) for x in xyz] for k, xyz in v.items()}


class Body(BaseModel):
    """CA0 (D94, 01 §9 answer 3): the body on the Cast sheet — it shapes the figure's Stage dummy when the figure is bound to this version.
    Height in metres; the proportions are factors of the default dummy (1 = the 1.75 m adult); the build widens or narrows it."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    height_m: float = Field(1.75, ge=0.3, le=4.0)
    build: BodyBuild = "average"
    figure: FigureKind = "female"                  # U18: the Detailed mannequin the character's figures are (♀ / ♂)
    head: float = Field(1.0, ge=0.5, le=3.0)       # RG4 (D187 R6): to 3 for a humanoid (a human's fit stays within 2.5: HUMAN_LIMITS)
    torso: float = Field(1.0, ge=0.6, le=1.6)
    shoulders: float = Field(1.0, ge=0.6, le=1.8)
    hips: float = Field(1.0, ge=0.6, le=1.6)       # S7: the hips' width (no longer the fit's fixed anchor)
    arms: float = Field(1.0, ge=0.6, le=1.8)       # RG4: to 1.8 for a humanoid (a ghoul's reach); a human's fit within 1.6
    elbow: float = Field(ELBOW_AT, ge=0.35, le=0.65)   # S6: the elbow's place, the upper arm's share of the arm
    legs: float = Field(1.0, ge=0.4, le=1.6)       # RG4: from 0.4 for a humanoid (a dwarf's legs); a human's fit from 0.5
    knee: float = Field(KNEE_AT, ge=0.35, le=0.65)     # S6: the knee's place, the thigh's share of the leg
    neck: float = Field(1.0, ge=0.5, le=3.0)       # CA1b (D104): the neck's length (the head above the shoulders); ×1 an adult's (S3)
    hands: float = Field(1.0, ge=0.5, le=1.6)      # CA1b: the Detailed figure's hands (the pose pass draws them, D101)
    feet: float = Field(1.0, ge=0.5, le=1.6)       # CA1b: the feet (the dummy's and the Detailed figure's); fitted from the toes (S5)
    hand_rest: HandRest = Field(default_factory=HandRest)
    head_forward: float = Field(0.0, ge=-30.0, le=40.0)   # CS2: the head carried forward of the neck (degrees: a stoop +, a proud stance −)
    shoulder_drop: float = Field(1.0, ge=0.0, le=3.0)     # CS2: the shoulders under the neck joint (×1: 0.04 · torso; 0 square, 2–3 sloped)
    feet_out: float = Field(0.0, ge=-20.0, le=45.0)       # CS2: the feet turned out at rest (degrees)
    sole: float = Field(0.0, ge=0.0, le=SOLE_MAX)         # D196: the ankle's lift over the floor in the character's shoes, in the dummy's
    #                                                       units (over ×1's bare 0.04): set from the shell's picture (sole_of), 0 without one
    locks: list[str] = Field(default_factory=list, max_length=16)   # CS2: the factors *Fit again* leaves as the author set them
    attachments: list[BodyAttachment] = Field(default_factory=list, max_length=6)
    joint_offsets: dict[str, list[float]] = Field(default_factory=dict)   # D183 (C2c): a joint placed on the shell by hand — metres from where
    #                                                                       the fitted body puts it, in its parent's frame (builders.ts applies it;
    #                                                                       the bench writes it); the fit leaves them, *Reset* clears them
    humanoid: bool = False                         # RG4 (D187 R6): a humanoid, not a human — the parts' ranges widened (arms to 1.8, legs
    #                                                from 0.4, the head to 3) for the fit and the bench, no adult-range warnings
    hand_shape: Hands | None = None                # RG1 (D187): the character's own hands, read from its hand picture (hands.py); None = the
    #                                                mannequin's; the size stays `hands`, fitted from the A-pose's palm
    foot_shape: Feet | None = None                 # RG1 (D188): its own feet, read from its feet picture (or the A-pose side view); None = the mannequin's
    motion: FigureMotion | None = None             # D236: how the figure moves in scenes (its rack); None = the defaults
    skeleton: ModelSkeleton | None = None          # S3 (D317): the joints in the character's own 3D model; None = the figure's own sizes, as before

    @field_validator("joint_offsets")
    @classmethod
    def _offsets(cls, v: dict[str, list[float]]) -> dict[str, list[float]]:
        if len(v) > 16:
            raise ValueError("at most 16 joints placed")
        out: dict[str, list[float]] = {}
        for k, xyz in v.items():
            if k not in JOINT_KEYS:
                raise ValueError(f"not a joint of the figure: {k!r}")
            if len(xyz) != 3 or any(not isinstance(x, (int, float)) or abs(x) > 0.6 for x in xyz):
                raise ValueError(f"{k}: three offsets of at most 0.6 m")
            if any(abs(x) > 1e-6 for x in xyz):                                 # a zero offset is no offset
                out[k] = [round(float(x), 4) for x in xyz]
        return out


def rebase_body(raw: dict[str, Any]) -> dict[str, Any]:
    """S3: a body stored before ×1 was an adult (the profile record's schema 2, the stage's 2: the neck 0.06, the head's pivot 0.08·head under
    the nose) as one of now (the neck 0.12, the pivot 0.02·head under the nose, every head point 0.06·head lower on it) — every point of
    the figure where it was: neck = (neck + head) / 2. The records' migrations call it on read (story.Profile, stages.migrate)."""
    n, hd = float(raw.get("neck", 1.0)), float(raw.get("head", 1.0))
    return {**raw, "neck": round(min(3.0, max(0.5, (n + hd) / 2)), 4)}


# ---- D168 (M9): a body nobody has set, seeded from the sheet's words -----------------------------------------------------------------
_MALE = r"\b(man|men|boy|gentleman|male|father|grandfather|husband|son|brother|king|he|his|him|beard|bearded|moustache|mustache)\b"
_FEMALE = r"\b(woman|women|girl|lady|female|mother|grandmother|wife|daughter|sister|queen|she|her|hers)\b"
_BUILDS = (("heavy", r"\b(heavy-?set|heavy|stout|portly|fat|plump|burly|rotund|big-bellied|chubby)\b"),
           ("broad", r"\b(broad|stocky|muscular|brawny|thickset|well-built|athletic)\b"),
           ("slim", r"\b(slim|slender|thin|wiry|petite|lean|skinny|willowy|frail|bony)\b"))
_CHILD = r"\b(child|kid|toddler|little (?:boy|girl))\b"
_TALL, _SHORT = r"\b(tall|towering|lanky)\b", r"\b(small|short|petite|tiny|diminutive)\b"
_ELDERLY = r"\b(elderly|old|aged|in (?:his|her|their) (?:seventies|eighties|nineties))\b"


def body_from_words(text: str) -> dict[str, Any]:
    """D168 (M9): what a character sheet's words say of its body — the figure (more man words than woman words, or the other way; neither
    or a tie says nothing), the build (heavy-set, broad, slim — the first that the words name, in that order) and the height (a man 1.78 m,
    a woman 1.66 m, else 1.75 m; tall +0.12, small or short −0.10, elderly −0.03; a child 1.25 m). Only what the words say is returned."""
    import re
    t = (text or "").lower()
    out: dict[str, Any] = {}
    m, f = len(re.findall(_MALE, t)), len(re.findall(_FEMALE, t))
    if m != f:
        out["figure"] = "male" if m > f else "female"
    for build, rx in _BUILDS:
        if re.search(rx, t):
            out["build"] = build
            break
    if re.search(_CHILD, t):
        out["height_m"] = 1.25
    else:
        h = {"male": 1.78, "female": 1.66}.get(out.get("figure", ""), 1.75)
        h += 0.12 if re.search(_TALL, t) else -0.10 if re.search(_SHORT, t) else 0.0
        h -= 0.03 if re.search(_ELDERLY, t) else 0.0
        if out or abs(h - 1.75) > 1e-6:
            out["height_m"] = round(h, 2)
    return out


def seed_body(body: Body | None, words: str) -> Body:
    """D168: the body the fit starts from — the author's when they set one, else Body's defaults moved by what the sheet's words say."""
    if body is not None and body.model_copy(update={"hand_shape": None, "foot_shape": None}) != Body():
        return body
    return Body(**body_from_words(words), **({"hand_shape": body.hand_shape, "foot_shape": body.foot_shape} if body is not None else {}))   # RG1: read hands kept


# ---- CA1b (D104): the body fitted to the character's animation reference -------------------------------------------------------------
BUILD_WIDTH = {"slim": 0.85, "average": 1.0, "broad": 1.15, "heavy": 1.3}      # frontend stage/body.ts
PALM_PER_LEG = 0.147          # the Detailed figure's palm (wrist → the middle finger's base) per leg length, measured on Stage in the A-pose front (CS1, journal 2026-10-25; 0.149 before)
TOES_PER_LEG = 0.058          # S5: the Detailed figure's toes (big toe ↔ small toe, front view) per leg length, measured on Stage (CS1, journal 2026-10-25)
A_POSE_DEG = 22.0             # the reference's stance (frontend stage/turnTest.ts A_POSE): arms 22° away from the body
FITTED = ("head_w", "head_neck", "torso", "shoulders", "hips", "leg", "arm", "palm", "elbow_at", "knee_at", "toes")
# D140 measured the whole hand (wrist → the middle fingertip) too and did not keep it: SDPose reads a real straight hand at 1.43–1.76 palms
# against the Detailed hand's 1.85–1.91, so the fit's hands came out 12–24 % smaller than from the palm on the same pictures (journal).
HUMAN_LIMITS = {"head": (0.5, 2.5), "arms": (0.6, 1.6), "legs": (0.5, 1.6)}   # RG4: a human's fit within these; a humanoid's to the fields'
PULL = 0.02                   # S7: the weight of each factor's pull toward its adult value, against log-ratio residuals (≈ 2 % of a measure)
DEFAULTS = {"elbow": ELBOW_AT, "knee": KNEE_AT}
EARS_PER_HEAD = 0.19          # builders.ts: the ear markers at ±0.095·head — ear to ear on the figure
MEASURE_OF_FACTOR = {"head": "head_w", "hands": "palm", "elbow": "elbow_at", "knee": "knee_at", "feet": "toes"}   # a factor read only from its measure


class FitCalc(BaseModel):
    """D233 (proto01_rig 02 §12): every value of the fit's calculation — the defaults the constants above (what every fit before ran with).
    story.FitSettings is the author's copy, kept on the version; `FitSettings.calc()` gives this."""
    conf: float = 0.3                               # a body point counts from this sureness
    hand_conf: float = 0.3                          # a hand point's
    foot_conf: float = 0.3                          # a foot point's
    weights: dict[str, float] = {}                  # a measure → how much it counts (absent: 1; 0 leaves it out)
    palm_per_leg: float = PALM_PER_LEG
    toes_per_leg: float = TOES_PER_LEG
    ears_per_head: float = EARS_PER_HEAD
    pull: float = PULL
    homes: dict[str, float] = {}                    # a factor → the value the pull draws it toward (absent: DEFAULTS', else 1)
    limits: dict[str, tuple[float, float]] = {}     # a factor → a human's range (absent: HUMAN_LIMITS', else the field's)
    max_step: float = 0.2                           # the solver's largest step, in log factors (≈ 22 %)
    iterations: int = 300
    arms_close: float = 0.10                        # ARMS_CLOSE
    t_pose_deg: float = 70.0                        # T_POSE_DEG
    several_share: float = 0.5                      # SEVERAL_SHARE
    sole: bool = True                               # D196: the shoes lift the ankle
    sole_max: float = 0.4                           # SOLE_MAX


CALC = FitCalc()


def _nose_ankle(b: Body) -> tuple[float, float]:
    """The dummy's nose and ankles over its floor, in its own units (builders.ts `mannequin`; D196: the sole under the ankles)."""
    import math
    hip = 0.07 + 0.88 * b.legs + b.sole
    nose_y = hip + 0.06 + 0.44 * b.torso + 0.12 * b.neck * math.cos(math.radians(b.head_forward)) + 0.02 * b.head   # S3: the neck to the pivot (CS2: leaning), the nose
    return nose_y, hip - 0.04 - 0.87 * b.legs


def sole_of(points: dict[str, Any] | None, figure_box: list | None, b: Body, c: FitCalc | None = None) -> float:
    """D196: the ankle's lift over the floor in the character's shoes, in the dummy's units — the picture's soles (the bottom of the shell's
    figure box: its matte's lowest row) under its ankles, as a share of its nose → ankle height, onto the fitted dummy's (every other ratio
    is over that height, so the sole is solved after the fit and moves none of them). char01's work boots: SDPose's ankles 16 cm over the
    soles where the bare dummy's stand 4 cm, which left everything under her nose 9 % long against her shell. 0 when the box or the points
    do not tell (a shell made before figure boxes, an ankle not seen)."""
    import math
    c = c or CALC
    pose = (points or {}).get("pose") or []
    if not c.sole or not figure_box or len(figure_box) < 6 or len(pose) < 14 or not figure_box[5]:
        return 0.0
    if any(len(pose[i]) < 3 or pose[i][2] < c.conf for i in (0, 10, 13)):
        return 0.0
    canvas = (points or {}).get("canvas") or []
    soles = figure_box[3] * (canvas[1] / figure_box[5] if len(canvas) == 2 else 1.0)   # the box is in the matte's pixels, the points in the fit's
    ax, ay = (pose[10][0] + pose[13][0]) / 2, (pose[10][1] + pose[13][1]) / 2
    h = math.hypot(pose[0][0] - ax, pose[0][1] - ay)                            # as reference_ratios measures it
    if h <= 1 or soles <= ay:
        return 0.0
    nose_y, ankle_y = _nose_ankle(b.model_copy(update={"sole": 0.0}))
    return round(min(c.sole_max, max(0.0, (soles - ay) / h * (nose_y - ankle_y) - ankle_y)), 4)


def dummy_ratios(b: Body, c: FitCalc | None = None) -> dict[str, float]:
    """The Stage dummy (frontend builders.ts `mannequin`) seen from the front in the A-pose, as SDPose would read it: each measure a fraction
    of the height from the nose to the ankles. Kept in step with builders.ts by tests/test_body_fit_ca1b.py's numbers."""
    c = c or CALC
    w = BUILD_WIDTH.get(b.build, 1.0)
    hip = 0.07 + 0.88 * b.legs + b.sole                                      # D196: the shoes lift it all (no ratio moves with them)
    leg, arm = 0.87 * b.legs, 0.56 * b.arms
    spine = hip + 0.06
    shoulder_y = spine + 0.44 * b.torso - 0.04 * b.torso * b.shoulder_drop   # the shoulders' midpoint = OpenPose's neck point (CA1b); CS2's drop
    nose_y, ankle_y = _nose_ankle(b)
    hip_y = hip - 0.04
    h = nose_y - ankle_y
    sx = 0.21 * b.shoulders * (0.5 + 0.5 * w)
    r = {"head_neck": (nose_y - shoulder_y) / h, "torso": (shoulder_y - hip_y) / h, "shoulders": 2 * sx / h, "hips": 0.2 * w * b.hips / h,
         "leg": leg / h, "arm": arm / h, "palm": c.palm_per_leg * leg * b.hands / h,
         "head_w": c.ears_per_head * b.head / h,                    # ear to ear (builders.ts: the ear markers at ±0.095·head)
         "elbow_at": b.elbow, "knee_at": b.knee}                    # the joints' places along their limbs (S6)
    if c.toes_per_leg:
        r["toes"] = c.toes_per_leg * leg * b.feet / h
    return r


def reference_ratios(person: dict, conf: float | None = None, c: FitCalc | None = None) -> dict[str, float]:
    """The same measures from one SDPose person (OpenPose-18 `pose_keypoints_2d`: 0 nose, 1 neck, 2/5 shoulders, 3/6 elbows, 4/7 wrists,
    8/11 hips, 9/12 knees, 10/13 ankles; the 21-point hands, 0 the wrist and 9 the middle finger's base). Only the measures whose points were
    found; raises ValueError when the figure is not whole (no nose, neck, hips or ankles). D232: `conf`, how sure a point must be to count
    (the fit's settings; 0.3 what every fit before used). D233: `c` — the body's, the hands' and the feet's sureness each."""
    import numpy as np
    c = c or CALC
    conf = c.conf if conf is None else conf
    hc, fc = (c.hand_conf, c.foot_conf) if c is not CALC else (conf, conf)
    b = np.array(person.get("pose_keypoints_2d") or [], float).reshape(-1, 3)
    if len(b) < 14 or (b[[0, 1, 8, 11, 10, 13], 2] < conf).any():
        raise ValueError("the reference does not show the whole figure (nose, neck, hips and ankles)")
    ok = lambda *i: all(b[k, 2] >= conf for k in i)  # noqa: E731
    d = lambda i, j: float(np.linalg.norm(b[i, :2] - b[j, :2]))  # noqa: E731
    ank = (b[10, :2] + b[13, :2]) / 2
    hip = (b[8, :2] + b[11, :2]) / 2
    h = float(np.linalg.norm(b[0, :2] - ank))
    if h <= 1:
        raise ValueError("the reference's figure is too small to measure")
    r = {"head_neck": d(0, 1) / h, "torso": float(np.linalg.norm(b[1, :2] - hip)) / h, "hips": d(8, 11) / h,
         "leg": (d(8, 9) + d(9, 10) + d(11, 12) + d(12, 13)) / 2 / h}
    if ok(2, 5):
        r["shoulders"] = d(2, 5) / h
    arms = [d(s, e) + d(e, wr) for s, e, wr in ((2, 3, 4), (5, 6, 7)) if ok(s, e, wr)]
    if arms:
        r["arm"] = sum(arms) / len(arms) / h
    palms = []
    for key in ("hand_left_keypoints_2d", "hand_right_keypoints_2d"):
        q = np.array(person.get(key) or [], float).reshape(-1, 3)
        if len(q) >= 10 and q[0, 2] >= hc and q[9, 2] >= hc:
            palms.append(float(np.linalg.norm(q[0, :2] - q[9, :2])))
    if palms:
        r["palm"] = float(np.median(palms)) / h
    if ok(16, 17):
        r["head_w"] = d(16, 17) / h                                  # ear to ear: the head's size
    elbows = [d(s, e) / (d(s, e) + d(e, wr)) for s, e, wr in ((2, 3, 4), (5, 6, 7)) if ok(s, e, wr) and d(s, e) + d(e, wr) > 1]
    if elbows:
        r["elbow_at"] = float(np.mean(elbows))                     # S6: the elbow's place along the arm
    knees = [d(hp, k) / (d(hp, k) + d(k, a)) for hp, k, a in ((8, 9, 10), (11, 12, 13)) if ok(hp, k, a) and d(hp, k) + d(k, a) > 1]
    if knees:
        r["knee_at"] = float(np.mean(knees))                       # S6: the knee's place along the leg
    f = np.array(person.get("foot_keypoints_2d") or [], float).reshape(-1, 3)
    if len(f) >= 6:                                                # S5: COCO-WholeBody's feet — big toe, small toe, heel; left then right
        toes = [float(np.linalg.norm(f[i, :2] - f[i + 1, :2])) for i in (0, 3) if f[i, 2] >= fc and f[i + 1, 2] >= fc]
        if toes:
            r["toes"] = float(np.median(toes)) / h
    return r


ARMS_CLOSE = 0.10            # S8: a wrist nearer a hip than this share of the height (across the picture): the arms touch the body


T_POSE_DEG = 70.0           # W11: both arms this far from hanging down (shoulder → wrist; an A-pose ≈ 30°, Klein's often 50–60°): a T-pose


def stance_note(person: dict, c: FitCalc | None = None) -> str | None:
    """S8: what the reference's stance gets wrong for a fit and a test — "arms_close" when a wrist sits within ARMS_CLOSE of the height of
    its hip, across the picture (A1's Mara 0.088, Ines 0.080: arms down, hands on the coat; an A-pose's are ≈ 0.15–0.2 out). W11: "t_pose"
    when both arms are held level (each over T_POSE_DEG from hanging down) — fitted, but said. None = fine."""
    import math

    import numpy as np
    c = c or CALC
    b = np.array(person.get("pose_keypoints_2d") or [], float).reshape(-1, 3)
    if len(b) < 14:
        return None
    h = float(np.linalg.norm(b[0, :2] - (b[10, :2] + b[13, :2]) / 2))
    gaps = [abs(b[w, 0] - b[hp, 0]) / h for w, hp in ((4, 8), (7, 11)) if b[w, 2] >= c.conf and b[hp, 2] >= c.conf and h > 1]
    if gaps and min(gaps) < c.arms_close:
        return "arms_close"
    angles = [math.degrees(math.atan2(abs(b[w, 0] - b[s, 0]), b[w, 1] - b[s, 1])) for s, w in ((2, 4), (5, 7)) if b[s, 2] >= c.conf and b[w, 2] >= c.conf]
    return "t_pose" if len(angles) == 2 and min(angles) > c.t_pose_deg else None


SEVERAL_SHARE = 0.5          # W11: a second figure found with at least this share of the first's confidence: the picture shows several


def figures_in(people: list[dict], c: FitCalc | None = None) -> int:
    """W11: how many comparable figures a reference shows (Klein drew three Ines side by side): the first, and each found with at least
    SEVERAL_SHARE of its keypoints' summed confidence."""
    conf = [sum((p.get("pose_keypoints_2d") or [])[2::3]) for p in people]
    share = (c or CALC).several_share
    return sum(1 for x in conf if conf and x >= share * max(conf))


def person_of(points: dict[str, Any]) -> dict[str, Any]:
    """CS2: points as the version keeps them (body_points) back into an SDPose person — the skeleton bench's corrected points refitted."""
    flat = lambda rows: [float(v) for r in (rows or []) for v in (list(r) + [1.0, 1.0, 1.0])[:3]]  # noqa: E731
    return {"pose_keypoints_2d": flat(points.get("pose")), "hand_left_keypoints_2d": flat(points.get("hand_left")),
            "hand_right_keypoints_2d": flat(points.get("hand_right")), "foot_keypoints_2d": flat(points.get("feet"))}


def body_points(person: dict, canvas: list | tuple | None) -> dict[str, Any]:
    """CS1: the points a body was fitted to, as the version keeps them (S4's stance, CS2's bench): the body's 18, both hands' 21, the feet's
    6, each [x, y, confidence], and the picture's size."""
    def rows(key: str) -> list[list[float]]:
        flat = [float(v) for v in (person.get(key) or [])]
        return [[round(flat[i], 2), round(flat[i + 1], 2), round(flat[i + 2], 3)] for i in range(0, len(flat) - 2, 3)]
    return {"canvas": list(canvas or []), "pose": rows("pose_keypoints_2d"), "hand_left": rows("hand_left_keypoints_2d"),
            "hand_right": rows("hand_right_keypoints_2d"), "feet": rows("foot_keypoints_2d")}


def fit_body(measured: dict[str, float], body: Body | None = None, locks: tuple[str, ...] | list[str] = (), pull: float | None = None,
             c: FitCalc | None = None) -> tuple[Body, dict[str, dict[str, float]]]:
    """The body whose dummy shows the reference's proportions: head (from the ears), neck, torso, shoulders, hips, legs, arms, the elbows'
    and knees' places, hands and feet moved (within the field bounds) until the dummy's ratios meet the measured ones; the height, build,
    figure, rest hand and attachments stay the author's, and so does every factor in `locks` (the skeleton bench's, CS2).
    The factors are relative to a dummy that is scaled to the height afterwards, so their overall size is loosely determined (only the
    fixed offsets of builders.ts move the ratios): S7's pull — each factor drawn toward its adult value with a small weight — holds that
    direction near an adult instead of letting it run to a bound (E23b's Mara, fitted without an anchor, ran to the bounds with every ratio
    met), and keeps a loosely read length human unless the picture insists.
    Returns the body and, per measure, the reference's value against the fitted dummy's."""
    import numpy as np
    c = c or CALC
    pull = c.pull if pull is None else pull
    b = (body or Body()).model_copy()
    weight = {k: float(c.weights.get(k, 1.0)) for k in FITTED}            # D233: how much each measure counts; 0 leaves it out
    measured = {k: x for k, x in measured.items() if weight.get(k, 1.0) > 0}
    needs = MEASURE_OF_FACTOR
    keys = ("head", "neck", "torso", "shoulders", "hips", "legs", "arms", "elbow", "knee", "hands", "feet")
    lim = {k: (Body.model_fields[k].metadata[0].ge, Body.model_fields[k].metadata[1].le) for k in keys}
    if not b.humanoid:                                                     # RG4: a human's fit keeps the ranges it had (the fields widened for humanoids)
        lim.update(HUMAN_LIMITS)
        lim.update({k: (min(lo, hi), max(lo, hi)) for k, (lo, hi) in c.limits.items() if k in lim})   # D233: the author's
    unknown = [k for k in keys if k not in locks and (k not in needs or needs[k] in measured) and (k != "feet" or c.toes_per_leg)]
    meas = [k for k in FITTED if k in measured and k in dummy_ratios(b, c)]
    w = np.array([weight[k] for k in meas])
    home = np.log([c.homes.get(k, DEFAULTS.get(k, 1.0)) for k in unknown])

    def at(x: np.ndarray) -> Body:
        return b.model_copy(update={k: float(np.clip(np.exp(v), *lim[k])) for k, v in zip(unknown, x)})

    def resid(x: np.ndarray) -> np.ndarray:
        d = dummy_ratios(at(x), c)
        return np.concatenate([w * np.array([np.log(d[k] / measured[k]) for k in meas]), pull * (x - home)])

    # Levenberg–Marquardt in log factors: damped, each step at most 0.2 (≈ 22 %), held inside the bounds
    x = np.log([getattr(b, k) for k in unknown])
    lam = 1e-3
    for _ in range(c.iterations if unknown else 0):                                 # review K91: every factor locked — nothing to fit, the body as it is
        r = resid(x)
        jac = np.stack([(resid(x + e) - r) / 1e-6 for e in np.eye(len(x)) * 1e-6], axis=1)
        step = np.linalg.solve(jac.T @ jac + lam * np.eye(len(x)), -jac.T @ r)
        step *= min(1.0, c.max_step / max(1e-12, float(np.abs(step).max())))
        nx = np.log([getattr(at(x + step), k) for k in unknown])
        if float(resid(nx) @ resid(nx)) < float(r @ r):
            x, lam = nx, max(1e-6, lam / 3)
        else:
            lam *= 4
        if float(np.abs(step).max()) < 1e-8 or lam > 1e6:
            break
    b = at(x)
    b = b.model_copy(update={k: round(getattr(b, k), 4 if k in DEFAULTS else 3) for k in unknown})
    d = dummy_ratios(b, c)
    report = {k: {"reference": round(measured[k], 4), "fitted": round(d[k], 4)} for k in meas}
    return b, report
