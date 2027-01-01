"""Story (17 §7, D85): the workspace's records — SY0: the world (read, replace with a revision guard); SY1: profiles with versions (create
from a hero image, patch, copy, lock, delete), curation (keep → the reference set, reject) and Expand (one T2I job per coverage cell in one
batch, the results placed on the version's candidates page); SY2: shots with versions (from a stage camera and / or a clip; takes; the
finalize gate = the project format's size); SY3: the flow (one file per node, the index of positions, edges and the start; bind /
spawn a shot as a node's sole property; validation as a list)."""
from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, ConfigDict, Field

from ..catalogue import AssetRecord
from ..fsio import new_id, utc_now
from ..origin import JobOrigin
from ..models import registry
from ..clips import ClipStore
from ..loras import LoraRegistry, publish, unpublish
from ..library import Library, LibraryStore, StaleLibrary
from ..material import MaterialItem, shots_from
from ..schemas import Deleted, VersionBin, ProfileAdded, LibraryChange, LibraryRemoved, Expanded, FlowOut, FlowProblems, LipsyncQueued, LoraRecordList, LoraRecordOut, NodeShot, ProfileList, SceneList, SceneOut, ShotCards, ShotList, ShotTemplateList, TrainQueued, TtsQueued, VoiceList, VoiceRecordOut
from ..stages import PlaceSet, Pose, SetFace, StageObject, StageStore, encode_guide
from ..shot_recipe import TEMPLATES, StampReader, Template, recipe_state, rerun_recipe, stale_plan, used_run
from ..shot_graph import ShotGraph, clay_rows, final_for, shot_graph
from ..shot_level import ShotLevel, shot_level
from ..shot_prompt import ShotPrompt, shot_prompt
from ..strips import ShotOutput
from ..shell_rig import ShellRig, read_rig, write_rig
from ..story import FOR_SHOT, ShotKey, ShotKeyPicture, Animatic, AnimTestSettings, FitSettings, GuideSettings, MeshSettings, ProfileVersion, SetRun, SkeletonSettings, anim_ref_frame, mesh_recipe, set_run, version_stage_stale, NODE_TYPES, VISUAL_TYPES, has_lines, line_stale, node_type, StaleScenes, CastUse, cast_uses, body_fit_origin, body_fit_recipe, fit_if_untouched, queue_part_fit, model_source, prop_model_origin, shell_box, shell_origin, with_sole, PRESETS, plan_anim_ref, FlowGraph, FlowNode, Profile, ProfileClass, SheetColour, Shot, StaleFlow, StaleProfile, StaleShot, StaleWorld, StoryStore, VersionLocked, World, expand_spec, finalize_reason, plan_expand, validate_flow
from ..multishot import MultishotSettings, Piece, Window
from ..sides import built_from, not_square
from ..voices import VoiceRecord, VoiceStore, check_voice
from .deps import Svc

router = APIRouter(tags=["story"])


@router.get("/story/world", response_model=World)
async def world_get(svc: Svc):
    ws, _, _ = svc.require_project()
    return (await asyncio.to_thread(StoryStore(ws).world)).model_dump()


@router.put("/story/world", response_model=World)
async def world_put(svc: Svc, body: dict):
    ws, _, _ = svc.require_project()
    try:
        w = await asyncio.to_thread(StoryStore(ws).put_world, body)
    except StaleWorld as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("story.changed", {"kind": "world", "revision": w.revision})
    return w.model_dump()


# ---- the World library (D92) -------------------------------------------------------------------------------------------------------
class LibraryAdd(BaseModel):
    field: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=400)               # the words the field takes
    name: str = Field("", max_length=80)                          # the words when empty
    revision: int | None = None                                   # the library the client holds (409 when stale)
    id: str | None = Field(None, pattern=r"^lib_[0-9a-z]+$")    # the Undo of a removal: the entry's id …
    at: int | None = Field(None, ge=0)                            # … and its place


class LibraryOrder(BaseModel):
    ids: list[str]
    revision: int | None = None


def _library(svc) -> LibraryStore:
    ws, _, _ = svc.require_project()
    return LibraryStore(ws.story_dir, svc.app.state_dir)


def _lib_changed(svc, lib: Library) -> None:
    svc.hub.broadcast("story.changed", {"kind": "library", "revision": lib.revision})


async def _lib_call(svc, fn, *args, **kw):
    try:
        return await asyncio.to_thread(fn, *args, **kw)
    except KeyError:
        raise HTTPException(404, "no such library entry")
    except StaleLibrary as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))


@router.get("/story/library", response_model=Library)
async def library_get(svc: Svc):
    """The project's library of prompt-field presets — seeded with the built-in vocabulary and the app-wide presets on the first read."""
    return (await asyncio.to_thread(_library(svc).get)).model_dump()


@router.post("/story/library/entries", response_model=LibraryChange)
async def library_add(svc: Svc, body: LibraryAdd):
    lib, e = await _lib_call(svc, _library(svc).add, body.field, body.name, body.text, base=body.revision, entry_id=body.id, at=body.at)
    _lib_changed(svc, lib)
    return {"library": lib.model_dump(), "entry": e.model_dump()}


@router.put("/story/library/order", response_model=Library)
async def library_order(svc: Svc, body: LibraryOrder):
    lib = await _lib_call(svc, _library(svc).reorder, body.ids, body.revision)
    _lib_changed(svc, lib)
    return lib.model_dump()


@router.patch("/story/library/entries/{eid}", response_model=LibraryChange)
async def library_patch(svc: Svc, eid: str, body: dict):
    lib, e = await _lib_call(svc, _library(svc).patch, eid, body)
    _lib_changed(svc, lib)
    return {"library": lib.model_dump(), "entry": e.model_dump()}


@router.delete("/story/library/entries/{eid}", response_model=LibraryRemoved)
async def library_remove(svc: Svc, eid: str, revision: int | None = None):
    lib, e, i = await _lib_call(svc, _library(svc).remove, eid, revision)
    _lib_changed(svc, lib)
    return {"library": lib.model_dump(), "entry": e.model_dump(), "index": i}


# ---- profiles (SY1, 17 §3b) --------------------------------------------------------------------------------------------------------
class ProfileCreate(BaseModel):
    name: str
    cls: ProfileClass = "character"
    hero_asset_id: str | None = None              # moves onto the version's reference page as its cover
    stub: str = ""                                # schema 1's clause — taken as the appearance; D93 (A9): empty stays empty (Cast says to describe the look)
    appearance: str | None = None                 # D93 (B4): version 1's sheet (the look, the outfit, bound colours, marks) and its label
    outfit: str | None = None
    colours: list[SheetColour] | None = None
    marks: str | None = None
    label: str | None = None


class ExpandBody(BaseModel):
    version: str | None = None                    # the current one when absent
    preset: str = "full"
    seeds_per_cell: int = Field(1, ge=1, le=4)
    tier: str | None = None                       # draft (default) | full — the project format's aspect at the tier's height
    style_id: str | None = None


class CandidatesBody(BaseModel):
    version: str | None = None                    # the current one when absent


class AddBody(BaseModel):
    asset_ids: list[str] = Field(min_length=1)
    role: Literal["hero", "reference", "candidate"]


def _changed(svc, p: Profile) -> None:
    svc.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})


@router.get("/story/profiles", response_model=ProfileList)
async def profiles_list(svc: Svc):
    ws, _, _ = svc.require_project()
    return {"items": [p.model_dump() for p in await asyncio.to_thread(StoryStore(ws).profiles)]}


