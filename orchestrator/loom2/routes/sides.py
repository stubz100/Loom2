"""proto04_world D277, D282: a prop's side pictures — picked, framed alike (a job of its own), kept on its version. No route starts another's job
(D269): the model is built by the prop's own Make the 3D model."""
from __future__ import annotations

import asyncio
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict

from .. import sides
from ..origin import JobOrigin
from ..recipes import FrameFields
from ..sides import PropSides, SidePicture
from ..story import Profile, StoryStore
from .deps import Svc
from .story import _changed

router = APIRouter(tags=["story"])
BASE = "/story/profiles/{pid}/versions/{vid}/sides"


class SidesPatch(BaseModel):
    """Only what is named changes: a side's picture (null clears it), or how they are framed."""
    front: str | None = None
    left: str | None = None
    back: str | None = None
    right: str | None = None
    framing: FrameFields | None = None


class SidesAsk(BaseModel):
    """Which sides are framed; none named: all that have a picture."""
    only: list[Literal["front", "left", "back", "right"]] = []


class SidesQueued(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    job_id: str


async def _prop(svc, pid: str, vid: str) -> tuple[Any, Any]:
    ws, _, _ = svc.require_project()
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "prop":
        raise HTTPException(422, "only a prop has side pictures")
    return p, v


@router.put(BASE, response_model=Profile)
async def sides_put(svc: Svc, pid: str, vid: str, body: SidesPatch):
    ws, cat, _ = svc.require_project()
    await _prop(svc, pid, vid)
    named = [k for k in ("front", "left", "back", "right") if k in body.model_fields_set]
    for k in named:
        if aid := getattr(body, k):
            rec = await asyncio.to_thread(cat.get, aid)
            if rec is None or rec.trashed_at is not None or rec.kind != "image":
                raise HTTPException(422, f"the {k} must be a picture in the Bin")

    def change(s: PropSides) -> PropSides:
        now = s.pictures()
        upd: dict[str, Any] = {k: (now[k] if k in now and now[k].asset_id == aid else SidePicture(asset_id=aid)) if (aid := getattr(body, k)) else None for k in named}
        return s.model_copy(update=upd | ({"framing": body.framing} if body.framing is not None else {}))
    p = await asyncio.to_thread(StoryStore(ws).change_sides, pid, vid, change)
    _changed(svc, p)
    return p.model_dump()


@router.post(BASE + "/frame", response_model=SidesQueued)
async def sides_frame(svc: Svc, pid: str, vid: str, body: SidesAsk):
    """The pictures cut out and framed alike with the settings the prop keeps — each from the picture it first was, so framing again with
    other values never frames a framed one."""
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p, v = await _prop(svc, pid, vid)
    s = sides.of(v)
    now = {k: x for k, x in s.pictures().items() if not body.only or k in body.only}
    if not now:
        raise HTTPException(422, "pick a picture for a side first")
    try:
        recipe = {"kind": "frame_sides", "sides": {k: x.from_asset_id or x.asset_id for k, x in now.items()}, **s.framing.model_dump()}
        origin = JobOrigin(suite="story", surface=sides.FRAME_SURFACE, ref=p.id, payload={"version": v.id, "from": {k: x.asset_id for k, x in now.items()}})
        job = svc.queue.submit(recipe, origin=origin)[0]
    except ValueError as e:
        raise HTTPException(422, str(e))
    if job.status == "failed":
        raise HTTPException(422, job.error or "the job was refused")
    await svc.queue.flush()
    return {"job_id": job.id}
