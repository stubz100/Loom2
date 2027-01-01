"""proto05 wave 3 (D300): a keyframe's clay — its **arrangement**: a camera, and who and what stands where.

It is the record today's Clay uses for a scene (stages.py), of purpose `keyframe`: it belongs to one keyframe, stays out of the lists of
scenes, has the project's format, and nothing in it moves. This module makes the first one, in the way the author picked; every one of them is
only a beginning, to be changed by hand. Copied, never shared: no two keyframes have the same arrangement."""
from __future__ import annotations

import math
from dataclasses import dataclass
from statistics import median
from typing import TYPE_CHECKING, Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .cast import CastStore
from .fsio import new_id
from .stages import REFERENCE_HEIGHT_M, Pose, Stage, StageCamera, StageObject, StageRange, StageStore, Transform, bench_objects, check, place_view
from .story import SCENE_COPIED, Profile, ProfileVersion, StoryStore
from .storyboard import BoardStore, Framing, Keyframe, format_aspect, framing_box

if TYPE_CHECKING:
    from .catalogue import Catalogue
    from .workspace import Workspace

NAME = "A keyframe's clay"
EYE_M = 1.5                                        # the camera's height when nothing in the picture tells it
TILTS = [t / 2 for t in range(-90, 161)]           # degrees down (minus: up), from −45 to 80
LEVEL_FIRST = 0.005                                # how much a tilt of 60° must earn: with little to go by, the camera stays level
BUILD = 0.27                                       # how wide somebody standing is, a part of their height: for those whose feet or head the edge cuts off
EDGE = 0.012                                       # nearer to the picture's edge than this part of it: cut off there


# ---- the ways to begin ------------------------------------------------------------------------------------------------------------------------

class Empty(BaseModel):
    """A floor and a camera."""
    kind: Literal["empty"] = "empty"


class Like(BaseModel):
    """A copy of another keyframe's."""
    kind: Literal["keyframe"] = "keyframe"
    keyframe: str


class InPlace(BaseModel):
    """A place's set, seen by its own camera."""
    kind: Literal["place"] = "place"
    member: str
    version: str | None = None                     # None: its current one


class FromScene(BaseModel):
    """A scene of today's Clay at one moment: its things and cameras as they stand there (sampled by the client, which plays the scene)."""
    kind: Literal["scene"] = "scene"
    objects: list[dict[str, Any]] = Field(default_factory=list, max_length=2000)
    cameras: list[dict[str, Any]] = Field(..., min_length=1, max_length=100)
    active_camera: str | None = None
    ambient: float | None = None


class WhereTheyStand(BaseModel):
    """Everybody of the cast with an outline in the picture, where the outline is. Whatever is None is read from the picture."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["people"] = "people"
    lens_mm: float = Field(35.0, ge=8.0, le=400.0, allow_inf_nan=False)
    tilt_deg: float | None = Field(None, ge=-45.0, le=80.0, allow_inf_nan=False)   # how far the camera looks down (minus: up)
    height_m: float | None = Field(None, ge=0.05, le=50.0, allow_inf_nan=False)    # how high the camera is


Three = Annotated[list[Annotated[float, Field(allow_inf_nan=False)]], Field(min_length=3, max_length=3)]


class AsRead(BaseModel):
    """One person of the picture, read as a body and turned into loom2's own pose by the client (`studio/reading.ts`)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    member: str | None = None                      # who it is; None: somebody who is not in the cast
    version: str | None = None                     # None: their current one
    pos: Three
    yaw: float = Field(0.0, allow_inf_nan=False)
    size: float = Field(1.0, ge=0.1, le=10.0, allow_inf_nan=False)   # against the figure's own height: somebody whose height nobody said, a child
    joints: dict[str, Three]
    extra: dict[str, Three] = Field(default_factory=dict)
    ground: float = Field(0.0, allow_inf_nan=False)


class FromPicture(BaseModel):
    """The people of the picture in the poses that were read from it, and the camera it looks taken with. Things of the cast stand by their outline."""
    kind: Literal["read"] = "read"
    pos: Three                                     # the camera
    target: Three
    lens_mm: float = Field(..., ge=8.0, le=400.0, allow_inf_nan=False)
    people: list[AsRead] = Field(..., min_length=1, max_length=16)


Start = Annotated[Empty | Like | InPlace | FromScene | WhereTheyStand | FromPicture, Field(discriminator="kind")]


class LeftOut(BaseModel):
    """In the picture, but nothing of them can stand there yet: no outline, no 3D model, no height."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    name: str
    why: Literal["outline", "model", "height"]


class Begun(BaseModel):
    """What was made, and what the author should look at in it."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    guessed: list[str] = Field(default_factory=list)   # cut by the picture's edge: how far away they stand is a guess by their width
    left_out: list[LeftOut] = Field(default_factory=list)