class CastReadiness(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    profile_id: str
    uses: list[CastUse]
    refs: dict[str, int]                          # version id → the images in its reference set


class CastReadinessList(BaseModel):
    items: list[CastReadiness]


@router.get("/story/cast/uses", response_model=CastReadinessList)
async def cast_readiness(svc: Svc):
    """D125 (S5, proto01_UIcomp 04 §3.3): what Cast's readiness reads that the client lacks — each profile's shots (a line's speaker, a
    node's place, a stage figure or mesh bound to it, with the shot's route) and each version's reference count."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    store = StoryStore(ws)

    def read() -> dict:
        stages = {st.id: st for st in StageStore(ws).list()}
        uses = cast_uses(store.shots(), store.flow_nodes(), stages)
        def count(gid: str | None) -> int:
            g = groups.groups.get(gid) if gid else None
            return sum(1 for i in g.items if i.kind == "asset") if g else 0
        return {"items": [{"profile_id": p.id, "uses": [u.model_dump() for u in uses.get(p.id, [])],
                           "refs": {v.id: count(v.group_id) for v in p.versions}} for p in store.profiles()]}
    return await asyncio.to_thread(read)


@router.post("/story/profiles", response_model=Profile)
async def profile_create(svc: Svc, body: ProfileCreate):
    ws, cat, _ = svc.require_project()
    groups = svc.require_groups()
    if body.hero_asset_id:
        rec = await asyncio.to_thread(cat.get, body.hero_asset_id)
        if rec is None or rec.trashed_at is not None or rec.kind != "image":
            raise HTTPException(422, "the hero must be an image in the Catalogue")
    try:
        sheet = body.model_dump(include={"appearance", "outfit", "colours", "marks", "label"}, exclude_none=True)
        p = await asyncio.to_thread(lambda: StoryStore(ws).create_profile(body.name, body.cls, groups, body.hero_asset_id, body.stub, **sheet))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.group_changed([v.group_id for v in p.versions])
    _changed(svc, p)
    return p.model_dump()


@router.get("/story/profiles/{pid}", response_model=Profile)
async def profile_get(svc: Svc, pid: str):
    ws, _, _ = svc.require_project()
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    return p.model_dump()


@router.patch("/story/profiles/{pid}", response_model=Profile)
async def profile_patch(svc: Svc, pid: str, body: dict):
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(StoryStore(ws).patch_profile, pid, body)
    except KeyError:
        raise HTTPException(404, "profile not found")
    except StaleProfile as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.delete("/story/profiles/{pid}", response_model=Deleted)
async def profile_delete(svc: Svc, pid: str):
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    await asyncio.to_thread(store.delete_profile, pid, groups)
    svc.group_changed([v.group_id for v in p.versions])
    svc.hub.broadcast("story.changed", {"kind": "profile", "id": pid, "revision": p.revision + 1, "deleted": True})
    return {"deleted": pid}


@router.post("/story/profiles/{pid}/versions", response_model=Profile)
async def profile_new_version(svc: Svc, pid: str):
    """A full copy of the current version (its reference set duplicated), open, now the current one."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    try:
        p = await asyncio.to_thread(StoryStore(ws).new_version, pid, groups)
    except KeyError:
        raise HTTPException(404, "profile not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    v = p.version()
    svc.group_changed([v.group_id, groups.parent.get(("group", v.group_id), "root")])
    for aid in await asyncio.to_thread(groups._asset_ids, v.group_id):
        if (rec := await asyncio.to_thread(svc.catalogue.get, aid)) is not None:
            svc.hub.broadcast("asset.created", rec.model_dump())
    _changed(svc, p)
    return p.model_dump()


@router.post("/story/profiles/{pid}/versions/{vid}/lock", response_model=Profile)
async def profile_lock(svc: Svc, pid: str, vid: str):
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    try:
        p = await asyncio.to_thread(StoryStore(ws).lock_version, pid, vid, groups)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.group_changed([p.version(vid).group_id])
    _changed(svc, p)
    return p.model_dump()


@router.post("/story/profiles/{pid}/candidates", response_model=Profile)
async def profile_candidates(svc: Svc, pid: str, body: CandidatesBody):
    """D93 (A1): the version's candidates page, made when it has none (as Expand does) — a casting run from Generate sends its results
    there through its origin's `group_id`. A final version refuses (423)."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(body.version)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if v.state != "open":
        raise HTTPException(423, f"{p.name} {v.id} is final — its look is fixed; make a new version to cast it again")
    p, gid, made = await asyncio.to_thread(store.ensure_candidates, pid, v.id, groups)
    if made:
        svc.group_changed([gid, groups.parent.get(("group", gid), "root")])
        _changed(svc, p)
    return p.model_dump()


@router.post("/story/profiles/{pid}/versions/{vid}/add", response_model=ProfileAdded)
async def profile_add(svc: Svc, pid: str, vid: str, body: AddBody):
    """D93 (A2) "Add to character ▸": images from anywhere into a version — as the hero (onto the reference set as its cover), into the
    reference set, or as candidates. From the Sketches or Imports (B4: Unprocessed's homes) or the version's candidates page they move;
    from any other home they are copied (the reply says which). A final version answers 423 with the reason."""
    ws, cat, _ = svc.require_project()
    groups = svc.require_groups()
    store = StoryStore(ws)
    before = {a: groups.parent.get(("asset", a)) for a in body.asset_ids}
    try:
        r = await asyncio.to_thread(store.add_assets, pid, vid, body.asset_ids, body.role, groups, cat)
    except KeyError as e:
        raise HTTPException(404, f"not found: {e}")
    except VersionLocked as e:
        raise HTTPException(423, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    for dup in r["copied"].values():
        if (rec := await asyncio.to_thread(cat.get, dup)) is not None:
            svc.hub.broadcast("asset.created", rec.model_dump())
    made = r.pop("made_page")
    svc.group_changed(sorted({r["group_id"], *(g for a, g in before.items() if g and a in r["moved"])} | ({groups.parent.get(("group", r["group_id"]), "root")} if made else set())))
    _changed(svc, r["profile"])
    return {**r, "profile": r["profile"].model_dump()}


@router.post("/story/profiles/{pid}/expand", response_model=Expanded)
async def profile_expand(svc: Svc, pid: str, body: ExpandBody):
    """One queued T2I job per coverage cell of the preset (× seeds), in one batch, each with the hero as reference 1 and the cell's sentence
    after the stub; the results land on the version's candidates page (made on the first Expand) with `params.coverage_cell`."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(body.version)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if body.preset not in PRESETS:
        raise HTTPException(422, f"unknown preset {body.preset!r}; one of {', '.join(PRESETS)}")
    variant = svc.app.settings.variant
    spec = expand_spec(variant)
    if spec is None:
        raise HTTPException(422, "no model to expand with in this build")
    fmt = ws.load().format
    h = 1080 if body.tier == "full" else 544
    w = max(64, round(h * fmt.width / fmt.height / 16) * 16)
    p, gid, made = await asyncio.to_thread(store.ensure_candidates, pid, v.id, groups)   # D93: one place makes the candidates page
    v = p.version(v.id)
    if made:
        svc.group_changed([gid])
    try:
        planned = plan_expand(p, v, body.preset, variant, seeds_per_cell=body.seeds_per_cell, width=w, height=h, style_id=body.style_id, tier=body.tier or "draft", group_id=gid)
    except ValueError as e:
        raise HTTPException(422, str(e))
    batch = new_id("bat")
    jobs = []
    try:
        for recipe, origin in planned:
            jobs += svc.queue.submit(recipe, origin=JobOrigin.model_validate(origin), batch_id=batch)
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()                                                  # review K88 (D64): on disk before the reply
    _changed(svc, p)
    return {"batch_id": batch, "job_ids": [j.id for j in jobs], "cells": len(planned), "group_id": gid, "model_id": spec.id}


# ---- the animation reference (CA0, proto01_animate 01 step 2) ----------------------------------------------------------------------------
class AnimRefBody(BaseModel):
    side: Literal["front", "back", "side", "hand", "feet"] = "front"   # RG1 (D187, D188): the hand and the feet pictures
    count: int = Field(2, ge=1, le=4)
    stage: bool = False                           # queued staged (released from the Queue)
    style_id: str | None = None
    model_id: str | None = None                   # D186: the Make column's card (a FLUX.2-family model that takes references); None = the clay-reference model; D190: a hand or feet picture, any t2i model
    words: str | None = Field(None, max_length=400)   # RG1 (Q4): the hand or feet picture's own words, kept on the version first; None = as they are


class AnimRefPick(BaseModel):
    side: Literal["front", "back", "side", "hand", "feet"] = "front"
    asset_id: str | None = None                   # None clears it
    alone: bool = False                           # D300 (3d): only the pick; nothing is queued after it (the new version, D269)


class AnimRefQueued(BaseModel):
    job_ids: list[str]
    group_id: str
    model_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/anim-ref", response_model=AnimRefQueued)
async def profile_anim_ref_make(svc: Svc, pid: str, vid: str, body: AnimRefBody):
    """CA0: make a version's animation reference (or its back or side view, its hand or feet picture) — the clay-reference model with the
    version's references and sheet; the results land on its candidates page, the first becomes the reference while it has none. RS0b (D177,
    proto02 PG22): at the frame Make's reference framing sets (`anim_ref_frame`) — a character's A-pose a 2:3 portrait, a prop's view and a set
    picture the project's frame at the Draft height, a hand or feet picture 1024²."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    fmt = ws.load().format
    w, h = anim_ref_frame(p.cls, body.side, fmt.width, fmt.height)          # RS0b (D177): the buttons make what Make's framing makes
    if body.words is not None and body.side in ("hand", "feet"):              # RG1 (Q4): the words go on the version first, as the sheet's do
        try:
            await asyncio.to_thread(store.patch_profile, pid, {"versions": [{"id": v.id, f"{body.side}_words": body.words.strip()}]})
        except ValueError as e:
            raise HTTPException(422, str(e))
    p, gid, made = await asyncio.to_thread(store.ensure_candidates, pid, v.id, groups)
    if made:
        svc.group_changed([gid])
    try:
        planned = plan_anim_ref(p, p.version(v.id), body.side, svc.app.settings.variant, width=w, height=h, count=body.count, group_id=gid, style_id=body.style_id, model_id=body.model_id)
        jobs = []
        for recipe, origin in planned:
            jobs += svc.queue.submit(recipe, stage=body.stage, origin=JobOrigin.model_validate(origin))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    _changed(svc, p)
    return {"job_ids": [j.id for j in jobs], "group_id": gid, "model_id": planned[0][0]["model_id"]}


class BodyFitQueued(BaseModel):
    job_id: str
    asset_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/body/fit", response_model=BodyFitQueued)
async def profile_body_fit(svc: Svc, pid: str, vid: str, body: FitSettings | None = None, alone: bool = False):
    """CA1b (D104): fit the version's body to its animation reference — a short `keypoints` job (SDPose); the finisher writes the body
    (the height, build, head, feet and attachments stay). D232: the run form's settings, when sent, are kept on the version first and
    the job runs with them. `alone` (D300, 3d): no 3D body is queued after it."""
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "character":
        raise HTTPException(422, "only a character has a body to fit")
    from ..story import fit_blocked
    if (why := fit_blocked(v)) is not None:                                  # D140: only on an A-pose
        raise HTTPException(422, why)
    if body is not None and body != v.fit:
        p = await asyncio.to_thread(StoryStore(ws).set_fit_settings, pid, v.id, body)
        v = p.version(v.id)
        _changed(svc, p)
    try:
        jobs = svc.queue.submit(body_fit_recipe(v, v.anim_ref_asset_id or ""), origin=body_fit_origin(p.id, v.id, v.fit, alone))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id, "asset_id": v.anim_ref_asset_id}


class BodyRefit(BaseModel):
    """CS2: the skeleton bench's points — SDPose's as the version keeps them (`body_points`), some dragged by the author."""
    points: dict[str, Any]


class BodyRefitted(BaseModel):
    profile: Profile
    fit: dict[str, dict[str, float]]


@router.post("/story/profiles/{pid}/versions/{vid}/body/refit", response_model=BodyRefitted)
async def profile_body_refit(svc: Svc, pid: str, vid: str, body: BodyRefit):
    """CS2 (proto01_UIcast 03 §3.2, *Fit again*): the body fitted to the given points at once, on the CPU — the bench's corrected points; the
    locked factors stay; the points are kept on the version (the reference it was fitted to stays the same)."""
    from ..body import Body, person_of, reference_ratios, stance_note
    from ..story import fit_with
    ws, cat, _ = svc.require_project()
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "character":
        raise HTTPException(422, "only a character has a body to fit")
    person = person_of(body.points)
    c = (v.fit or FitSettings()).calc()                                       # D233: every value of the calculation the version's
    try:
        await asyncio.to_thread(lambda: reference_ratios(person, c=c))
    except ValueError as e:
        raise HTTPException(422, str(e))
    before = v.body_points or {}
    sdpose = before.get("sdpose") or {k: before.get(k) for k in ("pose", "hand_left", "hand_right", "feet") if k in before}   # SDPose's own read, kept for *Back to SDPose's points*
    note = stance_note(person_of(sdpose), c) if sdpose.get("pose") else stance_note(person, c)   # D139: the picture's stance, not the points dragged
    if note == "arms_close":                                                   # D140: fitted only on an A-pose
        from ..story import ARMS_DOWN
        if v.anim_ref_note != note:
            p = await asyncio.to_thread(store.set_stance_note, pid, v.id, note)
            _changed(svc, p)
        raise HTTPException(422, ARMS_DOWN)
    cur = v.body or Body()
    try:
        fitted, report = await asyncio.to_thread(fit_with, reference_ratios, person, cur, v.fit)   # V29: ≈ 70 ms of least squares, off the loop; D232: the settings
    except (ValueError, ArithmeticError) as e:                                             # a degenerate measure is the reference's fault, not a 500
        raise HTTPException(422, f"the reference cannot be fitted: {e}")
    pts = {**{k: x for k, x in body.points.items() if k != "sdpose"}, "canvas": body.points.get("canvas") or before.get("canvas") or [], "sdpose": sdpose}
    picture = v.body_fit_from or v.anim_ref_asset_id or ""
    fitted = with_sole(fitted, pts, picture, v.shell_from, await asyncio.to_thread(shell_box, cat, v), v.fit)   # D196: the ankles dragged move the sole too
    p = await asyncio.to_thread(store.set_fitted_body, pid, v.id, fitted, picture, pts, note, report)
    _changed(svc, p)
    return {"profile": p.model_dump(), "fit": report}


class ShellQueued(BaseModel):
    job_id: str
    source_asset_id: str
    model_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/shell", response_model=ShellQueued)
async def profile_shell_make(svc: Svc, pid: str, vid: str, body: MeshSettings | None = None, skeleton: bool = False):
    """CS2 (D136 U6): a character version's shell — the image → 3D model (Pixal3D, about four minutes) of its animation reference, a
    background job; it becomes the version's when it lands, the clay its figures are drawn in, bound to the skeleton. D139: only from an
    A-pose picture — the reference fitted, its arms clear of the body. `skeleton` (S3, D317): its joints are read as soon as it is made."""
    from ..models import registry
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "character":
        raise HTTPException(422, "only a character has a shell (a prop has its 3D model)")
    from ..story import shell_blocked
    if (why := shell_blocked(v)) is not None:                                # D139: only from an A-pose picture
        raise HTTPException(422, why)
    try:
        if body is not None:                                                 # RS2 (G2, Q16): the run form's settings, kept on the version first
            p = await asyncio.to_thread(StoryStore(ws).set_mesh_settings, pid, vid, body)
            v = p.version(vid)
            _changed(svc, p)
        recipe = mesh_recipe(v, v.anim_ref_asset_id, svc.app.settings.variant)
        jobs = svc.queue.submit(recipe, origin=shell_origin(p.id, v.id, v.anim_ref_asset_id, skeleton))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id, "source_asset_id": v.anim_ref_asset_id, "model_id": recipe["model_id"]}


class SkeletonQueued(BaseModel):
    job_id: str
    asset_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/skeleton/read", response_model=SkeletonQueued)
async def profile_skeleton_read(svc: Svc, pid: str, vid: str, body: SkeletonSettings | None = None, step: Literal["body", "hands"] = "body"):
    """S3 (D316, D317): the joints read from the version's own 3D model: drawn from its sides on the processor, read by SDPose, about a minute; the
    hands follow in a second run. `step=hands`: the hands alone, around the wrists as they stand now. Settings sent are kept on the version first."""
    from ..model_joints import origin, recipe_for
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    if p.cls != "character":
        raise HTTPException(422, "only a character has a skeleton")
    try:
        if body is not None and body != p.version(vid).skeleton_how:
            p = await asyncio.to_thread(StoryStore(ws).set_skeleton_how, pid, vid, body)
            _changed(svc, p)
        recipe = recipe_for(p.version(vid), step)
        jobs = svc.queue.submit(recipe, origin=origin(pid, vid))
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id, "asset_id": recipe["asset_id"]}


@router.put("/story/profiles/{pid}/versions/{vid}/skeleton-settings", response_model=Profile)
async def profile_skeleton_settings_put(svc: Svc, pid: str, vid: str, body: SkeletonSettings):
    """S3: how the joints are read, kept without a run."""
    return await _skeleton(svc, "set_skeleton_how", pid, vid, body)


class SkeletonChange(BaseModel):
    """S3: the joints as somebody pulled them, in the model's own frame (shares of its height, the floor at 0, the middle at 0)."""
    move: dict[str, list[float]] = {}
    back: list[str] | None = None                 # back to where the reading had them; an empty list: every joint set by hand
    start: dict[str, Any] | None = None           # a skeleton begun from elsewhere: {how: "picture", joints, nose_y}


@router.put("/story/profiles/{pid}/versions/{vid}/skeleton", response_model=Profile)
async def profile_skeleton_put(svc: Svc, pid: str, vid: str, body: SkeletonChange):
    """S3 (D317): joints set by hand, put back as read, or begun from the flat picture. They stand on the body, so every scene's figure gets them."""
    return await _skeleton(svc, "change_skeleton", pid, vid, body.move, body.back, body.start)


@router.delete("/story/profiles/{pid}/versions/{vid}/skeleton", response_model=Profile)
async def profile_skeleton_delete(svc: Svc, pid: str, vid: str):
    """S3: no joints of its own: the figure is laid into the model from the flat picture, as before."""
    return await _skeleton(svc, "drop_skeleton", pid, vid)


async def _skeleton(svc, how: str, pid: str, vid: str, *args: Any):
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(getattr(StoryStore(ws), how), pid, vid, *args)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.put("/story/profiles/{pid}/versions/{vid}/poses/{name}", response_model=Profile)
async def profile_pose_put(svc: Svc, pid: str, vid: str, name: str, body: Pose):
    """AP1b (D141): *Save for ‹character›* — a pose fitted in the pose editor kept in the character version's own library (a starter
    pose's name makes it stand in for that preset on the character's figures)."""
    return await _pose_set(svc, pid, vid, name, body)


@router.delete("/story/profiles/{pid}/versions/{vid}/poses/{name}", response_model=Profile)
async def profile_pose_delete(svc: Svc, pid: str, vid: str, name: str):
    return await _pose_set(svc, pid, vid, name, None)


async def _pose_set(svc, pid: str, vid: str, name: str, pose: Pose | None):
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_pose, pid, vid, name, pose)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class ShellPick(BaseModel):
    asset_id: str | None = None                   # a mesh in the Catalogue; None clears the version's shell


@router.put("/story/profiles/{pid}/versions/{vid}/shell", response_model=Profile)
async def profile_shell_pick(svc: Svc, pid: str, vid: str, body: ShellPick):
    """CS2: the author's pick — a mesh already in the Catalogue becomes the character version's shell (made from the image it was made from,
    when the Catalogue knows it); None clears it. A mesh D109 stood upright is turned back first, as a copy (lineage `shell` ← the mesh;
    the Catalogue's own stays as it is): a shell is front-on as Pixal3D made it (E36)."""
    ws, cat, _ = svc.require_project()
    source, shell_id = None, body.asset_id
    if body.asset_id:
        rec = await asyncio.to_thread(cat.get, body.asset_id)
        if rec is None or rec.trashed_at is not None or rec.kind != "mesh":
            raise HTTPException(422, "the shell must be a 3D mesh in the Catalogue")
        source = rec.parents[0] if rec.parents else None
        turned = (rec.params or {}).get("upright_deg") or []
        if any(abs(float(a)) > 0.05 for a in turned):
            shell_id = (await asyncio.to_thread(_unturned_copy, ws, cat, rec, [float(a) for a in turned])).id
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_shell, pid, vid, shell_id, source)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


def _unturned_copy(ws, cat, rec, angles: list[float]):
    """A copy of a mesh with D109's turn taken back (tools/upright.undo_upright), in the Catalogue beside it."""
    import shutil
    import tempfile
    from ..tools.upright import undo_upright
    tmp = Path(tempfile.mkdtemp(prefix="loom2-shell-")) / "shell.glb"
    shutil.copyfile(ws.path / rec.path, tmp)
    undo_upright(tmp, angles)
    copy = cat.ingest_file(tmp, kind="mesh", move=True, suite="story", model_id=rec.model_id, prompt_text=None,
                           params={**(rec.params or {}), "upright_deg": None, "unturned_from": rec.id}, variant=rec.variant,
                           parents=[rec.id], lineage_kind="shell")
    view = ws.thumb_path(rec.id, max(cat.thumb_sizes))                         # the mesh's own view (a turn about the view axis aside)
    if view.is_file():
        copy = cat.make_thumbs(copy, view)
    shutil.rmtree(tmp.parent, ignore_errors=True)
    return copy


class PropModelQueued(BaseModel):
    job_id: str
    source_asset_id: str
    model_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/model", response_model=PropModelQueued)
async def profile_model_make(svc: Svc, pid: str, vid: str, body: MeshSettings | None = None):
    """D110 (PS2): make a prop version's 3D model from its animation reference (else its hero) — the image → mesh job (P18), a background
    job of some minutes; the finisher stands it upright and sets it on the version with the image it came from."""
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "prop":
        raise HTTPException(422, "only a prop has a 3D model (a character has its body, a place its set)")
    try:
        if body is not None:                                                 # RS2 (G2, Q16): the run form's settings, kept on the version first
            p = await asyncio.to_thread(StoryStore(ws).set_mesh_settings, pid, vid, body)
            v = p.version(vid)
            _changed(svc, p)
        spec = registry.get((v.mesh or MeshSettings()).model_id)
        sides = built_from(v) if spec is not None and spec.recipes.mesh_sides else {}          # D282: from the sides it keeps, as framed
        source = sides.get("front") or model_source(v)
        if not source:
            raise HTTPException(422, "give the prop an image first: its animation reference (the prop alone, ¾ view) or a hero")
        if sides:
            recs = {k: await asyncio.to_thread(svc.catalogue.get, aid) for k, aid in sides.items()}
            if gone := [k for k, r in recs.items() if r is None or r.trashed_at is not None]:
                raise ValueError(f"the {' and the '.join(gone)} picture is gone from the Bin: pick another")
            if odd := not_square({k: (r.w, r.h) for k, r in recs.items()}):
                raise ValueError(f"the {' and the '.join(odd)} picture is not square, the model would stretch it: Cut out and frame alike first")
        recipe = mesh_recipe(v, source, svc.app.settings.variant, sides)
        jobs = svc.queue.submit(recipe, origin=prop_model_origin(p.id, v.id, source))
    except ValueError as e:
        raise HTTPException(422, f"{e}: import the prop's model as a GLB (D128)" if "offered in this build" in str(e) else str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id, "source_asset_id": source, "model_id": recipe["model_id"]}


class PropModelPick(BaseModel):
    asset_id: str | None = None                   # a mesh in the Catalogue; None clears the version's model


@router.put("/story/profiles/{pid}/versions/{vid}/model", response_model=Profile)
async def profile_model_pick(svc: Svc, pid: str, vid: str, body: PropModelPick):
    """D110 (PS2): the author's pick — a mesh already in the Catalogue becomes the prop version's model (made from the image it was made
    from, when the Catalogue knows it); None clears it."""
    ws, cat, _ = svc.require_project()
    source, sides = None, None
    if body.asset_id:
        rec = await asyncio.to_thread(cat.get, body.asset_id)
        if rec is None or rec.trashed_at is not None or rec.kind != "mesh":
            raise HTTPException(422, "the model must be a 3D mesh in the Catalogue")
        source = rec.parents[0] if rec.parents else None
        own = ((rec.params or {}).get("recipe") or {}).get("sides")                           # D282: one built from sides knows them
        sides = {"front": source, **own} if own and source else None
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_model, pid, vid, body.asset_id, source, sides)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class PropModelImport(BaseModel):
    path: str                                      # a .glb on this machine (the author's own 3D work, or a model whose licence the author vouches for)


@router.post("/story/profiles/{pid}/versions/{vid}/model/import", response_model=Profile)
async def profile_model_import(svc: Svc, pid: str, vid: str, body: PropModelImport):
    """D128: a prop version's 3D model imported from a GLB file — into the Catalogue as a mesh (as it is: the author's model keeps its
    orientation and scale), then set on the version. Any build: no model weights involved."""
    from .assets import check_glb
    ws, cat, _ = svc.require_project()
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)                              # V31: the profile, its version and its class first —
    if p is None:                                                                          # a refusal after the ingest left an orphan mesh
        raise HTTPException(404, "profile not found")
    try:
        p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "prop":
        raise HTTPException(422, "only a prop has a 3D model (a character has its body, a place its set)")
    src = Path(body.path.strip().strip('"'))
    if not src.is_file() or src.suffix.lower() != ".glb":
        raise HTTPException(422, f"not a .glb file: {body.path}")
    check_glb(src)
    rec = await asyncio.to_thread(cat.ingest_file, src, kind="mesh", move=False, suite="story",
                                  params={"imported_from": str(src), "format": "glb", "profile_id": pid, "version": vid})
    svc.hub.broadcast("asset.created", rec.model_dump())
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_model, pid, vid, rec.id, None)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    _changed(svc, p)
    return p.model_dump()


# ---- a place's set (CW6, proto01_UIcast 04 §3–4; D143) ------------------------------------------------------------------------------------
class SetFitBody(BaseModel):
    camera_height_m: float = Field(1.6, ge=0.2, le=50.0)   # D143: MoGe's scale runs short — the camera's height sets it (eye level)
    asset_id: str | None = None                   # the picture; the version's set picture (else its hero) when absent


class SetFitQueued(BaseModel):
    job_id: str
    source_asset_id: str


async def _place(svc, pid: str, vid: str) -> tuple[Any, Any]:
    ws, _, _ = svc.require_project()
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "place":
        raise HTTPException(422, "only a place has a set (a character has its body, a prop its 3D model)")
    return p, v


def _bars(path: Path, run: Any = None) -> tuple[int, int]:
    """W65: a picture's letterbox bars in its own pixels (measured on a 256-wide copy)."""
    import numpy as np
    from PIL import Image

    from ..place_sets import letterbox
    with Image.open(path) as im:
        w, h = im.size
        small = im.convert("RGB").resize((256, max(1, round(256 * h / w))), Image.Resampling.BOX)
    top, bottom = letterbox(np.asarray(small), run)                           # D235: the set's rack
    k = h / small.height
    return round(top * k), round(bottom * k)


@router.post("/story/profiles/{pid}/versions/{vid}/set/fit", response_model=SetFitQueued)
async def profile_set_fit(svc: Svc, pid: str, vid: str, body: SetFitBody):
    """CW6: *Build the set ▶* — MoGe-2 on the place's set picture (an `image_to_set` job, about a minute); its finisher fits a room, a
    corridor, a street or open ground to the relief, scaled by the camera's height, and puts it on the version (the faces are the client's
    bake)."""
    from ..place_sets import fit_origin, set_picture
    ws, cat, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p, v = await _place(svc, pid, vid)
    source = body.asset_id or set_picture(v)
    if not source:
        raise HTTPException(422, "give the place its set picture first (Make the set picture ▶: the place empty, from eye level), or a hero")
    rec = await asyncio.to_thread(cat.get, source)
    if rec is None or rec.trashed_at is not None or rec.kind != "image":
        raise HTTPException(422, "the set picture must be an image in the Catalogue")
    top, bottom = await asyncio.to_thread(_bars, cat.abs_path(rec), set_run(v))
    if top or bottom:                                                     # W65: the bars would be projected into every plate
        raise HTTPException(422, f"the set picture is letterboxed — black bars of {top} px at the top and {bottom} px at the bottom (a Look's "
                                 "'cinematic' or 'widescreen' words do it); they would be projected into every plate: make it again, or pick another")
    try:
        run = set_run(v)                                                    # RS2b (G2): the fit's form — the lens, the relief, the decimation
        jobs = svc.queue.submit({"kind": "image_to_set", "asset_id": source, "lens_deg": run.lens_deg, "relief": run.relief, "decimation": run.decimation},
                                origin=fit_origin(p.id, v.id, source, body.camera_height_m))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id, "source_asset_id": source}


@router.put("/story/profiles/{pid}/versions/{vid}/mesh", response_model=Profile)
async def profile_mesh_put(svc: Svc, pid: str, vid: str, body: MeshSettings):
    """RS2b (D197 G2, Q16): the version's image → 3D settings kept without a run — a place's, whose moving things' models are made from
    them (a character's shell and a prop's model keep theirs with their run)."""
    ws, _, _ = svc.require_project()
    try:
        mesh_recipe(ProfileVersion(id="v", group_id="g", mesh=body), "ast", svc.app.settings.variant)   # the model named is one the build offers
        p = await asyncio.to_thread(StoryStore(ws).set_mesh_settings, pid, vid, body)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.put("/story/profiles/{pid}/versions/{vid}/fit-settings", response_model=Profile)
async def profile_fit_settings_put(svc: Svc, pid: str, vid: str, body: FitSettings):
    """D232 (proto01_rig 02 §11): the version's body-fit settings kept without a run — the next fit and every refit run with them."""
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_fit_settings, pid, vid, body)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.put("/story/profiles/{pid}/versions/{vid}/guide-settings", response_model=Profile)
async def profile_guide_settings_put(svc: Svc, pid: str, vid: str, body: GuideSettings):
    """D234 (proto01_rig 02 §13): the version's guide settings (its lens, the hand fit) — the bench's guide, Test in motion and the Shell view."""
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_guide_settings, pid, vid, body)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.put("/story/profiles/{pid}/versions/{vid}/set/run", response_model=Profile)
async def profile_set_run_put(svc: Svc, pid: str, vid: str, body: SetRun):
    """RS2b (D197 G2, Q16): the place version's set-run settings — what its fit, its Fills and its clean run with, as the run forms show
    them."""
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_set_run, pid, vid, body)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class SetPut(BaseModel):
    revision: int                                  # the profile's: the set changed meanwhile (a Fill landed) → 409
    place_set: PlaceSet


@router.put("/story/profiles/{pid}/versions/{vid}/set", response_model=Profile)
async def profile_set_put(svc: Svc, pid: str, vid: str, body: SetPut):
    """CW6: the author's edit of the set — its kind, sizes and parts, the overlay's drags (the source camera moved with the set), a face's
    material; the faces stay as they were baked until the next bake."""
    ws, _, _ = svc.require_project()
    await _place(svc, pid, vid)
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_place_set, pid, vid, body.place_set, body.revision)
    except StaleProfile as e:
        raise HTTPException(409, str(e))
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class PlacePiecesBody(BaseModel):
    revision: int
    pieces: list[StageObject] = Field(max_length=200)


