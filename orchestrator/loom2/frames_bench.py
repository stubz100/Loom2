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

from .fsio import atomic_write_json, new_id, read_json, utc_now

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
        s.updated_at = utc_now()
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
    """The frames the edit list makes, into `out/`. FB0: no edit kinds yet — `out/` is the frames opened, linked."""
    st = FrameStore(ws)
    if any(e.on for e in s.edits):
        raise ValueError("this build has no edit kinds yet (FB1 brings paint and clone)")
    out = st.out_dir(s.id)
    shutil.rmtree(out, ignore_errors=True)
    files = []
    for i in range(s.frames):
        dst = out / f"{i:04d}.png"
        _link(st.in_dir(s.id) / f"{i:04d}.png", dst)
        files.append(dst)
    return files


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