# ---- where they stand -------------------------------------------------------------------------------------------------------------------------

@dataclass(frozen=True)
class Seen:
    """Somebody's outline as parts of what the framing shows (0 to 1, beyond it outside the framing), and what of them the picture cuts off."""
    left: float
    top: float
    right: float
    bottom: float
    height_m: float
    feet: bool = True
    head: bool = True
    stands: bool = True                            # its foot is on the floor; a thing may stand on something


@dataclass(frozen=True)
class Stood:
    x: float
    y: float
    z: float
    yaw: float
    guessed: bool


def _angles(s: Seen, tan_v: float) -> tuple[float, float]:
    """The directions of the outline's top and bottom, in radians above the middle of the picture."""
    return math.atan((1 - 2 * s.top) * tan_v), math.atan((1 - 2 * s.bottom) * tan_v)


def _away(s: Seen, tan_v: float, tilt: float) -> tuple[float, float] | None:
    """How far away somebody seen whole is, and how high above their feet the camera is; None: not possible with this tilt."""
    top, bottom = (a - tilt for a in _angles(s, tan_v))
    if not -1.5 < bottom < top < 1.5:
        return None
    d = s.height_m / (math.tan(top) - math.tan(bottom))
    return d, -d * math.tan(bottom)


def _by_width(s: Seen, tan_h: float, tan_v: float, tilt: float) -> float:
    """How far away somebody is whose feet or head the edge cuts off, by how wide they are."""
    along = s.height_m * BUILD / max(1e-4, (s.right - s.left) * 2 * tan_h)                       # along the way the camera looks
    slope = math.tan(max(-1.4, min(1.4, math.atan((1 - s.top - s.bottom) * tan_v) - tilt)))      # to the outline's middle
    return along / max(0.05, math.cos(tilt) - slope * math.sin(tilt))


def _spread(heights: list[float]) -> float:
    m = median(heights)
    return sum((h / m - 1) ** 2 for h in heights) / len(heights)


def tilt_of(seen: list[Seen], tan_v: float) -> float:
    """The tilt with which everybody seen whole stands on one floor under one camera — the most level one when several do as well."""
    whole = [s for s in seen if s.feet and s.head and s.stands]
    best, least = 0.0, math.inf
    for deg in TILTS if whole else []:
        got = [_away(s, tan_v, math.radians(deg)) for s in whole]
        if any(g is None or g[1] < 0.1 for g in got):
            continue
        cost = _spread([g[1] for g in got]) + LEVEL_FIRST * (deg / 60) ** 2                       # type: ignore[index]
        if cost < least:
            best, least = deg, cost
    return best


def stand(seen: list[Seen], aspect: float, *, lens_mm: float = 35.0, tilt_deg: float | None = None, height_m: float | None = None) -> tuple[StageCamera, list[Stood]]:
    """The camera, and where each of them stands on the floor before it. Everybody's own height says how far away they are; those seen whole say
    how high the camera is. The middle of them all is the middle of the floor."""
    cam = StageCamera(id=new_id("cam"), name="Camera 1", focal_mm=lens_mm)
    tan_h = cam.sensor_mm / 2 / lens_mm
    tan_v = tan_h / aspect
    deg = tilt_of(seen, tan_v) if tilt_deg is None else tilt_deg
    tilt = math.radians(deg)
    away: list[tuple[float, bool]] = []
    whole: list[float] = []
    cut: list[float] = []
    for s in seen:
        got = _away(s, tan_v, tilt) if s.feet and s.head else None
        d = got[0] if got else _by_width(s, tan_h, tan_v, tilt)
        away.append((d, got is None))
        if got and s.stands and got[1] >= 0.1:
            whole.append(got[1])
        elif s.head and s.stands and abs(t := _angles(s, tan_v)[0] - tilt) < 1.4 and (h := s.height_m - d * math.tan(t)) >= 0.1:
            cut.append(h)
    high = height_m if height_m is not None else median(whole) if whole else median(cut) if cut else EYE_M
    middle = sum(d for d, _ in away) / len(away)
    out = []
    for s, (d, guessed) in zip(seen, away):
        slope = math.tan(max(-1.4, min(1.4, _angles(s, tan_v)[1] - tilt)))
        along = d * math.cos(tilt) - d * slope * math.sin(tilt)
        x = (s.left + s.right - 1) * tan_h * max(0.05, along)
        z = middle - d
        out.append(Stood(x=round(x, 3), y=0.0 if s.stands else round(max(0.0, high + d * slope), 3), z=round(z, 3),
                         yaw=round(math.degrees(math.atan2(-x, middle - z)), 1), guessed=guessed))   # facing the camera
    cam.pos = [0.0, round(high, 3), round(middle, 3)]
    cam.target = [0.0, round(high - middle * math.tan(tilt), 3), 0.0]
    return cam, out