@router.put("/story/profiles/{pid}/versions/{vid}/pieces", response_model=Profile)
async def profile_pieces_put(svc: Svc, pid: str, vid: str, body: PlacePiecesBody):
    """PW3 (D275): a place's pieces — blocks, 3D models, image planes, pictures' reliefs and other places' sets standing with its own set (or
    alone), shown as one background wherever the place is."""
    ws, _, _ = svc.require_project()
    await _place(svc, pid, vid)
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_pieces, pid, vid, body.pieces, body.revision)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except StaleProfile as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


@router.delete("/story/profiles/{pid}/versions/{vid}/set", response_model=Profile)
async def profile_set_delete(svc: Svc, pid: str, vid: str):
    """CW6: the set cleared (its baked and filled faces stay in the Catalogue)."""
    ws, _, _ = svc.require_project()
    await _place(svc, pid, vid)
    p = await asyncio.to_thread(StoryStore(ws).set_place_set, pid, vid, None)
    _changed(svc, p)
    return p.model_dump()


class SetBakeFace(BaseModel):
    id: str
    image: str                                     # the face straight on with the picture projected (a blob's sha256, PNG with alpha where unseen)
    coverage: str                                  # its coverage (a blob's sha256, PNG: red the cosine, green the picture's pixel in texels ÷ 8)
    texel_m: float = Field(gt=0.0, le=1.0)
    seen: float = Field(ge=0.0, le=1.0)
    bad: float = Field(ge=0.0, le=1.0)


class SetBake(BaseModel):
    key: str = Field(max_length=4000)              # what the faces were baked for (setOverlay.bakeKey)
    faces: list[SetBakeFace] = Field(max_length=64)


@router.put("/story/profiles/{pid}/versions/{vid}/set/bake", response_model=Profile)
async def profile_set_bake(svc: Svc, pid: str, vid: str, body: SetBake):
    """CW6 (04 §4): the client's bake (stage/setBake.ts) — each face's texture and coverage become Catalogue images (lineage `set-bake` ←
    the set picture); the faces are the version's, unfilled, each keeping the material the author named. V23: written into the set as it
    is when the ingest is done (a wall dragged or a fit landed meanwhile stays; the bake's key tells the page whether it still matches),
    never while a face's Fill runs (its result would land on the new bake). D180: after the picture was cleaned under its things, a bake for
    the same set and camera keeps each filled face's Fill where it painted (`place_things.keep_fill`) — no Fill again."""
    from .finals import _blob
    ws, cat, _ = svc.require_project()
    p, v = await _place(svc, pid, vid)
    ps = v.place_set
    if ps is None:
        raise HTTPException(422, "the place has no set to bake — Build the set ▶ first")
    if svc.queue is not None and any(f.fill_job_id and svc.queue.job_live(f.fill_job_id) for f in ps.faces):
        raise HTTPException(409, "the set's Fill is running — wait for it, or stop its job, before baking again")
    files = [(f, _blob(ws, f.image), _blob(ws, f.coverage)) for f in body.faces]
    source = ps.sources[0].asset_id if ps.sources else None              # K8d-2: a starter set has no picture — its blank bake has no parent
    fills = {f.id: f.texture_asset_id for f in ps.faces if f.filled and f.texture_asset_id} if ps.keep_fills_key and ps.keep_fills_key == body.key else {}

    from ..bins import home_now

    def kept(fid: str, img: Any, cov: Any, bake_id: str, params: dict, mine: JobOrigin) -> Any | None:
        """D180: the face's Fill kept over its new bake, or None (no Fill, or one of another size)."""
        import numpy as np
        from PIL import Image

        from ..place_things import keep_fill
        old = cat.get(fills.get(fid) or "")
        if old is None:
            return None
        with Image.open(cat.abs_path(old)) as a, Image.open(img) as b, Image.open(cov) as c:
            filled, bake, cv = np.asarray(a.convert("RGB")), np.asarray(b.convert("RGBA")), np.asarray(c.convert("RGB"))
        if filled.shape[:2] != bake.shape[:2] or cv.shape[:2] != bake.shape[:2]:
            return None
        path = ws.temp_dir / "set_fills" / f"{new_id('sfill')}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(keep_fill(filled, bake, cv, fid, ps.kind, set_run(v))).save(path, "PNG")
        return cat.make_thumbs(cat.ingest_file(path, kind="image", move=True, suite="story", lineage_kind="set-fill", parents=[bake_id, old.id],
                                               params={**params, "kept_from": old.id}, origin=mine))

    def ingest() -> list[SetFace]:
        out = []
        for f, img, cov in files:
            params = {"profile_id": pid, "version": vid, "face": f.id, "texel_m": f.texel_m}
            mine = JobOrigin(suite="story", surface="set_bake", ref=pid, payload={"version": vid})   # W57: the place's version owns its bakes
            t = cat.make_thumbs(cat.ingest_file(img, kind="image", move=False, suite="story", lineage_kind="set-bake", parents=[source] if source else [], params=params, origin=mine))
            c = cat.ingest_file(cov, kind="image", move=False, suite="story", lineage_kind="set-coverage", parents=[t.id], params=params, origin=mine)
            k = kept(f.id, img, cov, t.id, params, mine) if f.id in fills else None
            home_now(getattr(svc, "groups", None), ws, t, c, k)                                      # W57: the place's version, not Imports
            out.append(SetFace(id=f.id, texture_asset_id=(k or t).id, baked_asset_id=t.id, coverage_asset_id=c.id, texel_m=f.texel_m, seen=f.seen, bad=f.bad,
                               filled=k is not None))
        return out
    faces = await asyncio.to_thread(ingest)
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_baked_faces, pid, vid, faces, body.key)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class CastPicture(BaseModel):
    asset_id: str
    box: list[float] | None = Field(None, min_length=4, max_length=4)   # left, top, width, height as shares of the picture (past its edges: clear); None: all of it
    holes: str | None = None                       # what is left out: a grey PNG over the box (a blob's sha256), white where nothing is cast


class PlaceBakeFace(BaseModel):
    piece: str | None = Field(None, max_length=80)  # one of the place's pieces; None: a face of its own set
    face: str = Field(min_length=1, max_length=80)
    image: str                                     # the face straight on with the picture cast on it (a blob's sha256, PNG)
    texel_m: float = Field(gt=0.0, le=1.0)


class PlaceBake(BaseModel):
    source_asset_id: str                           # the picture that was cast
    faces: list[PlaceBakeFace] = Field(min_length=1, max_length=400)


class PlaceBaked(BaseModel):
    pictures: list[str]                            # the baked pictures, in the order asked


CAST_SIDE = 4096                                   # a cast picture's longer side at most


@router.post("/story/profiles/{pid}/versions/{vid}/cast-picture", response_model=AssetRecord)
async def place_cast_picture(svc: Svc, pid: str, vid: str, body: CastPicture):
    """D300 (3e): a picture as it is cast on a place: the part a framing shows, clear where somebody stands who is not to be painted on the
    place. Its colours stay under the clear parts, so no dark edge comes with them."""
    import io

    import numpy as np
    from PIL import Image

    from ..bins import home_now
    from .finals import _blob
    ws, cat, _ = svc.require_project()
    await _place(svc, pid, vid)
    a = cat.get(body.asset_id)
    if a is None or a.kind != "image":
        raise HTTPException(422, f"{body.asset_id!r} is no picture of this project")
    holes = _blob(ws, body.holes) if body.holes else None

    def work() -> Any:
        with Image.open(cat.abs_path(a)) as im:
            src = im.convert("RGBA")
        if body.box is not None:
            x, y, w, h = body.box
            if not (w > 0 and h > 0) or not all(np.isfinite(body.box)):
                raise ValueError("the part of the picture has a width and a height")
            k = min(1.0, CAST_SIDE / max(w * src.width, h * src.height))
            size = (max(1, round(w * src.width * k)), max(1, round(h * src.height * k)))
            src = src.transform(size, Image.Transform.AFFINE, (w * src.width / size[0], 0, x * src.width, 0, h * src.height / size[1], y * src.height), Image.Resampling.BICUBIC,
                                fillcolor=(0, 0, 0, 0))
        px = np.array(src)
        if holes is not None:
            with Image.open(holes) as m:
                out = np.asarray(m.convert("L").resize(src.size, Image.Resampling.BILINEAR))
            px[..., 3] = np.minimum(px[..., 3], np.where(out >= 128, 0, 255))
        if not px[..., 3].any():
            raise ValueError("nothing of the picture is left to cast")
        buf = io.BytesIO()
        Image.fromarray(px, "RGBA").save(buf, "PNG")
        path = ws.temp_dir / "casts" / f"{new_id('cast')}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(buf.getvalue())
        rec = cat.make_thumbs(cat.ingest_file(path, kind="image", move=True, suite="story", lineage_kind="surface-bake", parents=[a.id],
                                              params={"profile_id": pid, "version": vid, "box": body.box, "left_out": holes is not None},
                                              origin=JobOrigin(suite="story", surface="place_cast", ref=pid, payload={"version": vid})))
        home_now(getattr(svc, "groups", None), ws, rec)
        return rec
    try:
        rec = await asyncio.to_thread(work)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    svc.hub.broadcast("asset.created", rec.model_dump())
    return rec


@router.post("/story/profiles/{pid}/versions/{vid}/surface-bake", response_model=PlaceBaked)
async def place_surface_bake(svc: Svc, pid: str, vid: str, body: PlaceBake):
    """D300 (3e): a picture cast from a camera onto a place's own set and its pieces, baked in the browser (stage/shapeBake.ts): each face's
    picture is kept with the place's version. The page then writes the surfaces with the set and the pieces. No job."""
    from ..bins import home_now
    from .finals import _blob
    ws, cat, _ = svc.require_project()
    p, v = await _place(svc, pid, vid)
    if cat.get(body.source_asset_id) is None:
        raise HTTPException(422, f"{body.source_asset_id!r} is no picture of this project")
    pieces = {x.id: x.name for x in v.pieces}
    if wrong := sorted({f.piece for f in body.faces if f.piece is not None and f.piece not in pieces}):
        raise HTTPException(422, f"{p.name} has no piece {', '.join(wrong)}")
    if v.place_set is None and any(f.piece is None for f in body.faces):
        raise HTTPException(422, f"{p.name} has no set to cast a picture on")
    files = [(f, _blob(ws, f.image)) for f in body.faces]

    def work() -> list[Any]:
        out = []
        for f, path in files:
            rec = cat.make_thumbs(cat.ingest_file(path, kind="image", move=False, suite="story", lineage_kind="surface-bake", parents=[body.source_asset_id],
                                                  params={"profile_id": pid, "version": vid, "piece": f.piece, "face": f.face, "texel_m": f.texel_m},
                                                  origin=JobOrigin(suite="story", surface="surface_bake", ref=pid, payload={"version": vid, "piece": f.piece}),
                                                  prompt_text=f"{pieces[f.piece] if f.piece else p.name} · {f.face}"))
            home_now(getattr(svc, "groups", None), ws, rec)
            out.append(rec)
        return out
    made = await asyncio.to_thread(work)
    for rec in made:
        svc.hub.broadcast("asset.created", rec.model_dump())
    return PlaceBaked(pictures=[r.id for r in made])


class SetFillBody(BaseModel):
    faces: list[str] | None = None                 # some faces (a filled one is filled again, another seed); every face still to fill when absent


class SetFillQueued(BaseModel):
    job_id: str
    faces: list[str]


@router.post("/story/profiles/{pid}/versions/{vid}/set/fill", response_model=SetFillQueued)
async def profile_set_fill(svc: Svc, pid: str, vid: str, body: SetFillBody):
    """CW6 (D143): *Fill ▶* — what the picture never saw well, painted by Klein's Fill face after face, the most seen first, each with its
    material named (PF1's route, the face as the frame); the first face is queued now, each landing queues the next."""
    from ..place_sets import fill_order, queue_fill
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    svc.require_documents()
    p, v = await _place(svc, pid, vid)
    ps = v.place_set
    if ps is None or not any(f.baked_asset_id for f in ps.faces):
        raise HTTPException(422, "the set is not baked yet — Build the set ▶ bakes it")
    if any(f.fill_job_id and svc.queue.job_live(f.fill_job_id) for f in ps.faces):
        raise HTTPException(409, "the set's Fill is running — one at a time")
    if ps.clean_job_id and svc.queue.job_live(ps.clean_job_id):                 # D180: the faces are baked again when it lands
        raise HTTPException(409, "the set picture is being cleaned — Fill after the faces are baked from it again")
    stale = [f.id for f in ps.faces if f.fill_job_id]
    if stale:                                                                   # V21: a face naming a job that is gone or over (a shutdown, a crash) lets go
        ws, _, _ = svc.require_project()
        for fid in stale:
            await asyncio.to_thread(StoryStore(ws).update_face, pid, vid, fid, fill_job_id=None)
    order = fill_order(ps, body.faces, set_run(v))
    if not order:
        raise HTTPException(422, "nothing to fill: every face the picture did not see well is filled")
    try:
        job = await queue_fill(svc.queue, pid, vid, order, None, body.faces is not None)   # faces named: filled again when they were; V22: submitted on the loop
    except ValueError as e:
        raise HTTPException(422, str(e))
    if job is None:
        raise HTTPException(422, "nothing to fill: the faces' bakes are gone from the Catalogue — bake the set again")
    await svc.queue.flush()
    return {"job_id": job.id, "faces": order}


class PlaceThingPoint(BaseModel):
    x: int
    y: int
    label: int = Field(1, ge=0, le=1, description="1 = on the thing, 0 = not it")


class PlaceThingFind(BaseModel):
    points: list[PlaceThingPoint] = Field(min_length=1, max_length=32)
    threshold: float | None = Field(None, ge=0.0, le=1.0, description="RS9 (A23): how sure SAM 3 must be of what it finds — lower takes more, higher less (the segment's `threshold`); none: its default.")


class PlaceThingFound(BaseModel):
    job_id: str
    document_id: str


class PlaceThingKeep(BaseModel):
    name: str = Field("", max_length=80)
    points: list[PlaceThingPoint] = Field(default_factory=list, max_length=32)


class PlaceThingModelQueued(BaseModel):
    job_id: str


def _thing_error(e: Exception) -> HTTPException:
    return HTTPException(404, f"not found: {e.args[0] if e.args else e}") if isinstance(e, KeyError) else HTTPException(422, str(e))


@router.post("/story/profiles/{pid}/versions/{vid}/set/things/find", response_model=PlaceThingFound)
async def profile_set_thing_find(svc: Svc, pid: str, vid: str, body: PlaceThingFind):
    """D180 (W60): SAM 3's point prompts on the set picture's own document (made the first time); the mask lands as that document's
    selection, which the client reads (`GET /documents/{id}/selection`) and draws on the picture."""
    from ..place_things import FIND_SURFACE, ensure_document
    from ..set_things import check_points
    ws, cat, q = svc.require_project()
    await _place(svc, pid, vid)
    try:
        od = await asyncio.to_thread(ensure_document, StoryStore(ws), svc.require_documents(), cat, pid, vid)
        points = check_points([x.model_dump() for x in body.points], od.doc.w, od.doc.h)
        jobs = q.submit({"kind": "segment", "mode": "points", "points": points, "op": "replace", "document_id": od.doc.id,
                         **({"threshold": body.threshold} if body.threshold is not None else {})},
                        origin=JobOrigin(suite="story", surface=FIND_SURFACE, ref=pid, payload={"version": vid}))
    except (KeyError, ValueError) as e:
        raise _thing_error(e) from e
    await q.flush()                                                          # D64: on disk before the reply
    return {"job_id": jobs[0].id, "document_id": od.doc.id}


@router.post("/story/profiles/{pid}/versions/{vid}/set/things", response_model=Profile)
async def profile_set_thing_keep(svc: Svc, pid: str, vid: str, body: PlaceThingKeep):
    """D180: the mask the last find left, kept as a thing of the set — its mask, its card (the cut-out) and where it stands (its bottom
    centre's ray from the set picture's camera onto the set's floor, its size there)."""
    from ..place_things import keep
    ws, cat, _ = svc.require_project()
    await _place(svc, pid, vid)
    try:
        p, _, recs = await asyncio.to_thread(keep, StoryStore(ws), svc.require_documents(), cat, pid, vid, body.name, [x.model_dump() for x in body.points])
    except (KeyError, ValueError) as e:
        raise _thing_error(e) from e
    from ..bins import home_now
    await asyncio.to_thread(home_now, getattr(svc, "groups", None), ws, *recs)       # W57: the place's version
    for r in recs:
        svc.hub.broadcast("asset.created", r.model_dump())
    _changed(svc, p)
    return p.model_dump()


class PlaceThingsClean(BaseModel):
    job_id: str
    things: list[str]
    coverage: float


@router.post("/story/profiles/{pid}/versions/{vid}/set/things/clean", response_model=PlaceThingsClean)
async def profile_set_things_clean(svc: Svc, pid: str, vid: str):
    """D180: the set picture cleaned under the things not cleaned yet — a Fill over their masks grown (as SC3's clean plate); it lands as the
    set's picture, and the faces are baked from it again keeping their Fills (Build bakes when it sees the set due)."""
    from ..place_things import clean_job
    ws, cat, q = svc.require_project()
    await _place(svc, pid, vid)
    try:
        job, prep = await clean_job(q, StoryStore(ws), svc.require_documents(), cat, pid, vid)
    except (KeyError, ValueError) as e:
        raise _thing_error(e) from e
    await q.flush()                                                          # D64: on disk before the reply
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is not None:
        _changed(svc, p)
    return {"job_id": job.id, "things": prep["things"], "coverage": prep["coverage"]}


@router.post("/story/profiles/{pid}/versions/{vid}/set/things/{tid}/model", response_model=PlaceThingModelQueued)
async def profile_set_thing_model(svc: Svc, pid: str, vid: str, tid: str):
    """D180 (E56): the thing's 3D model — its cut-out by the app's image → 3D (some minutes); it lands on the thing."""
    from ..place_things import model_job
    ws, cat, q = svc.require_project()
    await _place(svc, pid, vid)
    try:
        job = await model_job(q, StoryStore(ws), cat, pid, vid, tid)
    except (KeyError, ValueError) as e:
        raise _thing_error(e) from e
    await q.flush()                                                          # D64: on disk before the reply
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is not None:
        _changed(svc, p)
    return {"job_id": job.id}


@router.delete("/story/profiles/{pid}/versions/{vid}/set/things/{tid}", response_model=Profile)
async def profile_set_thing_remove(svc: Svc, pid: str, vid: str, tid: str):
    """D180: a thing leaves the set's list (its mask, card and model stay in the Catalogue; a stage that placed it keeps its object)."""
    from ..place_things import remove
    ws, _, _ = svc.require_project()
    await _place(svc, pid, vid)
    try:
        p = await asyncio.to_thread(remove, StoryStore(ws), pid, vid, tid)
    except (KeyError, ValueError) as e:
        raise _thing_error(e) from e
    _changed(svc, p)
    return p.model_dump()


