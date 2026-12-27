"""proto04_world D277, D279: a place all round — its settings and pictures kept on the version, its painting, depth and lens jobs, the picture
turned (no GPU) and the surface stood as a piece of the place. No route starts another's job (D269)."""
from __future__ import annotations

import asyncio
import secrets
from typing import Any, Literal

import numpy as np
from fastapi import APIRouter, HTTPException
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .. import panorama
from ..fsio import new_id
from ..panorama import PanoStand, PlacePano
from ..recipes import PanoDepth, PanoRun
from ..story import Profile, StoryStore, compose_sheet
from .deps import Svc
from .story import _changed, _place

router = APIRouter(tags=["story"])
BASE = "/story/profiles/{pid}/versions/{vid}/panorama"


class PanoPatch(BaseModel):
    """What the author changed: only what is named is written (an id sent as null is cleared), so a landing between two edits stays."""
    photo_asset_id: str | None = None
    picture_asset_id: str | None = None
    sky_asset_id: str | None = None
    words: PanoRun | None = None
    around: PanoRun | None = None
    seam: PanoRun | None = None
    sky: PanoRun | None = None
    depth: PanoDepth | None = None
    stand: PanoStand | None = None


class PanoAsk(BaseModel):
    step: Literal["words", "around", "seam", "sky", "depth", "lens"]


