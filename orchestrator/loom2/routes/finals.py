"""D111 (PS5): the final shot — make one from a finished Stage scene (its layers' passes uploaded as blobs), list, read, a pass frame, delete."""
from __future__ import annotations

import asyncio
import secrets
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse, Response
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from ..bins import home_now
from ..compositions import Composition, CompositionSnapshot, CompositionStore
from ..effectcraft import EffectCraftError
from ..engine.graphs import WIDEN_MAX
from ..finals import LAYER_PASSES, Final, FinalLayer, FinalStore, PerformSettings, PlateRun
from ..recipes import RenderSettings
from ..schemas import Deleted
from ..stages import StageStore
from .deps import Svc
from ..params import p

router = APIRouter(tags=["finals"])


async def _drop_made(svc: Any, cat: Any, ids: list[str]) -> None:
    """Review K89: an image a route made for a job the queue then refused (a 422) goes again — each refusal left one in the Bin."""
    def drop() -> None:
        cat.trash(ids)
        cat.purge(ids)
    await asyncio.to_thread(drop)
    for i in ids:
        svc.hub.broadcast("asset.deleted", {"id": i})


class FinalLayerIn(BaseModel):
    id: str
    kind: str
    name: str
    object_id: str | None = None
    method: str | None = None                      # None = the kind's default (finals.DEFAULT_METHOD)
    profile_id: str | None = None
    version: str | None = None
    passes: dict[str, list[str]]                   # pass name → the frames' blob ids (sha256), in order
    keypoints: list[Any] | None = None             # a figure's per-frame keypoints (Stage's COCO-18 for that figure)
    wholebody: list[Any] | None = None             # D163: per frame, a Detailed figure's hands and feet (passes.ts WholeBody, None without them)
    body: dict[str, Any] | None = None             # CS3: a figure's body as its guide was drawn
    body_hashes: list[str] = Field(default_factory=list)   # CS3: per frame, the hash of the body the guide was drawn with
    extras: list[dict[str, Any]] = Field(default_factory=list)   # D184 (C5): the plate's figures that are not exact — on it, in its passes, not layers


class FinalCreate(BaseModel):
    name: str = "Final"
    stage_id: str
    camera_id: str
    stage_revision: int
    range: dict[str, int]
    rate: int = 16
    size: dict[str, int]
    frames: int
    shot_id: str | None = None
    shot_version: str | None = None                # D125 (A1): the version it is made for; None: the shot's current one
    depth: dict[str, float] | None = None          # D167 (W43): the depth range Stage rendered every depth pass with ({near, far})
    layers: list[FinalLayerIn] = Field(default_factory=list)


class FinalList(BaseModel):
    items: list[Final]


def _blob(ws, sha: str):
    if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
        raise HTTPException(422, f"{sha[:16]}…: a blob id is a lowercase sha256")
    p = ws.temp_dir / "blobs" / sha
    if not p.is_file():
        raise HTTPException(422, f"blob {sha[:12]}… was not uploaded (PUT /blobs/{{sha}} first)")
    return p


def _reconcile(svc, store: FinalStore, f: Final) -> Final:
    """A layer at work whose last job failed or was cancelled is failed too (the job's error on it) — the queue cannot tell the final."""
    if svc.queue is None:
        return f
    for x in f.layers:
        if x.status in ("queued", "running") and x.job_ids:
            j = svc.queue.jobs.get(x.job_ids[-1])
            if j is not None and j.status in ("failed", "cancelled"):
                f = store.update_layer(f.id, x.id, status="failed", error=j.error or f"its job was {j.status}")
    return f


def _made(ws: Any, st: Any, body: FinalCreate) -> tuple[dict[str, Any], dict[str, dict[str, list[Path]]], dict[str, Any], dict[str, Any]]:
    """A final's record and its frames from Stage's renders (POST /finals, PO1b's rebuild): each layer's passes as blob files, its keypoints,
    the plate's method (a picture or built set's first, the client's otherwise), and what it read of the stage part by part (RC1)."""
    from ..finals import DEFAULT_METHOD, built_plate, picture_plate
    from ..shot_graph import stage_stamps
    passes = {x.id: {name: [_blob(ws, sha) for sha in shas] for name, shas in x.passes.items()} for x in body.layers}
    keypoints = {x.id: x.keypoints for x in body.layers if x.keypoints is not None}
    wholebody = {x.id: x.wholebody for x in body.layers if x.wholebody is not None}
    method = DEFAULT_METHOD | ({"plate": "picture"} if picture_plate(st) else {"plate": "set"} if built_plate(st) else {})   # CW7: a built set's plate is the set
    pick = {x.id: ("generated" if x.kind == "plate" and x.method == "generated" and x.extras                        # D184 (C5): figures on the plate — generated, built set or not
                   else method[x.kind] if x.kind == "plate" and method["plate"] in ("picture", "set") else x.method or method[x.kind]) for x in body.layers}   # CA3: the client's plate method, a picture or built set's first
    data = body.model_dump(exclude={"layers"}) | {"layers": [FinalLayer(id=x.id, kind=x.kind, name=x.name, object_id=x.object_id, method=pick[x.id],  # type: ignore[arg-type]
                                                                        profile_id=x.profile_id, version=x.version, body=x.body, body_hashes=x.body_hashes, extras=x.extras).model_dump() for x in body.layers]}
    data["stamps"] = stage_stamps(st, body.camera_id)                        # RC1: an edit marks only the layers it touches
    return data, passes, keypoints, wholebody


