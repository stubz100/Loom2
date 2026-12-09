"""FB0 (D221, D222; .docs/proto03_frames): the Frames bench — sessions opened from Post, their frames and sound, written back."""
from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, Field

from ..compositions import CompositionStore
from ..finals import FinalStore
from ..effectcraft import EffectCraftError
from ..frames_bench import (FrameEdit, FrameSession, FrameStore, add_frame_op, add_stroke, change_edit, covered, open_in_edit, open_session, put_back, render_frames,
                            sound, write_back)
from ..fsio import StateError, new_id
from ..origin import JobOrigin
from ..schemas import Deleted
from .deps import Svc

router = APIRouter(tags=["frames"])
NO_STORE = {"Cache-Control": "no-store"}                    # a session's frames change when it is written again or reopened


class FramesOpenBody(BaseModel):
    final_id: str
    layer_id: str
    scope: Literal["below", "layer"] = Field("below", description="Everything from the layer down as Post shows it (a step's input), or "
                                             "the layer's own frames (written back as a take of it, under its matte).")


class CloneSource(BaseModel):
    mode: Literal["shift", "frame"] = Field("shift", description="Where the clone reads: frames earlier or later than each frame it paints "
                                            "(shift), or one frame for all of them (frame).")
    value: int = Field(-1, description="The shift in frames (−2: two frames earlier), or the frame read.")


class StrokeBody(BaseModel):
    """FB1: one Paint stroke on a frame or a range, as the author drew it (the frame's pixels)."""
    kind: Literal["brush", "clone", "eraser"]
    frames: list[int] = Field(min_length=2, max_length=2, description="The first and last frame the stroke lasts (the same for one frame).")
    points: list[list[float]] = Field(min_length=1, max_length=4000)
    diameter: float = Field(24.0, ge=1.0, le=2000.0)
    hardness: float = Field(80.0, ge=0.0, le=100.0)
    opacity: float = Field(100.0, ge=1.0, le=100.0)
    color: list[float] | None = Field(None, min_length=3, max_length=4, description="Brush: RGB(A), 0–1.")
    source: CloneSource | None = None
    offset: list[float] | None = Field(None, min_length=2, max_length=2, description="Clone: where it reads, from where it paints (source − "
                                       "destination, pixels).")


class FrameOpBody(BaseModel):
    """FB2: an operation on the frames of a range (before any paint)."""
    kind: Literal["hold", "replace", "drop"]
    frames: list[int] = Field(min_length=2, max_length=2, description="The first and last frame the operation acts on.")
    source: int | None = Field(None, ge=0, description="Hold: the frame shown over the range.")
    from_: int | None = Field(None, ge=0, alias="from", description="Replace: the first frame read — the range shows the frames from there on "
                              "(the range's own first frame minus some frames: the range slipped later by as many).")


class EditFrameBody(BaseModel):
    frame: int = Field(ge=0)


class EditFrameOpened(BaseModel):
    document_id: str
    session: FrameSession


class PutBackBody(BaseModel):
    document_id: str


class EditBody(BaseModel):
    on: bool


class FrameSessionList(BaseModel):
    items: list[FrameSession]


class FramesWritten(BaseModel):
    kind: Literal["step", "take"]
    id: str
    session: FrameSession


def _get(ws, sid: str) -> FrameSession:
    s = FrameStore(ws).get(sid)
    if s is None:
        raise HTTPException(404, f"no Frames session {sid}")
    return s


@router.get("/frames", response_model=FrameSessionList)
async def frames_list(svc: Svc, final_id: str | None = None):
    """The bench's sessions, newest first (those of one final when named)."""
    ws, _, _ = svc.require_project()
    return {"items": [s.model_dump() for s in await asyncio.to_thread(FrameStore(ws).list, final_id)]}


