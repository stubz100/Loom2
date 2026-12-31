"""Stages (P13 / ST1, 16 §12): the 3D blocking documents — list, create (one camera, the project's size and fps), read, replace
(409 on a stale revision), delete. ST3: the passes a camera rendered become `stage-pass` assets on the stage's album page. Shots (ST4) join here."""
from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from typing import Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Response
from pydantic import BaseModel, Field

from ..animations import AnimationStore, AnimationTemplate, StaleAnimations
from ..bins import stage_home
from ..fsio import atomic_write_json, new_id, read_json_or, utc_now
from ..stages import encode_guide
from ..origin import JobOrigin
from ..recipes import STAGE_PASSES
from ..schemas import Deleted, StageList
from ..stages import Stage, StageStore, StaleStage
from .. import set_things, surface_paint
from ..surface_paint import SurfacePaint
from .deps import Svc

router = APIRouter(tags=["stages"])


class StageCreate(BaseModel):
    name: str = "Stage"


@router.get("/stages", response_model=StageList)
async def stages_list(svc: Svc, purpose: Literal["stage", "bench", "lineup", "animation", "keyframe", "all"] = "stage"):
    """The project's stages — D142: the stages proper by default; a Cast version's bench and the line-up only when asked for."""
    ws, _, _ = svc.require_project()
    return {"items": [s.model_dump() for s in await asyncio.to_thread(StageStore(ws).list) if purpose == "all" or s.purpose == purpose]}


class BenchOpen(BaseModel):
    profile_id: str
    version: str | None = None                    # None: the current version


class BenchOut(BaseModel):
    stage: Stage
    made: bool


@router.post("/stages/bench", response_model=BenchOut)
async def stage_bench(svc: Svc, body: BenchOpen):
    """D142: a Cast version's bench — Clay opened for it: the bench stage made once (a character's figure bound to the version; a prop's model
    at its height beside a 1.75 m figure) and kept, so the camera and light the author set stay."""
    from ..story import StoryStore
    ws, _, _ = svc.require_project()
    p = await asyncio.to_thread(StoryStore(ws).profile, body.profile_id)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(body.version)
    except KeyError as e:
        raise HTTPException(404, str(e))
    fmt = ws.load().format
    try:
        st, made = await asyncio.to_thread(StageStore(ws).bench, p, v.id, {"w": fmt.width, "h": fmt.height, "fps": fmt.fps})
    except ValueError as e:
        raise HTTPException(422, str(e))
    if made:
        svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return {"stage": st.model_dump(), "made": made}


@router.post("/stages", response_model=Stage)
async def stage_create(svc: Svc, body: StageCreate):
    ws, _, _ = svc.require_project()
    rec = ws.load()
    fmt = rec.format
    st = await asyncio.to_thread(StageStore(ws).create, body.name, {"w": fmt.width, "h": fmt.height, "fps": fmt.fps}, rec.scene_seconds)   # C3 (Q4)
    svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return st.model_dump()


class LineupItem(BaseModel):
    """One thing in the line-up: a Cast version (a character or a prop; its current version when none is named) or an idea (its variant in
    focus, else the one named)."""
    profile_id: str | None = None
    version: str | None = None
    idea_id: str | None = None
    variant_id: str | None = None


class LineupBody(BaseModel):
    items: list[LineupItem] = Field(..., min_length=1, max_length=12)


@router.post("/stages/lineup", response_model=Stage)
async def stage_lineup(svc: Svc, body: LineupBody):
    """CW5 (02 §7): the line-up — Cast's characters and props, and ideas with clay, side by side at their sizes before 0.5 m marks; Clay
    opens on it (D142). A Cast version stands bound (its body and shell, or its model at its height, follow Cast); an idea's figure is its
    variant's clay (free). An idea without clay, a prop without a model, and a place are left out (and named)."""
    from ..ideas import IdeaStore, focus_variant
    from ..story import StoryStore
    ws, _, _ = svc.require_project()
    stories, ideas = StoryStore(ws), IdeaStore(ws)

    def plan() -> tuple[list[dict[str, Any]], list[str]]:
        out: list[dict[str, Any]] = []
        skipped: list[str] = []
        for it in body.items:
            if it.profile_id:
                p = stories.profile(it.profile_id)
                if p is None:
                    raise KeyError(it.profile_id)
                v = p.version(it.version)
                if p.cls == "character":
                    out.append({"kind": "figure", "name": p.name, "profile_id": p.id, "version": v.id, "body": v.body, "shell": v.shell_asset_id})
                elif p.cls == "prop" and v.model_asset_id:
                    out.append({"kind": "mesh", "name": p.name, "profile_id": p.id, "version": v.id, "asset_id": v.model_asset_id, "height_m": v.height_m})
                else:
                    skipped.append(p.name)
            elif it.idea_id:
                i = ideas.get(it.idea_id)
                if i is None:
                    raise KeyError(it.idea_id)
                var = i.variant(it.variant_id) if it.variant_id else focus_variant(i)
                clay = var.clay if var else None
                if i.cls == "character" and clay is not None and clay.body is not None:
                    out.append({"kind": "figure", "name": i.name, "body": clay.body, "shell": clay.shell_asset_id})
                elif i.cls == "prop" and clay is not None and clay.model_asset_id:      # CW3: an idea's prop (Prototype ▸ on a mesh)
                    out.append({"kind": "mesh", "name": i.name, "asset_id": clay.model_asset_id, "height_m": clay.height_m})
                else:
                    skipped.append(i.name)
        return out, skipped

    try:
        entries, skipped = await asyncio.to_thread(plan)
    except KeyError as e:
        raise HTTPException(404, f"no profile, version, idea or variant {e.args[0]!r}")
    if not entries:
        raise HTTPException(422, "nothing to line up: " + ", ".join(skipped) + " — a character needs its clay (Make the clay ▶), a prop its 3D model")
    fmt = ws.load().format
    st = await asyncio.to_thread(StageStore(ws).lineup, entries, {"w": fmt.width, "h": fmt.height, "fps": fmt.fps})
    svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return st.model_dump()