@router.post("/finals", response_model=Final)
async def final_create(svc: Svc, body: FinalCreate):
    """PS5a: a final from the scene's layers — the record and each layer's passes (Stage's renders at the shot's rate) on disk. SC3e: on a
    stage with a picture set the plate is that picture (method `picture`: Stage renders it through the relief), not a Klein still."""
    ws, _, _ = svc.require_project()
    st = await asyncio.to_thread(StageStore(ws).get, body.stage_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    if body.camera_id not in [c.id for c in st.cameras]:
        raise HTTPException(422, f"camera {body.camera_id} is not in the stage")
    for x in body.layers:
        if x.kind not in LAYER_PASSES:
            raise HTTPException(422, f"layer {x.id}: a layer is a plate, a figure, a prop, the shadows or a view layer")
    if body.shot_id:                                                       # D125 (A1): made for a Story shot — its open version takes the final's clips
        from ..story import StoryStore
        shot = await asyncio.to_thread(StoryStore(ws).shot, body.shot_id)
        if shot is None:
            raise HTTPException(422, f"shot {body.shot_id} not found")
        v = next((x for x in shot.versions if x.id == (body.shot_version or shot.current)), None)
        if v is None:
            raise HTTPException(422, f"{shot.name} has no version {body.shot_version}")
        if v.state != "open":
            raise HTTPException(422, f"{shot.name} {v.id} is final — make a new version for another take")
        body = body.model_copy(update={"shot_version": v.id})
    data, passes, keypoints, wholebody = _made(ws, st, body)
    try:
        f = await asyncio.to_thread(FinalStore(ws).create, data, passes, keypoints, wholebody)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if f.shot_id and f.shot_version:                                     # RC1: a version made by a final shot is on the clay route
        from ..story import StoryStore
        store = StoryStore(ws)
        shot = await asyncio.to_thread(store.shot, f.shot_id)
        v = next((x for x in shot.versions if x.id == f.shot_version), None) if shot else None
        from ..shot_recipe import clay_template
        clay = clay_template(v, f) if v is not None else None                # W39: an Image to video or stage template too
        if clay is not None:
            await asyncio.to_thread(store.set_template, f.shot_id, f.shot_version, clay)
            svc.hub.broadcast("story.changed", {"kind": "shot", "id": f.shot_id, "revision": 0})
    svc.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return f.model_dump()


@router.get("/finals", response_model=FinalList)
async def finals_list(svc: Svc, stage_id: str | None = None):
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    finals = await asyncio.to_thread(store.list, stage_id)
    return {"items": [(await asyncio.to_thread(_reconcile, svc, store, f)).model_dump() for f in finals]}


@router.get("/finals/{fid}", response_model=Final)
async def final_get(svc: Svc, fid: str):
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    return (await asyncio.to_thread(_reconcile, svc, store, f)).model_dump()


@router.get("/finals/{fid}/layers/{lid}/{name}/{n}")
async def final_frame(svc: Svc, fid: str, lid: str, name: str, n: int):
    """A layer's pass (or own) frame as PNG — the panel's previews."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None or not any(x.id == lid for x in f.layers):
        raise HTTPException(404, "final or layer not found")
    if not name.replace("_", "").isalnum():
        raise HTTPException(422, "a pass name is a word")
    p = store.pass_dir(fid, lid, name) / f"{n:04d}.png"
    if not p.is_file():
        raise HTTPException(404, "no such frame")
    return FileResponse(p, media_type="image/png")


class PlateBody(BaseModel):
    prompt_text: str = ""                          # what the place is; the lead (no people, no objects) goes first
    refs: list[dict[str, Any]] = Field(default_factory=list)   # the reference deck (a place's images, the World style's sample)
    seed: int = 0
    beats: bool = True                             # D184 (C5): a generated plate anchors a still every BEAT_SECONDS and at its last frame
    model_id: str | None = None                    # D186: the Still's model card (one of the clay method's models); None = the measured default
    te_id: str | None = Field(None, max_length=120)  # RS6j (D31): the Still's encoder (none: the model's preset's)


class PlateQueued(BaseModel):
    job_id: str
    pass_asset_id: str
    scene_plate: str | None = None                 # O4 (D130): the scene's first plate, put first among the still's references


def _scene_plate(ws, f: Final) -> str | None:
    """O4 (D130, RC2f): the scene's first plate — a Shot in a scene takes the plate still of the first Shot before it in the scene (the
    Flow's order) that has one, so a scene's Shots are one place; None outside a scene or for the scene's first Shot."""
    from ..story import StoryStore
    if not f.shot_id:
        return None
    story = StoryStore(ws)
    nodes = story.flow_nodes()
    for sc in story.scenes():
        shots = [nodes[nid].shot_id for nid in sc["node_ids"] if nid in nodes and nodes[nid].shot_id]
        if f.shot_id not in shots:
            continue
        finals = FinalStore(ws).list()                                      # the newest first: a Shot's plate made again replaces its first
        for sid in shots[:shots.index(f.shot_id)]:
            for x in finals:
                plate = next((y for y in x.layers if y.id == "plate"), None)
                if x.shot_id == sid and x.id != f.id and plate is not None and plate.still_asset_id:
                    return plate.still_asset_id
        return None
    return None


@router.post("/finals/{fid}/plate", response_model=PlateQueued)
async def final_plate(svc: Svc, fid: str, body: PlateBody):
    """PS5b: the plate's still — the bare set's lit clay at frame 0 (from the final's plate pass) as a Stage shot's image 1 (Klein, the clay
    method), the lead first so the model draws no people or objects (they are layers). Stage then projects it along the camera path."""
    from ..finals import FINAL_PLATE_SURFACE, plate_beats_wanted, plate_method_check, plate_still_text
    from ..models import registry
    from ..origin import JobOrigin
    ws, cat, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    plate = next(x for x in f.layers if x.id == "plate")
    if plate.method in ("picture", "set"):                                                   # SC3e, CW7
        raise HTTPException(422, "the plate is the set's picture or the built set: Stage renders it (no Klein still)")
    if plate.method == "generated":                                                          # CA3: refused now, not after the still
        try:
            plate_method_check("generated", f.frames)
        except ValueError as e:
            raise HTTPException(422, str(e))
        if not any(s.recipes.guide_lora and registry.offered(s, svc.app.settings.variant) for s in registry.video_specs()):
            raise HTTPException(422, "no video model with a depth guide in this build (LTX-2.3 and its IC-LoRA) — project the plate (its row's right-click)")
    src = store.pass_dir(fid, "plate", "clay") / "0000.png"
    if not src.is_file():
        raise HTTPException(422, "the plate's clay pass is missing")
    rec = await asyncio.to_thread(cat.ingest_file, src, kind="image", move=False, suite="stage", lineage_kind="stage-pass",
                                  origin=JobOrigin(suite="stage", surface=FINAL_PLATE_SURFACE, ref=fid), params={"final_id": fid, "pass": "clay", "stage_id": f.stage_id})
    rec = await asyncio.to_thread(cat.make_thumbs, rec, src)
    await asyncio.to_thread(home_now, getattr(svc, "groups", None), getattr(svc, "ws", None), rec)                    # W57: not in Imports
    svc.hub.broadcast("asset.created", rec.model_dump())
    fmt = ws.load().format
    if fmt.width >= fmt.height:                                             # K: 720 on the short side (a 9:16 final's still was 400 × 720)
        w, h = max(64, round(720 * fmt.width / fmt.height / 16) * 16), 720
    else:
        w, h = 720, max(64, round(720 * fmt.height / fmt.width / 16) * 16)
    first = await asyncio.to_thread(_scene_plate, ws, f)                    # O4: the scene's first plate leads the references
    refs = ([{"asset_id": first, "note": "the same place as this picture: its walls, floor, light and materials"}] if first else []) + \
        [r for r in body.refs if r.get("asset_id") != first]
    words = ""
    if f.shot_id:                                                           # U4d (G13): the shot's own words for its plate (F38)
        from ..shot_prompt import shot_prompt
        try:
            words = (await asyncio.to_thread(shot_prompt, ws, f.shot_id, f.shot_version, "plate")).text
        except KeyError:
            words = ""
    extra = body.prompt_text.strip()
    people = bool(plate.extras)                                             # D184 (C5): the extras on the plate — the lead says so, their references ride along
    text = plate_still_text(words, extra, people)
    mentions = [{"profile_id": x.get("profile_id"), "version": x.get("version"), "figure": x.get("object_id")} for x in plate.extras if x.get("profile_id")]
    recipe = {"kind": "stage_shot", "stage_id": f.stage_id, "camera_id": f.camera_id, "passes": {"clay": rec.id}, "method": "clay", "empty": not people,
              "prompt_text": text, "refs": refs, "mentions": mentions, "seeds": [body.seed], "width": w, "height": h, "model_id": body.model_id, "te_id": body.te_id}   # D186: the Still's card; RS6j its encoder
    wanted = plate_beats_wanted(f, plate.plate_run) if plate.method == "generated" and body.beats else []   # D238: the plate's rack
    payload = {"prompt": extra, "text": text, "refs": refs, "mentions": mentions, "seed": body.seed, "size": [w, h], "people": people, "model_id": body.model_id, "te_id": body.te_id}
    try:
        jobs = svc.queue.submit(recipe, origin=JobOrigin(suite="stage", surface=FINAL_PLATE_SURFACE, ref=fid, payload=payload))
    except ValueError as e:
        await _drop_made(svc, cat, [rec.id])                           # review K89: the clay pass made for it
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    f = await asyncio.to_thread(store.add_job, fid, "plate", jobs[0].id, status="queued", error=None, clip_id=None, frames_done=0,
                                prompt=extra, model_id=body.model_id, keys=[], beats=[{"frame": k, "asset_id": None, "job_id": None} for k in wanted])
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return {"job_id": jobs[0].id, "pass_asset_id": rec.id, "scene_plate": first}


class PlateMethodBody(BaseModel):
    method: Literal["projected", "filled", "generated"]
    prompt_text: str = ""                          # what the place is (the Shot tab's prompt): a still already made is generated along the path with it


@router.put("/finals/{fid}/layers/plate/method", response_model=Final)
async def final_plate_method(svc: Svc, fid: str, body: PlateMethodBody):
    """CA3 (D130): the plate projected (PS5b: the still cast along the path by Stage, no GPU job) or generated along the path (LTX-2.3 from the
    still on the bare set's depth). A still already made is kept: projected, Stage projects it when the stage is open; generated, its clip is
    queued now. Without a still the method waits for *Make the plate*."""
    from ..engine.finishers import queue_plate_path
    from ..finals import plate_method_check
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    f = await asyncio.to_thread(_reconcile, svc, store, f)
    plate = next(x for x in f.layers if x.id == "plate")
    if plate.method in ("picture", "set"):
        raise HTTPException(422, "the plate is the set's picture (SC3e) or the built set (CW7): it is neither projected nor generated")
    if plate.status in ("queued", "running") and not (plate.status == "running" and plate.method in ("projected", "filled") and plate.still_asset_id
                                                       and not any(k.get("asset_id") is None for k in plate.keys)):
        raise HTTPException(409, "the plate is being made — wait for it, or cancel its job")
    try:
        plate_method_check(body.method, f.frames)
    except ValueError as e:
        raise HTTPException(422, str(e))
    still = plate.still_asset_id
    f = await asyncio.to_thread(store.update_layer, fid, "plate", method=body.method, error=None, clip_id=None, keys=[],
                                **({"prompt": body.prompt_text.strip()} if body.prompt_text.strip() else {}),      # PF1: the place the Fills continue
                                **({"status": "running", "frames_done": 0} if still and body.method in ("projected", "filled") else {} if still else {"status": "passes"}))
    if still and body.method == "generated":
        if svc.queue is None:
            raise HTTPException(409, "no queue")
        try:
            await queue_plate_path(svc.queue, fid, still, body.prompt_text)
        except ValueError as e:
            f = await asyncio.to_thread(store.update_layer, fid, "plate", method=plate.method)
            raise HTTPException(422, str(e))
        await svc.queue.flush()
        f = await asyncio.to_thread(store.get, fid)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


class HealBody(BaseModel):
    heal: bool


@router.put("/finals/{fid}/layers/plate/heal", response_model=Final)
async def final_plate_heal(svc: Svc, fid: str, body: HealBody):
    """PF1 (Q29): the filled plate's in-between heal on or off — kept on the layer; Stage heals the frames between keyframes when it is on
    (the next time it fills the plate: *Project and fill* again)."""
    ws, _, _ = svc.require_project()
    try:
        f = await asyncio.to_thread(FinalStore(ws).update_layer, fid, "plate", heal=body.heal)
    except KeyError:
        raise HTTPException(404, "final not found")
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


class KeyBody(BaseModel):
    frame: int = Field(ge=1)
    image: str                                     # the keyframe's projected composite (a blob's sha256, PNG at the still's size)
    mask: str                                      # its bad pixels (a blob's sha256, PNG: white = fill)
    heal: bool = False                             # a heal keyframe (Q29) rather than a placed one


@router.post("/finals/{fid}/plate/keys", response_model=Final)
async def final_plate_key(svc: Svc, fid: str, body: KeyBody):
    """PF1 (D135): a filled plate's keyframe — Stage's projection of the keyframes before it into this frame's view, and the pixels none of
    them saw well. The composite becomes an Edit document with those pixels as its selection, and its Fill (Klein, expand 48, feather 32,
    one seed for the plate, the place's surfaces as the prompt) is queued; its finisher flattens the document into the keyframe. A
    keyframe with almost nothing to fill (< 0.2 %) is the composite itself."""
    import numpy as np
    from PIL import Image

    from ..finals import FINAL_PLATE_KEY_SURFACE, KEY_FILL_MIN, plate_fill_prompt
    from ..models import registry
    from ..origin import JobOrigin
    ws, cat, q = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    plate = next(x for x in f.layers if x.id == "plate")
    if plate.method != "filled":
        raise HTTPException(422, "the plate is not projected and filled — pick *Project and fill* on its row")
    if not plate.still_asset_id:
        raise HTTPException(422, "the plate has no still yet")
    if body.frame >= f.frames:
        raise HTTPException(422, f"a keyframe is one of the final's frames 1–{f.frames - 1}")
    image, mask_png = _blob(ws, body.image), _blob(ws, body.mask)

    def prepare() -> tuple[Any, np.ndarray]:
        rec = cat.ingest_file(image, kind="image", move=False, suite="stage", lineage_kind="stage-pass", parents=[plate.still_asset_id],
                              origin=JobOrigin(suite="stage", surface=FINAL_PLATE_KEY_SURFACE, ref=fid), params={"final_id": fid, "pass": "plate-key", "frame": body.frame, "heal": body.heal})
        rec = cat.make_thumbs(rec)
        home_now(getattr(svc, "groups", None), getattr(svc, "ws", None), rec)                                         # W57
        with Image.open(mask_png) as m:
            mask = np.asarray(m.convert("L")) > 127
        return rec, mask
    rec, mask = await asyncio.to_thread(prepare)
    svc.hub.broadcast("asset.created", rec.model_dump())
    if mask.shape != (rec.h, rec.w):
        await _drop_made(svc, cat, [rec.id])                           # review K89
        raise HTTPException(422, f"the mask ({mask.shape[1]}×{mask.shape[0]}) is not the keyframe's size ({rec.w}×{rec.h})")
    share = float(mask.mean())
    key: dict[str, Any] = {"frame": body.frame, "asset_id": rec.id, "filled": round(share, 4), "job_id": None, "heal": body.heal}
    if share >= (plate.plate_run.key_fill_min if plate.plate_run else KEY_FILL_MIN):   # D238: the plate's rack
        docs = svc.require_documents()

        def document() -> Any:
            with Image.open(cat.abs_path(rec)) as im:
                base = np.asarray(im.convert("RGBA"))
            od = docs.create(f"{f.name} · plate key {body.frame}", int(base.shape[1]), int(base.shape[0]), "transparent", rec.id, base)
            od.selection = np.where(mask, 255, 0).astype(np.uint8)
            od.doc.has_selection = True
            od.dirty = True
            od.save()
            return od
        od = await asyncio.to_thread(document)
        seed = plate.seed or secrets.randbelow(2**31 - 2) + 1
        pr = plate.plate_run or PlateRun()                                     # RS6h (A29): the Fills' settings kept on the plate
        pm = registry.get(plate.model_id or "")                                 # D186: the plate's model fills its keyframes when it fills; else the Fill default (Klein 4B under `open`, D26)
        fill_model = pm.id if pm is not None and "fill" in pm.recipes.inpaint and registry.offered(pm, svc.app.settings.variant) else registry.default_model("inpaint", svc.app.settings.variant)
        try:
            job = q.submit({"kind": "inpaint", "mode": "fill", "model_id": fill_model,
                            "document_id": od.doc.id, "prompt_text": plate_fill_prompt(plate.prompt, pr.fill_lead), "seeds": [seed], "expand": pr.fill_expand, "feather": pr.fill_feather},   # RS6h: the plate's
                           origin=JobOrigin(suite="stage", surface=FINAL_PLATE_KEY_SURFACE, ref=fid, payload={"frame": body.frame, "document_id": od.doc.id}))[0]
        except ValueError as e:
            await asyncio.to_thread(docs.delete, od.doc.id)            # review K89: the keyframe and its document made for the refused fill
            await _drop_made(svc, cat, [rec.id])
            raise HTTPException(422, str(e))
        await q.flush()
        key.update(asset_id=None, job_id=job.id)
        await asyncio.to_thread(store.add_job, fid, "plate", job.id, seed=seed, status="running", error=None)
    f = await asyncio.to_thread(store.set_key, fid, key)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


class FramesBody(BaseModel):
    frames: list[str]                              # the layer's own frames' blob ids (sha256), one per frame of the final


@router.put("/finals/{fid}/layers/{lid}/frames", response_model=Final)
async def final_layer_frames(svc: Svc, fid: str, lid: str, body: FramesBody):
    """A layer's own sequence made by the client (PS5b: the projected plate; SC3e: the picture plate, its still stamped as the stage's
    picture — the lineage the assembled shot carries) — stored as its `frames/`; the layer is done."""
    from ..finals import built_plate, picture_plate
    ws, _, _ = svc.require_project()
    files = [_blob(ws, sha) for sha in body.frames]
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f is not None else None
    still = None
    if layer is not None and layer.method in ("picture", "set"):
        st = await asyncio.to_thread(StageStore(ws).get, f.stage_id)
        still = (picture_plate(st) if layer.method == "picture" else built_plate(st)) if st is not None else None   # CW7: the built set's picture stamped as the still
        if still is None:
            raise HTTPException(422, "the stage has no picture set any more: the plate cannot be its picture" if layer.method == "picture"
                                else "the stage has no built set with baked faces any more: the plate cannot be the set")
    try:
        f = await asyncio.to_thread(store.set_frames, fid, lid, files, "done", still)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


class RunBody(BaseModel):
    seed: int | None = Field(None, json_schema_extra=p("seed"),   # None: the layer's seed (the first run 0; a re-take passes another)
                             description="The take's seed. Re-take takes the next one unless one is set here.")
    from_batch: int = Field(0, ge=0)               # CA5: re-take from this batch on (the batches before it kept; a new seed unless one is given)
    stage: bool = False                            # CA4: staged in the queue (released by Run staged — an overnight start), not queued
    then_owed: bool = False                        # D164: its face work (the face pass or lip-sync, as owed) queued after its matte
    settings: PerformSettings | None = None        # RS6d (A31): the performance's settings — kept on the layer; none: the layer's own (else the defaults)


class RunQueued(BaseModel):
    job_id: str
    batches: int
    reference_asset_id: str
    placed: bool                                   # the reference stands where the figure starts (else padded, centred)
    from_behind: bool = False                      # D158: its frames mostly face away — performed with the words for it
    back_view: bool = False                        # D158: … and from the version's back A-pose (False: it has none, the front one served)
    side_view: bool = False                        # D175: its frames mostly a side profile — performed from the version's side view
    mirrored: bool = False                         # D175: … turned to face the way the layer faces (the side view is made facing left)
    window: float | None = None                    # D163: performed in its own window — how many times larger the figure is there (the least over the shot)
    start: int = 0                                 # D216: the first frame the figure is whole in view — performed from there, the layer empty before it


async def _figure_words(svc: Svc, ws: Any, cat: Any, store: FinalStore, f: Final, layer: Any, fid: str, lid: str, given: "PerformSettings | None") -> dict[str, Any]:
    """D267 (split out of the run): a character layer's character, the view of it the frames ask for, its performance settings and its words —
    what both the run and the prepare need. 422 with the sentence."""
    from ..finals import BACK_WORDS, reference_chosen
    from ..story import StoryStore, compose_sheet
    from ..models import registry
    p = await asyncio.to_thread(StoryStore(ws).profile, layer.profile_id) if layer.profile_id else None
    if p is None:
        raise HTTPException(422, f"bind {layer.name} to a character first (Animate's Inspector): its animation reference performs the layer")
    try:
        v = p.version(layer.version)
    except KeyError as e:
        raise HTTPException(422, str(e))
    if not v.anim_ref_asset_id:
        raise HTTPException(422, f"{p.name} has no animation reference yet — make it in Story · Cast")
    spec = next((s for s in registry.animate_specs() if registry.offered(s, svc.app.settings.variant)), None)
    if spec is None:
        raise HTTPException(422, "no pose-driven model in this build")
    settings = given or layer.perform or PerformSettings()                # RS6d (A31): what the form sent, else what the layer keeps
    offered = list(spec.video.presets) if spec.video else ["draft"]
    if settings.preset not in offered:
        raise HTTPException(422, f"{spec.label} has the presets {', '.join(offered)}, not {settings.preset!r}")
    if given is not None:
        f = await asyncio.to_thread(store.update_layer, fid, lid, perform=settings)
        layer = next(x for x in f.layers if x.id == lid)
    # D158 (E42): a layer whose frames mostly face away is performed from the back A-pose (when the version has one) with the words for it;
    # D175 (E54): one mostly in profile from the side view, mirrored to the way it faces
    kps = await asyncio.to_thread(store.keypoints, fid, lid)
    try:
        anim_ref, behind, facing, mirror = reference_chosen(v, kps, settings.reference)   # RS6d: auto, or the view the author chose
    except ValueError as e:
        raise HTTPException(422, f"{p.name}: {e}")
    ref = cat.get(anim_ref)
    if ref is None:
        raise HTTPException(422, "the animation reference is missing from the Catalogue")
    prompt = f"{p.name}, {compose_sheet(v, name=p.name)}, {BACK_WORDS + '. ' if behind else ''}{settings.tail.strip()}"   # RS6d (B25): the words after the sheet, the author's
    return {"f": f, "layer": layer, "spec_id": spec.id, "settings": settings, "kps": kps, "anim_ref": anim_ref, "behind": behind, "facing": facing,
            "mirror": mirror, "ref": ref, "prompt": prompt, "version": v}


async def _place_figure(svc: Svc, cat: Any, store: FinalStore, f: Final, layer: Any, fid: str, lid: str, kps: Any, ref: Any, mirror: bool) -> dict[str, Any]:
    """D267 (split out of the run): the figure's window (D163, or its keys D165; D216 from its first frame in view), its reference placed
    where it starts (E23c), its pose drawn as one video (Wan Animate's guide) — no job queued."""
    from ..finals import FINAL_LAYER_SURFACE, WINDOW, first_in_view, place_reference, to_window
    from ..origin import JobOrigin
    from ..boxes import layer_windows
    wins = layer_windows(layer, kps, f.frames, (f.size["w"], f.size["h"]))    # D163: its window found now (D165: or its keys'); D216: from its first frame in view
    if wins != layer.window:                                                  # a final made before either rule
        layer.window = wins
        f = await asyncio.to_thread(store.update_layer, fid, lid, window=wins)
    win = layer.window[0] if layer.window else None                           # D163 (E43): the whole figure in a window of its own
    w, h = WINDOW if win else (f.size["w"], f.size["h"])
    folder = store.folder(fid) / lid
    seen = [to_window(k, layer.window[min(i, len(layer.window) - 1)]) if layer.window else k for i, k in enumerate(kps or [])]
    s0 = first_in_view(kps or [], f.size["w"], f.size["h"]) or 0             # D216 (E76c): a figure coming in late is performed from its first frame in view —
    start = s0 + (first_in_view(seen[s0:], w, h) or 0)                       # in the frame first (the windows before it hold its window, K8e's rig), then in the window
    layer.start = start
    kp = seen[start] if seen else None
    placed_png = folder / "reference.png"
    try:
        placed = await asyncio.to_thread(place_reference, cat.abs_path(ref), kp, w, h, placed_png, mirror)
    except ValueError:                                                        # no plain ground to key the character off: CN4's padded reference
        placed = False
    if placed:
        rec = await asyncio.to_thread(cat.ingest_file, placed_png, kind="image", move=False, suite="stage", lineage_kind="stage-pass", parents=[ref.id],
                                      origin=JobOrigin(suite="stage", surface=FINAL_LAYER_SURFACE, ref=fid), params={"final_id": fid, "layer": lid, "pass": "reference"})
        rec = await asyncio.to_thread(cat.make_thumbs, rec, placed_png)
        await asyncio.to_thread(home_now, getattr(svc, "groups", None), getattr(svc, "ws", None), rec)                # W57
        svc.hub.broadcast("asset.created", rec.model_dump())
        ref_id = rec.id
    else:
        ref_id = ref.id                                                       # the figure is not whole at the start: CN4's padded reference
    g = await _guide_video(cat, store, f, lid)
    await asyncio.to_thread(home_now, getattr(svc, "groups", None), getattr(svc, "ws", None), g)   # W57: not in Imports
    return {"f": f, "layer": layer, "ref_id": ref_id, "placed": placed, "guide": g, "start": start}


@router.post("/finals/{fid}/layers/{lid}/run", response_model=RunQueued)
async def final_layer_run(svc: Svc, fid: str, lid: str, body: RunBody):
    """PS5c: perform a character layer — its figure's character (the bound Cast version's animation reference) placed where the figure
    starts (E23c: no ghost), Wan Animate Move on the layer's pose sequence in 77-frame batches (E23a W1), each batch queuing the next.
    A run again is a re-take of this layer alone."""
    from ..finals import FINAL_LAYER_SURFACE, character_recipe, plan_batches
    from ..origin import JobOrigin
    ws, cat, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f else None
    if f is None or layer is None:
        raise HTTPException(404, "final or layer not found")
    if layer.kind != "figure":
        raise HTTPException(422, "only a character layer is performed (the plate is projected, a prop rendered)")
    if layer.status in ("queued", "running") and layer.batches:
        raise HTTPException(409, "the layer is being performed — wait for it, or cancel its job")
    w_ = await _figure_words(svc, ws, cat, store, f, layer, fid, lid, body.settings)
    f, layer, settings, kps, anim_ref, behind, facing, mirror, ref, prompt = (w_[k] for k in ("f", "layer", "settings", "kps", "anim_ref", "behind", "facing", "mirror", "ref", "prompt"))
    spec_id, v = w_["spec_id"], w_["version"]
    if body.from_batch:                                                      # CA5: re-take from a batch on, the batches before it kept
        from ..boxes import sig
        if layer.window_sig and layer.window_sig != sig(layer.window or []):  # D165: the kept batches were made in the old window
            raise HTTPException(422, f"{layer.name}'s window changed since it was performed — re-take the whole layer")
        return await _retake_from(svc, store, f, layer, body, spec_id, prompt, anim_ref)
    pf = await _place_figure(svc, cat, store, f, layer, fid, lid, kps, ref, mirror)
    f, layer, ref_id, placed, g, start = pf["f"], pf["layer"], pf["ref_id"], pf["placed"], pf["guide"], pf["start"]
    seed = layer.seed if body.seed is None else body.seed
    layer.reference_asset_id, layer.guide_asset_id, layer.seed = ref_id, g.id, seed
    plan = plan_batches(f.frames, start)
    try:
        jobs = svc.queue.submit(character_recipe(f, layer, spec_id, prompt, plan[0], None), stage=body.stage,
                                origin=JobOrigin(suite="stage", surface=FINAL_LAYER_SURFACE, ref=fid, payload={"layer": lid, "batch": 0, "batches": len(plan), "prompt": prompt}))
    except ValueError as e:
        if placed:
            await _drop_made(svc, cat, [ref_id])                       # review K89: the placed reference made for it
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    from ..boxes import sig
    f = await asyncio.to_thread(store.add_job, fid, lid, jobs[0].id, status="queued", error=None, seed=seed, reference_asset_id=ref_id, guide_asset_id=g.id,
                                batches=[{"k": 0, "job_id": jobs[0].id, "clip_id": None}], frames_done=0, window_sig=sig(layer.window or []), start=start)
    f = await _retire(svc, store, fid, lid, body.then_owed)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return {"job_id": jobs[0].id, "batches": len(plan), "reference_asset_id": ref_id, "placed": placed, "from_behind": behind,
            "back_view": behind and anim_ref == v.anim_ref_back_asset_id, "side_view": bool(facing), "mirrored": mirror,
            "window": round(min(x[2] for x in layer.window), 2) if layer.window else None, "start": start}


class PrepareOut(BaseModel):
    """D267: a figure made ready for Draft's *Animate figure* — its placed reference, its pose video, where it starts and its window."""
    reference_asset_id: str
    guide_asset_id: str
    placed: bool
    start: int
    window: float | None = None


@router.post("/finals/{fid}/layers/{lid}/prepare", response_model=PrepareOut)
async def final_layer_prepare(svc: Svc, fid: str, lid: str):
    """D267 (proto04_UI 06, F1): a character layer prepared as the run prepares it — its reference chosen and placed, its window, its pose
    video — kept on the layer, no job queued: Draft's Layered starter reads them into an *Animate figure* node, which performs it."""
    ws, cat, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f else None
    if f is None or layer is None:
        raise HTTPException(404, "final or layer not found")
    if layer.kind != "figure":
        raise HTTPException(422, "only a character layer is prepared")
    w_ = await _figure_words(svc, ws, cat, store, f, layer, fid, lid, None)
    pf = await _place_figure(svc, cat, store, w_["f"], w_["layer"], fid, lid, w_["kps"], w_["ref"], w_["mirror"])
    f = await asyncio.to_thread(store.update_layer, fid, lid, reference_asset_id=pf["ref_id"], guide_asset_id=pf["guide"].id, start=pf["start"])
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    lay = next(x for x in f.layers if x.id == lid)
    return {"reference_asset_id": pf["ref_id"], "guide_asset_id": pf["guide"].id, "placed": pf["placed"], "start": pf["start"],
            "window": round(min(x[2] for x in lay.window), 2) if lay.window else None}


async def _guide_video(cat, store: FinalStore, f: Final, lid: str):
    """PS5c: a character layer's pose pass as one video in the Catalogue (lineage stage-pass) — Wan Animate's guide. D163: a layer
    performed in its window has its pose drawn there (`window/pose/`) from its keypoints, hands and feet as Stage stored them."""
    from ..finals import FINAL_LAYER_SURFACE, WINDOW, draw_pose, to_window, window_wholebody
    from ..origin import JobOrigin
    from ..stages import encode_guide
    layer = next((x for x in f.layers if x.id == lid), None)
    size = (f.size["w"], f.size["h"])
    if layer is not None and layer.window:
        kps, wbs, d = store.keypoints(f.id, lid), store.wholebody(f.id, lid), store.pass_dir(f.id, lid, "window/pose")

        def draw() -> list:
            import shutil
            shutil.rmtree(d, ignore_errors=True)
            d.mkdir(parents=True)
            for i, win in enumerate(layer.window):
                k = kps[min(i, len(kps) - 1)]
                wb = wbs[i] if i < len(wbs) else None
                draw_pose(to_window(k, win), *WINDOW, window_wholebody(wb, win)).save(d / f"{i:04d}.png")
            return sorted(d.glob("*.png"))
        pose, size = await asyncio.to_thread(draw), WINDOW
    else:
        pose = sorted(store.pass_dir(f.id, lid, "pose").glob("*.png"))
    guide_mp4 = store.folder(f.id) / lid / "pose.mp4"
    await asyncio.to_thread(encode_guide, pose, guide_mp4, f.rate)
    g = await asyncio.to_thread(cat.ingest_file, guide_mp4, kind="video", move=False, suite="stage", lineage_kind="stage-pass",
                                origin=JobOrigin(suite="stage", surface=FINAL_LAYER_SURFACE, ref=f.id), params={"final_id": f.id, "layer": lid, "pass": "pose-sequence"},
                                frames=len(pose), fps=float(f.rate), w=size[0], h=size[1])
    return await asyncio.to_thread(cat.make_thumbs, g, pose[0])


class PassesBody(BaseModel):
    passes: dict[str, list[str]]                   # pass name → the frames' blob ids (sha256), in order: the pose and the depth
    keypoints: list[Any] | None = None
    wholebody: list[Any] | None = None             # D163: the figure's hands and feet per frame
    body: dict[str, Any] | None = None             # the figure's body as the guide was drawn now
    body_hashes: list[str] = Field(default_factory=list)


@router.put("/finals/{fid}/layers/{lid}/passes", response_model=Final)
async def final_layer_passes(svc: Svc, fid: str, lid: str, body: PassesBody):
    """CS3 (proto01_UIcast 06 §2.10, D136 U19): a character layer's passes drawn again by Stage — the skeleton changed. They replace the old
    ones, and a performed layer's guide video is encoded again: a re-take from a batch then performs the new guide (*Apply from a frame…*:
    the frames before the skeleton key unchanged), a run performs all of it (*Re-render with the new skeleton*)."""
    ws, cat, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f else None
    if f is None or layer is None:
        raise HTTPException(404, "final or layer not found")
    if layer.status in ("queued", "running"):
        raise HTTPException(409, "the layer is being performed — wait for it, or cancel its job")
    files = {name: [_blob(ws, sha) for sha in shas] for name, shas in body.passes.items()}
    try:
        f = await asyncio.to_thread(store.set_passes, fid, lid, files, body.keypoints, body.body, body.body_hashes, body.wholebody)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if layer.guide_asset_id:
        g = await _guide_video(cat, store, f, lid)
        await asyncio.to_thread(home_now, getattr(svc, "groups", None), getattr(svc, "ws", None), g)   # W57: not in Imports
        f = await asyncio.to_thread(store.update_layer, fid, lid, guide_asset_id=g.id)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


async def _retire(svc, store: FinalStore, fid: str, lid: str, then_owed: bool) -> Final:
    """D164: a layer performed again — its takes retired (its face work is owed again), it shows its own frames (the composition swaps
    them when it showed a take), and an owed run's face work waits for its matte."""
    ws, _, _ = svc.require_project()
    f, was = await asyncio.to_thread(store.retire_takes, fid, lid, then_owed=then_owed, matte_retry=False)
    if was:
        cs = CompositionStore(ws)
        c = await asyncio.to_thread(cs.get, f)
        if c is not None and any(x.id == lid for x in c.layers):
            try:
                await asyncio.to_thread(cs.set_source, f, svc.effectcraft, lid, None)
            except (EffectCraftError, KeyError, ValueError):                 # the composition swaps it at its next sync
                pass
    return f


async def _retake_from(svc, store: FinalStore, f: Final, layer: FinalLayer, body: RunBody, model_id: str, prompt: str, anim_ref: str | None) -> dict:
    """CA5 (02 §3): batch k and the ones after it again with a new seed — batch k continues the kept batch k−1's clip (its last frames
    carried, W1) on the layer's placed reference and pose guide; each finisher queues the next, the last stitches every batch and mattes."""
    from ..finals import BACK_WORDS, FINAL_LAYER_SURFACE, character_recipe, plan_batches
    from ..origin import JobOrigin
    k = body.from_batch
    plan = plan_batches(f.frames, layer.start)                                # D216: the batches from its first frame in view
    kept = [dict(b) for b in layer.batches[:k]]
    if k >= len(plan):
        raise HTTPException(422, f"{layer.name} has {len(plan)} batch{'es' if len(plan) != 1 else ''}")
    if len(kept) < k or not all(b.get("clip_id") for b in kept) or not layer.reference_asset_id or not layer.guide_asset_id:
        raise HTTPException(422, f"batch {k + 1} is re-taken after the batches before it are made")
    seed = layer.seed + 1 if body.seed is None else body.seed
    redo = layer.model_copy(update={"seed": seed})
    try:
        jobs = svc.queue.submit(character_recipe(f, redo, model_id, prompt, plan[k], kept[-1]["clip_id"]), stage=body.stage,
                                origin=JobOrigin(suite="stage", surface=FINAL_LAYER_SURFACE, ref=f.id, payload={"layer": layer.id, "batch": k, "batches": len(plan), "prompt": prompt}))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    f2 = await asyncio.to_thread(store.add_job, f.id, layer.id, jobs[0].id, status="queued", error=None, seed=seed, frames_done=0,
                                 batches=[*kept, {"k": k, "job_id": jobs[0].id, "clip_id": None}])
    f2 = await _retire(svc, store, f.id, layer.id, body.then_owed)
    svc.hub.broadcast("final.updated", {"id": f.id, "revision": f2.revision})
    return {"job_id": jobs[0].id, "batches": len(plan), "reference_asset_id": layer.reference_asset_id, "placed": layer.reference_asset_id != anim_ref,
            "from_behind": BACK_WORDS in prompt, "back_view": False}


class PlanBatch(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    k: int
    frames: int                                    # the batch's frames (the carried 5 included after the first)
    covers: list[int]                              # the final's frames it adds: [first, last]
    state: Literal["done", "running", "queued", "staged", "failed", "owed"]
    job_id: str | None = None
    clip_id: str | None = None
    seconds: float | None = None                   # its wall time when done, else its cost


class PlanLayer(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str
    seed: int
    batches: list[PlanBatch]
    seconds_owed: float


class FinalPlan(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    final_id: str
    layers: list[PlanLayer]
    seconds_owed: float
    source: str                                    # where the cost comes from: this final's batches measured, else the queue's estimate


@router.get("/finals/{fid}/plan", response_model=FinalPlan)
async def final_plan(svc: Svc, fid: str):
    """CA4 (02 §3, proto01_animate 31 §4): the character layers' batches — the frames each adds, each one's state, its time when done, else
    its cost: the mean of this final's measured batches scaled by frames, else the queue's estimate (D60: what the job would run) — and the
    shot's total still owed."""
    from ..finals import CARRY, character_recipe, plan_batches
    from ..models import registry
    from ..recipes import parse_recipe
    ws, _, _ = svc.require_project()
    f = await asyncio.to_thread(FinalStore(ws).get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    plan = plan_batches(f.frames)
    jobs = svc.queue.jobs if svc.queue else {}
    figures = [x for x in f.layers if x.kind == "figure"]
    measured = [(jobs[b["job_id"]].wall_s, plan[b["k"]]["frames"]) for x in figures for b in x.batches
                if b.get("clip_id") and b.get("job_id") in jobs and jobs[b["job_id"]].wall_s and b["k"] < len(plan)]
    per_frame = sum(s for s, _ in measured) / sum(n for _, n in measured) if measured else None
    spec = next((s for s in registry.animate_specs() if registry.offered(s, svc.app.settings.variant)), None)

    def cost(b: dict[str, int]) -> float | None:
        if per_frame is not None:
            return round(per_frame * b["frames"], 1)
        if spec is None or svc.queue is None:
            return None
        probe = figures[0].model_copy(update={"reference_asset_id": "ast_plan", "guide_asset_id": "ast_plan"})
        try:
            return svc.queue.estimate(parse_recipe(character_recipe(f, probe, spec.id, "", b, None))).get("seconds")
        except Exception:                                                     # noqa: BLE001 — a cost is advice, never a failure
            return None
    out, owed_all = [], 0.0
    for x in figures:
        rows, owed = [], 0.0
        for k, b in enumerate(plan):
            covers = [b["offset"], min(f.frames, b["offset"] + b["frames"] - (CARRY if k else 0)) - 1]   # a later batch: its carried 5 come before its offset
            have = x.batches[k] if k < len(x.batches) else None
            j = jobs.get(have["job_id"]) if have and have.get("job_id") else None
            state = "done" if have and have.get("clip_id") else (j.status if j is not None and j.status in ("running", "queued", "staged", "failed") else "owed")
            secs = j.wall_s if state == "done" and j is not None and j.wall_s else cost(b)
            if state != "done" and secs:
                owed += secs
            rows.append(PlanBatch(k=k, frames=b["frames"], covers=covers, state=state, job_id=have.get("job_id") if have else None,   # type: ignore[arg-type]
                                  clip_id=have.get("clip_id") if have else None, seconds=round(secs, 1) if secs else None))
        out.append(PlanLayer(id=x.id, name=x.name, seed=x.seed, batches=rows, seconds_owed=round(owed, 1)))
        owed_all += owed
    src = f"measured: {len(measured)} batch{'es' if len(measured) != 1 else ''} of this final" if per_frame is not None else "the queue's estimate"
    return FinalPlan(final_id=fid, layers=out, seconds_owed=round(owed_all, 1), source=src).model_dump()


class OwedItem(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Literal["plate", "perform", "face", "lipsync"]
    layer: str
    name: str
    queue: bool                                    # Perform the owed layers ▶ queues it; False: listed, `why` says why not
    after: bool = False                            # queued after the layer's performance (its matte), not now
    why: str | None = None
    seconds: float | None = None                   # its cost: this final's measured batches, else the queue's estimate (D60)


class FinalOwed(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    final_id: str
    items: list[OwedItem]
    seconds: float                                 # what the queued items cost together
    band: list[float]                              # D164 (E45): the head sizes the face pass is owed for — the head box's side in the frame, px


class FromTake(BaseModel):
    """RS6a: the shot version whose take becomes a final (its current clip unless one is named)."""
    model_config = ConfigDict(extra="forbid")
    shot_id: str
    version: str
    clip_id: str | None = None
    name: str | None = Field(None, max_length=120)


class Rebuilt(BaseModel):
    final: Final
    redo: list[str]                                # the layers made again (their part of the scene changed); the rest kept as made


@router.post("/finals/{fid}/rebuild", response_model=Rebuilt)
async def final_rebuild(svc: Svc, fid: str, body: FinalCreate):
    """PO1b (D204, proto02 08 §7.2): the shot's layered build made again from the scene in place — the same final (one Post per shot):
    the layers whose part of the scene kept its stamp keep their performance, the others take their new passes and owe their making again,
    the assembly is owed; the composition keeps every edit and brings the new build in once it is assembled (POST …/draft)."""
    ws, _, _ = svc.require_project()
    f0 = await asyncio.to_thread(FinalStore(ws).get, fid)
    if f0 is None:
        raise HTTPException(404, f"final {fid} not found")
    if body.stage_id != f0.stage_id:
        raise HTTPException(422, "a rebuild reads the final's own scene")
    st = await asyncio.to_thread(StageStore(ws).get, body.stage_id)
    if st is None:
        raise HTTPException(404, "stage not found")
    if body.camera_id not in [c.id for c in st.cameras]:
        raise HTTPException(422, f"camera {body.camera_id} is not in the stage")
    for x in body.layers:
        if x.kind not in LAYER_PASSES:
            raise HTTPException(422, f"layer {x.id}: a layer is a plate, a figure, a prop, the shadows or a view layer")
    data, passes, keypoints, wholebody = _made(ws, st, body)
    try:
        f, redo = await asyncio.to_thread(FinalStore(ws).rebuild, fid, data, passes, keypoints, wholebody)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return {"final": f.model_dump(), "redo": redo}


def _take_of(ws: Any, shot_id: str, version: str, clip_id: str | None) -> tuple[Any, Any, Any, list[Path], Any]:
    """RS6a → PO1a: a shot version's take checked for a final — the version open and on a scene, the clip one of its takes (its current clip
    unless one is named), at a final's rate and length, every frame on disk. Returns the shot, the version, the clip, its frames, the scene."""
    from ..clips import ClipStore
    from ..finals import MAX_FRAMES, TAKE_RATES
    from ..story import StoryStore
    s = StoryStore(ws).shot(shot_id)
    v = s.version(version) if s else None
    if s is None or v is None:
        raise KeyError("the shot version is gone")
    if v.state != "open":
        raise ValueError(f"version {v.id} is final — a new version takes it further")
    if not v.stage_id or not v.camera_id:
        raise ValueError("the shot has no scene yet — a take is composed on its shot's scene")
    cid = clip_id or v.clip_id
    clips = ClipStore(ws)
    clip = clips.get(cid) if cid else None
    if clip is None:
        raise ValueError("the shot has no take yet — Process makes one")
    if cid not in {t.id for t in v.takes if t.kind == "clip"} and cid != v.clip_id:
        raise ValueError("that clip is not a take of this shot version")
    if clip.model_id == "composition":
        raise ValueError("that clip is a render of the shot's Post, not a take — Clay › Process makes the draft")
    if int(round(clip.fps)) not in TAKE_RATES:
        raise ValueError(f"the take runs at {clip.fps:g} fps; a final is made at {' or '.join(map(str, TAKE_RATES))}")
    if not 2 <= clip.frames <= MAX_FRAMES:
        raise ValueError(f"the take has {clip.frames} frames; a final has 2 to {MAX_FRAMES}")
    stage = StageStore(ws).get(v.stage_id)
    if stage is None:
        raise ValueError("the shot's scene is gone")
    frames = [clips.frame_path(clip.id, i) for i in range(clip.frames)]
    missing = next((p for p in frames if not p.is_file()), None)
    if missing is not None:
        raise ValueError(f"the take's frames are not all on disk ({missing.name} is missing)")
    return s, v, clip, frames, stage


@router.post("/finals/from-take", response_model=Final)
async def final_from_take(svc: Svc, body: FromTake):
    """RS6a (D197, PG12): a final made from a shot version's take — a One pass, image-to-video or Speaking clip — so every shot reaches the
    compositor (Final), not only a Layered one. The take's frames are its one footage layer; its size and rate are the take's (16 or 24 fps:
    F16 is conformed to 24 at the render); the scene and camera are the version's. The composition is made from it next
    (`POST /finals/{fid}/composition`); its render becomes the version's clip."""
    ws, _, _ = svc.require_project()

    def run() -> Final:
        s, v, clip, frames, stage = _take_of(ws, body.shot_id, body.version, body.clip_id)
        name = body.name or f"{s.name} · the take"
        return FinalStore(ws).create_from_clip({"name": name, "stage_id": stage.id, "camera_id": v.camera_id, "stage_revision": stage.revision,
                                                "range": stage.range.model_dump(), "rate": int(round(clip.fps)), "size": {"w": clip.w, "h": clip.h},
                                                "frames": clip.frames, "shot_id": s.id, "shot_version": v.id, "from_clip": clip.id}, frames)
    try:
        f = await asyncio.to_thread(run)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return f.model_dump()


@router.get("/finals/{fid}/owed", response_model=FinalOwed)
async def final_owed(svc: Svc, fid: str):
    """D164 (E45): what the final still owes, in the order *Perform the owed layers ▶* queues it: its plate, the character layers not
    performed yet, then each character layer's face work (the face pass for a head in the band, lip-sync for a character with voiced
    lines). Each item has its cost, or is listed with why it is not queued."""
    from ..owed import FACE_BAND, owed_work
    ws, _, _ = svc.require_project()
    f = await asyncio.to_thread(FinalStore(ws).get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    if f.from_clip or f.from_graph:                                   # RS6a: a take's final owes nothing — it is the take; K4d: a graph's, its graph
        return FinalOwed(final_id=fid, items=[], seconds=0.0, band=list(FACE_BAND)).model_dump()
    plan = await final_plan(svc, fid)
    items = await asyncio.to_thread(owed_work, ws, svc.queue, f, {x["id"]: x["seconds_owed"] for x in plan["layers"]})
    return FinalOwed(final_id=fid, items=items, seconds=round(sum(float(i["seconds"] or 0.0) for i in items if i["queue"]), 1), band=list(FACE_BAND)).model_dump()


class OwedQueued(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: str
    layer: str
    job_id: str | None = None                      # None: queued after the layer's performance (its matte)


class OwedRefused(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: str
    layer: str
    why: str


class OwedRun(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    queued: list[OwedQueued]
    refused: list[OwedRefused]
    owed: FinalOwed


@router.post("/finals/{fid}/owed", response_model=OwedRun)
async def final_owed_run(svc: Svc, fid: str):
    """D164: *Perform the owed layers ▶*. Each character layer not performed yet is performed, with its face work asked for after its
    matte; the face work of the layers already performed is queued now. They run in turn (one GPU job at a time). The plate is the
    client's to queue first: Stage renders a picture plate in the browser."""
    from ..owed import queue_face_work
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = FinalStore(ws)
    before = await final_owed(svc, fid)
    queued: list[dict[str, Any]] = []
    refused: list[dict[str, Any]] = []
    for it in before["items"]:
        if it["kind"] == "plate" or not it["queue"]:
            continue
        try:
            if it["kind"] == "perform":
                then = any(x["layer"] == it["layer"] and x["kind"] in ("face", "lipsync") and x["queue"] for x in before["items"])
                r = await final_layer_run(svc, fid, it["layer"], RunBody(then_owed=then))
                queued.append({"kind": "perform", "layer": it["layer"], "job_id": r["job_id"]})
            elif it["after"]:                                                # under way, or just queued: its face work waits for its matte
                await asyncio.to_thread(store.update_layer, fid, it["layer"], then_owed=True)
                queued.append({"kind": it["kind"], "layer": it["layer"], "job_id": None})
            else:
                f = await asyncio.to_thread(store.get, fid)
                layer = next(x for x in f.layers if x.id == it["layer"])
                queued.append({"kind": it["kind"], "layer": it["layer"], "job_id": await queue_face_work(svc.queue, f, layer, it["kind"])})
        except HTTPException as e:
            refused.append({"kind": it["kind"], "layer": it["layer"], "why": str(e.detail)})
        except ValueError as e:
            refused.append({"kind": it["kind"], "layer": it["layer"], "why": str(e)})
    return {"queued": queued, "refused": refused, "owed": await final_owed(svc, fid)}


class BoxTrack(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    mode: Literal["auto", "keys", "none"]          # automatic, the author's keys, removed by hand
    keys: list[dict[str, float]]                   # the keys in force — the author's, or (automatic) the track's offered as keys
    offer: list[dict[str, float]]                  # the automatic track as keys (what a box added or reset by hand starts from)
    frames: list[list[float]]                      # per frame [x, y, w, h] in the frame's pixels, as the run will use them; [] none
    misses: list[int]                              # the frames where it leaves part of the figure (the head) out
    changed: bool                                  # the layer was performed (its face take made) with other boxes since


class LayerBoxes(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str
    status: str
    window: BoxTrack
    head: BoxTrack
    fit: str                                       # D164: the tracked head against the band — band, small, large, away, out


class FinalBoxes(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    final_id: str
    frames: int
    w: int
    h: int
    window: list[int]                              # D163: the window's own size (Wan's portrait) — its shape
    layers: list[LayerBoxes]


def _boxes(store: FinalStore, f: Final) -> dict:
    """D165: every character layer's window and head box — keys, the automatic offer, the frames as they will run, the misses, the changes."""
    from ..boxes import head_misses, head_track, layer_heads, layer_windows, sig, simplify, window_cuts, window_track
    from ..finals import WINDOW
    from ..owed import face_fit, head_stats
    w, h, n = f.size["w"], f.size["h"], f.frames
    out = []
    for x in f.layers:
        if x.kind != "figure" or not x.keypoints:
            continue
        kps = store.keypoints(f.id, x.id)
        wins = x.window if x.window is not None else layer_windows(x, kps, n, (w, h))
        heads = layer_heads(x, kps, n, w, h)
        w_offer, h_offer = simplify(window_track(kps, n), "h", h), simplify(head_track(kps, n, w, h), "side", h)
        mode = lambda keys: "auto" if keys is None else "keys" if keys else "none"  # noqa: E731
        shown = next((t for t in x.takes if t.get("id") == x.source), None)
        performed = x.status == "done" and x.frames_done == n
        out.append({"id": x.id, "name": x.name, "status": x.status, "fit": face_fit(head_stats(kps, w, h)),
                    "window": {"mode": mode(x.window_keys), "keys": x.window_keys or (w_offer if x.window_keys is None and wins else []), "offer": w_offer,
                               "frames": [[a, b, WINDOW[0] / s, WINDOW[1] / s] for a, b, s in wins], "misses": window_cuts(kps, wins),
                               "changed": bool(performed and x.window_sig and x.window_sig != sig(wins))},
                    "head": {"mode": mode(x.head_keys), "keys": x.head_keys or (h_offer if x.head_keys is None else []), "offer": h_offer,
                             "frames": [[a, b, s, s] for a, b, s in heads] if heads else [], "misses": head_misses(kps, heads),
                             "changed": bool(shown and shown.get("head_sig") and heads and shown["head_sig"] != sig(heads))}})
    return FinalBoxes(final_id=f.id, frames=n, w=w, h=h, window=list(WINDOW), layers=out).model_dump()


@router.get("/finals/{fid}/boxes", response_model=FinalBoxes)
async def final_boxes(svc: Svc, fid: str):
    """D165: the character layers' windows (D163) and head boxes (D118) as keyframed boxes — Performance's Windows view."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    return await asyncio.to_thread(_boxes, store, f)


class BoxesBody(BaseModel):
    window: Literal["auto", "keys", "none"] | None = None     # None: the window unchanged
    window_keys: list[dict[str, float]] = Field(default_factory=list)   # {frame, cx, cy, h} in the frame's pixels
    head: Literal["auto", "keys", "none"] | None = None       # None: the head box unchanged
    head_keys: list[dict[str, float]] = Field(default_factory=list)     # {frame, cx, cy, side}


@router.put("/finals/{fid}/layers/{lid}/boxes", response_model=FinalBoxes)
async def final_layer_boxes(svc: Svc, fid: str, lid: str, body: BoxesBody):
    """D165: a character layer's window and head box set by hand (keys), removed (none) or given back to the automatic rule (auto); its
    windows follow at once. Refused while the layer is being performed (its matte pastes back with the windows it was performed in)."""
    from ..boxes import clean, layer_windows
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f else None
    if f is None or layer is None:
        raise HTTPException(404, "final or layer not found")
    if layer.kind != "figure" or not layer.keypoints:
        raise HTTPException(422, "a window and a head box belong to a character layer with Stage's keypoints")
    patch: dict[str, Any] = {}
    try:
        if body.window is not None:
            if layer.status in ("queued", "running"):
                raise HTTPException(409, f"{layer.name} is being performed — its window changes after the performance (or cancel it)")
            patch["window_keys"] = None if body.window == "auto" else [] if body.window == "none" else clean(body.window_keys, "h", f.frames)
            if body.window == "keys" and not patch["window_keys"]:
                raise ValueError("a window set by hand needs at least one key")
        if body.head is not None:
            patch["head_keys"] = None if body.head == "auto" else [] if body.head == "none" else clean(body.head_keys, "side", f.frames)
            if body.head == "keys" and not patch["head_keys"]:
                raise ValueError("a head box set by hand needs at least one key")
    except ValueError as e:
        raise HTTPException(422, str(e))
    if "window_keys" in patch:
        kps = await asyncio.to_thread(store.keypoints, fid, lid)
        patch["window"] = layer_windows(layer.model_copy(update={"window_keys": patch["window_keys"]}), kps, f.frames, (f.size["w"], f.size["h"]))
    f = await asyncio.to_thread(store.update_layer, fid, lid, **patch)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return await asyncio.to_thread(_boxes, store, f)


class MatteBody(BaseModel):
    text: str | None = Field(None, max_length=120)  # what SAM 3 looks for in the layer's frames — none: what the layer keeps, else `person`
    threshold: float | None = Field(None, ge=0.05, le=0.95)   # RS6g (A32): how sure it must be — none: the layer's, else 0.4
    stray_cover: float | None = Field(None, ge=0.0, le=1.0)   # D238: the matte's check — none: the layer's, else 0.5
    stray_ratio: float | None = Field(None, ge=1.0, le=20.0)  # D238: none: the layer's, else 2.5


def widen_sides(sides: list[int] | None, w: int, h: int) -> list[int]:
    """D224 (PO4b): Widen's sides [left, top, right, bottom] checked against the Post's frame — none negative, at least 16 px in all, each
    axis at most half the frame again; each side made even (VACE's work size is a multiple of 16 — the room scales, the picture's place holds)."""
    if not sides or len(sides) != 4:
        raise ValueError("drag the frame's edges out first (Widen › Set the sides)")
    l, t, r, b = (max(0, int(round(v))) for v in sides)
    if l + t + r + b < 16:
        raise ValueError("drag the frame's edges out first: at least 16 px in all")
    if l + r > w * WIDEN_MAX + 0.5 or t + b > h * WIDEN_MAX + 0.5:
        raise ValueError(f"Widen reaches at most half the frame again on each axis: {int(w * WIDEN_MAX)} px across, {int(h * WIDEN_MAX)} px up and down")
    return [v - v % 2 for v in (l, t, r, b)]


PASS_HEAD = ("head_smooth", "head_conf", "head_min_px", "paste_grow", "paste_soft", "crop_edge", "below_grow", "below_soft")   # D238


class PassBody(BaseModel):
    """D118 (AE4a): a pass on the layer — the preset and its strength; a seed given is a re-run with another. AE4c: `face` and `lipsync`
    (the strength unused)."""
    preset: Literal["cleanup", "creative", "face", "lipsync", "detail", "repair", "widen"] = Field(   # D206 (PO3): detail; D207 (PO4a): repair; D224 (PO4b): widen
        "cleanup", description="A pass is a job that reads the layer's frames and writes a new version — a take — which the layer shows as its source; the original stays, and any take can be shown again or dropped. The composition keeps the layer's transforms, masks, effects and keys across a swap. Before compares nothing here: pick Original to see the layer as performed. A pass runs on the GPU like any job, one at a time; the Dock shows it. Face and Lip-sync run as several jobs (the talking head per line, the head in 77-frame batches, then the paste); the take lands after the last.", json_schema_extra=p("pass", choices={   # K1d: the tiles, their hints and each pass's own strength
            "cleanup": ("Clean up", "Wan 2.2's low-noise expert over the layer at a low strength: cleaner hands and surfaces (E24 A2); about 15 min for 81 frames", {"strength": 0.1}),
            "creative": ("Creative", "LTX-2.3 locked to the layer's Stage depth: a repaint of the surfaces — for creative upgrades, it distorts (E24 C3); about 2 min", {"strength": 0.35}),
            "face": ("Face", "The head tracked from the Stage's keypoints, rendered at 512 px by Wan Animate from the character's reference and pasted back under a "
                     "grown, feathered mask: a sharp, recognisable face (E29b); the layer's matte follows; about 5 min for 77 frames, in batches. Over everything "
                     "below: the person you click, their pose read from the picture first (D208)", {"strength": 0.5}),
            "detail": ("Detail", "LTX-2.5's DFR detail stage over the picture from this layer down (E70): the motion kept, finer faces, hands and textures at about "
                       "0.9 MP — the first time the Post grows to that size; generative, it can change a small design detail: compare it, hide it; about a minute "
                       "for a Draft shot", {"strength": 0.5}),
            "repair": ("Repair", "Wan 2.2 Fun VACE paints a still area out of the picture from this layer down (E68f): draw the area on the frame, say what is there "
                       "instead; only the area changes, the rest of the shot as it is; about 3 min a piece of 81 frames", {"strength": 0.1}),
            "widen": ("Widen", "Wan 2.2 Fun VACE paints room beyond the frame around the picture from this layer down (E68f): drag the frame's edges out, up to "
                      "half again on each axis; the step is a layer bigger than the frame, the picture exactly in its middle — move or scale it to reframe; about "
                      "3 min a piece of 81 frames", {"strength": 0.1}),
            "lipsync": ("Lip-sync", "The face pass with the lines attached to this layer: a talking head of the reference per line (S2V, English) drives the mouth; "
                        "about 10 min per line window plus the face pass. Attach a line first (Layers › Attach a line…)", {"strength": 0.5})}))
    area: list[float] | None = Field(None, min_length=4, max_length=4, json_schema_extra=p("area"),   # D207: Repair's box [x, y, w, h] in the Post's pixels
        description="The area stays where it is over the whole shot (a still box): draw it around what should go and a little more. Say in the words what is "
        "there instead — a wall, the street, the sky. VACE paints the area over the picture from this layer down; everything outside it stays exactly as it "
        "was. A long shot runs in pieces of 81 frames, each one continued from the end of the last.")
    widen: list[int] | None = Field(None, min_length=4, max_length=4, json_schema_extra=p("sides"),   # D224 (PO4b): Widen's room [left, top, right, bottom] in the Post's pixels
        description="Drag the frame's edges out on the viewer, each on its own, or keep them even (the same share on every side, the shape kept). Up to half "
        "the frame again on each axis. VACE paints the room around the picture from this layer down; the step is a layer bigger than the frame with the "
        "picture exactly in its middle, so nothing changes until you move or scale it — the room is there to reframe or pan. Say in the words what lies "
        "beyond, or leave them for the picture's own continuation.")
    strength: float = Field(0.10, ge=0.02, le=0.9, json_schema_extra=p("strength", step=0.05),
                            description="How much the pass is let change the picture (0.02–0.9). Each pass starts at its own.")
    seed: int | None = Field(None, json_schema_extra=p("seed"), description="The pass's seed. Blank: the layer's.")
    mouth: Literal["head", "model"] = Field("head", json_schema_extra=p("mouth", choices={   # AE4d (lipsync)
        "head": ("talking head", "A talking head of the reference speaks the line (S2V) and drives the mouth as Wan Animate's face video (E29b L2h)"),
        "model": ("the model", "LatentSync 1.5 redraws the mouth on the rendered head (E29b L3a: the most natural to the eye)")}),
        description="Two ways to move the mouth. The talking head: S2V speaks the line as a close-up of the reference and Wan Animate follows that face (the "
        "mouth can look exaggerated at this size). The model: the head is rendered calm, then LatentSync redraws the mouth from the line — a separate tool "
        "in its own venv, the engine stopped while it runs; full variant only (its weights are OpenRAIL++).")
    scope: Literal["layer", "below"] = Field("layer", json_schema_extra=p("runs over", choices={   # AE4e: this layer's frames, or the stack from this layer down
        "layer": ("this layer", "The pass over this layer's own frames; its take becomes the layer's source"),
        "below": ("everything below", "The pass over the picture as composited from this layer down, frozen as a processing layer above it (stale when a layer below changes)")}),
        description="This layer: the pass reads the layer's frames and writes a take it shows. Everything below: the composition is rendered with only this "
        "layer and the ones under it, the pass runs over that picture, and the result sits above this layer as a step (a layer of its own) — the layers "
        "below stay editable, the step reads stale when one of them changes. Each run is a new step; the earlier ones are kept, switched off. Clean up, "
        "Creative and Face run both ways (Face over everything below on the person you pick); Detail and Repair only over everything below; Lip-sync needs "
        "a character layer.")
    words: str | None = Field(None, max_length=1000, json_schema_extra=p("words"),   # RS6f (B25); blank: the pass's own sentence (/capabilities.stage.passes)
        description="What the pass is told. Blank: the pass's own sentence, shown in the field — the same scene sharper for Clean up and Creative, a calm "
        "face for the face pass, the line spoken for lip-sync.")
    pick: list[float] | None = Field(None, min_length=3, max_length=3, json_schema_extra=p("person"),   # D208 (PO5b): the head clicked [x, y, frame]
        description="Click the head of the person whose face to make, at a frame where it shows. The pose reader reads everyone's pose over the shot first; "
        "the person is followed from your click both ways — the nearest head each frame. Their head is then rendered at 512 px by Wan Animate in batches "
        "and pasted back over the picture under its own outline: only the head changes.")
    ref_asset: str | None = Field(None, json_schema_extra=p("face from"),   # D208: the character's picture from the Bin; none: the person's own face
        description="Drop a picture of the character here from the Bin — a portrait or their sheet: the face in it is found and becomes the head's "
        "reference. Without one, the person's own face at the picked frame is the reference: the face sharpened as it is.")
    speaker: str | None = Field(None, max_length=80, json_schema_extra=p("the lines of"),   # PO5c (D218): Lip-sync over everything below — whose laid lines
        description="Whose lines move the mouth: the lines of that character laid on the lanes, at their places there (move a line on its lane to "
        "time it). Blank when only one speaker's lines are laid.")

    # D238: the face and lip-sync passes' head (heads.py) — the defaults E29b's and D208's
    head_smooth: int = Field(9, ge=1, le=49, json_schema_extra=p("head box smoothed over", step=2, unit="frames", more=True),
                             description="Face and Lip-sync: the head box's centre and side smoothed over this many frames (9).")
    head_conf: float = Field(0.3, ge=0.05, le=0.95, json_schema_extra=p("head sureness", step=0.05, more=True),
                             description="How sure the head's points must be for the person picked to be found (0.3).")
    head_min_px: float = Field(48.0, ge=8.0, le=512.0, json_schema_extra=p("smallest head", step=4, unit="px", more=True),
                               description="The head box's smallest side (48 px): a smaller head is crop-limited, not owed a pass.")
    paste_grow: float = Field(0.06, ge=-0.2, le=0.5, json_schema_extra=p("paste grown by", step=0.01, more=True),
                              description="The head pasted back under its silhouette grown by this share of the box (6 %) …")
    paste_soft: float = Field(0.04, ge=0.0, le=0.5, json_schema_extra=p("paste feathered by", step=0.01, more=True),
                              description="… and feathered by this share (4 %).")
    crop_edge: float = Field(0.12, ge=0.0, le=0.5, json_schema_extra=p("crop edge", step=0.01, more=True),
                             description="The crop's rounded-square feather (12 %): the paste never reaches its hard edge.")
    below_grow: float = Field(-0.03, ge=-0.3, le=0.3, json_schema_extra=p("over all below: grown by", step=0.005, more=True),
                              description="Over everything below (D208): the head's silhouette pulled in (−3 %) …")
    below_soft: float = Field(0.012, ge=0.0, le=0.3, json_schema_extra=p("over all below: feathered by", step=0.002, more=True),
                              description="… and feathered (1.2 %), so the render's shaded edge is not pasted.")

class SourceBody(BaseModel):
    take: str | None = None                        # the take the layer shows; None: its original frames


class FinalAndComposition(BaseModel):
    final: Final
    composition: Composition | None = None


class ComposeBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    rebase: bool = False                           # K4e: the draft graph's output in place of the layers kept from before


@router.post("/story/shots/{sid}/versions/{vid}/post/compose", response_model=FinalAndComposition)
async def shot_post_compose(svc: Svc, sid: str, vid: str, body: ComposeBody | None = None):
    """K4d (D210, proto03 14): the version's composition written from its Post graph — the final made the first time (a step layer per node
    of the graph's chain, the draft at the bottom, nothing copied) and its composition with it; after that the same final brought up to the
    graph as it stands and its composition rewritten in place: each step's layer pointed at its node's frames now, the edits on it kept,
    a step added or gone followed. One Post per shot version. K4e: a final made a graph from before keeps its draft's layers until `rebase`."""
    from ..nodegraph.chain import chain
    rebase = bool(body and body.rebase)
    from ..story import StoryStore
    ws, _, _ = svc.require_project()
    store, cs = FinalStore(ws), CompositionStore(ws)

    def run() -> tuple[Final, bool]:
        s = StoryStore(ws).shot(sid)
        if s is None:
            raise KeyError(f"no shot {sid}")
        v = s.version(vid)
        if not v.post_graph_id:
            raise ValueError("the shot has no Post graph yet — make it first")
        f = next((x for x in store.list() if x.from_graph == v.post_graph_id and x.shot_id == sid), None)
        layers = chain(ws.path, v.post_graph_id, above_draft=bool(f and f.draft_kept and not rebase))
        if f is not None:
            return store.set_graph(f.id, layers, rebase=rebase), False
        if rebase:
            raise ValueError("the shot has no Post written from its graph yet")
        stage = StageStore(ws).get(v.stage_id) if v.stage_id else None
        data = {"name": f"{s.name} · post", "stage_id": v.stage_id or "", "camera_id": v.camera_id or "", "stage_revision": stage.revision if stage else 0,
                "range": stage.range.model_dump() if stage else {"start": 0, "end": 0}, "shot_id": s.id, "shot_version": v.id, "from_graph": v.post_graph_id}
        return store.create_from_graph(data, layers), True
    try:
        f, new = await asyncio.to_thread(run)
        has = (await asyncio.to_thread(cs.get, f)) is not None
        c = await (asyncio.to_thread(cs.regraph, f, svc.effectcraft, rebase) if has and not new else asyncio.to_thread(cs.make, f, svc.effectcraft))
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    svc.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return {"final": f.model_dump(), "composition": c.model_dump()}


class MadeGraph(BaseModel):
    final: Final
    composition: Composition | None = None
    graph_id: str
    left: list[str] = Field(default_factory=list)  # steps left as they were (no node for them yet: Lip-sync)


@router.post("/finals/{fid}/graph", response_model=MadeGraph)
async def final_make_graph(svc: Svc, fid: str):
    """K4e (D210, proto03 14): *Make it a graph* — a final made before K4 converted in place, offered and never forced: its steps over
    everything below become nodes of its shot version's Post graph (each holding what it made, the earlier attempts its earlier takes, the
    settings from the jobs that made them), chained in the stack's order over the draft; the composition stays the file it is (every edit,
    every layer, the same pixels); the draft stays its layers until the draft graph's output is asked for. The version's draft and Post
    graphs are made when it has none. A snapshot (with the final's record) is kept first."""
    from ..post_graph import make_graph
    from ..story import StoryStore
    from .story import DraftBody, PostBody, shot_draft, shot_post
    ws, _, _ = svc.require_project()
    f = await asyncio.to_thread(FinalStore(ws).get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    if not f.shot_id:
        raise HTTPException(422, "this final is no shot's — a graph is a shot version's")
    s = await asyncio.to_thread(StoryStore(ws).shot, f.shot_id)
    if s is None:
        raise HTTPException(404, "the final's shot is gone")
    vid = f.shot_version or s.current
    try:
        v = s.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    if not v.post_graph_id:
        if not v.draft_graph_id:
            try:
                await shot_draft(svc, s.id, vid, DraftBody(starter="own"))
            except HTTPException:
                await shot_draft(svc, s.id, vid, DraftBody(starter="empty"))
        made = await shot_post(svc, s.id, vid, PostBody())
        gid = next(x["post_graph_id"] for x in made["versions"] if x["id"] == vid)
    else:
        gid = v.post_graph_id

    def job_of(jid: str) -> dict[str, Any] | None:
        j = svc.queue.get(jid) if svc.queue is not None else None
        return j.model_dump() if j is not None else None
    try:
        f2, c, g, left = await asyncio.to_thread(make_graph, ws, svc.effectcraft, f, lambda: gid, job_of)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    svc.hub.broadcast("final.updated", {"id": f2.id, "revision": f2.revision})
    svc.hub.broadcast("graph.updated", {"id": g.id, "event": "updated", "revision": g.revision})
    return {"final": f2.model_dump(), "composition": c.model_dump() if c else None, "graph_id": g.id, "left": left}


class FinalLine(BaseModel):
    """D118 (AE4b): a voiced line of the shot's Dialogue nodes, with the final's layer its speaker's character performs (None: none)."""
    node_id: str
    index: int
    speaker: str | None = None
    speaker_name: str | None = None
    text: str = ""
    audio_asset_id: str
    duration_s: float | None = None
    layer_id: str | None = None


class FinalLines(BaseModel):
    items: list[FinalLine]


class AudioBody(BaseModel):
    asset_id: str                                  # the line's audio asset
    layer_id: str | None = None                    # the final's layer the line belongs to
    node_id: str | None = None
    index: int | None = None
    t: float = 0.0                                 # where the line starts in the shot (seconds)


class JobQueued(BaseModel):
    job_id: str


@router.put("/finals/{fid}/plate/run", response_model=Final)
async def final_plate_run(svc: Svc, fid: str, body: PlateRun):
    """RS6h (D197 G2, A28 · A29): the plate's path and Fills settings, kept on the plate layer — the next generated plate and the next
    keyframe Fill run them (a plate already made stays as it is)."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None or not any(x.id == "plate" for x in f.layers):
        raise HTTPException(404, "final or plate not found")
    f = await asyncio.to_thread(store.update_layer, fid, "plate", plate_run=body)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


@router.post("/finals/{fid}/layers/{lid}/matte", response_model=JobQueued)
async def final_layer_matte(svc: Svc, fid: str, lid: str, body: MatteBody):
    """PS5d: matte a performed character layer again (SAM 3 by text on its frames) — it runs by itself after the layer's last batch."""
    from ..finals import FINAL_LAYER_SURFACE
    from ..origin import JobOrigin
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f else None
    if f is None or layer is None:
        raise HTTPException(404, "final or layer not found")
    if layer.kind != "figure" or layer.frames_done != f.frames:
        raise HTTPException(422, "a performed character layer is matted")
    from ..boxes import sig as boxes_sig
    if layer.window and layer.window_sig and layer.window_sig != boxes_sig(layer.window):   # K: the take was made in other windows — pasted back shifted
        raise HTTPException(409, "the layer's windows changed since it was performed — perform it again, then matte it")
    from ..finals import MatteSettings
    kept = layer.matte or MatteSettings()                                         # RS6g (A32): the form's, kept on the layer
    ms = MatteSettings(text=(body.text or "").strip() or kept.text, threshold=body.threshold if body.threshold is not None else kept.threshold,
                       stray_cover=body.stray_cover if body.stray_cover is not None else kept.stray_cover,
                       stray_ratio=body.stray_ratio if body.stray_ratio is not None else kept.stray_ratio)   # D238
    if ms != kept or layer.matte is None and (body.text is not None or body.threshold is not None or body.stray_cover is not None or body.stray_ratio is not None):
        f = await asyncio.to_thread(store.update_layer, fid, lid, matte=ms)
    try:
        from ..recipes import matte_mode
        jobs = svc.queue.submit({"kind": "matte_sequence", "final_id": fid, "layer_id": lid, "text": ms.text, "threshold": ms.threshold, "mode": matte_mode(svc.app.settings.variant)},
                                origin=JobOrigin(suite="stage", surface=FINAL_LAYER_SURFACE, ref=fid, payload={"layer": lid, "matte": True}))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    f = await asyncio.to_thread(store.add_job, fid, lid, jobs[0].id, status="running", error=None)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return {"job_id": jobs[0].id}


def laid_lines(ws: Any, cs: Any, f: Any, c: Any, speaker: str | None) -> tuple[str, list[dict[str, Any]]]:
    """PO5c (D218): a speaker's lines as laid on the composition's lanes — each line's audio (project-relative), where it plays on the shot
    and from where in its file. Blank `speaker`: the one speaker whose lines are laid (refused when there are several, or none)."""
    laid = [t for t in cs.audio_timing(f, c) if t.get("path")]
    speakers = sorted({t.get("speaker") for t in laid if t.get("speaker")})
    if not laid:
        raise HTTPException(422, "no line is laid on the lanes yet — Voice and lip-sync › Lay the lines first")
    if speaker is None:
        if len(speakers) != 1:
            raise HTTPException(422, f"say whose lines move the mouth: {len(speakers)} speakers have lines laid" if speakers else "the laid lines have no speaker: give each line its speaker in the Flow")
        speaker = speakers[0]
    mine = [t for t in laid if t.get("speaker") == speaker]
    if not mine:
        raise HTTPException(422, "that character has no line laid on the lanes")
    root = Path(ws.path)
    return speaker, [{"path": Path(t["path"]).resolve().relative_to(root.resolve()).as_posix(), "t_in": float(t["in"]), "t_out": float(t["out"]),
                      "start": float(t.get("start", 0.0)), "text": t.get("text") or "", "asset_id": t.get("asset_id")} for t in mine]


@router.post("/finals/{fid}/layers/{lid}/pass", response_model=JobQueued)
async def final_layer_pass(svc: Svc, fid: str, lid: str, body: PassBody):
    """D118 (AE4a): a pass on the layer's frames — Clean up (Wan 2.2's low-noise expert at a low strength) or Creative (LTX-2.3 locked to
    the layer's depth) — as a GPU job; its result becomes a take the layer shows. A character layer or the plate (a prop's RGBA comes later).
    AE4c: Face and Lip-sync on a character layer with keypoints and a matte — a chain of jobs (the talking head per line window for
    Lip-sync, then Wan Animate on the head crop in batches), the last of which pastes the heads back and records the take."""
    from ..finals import FINAL_LAYER_SURFACE
    from ..models import registry
    from ..origin import JobOrigin
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == lid), None) if f else None
    step = next((p for p in f.processing if p.id == lid), None) if f and body.scope == "below" else None   # PO2a (R3): a step on a step
    if f is None or (layer is None and step is None):
        raise HTTPException(404, "final or layer not found")
    if body.scope == "below":                                         # AE4e: the stack from this layer down — any layer the composition has
        c0 = await asyncio.to_thread(CompositionStore(ws).get, f)
        if c0 is None or not any(cl.id == lid for cl in c0.layers):
            raise HTTPException(422, "make the composition first (Open in Final): the pass over the stack below renders it")
    elif body.preset in ("detail", "repair", "widen"):
        raise HTTPException(422, f"{body.preset.title()} runs over everything below: pick a layer and run it from there")
    elif layer is None:
        raise HTTPException(404, "final or layer not found")
    elif layer.kind not in ("figure", "plate"):
        raise HTTPException(422, "a pass runs on a character layer or the plate for now")
    elif layer.frames_done != f.frames:
        raise HTTPException(422, f"{layer.name} has no frames yet — make the layer first")
    variant = svc.app.settings.variant
    seed = (layer.seed if layer is not None else 0) if body.seed is None else body.seed
    recipe: dict[str, Any] = {"kind": "layer_pass", "final_id": fid, "layer_id": lid, "preset": body.preset, "strength": body.strength, "seeds": [seed], "scope": body.scope}
    if body.preset in ("face", "lipsync"):                                  # D238: the head's rack rides on the recipe (every step of the chain)
        recipe["head"] = {k: float(getattr(body, k)) for k in PASS_HEAD}
    payload: dict[str, Any] = {"layer": lid, "pass": body.preset, "strength": body.strength, "scope": body.scope}
    if body.preset in ("face", "lipsync") and body.scope == "below":     # D208 (PO5b): on the person picked — the pose read first, then the head; PO5c (D218): Lip-sync too
        from ..fsio import new_id
        reader = next((s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector") and registry.offered(s, variant)), None)
        if reader is None or not any(registry.offered(s, variant) for s in registry.animate_specs()):
            raise HTTPException(422, "the face over everything below needs SDPose and Wan Animate in this build")
        cs = CompositionStore(ws)
        c0 = await asyncio.to_thread(cs.get, f)
        assert c0 is not None
        W, H = cs.post_size(f, c0)
        if not body.pick or not (0 <= body.pick[0] < W and 0 <= body.pick[1] < H and 0 <= body.pick[2] < f.frames):
            raise HTTPException(422, "pick the person first: click their head on the frame")
        if body.ref_asset:
            a = await asyncio.to_thread(svc.catalogue.get, body.ref_asset) if svc.catalogue else None
            if a is None or a.kind != "image":
                raise HTTPException(422, "the character's picture is not an image in the Bin")
        if body.preset == "lipsync":                                    # PO5c (D218): the speaker's lines as laid on the lanes
            if body.mouth == "model":                                   # AE4d: the lip-sync model on the rendered heads
                from ..lipsync import lipsync_available
                why = lipsync_available(svc.app.settings)
                if why:
                    raise HTTPException(422, why)
            elif not any(registry.offered(s, variant) for s in registry.lipsync_specs()):
                raise HTTPException(422, "Lip-sync needs the talking-head model (S2V) in this build")
            speaker, lines = await asyncio.to_thread(laid_lines, ws, cs, f, c0, body.speaker)
            recipe |= {"lines": lines, "speaker": speaker, "mouth": body.mouth}
            payload |= {"speaker": speaker, "mouth": body.mouth}
        take_id = new_id("take")
        recipe |= {"model_id": reader.id, "step": {"take_id": take_id, "stage": "read", "k": 0}, "pick": [float(body.pick[0]), float(body.pick[1]), int(body.pick[2])],
                   "ref_asset": body.ref_asset, "strength": 0.10}
        payload |= {"take": take_id, "pick": recipe["pick"], "ref_asset": body.ref_asset, "strength": 0.10}
    elif body.preset in ("face", "lipsync"):                              # AE4c (E29b): the head as its own layer, in steps (D164: owed.py's, shared)
        from ..owed import face_recipe
        try:
            fr, fp = await asyncio.to_thread(face_recipe, ws, svc.app.settings, store, f, layer, body.preset, body.mouth, seed, svc.queue.live_take_ids() if svc.queue else set())
        except ValueError as e:
            raise HTTPException(422, str(e))
        recipe |= {"model_id": fr["model_id"], "step": fr["step"], "mouth": fr["mouth"]}
        payload["take"], payload["mouth"] = fp["take"], body.mouth
    elif body.preset == "detail":                                        # D206 (PO3): DFR over everything below — the Post grows first
        from ..compositions import detail_size
        spec = next((s for s in registry.SPECS.values() if s.recipes.detail and registry.offered(s, variant)), None)
        if spec is None:
            raise HTTPException(422, "Detail's model (LTX-2.5) is not in this build")
        if f.frames > int(spec.recipes.detail_frames or 257):
            raise HTTPException(422, f"Detail runs on at most {spec.recipes.detail_frames} frames; this shot has {f.frames}")
        cs = CompositionStore(ws)
        c0 = await asyncio.to_thread(cs.get, f)
        assert c0 is not None                                         # the scope's check above
        px = int(spec.recipes.detail_px or 901120)
        size = detail_size(*cs.post_size(f, c0), px)
        if size[0] * size[1] > px * 1.1:
            raise HTTPException(422, f"the Post is {size[0]}×{size[1]}: larger than Detail runs on this card (≈ {px / 1e6:.1f} MP, E68h)")
        try:
            await asyncio.to_thread(cs.grow, f, svc.effectcraft, size)
        except EffectCraftError as e:
            raise _ec_error(e)
        recipe["model_id"] = spec.id
        recipe["strength"] = payload["strength"] = float(spec.recipes.detail_strength or 0.5)   # the IC-LoRA's (the step's record and label say it)
    elif body.preset == "repair":                                        # D207 (PO4a): VACE paints the area out of everything below
        spec = next((s for s in registry.SPECS.values() if s.recipes.repair and registry.offered(s, variant)), None)
        if spec is None:
            raise HTTPException(422, "Repair's model (Wan 2.2 Fun VACE) is not in this build")
        cs = CompositionStore(ws)
        c0 = await asyncio.to_thread(cs.get, f)
        assert c0 is not None
        W, H = cs.post_size(f, c0)
        x, y, aw, ah = body.area or (0.0, 0.0, 0.0, 0.0)
        x, y = max(0.0, x), max(0.0, y)
        aw, ah = min(aw, W - x), min(ah, H - y)
        if aw < 8 or ah < 8:
            raise HTTPException(422, "draw the area to repair on the frame first (at least 8 px a side, inside the picture)")
        recipe |= {"model_id": spec.id, "area": [x, y, aw, ah]}                # strength unused: VACE paints the area whole
        payload["area"] = recipe["area"]
    elif body.preset == "widen":                                         # D224 (PO4b): VACE paints room beyond the frame
        spec = next((s for s in registry.SPECS.values() if s.recipes.repair and registry.offered(s, variant)), None)
        if spec is None:
            raise HTTPException(422, "Widen's model (Wan 2.2 Fun VACE) is not in this build")
        cs = CompositionStore(ws)
        c0 = await asyncio.to_thread(cs.get, f)
        assert c0 is not None
        W, H = cs.post_size(f, c0)
        try:
            sides = widen_sides(body.widen, W, H)
        except ValueError as e:
            raise HTTPException(422, str(e))
        recipe |= {"model_id": spec.id, "widen": sides}                       # strength unused: VACE paints the room whole
        payload["widen"] = sides
    else:
        graph = "wan22" if body.preset == "cleanup" else "ltx23"
        spec = next((s for s in registry.video_specs() if s.graph == graph and registry.offered(s, variant) and (graph != "ltx23" or s.recipes.guide_lora)), None)
        if spec is None:
            raise HTTPException(422, f"the {body.preset} pass's model is not in this build")
        recipe["model_id"] = spec.id
    if body.words and body.words.strip():                              # RS6f: the author's words, carried through a face pass's steps
        recipe["prompt_text"] = body.words.strip()
        payload["words"] = recipe["prompt_text"]
    try:
        jobs = svc.queue.submit(recipe, origin=JobOrigin(suite="stage", surface=FINAL_LAYER_SURFACE, ref=fid, payload=payload))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    if layer is not None:                                             # PO2a: a step on a step rides on the final (its origin), no layer's list
        f = await asyncio.to_thread(store.add_job, fid, lid, jobs[0].id)
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return {"job_id": jobs[0].id}


@router.delete("/finals/{fid}/processing/{pid}", response_model=FinalAndComposition)
async def final_processing_remove(svc: Svc, fid: str, pid: str):
    """D118 (AE4e): a processing layer dropped from the final (its frames too); the composition takes its layer out."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    try:
        f = await asyncio.to_thread(store.remove_processing, fid, pid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    cs = CompositionStore(ws)
    c = await asyncio.to_thread(cs.get, f)
    if c is not None:
        try:
            c = await asyncio.to_thread(cs.sync_sources, f, svc.effectcraft)
        except EffectCraftError as e:
            raise _ec_error(e)
        except (KeyError, ValueError) as e:
            raise HTTPException(422, str(e))
    return {"final": f.model_dump(), "composition": c.model_dump() if c else None}


class Redraft(BaseModel):
    """PO1a: the take to bring in (the shot version's current clip unless one is named)."""
    model_config = ConfigDict(extra="forbid")
    clip_id: str | None = None


@router.post("/finals/{fid}/draft", response_model=FinalAndComposition)
async def final_redraft(svc: Svc, fid: str, body: Redraft):
    """PO1a (D204): Post's draft brought up to the shot's new take in place — the final made from a take takes the new take's frames (its
    size, rate and length), its composition keeps every edit and every layer above the footage; the takes made on the old frames are
    retired (kept, marked) and the processing layers read stale. Never a new final: one Post per shot. PO1b: a layered final's composition
    takes its rebuilt, re-assembled layers the same way (CompositionStore.relayer)."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)

    def run() -> tuple[Final, str | None]:
        f = store.get(fid)
        if f is None:
            raise KeyError(f"final {fid} not found")
        if f.from_graph:                                                   # K4d: a graph's final follows its Post graph as it stands
            from ..nodegraph.chain import chain
            return store.set_graph(fid, chain(ws.path, f.from_graph, above_draft=f.draft_kept)), None
        if not f.from_clip:                                                # PO1b: a layered build is brought in as it was assembled
            if not f.assembled_at:
                raise ValueError("the layered build is not assembled yet — Clay › Process assembles it")
            return f, None
        if not f.shot_id or not f.shot_version:
            raise ValueError("only a shot's Post made from a take takes a new take in place")
        _, _, clip, frames, _ = _take_of(ws, f.shot_id, f.shot_version, body.clip_id)
        if clip.id == f.from_clip:
            raise ValueError("that take is the draft already")
        CompositionStore(ws).snapshot(f, svc.effectcraft, "before the new draft came in")    # PO2d: kept before its frames go
        return store.redraft(fid, clip.id, frames, {"w": clip.w, "h": clip.h}, int(round(clip.fps)))
    try:
        f, _ = await asyncio.to_thread(run)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    cs = CompositionStore(ws)
    c = await asyncio.to_thread(cs.get, f)
    if c is not None:
        try:
            c = await asyncio.to_thread(cs.regraph if f.from_graph else cs.redraft if f.from_clip else cs.relayer, f, svc.effectcraft)
        except EffectCraftError as e:
            raise _ec_error(e)
        except (KeyError, ValueError) as e:
            raise HTTPException(422, str(e))
    return {"final": f.model_dump(), "composition": c.model_dump() if c else None}


@router.post("/finals/{fid}/layers/{lid}/source", response_model=FinalAndComposition)
async def final_layer_source(svc: Svc, fid: str, lid: str, body: SourceBody):
    """D118: the take the layer shows (None: its original frames); the composition, when there is one, swaps the layer's footage."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    try:
        f = await asyncio.to_thread(store.set_source, fid, lid, body.take)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    cs = CompositionStore(ws)
    c = await asyncio.to_thread(cs.get, f)
    if c is not None and any(x.id == lid for x in c.layers):
        try:
            c = await asyncio.to_thread(cs.set_source, f, svc.effectcraft, lid, body.take)
        except EffectCraftError as e:
            raise _ec_error(e)
        except (KeyError, ValueError) as e:
            raise HTTPException(422, str(e))
    return {"final": f.model_dump(), "composition": c.model_dump() if c else None}


@router.delete("/finals/{fid}/layers/{lid}/takes/{take}", response_model=FinalAndComposition)
async def final_layer_take_delete(svc: Svc, fid: str, lid: str, take: str):
    """D118: a take dropped; the layer falls back to its original frames when it showed this one (the composition follows)."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    before = await asyncio.to_thread(store.get, fid)
    was = next((x.source for x in before.layers if x.id == lid), None) if before else None
    try:
        f = await asyncio.to_thread(store.remove_take, fid, lid, take)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    cs = CompositionStore(ws)
    c = await asyncio.to_thread(cs.get, f)
    if c is not None and was == take and any(x.id == lid for x in c.layers):
        try:
            c = await asyncio.to_thread(cs.set_source, f, svc.effectcraft, lid, None)
        except EffectCraftError as e:
            raise _ec_error(e)
    return {"final": f.model_dump(), "composition": c.model_dump() if c else None}


@router.post("/finals/{fid}/assemble", response_model=JobQueued)
async def final_assemble(svc: Svc, fid: str):
    """PS5e: composite the final's layers into the shot (a CPU job): the plate under Stage's shadows, the props and the characters in
    depth order, each character on her shadow (D107); a clip, and a take on the Story shot it was made for."""
    from ..final_assembly import check_ready
    from ..origin import JobOrigin
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    missing = await asyncio.to_thread(check_ready, store, f)
    matting = [j for j in svc.queue.jobs.values() if j.status not in ("done", "failed", "cancelled") and j.recipe.get("kind") == "matte_sequence"
               and j.recipe.get("final_id") == fid]
    if matting:                                                        # review K89: a matte still running — its folder may hold the last one's frames
        missing.append(f"{len(matting)} matte{'s are' if len(matting) != 1 else ' is'} still being made")
    if missing:
        raise HTTPException(422, "not ready: " + "; ".join(missing))
    try:
        jobs = svc.queue.submit({"kind": "assemble_final", "final_id": fid}, origin=JobOrigin(suite="stage", surface="final_assemble", ref=fid))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id}


@router.delete("/finals/{fid}", response_model=Deleted)
async def final_delete(svc: Svc, fid: str):
    """V43: the final's live jobs are cancelled (its layers' and every job made for it) and the EffectCraft session lets go of its
    composition before the folder goes."""
    ws, _, _ = svc.require_project()
    store = FinalStore(ws)
    f = await asyncio.to_thread(store.get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    if svc.queue is not None:
        mine = {j for x in f.layers for j in x.job_ids} | {j.id for j in svc.queue.jobs.values() if j.origin is not None and j.origin.ref == fid}
        for jid in sorted(mine):
            if svc.queue.job_live(jid):
                await svc.queue.cancel(jid)
    await asyncio.to_thread(svc.effectcraft.release, CompositionStore(ws).ecproj(fid))
    if not await asyncio.to_thread(store.delete, fid):
        raise HTTPException(404, "final not found")
    svc.hub.broadcast("final.updated", {"id": fid, "revision": -1})
    return {"deleted": fid}


# ---- AE1 (proto01_animate 20 §2, D114): the composition — the editable shot, an EffectCraft project beside the final ----------------
class CompositionCommand(BaseModel):
    id: str                                        # an EffectCraft engine command (layer.setBlendMode, layer.addMask, edit.undo …)
    params: dict[str, Any] = Field(default_factory=dict)


class CompositionProperty(BaseModel):
    layer: str | int                               # EffectCraft's layer id or name
    path: str                                      # transform/position, transform/opacity, effects/#1/blurriness …
    value: Any
    time: float | None = None                      # with a time: a keyframe there


class CompositionResult(BaseModel):
    result: Any
    composition: Composition


class MaskFromContent(BaseModel):
    """D116: a mask traced from the layer's visible content at `t`; with `follow`, keyed on every frame of the shot."""
    t: float = 0.0
    follow: bool = True
    tolerance: float = Field(1.5, ge=0.1, le=64.0)     # pixels: no point of the outline is farther than this from the polygon
    max_points: int = Field(160, ge=8, le=1000)


def _ec_error(e: EffectCraftError) -> HTTPException:
    return HTTPException(503 if "not built" in str(e) else 422, str(e))


class MatchBody(BaseModel):
    """PO6b (F10): the Colour layer, and the shot whose colour it is matched to."""
    layer: int = Field(description="The engine layer the match is written onto (the shot's Colour layer).")
    shot_id: str = Field(pattern=r"^sht_[A-Za-z0-9_]+$", description="The shot matched to: its Post's middle frame, else its clip's.")


class MatchShot(BaseModel):
    """PO6b: a shot the Colour layer can be matched to, and what its frame is read from."""
    shot_id: str
    name: str
    source: Literal["post", "clip"] = Field(description="post: its newest Post's composition; clip: its clip in use (no Post yet).")


class MatchShots(BaseModel):
    items: list[MatchShot]


def _match_source(ws, cs: CompositionStore, finals: list, sh, not_final: str):
    """What a shot's match frame is read from: its newest Post with a composition, else the clip of its version in use; None: nothing."""
    from ..clips import ClipStore
    mine = [x for x in finals if x.shot_id == sh.id and x.id != not_final and cs.get(x) is not None]
    if mine:
        return "post", max(mine, key=lambda x: x.created_at)
    v = next((v for v in sh.versions if v.id == sh.current), None)
    rec = ClipStore(ws).get(v.clip_id) if v is not None and v.clip_id else None
    return ("clip", rec) if rec is not None else None


def _shot_frame(ws, ec, shot_id: str, not_final: str) -> bytes:
    """A shot's middle frame as PNG: its newest Post (the composition, every layer shown), else its clip in use's master frame."""
    import io
    from PIL import Image
    from ..clips import ClipStore
    from ..story import StoryStore
    cs = CompositionStore(ws)
    sh = StoryStore(ws).shot(shot_id)
    if sh is None:
        raise KeyError(f"no shot {shot_id}")
    src = _match_source(ws, cs, FinalStore(ws).list(), sh, not_final)
    if src is None:
        raise ValueError("that shot has no Post and no clip to match to")
    kind, rec = src
    if kind == "post":
        return cs.frame(rec, ec, (rec.frames // 2) / float(rec.rate or 16), 512)
    with Image.open(ClipStore(ws).frame_path(rec.id, rec.frames // 2)) as im:
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "PNG")
        return buf.getvalue()


class ShotCopy(BaseModel):
    """RS7 (D225): *Copy to other shots…* — the shots to copy into, and what: the Draft graph, bound to each shot (RS7c); the Post's own work
    (RS7a) and its AI steps, owed (RS7b)."""
    to: list[str] = Field(min_length=1, max_length=200, description="The shots copied into (the Flow's shots ticked).")
    post: bool = Field(True, description="The Post's own work: the Colour grade and every layer's effects, the layers added by hand, the output settings.")
    draft: bool = Field(False, description="The Draft graph: its steps and their settings, bound to each shot's scene and characters; no takes.")


class ShotCopied(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    shot_id: str
    name: str
    copied: list[str] = Field(default_factory=list)   # what came in
    listed: list[str] = Field(default_factory=list)   # what did not, and why (to redo by hand)
    skipped: str | None = None                        # the shot left as it was, and why
    post_made: bool = False                           # its Post made from its take in use to receive the copy


class ShotCopyReport(BaseModel):
    items: list[ShotCopied]


def _post_of(ws: Any, shot_id: str) -> Final | None:
    """A shot's Post: its newest final with a composition (the version in use's first)."""
    from ..story import StoryStore
    cs = CompositionStore(ws)
    sh = StoryStore(ws).shot(shot_id)
    mine = [x for x in FinalStore(ws).list() if x.shot_id == shot_id and cs.get(x) is not None]
    if not mine:
        return None
    here = [x for x in mine if sh is not None and (x.shot_version or sh.current) == sh.current]
    return max(here or mine, key=lambda x: x.created_at)


def copy_match(src: Final, tgt: Final) -> dict[str, str]:
    """RS7a: the source Post's draft layers onto the target's — the footage, the plate and the shadows by kind; a character or a prop by
    who it is (its profile), each target layer taken once."""
    from ..compositions import DRAFT_KINDS
    out: dict[str, str] = {}
    free = [x for x in tgt.layers if x.kind in DRAFT_KINDS]
    for sl in (x for x in src.layers if x.kind in DRAFT_KINDS):
        hit = next((t for t in free if t.kind == sl.kind and (sl.kind not in ("figure", "prop") or (sl.profile_id and t.profile_id == sl.profile_id))), None)
        if hit is not None:
            out[sl.id] = hit.id
            free.remove(hit)
    return out


def source_steps(ws: Any, src: Final, job_of: Any) -> tuple[list[tuple[str, dict[str, Any]]], list[str]]:
    """RS7b: a Post's AI steps, bottom first, as (preset, the node's settings) — from its Post graph's chain, else from its steps' records
    (each step's shown attempt, in the order they were made); a step of a kind no node has (Widen, the Frames bench) listed."""
    from ..nodegraph.store import GraphStore
    from ..post_graph import LABELS, step_props
    out: list[tuple[str, dict[str, Any]]] = []
    listed: list[str] = []
    if src.from_graph:
        g = GraphStore(ws.path).get(src.from_graph)
        by = {n.id: n for n in (g.nodes if g else [])}
        nid, seen, down = (g.output if g else None), set(), []
        while nid and nid in by and nid not in seen:
            seen.add(nid)
            n = by[nid]
            if n.kind == "video_pass":
                down.append((str(n.props.get("preset") or "detail"), dict(n.props)))
            ref = n.inputs.get("frames")
            nid = ref.node if ref else None
        out = list(reversed(down))
    shown: dict[tuple[str, str], Any] = {}
    for rec in sorted(src.processing, key=lambda r: r.made_at):          # a graph's Post keeps the steps it left (Widen) as records
        shown[(rec.above, rec.preset)] = rec
    for rec in sorted(shown.values(), key=lambda r: r.made_at):
        if rec.preset not in LABELS:
            listed.append(f"{rec.preset.title() if rec.preset != 'frames' else 'Frames'}: a step outside the Post graph — not copied")
        elif not src.from_graph:
            out.append((rec.preset, step_props(rec, job_of(rec.job_id))))
    return out, listed


async def copy_steps(svc: Svc, ws: Any, shot_name: str, src: Final, tf: Final) -> tuple[list[str], list[str]]:
    """RS7b (D225): the source's AI steps into the target's Post graph as owed nodes — their settings, no takes, chained over its draft in the
    same order; nothing runs. The target is made a graph first when it is not one (*Make it a graph…*, a snapshot kept), and its Post graph
    is kept as a graph of its own before its chain is replaced. The composition shows them as behind until they are run and written."""
    from ..fsio import new_id
    from ..nodegraph import Node
    from ..nodegraph.store import GraphStore
    from ..post_graph import LABELS, owed_props
    store, gs = FinalStore(ws), GraphStore(ws.path)

    def job_of(jid: str) -> dict[str, Any] | None:
        j = svc.queue.get(jid) if svc.queue is not None else None
        return j.model_dump() if j is not None else None
    steps, listed = await asyncio.to_thread(source_steps, ws, src, job_of)
    if not steps:
        return [], listed
    if not tf.from_graph:
        await final_make_graph(svc, tf.id)
        tf = await asyncio.to_thread(store.get, tf.id)
    g = await asyncio.to_thread(gs.get, tf.from_graph)
    if g is None:
        raise ValueError("the target's Post graph is gone")
    bottom = next((n for n in g.nodes if n.kind == "graph_output"), None)
    if bottom is None:
        raise ValueError("the target's Post graph has no draft at its bottom")
    from ..nodegraph import Graph
    await asyncio.to_thread(gs.create, Graph(id=new_id("grf"), name=f"{g.name} · before a copy from {shot_name}", nodes=g.nodes, output=g.output),
                            name=f"{g.name} · before a copy from {shot_name}")
    nodes, below, used, copied = [bottom], (bottom.id, "frames"), {bottom.id}, []
    for preset, props in steps:
        props, more = owed_props(preset, props)
        listed += more
        nid, k = preset, 2
        while nid in used:
            nid, k = f"{preset}_{k}", k + 1
        used.add(nid)
        nodes.append(Node(id=nid, kind="video_pass", label=LABELS.get(preset, preset), props=props, inputs={"frames": {"node": below[0], "out": below[1]}}, takes=[]))
        below = (nid, "out")
        copied.append(f"{LABELS.get(preset, preset)}: owed")
    await asyncio.to_thread(gs.put, g.model_copy(update={"nodes": nodes, "output": nodes[-1].id}), g.revision)
    svc.hub.broadcast("graph.updated", {"id": g.id, "event": "updated", "revision": g.revision + 1})
    return copied, listed


def _layered_final(ws: Any, shot_id: str, vid: str) -> Final | None:
    """RS7c: the final a shot's version reads its scene's passes from — one with a figure performed first, else the newest with layers
    (not a take's Post)."""
    from ..nodegraph.starters import performed
    fs = [f for f in FinalStore(ws).list() if f.shot_id == shot_id and (f.shot_version or vid) == vid and not f.from_clip and f.layers]
    done = [f for f in fs if performed(f)]
    return max(done or fs, key=lambda f: f.created_at) if fs else None


def draft_bind(ws: Any, catalogue: Any, s: Any, sv: Any, g: Any, t: Any, tv: Any) -> Any:
    """RS7c: what the source's draft `g` binds to in the target's version — its final, the layers and figures matched, its scene's passes
    for its camera, its characters; an asset is the source's own when it is a picture of the source's scene and camera, or its frame."""
    from ..draft_copy import Bind
    from ..nodegraph.starters import _stage_entry, figure_node_ids, final_of, performed
    store = FinalStore(ws)
    sf = next((store.get(str(n.props.get("final_id"))) for n in g.nodes if n.kind == "scene_pass" and n.props.get("final_id")), None) or final_of(ws, s.id, sv)
    tf = _layered_final(ws, t.id, tv.id)
    b = Bind(source=s.name, stage_id=tv.stage_id, camera_id=tv.camera_id)
    if tf is not None:
        b.final_id, b.frame = tf.id, (tf.size["w"], tf.size["h"])
        b.profiles = {x.profile_id for x in tf.layers if x.profile_id}
    st = StageStore(ws).get(tv.stage_id) if tv.stage_id else None
    b.profiles |= {o.profile_id for o in (st.objects if st else []) if o.profile_id}
    have = {n.id for n in g.nodes}
    if sf is not None:
        b.layers = copy_match(sf, tf) if tf is not None else {}
        tfigs = [x for x in (tf.layers if tf else []) if x.kind == "figure"]
        tids, tby = figure_node_ids(tfigs), {x.id: x for x in tfigs}
        for lid, nid in figure_node_ids(performed(sf)).items():
            if nid not in have:
                continue
            lay = next(x for x in sf.layers if x.id == lid)
            hit = b.layers.get(lid)
            if hit in tby:
                b.figures[nid], b.figure_ids[nid], b.names[nid] = tby[hit], tids[hit], (lay.name, tby[hit].name)
            else:
                b.unmatched[nid] = lay.name
    entry = _stage_entry(ws, tv) or {}
    b.passes = {**{k: v for k, v in (entry.get("assets") or {}).items() if isinstance(v, str)},
                **{f"{k}-sequence": v["asset_id"] for k, v in (entry.get("guides") or {}).items() if isinstance(v, dict) and v.get("asset_id")}}
    mine = {sv.frame_asset_id, *(x.still_asset_id for x in (sf.layers if sf else []))} - {None}

    def own(aid: str) -> str | None:
        rec = catalogue.get(aid) if aid else None
        params = (rec.params if rec is not None else None) or {}
        if params.get("stage_id") and params.get("stage_id") == sv.stage_id and params.get("camera_id") in (None, sv.camera_id):
            return str(params.get("pass") or "")
        return "" if aid in mine else None
    b.own = own
    return b


async def copy_draft(svc: Svc, ws: Any, catalogue: Any, s: Any, sv: Any, g: Any, t: Any) -> tuple[list[str], list[str]]:
    """RS7c (D225): the source's Draft graph into the target's version in use, bound to it (draft_copy), no takes. Its own draft is kept as
    a graph of its own first and replaced in place (what reads it — its Post — reads the copy); a version with none gets one. A final
    version keeps the draft it was made with, and a draft another version names is not replaced: both said in the report."""
    from ..draft_copy import copy_nodes
    from ..fsio import new_id, utc_now
    from ..nodegraph import Graph
    from ..nodegraph.store import GraphStore
    from ..story import StoryStore
    from .story import _shot_changed
    story, gs = StoryStore(ws), GraphStore(ws.path)
    tv = t.version(t.current)
    if tv.state != "open" and tv.draft_graph_id:
        return [], [f"the Draft: version {tv.id} is final — its draft stays the one it was made with (a new version takes the copy)"]
    if tv.draft_graph_id:
        others = [f"{x.name} {v.id}" for x in await asyncio.to_thread(story.shots) for v in x.versions
                  if v.draft_graph_id == tv.draft_graph_id and not (x.id == t.id and v.id == tv.id)]
        if others:
            return [], [f"the Draft: its draft graph is also {', '.join(others)}'s — not replaced"]
    b = await asyncio.to_thread(draft_bind, ws, catalogue, s, sv, g, t, tv)
    nodes, became, listed = await asyncio.to_thread(copy_nodes, g.nodes, b)
    listed = [f"{name}: not in this shot — the draft's nodes for them left out" for name in b.unmatched.values()] + listed
    lineage = {"shot_id": s.id, "version": sv.id, "graph_id": g.id, "revision": g.revision, "at": utc_now()}
    out = became(g.output)
    cur = await asyncio.to_thread(gs.get, tv.draft_graph_id) if tv.draft_graph_id else None
    if cur is not None:
        why = f"{cur.name} · before a copy from {s.name}"
        kept = await asyncio.to_thread(gs.create, Graph(id=new_id("grf"), name=why, nodes=cur.nodes, output=cur.output, copied_from=cur.copied_from), name=why)
        svc.hub.broadcast("graph.updated", {"id": kept.id, "event": "created", "revision": kept.revision})
        put = await asyncio.to_thread(gs.put, cur.model_copy(update={"nodes": nodes, "output": out, "copied_from": {**lineage, "kept": kept.id}}), cur.revision)
        svc.hub.broadcast("graph.updated", {"id": put.id, "event": "updated", "revision": put.revision})
    else:
        made = await asyncio.to_thread(gs.create, Graph(id=new_id("grf"), name=f"{t.name} · draft", nodes=nodes, output=out, copied_from=lineage), name=f"{t.name} · draft")
        svc.hub.broadcast("graph.updated", {"id": made.id, "event": "created", "revision": made.revision})
        _shot_changed(svc, await asyncio.to_thread(story.set_shot_draft, t.id, tv.id, made.id))
    return [f"the Draft graph from {s.name}: {len(nodes)} node{'s' if len(nodes) != 1 else ''}, none made yet"], listed


@router.post("/story/shots/{sid}/copy", response_model=ShotCopyReport)
async def shot_copy(svc: Svc, sid: str, body: ShotCopy):
    """RS7 (D225, proto02 08 §7.21): *Copy to other shots…*. RS7c — the Draft graph, bound to each picked shot (its own kept first); RS7a —
    the Post's own work: into each picked shot's Post (made from its take in use when it has none), a snapshot kept first, its own work
    replaced, the output settings copied; RS7b — its AI steps, owed. What could not come is listed; a shot that took nothing is skipped."""
    from ..nodegraph.store import GraphStore
    from ..story import StoryStore
    ws, catalogue, _ = svc.require_project()
    if not (body.post or body.draft):
        raise HTTPException(422, "tick what to copy: the Draft, the Post or both")
    ec = svc.effectcraft
    if body.post and ec is None:
        raise HTTPException(503, "EffectCraft is not available")
    story = StoryStore(ws)
    s = await asyncio.to_thread(story.shot, sid)
    if s is None:
        raise HTTPException(404, f"no shot {sid}")
    sv = s.version(s.current)
    g = None
    if body.draft:
        g = await asyncio.to_thread(GraphStore(ws.path).get, sv.draft_graph_id) if sv.draft_graph_id else None
        if g is None:
            raise HTTPException(422, f"{s.name} has no Draft graph to copy (Clay › Draft)")
    src = await asyncio.to_thread(_post_of, ws, sid) if body.post else None
    if body.post and src is None:
        raise HTTPException(422, f"{s.name} has no Post to copy (Post › Compose the take, or the layered build)")
    out: list[dict[str, Any]] = []
    for tid in dict.fromkeys(body.to):
        t = await asyncio.to_thread(story.shot, tid)
        rep: dict[str, Any] = {"shot_id": tid, "name": t.name if t else tid, "copied": [], "listed": []}
        if t is None or tid == sid:
            out.append({**rep, "skipped": "no such shot" if t is None else "the shot copied from"})
            continue
        why: list[str] = []
        if g is not None:
            try:
                got, listed = await copy_draft(svc, ws, catalogue, s, sv, g, t)
                rep["copied"] += got
                rep["listed"] += listed
                if not got:
                    why += listed
            except (KeyError, ValueError) as e:
                why.append(f"the Draft: {e}")
                rep["listed"].append(f"the Draft: {e}")
        if src is not None and ec is not None:
            err = await _copy_post_into(svc, ws, ec, s, src, t, rep)
            if err:
                why.append(err)
                rep["listed"].append(f"the Post: {err}")
        if not rep["copied"]:
            rep = {**rep, "listed": [], "skipped": "; ".join(why) or "nothing to copy"}
        out.append(rep)
    return {"items": out}


async def _copy_post_into(svc: Svc, ws: Any, ec: Any, s: Any, src: Final, t: Any, rep: dict[str, Any]) -> str | None:
    """RS7a/b: the source's Post into the target's (made from its take in use when it has none) — its own work, the output settings, its AI
    steps owed. Returns why nothing came (None: copied, `rep` filled)."""
    store, cs = FinalStore(ws), CompositionStore(ws)
    tf = await asyncio.to_thread(_post_of, ws, t.id)
    if tf is None:                                                       # its Post made from its take in use, as Compose the take does
        v = next((x for x in t.versions if x.id == t.current), None)
        if v is None or not v.clip_id:
            return "no Post and no take in use to make one from"
        try:
            made = await final_from_take(svc, FromTake(shot_id=t.id, version=v.id))
            tf = await asyncio.to_thread(store.get, made["id"])
            await asyncio.to_thread(cs.make, tf, ec)
            rep["post_made"] = True
        except HTTPException as e:
            return f"its Post could not be made: {e.detail}"
        except EffectCraftError as e:
            return f"its Post could not be made: {e}"
    try:
        c, listed = await asyncio.to_thread(cs.copy_post, tf, ec, src, copy_match(src, tf), f"before a copy from {s.name}")
        await asyncio.to_thread(store.set_render, tf.id, src.render)
    except (KeyError, ValueError) as e:
        return str(e)
    except EffectCraftError as e:
        return f"EffectCraft: {e}"
    rep["copied"] += [f"the Post's own work from {s.name}", "the output settings"]
    rep["listed"] += listed
    try:                                                                 # RS7b: its AI steps, owed
        more, owed_listed = await copy_steps(svc, ws, s.name, src, await asyncio.to_thread(store.get, tf.id))
        rep["copied"] += more
        rep["listed"] += owed_listed
    except HTTPException as e:
        rep["listed"].append(f"the AI steps: {e.detail}")
    except (KeyError, ValueError) as e:
        rep["listed"].append(f"the AI steps: {e}")
    svc.hub.broadcast("final.updated", {"id": tf.id, "revision": tf.revision})
    return None


@router.get("/finals/{fid}/composition/match", response_model=MatchShots)
async def composition_match_shots(svc: Svc, fid: str):
    """PO6b (F10): the shots *Match to* offers — every other shot with a Post, else a clip in use (what the match would read)."""
    from ..story import StoryStore
    ws, _, _ = svc.require_project()
    f = FinalStore(ws).get(fid)
    if f is None:
        raise HTTPException(404, f"no final {fid}")
    cs = CompositionStore(ws)

    def walk() -> list[dict]:
        finals = FinalStore(ws).list()
        out = []
        for sh in StoryStore(ws).shots():
            if sh.id == f.shot_id:
                continue
            src = _match_source(ws, cs, finals, sh, f.id)
            if src is not None:
                out.append({"shot_id": sh.id, "name": sh.name, "source": src[0]})
        return out
    return {"items": await asyncio.to_thread(walk)}


@router.post("/finals/{fid}/composition/match", response_model=CompositionResult)
async def composition_match(svc: Svc, fid: str, body: MatchBody):
    """PO6b (F10): the Colour layer's match to another shot — a *Levels (Individual Controls)* on it (added, or updated) mapping this
    shot's blacks, middles and whites (under the layer) onto the other's, channel by channel; `result` the values set."""
    cs, f = await _final_for_composition(svc, fid)
    ws, _, _ = svc.require_project()
    ec = svc.effectcraft
    if ec is None:
        raise HTTPException(503, "EffectCraft is not available")
    if f.shot_id == body.shot_id:
        raise HTTPException(422, "match to another shot, not this one")
    try:
        target = await asyncio.to_thread(_shot_frame, ws, ec, body.shot_id, f.id)
        values, c = await asyncio.to_thread(cs.match_to, f, ec, body.layer, target)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    return {"result": values, "composition": c.model_dump()}


async def _final_for_composition(svc, fid: str) -> tuple[CompositionStore, Final]:
    ws, _, _ = svc.require_project()
    f = await asyncio.to_thread(FinalStore(ws).get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    return CompositionStore(ws), f


@router.post("/finals/{fid}/composition", response_model=Composition)
async def composition_make(svc: Svc, fid: str):
    """The final's composition written from its layers and the assembly's result through the EffectCraft session — made, or made again
    from the layers (the edits dropped)."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        return (await asyncio.to_thread(cs.make, f, svc.effectcraft)).model_dump()
    except ValueError as e:
        raise HTTPException(409, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)


class SnapshotList(BaseModel):
    items: list[CompositionSnapshot]


@router.get("/finals/{fid}/composition/snapshots", response_model=SnapshotList)
async def composition_snapshots(svc: Svc, fid: str):
    """PO2d (D204, S5): the composition's snapshots, newest first — each kept before a rebuild (or when asked)."""
    cs, f = await _final_for_composition(svc, fid)
    return {"items": [s.model_dump() for s in await asyncio.to_thread(cs.snapshots, f.id)]}


@router.post("/finals/{fid}/composition/snapshots", response_model=CompositionSnapshot)
async def composition_snapshot_keep(svc: Svc, fid: str):
    """PO2d: the composition as it is now kept as a snapshot."""
    cs, f = await _final_for_composition(svc, fid)
    snap = await asyncio.to_thread(cs.snapshot, f, svc.effectcraft, "kept by hand")
    if snap is None:
        raise HTTPException(409, "the final has no composition yet")
    return snap.model_dump()


@router.post("/finals/{fid}/composition/snapshots/{sid}/restore", response_model=Composition)
async def composition_snapshot_restore(svc: Svc, fid: str, sid: str):
    """PO2d: the composition as the snapshot kept it — the one there now kept first (restore that one to undo); the footage stays as it is."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        c = await asyncio.to_thread(cs.restore, f, svc.effectcraft, sid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
    return c.model_dump()


@router.get("/finals/{fid}/composition", response_model=Composition | None)
async def composition_get(svc: Svc, fid: str):
    """The final's composition, or null when it has none yet (W45 = F44: a 404 per final was logged by every poll)."""
    cs, f = await _final_for_composition(svc, fid)
    c = await asyncio.to_thread(cs.get, f)
    return c.model_dump() if c is not None else None


@router.post("/finals/{fid}/composition/command", response_model=CompositionResult)
async def composition_command(svc: Svc, fid: str, body: CompositionCommand):
    """One engine command on the composition, saved; the engine's refusal comes back as 422 with its message."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        result, c = await asyncio.to_thread(cs.command, f, svc.effectcraft, body.id, body.params)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
    return {"result": result, "composition": c.model_dump()}


class LayerByHand(BaseModel):
    """PO2b (D204, S2): a layer added by hand — its kind, where (above that engine layer; the top when none) and what it needs."""
    model_config = ConfigDict(extra="forbid")
    kind: Literal["adjustment", "solid", "still", "clip", "duplicate"]
    above: int | None = None                       # the engine layer it goes right above
    color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")   # a solid's
    name: str | None = Field(default=None, max_length=120)
    asset_id: str | None = None                    # a still or a clip: the Bin's picture or video
    layer: int | None = None                       # a duplicate: the engine layer copied


@router.post("/finals/{fid}/composition/layer", response_model=CompositionResult)
async def composition_layer_add(svc: Svc, fid: str, body: LayerByHand):
    """PO2b (D204, proto02 08 S2 · R4): a layer by hand on the Post — an adjustment layer, a solid, a still or a clip from the Bin, a
    duplicate — right above the picked layer; `result` is its engine layer. Not the draft's: a new draft never touches it."""
    cs, f = await _final_for_composition(svc, fid)
    src, name = None, body.name
    if body.kind in ("still", "clip"):
        _, cat, _ = svc.require_project()
        a = await asyncio.to_thread(cat.get, body.asset_id) if body.asset_id else None
        if a is None or a.kind != ("image" if body.kind == "still" else "video"):
            raise HTTPException(422, f"a {body.kind} is {'a picture' if body.kind == 'still' else 'a video'} of the Bin")
        src = cat.abs_path(a)
        name = name or (a.prompt_text or "")[:40] or ("Still" if body.kind == "still" else "Clip")
    try:
        lid, c = await asyncio.to_thread(cs.add_layer, f, svc.effectcraft, body.kind, body.above, color=body.color, name=name, src=src,
                                         asset_id=body.asset_id, layer=body.layer)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    return {"result": lid, "composition": c.model_dump()}


@router.post("/finals/{fid}/composition/property", response_model=CompositionResult)
async def composition_property(svc: Svc, fid: str, body: CompositionProperty):
    """A layer's property set (or keyed at `time`), saved."""
    cs, f = await _final_for_composition(svc, fid)
    args: dict[str, Any] = {"layer": body.layer, "path": body.path, "value": body.value}
    if body.time is not None:
        args["time"] = body.time
    try:
        result, c = await asyncio.to_thread(cs.set_property, f, svc.effectcraft, args)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
    return {"result": result, "composition": c.model_dump()}


@router.get("/finals/{fid}/composition/frame")
async def composition_frame(svc: Svc, fid: str, t: float = 0.0, side: int = 0, before: bool = False, without: Annotated[list[int] | None, Query()] = None):
    """A frame of the composition at `t` seconds as PNG, its longest side `side` (0: full size) — the viewer's preview (AP1 thin);
    `before` (AE3): the same frame with every effect off; PO2c (S4): `without` those layers (the compare) — nothing saved."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        png = await asyncio.to_thread(cs.frame, f, svc.effectcraft, t, max(0, side), before, without or None)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
    return Response(content=png, media_type="image/png", headers={"Cache-Control": "no-store"})


@router.put("/finals/{fid}/render", response_model=Final)
async def final_render_settings(svc: Svc, fid: str, body: RenderSettings):
    """AE5: the finished shot's render settings and output modules (the next render uses them; the final's revision stays)."""
    ws, _, _ = svc.require_project()
    try:
        f = await asyncio.to_thread(FinalStore(ws).set_render, fid, body)
    except KeyError:
        raise HTTPException(404, "final not found")
    svc.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return f.model_dump()


@router.post("/finals/{fid}/composition/render", response_model=JobQueued)
async def composition_render(svc: Svc, fid: str):
    """The finished shot: the composition rendered by `effectcraft-cli render` as a CPU job — a clip that becomes the final's clip and a
    take on its Story shot."""
    from ..origin import JobOrigin
    cs, f = await _final_for_composition(svc, fid)
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    if await asyncio.to_thread(cs.get, f) is None:
        raise HTTPException(404, "the final has no composition yet")
    try:
        jobs = svc.queue.submit({"kind": "comp_render", "final_id": fid, "settings": f.render.model_dump()}, origin=JobOrigin(suite="stage", surface="comp_render", ref=fid))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id}


# ---- AE2 (proto01_animate 20 §2): the editor reads the composition's structure; several commands as one edit -----------------------
class CompositionBatch(BaseModel):
    steps: list[CompositionCommand]


class CompositionLayers(BaseModel):
    items: list[dict[str, Any]]


def _lid(lid: str) -> str | int:
    return int(lid) if lid.isdigit() else lid


@router.post("/finals/{fid}/composition/batch", response_model=CompositionResult)
async def composition_batch(svc: Svc, fid: str, body: CompositionBatch):
    """Several engine commands as one edit (one save, one revision; the first refusal stops it, 422 with the engine's message)."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        result, c = await asyncio.to_thread(cs.batch, f, svc.effectcraft, [s.model_dump() for s in body.steps])
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
    return {"result": result, "composition": c.model_dump()}


@router.get("/finals/{fid}/composition/layers", response_model=CompositionLayers)
async def composition_layers(svc: Svc, fid: str):
    """The composition's layers, top to bottom, as the engine reports them."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        return {"items": await asyncio.to_thread(cs.layers, f, svc.effectcraft)}
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)


@router.get("/finals/{fid}/composition/layers/{lid}", response_model=dict[str, Any])
async def composition_layer(svc: Svc, fid: str, lid: str, tree: bool = False):
    """One layer (its id or name): the header and the flat property list (path, type, value, keys) — or, with `tree`, the property tree
    (groups with their uids: the masks with their mode and inverted, AE2c)."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        return await asyncio.to_thread(cs.layer, f, svc.effectcraft, _lid(lid), not tree)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)


@router.get("/finals/{fid}/composition/layers/{lid}/property", response_model=dict[str, Any])
async def composition_property_get(svc: Svc, fid: str, lid: str, path: str, t: float | None = None):
    """One property of a layer: its value at `t`, whether it is animated, its keyframes."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        return await asyncio.to_thread(cs.prop, f, svc.effectcraft, _lid(lid), path, t)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)


@router.post("/finals/{fid}/composition/layers/{lid}/mask_from_content", response_model=CompositionResult)
async def composition_mask_from_content(svc: Svc, fid: str, lid: str, body: MaskFromContent):
    """D116: a new mask on the layer traced from what is visible on it — a character's matte, a prop's alpha, the shadows — at the frame
    under `t`; with `follow` (the default) the path is keyed on every frame of the shot so the mask follows. The result says the mask's
    uid, its points and the frames keyed. 422 when the layer has nothing to trace (the plate; an empty frame)."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        result, c = await asyncio.to_thread(cs.mask_from_content, f, svc.effectcraft, _lid(lid), body.t, body.follow, body.tolerance, body.max_points)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    return {"result": result, "composition": c.model_dump()}


@router.get("/finals/{fid}/lines", response_model=FinalLines)
async def final_lines(svc: Svc, fid: str):
    """D118 (AE4b): the voiced lines of the Dialogue nodes bound to the final's Story shot, each with the layer its speaker performs. D125
    (A1): a final made without one reads the shots whose current version points at its stage and camera (where its takes go)."""
    from ..story import StoryStore, has_lines
    ws, cat, _ = svc.require_project()
    f = await asyncio.to_thread(FinalStore(ws).get, fid)
    if f is None:
        raise HTTPException(404, "final not found")
    store = StoryStore(ws)
    if f.shot_id:
        shots = {f.shot_id}
    else:
        shots = {s.id for s in await asyncio.to_thread(store.shots) if s.version().stage_id == f.stage_id and s.version().camera_id == f.camera_id}
    if not shots:
        return {"items": []}
    nodes = await asyncio.to_thread(store.flow_nodes)
    items = []
    for n in sorted(nodes.values(), key=lambda x: x.id):
        if not has_lines(n) or n.shot_id not in shots:                 # U2 (G5): a Shot with lines
            continue
        for i, ln in enumerate(n.lines):
            if not ln.audio_asset_id:
                continue
            a = await asyncio.to_thread(cat.get, ln.audio_asset_id)
            p = await asyncio.to_thread(store.profile, ln.speaker) if ln.speaker else None
            layer = next((x.id for x in f.layers if x.kind == "figure" and ln.speaker and x.profile_id == ln.speaker), None)
            items.append({"node_id": n.id, "index": i, "speaker": ln.speaker, "speaker_name": p.name if p else None, "text": ln.text, "audio_asset_id": ln.audio_asset_id,
                          "duration_s": a.duration_s if a else None, "layer_id": layer})
    return {"items": items}


@router.post("/finals/{fid}/composition/audio", response_model=Composition)
async def composition_audio_add(svc: Svc, fid: str, body: AudioBody):
    """D118 (AE4b): a line attached as an audio layer of the composition at `t`, bound to the character's layer."""
    from ..story import StoryStore
    cs, f = await _final_for_composition(svc, fid)
    _, cat, _ = svc.require_project()
    a = await asyncio.to_thread(cat.get, body.asset_id)
    if a is None or a.kind != "audio":
        raise HTTPException(422, "the asset is not an audio asset")
    if body.layer_id is not None and not any(x.id == body.layer_id for x in f.layers):
        raise HTTPException(404, f"the final has no layer {body.layer_id}")
    text, speaker, speaker_name = "", None, None
    if body.node_id is not None:
        n = await asyncio.to_thread(StoryStore(svc.ws).flow_node, body.node_id)
        if n is not None and body.index is not None and 0 <= body.index < len(n.lines):
            text, speaker = n.lines[body.index].text, n.lines[body.index].speaker
            p = await asyncio.to_thread(StoryStore(svc.ws).profile, speaker) if speaker else None
            speaker_name = p.name if p else None
    who = speaker_name or next((x.name for x in f.layers if x.id == body.layer_id), None) or "line"
    name = f"{who} · {(text or a.prompt_text or 'line')[:28]}"
    meta = {"final_layer": body.layer_id, "asset_id": body.asset_id, "node_id": body.node_id, "index": body.index, "speaker": speaker, "text": text, "duration_s": a.duration_s}
    try:
        c = await asyncio.to_thread(cs.add_audio, f, svc.effectcraft, cat.abs_path(a), meta, body.t, name)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    return c.model_dump()


@router.delete("/finals/{fid}/composition/audio/{layer}", response_model=Composition)
async def composition_audio_remove(svc: Svc, fid: str, layer: int):
    """D118 (AE4b): the audio layer taken out of the composition."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        c = await asyncio.to_thread(cs.remove_audio, f, svc.effectcraft, layer)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
    return c.model_dump()


@router.post("/finals/{fid}/composition/sync", response_model=Composition)
async def composition_sync(svc: Svc, fid: str):
    """D118: every layer whose source moved on the final (a pass landed) swapped in the composition — the Final level calls it when a
    pass's job lands."""
    cs, f = await _final_for_composition(svc, fid)
    if await asyncio.to_thread(cs.get, f) is None:
        raise HTTPException(404, "the final has no composition yet")
    try:
        c = await asyncio.to_thread(cs.sync_sources, f, svc.effectcraft)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    except EffectCraftError as e:
        raise _ec_error(e)
    return c.model_dump()


@router.get("/finals/{fid}/composition/effects", response_model=CompositionLayers)
async def composition_effects(svc: Svc, fid: str, names: str = ""):
    """AE3: the engine's definitions of the effects named (comma-separated): id, category, GPU, the parameters with their types, defaults,
    ranges and options — the Effects section's tiles and dials come from here (T8)."""
    cs, f = await _final_for_composition(svc, fid)
    try:
        return {"items": await asyncio.to_thread(cs.effect_defs, f, svc.effectcraft, names.split(","))}
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except EffectCraftError as e:
        raise _ec_error(e)