class AnimTestUpload(BaseModel):
    """CA0: a turn on the spot rendered by the client from the version's body (the Stage's own pose renderer) — PNG frames put through
    `PUT /blobs/{sha}`, in order, with their COCO-18 keypoints."""
    fps: int = Field(16, ge=1, le=60)
    size: dict[str, int]
    frames: list[str]
    keypoints: list[Any] = []
    prompt_text: str = ""
    stage: bool = False
    settings: AnimTestSettings | None = None      # RS2c (G2, Q16): the form's preset, seed and words — kept on the version; None = what it keeps


class AnimTestQueued(BaseModel):
    job_id: str
    guide_asset_id: str
    model_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/anim-test", response_model=AnimTestQueued)
async def profile_anim_test(svc: Svc, pid: str, vid: str, body: AnimTestUpload):
    """CA0 (01 step 2): test the animation reference before a shot depends on it — the pose sequence becomes a video asset on the
    version's candidates page, and one Wan Animate job (the Stage's animate method) performs it with the reference as the character."""
    ws, catalogue, _ = svc.require_project()
    groups = svc.require_groups()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if p.cls != "character":
        raise HTTPException(422, "a test animation is for a character (a prop has no skeleton)")
    if not v.anim_ref_asset_id:
        raise HTTPException(422, "make the animation reference first")
    spec = next((s for s in registry.animate_specs() if registry.offered(s, svc.app.settings.variant)), None)
    if spec is None:
        raise HTTPException(422, "no pose-driven model in this build")
    if len(body.frames) < 9:
        raise HTTPException(422, "a test needs at least nine frames")
    paths = []
    for i, sha in enumerate(body.frames):
        if len(sha) != 64 or any(c not in "0123456789abcdef" for c in sha):
            raise HTTPException(422, f"frame {i}: a blob id is a lowercase sha256")
        f = ws.temp_dir / "blobs" / sha
        if not f.is_file():
            raise HTTPException(422, f"frame {i}: blob {sha[:12]}… was not uploaded (PUT /blobs/{{sha}} first)")
        paths.append(f)
    p, gid, made = await asyncio.to_thread(store.ensure_candidates, pid, v.id, groups)
    if made:
        svc.group_changed([gid])
    out = store.dir / "anim_tests" / f"{pid}-{v.id}-{new_id('tst')}.mp4"
    out.parent.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(encode_guide, paths, out, body.fps)
    origin = JobOrigin(suite="story", surface="anim_test_guide", ref=pid, payload={"version": v.id})
    params = {"profile_id": pid, "version": v.id, "pass": "pose-sequence", "frames": len(paths), "fps": body.fps, "size": body.size, "keypoints": body.keypoints}
    rec = await asyncio.to_thread(catalogue.ingest_file, out, kind="video", in_place=True, suite="story", lineage_kind="stage-pass", origin=origin, params=params,
                                  prompt_text=f"{p.name} · a turn on the spot (pose)", frames=len(paths), fps=float(body.fps),
                                  w=int(body.size.get("w", 0)) or None, h=int(body.size.get("h", 0)) or None)
    rec = await asyncio.to_thread(catalogue.make_thumbs, rec, paths[0])
    svc.hub.broadcast("asset.created", rec.model_dump())
    await asyncio.to_thread(groups.move, [("asset", rec.id)], gid)
    w, h = (spec.geometry.size or [int(body.size.get("w", 832)), int(body.size.get("h", 480))])[:2]
    if body.settings is not None:                                            # RS2c (G2, Q16): the form's settings, kept on the version first
        if body.settings.preset not in spec.video.presets:
            raise HTTPException(422, f"{spec.label} has no preset {body.settings.preset!r}")
        p = await asyncio.to_thread(store.set_anim_test_settings, pid, v.id, body.settings)
        v = p.version(v.id)
    run = v.anim_test or AnimTestSettings()
    preset = run.preset if run.preset in spec.video.presets else "draft"
    recipe = {"kind": "i2v", "model_id": spec.id, "start_asset": v.anim_ref_asset_id, "frames": len(paths), "fps": body.fps, "width": w, "height": h,
              "prompt_text": body.prompt_text or run.prompt_text.strip() or f"{p.name} turns slowly on the spot, a full turn, arms relaxed, plain background", "preset": preset,
              "guide": {"asset_id": rec.id, "kind": "pose", "strength": 1.0}, "seeds": [run.seed]}
    try:
        jobs = svc.queue.submit(recipe, stage=body.stage, origin=JobOrigin(suite="story", surface="anim_test", ref=pid, payload={"version": v.id}))
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": jobs[0].id, "guide_asset_id": rec.id, "model_id": spec.id}


@router.put("/story/profiles/{pid}/versions/{vid}/anim-ref", response_model=Profile)
async def profile_anim_ref_pick(svc: Svc, pid: str, vid: str, body: AnimRefPick):
    """CA0: the author's pick — an image in the Catalogue becomes the version's animation reference (or back view); None clears it.
    D161: the only way a slot is filled (a make's pictures are candidates); the front of a character whose body was never touched is
    fitted at once (a keypoints job, as the first result used to be)."""
    ws, cat, _ = svc.require_project()
    if body.asset_id:
        rec = await asyncio.to_thread(cat.get, body.asset_id)
        if rec is None or rec.trashed_at is not None or rec.kind != "image":
            raise HTTPException(422, "the reference must be an image in the Catalogue")
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_anim_ref, pid, vid, body.side, body.asset_id)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    assert p is not None
    if body.asset_id and body.side == "front" and not body.alone:
        try:
            await asyncio.to_thread(fit_if_untouched, svc.queue, p, vid, body.asset_id)
        except Exception:  # noqa: BLE001 — the reference stands; the fit is offered by hand (Build's Fit the body)
            pass
    # RG1: a hand or feet picture picked is read at once (a short keypoints job); D190: only a picture picked as one — a side view is not
    part = body.side if body.side in ("hand", "feet") else None
    if body.asset_id and part and svc.queue is not None and p.cls == "character":
        try:
            await asyncio.to_thread(queue_part_fit, svc.queue, p, vid, part)
            await svc.queue.flush()
        except Exception:  # noqa: BLE001 — the picture stands; *Read the hand* is offered by hand
            pass
    _changed(svc, p)
    return p.model_dump()


class MouthPick(BaseModel):
    """FB5: a slot of the mouth chart and the picture picked for it (none: cleared)."""
    key: Literal["closeup", "rest", "MBP", "AI", "E", "O", "UW", "FV", "LTh", "CDG"]
    asset_id: str | None = None


@router.put("/story/profiles/{pid}/versions/{vid}/mouth", response_model=Profile)
async def profile_mouth_pick(svc: Svc, pid: str, vid: str, body: MouthPick):
    """FB5 (D222 FQ5): the author's pick into a character version's mouth chart — its close-up, or a shape's picture (the close-up with
    that mouth, made in World's Edit); None clears the slot."""
    ws, cat, _ = svc.require_project()
    if body.asset_id:
        rec = await asyncio.to_thread(cat.get, body.asset_id)
        if rec is None or rec.trashed_at is not None or rec.kind != "image":
            raise HTTPException(422, "a mouth chart's picture must be an image in the Catalogue")
    try:
        p = await asyncio.to_thread(StoryStore(ws).set_mouth, pid, vid, body.key, body.asset_id)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class PartRefit(BaseModel):
    """RG3: the points dragged on a hand or feet picture — `hand` (21 × [x, y, c]) or `foot` ([big toe, small toe, heel]) with `ankle`,
    `leg` and `floor` as the read kept them."""
    points: dict[str, Any]


@router.post("/story/profiles/{pid}/versions/{vid}/parts/{part}/refit", response_model=Profile)
async def profile_part_refit(svc: Svc, pid: str, vid: str, part: Literal["hand", "feet"], body: PartRefit):
    """RG3 (R4, F4, *Fit again*): the hand or the foot fitted again on the CPU to the points the author dragged; the count, the claws, the
    widths, the stiff sole and a placement by hand stay."""
    ws, _, _ = svc.require_project()
    try:
        p = await asyncio.to_thread(StoryStore(ws).refit_part, pid, vid, part, body.points)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _changed(svc, p)
    return p.model_dump()


class PartFitQueued(BaseModel):
    job_id: str
    asset_id: str


@router.post("/story/profiles/{pid}/versions/{vid}/parts/{part}/fit", response_model=PartFitQueued)
async def profile_part_fit(svc: Svc, pid: str, vid: str, part: Literal["hand", "feet"]):
    """RG1 (D187 R2, D188 F2): read the version's hand from its hand picture (the feet from its feet picture, else its A-pose side view) —
    SDPose without boxes on the picture shrunk into its canvas, BiRefNet's matte beside it; the finisher writes the shape on the body."""
    ws, _, _ = svc.require_project()
    if svc.queue is None:
        raise HTTPException(409, "no queue")
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        p.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    try:
        job = await asyncio.to_thread(queue_part_fit, svc.queue, p, vid, part)
    except ValueError as e:
        raise HTTPException(422, str(e))
    await svc.queue.flush()
    return {"job_id": job.id, "asset_id": str(job.recipe.get("asset_id"))}


# ---- LoRA training (LT2, 18 §3c) ------------------------------------------------------------------------------------------------------
class TrainBody(BaseModel):
    version: str | None = None                    # the current one when absent
    model_id: str | None = None                   # the base; the first of /capabilities.train when absent
    steps: int = Field(1000, ge=100, le=5000)
    rank: int = Field(16, ge=4, le=128)
    resolution: int = Field(512, ge=256, le=1024)
    lr: float = Field(1e-4, gt=0.0, le=1e-2)
    seed: int = 42
    name: str = ""
    setting: str = ""
    trigger: str | None = None                    # made from the profile's name when absent (<slug>_<4 hex>)
    group_id: str | None = None                   # D122: the album to train on; the version's reference album when absent
    stage: bool = True                            # staged by default (18 §9): released when the rig is free


def _trigger(name: str) -> str:
    import re as _re
    slug = _re.sub(r"[^a-z0-9]+", "", name.lower())[:12] or "lora"
    return f"{slug}_{new_id('t')[-4:]}"