POSES_SCHEMA_VERSION = 1


class PoseLibrary(BaseModel):
    """ST2: the project's saved poses — name → {preset?, joints {joint: [x, y, z] degrees}} — kept as `stages/poses.json`. V28: a
    `schema_version` like every record, and a `revision` the client sends back (409 when the library changed meanwhile — a second
    window's save is not lost under the first's)."""
    schema_version: int = POSES_SCHEMA_VERSION
    revision: int = 0
    poses: dict[str, dict] = {}


def _poses_read(p: Path) -> PoseLibrary:
    return PoseLibrary.model_validate(read_json_or(p, {"poses": {}}))


@router.get("/stages/poses", response_model=PoseLibrary)
async def poses_get(svc: Svc):
    ws, _, _ = svc.require_project()
    return (await asyncio.to_thread(_poses_read, ws.stages_dir / "poses.json")).model_dump()


@router.put("/stages/poses", response_model=PoseLibrary)
async def poses_put(svc: Svc, body: PoseLibrary):
    ws, _, _ = svc.require_project()
    for name, pose in body.poses.items():
        joints = pose.get("joints", {}) if isinstance(pose, dict) else None
        if not name.strip() or not isinstance(joints, dict) or any(not (isinstance(v, list) and len(v) == 3) for v in joints.values()):
            raise HTTPException(422, f"pose {name!r}: joints are {{name: [x, y, z]}} in degrees")
    p = ws.stages_dir / "poses.json"

    def write() -> PoseLibrary:
        cur = _poses_read(p)
        if body.revision != cur.revision:
            raise StaleStage(f"the poses are at revision {cur.revision}, the change is based on {body.revision} — reload them first")
        out = PoseLibrary(schema_version=POSES_SCHEMA_VERSION, revision=cur.revision + 1, poses=body.poses)
        atomic_write_json(p, out.model_dump())
        return out
    try:
        return (await asyncio.to_thread(write)).model_dump()
    except StaleStage as e:
        raise HTTPException(409, str(e))


class AnimationsOut(BaseModel):
    """U5 (G9): the project's animation templates (revision-guarded) and the author's library (every project's) — the motion library's
    *Mine*."""
    revision: int
    items: list[AnimationTemplate]
    library: list[AnimationTemplate]


class AnimationsPut(BaseModel):
    revision: int
    items: list[AnimationTemplate]


def _animations(svc) -> AnimationStore:
    ws, _, _ = svc.require_project()
    return AnimationStore(ws.stages_dir, svc.app.state_dir)


def _animations_out(store: AnimationStore) -> dict:
    b = store.book()
    return {"revision": b.revision, "items": [t.model_dump() for t in b.items], "library": [t.model_dump() for t in store.library()]}


@router.get("/stages/animations", response_model=AnimationsOut)
async def animations_get(svc: Svc):
    return await asyncio.to_thread(_animations_out, _animations(svc))


@router.put("/stages/animations", response_model=AnimationsOut)
async def animations_put(svc: Svc, body: AnimationsPut):
    """U5 (G9): *Save as animation…* (a template added), renamed or removed — the whole list, on the revision read."""
    store = _animations(svc)
    try:
        await asyncio.to_thread(store.put, body.revision, body.items)
    except StaleAnimations as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    return await asyncio.to_thread(_animations_out, store)


@router.post("/stages/animations/{aid}/library", response_model=AnimationsOut)
async def animations_to_library(svc: Svc, aid: str):
    """U5 (G9, Q4): *Save to my library* — the template becomes the author's in every project."""
    store = _animations(svc)
    try:
        await asyncio.to_thread(store.to_library, aid)
    except KeyError:
        raise HTTPException(404, "animation not found")
    return await asyncio.to_thread(_animations_out, store)


@router.delete("/stages/animations/library/{aid}", response_model=AnimationsOut)
async def animations_library_remove(svc: Svc, aid: str):
    store = _animations(svc)
    try:
        await asyncio.to_thread(store.from_library_remove, aid)
    except KeyError:
        raise HTTPException(404, "animation not in the library")
    return await asyncio.to_thread(_animations_out, store)