def seen_in(box: list[int], size: tuple[int, int], framing: Framing, aspect: float, height_m: float, stands: bool = True) -> Seen:
    """An outline's box, in the picture's pixels, as the framing shows it."""
    w, h = size
    l, t, r, b = framing_box(framing, w, h, aspect)
    return Seen(left=(box[0] - l) / (r - l), top=(box[1] - t) / (b - t), right=(box[2] - l) / (r - l), bottom=(box[3] - t) / (b - t),
                height_m=height_m, feet=box[3] < h * (1 - EDGE), head=box[1] > h * EDGE, stands=stands)


# ---- the first arrangement --------------------------------------------------------------------------------------------------------------------

def _figure(p: Profile, v: ProfileVersion, at: Transform, colour: int) -> StageObject:
    return StageObject(id=new_id("fig"), kind="mannequin", name=p.name, preset="adult", profile_id=p.id, version=v.id, body=v.body, detail=(v.body.figure if v.body else "female"),
                       shadow_proxy=v.shell_asset_id, pose=Pose(preset="stand"), transform=at, colour_id=colour)


def _thing(p: Profile, v: ProfileVersion, at: Transform, colour: int) -> StageObject:
    return StageObject(id=new_id("mesh"), kind="mesh", name=p.name, asset_id=v.model_asset_id, profile_id=p.id, version=v.id, height_m=v.height_m, transform=at, colour_id=colour)


def _outlined(ws: "Workspace", cat: "Catalogue", k: Keyframe, begun: Begun, things_only: bool = False) -> list[tuple[Seen, Profile, ProfileVersion]]:
    """Who and what of the cast has an outline in the keyframe's picture; what cannot stand there yet is noted in `begun`."""
    rec = cat.get(k.picture)
    if rec is None or not rec.w or not rec.h:
        raise ValueError("the keyframe's picture is gone")
    aspect, stories = format_aspect(ws), StoryStore(ws)
    seen: list[tuple[Seen, Profile, ProfileVersion]] = []
    for e in CastStore(ws).of(rec).people:
        p = stories.profile(e.member)
        v = next((x for x in p.versions if x.id == e.version), None) if p is not None else None
        if p is None or v is None or p.cls == "place" or (things_only and p.cls != "prop"):
            continue
        why = "outline" if e.box is None else "model" if p.cls == "prop" and not v.model_asset_id else "height" if p.cls == "prop" and not v.height_m else None
        if why is not None or e.box is None:
            begun.left_out.append(LeftOut(name=p.name, why=why or "outline"))
            continue
        tall = float(v.height_m or 1.0) if p.cls == "prop" else v.body.height_m if v.body else REFERENCE_HEIGHT_M
        seen.append((seen_in(e.box, (rec.w, rec.h), k.framing, aspect, tall, stands=p.cls == "character"), p, v))
    return seen


def _people(ws: "Workspace", cat: "Catalogue", k: Keyframe, start: WhereTheyStand) -> tuple[dict[str, Any], Begun]:
    begun, aspect = Begun(), format_aspect(ws)
    seen = _outlined(ws, cat, k, begun)
    if not seen:
        raise ValueError("nobody of the cast has an outline in this picture yet: Find them first")
    cam, at = stand([s for s, _, _ in seen], aspect, lens_mm=start.lens_mm, tilt_deg=start.tilt_deg, height_m=start.height_m)
    begun.guessed = [p.name for (_, p, _), a in zip(seen, at) if a.guessed]
    objects = [(_figure if p.cls == "character" else _thing)(p, v, Transform(pos=[a.x, a.y, a.z], rot=[0.0, a.yaw, 0.0]), i % 12 + 1) for i, ((_, p, v), a) in enumerate(zip(seen, at))]
    return {"objects": objects, "cameras": [cam], "active_camera": cam.id}, begun