@router.post("/story/profiles/{pid}/train", response_model=TrainQueued)
async def profile_train(svc: Svc, pid: str, body: TrainBody):
    """One `train_lora` job (staged by default) on an album — the version's reference album unless the body names another (D122) — the
    adapter on the version; the queue's validation answers 422 with the sentence."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    p = await asyncio.to_thread(store.profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        v = p.version(body.version)
    except KeyError as e:
        raise HTTPException(404, str(e))
    gid = body.group_id or v.group_id
    trigger = (body.trigger or v.trigger or _trigger(p.name)).strip()
    out = await _queue_train(svc, body, gid, trigger, body.name.strip() or f"{p.name} {v.id}", pid, v.id,
                             JobOrigin(suite="story", surface="train", ref=pid, payload={"version": v.id}))
    if v.trigger != trigger:                                                      # the trigger is the version's from now on (a retrain keeps it)
        p = await asyncio.to_thread(store.set_version_lora, pid, v.id, v.lora, trigger)
        _changed(svc, p)
    return out


@router.post("/groups/{gid}/train", response_model=TrainQueued)
async def album_train(svc: Svc, gid: str, body: TrainBody):
    """D122: one `train_lora` job on an album page — every image on it that is not in the Trash. An album that is a Cast version's
    reference set trains for that version (the adapter and the trigger on it, as the Cast tab's Train); any other album's adapter is its
    own (the registry and Generate's LoRA slots). Here with the training routes rather than in groups.py: the queue, the triggers and the
    Cast versions are this module's."""
    ws, _, _ = svc.require_project()
    groups = svc.require_groups()
    g = groups.groups.get(gid)
    if g is None:
        raise HTTPException(404, "album page not found")
    store = StoryStore(ws)
    owner = await asyncio.to_thread(store.version_of_album, gid)
    if owner is not None:
        p, v = owner
        trigger = (body.trigger or v.trigger or _trigger(p.name)).strip()
        out = await _queue_train(svc, body, gid, trigger, body.name.strip() or f"{p.name} {v.id}", p.id, v.id,
                                 JobOrigin(suite="story", surface="train", ref=p.id, payload={"version": v.id, "group_id": gid}))
        if v.trigger != trigger:
            _changed(svc, await asyncio.to_thread(store.set_version_lora, p.id, v.id, v.lora, trigger))
        return out
    trigger = (body.trigger or _trigger(g.name)).strip()
    return await _queue_train(svc, body, gid, trigger, body.name.strip() or g.name, None, None,
                              JobOrigin(suite="catalogue", surface="train", ref=gid, payload={"group_id": gid}))


async def _queue_train(svc, body: TrainBody, gid: str, trigger: str, name: str, pid: str | None, vid: str | None, origin: JobOrigin) -> dict:
    """The job's recipe and its submission: the base (the first of /capabilities.train with its weights when the body names none)."""
    _, _, q = svc.require_project()
    from ..capabilities import _train
    caps = _train(svc, svc.app.settings.variant)
    model_id = body.model_id or next((b["model_id"] for b in caps["bases"] if b["health"] in ("present", "verified")), None)
    if not model_id:
        raise HTTPException(422, caps["why"] or "no trainable base with its weights on disk")
    recipe = {"kind": "train_lora", "group_id": gid, "profile_id": pid, "version": vid, "model_id": model_id, "steps": body.steps, "rank": body.rank,
              "resolution": body.resolution, "lr": body.lr, "seed": body.seed, "trigger": trigger, "name": name, "setting": body.setting}
    try:
        job = q.submit(recipe, stage=body.stage, origin=origin)[0]
    except ValueError as e:
        raise HTTPException(422, str(e))
    await q.flush()                                                          # review K88 (D64): on disk before the reply
    return {"job_id": job.id, "trigger": trigger, "model_id": model_id, "staged": job.status == "staged"}


@router.get("/story/loras", response_model=LoraRecordList)
async def loras_list(svc: Svc):
    ws, _, _ = svc.require_project()
    return {"items": [r.model_dump() for r in await asyncio.to_thread(LoraRegistry(ws).list)]}


@router.get("/story/loras/{lid}", response_model=LoraRecordOut)
async def lora_get(svc: Svc, lid: str):
    ws, _, _ = svc.require_project()
    r = await asyncio.to_thread(LoraRegistry(ws).get, lid)
    if r is None:
        raise HTTPException(404, "LoRA not found")
    return r.model_dump()


# RS8 (D157, Q21; proto02 05 A7): the LoRA identity check retired with the training reach — nothing in loom2 asks for it.


@router.delete("/story/loras/{lid}", response_model=Deleted)
async def lora_delete(svc: Svc, lid: str):
    """The record, the file, the engine's cached copy; every version pointing at it loses its slot (the trigger stays)."""
    ws, _, q = svc.require_project()
    reg = LoraRegistry(ws)
    r = await asyncio.to_thread(reg.get, lid)
    if r is None:
        raise HTTPException(404, "LoRA not found")
    await asyncio.to_thread(reg.delete, lid)
    project_id = (ws.info() or {}).get("id") or ws.path.name
    unpublish(q.roster, Path(svc.app.settings.models_root), project_id, lid)
    for p in await asyncio.to_thread(StoryStore(ws).clear_lora, lid):
        _changed(svc, p)
    svc.hub.broadcast("lora.changed", {"id": lid, "profile_id": r.profile_id, "version": r.version, "deleted": True})
    return {"deleted": lid}


# ---- shots (SY2, 17 §3c) --------------------------------------------------------------------------------------------------------------
class ShotCreate(BaseModel):
    name: str
    stage_id: str | None = None                   # with camera_id: the version is made from this camera (its frame and clip arrive as takes)
    camera_id: str | None = None
    clip_id: str | None = None                    # a clip to start from (Animate's "Make a shot from this clip")
    frame_asset_id: str | None = None
    source: Literal["made", "bin"] = "made"       # D259: the frame / clip brought from the Bin (not of the shot's clay)


class TakeBody(BaseModel):
    kind: Literal["image", "clip"]
    id: str
    use: bool | None = None                       # make it the frame / clip; None: only when the slot is empty
    source: Literal["made", "bin"] = "made"       # D259 (proto04_UI UQ2): "bin" — a picture or clip of the Bin given to the shot, not made for it


def _shot_changed(svc, s: Shot) -> None:
    """RC2a: a shot is in its node's file — its name is the node's title, a new one is a new node — so the Flow hears it too."""
    svc.hub.broadcast("story.changed", {"kind": "shot", "id": s.id, "revision": s.revision})
    svc.hub.broadcast("story.changed", {"kind": "flow", "id": s.owner_node, "revision": 0})


def _check_source(ws, cat, body: ShotCreate) -> int | None:
    """The stage and camera exist (→ the stage's revision), the clip exists, the frame is an image."""
    rev = None
    if (body.stage_id is None) != (body.camera_id is None):
        raise HTTPException(422, "a stage source names both the stage and the camera")
    if body.stage_id:
        st = StageStore(ws).get(body.stage_id)
        if st is None or not any(c.id == body.camera_id for c in st.cameras):
            raise HTTPException(422, "the stage or its camera does not exist")
        rev = st.revision
    if body.clip_id and ClipStore(ws).get(body.clip_id) is None:
        raise HTTPException(422, "the clip does not exist")
    if body.frame_asset_id:
        rec = cat.get(body.frame_asset_id)
        if rec is None or rec.trashed_at is not None or rec.kind != "image":
            raise HTTPException(422, "the frame must be an image in the Catalogue")
    return rev


@router.get("/story/shots", response_model=ShotList)
async def shots_list(svc: Svc):
    ws, _, _ = svc.require_project()
    return {"items": [s.model_dump() for s in await asyncio.to_thread(StoryStore(ws).shots)]}


SHOT_GUIDE_S = 30.0                                # D96 (05 §3): about 30 s a Shot, a guideline — the card warns past it


FINAL_KINDS = ("plate", "layer", "composition", "finish", "take")


def _stale_steps(g: Any, v: Any, st: Any) -> list[str]:
    """U0 (FE#3): the board's cells that are stale, from RC1's graph — the frame, the clip and the lip-sync steps, the final when any of its
    layers, its composition, its finish or its render is behind, and the stage when it moved on since the version pinned it."""
    out = [k for k in ("frame", "clip", "lipsync") if any(n.id == f"step:{k}" and n.state == "stale" for n in g.nodes)]
    if version_stage_stale(v, st):                                             # D178: only a part it reads
        out.append("stage")
    if any(n.kind in FINAL_KINDS and n.state == "stale" for n in g.nodes):
        out.append("final")
    return out


def _cards(svc, ws) -> dict:
    """RC2b: every shot's card, its records read once (the finals, the nodes, the Cast, the stages, the clips) and RC1's graph per shot for
    its stale and owed counts."""
    from ..clips import ClipStore
    from ..compositions import CompositionStore
    from ..finals import FinalStore
    from ..shot_recipe import ShotRecipe, clay_template
    store = StoryStore(ws)
    finals = FinalStore(ws).list()
    nodes = store.flow_nodes()
    profiles = {p.id: p for p in store.profiles()}
    stages, comps, clips, cat = StageStore(ws), CompositionStore(ws), ClipStore(ws), svc.catalogue
    reader = StampReader(stages=stages, groups=svc.groups, story=store)
    jobs = list(svc.queue.jobs.values()) if svc.queue else []
    stage_of: dict[str, Any] = {}
    clip_of: dict[str, Any] = {}

    def stage(sid: str | None) -> Any:
        if sid and sid not in stage_of:
            stage_of[sid] = stages.get(sid)
        return stage_of.get(sid) if sid else None

    def clip(cid: str | None) -> Any:
        if cid and cid not in clip_of:
            clip_of[cid] = clips.get(cid)
        return clip_of.get(cid) if cid else None
    items = []
    for s in store.shots():
        v = s.version()
        fin = final_for(s.id, v, finals)
        clay = clay_template(v, fin) if fin is not None and fin.shot_id == s.id else None              # RC1, W39: a final shot puts it on the clay route
        if clay is not None:
            v = v.model_copy(update={"recipe": (v.recipe or ShotRecipe()).model_copy(update={"template": clay})})
        rc0 = recipe_state(v, reader)
        node = nodes.get(s.owner_node) if s.owner_node else None
        st = stage(v.stage_id) or (stage(fin.stage_id) if fin is not None else None)
        g = shot_graph(s, v, rc0=rc0, node=node, profiles=profiles, stage=st, final=fin, composition=comps.get(fin) if fin is not None else None,
                       clip_asset=lambda cid: (clip(cid).asset_id if clip(cid) else None), jobs=jobs)
        c = clip(v.clip_id)
        length, src = None, None
        if c is not None and c.fps:
            length, src = c.frames / float(c.fps), "clip"
        elif fin is not None and fin.rate:
            length, src = fin.frames / float(fin.rate), "final"
        elif v.animatic is not None and v.animatic.fps:                                       # C3 (Q6): the animatic's length, before any model runs
            length, src = v.animatic.frames / float(v.animatic.fps), "animatic"
        elif node is not None and cat is not None:
            secs = [a.duration_s for a in (cat.get(ln.audio_asset_id) for ln in node.lines if ln.audio_asset_id) if a is not None and a.duration_s]
            if secs:
                length, src = float(sum(secs)), "lines"
        items.append({"shot_id": s.id, "node_id": s.owner_node, "version": v.id, "route": g.route,
                      "take_asset_id": v.frame_asset_id or (c.asset_id if c else None) or (v.animatic.asset_id if v.animatic is not None else None),   # C3: the card's picture, the animatic last
                      "length_s": round(length, 2) if length is not None else None, "length_from": src, "stale": g.stale, "owed": g.owed,
                      "stale_steps": _stale_steps(g, v, st)})
    return {"items": items, "guide_s": SHOT_GUIDE_S}


@router.get("/story/shots/cards", response_model=ShotCards)
async def shot_cards(svc: Svc):
    """RC2b (D96): the Shot cards' facts for the Flow and the Shots list — each shot's take, length (the 30 s guide warns past it) and its
    recipe graph's stale and owed counts, in one call."""
    ws, _, _ = svc.require_project()
    return await asyncio.to_thread(_cards, svc, ws)


class ShotOutputs(BaseModel):
    """K8a (D214): each shot's outputs as the episode bench takes them, best first (final, draft, animatic)."""
    items: dict[str, list[ShotOutput]]


def shot_outputs(ws: Any) -> dict[str, list[ShotOutput]]:
    """K8a: every shot's outputs (strips.outputs_of), its graphs read once each."""
    from ..finals import FinalStore
    from ..nodegraph.store import GraphStore
    from ..strips import graph_output_clip, outputs_of
    graphs, finals = GraphStore(ws.path), FinalStore(ws).list()
    seen: dict[str, str | None] = {}

    def clip_of(gid: str | None) -> str | None:
        if not gid:
            return None
        if gid not in seen:
            seen[gid] = graph_output_clip(graphs.get(gid))
        return seen[gid]
    return {s.id: outputs_of(s, finals, clip_of) for s in StoryStore(ws).shots()}


@router.get("/story/shots/outputs", response_model=ShotOutputs)
async def shots_outputs(svc: Svc):
    """K8a (D214, proto03 18): every shot's outputs by state — what the episode bench lays as a strip and offers as a strip's newer output."""
    ws, _, _ = svc.require_project()
    return {"items": await asyncio.to_thread(shot_outputs, ws)}


@router.post("/story/shots", response_model=Shot)
async def shot_create(svc: Svc, body: ShotCreate):
    ws, cat, _ = svc.require_project()
    rev = await asyncio.to_thread(_check_source, ws, cat, body)
    try:
        s = await asyncio.to_thread(StoryStore(ws).create_shot, body.name, stage_id=body.stage_id, camera_id=body.camera_id, stage_revision=rev,
                                    clip_id=body.clip_id, frame_asset_id=body.frame_asset_id, source=body.source)
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


@router.get("/story/shots/{sid}", response_model=Shot)
async def shot_get(svc: Svc, sid: str):
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(StoryStore(ws).shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    return s.model_dump()


def _range_inside_scene(ws, sid: str, body: dict) -> None:
    """RS3 (D197 Q2b): a shot is its scene — a version's range is the scene's, set on Clay's timeline, so a patch naming one is refused.
    (C3's check that a range lay inside the scene's length went with it: no range is taken here any more — JF3, review J20.)"""
    if any(isinstance(p, dict) and isinstance(p.get("range"), dict) for p in (body.get("versions") or [])):
        raise HTTPException(422, "a shot is its scene (RS3, D197 Q2b): its frames are the scene's range — set them on Clay's timeline")


@router.patch("/story/shots/{sid}", response_model=Shot)
async def shot_patch(svc: Svc, sid: str, body: dict):
    ws, _, _ = svc.require_project()
    await asyncio.to_thread(_range_inside_scene, ws, sid, body)
    try:
        s = await asyncio.to_thread(StoryStore(ws).patch_shot, sid, body)
    except KeyError:
        raise HTTPException(404, "shot not found")
    except StaleShot as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


class AnimaticIn(BaseModel):
    """C3 (D181, 04 §4.3; Q6): Record ▶ — the frames the client rendered (the lit clay through the shot's camera, its range, the draft
    size), each a PNG already put through `PUT /blobs/{sha}`, in order."""
    frames: list[str] = Field(min_length=1)
    fps: int = Field(24, ge=1, le=120)


@router.post("/story/shots/{sid}/versions/{vid}/animatic", response_model=Shot)
async def shot_animatic(svc: Svc, sid: str, vid: str, body: AnimaticIn):
    """C3: the animatic as a clip of the project (its master the frames, a proxy encoded now, the proxy a video asset in the shot's home,
    the Bin's tile), on the version with the scene's revision — the row says *stale* once the scene moves on. No GPU, no job."""
    import shutil
    from ..bins import land
    ws, cat, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    try:
        v = s.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    if not v.stage_id:
        raise HTTPException(422, "the shot has no scene yet — the animatic is the scene through its camera")
    st = await asyncio.to_thread(StageStore(ws).get, v.stage_id)
    if st is None:
        raise HTTPException(422, "the shot's scene is gone")
    from .finals import _blob
    blobs = [_blob(ws, sha) for sha in body.frames]
    origin = JobOrigin(suite="stage", surface=FOR_SHOT, ref=sid, payload={"shot_id": sid, "version": vid, "animatic": True})

    def make() -> tuple[Shot, Any]:
        clips = ClipStore(ws)
        tmp = ws.temp_dir / "animatic" / new_id("tmp")
        tmp.mkdir(parents=True, exist_ok=True)
        frames = []
        for i, b in enumerate(blobs):
            p = tmp / f"{i:06d}.png"
            shutil.copyfile(b, p)                                           # a blob is shared by its hash: copied, the clip moves its own
            frames.append(p)
        rec = clips.create(frames, model_id="animatic", preset="draft", prompt=s.name, seed=0, fps=body.fps, start_asset_id="", beats=[],
                           params={"animatic": True, "shot_id": sid, "version": vid, "stage_id": st.id, "stage_revision": st.revision, "camera_id": v.camera_id})
        shutil.rmtree(tmp, ignore_errors=True)
        rec = clips.encode_proxy(rec)
        asset = cat.ingest_file(ws.path / rec.proxy_path, kind="video", in_place=True, suite="stage", model_id="animatic", prompt_text=s.name,
                                params={"clip_id": rec.id, "animatic": True, "shot_id": sid, "version": vid, "stage_id": st.id, "stage_revision": st.revision},
                                lineage_kind="animatic", frames=rec.frames, w=rec.w, h=rec.h, origin=origin)
        asset = cat.make_thumbs(asset, clips.frame_path(rec.id, 0))
        rec.asset_id = asset.id
        clips.save(rec)
        if svc.groups is not None:
            land(svc.groups, ws, origin, [asset.id])                        # the shot's home (U2e): the Bin under the shot
        a = Animatic(clip_id=rec.id, asset_id=asset.id, frames=rec.frames, fps=rec.fps, size={"w": rec.w, "h": rec.h}, stage_id=st.id, stage_revision=st.revision)
        return store.set_animatic(sid, vid, a), asset
    try:
        s, asset = await asyncio.to_thread(make)
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("asset.created", asset.model_dump())
    _shot_changed(svc, s)
    return s.model_dump()


@router.delete("/story/shots/{sid}", response_model=Deleted)
async def shot_delete(svc: Svc, sid: str):
    ws, _, _ = svc.require_project()
    if not await asyncio.to_thread(StoryStore(ws).delete_shot, sid):
        raise HTTPException(404, "shot not found")
    svc.hub.broadcast("story.changed", {"kind": "shot", "id": sid, "revision": 0, "deleted": True})
    svc.hub.broadcast("story.changed", {"kind": "flow", "id": None, "revision": 0})   # RC2a: its bare node went, or its node has a fresh shot
    return {"deleted": sid}


@router.post("/story/shots/{sid}/versions", response_model=Shot)
async def shot_new_version(svc: Svc, sid: str):
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).new_shot_version, sid)
    except KeyError:
        raise HTTPException(404, "shot not found")
    _shot_changed(svc, s)
    return s.model_dump()


@router.post("/story/shots/{sid}/versions/{vid}/take", response_model=Shot)
async def shot_take(svc: Svc, sid: str, vid: str, body: TakeBody):
    """Record a take (an image or a clip) on an open version; `use` makes it the frame / clip."""
    ws, cat, _ = svc.require_project()
    if body.kind == "clip":
        if await asyncio.to_thread(ClipStore(ws).get, body.id) is None:
            raise HTTPException(422, "the clip does not exist")
    else:
        rec = await asyncio.to_thread(cat.get, body.id)
        if rec is None or rec.trashed_at is not None or rec.kind != "image":
            raise HTTPException(422, "the frame must be an image in the Catalogue")
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    try:
        v = s.version(vid)
        rev = None
        if v.stage_id:
            st = await asyncio.to_thread(StageStore(ws).get, v.stage_id)
            rev = st.revision if st else None
        s = await asyncio.to_thread(store.add_take, sid, vid, body.kind, body.id, use=body.use, stage_revision=None if body.source == "bin" else rev,
                                    source=body.source)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


class RecipeStepOut(BaseModel):
    id: str
    label: str
    inputs: list[str]
    state: Literal["fresh", "stale", "missing", "planned"]
    reasons: list[str]
    wave: str | None
    experimental: bool
    runs: int
    kind: str | None
    seconds: float | None
    job_id: str | None
    outputs: list[str]
    at: str | None


class RecipeOut(BaseModel):
    shot_id: str
    version: str
    template: str
    label: str
    steps: list[RecipeStepOut]
    stale: int
    stale_seconds: float


class TemplateBody(BaseModel):
    template: str


class PlanStep(BaseModel):
    id: str
    label: str
    how: Literal["server", "passes", "stage", "manual"]
    kind: str | None
    seconds: float | None
    after: list[str]
    reasons: list[str]


class RunStaleBody(BaseModel):
    dry: bool = False                             # the plan and its cost only (the confirm shows it)
    passes: dict[str, str] | None = None          # a stage still's fresh passes (the client rendered them; `how: passes`)


class QueuedStep(BaseModel):
    step: str
    job_ids: list[str]


class RunStaleOut(BaseModel):
    plan: list[PlanStep]
    queued: list[QueuedStep]
    then: list[str]                               # queued by the server when the steps before them finish
    elsewhere: list[str]                          # made again by hand: a stage-guided clip (Animate · Clay), an edit (Image · Edit)
    seconds: float


@router.get("/story/recipe-templates", response_model=list[Template])
async def recipe_templates():
    """RC0 (D96, 05 §3): the shot recipe templates — every step named, the clay pipeline's with the wave that makes them runnable."""
    return [t.model_dump() for t in TEMPLATES.values()]


@router.get("/story/shots/{sid}/recipe", response_model=RecipeOut)
async def shot_recipe(svc: Svc, sid: str, version: str | None = None):
    """RC0 (D96, 05 §4): a shot version's recipe — its steps in the template's order, each fresh, stale (with the reasons), missing or
    planned, with the last run's cost; a step after a stale one is stale."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    try:
        v = s.version(version)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    reader = StampReader(stages=StageStore(ws), groups=svc.groups, story=store)
    v = await asyncio.to_thread(_clay_if_final, ws, s, v)
    out = await asyncio.to_thread(recipe_state, v, reader)
    if out["template"].startswith("clay"):                                       # RC1: a clay version's steps live in its final, stage and Cast
        g = await asyncio.to_thread(_graph, svc, ws, store, s, v, out)
        out = {**out, "steps": clay_rows(out["steps"], g)}
        out["stale"] = sum(1 for r in out["steps"] if r["state"] == "stale")
    return {"shot_id": s.id, "version": v.id, **out}


def _clay_if_final(ws, s, v):
    """RC1: a version whose shot has a final shot made for it reads as the clay route (a final made before the final shot set the
    template itself); W39: an Image to video or stage template too (clay_template)."""
    if v.recipe and v.recipe.template and v.recipe.template.startswith("clay"):
        return v
    from ..finals import FinalStore
    from ..shot_recipe import ShotRecipe, clay_template
    f = final_for(s.id, v, FinalStore(ws).list())
    clay = clay_template(v, f) if f is not None and f.shot_id == s.id else None
    return v.model_copy(update={"recipe": (v.recipe or ShotRecipe()).model_copy(update={"template": clay})}) if clay else v


def _graph(svc, ws, store: StoryStore, s, v, rc0: dict) -> ShotGraph:
    """RC1: the version's graph from its records (the final made for it, its stage, the Cast, the node that binds it, the queue)."""
    from ..clips import ClipStore
    from ..compositions import CompositionStore
    from ..finals import FinalStore
    stage = StageStore(ws).get(v.stage_id) if v.stage_id else None
    fin = final_for(s.id, v, FinalStore(ws).list())
    if stage is None and fin is not None:
        stage = StageStore(ws).get(fin.stage_id)
    comp = CompositionStore(ws).get(fin) if fin is not None else None
    nodes = store.flow_nodes()
    node = next((n for n in nodes.values() if n.shot_id == s.id), None) or (nodes.get(s.owner_node) if s.owner_node else None)
    clips = ClipStore(ws)

    def clip_asset(cid: str) -> str | None:
        c = clips.get(cid)
        return c.asset_id if c else None
    jobs = list(svc.queue.jobs.values()) if svc.queue else []
    return shot_graph(s, v, rc0=rc0, node=node, profiles={p.id: p for p in store.profiles()}, stage=stage, final=fin, composition=comp,
                      clip_asset=clip_asset, jobs=jobs)


@router.get("/story/shots/{sid}/graph", response_model=ShotGraph, response_model_by_alias=True)
async def shot_recipe_graph(svc: Svc, sid: str, version: str | None = None):
    """RC1 (D96, proto01_animate 28): a shot version's recipe as a graph — one node per thing it is made of (characters, their animation
    references, the stage's camera and motion, RC0's steps, the final's plate and layers, the composition, the finish, the take), the edges
    where a step reads another, each done, stale (with why), owed, running or none; stale spreads along the edges."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    try:
        v = s.version(version)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    reader = StampReader(stages=StageStore(ws), groups=svc.groups, story=store)
    v = await asyncio.to_thread(_clay_if_final, ws, s, v)
    rc0 = await asyncio.to_thread(recipe_state, v, reader)
    g = await asyncio.to_thread(_graph, svc, ws, store, s, v, rc0)
    return g.model_dump(by_alias=True)


@router.get("/story/shots/{sid}/versions/{vid}/level", response_model=ShotLevel, response_model_by_alias=True)
async def shot_level_route(svc: Svc, sid: str, vid: str):
    """K6a (D211, proto03 16): the shot's level in the node editor — Scene · Lines · Draft · Post · Output from the records, the two graphs'
    states from their plans (what Draft shows), the wires fixed."""
    from ..clips import ClipStore
    from ..nodegraph.store import GraphStore
    from .graphs import graphs_plan
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, f"no shot {sid}")
    try:
        v = s.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    stage = await asyncio.to_thread(StageStore(ws).get, v.stage_id) if v.stage_id else None
    passes = next((p for p in (stage.passes if stage else []) if p.get("camera_id") == v.camera_id), None)
    nodes = await asyncio.to_thread(store.flow_nodes)
    node = next((n for n in nodes.values() if n.shot_id == s.id), None) or (nodes.get(s.owner_node) if s.owner_node else None)
    gs = GraphStore(ws.path)
    graphs: dict[str, Any] = {}
    plans: dict[str, Any] = {}
    for part, gid in (("draft", v.draft_graph_id), ("post", v.post_graph_id)):
        g = await asyncio.to_thread(gs.get, gid) if gid else None
        graphs[part] = g
        plans[part] = await graphs_plan(svc, gid) if g is not None else None
    clips = ClipStore(ws)

    def clip_asset(cid: str) -> str | None:
        c = clips.get(cid)
        return c.asset_id if c else None
    lv = shot_level(s, v, node=node, stage=stage, passes=passes, graphs=graphs, plans=plans, clip_asset=clip_asset)
    return lv.model_dump(by_alias=True)


@router.put("/story/shots/{sid}/versions/{vid}/settings", response_model=Shot)
async def shot_settings(svc: Svc, sid: str, vid: str, body: dict[str, Any]):
    """RS4c (D197, PG9): the version's forms, part by part (`still`, `clip`, `i2v`; null clears one) — what the Still, the stage clip and
    Image to video show when the shot opens. A final version keeps its own (422)."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).set_shot_settings, sid, vid, body)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:                                          # pydantic's ValidationError too
        raise HTTPException(422, str(e)[:600])
    _shot_changed(svc, s)
    return s.model_dump()


class ShotKeyTake(BaseModel):
    """D246 (KY1): a key taken at a frame — the passes the page rendered there through the shot's camera (each a PNG put through
    `PUT /blobs/{sha}`, as the Still's), the clay's stamp at the frame; `key_id` takes an existing key again."""
    frame: int = Field(ge=0)
    camera_id: str
    revision: int
    size: dict[str, int]
    passes: dict[str, str]
    keypoints: list[Any] = []
    legend: dict[str, Any] = {}
    stamp: str = Field("", max_length=128)
    key_id: str | None = Field(None, pattern=r"^key_[A-Za-z0-9_]{1,40}$")
    source: Literal["clay", "sketch"] = "clay"
    sketch_layer: str | None = Field(None, max_length=40)


class ShotKeyMove(BaseModel):
    frame: int = Field(ge=0)


class ShotKeysRemove(BaseModel):
    ids: list[str] | None = Field(None, max_length=64)              # none: every key of the version


def _key_error(e: Exception) -> HTTPException:
    return HTTPException(404, str(e.args[0])) if isinstance(e, KeyError) else HTTPException(422, str(e)[:600])


@router.post("/story/shots/{sid}/versions/{vid}/keys", response_model=Shot)
async def shot_key_take(svc: Svc, sid: str, vid: str, body: ShotKeyTake):
    """D246 (KY1): a key of the shot taken at a frame (or taken again: `key_id`) — its passes made assets on the scene's album page as
    the Still's are (`stage-pass`, the key's frame in their params), kept on the open version with the clay's stamp. No GPU."""
    from .stages import PassesUpload, ingest_passes
    ws, catalogue, _ = svc.require_project()
    groups = svc.require_groups()
    s = await asyncio.to_thread(StoryStore(ws).shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    v = next((x for x in s.versions if x.id == vid), None)
    if v is None:
        raise HTTPException(404, f"{sid} has no version {vid}")
    if v.state != "open":
        raise HTTPException(422, f"version {vid} is final — its keys are the ones it was made with")
    if not v.stage_id:
        raise HTTPException(422, "the shot has no scene to take a key from")
    st = await asyncio.to_thread(StageStore(ws).get, v.stage_id)
    if st is None:
        raise HTTPException(404, "the shot's scene is gone")
    if not any(c.id == body.camera_id for c in st.cameras):
        raise HTTPException(422, f"camera {body.camera_id!r} is not in the scene")
    if body.key_id and not any(k.id == body.key_id for k in v.keys):
        raise HTTPException(404, f"no key {body.key_id}")
    up = PassesUpload(camera_id=body.camera_id, revision=body.revision, size=body.size, passes=body.passes, keypoints=body.keypoints, legend=body.legend)
    assets, _gid = await ingest_passes(svc, ws, catalogue, groups, st, up, surface="shot-key", extra={"shot_id": sid, "key_frame": body.frame})
    key = ShotKey(**({"id": body.key_id} if body.key_id else {}), frame=body.frame, camera_id=body.camera_id, size=body.size, passes=assets, stamp=body.stamp,
                  source=body.source, sketch_layer=body.sketch_layer if body.source == "sketch" else None)
    try:
        s = await asyncio.to_thread(StoryStore(ws).set_shot_key, sid, vid, key)
    except (KeyError, ValueError) as e:
        raise _key_error(e) from e
    _shot_changed(svc, s)
    return s.model_dump()


@router.patch("/story/shots/{sid}/versions/{vid}/keys/{kid}", response_model=Shot)
async def shot_key_move(svc: Svc, sid: str, vid: str, kid: str, body: ShotKeyMove):
    """D246: a key moved to another frame (one key per frame)."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).move_shot_key, sid, vid, kid, body.frame)
    except (KeyError, ValueError) as e:
        raise _key_error(e) from e
    _shot_changed(svc, s)
    return s.model_dump()


@router.post("/story/shots/{sid}/versions/{vid}/keys/remove", response_model=Shot)
async def shot_keys_remove(svc: Svc, sid: str, vid: str, body: ShotKeysRemove):
    """D246: keys removed (none named: every key of the version); their passes stay in the Bin."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).remove_shot_keys, sid, vid, body.ids)
    except (KeyError, ValueError) as e:
        raise _key_error(e) from e
    _shot_changed(svc, s)
    return s.model_dump()


class ShotKeySeed(BaseModel):
    seed: int | None = Field(None, ge=1, le=2**31 - 1)              # none: a new one on the next draw


@router.put("/story/shots/{sid}/versions/{vid}/keys/seed", response_model=Shot)
async def shot_key_seed(svc: Svc, sid: str, vid: str, body: ShotKeySeed):
    """D248: the seed every key of the shot is drawn with — kept on the version, shown beside *Draw the keys*."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).set_key_seed, sid, vid, body.seed)
    except (KeyError, ValueError) as e:
        raise _key_error(e) from e
    _shot_changed(svc, s)
    return s.model_dump()


class MultishotPlanBody(BaseModel):
    shot_ids: list[str] = Field(min_length=1, max_length=64)        # the range picked on Episode's route, in its order
    settings: MultishotSettings = Field(default_factory=MultishotSettings)


class MultishotPass(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    window: Window
    recipe: dict[str, Any]                                          # an I2V recipe on the multishot model — POST /jobs with it
    origin_payload: dict[str, Any]                                  # origin {suite: story, surface: multishot, payload: this}


class MultishotPlan(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str
    fps: int
    passes: list[MultishotPass]
    skipped: list[Piece]                                            # the shots that cannot go into a pass, with why
    seconds_each: float | None = None                               # the model's measured time for a pass (its preset)


@router.post("/story/multishot/plan", response_model=MultishotPlan)
async def multishot_plan(svc: Svc, body: MultishotPlanBody):
    """KY5 (D251): a range of shots as multishot passes — each shot's piece (its first key or its still, its other keys, its length), the
    windows of at most `max_shots` shots and `max_seconds` meeting at a cut, each window's screenplay and the I2V recipe that makes it.
    Nothing is queued: the sheet shows the split and the words, then posts each recipe to /jobs (origin surface `multishot`)."""
    from ..models import registry
    from ..multishot import led, origin_payload, pass_geometry, piece_of, recipe_of, windows
    ws, _, _ = svc.require_project()
    specs = registry.multishot_specs()
    spec = registry.get(body.settings.model_id) if body.settings.model_id else (specs[0] if specs else None)
    if spec is None or not spec.recipes.multishot:
        raise HTTPException(409, "no model in this build makes several shots in one pass")
    fps, step = pass_geometry(spec)

    def plan() -> dict[str, Any]:
        story = StoryStore(ws)
        pieces = [piece_of(ws, story, sid, fps) for sid in dict.fromkeys(body.shot_ids)]
        ws_ = windows(ws, story, pieces, body.settings, fps, step)
        lead = int(spec.recipes.extend_lead or 0)                       # D256: each pass after the first led in by the one before
        if lead:
            ws_ = [w if i == 0 else led(ws, story, w, ws_[i - 1], lead, step, fps) for i, w in enumerate(ws_)]
        preset = (spec.video.presets.get("draft") if spec.video else None)
        return {"model_id": spec.id, "fps": fps, "skipped": [p.model_dump() for p in pieces if p.problem],
                "passes": [{"window": w.model_dump(), "recipe": recipe_of(w, body.settings, spec), "origin_payload": origin_payload(w)} for w in ws_],
                "seconds_each": getattr(preset, "seconds", None)}
    return await asyncio.to_thread(plan)


class ShotKeyStrength(BaseModel):
    strength: float | None = Field(None, ge=0.1, le=1.0)          # none: the context's default


@router.put("/story/shots/{sid}/versions/{vid}/keys/{kid}/strength", response_model=Shot)
async def shot_key_strength(svc: Svc, sid: str, vid: str, kid: str, body: ShotKeyStrength):
    """D252: how strongly a model holds this key — in a multishot pass and in a clip from the keys (none: the default there)."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).set_key_strength, sid, vid, kid, body.strength)
    except (KeyError, ValueError) as e:
        raise _key_error(e) from e
    _shot_changed(svc, s)
    return s.model_dump()


class ShotKeyPictureBody(BaseModel):
    asset_id: str | None = Field(None, pattern=r"^ast_[A-Za-z0-9_]{1,40}$")   # none: the key back to its clay
    edited: bool = False                                            # a picture saved from Edit (added to the key's versions), else one of its own
    from_bin: bool = False                                          # D259: a picture of the Bin given to the key (added to its versions, marked "bin")


class ShotKeyEditOpened(BaseModel):
    document_id: str


@router.post("/story/shots/{sid}/versions/{vid}/keys/{kid}/picture", response_model=Shot)
async def shot_key_picture(svc: Svc, sid: str, vid: str, kid: str, body: ShotKeyPictureBody):
    """D246 (KY2): the key's picture in use — one of its own versions again, back to its clay (none), or a picture saved from Edit added as
    its newest version (`edited`)."""
    ws, catalogue, _ = svc.require_project()
    store = StoryStore(ws)
    try:
        if body.edited or body.from_bin:
            rec = catalogue.get(body.asset_id) if body.asset_id else None
            if rec is None or rec.kind != "image" or rec.trashed_at is not None:
                raise ValueError("an edited picture names an image of the project" if body.edited else "the key's picture must be a picture of the project")
            s0 = await asyncio.to_thread(store.shot, sid)
            v = next((x for x in (s0.versions if s0 else []) if x.id == vid), None)
            k = next((x for x in (v.keys if v else []) if x.id == kid), None)
            s = await asyncio.to_thread(store.add_key_picture, sid, vid, kid, ShotKeyPicture(asset_id=body.asset_id, kind="bin" if body.from_bin else "edited",
                                                                                                         stamp=k.stamp if k else ""))
        else:
            s = await asyncio.to_thread(store.use_key_picture, sid, vid, kid, body.asset_id)
    except (KeyError, ValueError) as e:
        raise _key_error(e) from e
    _shot_changed(svc, s)
    return s.model_dump()


@router.post("/story/shots/{sid}/versions/{vid}/keys/{kid}/edit", response_model=ShotKeyEditOpened)
async def shot_key_edit(svc: Svc, sid: str, vid: str, kid: str):
    """D246 (KY2): the key opened in Edit — its picture in use (else its clay pass) as the document's layer; the document names the key
    (`meta.shot_key`), so Edit offers *Use as the key's picture and back to Clay*."""
    import numpy as np
    from PIL import Image
    ws, catalogue, _ = svc.require_project()
    s = await asyncio.to_thread(StoryStore(ws).shot, sid)
    v = next((x for x in (s.versions if s else []) if x.id == vid), None)
    k = next((x for x in (v.keys if v else []) if x.id == kid), None)
    if s is None or v is None or k is None:
        raise HTTPException(404, "no such key")
    aid = k.picture or k.passes.get("clay")
    rec = catalogue.get(aid) if aid else None
    if rec is None:
        raise HTTPException(422, "the key has no picture or clay pass to edit")
    with Image.open(catalogue.abs_path(rec)) as im:
        px = np.ascontiguousarray(np.asarray(im.convert("RGBA")))
    docs = svc.require_documents()
    od = await asyncio.to_thread(docs.create, f"{s.name} · key at frame {k.frame}", int(px.shape[1]), int(px.shape[0]), "transparent", rec.id, px)
    od.doc.meta["shot_key"] = {"shot": sid, "version": vid, "key": kid, "frame": k.frame}
    await asyncio.to_thread(od.save)
    return {"document_id": od.doc.id}


class DraftBody(BaseModel):
    graph_id: str | None = Field(None, pattern=r"^grf_[A-Za-z0-9_]{1,40}$")   # a graph of the project's to name; none: a new one from `starter`
    starter: Literal["empty", "one_pass", "from_still", "layered", "from_sketch", "from_keys", "from_keys_depth", "from_references", "speaking", "own"] = "empty"   # KY3: from_keys(_depth); K3d: own — the version's method's, filled from what it ran; K3e: layered; K5d: from_sketch
    add: bool = False                             # D260: the draft has nodes — the starter's go beside them as a way of their own (none: a new draft)


# D263: the method a new draft's starter stands for (the shot's method — the Story ledger's, `own`'s); the rest name none
METHOD_OF_STARTER: dict[str, str] = {"one_pass": "one_pass", "from_still": "start_still", "layered": "layered", "speaking": "speaking"}


def _draft_of(s: Any, vid: str, gs: Any) -> Any:
    """D260: the version's draft graph when it has one on disk (None: none named, or its file gone)."""
    v = next((x for x in s.versions if x.id == vid), None)
    if v is None:
        raise HTTPException(404, f"{s.id} has no version {vid}")
    return gs.get(v.draft_graph_id) if v.draft_graph_id else None


async def _starter_nodes(svc: Svc, ws: Any, s: Any, v: Any, starter: str) -> list[Any]:
    """K3d: the starter's nodes for the version (`own`: its method's — none yet for Layered or Speaking: an empty draft)."""
    from ..nodegraph import Ctx
    from ..nodegraph.backend import InProcessBackend
    from ..nodegraph.starters import build, final_of, starter_for
    final = await asyncio.to_thread(final_of, ws, s.id, v)
    kind = starter_for(v.method, v, final) if starter == "own" else starter
    if starter == "own" and not kind:
        raise ValueError("nothing made for this version yet to make a draft from — pick a starter")
    if not kind or kind == "empty":
        return []
    _, cat, q = svc.require_project()
    figure_words: dict[str, str] = {}
    if kind == "layered":                                                         # D267: Draft makes the rest of the final shot itself
        final, figure_words = await _layered_ready(svc, ws, cat, s, v)
    be = InProcessBackend(ws, cat, q, asyncio.get_running_loop(), "grf_starter")
    ctx = Ctx(root=ws.path, backend=be, variant=svc.app.settings.variant)
    return await asyncio.to_thread(build, ws, ctx, v, kind, v.words, final, figure_words)


async def _layered_ready(svc: Svc, ws: Any, cat: Any, s: Any, v: Any) -> tuple[Any, dict[str, str]]:
    """D267 (proto04_UI 06, F1): the version's newest final, each figure not performed yet prepared as the run prepares it (its reference
    placed, its window, its pose video — no job) and its words; a figure bound to no character, or to one with no animation reference, is
    left out (its layer says why in Process's terms; the Layered tile names it)."""
    from fastapi import HTTPException as _HE
    from ..finals import FinalStore
    from ..nodegraph.starters import layered_final
    from .finals import _figure_words, _place_figure
    final = await asyncio.to_thread(layered_final, ws, s.id, v)
    if final is None:
        return None, {}
    store, words = FinalStore(ws), {}
    for lay in [x for x in final.layers if x.kind == "figure"]:
        if lay.status == "done" and lay.batches:
            continue                                                              # performed: its take stands, its words are its job's
        try:
            w_ = await _figure_words(svc, ws, cat, store, final, lay, final.id, lay.id, None)
        except _HE:
            continue
        words[lay.id] = w_["prompt"]
        if not (lay.reference_asset_id and lay.guide_asset_id):
            pf = await _place_figure(svc, cat, store, w_["f"], w_["layer"], final.id, lay.id, w_["kps"], w_["ref"], w_["mirror"])
            final = await asyncio.to_thread(store.update_layer, final.id, lay.id, reference_asset_id=pf["ref_id"], guide_asset_id=pf["guide"].id, start=pf["start"])
    return await asyncio.to_thread(store.get, final.id), words


@router.post("/story/shots/{sid}/versions/{vid}/draft", response_model=Shot)
async def shot_draft(svc: Svc, sid: str, vid: str, body: DraftBody):
    """K3b (D210, proto03 13): the version's draft — a graph of the project's named, or (none given) a new empty one made and named; Clay's
    Draft shows it."""
    from ..nodegraph.store import GraphStore
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, f"no shot {sid}")
    gs = GraphStore(ws.path)
    if body.graph_id:
        if await asyncio.to_thread(gs.get, body.graph_id) is None:
            raise HTTPException(404, f"no graph {body.graph_id}")
        gid = body.graph_id
    elif body.add and (cur := _draft_of(s, vid, gs)) is not None:          # D260: a starter adds a way beside the draft's branches
        from ..nodegraph.edit import add_beside
        from .graphs import _running
        v = s.version(vid)
        if v.state != "open":
            raise HTTPException(422, f"version {vid} is final — its draft is the one it was made with")
        if _running(ws, cur.id):
            raise HTTPException(409, "the draft is running — stop it or wait for it before adding a way")
        try:
            nodes = await _starter_nodes(svc, ws, s, v, body.starter)
        except ValueError as e:
            raise HTTPException(422, str(e))
        if not nodes:
            raise HTTPException(422, "that starter has no nodes to add — add them in the node editor")
        g, _added = add_beside(cur, nodes, body.starter)
        g = await asyncio.to_thread(gs.put, g, cur.revision)
        svc.hub.broadcast("graph.updated", {"id": g.id, "event": "edited", "revision": g.revision})
        return s.model_dump()
    else:
        try:
            v = s.version(vid)
        except KeyError as e:
            raise HTTPException(404, str(e.args[0]))
        if v.state != "open" and v.draft_graph_id is not None:
            raise HTTPException(422, f"version {vid} is final — its draft is the one it was made with")
        try:
            nodes = await _starter_nodes(svc, ws, s, v, body.starter)
        except ValueError as e:
            raise HTTPException(422, str(e))
        from ..fsio import new_id
        from ..nodegraph import Graph
        from ..nodegraph.starters import output_of
        g = await asyncio.to_thread(gs.create, Graph(id=new_id("grf"), name=f"{s.name} · draft", nodes=nodes, output=output_of(nodes)), name=f"{s.name} · draft")
        gid = g.id
        svc.hub.broadcast("graph.updated", {"id": gid, "event": "created", "revision": g.revision})
    method = None if body.graph_id else METHOD_OF_STARTER.get(body.starter)   # D263: a new draft's starter is the version's method
    try:
        s = await asyncio.to_thread(store.set_shot_draft, sid, vid, gid, method)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


class PostBody(BaseModel):
    graph_id: str | None = Field(None, pattern=r"^grf_[A-Za-z0-9_]{1,40}$")   # a graph of the project's to name; none: a new one reading the draft


@router.post("/story/shots/{sid}/versions/{vid}/post", response_model=Shot)
async def shot_post(svc: Svc, sid: str, vid: str, body: PostBody):
    """K4b (D210, D204; proto03 14): the version's Post graph — named, or (none given) made: From another graph on the draft's output, the
    bottom of Post's stack, nothing copied; Post's steps go above it. The draft comes first."""
    from ..fsio import new_id
    from ..nodegraph import Graph
    from ..nodegraph.store import GraphStore
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, f"no shot {sid}")
    try:
        v = s.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    gs = GraphStore(ws.path)
    if body.graph_id:
        if await asyncio.to_thread(gs.get, body.graph_id) is None:
            raise HTTPException(404, f"no graph {body.graph_id}")
        gid = body.graph_id
    else:
        if not v.draft_graph_id:
            raise HTTPException(422, "make the shot's draft first — Post reads it")
        nodes = [{"id": "draft", "kind": "graph_output", "label": "the draft", "props": {"graph_id": v.draft_graph_id}, "at": [0, 0]}]
        g = await asyncio.to_thread(gs.create, Graph.model_validate({"id": new_id("grf"), "name": f"{s.name} · post", "nodes": nodes, "output": "draft"}),
                                    name=f"{s.name} · post")
        gid = g.id
        svc.hub.broadcast("graph.updated", {"id": gid, "event": "created", "revision": g.revision})
    try:
        s = await asyncio.to_thread(store.set_shot_post, sid, vid, gid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    _shot_changed(svc, s)
    return s.model_dump()


@router.put("/story/shots/{sid}/versions/{vid}/template", response_model=Shot)
async def shot_template(svc: Svc, sid: str, vid: str, body: TemplateBody):
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).set_template, sid, vid, body.template)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


