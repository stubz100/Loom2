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

FB3: a frame in Edit and back — the frame as the list makes it opened as an Edit document (its neighbours as hidden, locked layers for
reference), every Edit tool on it, and *Put back*: the document flattened (the neighbours left out) is a `picture` entry of the list, kept
in `pictures/`, shown on that frame over everything else (it was made from the frame as finished).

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

from .fsio import atomic_write_json, new_id, read_json, utc_now, utc_now_fine

SCHEMA_VERSION = 1
SESSION_ID = re.compile(r"^frs_[0-9a-f]{8}$")


class FrameSource(BaseModel):
    """Where the frames came from, and so where they go back."""
    model_config = ConfigDict(extra="forbid")
    kind: Literal["post_below", "post_layer"]
    final_id: str
    layer_id: str


class FrameEdit(BaseModel):
    """One entry of the edit list (FB1 on): what it does, on which frames, with what; switched on or off on its own."""
    model_config = ConfigDict(extra="forbid")
    id: str
    kind: str
    on: bool = True
    frames: list[int] = Field(default_factory=list)              # [first, last] — the range it acts on
    data: dict[str, Any] = Field(default_factory=dict)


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
        render_out(ws, s)
    return st.save(s)


def render_out(ws: Any, s: FrameSession) -> list[Path]:
    """`out/` complete: the frames an edit made where it made them (FB1, rendered by `render_frames`), the frames opened everywhere else."""
    st = FrameStore(ws)
    out = st.out_dir(s.id)
    pics = pictures(s)
    paint, moved = painted(s) - set(pics), retimed(s)
    files = []
    for i in range(s.frames):
        dst = out / f"{i:04d}.png"
        if i in pics:
            dst.unlink(missing_ok=True)
            _link(st.dir(s.id) / pics[i], dst)
        elif i not in paint or not dst.is_file():
            if dst.is_file():
                dst.unlink()
            _link((st.dir(s.id) / "base" if i in moved else st.in_dir(s.id)) / f"{i:04d}.png", dst)
        files.append(dst)
    return files


# ---- FB1: paint, clone, erase — the session's own EffectCraft project ----------------------------------------------------------------

PROJECT, COMP = "bench.ecproj", "frames"
STROKES = ("brush", "clone", "eraser")
OPS = ("hold", "replace", "drop")                                # FB2: the frame operations
PICTURE = "picture"                                              # FB3: a frame from Edit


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


def pictures(s: FrameSession) -> dict[int, str]:
    """FB3: the frames a picture from Edit stands for (the last one on, per frame) → its file under the session's folder."""
    return {e.frames[0]: str(e.data["file"]) for e in s.edits if e.on and e.kind == PICTURE and e.frames}


def covered(s: FrameSession) -> set[int]:
    """The frames the list changes: painted, retimed, or a picture from Edit."""
    return painted(s) | retimed(s) | set(pictures(s))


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
    for f, src in enumerate(frame_map(s)):
        dst = base / f"{f:04d}.png"
        if len(src) == 1:
            want = st.in_dir(s.id) / f"{src[0][0]:04d}.png"
            if dst.is_file() and dst.stat().st_ino == want.stat().st_ino and dst.stat().st_ino != 0:
                pass
            else:
                dst.unlink(missing_ok=True)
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
    tmp.unlink(missing_ok=True)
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
    """The frames named made again in `out/`: a painted frame rendered by the session (an atomic replace — the link goes, nothing opened is
    ever written), a retimed one the `base/` frame (FB2), any other the frame opened. EffectCraft is asked only for painted frames."""
    from .fsio import atomic_write_bytes
    st = FrameStore(ws)
    pics = pictures(s)
    paint, moved = painted(s) - set(pics), retimed(s)

    def place(n: int) -> None:
        dst = st.out_dir(s.id) / f"{n:04d}.png"
        dst.unlink(missing_ok=True)
        if n in pics:                                                  # FB3: the picture from Edit stands for the frame
            _link(st.dir(s.id) / pics[n], dst)
            return
        _link((st.dir(s.id) / "base" if n in moved else st.in_dir(s.id)) / f"{n:04d}.png", dst)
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
    before = frame_map(s)
    if on is None:
        s.edits = [x for x in s.edits if x.id != eid]
    else:
        e.on = on
    frames = set(_range(e))
    if e.kind in OPS:                                                   # FB2: every frame whose map moved (a replace reading a held frame too)
        frames |= _moved(before, frame_map(s))
        build_base(ws, s)
    if any(x.kind in STROKES for x in s.edits) or s.ec_layer is not None:
        with ec.op_lock:
            build_project(ws, ec, s)
            render_frames(ws, ec, s, frames)
    else:
        render_frames(ws, ec, s, frames)
    return FrameStore(ws).save(s)


def add_frame_op(ws: Any, ec: Any, s: FrameSession, e: FrameEdit) -> FrameSession:
    """FB2: a frame operation added to the list — `base/` written again, the project made again when strokes paint on it, the range's
    frames made again."""
    if s.state != "ready":
        raise ValueError("the frames are not opened yet")
    check_op(s, e)
    before = frame_map(s)
    s.edits.append(e)
    frames = set(_range(e)) | _moved(before, frame_map(s))
    build_base(ws, s)
    if any(x.kind in STROKES for x in s.edits):
        with ec.op_lock:
            build_project(ws, ec, s)
            render_frames(ws, ec, s, frames)
    else:
        render_frames(ws, ec, s, frames)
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
    f = FinalStore(ws).get(s.source.final_id)
    cs = CompositionStore(ws)
    c = cs.get(f) if f is not None else None
    if c is None:
        return None
    out = FrameStore(ws).dir(s.id) / f"sound_{c.revision}.wav"
    if out.is_file():
        return out
    for old in out.parent.glob("sound_*.wav"):
        old.unlink(missing_ok=True)
    timing = [t for t in cs.audio_timing(f, c) if t.get("path")]
    return mix_audio(timing, s.frames / max(1, s.rate), out) if timing else None


# ---- FB3: a frame in Edit and back ---------------------------------------------------------------------------------------------------

def open_in_edit(ws: Any, docs: Any, s: FrameSession, n: int) -> str:
    """The frame as the list makes it now, an Edit document: the frame its editable layer; the frames before and after above it, hidden and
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
    render_out(ws, s)

    def rgba(k: int) -> np.ndarray:
        with Image.open(st.frame_path(s, k)) as im:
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
    render_frames(ws, ec, s, {n})
    return FrameStore(ws).save(s)
