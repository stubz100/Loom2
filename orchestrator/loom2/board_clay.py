"""proto05 wave 4d (D304): the clay of a shot made from keyframes — one scene of its own, as long as the shot. What the keyframes' clay gives it
is worked out in the window (`studio/shotClay.ts`), which knows the poses; here the scene is kept, and moved in time with its shot.

Time moves the keys along: a keyframe put elsewhere takes the keys at its moment with it, what lies between two keyframes keeps its share of the
way, and what follows the last one keeps its distance to it. What a keyframe's clay gave leaves with the keyframe."""
from __future__ import annotations

import math
from collections.abc import Callable
from typing import TYPE_CHECKING, Any

from pydantic import BaseModel, Field

from .fsio import new_id, utc_now
from .stages import FromKeyframes, MotionBlock, Stage, StageCamera, StageObject, StageRange, StageStore, check
from .story import ShotTime
from .workspace import SCENE_SECONDS_MAX

if TYPE_CHECKING:
    from .workspace import Workspace


class ShotScene(BaseModel):
    """What the scene begins with: everybody and everything of the keyframes' clay, their keys at the moments, and what each of them gave."""
    objects: list[StageObject] = Field(default_factory=list, max_length=2000)
    cameras: list[StageCamera] = Field(..., min_length=1, max_length=100)
    active_camera: str
    keyframes: dict[str, Any] = Field(default_factory=dict)
    ambient: float | None = Field(None, ge=0.0, le=5.0)
    from_keyframes: FromKeyframes | None = None


def _whole(x: float) -> int:
    return math.floor(x + 0.5)


def way_of(was: ShotTime, now: ShotTime) -> Callable[[int], int | None]:
    """Where a frame of the clay goes when the shot's moments change; None: it lay before what is now the beginning."""
    to = {m.keyframe: m.frame for m in now.moments}
    stay = [(m.frame, to[m.keyframe]) for m in was.moments if m.keyframe in to]
    rate = now.fps / was.fps
    if not stay:                                                                                    # other keyframes altogether
        return lambda f: _whole(f * rate)

    def go(f: int) -> int | None:
        i = sum(1 for a, _ in stay if a <= f) - 1
        if i < 0:
            return None
        a, a_to = stay[i]
        if i + 1 < len(stay) and stay[i + 1][1] > a_to:                                             # between two that are still in this order
            b, b_to = stay[i + 1]
            return _whole(a_to + (f - a) * (b_to - a_to) / (b - a))
        return _whole(a_to + (f - a) * rate)
    return go


def span(time: ShotTime) -> tuple[int, StageRange]:
    """The scene is as long as the shot, and never longer than a scene may be."""
    n = min(time.frames, SCENE_SECONDS_MAX * time.fps)
    return n, StageRange(start=0, end=n - 1)


def _bar(b: MotionBlock, start: int, rate: float) -> MotionBlock:
    """S4 (proto05/23): a motion taken to where it begins now; with other pictures per second what it counts in pictures goes along, so that it lasts
    as long as it did (a recorded one is worked out again from its seconds)."""
    if rate == 1 or not b.over():
        return b.model_copy(update={"start": start})
    keys = {_whole(k["frame"] * rate): k for k in b.keys}
    length = max(_whole(b.length * rate), 1, *(f + 1 for f in keys))
    return b.model_copy(update={"start": start, "length": length, "keys": [{**k, "frame": f} for f, k in sorted(keys.items())],
                                "blend_in": min(48, _whole(b.blend_in * rate)), "blend_out": min(48, _whole(b.blend_out * rate))})


def retimed(st: Stage, was: ShotTime, now: ShotTime) -> Stage:
    """The scene with everything in it where the shot's new moments put it."""
    go, gave = way_of(was, now), {t.keyframe for t in (st.from_keyframes.taken if st.from_keyframes else [])}
    left = {m.keyframe: m.frame for m in was.moments if m.keyframe not in {x.keyframe for x in now.moments}}
    gone, moments = {f for k, f in left.items() if k in gave}, {m.frame for m in was.moments}

    def keys(rows: Any, drop: bool = True) -> list[dict[str, Any]]:
        out: dict[int, dict[str, Any]] = {}
        for k in sorted((dict(r) for r in rows or []), key=lambda r: r["frame"]):
            to = None if drop and k["frame"] in gone else go(k["frame"])
            if to is None or (to in out and k["frame"] not in moments):                             # two on one frame: the keyframe's own stays
                continue
            out[to] = {**k, "frame": to}
        return [out[f] for f in sorted(out)]

    def each(rows: Any, drop: bool = True) -> dict[str, Any]:
        return {i: ks for i, v in (rows or {}).items() if (ks := keys(v, drop))}
    k = st.keyframes
    rate = now.fps / was.fps
    skeleton = {i: [{**x, "transition": _whole(x.get("transition", 0) * rate)} for x in ks] for i, ks in each(k.get("skeleton"), False).items()}
    props = {i: ps for i, v in (k.get("props") or {}).items() if (ps := each(v))}
    moved = {**k, "camera": each(k.get("camera")), "objects": each(k.get("objects")), **({"skeleton": skeleton} if k.get("skeleton") else {}), **({"props": props} if k.get("props") else {})}
    tracks = {i: [_bar(b, go(b.start) or 0, rate) for b in bs] for i, bs in st.tracks.items()}
    sketch = [y.model_copy(update={"keys": [type(y.keys[0]).model_validate(x) for x in keys([x.model_dump() for x in y.keys], False)] if y.keys else []}) for y in st.sketch]
    length, rng = span(now)
    took = st.from_keyframes and st.from_keyframes.model_copy(update={"taken": [t for t in st.from_keyframes.taken if t.keyframe not in left]})
    return st.model_copy(update={"keyframes": moved, "tracks": tracks, "sketch": sketch, "size": {**st.size, "fps": now.fps}, "length": length, "range": rng, "from_keyframes": took})


def move_in_time(ws: "Workspace", scene: str, was: ShotTime, now: ShotTime) -> None:
    """The scene of a shot whose moments were changed. A scene that is gone is not missed here."""
    stages = StageStore(ws)
    with stages.lock(scene):
        st = stages.get(scene)
        if st is None:
            return
        nx = Stage.model_validate({**retimed(st, was, now).model_dump(), "revision": st.revision + 1, "updated_at": utc_now()})
        check(nx)
        stages.save(nx)


def make(ws: "Workspace", name: str, time: ShotTime, begun: ShotScene | None) -> Stage:
    """The scene of a shot: out of what the keyframes' clay gave, or an empty floor with a camera."""
    stages = StageStore(ws)
    cam = StageCamera(id=new_id("cam"), name="Camera 1")
    length, rng = span(time)
    fields = begun.model_dump() if begun is not None else {"cameras": [cam.model_dump()], "active_camera": cam.id}
    st = Stage.model_validate({"id": new_id("stg"), "name": name, "size": {**stages.default_size(), "fps": time.fps}, "length": length, "range": rng.model_dump(), **fields})
    check(st)
    stages.save(st)
    return st