@router.post("/story/shots/{sid}/versions/{vid}/run-stale", response_model=RunStaleOut)
async def shot_run_stale(svc: Svc, sid: str, vid: str, body: RunStaleBody):
    """RC0 (D96, 05 §4): *Run stale* — the stale steps in dependency order with their cost; the first ones queued now (their results
    become the version's frame / clip), the server steps after them queued as each finishes. A stage still needs its passes (the client
    renders them and sends them); a stage-guided clip and an edit are made again by hand."""
    ws, _, q = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    try:
        v = s.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    if v.state != "open":
        raise HTTPException(422, f"{s.name} {v.id} is final — make a new version to run it again")
    plan = await asyncio.to_thread(stale_plan, v, StampReader(stages=StageStore(ws), groups=svc.groups, story=store))
    total = round(sum(p["seconds"] or 0 for p in plan), 1)
    elsewhere = [p["id"] for p in plan if p["how"] in ("stage", "manual")]
    first = [p for p in plan if not p["after"] and (p["how"] == "server" or (p["how"] == "passes" and body.passes))]
    then = [p["id"] for p in plan if p not in first and p["how"] == "server"]
    if body.dry or not first:
        return {"plan": plan, "queued": [], "then": then if first else [], "elsewhere": elsewhere, "seconds": total}
    queued = []
    try:
        for p in first:
            run = used_run(v.recipe.step(p["id"]), v)
            recipe = rerun_recipe(run, v, body.passes if p["how"] == "passes" else None)
            jobs = q.submit(recipe, origin=JobOrigin(suite="animate", surface=FOR_SHOT, ref=None, payload={"shot_id": s.id, "version": v.id, "use": True, "chain": then}))
            queued.append({"step": p["id"], "job_ids": [j.id for j in jobs]})
    except ValueError as e:
        raise HTTPException(422, f"Run stale: {e}")
    await q.flush()
    return {"plan": plan, "queued": queued, "then": then, "elsewhere": elsewhere, "seconds": total}