class PanoQueued(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    job_id: str
    step: str


class PanoTurn(BaseModel):
    heading_deg: float = Field(ge=-180.0, le=180.0)               # what comes to the picture's middle


def _open(v: Any, name: str) -> None:
    if v.state != "open":
        raise HTTPException(423, f"{name} {v.id} is final — make a new version to change it")


async def _picture(svc, asset_id: str | None, what: str) -> Any:
    rec = await asyncio.to_thread(svc.catalogue.get, asset_id) if asset_id else None
    if rec is None or rec.trashed_at is not None or rec.kind != "image":
        raise HTTPException(422, f"pick {what} first: a picture in the Bin")
    return rec


def _two_to_one(rec: Any) -> None:
    if rec.w and rec.h and abs(rec.w / rec.h - 2) > 0.06:
        raise HTTPException(422, f"a picture all round is twice as wide as it is high (this one is {rec.w}×{rec.h}): make one, or pick another")


class Horizon(BaseModel):
    """Where a picture's horizon is, from its top (0) to its bottom (1); null where none is found."""
    horizon: float | None


@router.get("/story/skies/{asset_id}/horizon", response_model=Horizon)
async def sky_horizon(svc: Svc, asset_id: str):
    """D281: read from the picture's lightness, no model and no job — the value a wide sky is put on with."""
    rec = await _picture(svc, asset_id, "the sky's picture")

    def read() -> float | None:
        with Image.open(svc.catalogue.abs_path(rec)) as im:
            return panorama.horizon_of(im)
    return Horizon(horizon=await asyncio.to_thread(read))


@router.put(BASE, response_model=Profile)
async def panorama_put(svc: Svc, pid: str, vid: str, body: PanoPatch):
    ws, _, _ = svc.require_project()
    p, v = await _place(svc, pid, vid)
    _open(v, p.name)
    named = body.model_fields_set
    if body.photo_asset_id:
        await _picture(svc, body.photo_asset_id, "a photograph")
    if body.picture_asset_id:
        _two_to_one(await _picture(svc, body.picture_asset_id, "a picture all round"))
    if body.sky_asset_id:
        await _picture(svc, body.sky_asset_id, "a picture for the sky")
    upd: dict[str, Any] = {k: getattr(body, k) for k in named if getattr(body, k) is not None or k.endswith("_asset_id")}

    def change(pano: PlacePano) -> PlacePano:
        out = pano.model_copy(update=upd)
        if "photo_asset_id" in upd and upd["photo_asset_id"] != pano.photo_asset_id:   # another photograph: the last one's lens says nothing of it
            out = out.model_copy(update={"around": out.around.model_copy(update={"lens_deg": None})})
        return out
    try:
        p = await asyncio.to_thread(StoryStore(ws).change_pano, pid, vid, change)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.post(BASE + "/run", response_model=PanoQueued)
async def panorama_run(svc: Svc, pid: str, vid: str, body: PanoAsk):
    """One step's job with the settings the place keeps for it."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p, v = await _place(svc, pid, vid)
    _open(v, p.name)
    pano, step, variant = panorama.of(v), body.step, svc.app.settings.variant
    try:
        if step in ("depth", "lens"):
            src = pano.picture_asset_id if step == "depth" else pano.photo_asset_id
            rec = await _picture(svc, src, "a picture all round" if step == "depth" else "a photograph")
            if step == "depth":
                _two_to_one(rec)
                recipe: dict[str, Any] = {"kind": "image_to_set", "asset_id": src, "pano": pano.depth.model_dump(), "relief": pano.depth.relief, "decimation": min(4, pano.depth.decimation)}
            else:
                recipe = {"kind": "image_to_set", "asset_id": src, "relief": "sheet", "decimation": 4}
            origin = panorama.origin(panorama.PANO_DEPTH_SURFACE if step == "depth" else panorama.PANO_LENS_SURFACE, p.id, v.id, **{"from": src})
        else:
            src = {"words": None, "sky": None, "around": pano.photo_asset_id, "seam": pano.picture_asset_id}[step]
            if src is not None or step in ("around", "seam"):
                rec = await _picture(svc, src, "a photograph" if step == "around" else "a picture all round")
                if step == "seam":
                    _two_to_one(rec)
            run: PanoRun = getattr(pano, step)
            if step == "sky" and not run.prompt_text.strip():              # D281: the place's own words would draw the place
                raise HTTPException(422, "write what the sky is like first")
            _, gid, made = await asyncio.to_thread(StoryStore(ws).ensure_candidates, pid, v.id, groups)
            if made:
                svc.group_changed([gid, groups.parent.get(("group", gid), "root")])
            recipe = panorama.recipe_of(run, step, src, compose_sheet(v, name=p.name, cls=p.cls), run.seed or secrets.randbelow(2**31 - 2) + 1, variant)
            origin = panorama.origin(panorama.PANO_SURFACE, p.id, v.id, step=step, group_id=gid, **({"from": src} if src else {}))
        job = svc.queue.submit(recipe, origin=origin)[0]
    except ValueError as e:                                        # a pydantic refusal says its sentence, not its machinery
        errs = getattr(e, "errors", None)
        raise HTTPException(422, "; ".join(str(x.get("msg", "")).removeprefix("Value error, ") for x in errs()) if callable(errs) else str(e))
    if job.status == "failed":
        raise HTTPException(422, job.error or "the job was refused")
    await svc.queue.flush()
    return {"job_id": job.id, "step": step}


@router.post(BASE + "/turn", response_model=Profile)
async def panorama_turn(svc: Svc, pid: str, vid: str, body: PanoTurn):
    """The panorama turned so that `heading_deg` comes to its middle: a new picture beside it, the place's now. No GPU."""
    ws, cat, _ = svc.require_project()
    groups = svc.require_groups()
    p, v = await _place(svc, pid, vid)
    _open(v, p.name)
    rec = await _picture(svc, panorama.of(v).picture_asset_id, "a picture all round")
    if round(body.heading_deg / 360 * (rec.w or 0)) == 0:
        raise HTTPException(422, "that is its middle already")
    _, gid, _ = await asyncio.to_thread(StoryStore(ws).ensure_candidates, pid, v.id, groups)

    def work() -> Any:
        with Image.open(cat.abs_path(rec)) as im:
            out = panorama.turned(np.asarray(im.convert("RGB")), body.heading_deg)
        path = ws.temp_dir / "panorama" / f"{new_id('turn')}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.ascontiguousarray(out)).save(path, "PNG")
        new = cat.ingest_file(path, kind="image", move=True, suite="story", lineage_kind=panorama.LINEAGE, parents=[rec.id], prompt_text=rec.prompt_text,
                              params={"all_round": True, "turned_deg": round(body.heading_deg, 2), "closes": panorama.closes(out)}, origin=panorama.origin(panorama.PANO_SURFACE, p.id, v.id, step="turn"))
        new = cat.make_thumbs(new)
        groups.move([("asset", new.id)], gid)
        return new
    new = await asyncio.to_thread(work)
    svc.hub.broadcast("asset.created", new.model_dump())
    svc.group_changed([gid])
    p = await asyncio.to_thread(StoryStore(ws).change_pano, pid, vid, lambda x: x.model_copy(update={"picture_asset_id": new.id}))
    _changed(svc, p)
    return p.model_dump()


@router.post(BASE + "/stand", response_model=Profile)
async def panorama_stand(svc: Svc, pid: str, vid: str):
    """The surface stood in the place as one of its pieces, by the settings the place keeps (*Stand it*): laid again where its piece is, else
    added. A piece the author moved keeps nothing of the move — its place is the settings'."""
    ws, cat, _ = svc.require_project()
    p, v = await _place(svc, pid, vid)
    _open(v, p.name)
    pano = panorama.of(v)
    rec = await asyncio.to_thread(cat.get, pano.relief_asset_id) if pano.relief_asset_id else None
    if rec is None or rec.trashed_at is not None:
        raise HTTPException(422, "read the picture's depth first: there is no surface to stand")
    try:
        p = await asyncio.to_thread(StoryStore(ws).stand_pano, pid, vid, lambda old: panorama.piece(
            (rec.params or {}).get("relief") or {}, rec.id, pano.stand, old.id if old is not None else new_id("set"), old.name if old is not None else panorama.PIECE_NAME))
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()