@router.post("/frames", response_model=FrameSession)
async def frames_open(svc: Svc, body: FramesOpenBody):
    """A session opened from Post: a layer's own frames at once; the stack from a layer down by a queued render (`frames_open`)."""
    ws, _, _ = svc.require_project()
    f = await asyncio.to_thread(FinalStore(ws).get, body.final_id)
    if f is None:
        raise HTTPException(404, "final not found")
    c = await asyncio.to_thread(CompositionStore(ws).get, f)
    point = next((cl for cl in c.layers if cl.id == body.layer_id), None) if c else None
    if point is None:
        raise HTTPException(422, "open the shot's Post first: the bench opens a layer of its composition")
    name = f"{point.name} down" if body.scope == "below" else point.name
    try:
        s = await asyncio.to_thread(open_session, ws, f, "post_below" if body.scope == "below" else "post_layer", body.layer_id, name)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if body.scope == "below":
        if svc.queue is None:
            raise HTTPException(503, "the queue is not running")
        job = svc.queue.submit({"kind": "frames_open", "session_id": s.id}, origin=JobOrigin(suite="stage", surface="frames_open", ref=s.id))[0]
        s.job_id = job.id
        s = await asyncio.to_thread(FrameStore(ws).save, s)
    svc.hub.broadcast("frames.updated", {"id": s.id, "state": s.state})
    return s.model_dump()


@router.get("/frames/{sid}", response_model=FrameSession)
async def frames_get(svc: Svc, sid: str):
    ws, _, _ = svc.require_project()
    return (await asyncio.to_thread(_get, ws, sid)).model_dump()


@router.delete("/frames/{sid}", response_model=Deleted)
async def frames_delete(svc: Svc, sid: str):
    """The session's folder goes; what it wrote back (a step, a take) stays in Post."""
    ws, _, _ = svc.require_project()
    await asyncio.to_thread(_get, ws, sid)
    await asyncio.to_thread(FrameStore(ws).delete, sid)
    svc.hub.broadcast("frames.updated", {"id": sid, "state": "deleted"})
    return {"deleted": sid}


@router.get("/frames/{sid}/frame/{n}")
async def frames_frame(svc: Svc, sid: str, n: int, size: int = 0, which: Literal["in", "out"] = "out"):
    """A frame of the session as PNG — `out` (what the edit list makes) or `in` (as opened); with `size` a WebP thumbnail for the strip."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    if not 0 <= n < s.frames:
        raise HTTPException(404, "frame not found")
    st = FrameStore(ws)
    p = st.frame_path(s, n, which)
    if not p.is_file():
        raise HTTPException(404, "frame not found")
    if size:
        size = max(32, min(512, int(size)))
        thumb = st.dir(sid) / "strip" / f"{which}_{n:04d}_{size}_{p.stat().st_mtime_ns}.webp"

        def make() -> None:
            thumb.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(p) as im:
                im = im.convert("RGB")
                im.thumbnail((size, size), Image.LANCZOS)
                im.save(thumb, "WEBP", quality=80, method=4)
        if not thumb.is_file():
            await asyncio.to_thread(make)
        return FileResponse(thumb, media_type="image/webp", headers=NO_STORE)
    return FileResponse(p, media_type="image/png", headers=NO_STORE)


@router.get("/frames/{sid}/sound.wav")
async def frames_sound(svc: Svc, sid: str):
    """The shot's lines mixed over the session's length (404 when no line plays)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    p = await asyncio.to_thread(sound, ws, s)
    if p is None or not p.is_file():
        raise HTTPException(404, "no line plays in this shot")
    return FileResponse(p, media_type="audio/wav", headers=NO_STORE)


def _ec(svc):
    if svc.effectcraft is None:
        raise HTTPException(503, "EffectCraft is not available")
    return svc.effectcraft


