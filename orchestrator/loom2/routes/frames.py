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
from ..frames_bench import FrameSession, FrameStore, open_session, sound, write_back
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


@router.post("/frames/{sid}/write", response_model=FramesWritten)
async def frames_write(svc: Svc, sid: str):
    """D222: the session's frames written back — the stack as a step of the Post over its layer, a layer as a take of it; again: the same
    one takes the new frames (FQ2)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        kind, out_id = await asyncio.to_thread(write_back, ws, s)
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