@router.put("/stages/animations/library/{aid}", response_model=AnimationsOut)
async def animations_library_put(svc: Svc, aid: str, body: AnimationTemplate):
    """D182 (C2b): a library animation written over — *Save* on the animation bench, a rename."""
    store = _animations(svc)
    if body.id != aid:
        raise HTTPException(422, "the animation's id is the path's")
    try:
        await asyncio.to_thread(store.library_put, body)
    except KeyError:
        raise HTTPException(404, "animation not in the library")
    except ValueError as e:
        raise HTTPException(422, str(e))
    return await asyncio.to_thread(_animations_out, store)


class AnimationThumb(BaseModel):
    blob: str = Field(..., pattern=r"^[0-9a-f]{64}$")   # the sha256 of a PNG uploaded with PUT /blobs/{sha} (review K91: nothing else names a file)


@router.post("/stages/animations/{aid}/thumbnail", response_model=AnimationsOut)
async def animations_thumbnail(svc: Svc, aid: str, body: AnimationThumb):
    """D182 (C2b): the animation's tile picture — its first frame on the mannequin, rendered by the client on the animation bench and
    uploaded as a blob; it becomes an image asset of the project and the animation's `thumb_asset_id` (the project's or the library's)."""
    ws, cat, _ = svc.require_project()
    store = _animations(svc)
    p = ws.temp_dir / "blobs" / body.blob
    if not p.is_file():
        raise HTTPException(422, f"blob {body.blob[:12]}… was not uploaded (PUT /blobs/{{sha}} first)")
    rec = await asyncio.to_thread(cat.ingest_file, p, kind="image", move=False, suite="stage", lineage_kind="animation-thumb", parents=[],
                                  origin=JobOrigin(suite="stage", surface="animation", ref=aid, payload=None), params={"view": "animation", "animation_id": aid})
    try:
        await asyncio.to_thread(store.set_thumb, aid, rec.id)
    except KeyError:
        raise HTTPException(404, "animation not found")
    return await asyncio.to_thread(_animations_out, store)


class AnimationBenchAsk(BaseModel):
    name: str = "Animation"
    frames: int = Field(120, ge=1, le=100_000)


@router.post("/stages/animation-bench", response_model=Stage)
async def stage_animation_bench(svc: Svc, body: AnimationBenchAsk):
    """D182 (C2b): the animation bench — the project's one stage of purpose `animation`, made again each time: a figure standing at the
    origin, one camera framing it, the range the animation's frames. The client puts the animation on the figure's track."""
    ws, _, _ = svc.require_project()
    fmt = ws.load().format
    st = await asyncio.to_thread(StageStore(ws).animation_bench, body.name, body.frames, {"w": fmt.width, "h": fmt.height, "fps": fmt.fps})
    return st.model_dump()