@router.post("/frames/{sid}/strokes", response_model=FrameSession)
async def frames_stroke(svc: Svc, sid: str, body: StrokeBody):
    """FB1: a Paint stroke — Brush, Clone Stamp (from another frame, or another place) or Eraser (the bench's own paint) — on a frame or a
    range: an entry of the session's edit list, drawn into its project, its frames rendered (D113's on-demand render, no job)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    data = {"points": [[float(v) for v in q[:3]] for q in body.points], "diameter": body.diameter, "hardness": body.hardness, "opacity": body.opacity}
    if body.kind == "brush":
        data["color"] = [*(body.color or [1.0, 1.0, 1.0]), 1.0][:4]
    if body.kind == "clone":
        data |= {"source": (body.source or CloneSource()).model_dump(), "offset": list(body.offset or [0.0, 0.0])}
    e = FrameEdit(id=new_id("edt"), kind=body.kind, frames=list(body.frames), data=data)
    try:
        s = await asyncio.to_thread(add_stroke, ws, _ec(svc), s, e)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except ValueError as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.post("/frames/{sid}/frame-ops", response_model=FrameSession)
async def frames_frame_op(svc: Svc, sid: str, body: FrameOpBody):
    """FB2: hold a frame over a range, replace a range by other frames (or slip it), drop a range and fill it from its neighbours — an
    entry of the edit list, acting before any paint."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    data = {"source": body.source} if body.kind == "hold" else {"from": body.from_} if body.kind == "replace" else {"fill": "blend"}
    e = FrameEdit(id=new_id("edt"), kind=body.kind, frames=list(body.frames), data=data)
    try:
        s = await asyncio.to_thread(add_frame_op, ws, svc.effectcraft, s, e)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except (ValueError, TypeError) as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.post("/frames/{sid}/edit-frame", response_model=EditFrameOpened)
async def frames_edit_frame(svc: Svc, sid: str, body: EditFrameBody):
    """FB3: the frame as the list makes it now, opened as an Edit document — its neighbours beside it, hidden, for reference."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        doc_id = await asyncio.to_thread(open_in_edit, ws, svc.require_documents(), s, body.frame)
    except ValueError as x:
        raise HTTPException(422, str(x))
    return {"document_id": doc_id, "session": (await asyncio.to_thread(_get, ws, sid)).model_dump()}


@router.post("/frames/{sid}/put-back", response_model=FrameSession)
async def frames_put_back(svc: Svc, sid: str, body: PutBackBody):
    """FB3: the Edit document put back at its frame — a `picture` entry of the list (the same entry when put back again)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = await asyncio.to_thread(put_back, ws, svc.effectcraft, svc.require_documents(), s, body.document_id)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except StateError as x:                                              # no such document
        raise HTTPException(404, str(x))
    except (ValueError, KeyError) as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.patch("/frames/{sid}/edits/{eid}", response_model=FrameSession)
async def frames_edit_switch(svc: Svc, sid: str, eid: str, body: EditBody):
    """An edit switched on or off: the project made again from the list, its frames rendered again."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = await asyncio.to_thread(change_edit, ws, _ec(svc), s, eid, body.on)
    except KeyError as x:
        raise HTTPException(404, str(x.args[0]))
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    return s.model_dump()


@router.delete("/frames/{sid}/edits/{eid}", response_model=FrameSession)
async def frames_edit_remove(svc: Svc, sid: str, eid: str):
    """An edit removed from the list: the project made again without it, its frames rendered again."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = await asyncio.to_thread(change_edit, ws, _ec(svc), s, eid, None)
    except KeyError as x:
        raise HTTPException(404, str(x.args[0]))
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    return s.model_dump()


@router.post("/frames/{sid}/write", response_model=FramesWritten)
async def frames_write(svc: Svc, sid: str):
    """D222: the session's frames written back — the stack as a step of the Post over its layer, a layer as a take of it; again: the same
    one takes the new frames (FQ2)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        if covered(s) and s.ec_layer is not None:                       # FB1: the edited frames as the project makes them now
            await asyncio.to_thread(render_frames, ws, _ec(svc), s, covered(s))
        kind, out_id = await asyncio.to_thread(write_back, ws, s)
    except EffectCraftError as e:
        raise HTTPException(502, f"EffectCraft: {e}")
    except ValueError as e:
        raise HTTPException(422, str(e))
    f = await asyncio.to_thread(FinalStore(ws).get, s.source.final_id)
    if f is not None:
        cs = CompositionStore(ws)
        if await asyncio.to_thread(cs.get, f) is not None:                 # the composition takes the step (or the layer's new source) now
            try:
                await asyncio.to_thread(cs.sync_sources, f, svc.effectcraft)
            except Exception as e:                                         # the write stands; Post syncs again when it opens the final
                svc.hub.broadcast("frames.updated", {"id": sid, "state": "written", "sync_error": str(e)[:200]})
        svc.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return {"kind": kind, "id": out_id, "session": (await asyncio.to_thread(_get, ws, sid)).model_dump()}