@router.post("/story/shots/{sid}/versions/{vid}/finalize", response_model=Shot)
async def shot_finalize(svc: Svc, sid: str, vid: str):
    """The version becomes final when it has its clip, at any size (D125: approval is the author's decision; the export's checklist notes
    a clip below the format); 422 says why not."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    s = await asyncio.to_thread(store.shot, sid)
    if s is None:
        raise HTTPException(404, "shot not found")
    try:
        v = s.version(vid)
    except KeyError as e:
        raise HTTPException(404, str(e))
    fmt = ws.load().format
    clip = await asyncio.to_thread(ClipStore(ws).get, v.clip_id) if v.clip_id else None
    why = finalize_reason(v, clip.w if clip else None, clip.h if clip else None, fmt.width, fmt.height)
    if why:
        raise HTTPException(422, why)
    s = await asyncio.to_thread(store.finalize_shot, sid, vid, (clip.w, clip.h) if clip else None, (fmt.width, fmt.height))
    _shot_changed(svc, s)
    return s.model_dump()


# ---- the flow (SY3, 17 §3d) ---------------------------------------------------------------------------------------------------------
class ShotNodeCreate(BaseModel):
    """U2 (D157, G12): a new Shot with its scene, stage and camera."""
    title: str = ""
    after: str | None = Field(None, description="the node it follows: placed beside it and connected after it")
    scene: Literal["new", "same"] = Field("new", description="a new scene (and stage), or the same scene as the shot before (a new camera)")
    place_id: str | None = Field(None, description="a new scene from this World place's set; else the shot before's place")
    x: float | None = Field(None, description="W30: where on the Flow it lands (the canvas's right-click); else beside the shot before")
    y: float | None = None
    connect: bool = Field(True, description="W30: connected after `after` (between it and the node it led to); false: it stands alone")


class NodeCreate(BaseModel):
    type: str = "shot"
    title: str = ""
    x: float = 0.0
    y: float = 0.0
    text: str = ""
    target: str | None = None
    shot: bool = True                              # D125 (#4): a Dialogue or Shot node is made with its shot; False for one bound later
    beat_id: str | None = None                     # D125 (S4): made from this spine beat


class BindBody(BaseModel):
    shot_id: str
    version: str | None = None                    # the current one when absent


class SourceBody(BaseModel):
    stage_id: str | None = None
    camera_id: str | None = None


@router.put("/story/shots/{sid}/versions/{vid}/source", response_model=Shot)
async def shot_source(svc: Svc, sid: str, vid: str, body: SourceBody):
    """D125 (S11): point an open version at a stage camera (its stills and clips come back by the camera), or at none (both null)."""
    ws, _, _ = svc.require_project()
    rev = None
    if body.stage_id:
        st = await asyncio.to_thread(StageStore(ws).get, body.stage_id)
        if st is None:
            raise HTTPException(422, f"stage {body.stage_id} not found")
        if body.camera_id not in [c.id for c in st.cameras]:
            raise HTTPException(422, f"camera {body.camera_id} is not in {st.name}")
        rev = st.revision
    try:
        s = await asyncio.to_thread(StoryStore(ws).set_source, sid, vid, body.stage_id, body.camera_id, rev)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


@router.get("/story/shots/{sid}/versions/{vid}/prompt", response_model=ShotPrompt)
async def shot_words(svc: Svc, sid: str, vid: str, purpose: Literal["plate", "still", "performance"] = "still"):
    """U4d (D157, G13; 04 §6): the words of the shot's pictures for a purpose, part by part with their sources (*Show the words*)."""
    ws, _, _ = svc.require_project()
    try:
        return (await asyncio.to_thread(shot_prompt, ws, sid, vid, purpose)).model_dump()
    except KeyError as e:
        raise HTTPException(404, f"{e.args[0]} not found")


class SceneBody(BaseModel):
    """U4 (D157, 04 §2.1): an open version's scene."""
    scene: Literal["new", "same"]
    like: str | None = Field(None, description="`same`: the Shot node whose scene and camera it takes (the shot before on the route)")
    place_id: str | None = Field(None, description="`new`: the World place whose set the new stage is built from (else the node's place)")