def _read(ws: "Workspace", cat: "Catalogue", k: Keyframe, start: FromPicture) -> tuple[dict[str, Any], Begun]:
    begun, stories = Begun(), StoryStore(ws)
    cam = StageCamera(id=new_id("cam"), name="Camera 1", pos=start.pos, target=start.target, focal_mm=start.lens_mm)
    objects: list[StageObject] = []
    for i, a in enumerate(start.people):
        at, colour = Transform(pos=a.pos, rot=[0.0, a.yaw, 0.0], scale=[a.size] * 3), i % 12 + 1
        if a.member is None:
            o = StageObject(id=new_id("fig"), kind="mannequin", name=f"Person {i + 1}", preset="adult", transform=at, colour_id=colour)
        else:
            p = stories.profile(a.member)
            if p is None or p.cls != "character":
                raise KeyError(f"no character {a.member!r}")
            o = _figure(p, p.version(a.version), at, colour)
        objects.append(o.model_copy(update={"pose": Pose(preset="stand", joints=a.joints, extra=a.extra, ground=a.ground)}))
    things = _outlined(ws, cat, k, begun, things_only=True)                                     # a lamp, a suitcase: where its outline is, for this camera
    if things:
        dx, dy, dz = (t - c for t, c in zip(cam.target, cam.pos))
        turn, down = math.atan2(-dx, -dz), math.degrees(math.atan2(-dy, math.hypot(dx, dz)))
        by, at_ = stand([s for s, _, _ in things], format_aspect(ws), lens_mm=start.lens_mm, tilt_deg=down, height_m=cam.pos[1])
        for (_, p, v), t in zip(things, at_):
            z = t.z - by.pos[2]                                                                 # ahead of the camera is −z; then turned as the camera is
            pos = [cam.pos[0] + t.x * math.cos(turn) + z * math.sin(turn), t.y, cam.pos[2] - t.x * math.sin(turn) + z * math.cos(turn)]
            objects.append(_thing(p, v, Transform(pos=[round(n, 3) for n in pos], rot=[0.0, round(t.yaw + math.degrees(turn), 1), 0.0]), len(objects) % 12 + 1))
            if t.guessed:
                begun.guessed.append(p.name)
    return {"objects": objects, "cameras": [cam], "active_camera": cam.id}, begun


def _like(ws: "Workspace", k: Keyframe, start: Like) -> dict[str, Any]:
    other = BoardStore(ws).keyframe(start.keyframe)
    st = StageStore(ws).get(other.arrangement) if other.arrangement else None
    if other.id == k.id or st is None:
        raise ValueError("that keyframe has no clay to copy")
    doc = st.model_dump()
    return {f: doc[f] for f in SCENE_COPIED if f not in ("keyframes", "tracks", "range", "length", "from_keyframes")}


def _in_place(ws: "Workspace", start: InPlace) -> dict[str, Any]:
    p = StoryStore(ws).profile(start.member)
    if p is None or p.cls != "place":
        raise KeyError(f"no place {start.member!r}")
    v = p.version(start.version)
    cam = StageCamera(id=new_id("cam"), name="Camera 1", **(place_view(v) or {}))
    return {"objects": _look_in([o for o in bench_objects(p, v)[0] if o.kind == "set"]), "cameras": [cam], "active_camera": cam.id}


def _from_scene(start: FromScene) -> dict[str, Any]:
    return {"objects": _look_in([{**o, "path": None} for o in start.objects]), "cameras": start.cameras, "active_camera": start.active_camera or start.cameras[0].get("id"), "ambient": start.ambient}


def _look_in(objects: list[Any]) -> list[Any]:
    """D308: a place's walls seen from behind are left out from the start, so a camera outside its room looks in. A setting of the place, to be changed.
    A place that carries no walls here has it too: they may be read from the place itself, or be built later."""
    out = []
    for o in objects:
        d = o if isinstance(o, dict) else o.model_dump()
        out.append({**d, "walls_open": True} if d.get("kind") == "set" and d.get("preset") == "built" else o)
    return out


def begin(ws: "Workspace", cat: "Catalogue", kid: str, start: Start) -> tuple[Keyframe, Begun]:
    """The keyframe's arrangement made in the way asked for. One it had before stays in the project, so that an Undo gives it back."""
    k, begun = BoardStore(ws).keyframe(kid), Begun()
    if isinstance(start, WhereTheyStand):
        fields, begun = _people(ws, cat, k, start)
    elif isinstance(start, FromPicture):
        fields, begun = _read(ws, cat, k, start)
    elif isinstance(start, Like):
        fields = _like(ws, k, start)
    elif isinstance(start, InPlace):
        fields = _in_place(ws, start)
    elif isinstance(start, FromScene):
        fields = _from_scene(start)
    else:
        cam = StageCamera(id=new_id("cam"), name="Camera 1")
        fields = {"cameras": [cam], "active_camera": cam.id}
    stages = StageStore(ws)
    st = Stage(id=new_id("stg"), name=NAME, purpose="keyframe", size=stages.default_size(), length=1, range=StageRange(start=0, end=0), **fields)
    check(st)
    stages.save(st)
    return BoardStore(ws).patch(kid, {"arrangement": st.id}, None), begun
