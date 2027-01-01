"""FB0 (D221, D222; .docs/proto03_frames 02, 03): the Frames bench's sessions — a sequence opened from Post and worked on frame by frame,
then written back where it came from.

A session is a folder `frames/<id>/`:
- `session.json`: this record;
- `in/`: the frames opened, never changed;
- `out/`: the frames the edit list makes (FB0: the frames opened, unchanged — the list is empty until FB1);
- `sound.wav`: the shot's lines mixed over its length, for looping a range with its sound.

Two sources in FB0:
- the stack at a layer (`post_below`): rendered by a queued CPU job (`frames_open`, D113's on-demand render), as a step reads it;
- one layer's own frames (`post_layer`): linked at once.

FB1 (FQ3, strokes kept): the session's own EffectCraft project, `bench.ecproj` — one comp the size of the frames, the frames opened as its one
layer, every Paint stroke of the edit list on it (`paint.stroke`: Brush, Clone Stamp from another frame or place, Eraser of the bench's
paint). The edit list is the truth: an edit switched off or removed, the project is made again from the list (G1). The frames an edit
touches are rendered by the session (`render_frame`) into `out/`; the others stay the frames opened.

FB2: the frames themselves — *hold* (one frame shown over a range), *replace* (a range shows another range's frames, or the same range
slipped by some frames), *drop* (a range filled by blending the frames either side). They act on the frames before any paint: the list's
frame operations, in order, map each frame to the opened frames it is made of (`frame_map`), written as `base/` (a link where it is one
frame, a blend where it is two); the paint of FB1 is drawn on `base/`.

FB3: a frame in Edit and back — the frame under the paint opened as an Edit document (its neighbours as hidden, locked layers for
reference), every Edit tool on it, and *Put back*: the document flattened (the neighbours left out) is a `picture` entry of the list, kept
in `pictures/`, standing for that frame.

FB4: make again here — a region (a box at some frames, eased between) of a range made again by a model (Repair, Clean up, Face, Lip-sync:
the Post graph's pass over frames, `video_pass_recipe`) from the frames under the paint, in the session's own `runs/<edit>/` (in/, the
model's res/, out/); its frames composited inside the region only (an inward feather), standing for those frames. The stack, bottom up:
the frames opened → the frame operations (`frame_map`) → pictures and remakes (`overrides`, the last on in the list per frame) = `base/` →
the paint (the project imports `base/`) = `out/`.

Written back (D222):
- the stack → a step of that Post over the point (D203, hideable);
- a layer → a take of that layer, shown as its source (as a pass on a layer, under its matte).

One step or one take per session (FQ2): writing again replaces it in place."""
from __future__ import annotations

import os
import re
import shutil
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .fsio import atomic_write_json, new_id, read_json, unlink, utc_now, utc_now_fine

SCHEMA_VERSION = 1
SESSION_ID = re.compile(r"^frs_[0-9a-f]{8}$")


class FrameSource(BaseModel):
    """Where the frames came from, and so where they go back (02 §5): Post's stack at a layer or a layer (FB0); FB6: a Post-graph node's
    output (`graph_id`, `node_id`), a Clay take of a shot (`shot_id`, `version`, `clip_id`) or a Bin clip (`asset_id`, `clip_id`)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    kind: Literal["post_below", "post_layer", "graph_node", "clay_take", "bin_clip"]
    final_id: str | None = None
    layer_id: str | None = None
    graph_id: str | None = None
    node_id: str | None = None
    shot_id: str | None = None
    version: str | None = None
    clip_id: str | None = None
    asset_id: str | None = None


class FrameEdit(BaseModel):
    """One entry of the edit list (FB1 on): what it does, on which frames, with what; switched on or off on its own."""
    model_config = ConfigDict(extra="forbid")
    id: str
    kind: str
    on: bool = True
    frames: list[int] = Field(default_factory=list)              # [first, last] — the range it acts on
    data: dict[str, Any] = Field(default_factory=dict)


class LipWord(BaseModel):
    """FB5: a word of a line on the session's frames — from its first frame to the frame after its last; placed by the aligner or by hand."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    w: str
    f0: int
    f1: int
    by: Literal["model", "hand"] = "model"


class LipLine(BaseModel):
    """FB5: a line laid on the shot's lanes (its audio layer), its words on the frames once placed."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    layer: int
    asset_id: str
    speaker: str | None = None
    text: str = ""
    words: list[LipWord] = Field(default_factory=list)


class LipLane(BaseModel):
    """FB5 (02 §4.5): the session's lip-sync lane — the lines' words on the frames, and the mouth lane: a shape of the mouth chart per frame
    (None: no shape set there — the mouth is left as it is)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    lines: list[LipLine] = Field(default_factory=list)
    shapes: list[str | None] = Field(default_factory=list)