@router.post("/story/shots/{sid}/versions/{vid}/scene", response_model=Shot)
async def shot_scene(svc: Svc, sid: str, vid: str, body: SceneBody):
    """U4 (D157, 04 §2.1, the header's scene menu): *New scene…* — a scene and stage of its own; *Same scene as the shot before* — that
    shot's scene, with a copy of its camera."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).rescene, sid, vid, body.scene, like=body.like, place_id=body.place_id)
    except KeyError as e:
        raise HTTPException(404, f"{e.args[0]} not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    svc.hub.broadcast("story.changed", {"kind": "flow", "id": s.owner_node or s.id, "revision": 0})   # the node's scene moved
    return s.model_dump()


class SpawnBody(BaseModel):
    name: str = ""


# ---- scene groups (RC2c, proto01_animate 31) ---------------------------------------------------------------------------------------------
class SceneCreate(BaseModel):
    name: str
    node_ids: list[str]


class SceneMembers(BaseModel):
    add: list[str] = Field(default_factory=list)
    remove: list[str] = Field(default_factory=list)


def _scenes_out(store: StoryStore) -> dict:
    return {"items": store.scenes(), "revision": store.scene_book().revision}


@router.get("/story/scenes", response_model=SceneList)
async def scenes_list(svc: Svc):
    """RC2c: the scene groups with their member nodes (a scene no node names is not listed)."""
    ws, _, _ = svc.require_project()
    return await asyncio.to_thread(_scenes_out, StoryStore(ws))


@router.post("/story/scenes", response_model=SceneList)
async def scene_create(svc: Svc, body: SceneCreate):
    """A scene around the nodes (each leaves the scene it was in)."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    try:
        await asyncio.to_thread(store.create_scene, body.name, body.node_ids)
    except KeyError as e:
        raise HTTPException(404, f"node {e.args[0]} not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    _flow_changed(svc, None)
    return await asyncio.to_thread(_scenes_out, store)


@router.patch("/story/scenes/{sid}", response_model=SceneList)
async def scene_patch(svc: Svc, sid: str, body: dict):
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    try:
        await asyncio.to_thread(store.patch_scene, sid, body)
    except KeyError:
        raise HTTPException(404, "scene not found")
    except StaleScenes as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _flow_changed(svc, None)
    return await asyncio.to_thread(_scenes_out, store)


@router.post("/story/scenes/{sid}/nodes", response_model=SceneList)
async def scene_members(svc: Svc, sid: str, body: SceneMembers):
    """Nodes join the scene (leaving their own) or leave it; a scene left empty goes."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    try:
        await asyncio.to_thread(store.scene_members, sid, body.add, body.remove)
    except KeyError as e:
        raise HTTPException(404, f"{e.args[0]} not found")
    _flow_changed(svc, None)
    return await asyncio.to_thread(_scenes_out, store)


@router.delete("/story/scenes/{sid}", response_model=Deleted)
async def scene_delete(svc: Svc, sid: str):
    """The frame goes; its nodes stay where they are, in no scene."""
    ws, _, _ = svc.require_project()
    if not await asyncio.to_thread(StoryStore(ws).delete_scene, sid):
        raise HTTPException(404, "scene not found")
    _flow_changed(svc, None)
    return {"deleted": sid}


# ---- Shot templates (RC2e, 06 O2) ------------------------------------------------------------------------------------------------------
class TemplateSave(BaseModel):
    node_id: str
    name: str


class TemplateUse(BaseModel):
    near: str | None = None                       # beside this node: its scene, its place, a camera on its stage
    x: float | None = None
    y: float | None = None


def _templates_out(store: StoryStore) -> dict:
    b = store.shot_templates()
    return {"items": [t.model_dump() for t in b.templates], "revision": b.revision}


def _templates_changed(svc) -> None:
    svc.hub.broadcast("story.changed", {"kind": "templates", "id": None, "revision": 0})


@router.get("/story/shot-templates", response_model=ShotTemplateList)
async def shot_templates(svc: Svc):
    """RC2e: the World's Shot templates (its *Presets*)."""
    ws, _, _ = svc.require_project()
    return await asyncio.to_thread(_templates_out, StoryStore(ws))


@router.post("/story/shot-templates", response_model=ShotTemplateList)
async def shot_template_save(svc: Svc, body: TemplateSave):
    """*Save as a template…*: the node's kind, lines and line, its route and its camera (with its keys)."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    try:
        await asyncio.to_thread(store.save_shot_template, body.node_id, body.name)
    except KeyError:
        raise HTTPException(404, "node not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    _templates_changed(svc)
    return await asyncio.to_thread(_templates_out, store)


@router.patch("/story/shot-templates/{tid}", response_model=ShotTemplateList)
async def shot_template_rename(svc: Svc, tid: str, body: TemplateSave):
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    try:
        await asyncio.to_thread(store.rename_shot_template, tid, body.name)
    except KeyError:
        raise HTTPException(404, "template not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    _templates_changed(svc)
    return await asyncio.to_thread(_templates_out, store)


@router.delete("/story/shot-templates/{tid}", response_model=Deleted)
async def shot_template_delete(svc: Svc, tid: str):
    ws, _, _ = svc.require_project()
    if not await asyncio.to_thread(StoryStore(ws).delete_shot_template, tid):
        raise HTTPException(404, "template not found")
    _templates_changed(svc)
    return {"deleted": tid}


@router.post("/story/shot-templates/{tid}/use", response_model=FlowNode)
async def shot_template_use(svc: Svc, tid: str, body: TemplateUse):
    """*New Shot from a template*: a node of its kind with its lines on its route — beside a node, in that node's scene, with the template's
    camera on its stage."""
    ws, _, _ = svc.require_project()
    try:
        n = await asyncio.to_thread(StoryStore(ws).new_shot_from_template, tid, body.near, body.x, body.y)
    except KeyError as e:
        raise HTTPException(404, f"{e.args[0]} not found")
    if n.shot_id:
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
    _flow_changed(svc, n.id)
    return n.model_dump()


class OwnBody(BaseModel):
    part: Literal["cast"] = "cast"
    own: bool = True


@router.post("/story/flow/nodes/{nid}/own", response_model=FlowNode)
async def flow_own(svc: Svc, nid: str, body: OwnBody):
    """RC2f: a part of a Shot in a scene made independent (its own from now on) or linked again (the scene's)."""
    ws, _, _ = svc.require_project()
    try:
        n = await asyncio.to_thread(StoryStore(ws).own_part, nid, body.part, body.own)
    except KeyError:
        raise HTTPException(404, "node not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    _flow_changed(svc, nid)
    return n.model_dump()


@router.post("/story/shots/{sid}/versions/{vid}/own-stage", response_model=Shot)
async def shot_own_stage(svc: Svc, sid: str, vid: str):
    """RC2f: *Make its stage independent* — the shared stage copied for this version (set, props, lights, figures, cameras and keys)."""
    ws, _, _ = svc.require_project()
    try:
        s = await asyncio.to_thread(StoryStore(ws).own_stage, sid, vid)
    except KeyError as e:
        raise HTTPException(404, f"{e.args[0]} not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    _shot_changed(svc, s)
    return s.model_dump()


@router.post("/story/flow/nodes/{nid}/sibling", response_model=FlowNode)
async def flow_sibling(svc: Svc, nid: str):
    """RC2c / O2: *New Shot from this Shot* — a sibling in the node's scene (one is made around the two when it has none): the stage, the
    place, the Cast pins and the board shared; the lines, a camera of its own (the source's copied with its keys) and the route copied."""
    ws, _, _ = svc.require_project()
    try:
        n = await asyncio.to_thread(StoryStore(ws).new_shot_from, nid)
    except KeyError:
        raise HTTPException(404, "node not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    if n.shot_id:
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
    _flow_changed(svc, n.id)
    return n.model_dump()


def _flow_changed(svc, nid: str | None = None) -> None:
    svc.hub.broadcast("story.changed", {"kind": "flow", "id": nid, "revision": 0})


@router.get("/story/flow", response_model=FlowOut)
async def flow_get(svc: Svc):
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    g, nodes = await asyncio.to_thread(store.flow_state)                     # review K31: the index repaired against the nodes it is sent with
    return {"graph": g.model_dump(by_alias=True), "nodes": [n.model_dump() for n in nodes.values()]}


@router.get("/story/profiles/{pid}/versions/{vid}/shell-rig", response_model=ShellRig)
async def profile_shell_rig(svc: Svc, pid: str, vid: str):
    """D231 (proto01_rig 02 §9): the version's shell rig — how its shell is bound (the way, painted weights, faces removed, cuts); the
    default (the hybrid, nothing painted) when none is kept, marked stale when the one kept was made on another shell."""
    ws, _, _ = svc.require_project()
    v = await asyncio.to_thread(_version_or_404, ws, pid, vid)
    return await asyncio.to_thread(read_rig, ws.story_dir, pid, vid, v.shell_asset_id)


@router.put("/story/profiles/{pid}/versions/{vid}/shell-rig", response_model=ShellRig)
async def profile_shell_rig_put(svc: Svc, pid: str, vid: str, body: ShellRig):
    """D231: keep the version's shell rig for its shell now, from the rig read at `revision` (409 when another write came between)."""
    ws, _, _ = svc.require_project()
    v = await asyncio.to_thread(_version_or_404, ws, pid, vid)
    if v.state != "open":
        raise HTTPException(409, "a final version's shell rig is not changed")
    try:
        rig = await asyncio.to_thread(write_rig, ws.story_dir, pid, vid, v.shell_asset_id, body)
    except ValueError as e:
        raise HTTPException(409, str(e))
    svc.hub.broadcast("story.changed", {"kind": "shell_rig", "id": pid, "version": vid, "revision": rig.revision})
    return rig


def _version_or_404(ws, pid: str, vid: str):
    p = StoryStore(ws).profile(pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        return p.version(vid)
    except KeyError:
        raise HTTPException(404, f"no version {vid}")


@router.get("/story/profiles/{pid}/versions/{vid}/bin", response_model=VersionBin)
async def profile_version_bin(svc: Svc, pid: str, vid: str):
    """U3 (D157, 03 §5): the version's bin — one grid of its home and role pages, newest first, each creation with its roles."""
    ws, _, _ = svc.require_project()
    p = await asyncio.to_thread(StoryStore(ws).profile, pid)
    if p is None:
        raise HTTPException(404, "profile not found")
    try:
        p.version(vid)
    except KeyError:
        raise HTTPException(404, f"no version {vid}")
    from ..bins import version_bin
    return await asyncio.to_thread(version_bin, svc.require_groups(), p, vid)


@router.post("/story/flow/shots", response_model=FlowNode)
async def flow_shot_create(svc: Svc, body: ShotNodeCreate):
    """U2 (D157, G12; proto01_UI2 04 §7): *New shot* — the node, its scene, the scene's stage and a camera of its own in one call."""
    ws, _, _ = svc.require_project()
    try:
        n = await asyncio.to_thread(StoryStore(ws).make_shot, body.title, after=body.after, scene=body.scene, place_id=body.place_id,
                                    at=(body.x, body.y) if body.x is not None and body.y is not None else None, connect=body.connect)
    except KeyError as e:
        raise HTTPException(404, f"node {e.args[0]} not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    if n.shot_id:
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
    svc.hub.broadcast("story.changed", {"kind": "flow", "id": n.id, "revision": 0})
    return n.model_dump()


class ShotsFromBody(BaseModel):
    """D259 (proto04_UI UQ2, 04 §2.3): *Shots from these, in order* — one new shot per picture or clip, each in a scene of its own (as
    *New shot*), the picture its still or the clip its clip, marked as brought from the Bin."""
    items: list[MaterialItem] = Field(min_length=1, max_length=64)
    after: str | None = Field(None, description="the node the first one follows (each next one follows the one before); none: a chain of their own")


class ShotsFromOut(BaseModel):
    items: list[FlowNode]


def _check_material(ws: Any, cat: Any, items: list[MaterialItem]) -> None:
    for it in items:
        if it.kind == "clip":
            if ClipStore(ws).get(it.id) is None:
                raise HTTPException(422, f"no clip {it.id}")
        else:
            rec = cat.get(it.id)
            if rec is None or rec.trashed_at is not None or rec.kind != "image":
                raise HTTPException(422, f"{it.id} is not a picture of the project")


@router.post("/story/flow/shots/from", response_model=ShotsFromOut)
async def flow_shots_from(svc: Svc, body: ShotsFromBody):
    """D259: *A new shot from it* (one item) and *Shots from these, in order* (several): the storyboard then plays them."""
    ws, cat, _ = svc.require_project()
    await asyncio.to_thread(_check_material, ws, cat, body.items)
    try:
        nodes = await asyncio.to_thread(shots_from, ws, body.items, body.after)
    except KeyError as e:
        raise HTTPException(404, f"node {e.args[0]} not found")
    except ValueError as e:
        raise HTTPException(422, str(e))
    for n in nodes:
        if n.shot_id:
            svc.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
        svc.hub.broadcast("story.changed", {"kind": "flow", "id": n.id, "revision": 0})
    return {"items": [n.model_dump() for n in nodes]}


@router.post("/story/flow/nodes", response_model=FlowNode)
async def flow_node_create(svc: Svc, body: NodeCreate):
    ws, _, _ = svc.require_project()
    if node_type(body.type) not in NODE_TYPES:
        raise HTTPException(422, f"unknown node type {body.type!r}; one of {', '.join(NODE_TYPES)}")
    n = await asyncio.to_thread(StoryStore(ws).create_node, body.type, body.title, body.x, body.y, with_shot=body.shot, text=body.text, target=body.target, beat_id=body.beat_id)
    if n.shot_id:
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
    _flow_changed(svc, n.id)
    return n.model_dump()


@router.patch("/story/flow/nodes/{nid}", response_model=FlowNode)
async def flow_node_patch(svc: Svc, nid: str, body: dict):
    ws, _, _ = svc.require_project()
    board = body.get("board_group_id")
    if board is not None and (not isinstance(board, str) or board not in svc.require_groups().groups):   # D90 (02 §4.2): a board is an album group
        cur = await asyncio.to_thread(StoryStore(ws).flow_node, nid)
        if cur is None or board != cur.board_group_id:                    # a board deleted since stays until it is changed (other saves pass)
            raise HTTPException(422, f"the board {board!r} is not a group of the album")
    place = body.get("place_id")
    if place is not None:                                                  # D93 (C7): where is a Cast place
        p = await asyncio.to_thread(StoryStore(ws).profile, place) if isinstance(place, str) else None
        if p is None or p.cls != "place":
            cur = await asyncio.to_thread(StoryStore(ws).flow_node, nid)
            if cur is None or place != cur.place_id:                       # a place deleted since stays until it is changed
                raise HTTPException(422, f"{place!r} is not a place of the Cast")
    pins = body.get("speaker_versions")
    if pins is not None:                                                   # D93 follow-up: a pin names a character and one of its versions
        if not isinstance(pins, dict) or not all(isinstance(k, str) and isinstance(v, str) for k, v in pins.items()):
            raise HTTPException(422, "speaker_versions maps a character's profile id to one of its version ids")
        store = StoryStore(ws)
        cur = await asyncio.to_thread(store.flow_node, nid)
        for pid, vid in pins.items():
            if cur is not None and cur.speaker_versions.get(pid) == vid:
                continue                                                   # a pin whose character or version was deleted since stays until changed
            p = await asyncio.to_thread(store.profile, pid)
            if p is None or p.cls != "character" or not any(v.id == vid for v in p.versions):
                raise HTTPException(422, f"{vid!r} is not a version of the character {pid!r}")
    try:
        n = await asyncio.to_thread(StoryStore(ws).patch_node, nid, body)
    except KeyError:
        raise HTTPException(404, "node not found")
    except StaleFlow as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    if n.shot_id:                                                          # D125 (#4): its shot may follow the title, or be new
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
    _flow_changed(svc, nid)
    return n.model_dump()


@router.delete("/story/flow/nodes/{nid}", response_model=Deleted)
async def flow_node_delete(svc: Svc, nid: str, shot: Literal["keep", "delete"] = "keep"):
    """The node goes; its shot stays unbound (`shot=keep`) or goes too (`shot=delete`, D125 #4 — its files stay in the Catalogue)."""
    ws, _, _ = svc.require_project()
    try:
        released = await asyncio.to_thread(StoryStore(ws).delete_node, nid, shot == "delete")
    except KeyError:
        raise HTTPException(404, "node not found")
    if released is not None:
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": released.id, "revision": released.revision})
    _flow_changed(svc, nid)
    return {"deleted": nid}


@router.put("/story/flow/graph", response_model=FlowGraph)
async def flow_graph_put(svc: Svc, body: dict):
    ws, _, _ = svc.require_project()
    try:
        g = await asyncio.to_thread(StoryStore(ws).put_graph, body)
    except StaleFlow as e:
        raise HTTPException(409, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    _flow_changed(svc, None)
    return g.model_dump(by_alias=True)


@router.post("/story/flow/nodes/{nid}/bind", response_model=NodeShot)
async def flow_bind(svc: Svc, nid: str, body: BindBody):
    """The node takes the shot as its sole owner (an unbound shot, or a version of its own); 422 when another node owns it."""
    ws, _, _ = svc.require_project()
    try:
        n, sh = await asyncio.to_thread(StoryStore(ws).bind_shot, nid, body.shot_id, body.version)
    except KeyError as e:
        raise HTTPException(404, str(e))
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("story.changed", {"kind": "shot", "id": sh.id, "revision": sh.revision})
    _flow_changed(svc, nid)
    return {"node": n.model_dump(), "shot": sh.model_dump()}


@router.post("/story/flow/nodes/{nid}/unbind", response_model=NodeShot)
async def flow_unbind(svc: Svc, nid: str):
    ws, _, _ = svc.require_project()
    try:
        n, sh = await asyncio.to_thread(StoryStore(ws).unbind_shot, nid)
    except KeyError:
        raise HTTPException(404, "node not found")
    if sh is not None:
        svc.hub.broadcast("story.changed", {"kind": "shot", "id": sh.id, "revision": sh.revision})
    _flow_changed(svc, nid)
    return {"node": n.model_dump(), "shot": sh.model_dump() if sh else None}


@router.post("/story/flow/nodes/{nid}/shot", response_model=NodeShot)
async def flow_spawn(svc: Svc, nid: str, body: SpawnBody):
    """A new, empty shot in the node (the handoff to the Shots tab, loom R134). RC2a: an empty shot of its own is the one (a name given
    becomes the node's title); a shot with work in it moves out to a Shot node of its own first."""
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    n = await asyncio.to_thread(store.flow_node, nid)
    if n is None:
        raise HTTPException(404, "node not found")
    if n.type not in VISUAL_TYPES:
        raise HTTPException(422, f"a {n.type} node has no shot")
    try:
        if n.shot_id is None:
            n = await asyncio.to_thread(store.give_shot, nid)                               # a visual node made without one gets it
        n, released = await asyncio.to_thread(store.unbind_shot, nid)
        if body.name.strip() and body.name.strip() != n.title:                       # one name: the shot's is the node's title
            n = await asyncio.to_thread(store.patch_node, nid, {"title": body.name.strip()})
        sh = await asyncio.to_thread(store.shot, n.shot_id) if n.shot_id else None
    except ValueError as e:
        raise HTTPException(422, str(e))
    if sh is None:
        raise HTTPException(500, "the node has no shot")
    if released is not None:
        _shot_changed(svc, released)
    _shot_changed(svc, sh)
    return {"node": n.model_dump(), "shot": sh.model_dump()}


# ---- voices (CN2, 19 §3b, D87) ---------------------------------------------------------------------------------------------------------
class VoiceBody(BaseModel):
    name: str
    tier: Literal["draft", "cloning"] = "draft"
    voice: str | None = None                      # draft: one of /capabilities.voice.draft.voices
    language: str = "English"
    reference_asset_id: str | None = None         # cloning: an audio asset of 3–10 s (a recording, or a draft line)
    reference_text: str = ""                      # cloning: its transcript
    speaker: str = ""                             # cloning: whose voice
    consent: str = ""                             # cloning: the consent note (required)


class VoicePatch(BaseModel):
    name: str | None = None
    voice: str | None = None
    language: str | None = None
    reference_asset_id: str | None = None
    reference_text: str | None = None
    speaker: str | None = None
    consent: str | None = None


class LineVoiceBody(BaseModel):
    voice_id: str | None = None                   # the speaker's voice (the profile's `voice_id`) when absent
    speed: float = Field(1.0, ge=0.5, le=2.0)
    stage: bool = False


def _voice_changed(svc, vid: str) -> None:
    svc.hub.broadcast("story.changed", {"kind": "voice", "id": vid, "revision": 0})


@router.get("/story/voices", response_model=VoiceList)
async def voices_list(svc: Svc):
    ws, _, _ = svc.require_project()
    return {"items": [r.model_dump() for r in await asyncio.to_thread(VoiceStore(ws).list)]}


@router.post("/story/voices", response_model=VoiceRecordOut)
async def voice_create(svc: Svc, body: VoiceBody):
    """A voice of the project: the draft tier's fixed Kokoro voice, or the cloning tier's reference clip with its transcript and the note
    of whose voice it is and that they consented — 422 with the sentence."""
    ws, cat, _ = svc.require_project()
    rec = VoiceRecord(**body.model_dump())
    ref = await asyncio.to_thread(cat.get, rec.reference_asset_id) if rec.reference_asset_id else None
    try:
        check_voice(rec, ref.model_dump() if ref else None)
    except ValueError as e:
        raise HTTPException(422, str(e))
    await asyncio.to_thread(VoiceStore(ws).save, rec)
    _voice_changed(svc, rec.id)
    return rec.model_dump()


@router.get("/story/voices/{vid}", response_model=VoiceRecordOut)
async def voice_get(svc: Svc, vid: str):
    ws, _, _ = svc.require_project()
    rec = await asyncio.to_thread(VoiceStore(ws).get, vid)
    if rec is None:
        raise HTTPException(404, "voice not found")
    return rec.model_dump()


@router.patch("/story/voices/{vid}", response_model=VoiceRecordOut)
async def voice_patch(svc: Svc, vid: str, body: VoicePatch):
    ws, cat, _ = svc.require_project()
    store = VoiceStore(ws)
    rec = await asyncio.to_thread(store.get, vid)
    if rec is None:
        raise HTTPException(404, "voice not found")
    upd = {**body.model_dump(exclude_none=True), "updated_at": utc_now()}
    rec = rec.model_copy(update=upd)
    ref = await asyncio.to_thread(cat.get, rec.reference_asset_id) if rec.reference_asset_id else None
    try:
        check_voice(rec, ref.model_dump() if ref else None)
    except ValueError as e:
        raise HTTPException(422, str(e))
    rec = await asyncio.to_thread(store.change, vid, lambda r: [setattr(r, k, v) for k, v in upd.items()])   # review K90: on the record as it is now
    if rec is None:
        raise HTTPException(404, "voice not found")
    _voice_changed(svc, vid)
    return rec.model_dump()


@router.delete("/story/voices/{vid}", response_model=Deleted)
async def voice_delete(svc: Svc, vid: str):
    """The record goes (its spoken lines stay in the Catalogue); every profile that had it loses its voice."""
    ws, _, _ = svc.require_project()
    if not await asyncio.to_thread(VoiceStore(ws).delete, vid):
        raise HTTPException(404, "voice not found")
    for p in await asyncio.to_thread(StoryStore(ws).clear_voice, vid):
        _changed(svc, p)
    _voice_changed(svc, vid)
    return {"deleted": vid}


def _voice_jobs(ws, q, store: StoryStore, n: FlowNode, indexes: list[int], body: LineVoiceBody, picked: bool) -> dict:
    """One `tts` job per voice and pace: a line's voice is its speaker's (the profile's `voice_id`), the body's standing in where the
    speaker has none — or, `picked` (one line, chosen by hand), the body's first; a line with neither is the sentence. A line's pace is its
    own (RS4b, `FlowLine.speed`), else the body's. The job's result lands on the lines (`audio_asset_id`) as audio assets."""
    voices = VoiceStore(ws)
    profiles = {p.id: p for p in store.profiles()}
    groups: dict[tuple[str, float], list[dict]] = {}
    missing: list[int] = []
    for i in indexes:
        ln = n.lines[i]
        if not ln.text.strip():
            continue
        own = profiles[ln.speaker].voice_id if ln.speaker in profiles else None
        vid = (body.voice_id or own) if picked else (own or body.voice_id)
        if not vid:
            missing.append(i + 1)
            continue
        groups.setdefault((vid, ln.speed if ln.speed is not None else body.speed), []).append({"text": ln.text.strip(), "node_id": n.id, "index": i})
    if missing:
        raise HTTPException(422, f"line{'s' if len(missing) > 1 else ''} {', '.join(map(str, missing))}: no voice — give the speaker one in Cast, or pick one here")
    if not groups:
        raise HTTPException(422, "nothing to say: the lines are empty")
    jobs = []
    for (vid, speed), items in groups.items():
        rec = voices.get(vid)
        if rec is None:
            raise HTTPException(422, f"unknown voice {vid!r}")
        recipe = {"kind": "tts", "voice_id": vid, "tier": rec.tier, "language": rec.language, "speed": speed, "items": items}
        origin = JobOrigin(suite="story", surface="voice", ref=n.id, payload={"indexes": [it["index"] for it in items], "voice_id": vid})
        try:
            jobs.append(q.submit(recipe, stage=body.stage, origin=origin)[0])
        except ValueError as e:
            raise HTTPException(422, str(e))
    return {"job_ids": [j.id for j in jobs], "lines": sum(len(v) for v in groups.values()), "voice_ids": sorted({v for v, _ in groups}), "staged": all(j.status == "staged" for j in jobs)}


def lines_to_voice(n: FlowNode) -> list[int]:
    """D125 (S8): a node's lines not voiced yet, or changed since they were (the stamp is the stripped text the job spoke)."""
    return [i for i, ln in enumerate(n.lines) if ln.text.strip() and (not ln.audio_asset_id or line_stale(ln))]   # RS4b: its pace too


@router.post("/story/flow/voice", response_model=TtsQueued)
async def flow_voice(svc: Svc, body: LineVoiceBody):
    """D125 (S8): Voice all lines of the episode — every Shot's lines (U2: a Shot with lines, the Dialogue of before) not voiced yet or changed since, one job per voice and node.
    A line without a voice (its speaker has none and none is picked) is named first; nothing is queued then."""
    ws, _, q = svc.require_project()
    store = StoryStore(ws)

    def run() -> dict:
        nodes = [n for n in store.flow_nodes().values() if has_lines(n)]
        profiles = {p.id: p for p in store.profiles()}
        todo = [(n, lines_to_voice(n)) for n in nodes]
        todo = [(n, ix) for n, ix in todo if ix]
        if not todo:
            raise HTTPException(422, "every line is voiced")
        missing = [f"{n.title or 'a Dialogue node'} line {i + 1}" for n, ix in todo for i in ix
                   if not ((profiles[n.lines[i].speaker].voice_id if n.lines[i].speaker in profiles else None) or body.voice_id)]
        if missing:
            raise HTTPException(422, f"no voice for {', '.join(missing[:4])}{' …' if len(missing) > 4 else ''} — give the speaker one in Cast, or pick one")
        out = {"job_ids": [], "lines": 0, "voice_ids": [], "staged": True}
        for n, ix in todo:
            r = _voice_jobs(ws, q, store, n, ix, body, False)
            out["job_ids"] += r["job_ids"]
            out["lines"] += r["lines"]
            out["voice_ids"] = sorted(set(out["voice_ids"]) | set(r["voice_ids"]))
            out["staged"] = out["staged"] and r["staged"]
        return out
    return await asyncio.to_thread(run)


@router.post("/story/flow/nodes/{nid}/lines/{i}/voice", response_model=TtsQueued)
async def line_voice(svc: Svc, nid: str, i: int, body: LineVoiceBody):
    """CN2 (19 §3b): one line spoken — a `tts` job (the draft tier on the CPU beside the engine, the cloning tier with it stopped) whose
    result lands on the line as an audio asset."""
    ws, _, q = svc.require_project()
    store = StoryStore(ws)
    n = await asyncio.to_thread(store.flow_node, nid)
    if n is None:
        raise HTTPException(404, "node not found")
    if not 0 <= i < len(n.lines):
        raise HTTPException(404, f"the node has no line {i}")
    return await asyncio.to_thread(_voice_jobs, ws, q, store, n, [i], body, True)


@router.post("/story/flow/nodes/{nid}/voice", response_model=TtsQueued)
async def node_voice(svc: Svc, nid: str, body: LineVoiceBody):
    """Every non-empty line of the node, grouped by voice (each speaker's own; the body's as the fallback) — one job per voice."""
    ws, _, q = svc.require_project()
    store = StoryStore(ws)
    n = await asyncio.to_thread(store.flow_node, nid)
    if n is None:
        raise HTTPException(404, "node not found")
    return await asyncio.to_thread(_voice_jobs, ws, q, store, n, list(range(len(n.lines))), body, False)


# ---- lip-sync (D88 XL, experimental) ---------------------------------------------------------------------------------------------------
class LipsyncBody(BaseModel):
    node_id: str | None = None                    # a voiced Flow line: the node and the line's index …
    index: int | None = None
    audio_asset_id: str | None = None             # … or an audio asset directly
    image_asset_id: str | None = None             # the face; the version's frame when absent
    preset: Literal["draft", "fast"] = "draft"
    prompt_text: str = "the character speaks the line to the camera, calm, natural head motion, steady camera, soft light"
    stage: bool = True                            # ≈ 9–16 min: staged by default (an overnight job)


@router.post("/story/shots/{sid}/versions/{vid}/lipsync", response_model=LipsyncQueued)
async def shot_lipsync(svc: Svc, sid: str, vid: str, body: LipsyncBody):
    """D88 XL (experimental): a talking clip of the version's frame (or any image) speaking a voiced line — one window (≤ 4.8 s at 16 fps),
    English only (E18); it lands as a take on the version. 422 with the sentence."""
    import math
    from ..models import registry
    ws, cat, q = svc.require_project()
    store = StoryStore(ws)
    sh = await asyncio.to_thread(store.shot, sid)
    if sh is None:
        raise HTTPException(404, "shot not found")
    v = next((x for x in sh.versions if x.id == vid), None)
    if v is None:
        raise HTTPException(404, f"the shot has no version {vid}")
    audio_id = body.audio_asset_id
    if audio_id is None and body.node_id is not None:
        n = await asyncio.to_thread(store.flow_node, body.node_id)
        if n is None or body.index is None or not 0 <= body.index < len(n.lines):
            raise HTTPException(404, "that line is not in the flow")
        audio_id = n.lines[body.index].audio_asset_id
        if not audio_id:
            raise HTTPException(422, "the line has no voice yet — voice it in the Flow (🎙) first")
    if not audio_id:
        raise HTTPException(422, "name a voiced line (node and index) or an audio asset")
    image_id = body.image_asset_id or v.frame_asset_id
    if not image_id:
        raise HTTPException(422, "the version has no frame — give it one (or name an image)")
    if image_id:                                                                    # RS6c (D197 G4): Speaking starts from the shot's clay too
        from ..clay_lineage import refused_start
        why = await asyncio.to_thread(refused_start, cat, StoryStore(ws), {"shot_id": sid, "version": vid}, {"still": image_id})
        if why:
            raise HTTPException(422, why)
    spec = next((s for s in registry.lipsync_specs()), None)
    if spec is None:
        raise HTTPException(422, "no lip-sync model in this build")
    a = await asyncio.to_thread(cat.get, audio_id)
    img = await asyncio.to_thread(cat.get, image_id)
    if img is None:
        raise HTTPException(422, f"the image {image_id} is not in the Catalogue")
    fps, cap = int(spec.geometry.fps or 16), int(spec.geometry.frames or 77)
    secs = float(a.duration_s or 0) if a else 0.0
    frames = min(cap, 4 * math.ceil(max(1.0, secs * fps - 1) / 4) + 1)
    w, h = (spec.geometry.size or [832, 480])[:2]
    recipe = {"kind": "i2v", "model_id": spec.id, "start_asset": image_id, "prompt_text": body.prompt_text, "frames": frames, "fps": fps, "width": w, "height": h,
              "preset": body.preset, "audio": {"asset_id": audio_id}}
    origin = JobOrigin(suite="story", surface="lipsync", ref=sid, payload={"version": vid, "node_id": body.node_id, "index": body.index})
    try:
        job = q.submit(recipe, stage=body.stage, origin=origin)[0]
    except ValueError as e:
        raise HTTPException(422, str(e))
    await q.flush()                                                          # review K88 (D64): on disk before the reply
    p = spec.video.presets.get(body.preset) if spec.video else None
    return {"job_id": job.id, "model_id": spec.id, "frames": frames, "audio_asset_id": audio_id, "image_asset_id": image_id, "staged": job.status == "staged",
            "seconds": p.seconds if p else None}


@router.post("/story/flow/validate", response_model=FlowProblems)
async def flow_validate(svc: Svc):
    ws, _, _ = svc.require_project()
    store = StoryStore(ws)
    g, nodes = await asyncio.to_thread(store.flow_state)                     # review K31
    world = await asyncio.to_thread(store.world)
    shots = {s.id: s for s in await asyncio.to_thread(store.shots)}
    return {"problems": validate_flow(g, nodes, [v.name for v in world.variables], shots)}