@router.get("/stages/{st_id}", response_model=Stage)
async def stage_get(svc: Svc, st_id: str):
    ws, _, _ = svc.require_project()
    st = await asyncio.to_thread(StageStore(ws).get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    out = st.model_dump()
    await _settle_paints(svc, out.get("objects"))
    return out


async def _settle_paints(svc: Any, objects: Any) -> None:
    """PW2c: a face still marked with a paint that is over reads (and saves) as what became of it."""
    if not isinstance(objects, list) or not any(isinstance(s, dict) and s.get("paint_job_id") for o in objects if isinstance(o, dict) for s in (o.get("surfaces") or {}).values()):
        return
    _, catalogue, _ = svc.require_project()
    live = svc.queue.job_live if svc.queue is not None else (lambda _id: False)
    await asyncio.to_thread(surface_paint.settle, objects, catalogue, live)


@router.put("/stages/{st_id}", response_model=Stage)
async def stage_put(svc: Svc, st_id: str, body: dict):
    ws, _, _ = svc.require_project()
    await _settle_paints(svc, body.get("objects"))
    try:
        st = await asyncio.to_thread(StageStore(ws).put, st_id, body)
    except KeyError:
        raise HTTPException(404, "stage not found")
    except StaleStage as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return st.model_dump()


class PassesUpload(BaseModel):
    """ST3 (16 §7): the passes the client rendered for one camera — each a PNG already put through `PUT /blobs/{sha}` — with the COCO-18
    keypoints behind the pose pass and the mask pass's colour legend."""
    camera_id: str
    revision: int                                 # the document revision the passes were rendered from (staleness is judged against it)
    size: dict[str, int]                          # {w, h} they were rendered at
    passes: dict[str, str]                        # pass name → blob sha256
    keypoints: list[Any] = []                     # per figure: 18 × [x, y, visible] in `size` pixels
    legend: dict[str, Any] = {}                   # mask colour → object id / name


class ImageSetBody(BaseModel):
    """SC3 (D120): a set from a Catalogue image — MoGe's relief of the picture, the picture's camera beside it."""
    asset_id: str
    lens_deg: float | None = Field(None, ge=20, le=150, description="the picture's horizontal field of view in degrees when known; None = MoGe's own reading")
    relief: Literal["cut", "sheet"] | None = Field(None, description="cut at depth jumps or one sheet; None = cut, or the rebuilt set's own")
    replace_set_id: str | None = Field(None, description="SC3b: rebuild this picture set in place (a corrected lens) instead of adding one")
    decimation: int | None = Field(None, ge=1, le=4, description="RS9 (A18): the point map's vertex stride; None = the fit's default, or the rebuilt set's own")


class ImageSetQueued(BaseModel):
    job_id: str


IMAGE_SET_SURFACE = "image_set"


@router.post("/stages/{st_id}/image-set", response_model=ImageSetQueued)
async def stage_image_set(svc: Svc, st_id: str, body: ImageSetBody):
    """SC3 (D120): queue the image → set job for this stage; when it finishes the stage gets the relief as a locked set standing on its
    floor and the picture's camera (active) — `stage.updated` says so. 422 when the asset is not a Catalogue image."""
    ws, catalogue, _ = svc.require_project()
    st = await asyncio.to_thread(StageStore(ws).get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    a = catalogue.get(body.asset_id)
    if a is None or a.kind != "image":
        raise HTTPException(422, "a set is made from a Catalogue image")
    relief, decimation = body.relief or "cut", body.decimation
    if body.replace_set_id:                                                       # SC3b: a rebuild — the set must be a picture set of this stage
        obj = next((o for o in st.objects if o.id == body.replace_set_id), None)
        if obj is None or obj.kind != "set" or obj.preset != "image":
            raise HTTPException(422, f"{body.replace_set_id} is not a picture set of this stage")
        old = catalogue.get(obj.asset_id) if obj.asset_id else None
        relief = body.relief or ((old.params.get("recipe") or {}).get("relief") if old else None) or "cut"
        decimation = body.decimation or ((old.params.get("recipe") or {}).get("decimation") if old else None) or decimation
    try:
        jobs = svc.queue.submit({"kind": "image_to_set", "asset_id": body.asset_id, "lens_deg": body.lens_deg, "relief": relief, "stage_id": st_id,
                                 "replace_set_id": body.replace_set_id, **({"decimation": decimation} if decimation else {})},
                                origin=JobOrigin(suite="stage", surface=IMAGE_SET_SURFACE, ref=st_id, payload={"asset_id": body.asset_id}))
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    return {"job_id": jobs[0].id}


# ---- D123 (SC3c-2): the things of a picture set, picked on its picture ------------------------------------------------------------
class ThingPoint(BaseModel):
    x: int
    y: int
    label: int = Field(1, ge=0, le=1, description="1 = on the thing, 0 = not it")


class ThingFindBody(BaseModel):
    points: list[ThingPoint] = Field(min_length=1, max_length=32)
    threshold: float | None = Field(None, ge=0.0, le=1.0, description="RS9 (A23): how sure SAM 3 must be of what it finds — lower takes more, higher less (the segment's `threshold`); none: its default.")


class ThingFound(BaseModel):
    job_id: str
    document_id: str


class ThingKeepBody(BaseModel):
    name: str = ""
    points: list[ThingPoint] = Field(default_factory=list, max_length=32)


class ThingPatch(BaseModel):
    name: str


def _things_error(e: Exception) -> HTTPException:
    return HTTPException(404, f"not found: {e}") if isinstance(e, KeyError) else HTTPException(422, str(e))


@router.post("/stages/{st_id}/sets/{set_id}/things/find", response_model=ThingFound)
async def stage_thing_find(svc: Svc, st_id: str, set_id: str, body: ThingFindBody):
    """D123: SAM 3's point prompts on the set's own document (made from its picture the first time); the mask lands as that document's
    selection, which the client reads (`GET /documents/{id}/selection`) and draws on the picture. 404 / 422 as the stage, set and points are."""
    ws, catalogue, q = svc.require_project()
    store = StageStore(ws)
    try:
        od = await asyncio.to_thread(set_things.ensure_document, store, svc.require_documents(), catalogue, st_id, set_id)
        points = set_things.check_points([p.model_dump() for p in body.points], od.doc.w, od.doc.h)
        jobs = q.submit({"kind": "segment", "mode": "points", "points": points, "op": "replace", "document_id": od.doc.id,
                         **({"threshold": body.threshold} if body.threshold is not None else {})},
                        origin=JobOrigin(suite="stage", surface=set_things.FIND_SURFACE, ref=st_id, payload={"set_id": set_id}))
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    return {"job_id": jobs[0].id, "document_id": od.doc.id}


@router.post("/stages/{st_id}/sets/{set_id}/things", response_model=Stage)
async def stage_thing_keep(svc: Svc, st_id: str, set_id: str, body: ThingKeepBody):
    """D123: the mask the last find left, kept as a thing of the set (a `mask` asset, lineage `set-thing` ← the picture)."""
    ws, catalogue, _ = svc.require_project()
    try:
        st, _, rec = await asyncio.to_thread(set_things.keep_thing, StageStore(ws), svc.require_documents(), catalogue, st_id, set_id, body.name,
                                             [p.model_dump() for p in body.points])
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    svc.hub.broadcast("asset.created", rec.model_dump())
    svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return st.model_dump()


class ThingModelJob(BaseModel):
    thing_id: str
    cutout_id: str


class ThingsMade(BaseModel):
    clean_job_id: str
    models: list[ThingModelJob]
    shadows: float = 0.0                           # D124: the share of the picture the things' shadows add to the clean


@router.get("/stages/{st_id}/sets/{set_id}/things/shadows")
async def stage_things_shadows(svc: Svc, st_id: str, set_id: str):
    """D124: the shadows *Make the things* would clean with the things not yet made — raw grey bytes at the picture's size (w·h, 255 a
    shadow), what the things sheet draws before the Make. All zero when every thing is made."""
    ws, catalogue, _ = svc.require_project()
    try:
        m = await asyncio.to_thread(set_things.things_shadows, StageStore(ws), svc.require_documents(), catalogue, st_id, set_id)
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    return Response(content=np.where(m, 255, 0).astype(np.uint8).tobytes(), media_type="application/octet-stream",
                    headers={"X-Loom-Width": str(m.shape[1]), "X-Loom-Height": str(m.shape[0]), "Cache-Control": "no-store"})


@router.post("/stages/{st_id}/sets/{set_id}/things/make", response_model=ThingsMade)
async def stage_things_make(svc: Svc, st_id: str, set_id: str):
    """D123 (SC3c-3): the things not yet made — the plate cleaned under them all and (D124) their shadows (a Fill on the set's document); when it lands, the relief is
    rebuilt from the clean plate at the set's lens and then a Pixal3D model is queued for each one's cut-out (stood on the relief at its
    footprint when it lands) — the rebuild first, so the clean set shows within a minute or two and the models follow. The jobs take their
    turns through the queue (D97). 422 with the reason: nothing to make, Pixal3D not in the variant. Review K51: 409 while a Make of the set
    is under way (its clean, rebuild or a model queued, staged or running — a double click, a Make after a reload)."""
    ws, catalogue, q = svc.require_project()
    try:
        _, obj = await asyncio.to_thread(StageStore(ws).picture_set, st_id, set_id)
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    if not any(not t.mesh_asset_id for t in obj.things):                         # nothing to make says so before a Make under way does
        raise HTTPException(422, "every thing is made — pick a thing on the picture first")
    key = (str(ws.path), st_id, set_id)
    if key in _MAKING or set_things.make_live(q, st_id, set_id):
        raise HTTPException(409, "the things are being made — wait for them, or cancel their jobs in the Dock")
    _MAKING.add(key)                                                              # from the check to the submit (the prep runs off the loop)
    try:
        return await _things_make(svc, ws, catalogue, q, st_id, set_id)
    finally:
        _MAKING.discard(key)


_MAKING: set[tuple[str, str, str]] = set()        # review K51: the Makes between their check and their submit (on the loop)


async def _things_make(svc: Svc, ws: Any, catalogue: Any, q: Any, st_id: str, set_id: str) -> dict:
    try:
        prep = await asyncio.to_thread(set_things.prepare_make, StageStore(ws), svc.require_documents(), catalogue, st_id, set_id, svc.app.settings.variant)
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    for _, rec in prep["cutouts"]:
        svc.hub.broadcast("asset.created", rec.model_dump())

    def origin(surface: str, extra: dict | None = None) -> JobOrigin:
        return JobOrigin(suite="stage", surface=surface, ref=st_id, payload={"set_id": set_id, **(extra or {})})
    models = [{"thing_id": tid, "cutout_id": rec.id} for tid, rec in prep["cutouts"]]
    try:
        clean = q.submit({"kind": "inpaint", "mode": "fill", "document_id": prep["document_id"], "prompt_text": set_things.CLEAN_PROMPT, "feather": 8},
                         origin=origin(set_things.CLEAN_SURFACE, {"cutouts": models}))[0]
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    await q.flush()                                                               # D64: on disk before the reply (a reload sees the Make, K51)
    return {"clean_job_id": clean.id, "models": models, "shadows": prep["shadows"]}


@router.patch("/stages/{st_id}/sets/{set_id}/things/{thing_id}", response_model=Stage)
async def stage_thing_rename(svc: Svc, st_id: str, set_id: str, thing_id: str, body: ThingPatch):
    ws, _, _ = svc.require_project()
    try:
        st = await asyncio.to_thread(set_things.rename_thing, StageStore(ws), st_id, set_id, thing_id, body.name)
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return st.model_dump()


@router.delete("/stages/{st_id}/sets/{set_id}/things/{thing_id}", response_model=Stage)
async def stage_thing_remove(svc: Svc, st_id: str, set_id: str, thing_id: str):
    """The thing leaves the list; its mask stays in the Catalogue and a prop made of it stays on the stage."""
    ws, _, _ = svc.require_project()
    try:
        st = await asyncio.to_thread(set_things.remove_thing, StageStore(ws), st_id, set_id, thing_id)
    except (KeyError, ValueError) as e:
        raise _things_error(e) from e
    svc.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
    return st.model_dump()


class SurfaceBakeFace(BaseModel):
    face: Literal["all", "top", "bottom", "front", "back", "left", "right"]   # D283: a 3D model's is 'all', a ground's its top
    image: str                                     # the face straight on with the picture cast on it (a blob's sha256, PNG)
    texel_m: float = Field(gt=0.0, le=1.0)


class SurfaceBake(BaseModel):
    object_id: str
    source_asset_id: str                           # the picture cast
    faces: list[SurfaceBakeFace] = Field(min_length=1, max_length=6)


class SurfaceBaked(BaseModel):
    faces: dict[str, str]                          # face → the baked picture's asset id


@router.post("/stages/{st_id}/surface-bake", response_model=SurfaceBaked)
async def stage_surface_bake(svc: Svc, st_id: str, body: SurfaceBake):
    """PW2b (D273), D283: a picture cast from a camera onto a block's faces, a ground or a 3D model, baked in the browser (stage/shapeBake.ts)
    — each face's picture becomes a Bin image (lineage `surface-bake` ← the picture cast) in the stage's home; the client then writes the block's
    projected surfaces with its scene (one writer of the document). Nothing on the GPU."""
    from .finals import _blob
    ws, catalogue, _ = svc.require_project()
    groups = svc.require_groups()
    st = await asyncio.to_thread(StageStore(ws).get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    o = next((x for x in st.objects if x.id == body.object_id), None)
    if o is None or o.kind not in ("prop", "mesh"):
        raise HTTPException(422, f"{body.object_id!r} is not a block, a ground or a 3D model of the stage: a picture is cast onto those")
    takes = {"all"} if o.kind == "mesh" else {"top"} if o.ground is not None else {"top", "bottom", "front", "back", "left", "right"}
    if wrong := sorted({f.face for f in body.faces} - takes):
        raise HTTPException(422, f"{o.name} has no face {', '.join(wrong)} (it has {', '.join(sorted(takes))})")
    if catalogue.get(body.source_asset_id) is None:
        raise HTTPException(422, f"{body.source_asset_id!r} is not in the Bin")
    files = [(f, _blob(ws, f.image)) for f in body.faces]
    home = await asyncio.to_thread(stage_home, groups, ws, st)
    origin = JobOrigin(suite="stage", surface="surface_bake", ref=st.id, payload={"object_id": o.id})
    out: dict[str, str] = {}
    for f, path in files:
        rec = await asyncio.to_thread(catalogue.ingest_file, path, kind="image", move=False, suite="stage", lineage_kind="surface-bake", parents=[body.source_asset_id],
                                      origin=origin, params={"stage_id": st.id, "object_id": o.id, "face": f.face, "texel_m": f.texel_m}, prompt_text=f"{o.name} · {f.face}")
        rec = await asyncio.to_thread(catalogue.make_thumbs, rec)
        svc.hub.broadcast("asset.created", rec.model_dump())
        out[f.face] = rec.id
    await asyncio.to_thread(groups.move, [("asset", a) for a in out.values()], home.id)
    return SurfaceBaked(faces=out)


class SurfacePaintFace(BaseModel):
    face: Literal["top", "bottom", "front", "back", "left", "right"]
    image: str                                     # the face straight on, clear where it is to be painted (a blob's sha256, PNG with alpha)
    words: str = Field(min_length=1, max_length=1000)
    texel_m: float = Field(gt=0.0, le=1.0)


class SurfacePaintBody(BaseModel):
    object_id: str
    faces: list[SurfacePaintFace] = Field(min_length=1, max_length=6)
    paint: SurfacePaint = Field(default_factory=SurfacePaint)


class SurfacePaintQueued(BaseModel):
    jobs: dict[str, str]                           # face → its job


@router.post("/stages/{st_id}/surface-paint", response_model=SurfacePaintQueued)
async def stage_surface_paint(svc: Svc, st_id: str, body: SurfacePaintBody):
    """PW2c (D273): *Paint ▶* — each face painted from its words by Fill, one job a face, every setting the form's. The client marks each
    face with its job (`Surface.paint_job_id`); the marker becomes the picture when it lands (surface_paint.settle)."""
    from .finals import _blob
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    svc.require_documents()
    ws, _, _ = svc.require_project()
    st = await asyncio.to_thread(StageStore(ws).get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    o = next((x for x in st.objects if x.id == body.object_id), None)
    if o is None or o.kind != "prop":
        raise HTTPException(422, f"{body.object_id!r} is not a block of the stage (a block's faces are painted; a set's are filled in World)")
    busy = [f.face for f in body.faces if (s := o.surfaces.get(f.face)) is not None and svc.queue.job_live(s.paint_job_id)]
    if busy:
        raise HTTPException(409, f"{', '.join(busy)}: being painted already — wait for it, or stop its job")
    try:
        jobs = await surface_paint.queue(svc.queue, st, o, [(f.face, _blob(ws, f.image), f.words.strip(), f.texel_m) for f in body.faces], body.paint)
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return SurfacePaintQueued(jobs=jobs)


async def ingest_passes(svc: Any, ws: Any, catalogue: Any, groups: Any, st: Stage, body: PassesUpload, *, surface: str, extra: dict[str, Any] | None = None) -> tuple[dict[str, str], str]:
    """ST3: each uploaded pass made an asset (`stage-pass`, its params the stage, camera, revision, pass and size — `extra` added: a shot
    key's frame, D246), placed on the stage's album page (made on first use, D34). (pass name → asset id, the page)."""
    bad = [k for k in body.passes if k not in STAGE_PASSES]
    if bad or not body.passes:
        raise HTTPException(422, f"passes are {', '.join(STAGE_PASSES)}; got {sorted(body.passes) or 'none'}")
    files = {}
    for name, sha in body.passes.items():
        if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
            raise HTTPException(422, f"pass {name}: a blob id is a lowercase sha256")
        p = ws.temp_dir / "blobs" / sha
        if not p.is_file():
            raise HTTPException(422, f"pass {name}: blob {sha[:12]}… was not uploaded (PUT /blobs/{{sha}} first)")
        files[name] = p
    gid = st.group_id if st.group_id and st.group_id in groups.groups else None
    if gid is None:
        gid = (await asyncio.to_thread(lambda: groups.create(f"Stage · {st.name}", parent_id=stage_home(groups, ws, st).id))).id   # B3 (D159): in its shot's home
    origin = JobOrigin(suite="stage", surface=surface, ref=st.id, payload={"camera_id": body.camera_id})
    assets: dict[str, str] = {}
    for name, p in files.items():
        params = {**(extra or {}), "stage_id": st.id, "camera_id": body.camera_id, "revision": body.revision, "pass": name, "size": body.size}
        if name == "pose":
            params["keypoints"] = body.keypoints
        if name == "mask":
            params["legend"] = body.legend
        rec = await asyncio.to_thread(catalogue.ingest_file, p, kind="image", move=False, suite="stage", lineage_kind="stage-pass", origin=origin, params=params,
                                      prompt_text=f"{st.name} · {name} pass")
        rec = await asyncio.to_thread(catalogue.make_thumbs, rec)
        svc.hub.broadcast("asset.created", rec.model_dump())
        assets[name] = rec.id
    await asyncio.to_thread(groups.move, [("asset", a) for a in assets.values()], gid)
    return assets, gid


@router.post("/stages/{st_id}/passes", response_model=Stage)
async def stage_passes(svc: Svc, st_id: str, body: PassesUpload):
    """Each pass becomes an asset (`lineage_kind = stage-pass`, suite stage, `params {stage_id, camera_id, revision, pass, size}`, the
    keypoints on the pose pass, the legend on the mask pass) placed on the stage's album page (made on first use, D34); the document
    records them for the camera and comes back at its new revision."""
    ws, catalogue, _ = svc.require_project()
    groups = svc.require_groups()
    store = StageStore(ws)
    st = await asyncio.to_thread(store.get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    if not any(c.id == body.camera_id for c in st.cameras):
        raise HTTPException(422, f"camera {body.camera_id!r} is not in the stage")
    assets, gid = await ingest_passes(svc, ws, catalogue, groups, st, body, surface="passes")
    entry = {"camera_id": body.camera_id, "revision": body.revision, "size": body.size, "assets": assets, "keypoints": body.keypoints, "legend": body.legend,
             "rendered_at": utc_now()}
    st2 = await asyncio.to_thread(store.set_passes, st_id, entry, gid)
    svc.hub.broadcast("stage.updated", {"id": st2.id, "revision": st2.revision})
    return st2.model_dump()


class GuideUpload(BaseModel):
    """ST4 (16 §8): a pass rendered per frame of the range — each frame a PNG put through `PUT /blobs/{sha}`, in order — with the
    per-frame COCO-18 keypoints (for the rig's scoring)."""
    camera_id: str
    revision: int
    kind: str = "depth"                           # depth | pose
    fps: int = 24
    size: dict[str, int]
    range: dict[str, int]                         # {start, end} of the document's frames the sequence covers
    frames: list[str]                             # blob sha256 per frame
    keypoints: list[Any] = []                     # per frame: per figure 18 × [x, y, visible]


@router.post("/stages/{st_id}/guide", response_model=Stage)
async def stage_guide(svc: Svc, st_id: str, body: GuideUpload):
    """The frames become one video asset (h264 near-lossless, `kind = video`, suite stage, `lineage_kind = stage-pass`, `params {stage_id,
    camera_id, revision, pass: "<kind>-sequence", frames, fps, size, range, keypoints}`) on the stage's album page; the document records
    it under the camera's passes entry (`guides[kind]`) and comes back at its new revision."""
    ws, catalogue, _ = svc.require_project()
    groups = svc.require_groups()
    store = StageStore(ws)
    st = await asyncio.to_thread(store.get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    if not any(c.id == body.camera_id for c in st.cameras):
        raise HTTPException(422, f"camera {body.camera_id!r} is not in the stage")
    if body.kind not in ("depth", "pose"):
        raise HTTPException(422, "a guide is the depth or the pose sequence")
    if len(body.frames) < 2:
        raise HTTPException(422, "a sequence needs at least two frames")
    if body.fps < 1 or body.fps > 60:
        raise HTTPException(422, "fps is 1–60")
    paths = []
    for i, sha in enumerate(body.frames):
        if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
            raise HTTPException(422, f"frame {i}: a blob id is a lowercase sha256")
        p = ws.temp_dir / "blobs" / sha
        if not p.is_file():
            raise HTTPException(422, f"frame {i}: blob {sha[:12]}… was not uploaded (PUT /blobs/{{sha}} first)")
        paths.append(p)
    gid = st.group_id if st.group_id and st.group_id in groups.groups else None
    if gid is None:
        gid = (await asyncio.to_thread(lambda: groups.create(f"Stage · {st.name}", parent_id=stage_home(groups, ws, st).id))).id   # B3 (D159): in its shot's home
    out_dir = ws.stages_dir / st_id / "guides"
    out = out_dir / f"{body.camera_id}-{body.kind}-r{body.revision}-{new_id('g')[2:]}.mp4"   # review K91: a re-upload at the same revision is a file of its own
    await asyncio.to_thread(encode_guide, paths, out, body.fps)
    origin = JobOrigin(suite="stage", surface="guide", ref=st_id, payload={"camera_id": body.camera_id, "kind": body.kind})
    params = {"stage_id": st_id, "camera_id": body.camera_id, "revision": body.revision, "pass": f"{body.kind}-sequence", "frames": len(paths), "fps": body.fps,
              "size": body.size, "range": body.range, "keypoints": body.keypoints}
    rec = await asyncio.to_thread(catalogue.ingest_file, out, kind="video", in_place=True, suite="stage", lineage_kind="stage-pass", origin=origin, params=params,
                                  prompt_text=f"{st.name} · {body.kind} sequence", frames=len(paths), fps=float(body.fps), w=int(body.size.get("w", 0)) or None,
                                  h=int(body.size.get("h", 0)) or None)
    rec = await asyncio.to_thread(catalogue.make_thumbs, rec, paths[0])
    svc.hub.broadcast("asset.created", rec.model_dump())
    await asyncio.to_thread(groups.move, [("asset", rec.id)], gid)
    from ..shot_graph import stage_stamps
    guide = {"asset_id": rec.id, "frames": len(paths), "fps": body.fps, "size": body.size, "range": body.range, "revision": body.revision, "rendered_at": utc_now(),
             "stamps": stage_stamps(st, body.camera_id, every=True)}           # D250 (KY4c): the blocking it was rendered from, part by part
    st2 = await asyncio.to_thread(store.set_guide, st_id, body.camera_id, body.kind, guide, gid)
    svc.hub.broadcast("stage.updated", {"id": st2.id, "revision": st2.revision})
    return st2.model_dump()


class SketchKeysUpload(BaseModel):
    """D250 (KY4b): a sketch layer's keys drawn by the page through a camera — each key's frame and its picture (a PNG put through
    `PUT /blobs/{sha}`): the sketch pass with only this layer shown."""
    camera_id: str
    revision: int
    size: dict[str, int]
    layer: str = Field(pattern=r"^[A-Za-z0-9_]{1,40}$")
    frames: dict[int, str] = Field(min_length=1)                   # the key's frame → blob sha256


@router.post("/stages/{st_id}/sketch-keys", response_model=Stage)
async def stage_sketch_keys(svc: Svc, st_id: str, body: SketchKeysUpload):
    """D250 (KY4b): a sketch layer's keys as pictures through a camera — each becomes an asset (`stage-pass`, pass `sketch`, its layer and
    frame in its params) on the stage's album page, kept with the hash of the strokes it shows; a *Sketch keys* node reads them."""
    from ..stages import sketch_strokes
    ws, catalogue, _ = svc.require_project()
    groups = svc.require_groups()
    store = StageStore(ws)
    st = await asyncio.to_thread(store.get, st_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    if not any(c.id == body.camera_id for c in st.cameras):
        raise HTTPException(422, f"camera {body.camera_id!r} is not in the stage")
    if not any(x.id == body.layer for x in st.sketch):
        raise HTTPException(422, f"no sketch layer {body.layer!r} in the scene")
    renders: dict[int, dict[str, Any]] = {}
    gid = None
    for frame, sha in sorted(body.frames.items()):
        strokes = sketch_strokes(st, body.layer, int(frame))
        if strokes is None:
            raise HTTPException(422, f"the layer has no key at frame {frame}")
        up = PassesUpload(camera_id=body.camera_id, revision=body.revision, size=body.size, passes={"sketch": sha})
        assets, gid = await ingest_passes(svc, ws, catalogue, groups, st, up, surface="sketch-keys", extra={"layer": body.layer, "key_frame": int(frame)})
        renders[int(frame)] = {"asset_id": assets["sketch"], "strokes": strokes, "rendered_at": utc_now()}
    st2 = await asyncio.to_thread(store.set_sketch_keys, st_id, body.camera_id, body.layer, renders, gid)
    svc.hub.broadcast("stage.updated", {"id": st2.id, "revision": st2.revision})
    return st2.model_dump()


@router.delete("/stages/{st_id}", response_model=Deleted)
async def stage_delete(svc: Svc, st_id: str):
    """A stage deleted. RS0b (proto02 PG20): refused while a shot looks at it (any of its versions, a final one too) — the shot would keep a
    scene that is gone; the shot is deleted or given another scene first (RS3 makes the two one)."""
    ws, _, _ = svc.require_project()
    from ..story import StoryStore
    users = await asyncio.to_thread(lambda: sorted({s.name or s.id for s in StoryStore(ws).shots() if any(v.stage_id == st_id for v in s.versions)}))
    if users:
        raise HTTPException(409, f"the scene of {', '.join(users)} — delete the shot or give it another scene first")
    if not await asyncio.to_thread(StageStore(ws).delete, st_id):
        raise HTTPException(404, "stage not found")
    svc.hub.broadcast("stage.deleted", {"id": st_id})
    return {"deleted": st_id}