class FrameSession(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = SCHEMA_VERSION
    id: str
    name: str
    source: FrameSource
    shot_id: str | None = None
    state: Literal["opening", "ready", "failed"] = "opening"
    error: str | None = None
    job_id: str | None = None                                    # post_below: the job rendering the stack
    frames: int = 0
    rate: int = 16
    size: list[int] = Field(default_factory=lambda: [0, 0])
    signature: str | None = None                                 # post_below: the stack's signature when opened (Post's stale rule)
    ec_layer: int | None = None                                  # FB1: the frames' layer in the session's own EffectCraft project
    below: list[int] = Field(default_factory=list)
    edits: list[FrameEdit] = Field(default_factory=list)
    written_to: str | None = None                                # the step (proc_…) or take (take_…) it wrote
    writes: int = 0
    written_at: str | None = None
    lip: LipLane = Field(default_factory=LipLane)                # FB5: the lip-sync lane
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


def _link(src: Path, dst: Path) -> None:
    """A frame placed without copying where the volume allows (the opened frames are never written in place)."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        os.link(src, dst)
    except OSError:
        shutil.copy2(src, dst)


class FrameStore:
    def __init__(self, ws: Any) -> None:
        self.ws = ws
        self.root = Path(ws.path) / "frames"

    def dir(self, sid: str) -> Path:
        if not SESSION_ID.fullmatch(sid):
            raise KeyError(f"no session {sid}")
        return self.root / sid

    def in_dir(self, sid: str) -> Path:
        return self.dir(sid) / "in"

    def out_dir(self, sid: str) -> Path:
        return self.dir(sid) / "out"

    def get(self, sid: str) -> FrameSession | None:
        try:
            p = self.dir(sid) / "session.json"
        except KeyError:
            return None
        return FrameSession.model_validate(read_json(p)) if p.is_file() else None

    def list(self, final_id: str | None = None) -> list[FrameSession]:
        out = []
        for p in sorted(self.root.glob("frs_*/session.json")) if self.root.is_dir() else []:
            try:
                s = FrameSession.model_validate(read_json(p))
            except (OSError, ValueError):
                continue
            if final_id is None or s.source.final_id == final_id:
                out.append(s)
        return sorted(out, key=lambda s: s.created_at, reverse=True)

    def save(self, s: FrameSession) -> FrameSession:
        s.updated_at = utc_now_fine()                                 # to the microsecond: the bench's frame URLs change with it (two strokes in one second)
        d = self.dir(s.id)
        d.mkdir(parents=True, exist_ok=True)
        atomic_write_json(d / "session.json", s.model_dump())
        return s

    def delete(self, sid: str) -> None:
        shutil.rmtree(self.dir(sid), ignore_errors=True)

    def frame_path(self, s: FrameSession, n: int, which: Literal["in", "out"] = "out") -> Path:
        d = self.out_dir(s.id) if which == "out" and self.out_dir(s.id).is_dir() else self.in_dir(s.id)
        return d / f"{n:04d}.png"


def layer_frames(ws: Any, f: Any, layer_id: str) -> list[Path]:
    """A Post layer's own frames: a final layer's shown frames (its take, else its own), or a step's frames."""
    from .finals import FinalStore
    store = FinalStore(ws)
    if any(x.id == layer_id for x in f.layers):
        d = store.frames_dir(f.id, layer_id)
    elif any(p.id == layer_id for p in f.processing):
        d = store.processing_dir(f.id, layer_id) / "frames"
    else:
        raise ValueError(f"the Post has no layer {layer_id} with frames of its own")
    files = sorted(p for p in d.glob("*.png") if p.is_file())
    if len(files) < f.frames:
        raise ValueError(f"{layer_id} has {len(files)} frames, the shot {f.frames} — make it first")
    return files[: f.frames]


def open_session(ws: Any, f: Any, kind: Literal["post_below", "post_layer"], layer_id: str, name: str) -> FrameSession:
    """A session made: a layer's frames linked into `in/` now (ready); the stack at a layer waits for its `frames_open` job."""
    from PIL import Image
    st = FrameStore(ws)
    s = FrameSession(id=new_id("frs"), name=name, source=FrameSource(kind=kind, final_id=f.id, layer_id=layer_id), shot_id=getattr(f, "shot_id", None),
                     rate=int(f.rate or 16), size=[int(f.size["w"]), int(f.size["h"])])
    if kind == "post_layer":
        files = layer_frames(ws, f, layer_id)
        for i, src in enumerate(files):
            _link(src, st.in_dir(s.id) / f"{i:04d}.png")
        with Image.open(files[0]) as im:
            s.size = [im.width, im.height]
        s.frames, s.state = len(files), "ready"
        build_base(ws, s)
        render_out(ws, s)
    return st.save(s)


def render_out(ws: Any, s: FrameSession) -> list[Path]:
    """`out/` complete: a painted frame as rendered (FB1, `render_frames`), any other the `base/` frame (FB4: the stack — the frame
    operations, then the pictures and remakes over them, then the paint on top)."""
    st = FrameStore(ws)
    if not (st.dir(s.id) / "base" / f"{max(0, s.frames - 1):04d}.png").is_file():
        build_base(ws, s)
    out = st.out_dir(s.id)
    paint = painted(s)
    files = []
    for i in range(s.frames):
        dst = out / f"{i:04d}.png"
        if i not in paint or not dst.is_file():
            unlink(dst, missing_ok=True)
            _link(st.dir(s.id) / "base" / f"{i:04d}.png", dst)
        files.append(dst)
    return files


# ---- FB1: paint, clone, erase — the session's own EffectCraft project ----------------------------------------------------------------

PROJECT, COMP = "bench.ecproj", "frames"
STROKES = ("brush", "clone", "eraser")
OPS = ("hold", "replace", "drop")                                # FB2: the frame operations
PICTURE = "picture"                                              # FB3: a frame from Edit
REMAKE = "remake"                                                # FB4: a model over a region and a range
REMAKE_PRESETS = ("repair", "cleanup", "face", "lipsync")
MOUTH = "mouth"                                                  # FB5 (D223 a): the mouth lane's shapes pasted from the chart


def _range(e: FrameEdit) -> range:
    return range(e.frames[0], e.frames[-1] + 1) if e.frames else range(0)


def painted(s: FrameSession) -> set[int]:
    """The frames a stroke that is on lasts."""
    return {f for e in s.edits if e.on and e.kind in STROKES for f in _range(e)}


def frame_map(s: FrameSession) -> list[list[tuple[int, float]]]:
    """FB2: each frame as the opened frames it is made of (index, weight) — the frame operations that are on, in the list's order, each
    reading the frames as the ones before it left them: *hold* shows frame k over the range; *replace* shows the frames from `from` on;
    *drop* blends the frames either side of the range, the nearer weighing more."""
    m: list[list[tuple[int, float]]] = [[(i, 1.0)] for i in range(s.frames)]
    for e in s.edits:
        if not e.on or e.kind not in OPS or not e.frames:
            continue
        prev = [list(x) for x in m]
        a, b = e.frames[0], e.frames[-1]
        if e.kind == "hold":
            for f in range(a, b + 1):
                m[f] = list(prev[int(e.data["source"])])
        elif e.kind == "replace":
            c = int(e.data["from"])
            for i, f in enumerate(range(a, b + 1)):
                m[f] = list(prev[c + i])
        else:                                                          # drop: a linear blend of a − 1 and b + 1
            lo, hi = prev[a - 1], prev[b + 1]
            span = b - a + 2
            for f in range(a, b + 1):
                t = (f - a + 1) / span
                mix: dict[int, float] = {}
                for (k, w) in lo:
                    mix[k] = mix.get(k, 0.0) + w * (1 - t)
                for (k, w) in hi:
                    mix[k] = mix.get(k, 0.0) + w * t
                m[f] = sorted(mix.items())
    return m


def _moved(before: list[list[tuple[int, float]]], after: list[list[tuple[int, float]]]) -> set[int]:
    return {f for f, (x, y) in enumerate(zip(before, after)) if x != y}


def retimed(s: FrameSession) -> set[int]:
    """The frames the frame operations change (their map is not the frame itself)."""
    return {f for f, src in enumerate(frame_map(s)) if src != [(f, 1.0)]}


def overrides(s: FrameSession) -> dict[int, str]:
    """FB3 / FB4: the frames a picture from Edit or a finished remake stands for (the last one on in the list, per frame) → its file under
    the session's folder. They sit over the frame operations and under the paint."""
    out: dict[int, str] = {}
    for e in s.edits:
        if not e.on or not e.frames:
            continue
        if e.kind == PICTURE:
            out[e.frames[0]] = str(e.data["file"])
        elif e.kind in (REMAKE, MOUTH) and e.data.get("status") == "done":
            for f in _range(e):
                out[f] = f"{e.data['dir']}/out/{f:04d}.png"
    return out


def covered(s: FrameSession) -> set[int]:
    """The frames the list changes: retimed, standing for a picture or a remake, or painted."""
    return painted(s) | retimed(s) | set(overrides(s))


def check_op(s: FrameSession, e: FrameEdit) -> None:
    """A frame operation the bench can make: on the session's frames, reading frames that exist."""
    if e.kind not in OPS:
        raise ValueError(f"no frame operation {e.kind!r} here (hold, replace, drop)")
    if len(e.frames) != 2 or not 0 <= e.frames[0] <= e.frames[1] < s.frames:
        raise ValueError(f"the frames {e.frames} are not the session's (0–{s.frames - 1})")
    a, b = e.frames
    if e.kind == "hold":
        k = int(e.data.get("source", -1))
        if not 0 <= k < s.frames:
            raise ValueError(f"hold which frame? {k} is not one of the session's (0–{s.frames - 1})")
        if a == b == k:
            raise ValueError("holding a frame over itself changes nothing")
    elif e.kind == "replace":
        c = int(e.data.get("from", -1))
        if not 0 <= c or c + (b - a) >= s.frames:
            raise ValueError(f"the frames read ({c}–{c + b - a}) are not all the session's (0–{s.frames - 1})")
        if c == a:
            raise ValueError("replacing frames by themselves changes nothing: read them from elsewhere")
    elif a < 1 or b > s.frames - 2:
        raise ValueError("a drop is filled from the frames either side: keep the first and the last frame")


def build_base(ws: Any, s: FrameSession) -> set[int]:
    """`base/` written from the frame map: a link to the opened frame where a frame is one frame, a blend (8-bit, rounded) where it is
    several. Returns the frames that differ from the frames opened."""
    import numpy as np
    from PIL import Image
    from .fsio import atomic_write_bytes
    import io
    st = FrameStore(ws)
    base = st.dir(s.id) / "base"
    base.mkdir(parents=True, exist_ok=True)
    changed = set()
    over = overrides(s)
    for f, src in enumerate(frame_map(s)):
        dst = base / f"{f:04d}.png"
        if f in over:                                                  # FB3 / FB4: a picture or a remake stands for the frame
            unlink(dst, missing_ok=True)
            _link(st.dir(s.id) / over[f], dst)
            changed.add(f)
            continue
        if len(src) == 1:
            want = st.in_dir(s.id) / f"{src[0][0]:04d}.png"
            if dst.is_file() and dst.stat().st_ino == want.stat().st_ino and dst.stat().st_ino != 0:
                pass
            else:
                unlink(dst, missing_ok=True)
                _link(want, dst)
        else:
            acc = None
            for k, w in src:
                with Image.open(st.in_dir(s.id) / f"{k:04d}.png") as im:
                    a = np.asarray(im.convert("RGB"), np.float32)
                acc = a * w if acc is None else acc + a * w
            buf = io.BytesIO()
            Image.fromarray(np.clip(np.rint(acc), 0, 255).astype(np.uint8)).save(buf, "PNG")
            atomic_write_bytes(dst, buf.getvalue())
        if src != [(f, 1.0)]:
            changed.add(f)
    return changed


def stroke_params(e: FrameEdit, layer: int, rate: int) -> dict[str, Any]:
    """An edit of the list as EffectCraft's `paint.stroke` — every option named (the session's Paint panel state never leaks in). A stroke
    lasts its edit's frames (*Single Frame*, or *Custom* that many frames from the first); a clone reads the same layer at another time
    (a shift in frames, or a frame held) and, with an offset, another place; the eraser takes back the bench's own paint only."""
    d = e.data
    a, b = e.frames[0], e.frames[-1]
    p: dict[str, Any] = {"comp": COMP, "layer": layer, "kind": e.kind, "frame": a, "points": d["points"], "diameter": float(d.get("diameter", 24)),
                         "hardness": float(d.get("hardness", 80)), "opacity": float(d.get("opacity", 100)), "flow": 100.0, "spacing": 10.0,
                         "roundness": 100.0, "angle": 0.0, "sizePressure": False, "opacityPressure": False, "flowPressure": False,
                         "durationMode": "singleFrame" if a == b else "custom", "customFrames": b - a + 1}
    if e.kind == "brush":
        p["color"] = list(d.get("color") or [1.0, 1.0, 1.0, 1.0])
    if e.kind == "eraser":
        p["eraseMode"] = "paintOnly"
    if e.kind == "clone":
        src = d.get("source") or {"mode": "shift", "value": 0}
        dx, dy = (d.get("offset") or [0.0, 0.0])[:2]
        x0, y0 = d["points"][0][:2]
        p |= {"clonePosition": [x0 + dx, y0 + dy], "lockSourceTime": src["mode"] == "frame"}
        p |= {"cloneTime": int(src["value"]) / rate} if src["mode"] == "frame" else {"cloneTimeShift": int(src["value"]) / rate}
    return p


def check_stroke(s: FrameSession, e: FrameEdit) -> None:
    """A stroke the bench can draw: on the session's frames; a clone reads frames that exist, and from somewhere else than itself."""
    if e.kind not in STROKES:
        raise ValueError(f"no edit kind {e.kind!r} here (brush, clone, eraser)")
    if len(e.frames) != 2 or not 0 <= e.frames[0] <= e.frames[1] < s.frames:
        raise ValueError(f"the frames {e.frames} are not the session's (0–{s.frames - 1})")
    pts = e.data.get("points") or []
    if not pts or any(len(q) < 2 for q in pts):
        raise ValueError("a stroke needs its points [[x, y], …] in the frame's pixels")
    if e.kind == "clone":
        src = e.data.get("source") or {}
        if src.get("mode") not in ("shift", "frame"):
            raise ValueError("a clone reads frames earlier or later (shift) or one frame (frame)")
        v = int(src.get("value", 0))
        reads = [v] if src["mode"] == "frame" else [f + v for f in range(e.frames[0], e.frames[1] + 1)]
        if any(not 0 <= f < s.frames for f in reads):
            raise ValueError(f"the clone reads frames outside the session (0–{s.frames - 1})")
        if src["mode"] == "shift" and v == 0 and not any(e.data.get("offset") or [0, 0]):
            raise ValueError("a clone from the same frame and the same place copies nothing: shift it in time or move its source")


def _save(ws: Any, ec: Any, s: FrameSession, save_as: bool) -> None:
    """The session's project to `bench.ecproj` (its footage relative, an atomic replace), as the composition is written."""
    import uuid
    from .compositions import relativise
    from .fsio import atomic_write_text
    d = FrameStore(ws).dir(s.id)
    tmp = d / f"bench.ecproj.{uuid.uuid4().hex[:8]}.tmp"
    if save_as:
        ec.tool("save_project", {"path": str(tmp)})
    else:
        ec.save_copy(tmp)
    atomic_write_text(d / PROJECT, relativise(tmp.read_text(encoding="utf-8"), d, ws.path))
    unlink(tmp, missing_ok=True)
    if save_as:
        ec.project = None                                             # the session saved the temp name: hold the real file
        ec.open(d / PROJECT)


def build_project(ws: Any, ec: Any, s: FrameSession) -> FrameSession:
    """The session's project made from the frames opened and every edit that is on (the list replayed). Holds the session (op_lock)."""
    st = FrameStore(ws)
    if not (st.dir(s.id) / "base" / "0000.png").is_file():
        build_base(ws, s)
    with ec.op_lock:
        ec.new_project()
        ec.command("comp.new", {"name": COMP, "width": s.size[0], "height": s.size[1], "frameRate": s.rate, "duration": s.frames / s.rate})
        r = ec.command("file.import", {"paths": [str(st.dir(s.id) / "base" / "0000.png")], "sequence": True, "frameRate": s.rate})   # FB2: the frames as retimed
        if r.get("errors") or not r.get("items"):
            raise ValueError(f"the frames would not import: {'; '.join(map(str, r.get('errors') or ['no item']))}")
        s.ec_layer = int(ec.command("layer.addItem", {"item": int(r["items"][0]), "time": 0})["layer"])
        for e in s.edits:
            if e.on and e.kind in STROKES:
                ec.command("paint.stroke", stroke_params(e, s.ec_layer, s.rate))
        _save(ws, ec, s, save_as=True)
    return st.save(s)


def render_frames(ws: Any, ec: Any, s: FrameSession, frames: set[int]) -> None:
    """The frames named made again in `out/`: a painted frame rendered by the session over `base/` (an atomic replace — the link goes,
    nothing opened is ever written), any other the `base/` frame. EffectCraft is asked only for painted frames."""
    from .fsio import atomic_write_bytes
    st = FrameStore(ws)
    paint = painted(s)
    if not (st.dir(s.id) / "base" / f"{max(0, s.frames - 1):04d}.png").is_file():
        build_base(ws, s)

    def place(n: int) -> None:
        dst = st.out_dir(s.id) / f"{n:04d}.png"
        unlink(dst, missing_ok=True)
        _link(st.dir(s.id) / "base" / f"{n:04d}.png", dst)
    if not paint & frames:
        for n in sorted(frames):
            place(n)
        return
    with ec.op_lock:
        ec.open(st.dir(s.id) / PROJECT)
        for n in sorted(frames):
            if n in paint:
                atomic_write_bytes(st.out_dir(s.id) / f"{n:04d}.png", ec.frame(n / s.rate, 0, comp=COMP))
            else:
                place(n)


def add_stroke(ws: Any, ec: Any, s: FrameSession, e: FrameEdit) -> FrameSession:
    """A stroke added to the list and drawn into the project (made first when it is not there), its frames rendered."""
    if s.state != "ready":
        raise ValueError("the frames are not opened yet")
    check_stroke(s, e)
    st = FrameStore(ws)
    s.edits.append(e)
    with ec.op_lock:
        if s.ec_layer is None or not (st.dir(s.id) / PROJECT).is_file():
            build_project(ws, ec, s)                                   # replays the list, this stroke with it
        else:
            ec.open(st.dir(s.id) / PROJECT)
            ec.command("paint.stroke", stroke_params(e, s.ec_layer, s.rate))
            _save(ws, ec, s, save_as=False)
        render_frames(ws, ec, s, set(range(e.frames[0], e.frames[1] + 1)))
    return st.save(s)


def change_edit(ws: Any, ec: Any, s: FrameSession, eid: str, on: bool | None) -> FrameSession:
    """An edit switched on / off (`on`), or removed (None); the project made again from the list, the edit's frames rendered again."""
    e = next((x for x in s.edits if x.id == eid), None)
    if e is None:
        raise KeyError(f"no edit {eid}")
    if e.kind == REMAKE and e.data.get("status") in ("queued", "running"):
        raise ValueError("the remake is still running — cancel its jobs in the Queue first")
    before = frame_map(s)
    if on is None:
        s.edits = [x for x in s.edits if x.id != eid]
    else:
        e.on = on
    frames = set(_range(e))
    if e.kind in OPS:                                                   # FB2: every frame whose map moved (a replace reading a held frame too)
        frames |= _moved(before, frame_map(s))
    restack(ws, ec, s, frames)                                          # FB3 / FB4: a picture or a remake sits in base/ too
    return FrameStore(ws).save(s)


def add_frame_op(ws: Any, ec: Any, s: FrameSession, e: FrameEdit) -> FrameSession:
    """FB2: a frame operation added to the list — `base/` written again, the project made again when strokes paint on it, the range's
    frames made again."""
    if s.state != "ready":
        raise ValueError("the frames are not opened yet")
    check_op(s, e)
    before = frame_map(s)
    s.edits.append(e)
    restack(ws, ec, s, set(_range(e)) | _moved(before, frame_map(s)))
    return FrameStore(ws).save(s)


async def run_open(job: Any, session_id: str, q: Any) -> bool:
    """The `frames_open` job: the stack at the session's layer rendered into `in/` (pipeline.render_stack), `out/` made from it; a failure
    is kept on the session (its state and error) and raised for the job."""
    import asyncio
    from .compositions import CompositionStore
    from .engine.pipeline import render_stack
    from .finals import FinalStore
    st = FrameStore(q.ws)
    s = st.get(session_id)
    if s is None:
        raise ValueError(f"the Frames session {session_id} is gone")
    try:
        f = FinalStore(q.ws).get(s.source.final_id)
        if f is None:
            raise ValueError(f"the final {s.source.final_id} is gone")
        c = CompositionStore(q.ws).get(f)
        point = next((cl for cl in c.layers if cl.id == s.source.layer_id), None) if c else None
        if point is None:
            raise ValueError(f"the composition has no layer {s.source.layer_id} — open the shot's Post again")
        rendered, below, signature = await render_stack(job, q, f, c, point, st.in_dir(s.id))
        frames = [p.rename(p.with_name(f"{i:04d}.png")) for i, p in enumerate(rendered)]   # EffectCraft writes f_0000.png; the session 0000.png
        from PIL import Image
        with Image.open(frames[0]) as im:
            s.size = [im.width, im.height]
        s.frames, s.below, s.signature, s.state, s.error = len(frames), below, signature, "ready", None
        await asyncio.to_thread(build_base, q.ws, s)
        await asyncio.to_thread(render_out, q.ws, s)
        st.save(s)
        job.result["session_id"] = s.id
        job.log_tail.append(f"Frames: {len(frames)} frames of the stack from {point.name} down, ready")
        q.hub.broadcast("frames.updated", {"id": s.id, "state": s.state})
        return True
    except Exception as e:
        s.state, s.error = "failed", str(e)[:400]
        st.save(s)
        q.hub.broadcast("frames.updated", {"id": s.id, "state": s.state})
        raise


def write_back(ws: Any, s: FrameSession) -> tuple[str, str]:
    """D222: the session's frames written where they came from — the stack as a step over the point, a layer as a take of it (shown). One
    per session (FQ2): written again, the same step or take takes the new frames. Returns (kind, id)."""
    from .finals import FinalStore, ProcessingLayer
    if s.state != "ready":
        raise ValueError("the frames are not opened yet")
    store, st = FinalStore(ws), FrameStore(ws)
    f = store.get(s.source.final_id)
    if f is None:
        raise ValueError(f"the final {s.source.final_id} is gone")
    files = render_out(ws, s)
    s.writes += 1
    stamp = f"frames:{s.id}:{s.writes}"                           # a new id each write: the composition replaces the step's footage (sync)
    if s.source.kind == "post_below":
        pid = s.written_to if s.written_to and any(p.id == s.written_to for p in f.processing) else store.next_processing_id(f, s.source.layer_id)
        d = store.processing_dir(f.id, pid) / "frames"
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
        for i, src in enumerate(files):
            shutil.copy2(src, d / f"{i:04d}.png")
        rec = ProcessingLayer(id=pid, above=s.source.layer_id, preset="frames", strength=0.0, model_id="", job_id=stamp, frames=len(files), made_at=utc_now(),
                              signature=s.signature or "", below=list(s.below))
        store.set_processing(f.id, rec)
        kind, out_id = "step", pid
    else:
        take_id = s.written_to if s.written_to and s.written_to.startswith("take_") else new_id("take")
        d = store.pass_dir(f.id, s.source.layer_id, f"passes/{take_id}")
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
        for i, src in enumerate(files):
            shutil.copy2(src, d / f"{i:04d}.png")
        take = {"id": take_id, "preset": "frames", "strength": 0.0, "model_id": "", "job_id": stamp, "frames": len(files), "seed": None, "made_at": utc_now(),
                "session": s.id}
        store.add_take(f.id, s.source.layer_id, take, True)
        kind, out_id = "take", take_id
    s.written_to, s.written_at = out_id, utc_now()
    st.save(s)
    return kind, out_id


def sound(ws: Any, s: FrameSession) -> Path | None:
    """The shot's lines (the composition's audio layers) mixed over the session's length — `sound.wav`, made again when the composition
    moved. None when no line plays."""
    from .compositions import CompositionStore
    from .final_assembly import mix_audio
    from .finals import FinalStore
    if not s.source.final_id:                                           # FB6: a clip's own sound, when the model made one
        from .clips import ClipStore
        rec = ClipStore(ws).get(s.source.clip_id) if s.source.clip_id else None
        return ClipStore(ws).sound_file(rec) if rec is not None else None
    f = FinalStore(ws).get(s.source.final_id)
    cs = CompositionStore(ws)
    c = cs.get(f) if f is not None else None
    if c is None:
        return None
    out = FrameStore(ws).dir(s.id) / f"sound_{c.revision}.wav"
    if out.is_file():
        return out
    for old in out.parent.glob("sound_*.wav"):
        unlink(old, missing_ok=True)
    timing = [t for t in cs.audio_timing(f, c) if t.get("path")]
    return mix_audio(timing, s.frames / max(1, s.rate), out) if timing else None


# ---- FB3: a frame in Edit and back ---------------------------------------------------------------------------------------------------

def open_in_edit(ws: Any, docs: Any, s: FrameSession, n: int) -> str:
    """The frame under the bench's paint (the paint stays the top of the stack, editable), an Edit document: the frame its editable layer; the frames before and after above it, hidden and
    locked, for reference (left out when it is put back). The document names its session and frame (`meta.frames`). A frame put back
    before opens that document again. Returns its id."""
    import numpy as np
    from PIL import Image
    from .documents import RasterLayer
    if s.state != "ready":
        raise ValueError("the frames are not opened yet")
    if not 0 <= n < s.frames:
        raise ValueError(f"frame {n} is not the session's (0–{s.frames - 1})")
    for e in reversed(s.edits):                                         # put back before: that document again, the work going on
        if e.on and e.kind == PICTURE and e.frames and e.frames[0] == n and docs.path_for(str(e.data.get("document_id"))).is_file():
            return str(e.data["document_id"])
    st = FrameStore(ws)
    build_base(ws, s)

    def rgba(k: int) -> np.ndarray:                                      # FB4: the frame under the paint (the paint stays on top, editable)
        with Image.open(st.dir(s.id) / "base" / f"{k:04d}.png") as im:
            return np.ascontiguousarray(np.asarray(im.convert("RGBA")))
    od = docs.create(f"{s.name} · frame {n}", s.size[0], s.size[1], base_pixels=rgba(n))
    refs = []
    for k, label in ((n - 1, "before"), (n + 1, "after")):
        if 0 <= k < s.frames:
            layer = RasterLayer(name=f"frame {k} ({label}, reference)", visible=False, locked=True, opacity=0.5)
            od.doc.layers.insert(0, layer)
            od.set_pixels(layer.id, rgba(k))
            refs.append(layer.id)
    od.doc.meta["frames"] = {"session": s.id, "frame": n, "refs": refs}
    od.save()
    return od.doc.id


def put_back(ws: Any, ec: Any, docs: Any, s: FrameSession, doc_id: str) -> FrameSession:
    """The Edit document flattened (its reference frames left out) as the `picture` entry for its frame — one entry per document, its file
    replaced when put back again; the frame made again."""
    import io
    import numpy as np
    from PIL import Image
    from .fsio import atomic_write_bytes
    od = docs.get(doc_id)
    ref = od.doc.meta.get("frames") or {}
    if ref.get("session") != s.id:
        raise ValueError("this document was not opened from this Frames session")
    n = int(ref["frame"])
    if (od.doc.w, od.doc.h) != (s.size[0], s.size[1]):
        raise ValueError(f"the document is {od.doc.w}×{od.doc.h}, the frames {s.size[0]}×{s.size[1]}: put back a frame of the same size")
    flat = od.flatten(exclude=set(ref.get("refs") or []))
    rgb = Image.fromarray(np.ascontiguousarray(flat)).convert("RGBA")
    bg = Image.open(FrameStore(ws).in_dir(s.id) / f"{n:04d}.png").convert("RGBA")   # a hole left in Edit shows the frame opened (never black)
    bg.alpha_composite(rgb)
    e = next((x for x in s.edits if x.kind == PICTURE and x.data.get("document_id") == doc_id), None)
    if e is None:
        e = FrameEdit(id=new_id("edt"), kind=PICTURE, frames=[n, n], data={"document_id": doc_id, "file": ""})
        s.edits.append(e)
    e.on = True
    e.data["file"] = f"pictures/{e.id}.png"
    buf = io.BytesIO()
    bg.convert("RGB").save(buf, "PNG")
    atomic_write_bytes(FrameStore(ws).dir(s.id) / e.data["file"], buf.getvalue())
    restack(ws, ec, s, {n})
    return FrameStore(ws).save(s)


def restack(ws: Any, ec: Any, s: FrameSession, frames: set[int]) -> None:
    """`base/` written again (the frame operations, the pictures and remakes over them), the project made again when paint sits on it, the
    frames named made again."""
    build_base(ws, s)
    if any(x.kind in STROKES for x in s.edits) or s.ec_layer is not None:
        with ec.op_lock:
            build_project(ws, ec, s)
            render_frames(ws, ec, s, frames)
    else:
        render_frames(ws, ec, s, frames)


# ---- FB4: make again here — a model over a region and a range --------------------------------------------------------------------------

def region_box(region: dict[str, Any], f: int) -> list[float]:
    """The region's box [x, y, w, h] at frame `f`: its keys (frame → box) eased linearly between, held before the first and after the last."""
    keys = sorted(region.get("keys") or [], key=lambda k: int(k["frame"]))
    if not keys:
        raise ValueError("draw the region on the frame first")
    if f <= int(keys[0]["frame"]):
        return [float(v) for v in keys[0]["box"]]
    for k0, k1 in zip(keys, keys[1:]):
        a, b = int(k0["frame"]), int(k1["frame"])
        if a <= f <= b:
            t = (f - a) / max(1, b - a)
            return [float(x) + (float(y) - float(x)) * t for x, y in zip(k0["box"], k1["box"])]
    return [float(v) for v in keys[-1]["box"]]


def region_mask(box: list[float], w: int, h: int, feather: float) -> "Any":
    """The region at a frame as a weight (H×W, 0–1): 1 inside, ramping to 0 over `feather` pixels *inward* from the box's edge — outside the
    box the frame is exactly what it was."""
    import numpy as np
    x, y, bw, bh = box
    xs = np.arange(w, dtype=np.float32) + 0.5
    ys = np.arange(h, dtype=np.float32) + 0.5
    dx = np.minimum(xs - x, x + bw - xs)
    dy = np.minimum(ys - y, y + bh - ys)
    d = np.minimum(dy[:, None], dx[None, :])
    return np.clip(d / max(1.0, feather), 0.0, 1.0) if feather > 0 else (d > 0).astype(np.float32)


def check_remake(s: FrameSession, e: FrameEdit) -> None:
    """A remake the bench can run: a preset it offers, on the session's frames, its region inside the frame on every one of them."""
    d = e.data
    if d.get("preset") not in REMAKE_PRESETS:
        raise ValueError(f"make again here with {', '.join(REMAKE_PRESETS)} — not {d.get('preset')!r}")
    if len(e.frames) != 2 or not 0 <= e.frames[0] <= e.frames[1] < s.frames:
        raise ValueError(f"the frames {e.frames} are not the session's (0–{s.frames - 1})")
    if d["preset"] in ("face", "lipsync") and e.frames[1] - e.frames[0] < 4:
        raise ValueError("the head is followed over frames: give it at least five")
    for f in _range(e):
        x, y, bw, bh = region_box(d.get("region") or {}, f)
        if bw < 16 or bh < 16 or x < -1 or y < -1 or x + bw > s.size[0] + 1 or y + bh > s.size[1] + 1:
            raise ValueError(f"the region at frame {f} is not inside the frame (or smaller than 16 px a side)")


def laid_speakers(ws: Any, s: FrameSession) -> list[dict[str, Any]]:
    """The speakers whose lines are laid on the shot's lanes (Post's composition): id (the profile), name, how many lines."""
    from .compositions import CompositionStore
    from .finals import FinalStore
    from .story import StoryStore
    if not s.source.final_id:                                       # FB6: only a Post has lanes with lines
        return []
    f = FinalStore(ws).get(s.source.final_id)
    cs = CompositionStore(ws)
    c = cs.get(f) if f is not None else None
    if c is None:
        return []
    names = {p.id: p.name for p in StoryStore(ws).profiles()}
    out: dict[str, dict[str, Any]] = {}
    for a in c.audio:
        if a.speaker:
            e = out.setdefault(a.speaker, {"id": a.speaker, "name": names.get(a.speaker, a.speaker), "lines": 0})
            e["lines"] += 1
    return list(out.values())


def remake_lines(ws: Any, s: FrameSession, a: int, b: int, speaker: str | None) -> tuple[str, list[dict[str, Any]]]:
    """Lip-sync's lines for a remake of frames a–b: the speaker's lines as laid on the composition's lanes, timed from the range's first
    frame (a line starting before it is read from where the range starts)."""
    from .compositions import CompositionStore
    from .finals import FinalStore
    if not s.source.final_id:
        raise ValueError("lip-sync from the sound reads the lines laid on a Post's lanes: open the frames from Post")
    f = FinalStore(ws).get(s.source.final_id)
    cs = CompositionStore(ws)
    c = cs.get(f) if f is not None else None
    if c is None:
        raise ValueError("the shot's composition is gone: no line to speak")
    laid = [t for t in cs.audio_timing(f, c) if t.get("path")]
    who = sorted({t.get("speaker") for t in laid if t.get("speaker")})
    speaker = speaker or (who[0] if len(who) == 1 else None)
    if speaker is None:
        raise ValueError(f"say whose lines move the mouth: {len(who)} speakers have lines laid" if who else "no line is laid on the shot's lanes")
    t0, t1 = a / s.rate, (b + 1) / s.rate
    root = Path(ws.path).resolve()
    out = []
    for t in laid:
        if t.get("speaker") != speaker or float(t["out"]) <= t0 or float(t["in"]) >= t1:
            continue
        # the file's sample at time t of the shot is t − start: counted from the range's first frame, start moves by as much (a line begun
        # before the range is read from where the range starts)
        out.append({"path": Path(t["path"]).resolve().relative_to(root).as_posix(), "t_in": round(max(0.0, float(t["in"]) - t0), 4),
                    "t_out": round(min(t1, float(t["out"])) - t0, 4), "start": round(float(t.get("start", 0.0)) - t0, 4), "text": t.get("text") or "",
                    "asset_id": t.get("asset_id")})
    if not out:
        raise ValueError("none of that speaker's lines plays in these frames")
    return speaker, out


def remake_recipe(ws: Any, s: FrameSession, e: FrameEdit, variant: str = "full") -> dict[str, Any]:
    """The remake's first job — the same recipe the Post graph's *A pass over frames* sends (nodegraph.kinds.video_pass_recipe), over the
    range's frames under the paint, written into the run's own folder: Repair's area the region's bounds over the range; the face's person
    the region's centre at its first frame."""
    from .nodegraph.kinds import VideoPassProps, video_pass_recipe
    d = e.data
    a, b = e.frames[0], e.frames[1]
    st = FrameStore(ws)
    run = f"frames/{s.id}/{d['dir']}"
    inp = st.dir(s.id) / d["dir"] / "in"
    shutil.rmtree(inp, ignore_errors=True)
    build_base(ws, s)
    frames = []
    for i, f in enumerate(range(a, b + 1)):
        _link(st.dir(s.id) / "base" / f"{f:04d}.png", inp / f"{i:04d}.png")
        frames.append(f"{run}/in/{i:04d}.png")
    boxes = [region_box(d["region"], f) for f in range(a, b + 1)]
    x0, y0 = min(bx[0] for bx in boxes), min(bx[1] for bx in boxes)
    x1, y1 = max(bx[0] + bx[2] for bx in boxes), max(bx[1] + bx[3] for bx in boxes)
    props: dict[str, Any] = {"preset": d["preset"], "strength": float(d.get("strength", 0.10)), "seed": int(d.get("seed", 0)), "words": d.get("words") or None}
    if d["preset"] == "repair":
        props["area"] = [max(0.0, x0), max(0.0, y0), min(float(s.size[0]), x1) - max(0.0, x0), min(float(s.size[1]), y1) - max(0.0, y0)]
    if d["preset"] in ("face", "lipsync"):
        bx = boxes[0]
        props |= {"pick": [bx[0] + bx[2] / 2, bx[1] + bx[3] / 2, 0], "ref_asset": d.get("ref_asset")}
    prepared: dict[str, Any] = {"frames": frames, "rate": s.rate, "into": f"{run}/res"}
    if d["preset"] == "lipsync" and d.get("lane"):                        # FB5 (D223 b): the head follows the mouth lane — the chart's pictures
        lane = lane_pictures(ws, s, a, b, d.get("profile"), d.get("version"))   # as its face video, the chart's close-up as its picture
        props |= {"ref_asset": lane["closeup"], "mouth": "head"}
        r = video_pass_recipe(VideoPassProps.model_validate(props), {}, prepared, variant)
        r |= {"face_lane": lane["paths"], "lines": None, "speaker": None}
        return r
    if d["preset"] == "lipsync":
        props["mouth"] = d.get("mouth", "head")
        speaker, lines = remake_lines(ws, s, a, b, d.get("speaker"))
        prepared |= {"lines": lines, "speaker": speaker}
    return video_pass_recipe(VideoPassProps.model_validate(props), {}, prepared, variant)


def lane_pictures(ws: Any, s: FrameSession, a: int, b: int, profile: str | None, version: str | None) -> dict[str, Any]:
    """FB5 (D223 b): the mouth lane over frames a–b as the chart's pictures (project-relative; `rest` the close-up when the chart has no
    rest of its own), None where the lane has no shape; the chart's close-up."""
    from .catalogue import Catalogue
    chart = chart_of(ws, profile, version)
    if chart is None:
        raise ValueError("the speaker has no mouth chart (its close-up first) — make it in World")
    lane = list(s.lip.shapes) + [None] * max(0, s.frames - len(s.lip.shapes))
    cat = Catalogue(ws)
    paths: list[str | None] = []
    for f in range(a, b + 1):
        k = lane[f]
        if not k:
            paths.append(None)
            continue
        aid = chart["shapes"].get(k) or (chart["closeup"] if k == "rest" else None)
        if aid is None:
            raise ValueError(f"the chart has no {k} yet — make it in World, or set another shape there")
        rec = cat.get(aid)
        if rec is None:
            raise ValueError(f"the mouth chart's picture {aid} is gone from the Bin")
        paths.append(rec.path)
    if not any(paths):
        raise ValueError("the mouth lane has no shape on these frames — propose it from the words, or set shapes")
    return {"closeup": chart["closeup"], "paths": paths}


def finish_remake(ws: Any, ec: Any, s: FrameSession, eid: str, result: list[str]) -> FrameSession:
    """The remake's frames back: each composited over the frame it was made from, inside the region only (its feather ramping inward), as
    `out/<frame>.png` of the run; the remake done, standing for its frames; the stack made again."""
    import io
    import numpy as np
    from PIL import Image
    from .fsio import atomic_write_bytes
    e = next((x for x in s.edits if x.id == eid), None)
    if e is None:
        raise KeyError(f"no edit {eid}")
    st = FrameStore(ws)
    a, b = e.frames[0], e.frames[1]
    if len(result) < b - a + 1:
        raise ValueError(f"the model made {len(result)} frames for {b - a + 1}")
    d = st.dir(s.id) / e.data["dir"]
    w, h = s.size
    for i, f in enumerate(range(a, b + 1)):
        with Image.open(d / "in" / f"{i:04d}.png") as im:
            under = np.asarray(im.convert("RGB"), np.float32)
        with Image.open(Path(ws.path) / result[i]) as im:
            im = im.convert("RGB")
            made = np.asarray(im if im.size == (w, h) else im.resize((w, h), Image.LANCZOS), np.float32)
        m = region_mask(region_box(e.data["region"], f), w, h, float(e.data.get("feather", 12)))[..., None]
        buf = io.BytesIO()
        Image.fromarray(np.clip(np.rint(made * m + under * (1 - m)), 0, 255).astype(np.uint8)).save(buf, "PNG")
        atomic_write_bytes(d / "out" / f"{f:04d}.png", buf.getvalue())
    e.data["status"], e.data["error"] = "done", None
    restack(ws, ec, s, set(_range(e)))
    return st.save(s)


def fail_remake(ws: Any, s: FrameSession, eid: str, why: str) -> FrameSession:
    e = next((x for x in s.edits if x.id == eid), None)
    if e is not None:
        e.data["status"], e.data["error"] = "failed", why[:400]
    return FrameStore(ws).save(s)


# ---- FB5: lip-sync frame by frame — the words on the frames --------------------------------------------------------------------------

ALIGN_BIAS_S = 0.065                 # E82 (journal 2026-12-09 16:27): the aligner places every word about 65 ms late (a CTC head fires after
                                     # a sound begins); taken out, 60 of 60 words land within a frame at 16 fps


def laid_lines(ws: Any, s: FrameSession) -> list[dict[str, Any]]:
    """The lines laid on the shot's lanes that play over the session: their audio layer, asset, speaker (and the character's name), words,
    file, and where they play in seconds of the shot (in, out, start: the file's sample at shot time t is t − start)."""
    from .compositions import CompositionStore
    from .finals import FinalStore
    from .story import StoryStore
    if not s.source.final_id:                                       # FB6: only a Post has lanes with lines
        return []
    f = FinalStore(ws).get(s.source.final_id)
    cs = CompositionStore(ws)
    c = cs.get(f) if f is not None else None
    if c is None:
        return []
    names = {p.id: p.name for p in StoryStore(ws).profiles()}
    end = s.frames / max(1, s.rate)
    out = []
    for t in cs.audio_timing(f, c):
        if not t.get("path") or float(t["out"]) <= 0 or float(t["in"]) >= end:
            continue
        out.append({"layer": int(t["layer"]), "asset_id": t.get("asset_id"), "speaker": t.get("speaker"), "name": names.get(t.get("speaker") or "", t.get("speaker") or ""),
                    "text": t.get("text") or "", "in": float(t["in"]), "out": float(t["out"]), "start": float(t.get("start", 0.0)), "path": str(t["path"])})
    return sorted(out, key=lambda x: x["in"])


def words_on_frames(placed: list[dict[str, Any]], line: dict[str, Any], rate: int, frames: int, bias_s: float = ALIGN_BIAS_S) -> list[LipWord]:
    """The aligner's words (seconds of the line's file) on the session's frames: the bias taken out, moved to where the line plays on the
    lanes (shot time = file time + start), kept where the line plays, each at least one frame long."""
    out = []
    for w in placed:
        t0 = float(w["start"]) - bias_s + line["start"]
        t1 = float(w["end"]) - bias_s + line["start"]
        if t1 <= line["in"] or t0 >= line["out"]:
            continue
        f0 = max(0, min(frames - 1, int(round(max(t0, line["in"]) * rate))))
        f1 = max(f0 + 1, min(frames, int(round(min(t1, line["out"]) * rate))))
        out.append(LipWord(w=str(w["w"]), f0=f0, f1=f1))
    return out


def words_available(settings: Any, roster: Any) -> tuple[str | None, str | None]:
    """(the weights' path, None) when the aligner can run; else (None, the reason)."""
    if not Path(settings.voices.python).is_file():
        return None, f"the voices venv is missing ({settings.voices.python}) — run scripts/voices-setup.ps1"
    if not Path(settings.voices.align).is_file():
        return None, f"the word aligner is missing ({settings.voices.align})"
    from .models import registry
    rid = next((sp.roles.extra.get("audio_encoder") for sp in registry.lipsync_specs() if sp.roles.extra.get("audio_encoder")), None)   # D65: S2V's spec names it
    if not rid:
        return None, "no model in this build names an audio encoder for the aligner (S2V's)"
    try:
        r = roster.resolve(rid)
    except KeyError:
        return None, "the aligner's weights are not on the roster"
    if r.path is None:
        return None, f"the aligner reads S2V's audio encoder ({rid}): fetch it in Models"
    return r.path, None


async def run_words(job: Any, recipe: Any, q: Any) -> bool:
    """The `frames_words` job: the line's sound and words handed to `voices/align.py` in the voices venv (its log in a file, a cancel
    killing it), the words read back and written on the session's lane in frames — a word placed by hand before stays as it was."""
    import asyncio
    import os
    import subprocess
    import time
    from .engine.pipeline import JobCancelled
    from .engine.supervisor import _assign_to_job
    from .fsio import atomic_write_json
    from .trainer import _kill
    st = FrameStore(q.ws)
    s = st.get(recipe.session_id)
    if s is None:
        raise ValueError(f"the Frames session {recipe.session_id} is gone")
    line = next((x for x in laid_lines(q.ws, s) if x["layer"] == recipe.layer), None)
    if line is None:
        raise ValueError("that line is not laid over the session's frames any more")
    if not line["text"].strip():
        raise ValueError("the line has no words to place")
    weights, why = words_available(q.app.settings, q.roster)
    if why:
        raise ValueError(why)
    settings = q.app.settings
    rdir = Path(q.ws.path) / "_temp" / "align" / job.id
    shutil.rmtree(rdir, ignore_errors=True)
    rdir.mkdir(parents=True)
    request = {"weights": weights, "vocab": str(Path(settings.voices.align).with_name("align_vocab.json")), "result": str(rdir / "result.json"),
               "items": [{"i": 0, "wav": line["path"], "text": line["text"]}]}
    atomic_write_json(rdir / "request.json", request)
    log_path = q.app.logs_dir / f"align-{job.id}.log"
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1"}
    q.progress(job, "words: loading the aligner")
    with log_path.open("ab") as lf:
        proc = subprocess.Popen([settings.voices.python, settings.voices.align, str(rdir / "request.json")], cwd=str(Path(settings.voices.align).parent), env=env,
                                stdout=lf, stderr=subprocess.STDOUT)
        _assign_to_job(proc)
    t0 = time.time()
    try:
        while proc.poll() is None:
            await asyncio.sleep(0.5)
            if job.id in q._cancel_requested:
                _kill(proc.pid)
                await asyncio.to_thread(proc.wait)
                raise JobCancelled(job.id)
    except asyncio.CancelledError:
        if proc.poll() is None:
            _kill(proc.pid)
            await asyncio.to_thread(proc.wait)
        raise
    if proc.returncode != 0 or not (rdir / "result.json").is_file():
        tail = [ln.strip() for ln in log_path.read_text(encoding="utf-8", errors="replace").splitlines() if ln.strip()][-5:]
        raise ValueError(f"the word aligner exited with {proc.returncode}: " + " | ".join(tail)[-700:])
    got = read_json(rdir / "result.json")["items"][0]
    s = st.get(recipe.session_id) or s                                   # the session as it is now (the bench may have moved on)
    words = words_on_frames(got["words"], line, s.rate, s.frames, recipe.bias_ms / 1000.0)   # D238: the aligner's rack
    old = next((x for x in s.lip.lines if x.layer == line["layer"]), None)
    if old is not None:                                                  # a word set by hand stays where the author put it
        hand = {k: w for k, w in enumerate(old.words) if w.by == "hand"}
        words = [hand.get(k, w) if k < len(old.words) and old.words[k].w == w.w else w for k, w in enumerate(words)]
    rec = LipLine(layer=line["layer"], asset_id=str(line["asset_id"]), speaker=line["speaker"], text=line["text"], words=words)
    s.lip.lines = [x for x in s.lip.lines if x.layer != line["layer"]] + [rec]
    s.lip.lines.sort(key=lambda x: min((w.f0 for w in x.words), default=0))
    st.save(s)
    job.result["session_id"] = s.id
    job.log_tail.append(f"words: {len(words)} of {len(line['text'].split())} placed on frames {words[0].f0 if words else '-'}–{words[-1].f1 - 1 if words else '-'} "
                        f"in {round(time.time() - t0, 1)} s (read as {got.get('greedy')!r})")
    q.hub.broadcast("frames.updated", {"id": s.id, "state": s.state})
    shutil.rmtree(rdir, ignore_errors=True)
    return True


def move_word(s: FrameSession, layer: int, index: int, f0: int, f1: int) -> FrameSession:
    """A word placed by hand: its frames set (inside the session, at least one frame), marked as the author's; the words either side give
    way (they never overlap) but are never covered."""
    line = next((x for x in s.lip.lines if x.layer == layer), None)
    if line is None or not 0 <= index < len(line.words):
        raise KeyError(f"no word {index} on line {layer}")
    if not 0 <= f0 < f1 <= s.frames:
        raise ValueError(f"a word lies on the session's frames (0–{s.frames - 1}), at least one frame long")
    prev = line.words[index - 1] if index > 0 else None
    nxt = line.words[index + 1] if index + 1 < len(line.words) else None
    if (prev is not None and f0 <= prev.f0) or (nxt is not None and f1 >= nxt.f1):
        raise ValueError("a word keeps its order: it would cover the word before or after it")
    if prev is not None and prev.f1 > f0:                               # the neighbours give way: words never overlap
        prev.f1 = f0
    if nxt is not None and nxt.f0 < f1:
        nxt.f0 = f1
    w = line.words[index]
    w.f0, w.f1, w.by = f0, f1, "hand"
    return s


# ---- FB5: the mouth lane --------------------------------------------------------------------------------------------------------------



def letters_to_shapes(word: str) -> list[str]:
    """A word's letters read as the chart's shapes, in order, a shape not repeated (E82's rule — where the lane starts; the author sets the
    frames): m b p → MBP, f v → FV, o → O, u w q oo ou ow → UW, a i y → AI, e ee → E, l th → LTh, h and ' silent, the rest CDG."""
    w, out, i = word.lower(), [], 0
    while i < len(w):
        two = w[i:i + 2]
        if two == "th":
            sh, i = "LTh", i + 2
        elif two in ("oo", "ou", "ow"):
            sh, i = "UW", i + 2
        elif two == "ee":
            sh, i = "E", i + 2
        else:
            c = w[i]
            i += 1
            if not c.isalpha():
                continue
            sh = ("MBP" if c in "mbp" else "FV" if c in "fv" else "O" if c == "o" else "UW" if c in "uwq" else "AI" if c in "aiy"
                  else "E" if c == "e" else "LTh" if c == "l" else None if c == "h" else "CDG")
        if sh and (not out or out[-1] != sh):
            out.append(sh)
    return out or ["rest"]


def propose_shapes(s: FrameSession, layer: int) -> FrameSession:
    """The mouth lane over a line's frames proposed from its placed words: each word's shapes spread evenly over its frames, `rest` between
    the words; the lane's other frames kept."""
    line = next((x for x in s.lip.lines if x.layer == layer), None)
    if line is None or not line.words:
        raise ValueError("place the line's words first")
    lane = list(s.lip.shapes) + [None] * max(0, s.frames - len(s.lip.shapes))
    a, b = line.words[0].f0, line.words[-1].f1
    for f in range(a, b):
        lane[f] = "rest"
    for w in line.words:
        shapes = letters_to_shapes(w.w)
        n = max(1, w.f1 - w.f0)
        for f in range(w.f0, w.f1):
            lane[f] = shapes[min(len(shapes) - 1, (f - w.f0) * len(shapes) // n)]
    s.lip.shapes = lane[: s.frames]
    return s


def set_shapes(s: FrameSession, frames: list[int], shape: str | None) -> FrameSession:
    """A shape set on a frame or a range by hand (None: no shape there)."""
    from .story import MOUTH_SHAPES
    if shape is not None and shape not in MOUTH_SHAPES:
        raise ValueError(f"no mouth shape {shape!r} ({', '.join(MOUTH_SHAPES)})")
    a, b = frames[0], frames[-1]
    if not 0 <= a <= b < s.frames:
        raise ValueError(f"the frames {frames} are not the session's (0–{s.frames - 1})")
    lane = list(s.lip.shapes) + [None] * max(0, s.frames - len(s.lip.shapes))
    for f in range(a, b + 1):
        lane[f] = shape
    s.lip.shapes = lane[: s.frames]
    return s


def slip_shapes(s: FrameSession, by: int) -> FrameSession:
    """The mouth lane moved against the sound by whole frames (later when positive); what slides past an end goes, the gap is no shape."""
    lane = list(s.lip.shapes) + [None] * max(0, s.frames - len(s.lip.shapes))
    s.lip.shapes = [lane[f - by] if 0 <= f - by < s.frames else None for f in range(s.frames)]
    return s


# ---- FB5 (D223 a): the 2D paste — the chart's mouths on the frames -------------------------------------------------------------------

def chart_of(ws: Any, profile_id: str | None, version: str | None = None) -> dict[str, Any] | None:
    """A character's mouth chart as the bench reads it: {profile, version, name, closeup, shapes: {key: asset}} (the version named, else
    the current one); None when it has no close-up."""
    from .story import StoryStore
    if not profile_id:
        return None
    p = StoryStore(ws).profile(profile_id)
    if p is None or p.cls != "character":
        return None
    v = next((x for x in p.versions if x.id == (version or p.current)), None)
    if v is None or not v.mouth.get("closeup"):
        return None
    return {"profile": p.id, "version": v.id, "name": p.name, "closeup": v.mouth["closeup"], "shapes": {k: a for k, a in v.mouth.items() if k != "closeup"}}


def _lips(rgb: "Any") -> tuple[float, float] | None:
    """Her lips in a picture: the centroid of the reddest 3 % (R − (G + B) / 2) — E82's finder, in the lower middle of a head box."""
    import numpy as np
    r = rgb[..., 0] - 0.5 * (rgb[..., 1] + rgb[..., 2])
    t = np.percentile(r, 97)
    ys, xs = np.nonzero(r >= t)
    return (float(xs.mean()), float(ys.mean())) if len(xs) >= 4 else None


def mouth_patches(ws: Any, chart: dict[str, Any]) -> tuple[dict[str, "Any"], "Any", tuple[float, float], tuple[int, int]]:
    """The chart's shapes as RGB arrays the close-up's size, the mouth's soft mask (where the shapes differ from the close-up: their
    bounds, an ellipse, feathered), the close-up's lips and its size."""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFilter
    from .catalogue import Catalogue

    def load(aid: str) -> "Any":
        rec = Catalogue(ws).get(aid)
        if rec is None:
            raise ValueError(f"the mouth chart's picture {aid} is gone from the Bin")
        with Image.open(Path(ws.path) / rec.path) as im:
            return np.asarray(im.convert("RGB"), np.float32)
    close = load(chart["closeup"])
    h, w = close.shape[:2]
    shapes: dict[str, Any] = {}
    diff = np.zeros((h, w), bool)
    for k, aid in chart["shapes"].items():
        a = load(aid)
        if a.shape != close.shape:
            a = np.asarray(Image.fromarray(a.astype(np.uint8)).resize((w, h), Image.LANCZOS), np.float32)
        shapes[k] = a
        diff |= np.abs(a - close).max(axis=2) > 25
    shapes.setdefault("rest", close)
    shapes["closeup"] = close
    lip = _lips(close[int(h * 0.45):int(h * 0.95), int(w * 0.25):int(w * 0.75)])
    lips = (lip[0] + int(w * 0.25), lip[1] + int(h * 0.45)) if lip else (w / 2, h * 0.68)
    win = np.zeros_like(diff)                                           # the mouth's own change: near the lips (an open jaw moves the chin too —
    wx, wy = int(w * 0.16), int(h * 0.12)                               # rig 2026-12-10: the whole lower face pasted left a halo)
    win[max(0, int(lips[1]) - wy):int(lips[1]) + wy, max(0, int(lips[0]) - wx):int(lips[0]) + wx] = True
    diff &= win
    if diff.sum() > 50:
        ys, xs = np.nonzero(diff)
        x0, x1, y0, y1 = (float(np.percentile(v, q)) for v, q in ((xs, 5), (xs, 95), (ys, 5), (ys, 95)))
    else:                                                               # one shape, or none: around the lips
        x0, x1, y0, y1 = lips[0] - w * 0.12, lips[0] + w * 0.12, lips[1] - h * 0.08, lips[1] + h * 0.1
    if diff.sum() > 50:                                                 # the close-up's lips found again inside the mouth's change (rig 2026-12-10:
        fine = _lips(close[int(y0):int(y1) + 1, int(x0):int(x1) + 1])   # across the lower face the reddest were the nose's, 40 px too high)
        if fine:
            lips = (fine[0] + int(x0), fine[1] + int(y0))
    pad = float(0.08 * max(x1 - x0, y1 - y0))
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).ellipse([x0 - pad, y0 - pad, x1 + pad, y1 + pad], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(max(1.0, pad)))
    return shapes, np.asarray(m, np.float32) / 255, lips, (w, h)


def paste_mouths(ws: Any, ec: Any, s: FrameSession, e: FrameEdit) -> FrameSession:
    """FB5 (D223 a): the mouth lane over the edit's range pasted from the chart onto the frames under the paint — each frame with a shape:
    the shape's picture scaled so the close-up fills the region's box (the head, as the close-up was cut), centred on the frame's own lips
    (found in the lower middle of the box), its light matched to the frame's over the mouth, laid under the mouth's soft mask; a frame
    with no shape as it was. Done at once (the CPU), the entry standing for its frames like a remake."""
    import io
    import numpy as np
    from PIL import Image
    from .fsio import atomic_write_bytes
    d = e.data
    chart = chart_of(ws, d.get("profile"), d.get("version"))
    if chart is None:
        raise ValueError("the speaker has no mouth chart (its close-up first) — make it in World")
    lane = list(s.lip.shapes) + [None] * max(0, s.frames - len(s.lip.shapes))
    a, b = e.frames[0], e.frames[1]
    missing = sorted({lane[f] for f in range(a, b + 1) if lane[f] and lane[f] != "rest" and lane[f] not in chart["shapes"]})
    if missing:
        raise ValueError(f"the chart has no {', '.join(missing)} yet — make them in World, or set other shapes there")
    if not any(lane[f] for f in range(a, b + 1)):
        raise ValueError("the mouth lane has no shape on these frames — propose it from the words, or set shapes")
    shapes, mask, (lx, ly), (cw, chh) = mouth_patches(ws, chart)
    st = FrameStore(ws)
    build_base(ws, s)
    run = st.dir(s.id) / d["dir"]
    for f in range(a, b + 1):
        with Image.open(st.dir(s.id) / "base" / f"{f:04d}.png") as im:
            frame = np.asarray(im.convert("RGB"), np.float32).copy()
        shp = lane[f]
        if shp:
            x, y, bw, bh = region_box(d["region"], f)
            k0 = bw / cw                                                 # the close-up fills the region's box
            k = k0 * float(d.get("scale", 1.0))                          # … the mouth at the author's size
            ex, ey = x + lx * k0, y + ly * k0                            # where the close-up puts the lips in the region (cut alike), refined on the
            hx, hy = max(6.0, 0.12 * bw), max(4.0, 0.10 * bh)            # frame's own lips close by (rig 2026-12-10: searching the whole lower
            rx0, ry0 = int(max(0, ex - hx)), int(max(0, ey - hy))        # face found the scarf's shadows)
            found = _lips(frame[ry0:int(ey + hy), rx0:int(ex + hx)]) if hx >= 6 else None
            cx, cy = (found[0] + rx0, found[1] + ry0) if found else (ex, ey)
            dx, dy = (d.get("offset") or [0.0, 0.0])[:2]                  # the author's nudge
            cx, cy = cx + float(dx), cy + float(dy)
            ox, oy = int(round(cx - lx * k)), int(round(cy - ly * k))
            size = (max(1, int(np.ceil(cw * k))), max(1, int(np.ceil(chh * k))))
            src = Image.fromarray(shapes[shp].astype(np.uint8)).resize(size, Image.LANCZOS)
            ref = np.asarray(Image.fromarray(shapes["closeup"].astype(np.uint8)).resize(size, Image.LANCZOS), np.float32)
            mm = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).resize(src.size, Image.LANCZOS), np.float32)[..., None] / 255
            patch = np.asarray(src, np.float32)
            H, W = frame.shape[:2]
            x0, y0 = max(0, ox), max(0, oy)
            x1, y1 = min(W, ox + patch.shape[1]), min(H, oy + patch.shape[0])
            if x1 > x0 and y1 > y0:
                pp, m2 = patch[y0 - oy:y1 - oy, x0 - ox:x1 - ox], mm[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
                rr = ref[y0 - oy:y1 - oy, x0 - ox:x1 - ox]
                under = frame[y0:y1, x0:x1]
                sel = m2[..., 0] > 0.3
                if sel.any():                                            # the frame's light: its mouth against the close-up's (both the face at rest),
                    pp = pp * ((under[sel].mean(axis=0) + 1) / (rr[sel].mean(axis=0) + 1))   # that gain on the shape
                frame[y0:y1, x0:x1] = under * (1 - m2) + pp * m2
        buf = io.BytesIO()
        Image.fromarray(np.clip(np.rint(frame), 0, 255).astype(np.uint8)).save(buf, "PNG")
        atomic_write_bytes(run / "out" / f"{f:04d}.png", buf.getvalue())
    d["status"], d["error"], d["shapes"] = "done", None, lane[a:b + 1]
    return s


def add_mouth(ws: Any, ec: Any, s: FrameSession, e: FrameEdit) -> FrameSession:
    """The 2D paste added to the list and laid (the stack made again over its frames)."""
    if s.state != "ready":
        raise ValueError("the frames are not opened yet")
    if len(e.frames) != 2 or not 0 <= e.frames[0] <= e.frames[1] < s.frames:
        raise ValueError(f"the frames {e.frames} are not the session's (0–{s.frames - 1})")
    for f in _range(e):
        region_box(e.data.get("region") or {}, f)
    paste_mouths(ws, ec, s, e)
    s.edits = [x for x in s.edits if not (x.kind == MOUTH and x.frames == e.frames)]   # pasted again over the same frames: replaced
    s.edits.append(e)
    restack(ws, ec, s, set(_range(e)))
    return FrameStore(ws).save(s)


# ---- FB6: the other sources — a Post-graph node, a Clay take, a Bin clip (02 §5) --------------------------------------------------------

def clip_of_asset(ws: Any, asset_id: str) -> Any:
    """The clip a Bin video is the proxy of (its record names it; else the clip that names the asset)."""
    from .catalogue import Catalogue
    from .clips import ClipStore
    rec = Catalogue(ws).get(asset_id)
    if rec is None:
        raise ValueError(f"no thing {asset_id} in the Bin")
    if rec.kind != "video":
        raise ValueError("the bench opens a clip: a sequence of frames")
    cs = ClipStore(ws)
    cid = (rec.params or {}).get("clip_id")
    c = cs.get(cid) if cid else next((x for x in cs.list() if x.asset_id == asset_id), None)
    if c is None:
        raise ValueError("that is a film, not a clip yet — Make a clip of it… (its right-click in the Bin) reads its frames")
    return c


def take_of_clip(ws: Any, clip_id: str) -> tuple[str, str] | None:
    """The shot version a clip is a take of (shot id, version), if any."""
    from .story import StoryStore
    for sh in StoryStore(ws).shots():
        for v in sh.versions:
            if v.clip_id == clip_id or any(t.kind == "clip" and t.id == clip_id for t in v.takes):
                return sh.id, v.id
    return None


def node_frames(ws: Any, graph_id: str, node_id: str) -> tuple[list[Path], int, str]:
    """A Post-graph node's frames as its picked take (else its last) made them: their files, rate, and the output's name."""
    from .clips import ClipStore
    from .nodegraph.compile import flatten
    from .nodegraph.run import load_graph
    g = flatten(load_graph(Path(ws.path), graph_id))
    try:
        n = g.node(node_id)
    except KeyError:
        raise ValueError(f"the graph has no node {node_id}")
    if not n.takes:
        raise ValueError("the node has no take yet: run it first")
    take = n.takes[n.picked] if n.picked is not None and n.picked < len(n.takes) else n.takes[-1]
    name, v = next(((k, x) for k, x in take.outputs.items() if x.type == "frames"), (None, None))
    if v is None:
        raise ValueError("the node makes no frames")
    rate = int(v.meta.get("rate") or 16)
    if v.paths:
        return [Path(ws.path) / x for x in v.paths], rate, str(name)
    if v.asset_id:
        c = clip_of_asset(ws, v.asset_id)
        return [ClipStore(ws).frame_path(c.id, i) for i in range(c.frames)], int(c.fps or rate), str(name)
    raise ValueError("the node's frames are not on disk")


def open_other(ws: Any, kind: str, *, graph_id: str | None = None, node_id: str | None = None, asset_id: str | None = None) -> FrameSession:
    """FB6: a session over a Post-graph node's frames, or a Bin clip's (a clip that is a shot's take opens as that take: written back as a
    new take beside it). The frames linked at once; ready."""
    from PIL import Image
    from .clips import ClipStore
    st = FrameStore(ws)
    if kind == "graph_node":
        files, rate, _ = node_frames(ws, str(graph_id), str(node_id))
        src = FrameSource(kind="graph_node", graph_id=graph_id, node_id=node_id)
        name = f"{node_id} · {graph_id}"
    else:
        c = clip_of_asset(ws, str(asset_id))
        files, rate = [ClipStore(ws).frame_path(c.id, i) for i in range(c.frames)], int(c.fps or 16)
        take = take_of_clip(ws, c.id)
        src = (FrameSource(kind="clay_take", shot_id=take[0], version=take[1], clip_id=c.id, asset_id=asset_id) if take
               else FrameSource(kind="bin_clip", clip_id=c.id, asset_id=asset_id))
        if take:
            from .story import StoryStore
            sh = StoryStore(ws).shot(take[0])
            name = f"{sh.name if sh else take[0]} {take[1]} · a take"
        else:
            name = f"{c.prompt[:40] or c.id} · a clip"
    files = [f for f in files if f.is_file()]
    if not files:
        raise ValueError("no frame of it is on disk")
    s = FrameSession(id=new_id("frs"), name=name, source=src, shot_id=src.shot_id, rate=rate)
    for i, f in enumerate(files):
        _link(f, st.in_dir(s.id) / f"{i:04d}.png")
    with Image.open(files[0]) as im:
        s.size = [im.width, im.height]
    s.frames, s.state = len(files), "ready"
    build_base(ws, s)
    render_out(ws, s)
    return st.save(s)


def write_clip(ws: Any, cat: Any, groups: Any, s: FrameSession) -> tuple[str, str]:
    """FB6: a Clay take or a Bin clip written back — the frames as a clip of their own (a PNG master and its proxy, a Bin video whose
    parent is the clip opened): a Clay take's as a new take of the shot beside the one opened (not used), landing in the shot's Bin; a Bin
    clip's beside it, in the same home. Written again (FQ2), the same clip takes the new frames."""
    from .clips import ClipStore
    from .origin import JobOrigin
    cs = ClipStore(ws)
    files = render_out(ws, s)
    old = cs.get(s.written_to) if s.written_to and s.written_to.startswith("clp_") else None
    src = cs.get(str(s.source.clip_id)) if s.source.clip_id else None
    tmp = Path(ws.path) / "_temp" / "frames_write" / s.id
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    copies = []
    for i, f in enumerate(files):
        dst = tmp / f"{i:06d}.png"
        shutil.copy2(f, dst)
        copies.append(dst)
    if old is not None:                                                  # the same clip, its master and proxy made again
        master = cs.dir(old.id) / "master"
        shutil.rmtree(master, ignore_errors=True)
        rec = cs.create(copies, id=old.id, **{k: v for k, v in old.model_dump().items() if k not in ("id", "frames", "w", "h", "master_dir", "proxy_path",
                                                                                                     "proxy_bytes", "created_at", "extracted_asset_ids", "identity")})
    else:
        rec = cs.create(copies, model_id="frames", preset="frames", prompt=(src.prompt if src else s.name), seed=0, fps=s.rate,
                        start_asset_id=(src.start_asset_id if src else ""), params={"frames_session": s.id, "from_clip": s.source.clip_id})
    shutil.rmtree(tmp, ignore_errors=True)
    rec = cs.encode_proxy(rec)
    s.writes += 1
    if s.source.kind == "clay_take":
        origin = JobOrigin(suite="stage", surface="for_shot", ref=s.source.shot_id, payload={"shot_id": s.source.shot_id, "version": s.source.version, "frames": s.id})
    else:
        origin = JobOrigin(suite="stage", surface="frames", ref=s.id, payload={"frames": s.id})
    if old is not None and old.asset_id and cat.get(old.asset_id) is not None:
        asset = cat.make_thumbs(cat.get(old.asset_id), cs.frame_path(rec.id, 0))
    else:
        asset = cat.ingest_file(Path(ws.path) / rec.proxy_path, kind="video", in_place=True, suite="stage", model_id="frames", prompt_text=rec.prompt,
                                params={"clip_id": rec.id, "frames_session": s.id, "from_clip": s.source.clip_id},
                                lineage_kind="frames-bench", parents=[s.source.asset_id] if s.source.asset_id else [], frames=rec.frames, w=rec.w, h=rec.h, origin=origin)
        asset = cat.make_thumbs(asset, cs.frame_path(rec.id, 0))
        if groups is not None:
            if s.source.kind == "clay_take":
                from .bins import land
                land(groups, ws, origin, [asset.id])                        # the shot's home, as a take of it lands
            elif s.source.asset_id:
                from .bins import thing
                t = thing(groups, ws, s.source.asset_id)
                if t and t.get("home_id"):
                    groups.move([("asset", asset.id)], t["home_id"])        # beside the clip opened
    rec.asset_id = asset.id
    cs.save(rec)
    if s.source.kind == "clay_take" and old is None:
        from .story import StoryStore
        StoryStore(ws).add_take(str(s.source.shot_id), str(s.source.version), "clip", rec.id, use=False)
    s.written_to, s.written_at = rec.id, utc_now()
    FrameStore(ws).save(s)
    return ("take" if s.source.kind == "clay_take" else "clip"), rec.id


def bench_node_id(s: FrameSession) -> str:
    return f"frames_{s.id[4:]}"


def place_bench_node(ws: Any, s: FrameSession) -> str:
    """FB6: a Post-graph node's frames written back — a *Frames bench* node after the node opened, in the same graph, its input that
    node's frames, its setting the session (its take the session's frames, made when the graph runs on the CPU). One per session."""
    from .nodegraph.model import Node, Ref
    from .nodegraph.store import GraphStore
    gs = GraphStore(Path(ws.path))
    g = gs.get(str(s.source.graph_id))
    if g is None:
        raise ValueError(f"the graph {s.source.graph_id} is gone")
    nid = bench_node_id(s)
    _, _, out = node_frames(ws, str(s.source.graph_id), str(s.source.node_id))
    if not any(n.id == nid for n in g.nodes):
        src = next((n for n in g.nodes if n.id == s.source.node_id), None)
        at = [src.at[0] + 260, src.at[1]] if src is not None and src.at else None
        g.nodes.append(Node(id=nid, kind="frames_bench", label="Frames bench", props={"session_id": s.id},
                            inputs={"frames": Ref(node=str(s.source.node_id), out=out)}, at=at))
        gs.put(g, g.revision)                                             # refused if the graph moved meanwhile (RevisionConflict)
    return nid
