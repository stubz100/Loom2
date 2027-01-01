"""D64 (ArtCraft P2): what happens to an engine's outputs, one finisher per kind of result, behind one interface:

    finisher_for(recipe).finish(job, recipe, files, submission, q)

- AssetFinisher — Generate: the files become Catalogue assets (with thumbnails).
- DocumentFinisher — Edit: the result is pasted back as a candidate layer (inpaint, outpaint, refine) or ingested (upscale).
- SelectionFinisher — Edit · AI Select: the engine's mask joins the document's selection.
- ClipFinisher — Animate: the frames become a clip master, a proxy and its Catalogue asset.

`run_quick_remove` is the one job without an engine (D62): it plans, fills on the CPU and pastes back through the same layer code.
The queue's single completion tail (`JobQueue._complete`) runs after any of them.
"""
from __future__ import annotations

import asyncio
import os
import shutil
import subprocess
import time
from pathlib import Path
from typing import TYPE_CHECKING, Any, Protocol

import numpy as np
from PIL import Image

from .. import matting, native, preset_icons, set_things
from ..clips import ClipStore, compute_identity, name_colours
from ..documents import GroupLayer, RasterLayer
from ..edit_ai import RegionPlan, assemble_layer, combine_selection, dilate, mask_from_engine, plan_region, strip_alpha
from ..fsio import StateError, new_id, unlink
from ..models import registry
from ..origin import JobOrigin
from ..recipes import I2I, I2V, T2I, TTS, CountPeople, ReadPeople, ModelJoints, EnhanceWords, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip, ImageToMesh, FrameSides, ImageToSet, Panorama, Inpaint, Instruct, Keypoints, LayerPass, MatteSequence, Reangle, Render, Segment, StageShot, TakeApart, TrainLora, Upscale, node_folder, stage_model_id
from ..roster import ROSTER_BY_ID
from ..fsio import utc_now
from ..finals import FINAL_LAYER_SURFACE, FINAL_PLATE_KEY_SURFACE, FINAL_PLATE_PATH_SURFACE, FINAL_PLATE_SURFACE
from ..story import BODY_FIT_SURFACE, FOR_SHOT, PROP_MODEL_SURFACE, SHELL_SURFACE, SHOT_KEY_SURFACE
from .. import count, ideas, look_redo, model_joints, panorama, people, redo, sides, place_sets, place_things, surface_paint, take_apart
from ..ideas import FOR_IDEA, IDEA_CLAY_SURFACE
from ..timelines import TimelineStore, at, duration, starts
from ..tools import facesim
from ..tools.upright import figure_box, set_scene_extras, stand_upright
from .pipeline import AnyRecipe, Submission
from . import tone

SOUND_SUFFIXES = (".flac", ".wav", ".mp3", ".opus")                 # D193: a clip job's sound file among its outputs (H3's SaveAudio)


def _parents(recipe: Any) -> list[str]:
    """Lineage: the reference images the job used — the kept ones only (D73: those over the model's limit never reached the engine);
    a new angle's parent is its source (P14); a stage shot's are the pass it took as image 1 and the references that followed (ST3)."""
    if isinstance(recipe, Reangle):
        return [recipe.asset_id]
    if isinstance(recipe, StageShot):
        from .graphs import stage_pass_for, stage_refs
        spec = registry.get(stage_model_id(recipe))
        used = [recipe.passes[k] for k in (stage_pass_for(recipe.method),) if recipe.passes.get(k)]
        return used + [r.asset_id for r in (stage_refs(recipe, spec) if spec else recipe.refs) if r.asset_id]
    refs = getattr(recipe, "refs", []) or []
    spec = registry.get(getattr(recipe, "model_id", "") or "")
    if spec is not None:
        refs = refs[: spec.inputs.refs_max]
    over = [recipe.clay.asset_id] if isinstance(recipe, T2I) and recipe.clay is not None and recipe.clay.way in ("over", "held") and recipe.clay.asset_id else []   # D295 (2f), D307
    return over + [r.asset_id for r in refs if getattr(r, "asset_id", None)]

if TYPE_CHECKING:
    from ..queue import JobQueue, JobRecord


def output_path(q: JobQueue, f: dict) -> Path:
    base = q.app.state_dir / "engine_out"
    return base / f["subfolder"] / f["filename"] if f["subfolder"] else base / f["filename"]


class Finisher(Protocol):
    frees_cache: bool                    # drop ComfyUI's cached outputs after this job (document and video jobs)
    free_force: bool                     # V13: drop the cache whatever the free VRAM (the refcontrol shot's measured gain)

    async def finish(self, job: JobRecord, recipe: Any, files: list[dict], sub: Submission, q: JobQueue) -> None: ...


class AssetFinisher:
    frees_cache = False
    free_force = False                   # V13: drop the cache whatever the free VRAM (the refcontrol shot's measured gain)

    async def finish(self, job: JobRecord, recipe: Any, files: list[dict], sub: Submission, q: JobQueue) -> None:
        compiled = sub.compiled
        assets = []
        for f in files:
            src = output_path(q, f)
            if not src.is_file():
                job.log_tail.append(f"missing output {src}")
                continue
            payload = (job.origin.payload or {}) if job.origin else {}
            extra = {"coverage_cell": payload["cell"]} if isinstance(payload.get("cell"), dict) else {}        # 17 §3b: the cell an Expand job filled
            rec = await asyncio.to_thread(
                q.catalogue.ingest_file, src, kind="video" if src.suffix.lower() in (".mp4", ".webm", ".mov") else "image", move=True,
                job_id=job.id, batch_id=job.batch_id, suite="stage" if isinstance(recipe, StageShot) else "story" if job.origin and job.origin.suite == "story" else "generate",
                model_id=compiled.summary.get("model_id", getattr(recipe, "model_id", None)), seed=job.seed,
                prompt_text=compiled.serialized_prompt or getattr(recipe, "prompt_text", None), prompt_json=getattr(recipe, "prompt_json", None),
                params=compiled.summary | {"recipe": recipe.model_dump()} | extra, timings={"wall_s": q.wall_s(), "node_s": job.node_times},
                compiled_graph_hash=compiled.graph_hash, variant=job.variant, parents=_parents(recipe),
                origin=job.origin, **({"lineage_kind": "reangle"} if isinstance(recipe, Reangle) else {"lineage_kind": "stage-shot"} if isinstance(recipe, StageShot) else {}))
            assets.append(rec)
            q.hub.broadcast("asset.created", rec.model_dump())
        job.progress_text = "thumbnails"
        for i, rec in enumerate(assets):
            assets[i] = await asyncio.to_thread(q.catalogue.make_thumbs, rec)
            q.hub.broadcast("asset.updated", assets[i].model_dump())
        job.result["asset_ids"] = [a.id for a in assets]
        plate = job.origin is not None and job.origin.surface == FINAL_PLATE_SURFACE
        if plate and assets:                                                                    # D111 (PS5b): the final's plate still
            pl = job.origin.payload or {}
            beat = pl.get("beat")
            method, still_id, nxt = await asyncio.to_thread(_final_plate_result, q, str(job.origin.ref or ""), assets[0].id, int(beat) if beat is not None else None)
            if method == "generated" and nxt is not None:                                       # D184 (C5): the next anchor still first
                await _plate_beat_still(q, job, str(job.origin.ref or ""), nxt)
            elif method == "generated":                                                         # CA3 (D130): generated along the path from it
                await _plate_path_or_fail(q, job, str(job.origin.ref or ""), still_id or assets[0].id, str(pl.get("prompt") or ""))
        key = job.origin is not None and job.origin.surface == SHOT_KEY_SURFACE
        if key and assets:                                                                      # D246 (KY2): a shot key drawn — its picture, not the shot's still
            await asyncio.to_thread(_shot_key_result, q, job.origin.payload or {}, assets[0].id, getattr(recipe, "frame", None))
        if isinstance(recipe, StageShot) and assets and not plate and not key:                  # 17 §3c: the frame of every shot pointing at this camera
            mine = job.origin.payload.get("shot_id") if job.origin and job.origin.surface == FOR_SHOT and job.origin.payload else None
            await asyncio.to_thread(_stage_result, q, recipe.stage_id, recipe.camera_id, "image", assets[0].id, _run(job, recipe, q), mine)
        if assets and job.origin and job.origin.surface == preset_icons.SURFACE:              # D90 (02 §6.3): the swatch pack, in app state
            await _swatch_result(job, assets[0], compiled.summary.get("model_id", getattr(recipe, "model_id", None)), q)
        if assets and job.origin and job.origin.surface == FOR_SHOT:                         # D90 (02 §5): made for a shot version → its takes
            await asyncio.to_thread(_shot_takes, q, job.origin.payload or {}, "image", [a.id for a in assets], _use(job.origin.payload), _run(job, recipe, q))
            await _chain(q, job.origin.payload or {})                                           # RC0: Run stale goes on with the steps after it
        panel = (job.origin.payload or {}).get("saved_panel") if job.origin else None       # D92: made from an applied saved panel → its picture
        if assets and isinstance(panel, str) and panel:
            await asyncio.to_thread(_panel_thumb, q, panel, assets[0].id)
        if assets and job.origin and job.origin.surface == IDEA_CLAY_SURFACE:                # CW1: a variant's A-pose picture → its fit
            await ideas.start_next(q, job, await asyncio.to_thread(ideas.clay_aref_landed, q, job, assets[0].id))   # V22: submitted on the loop
        if assets and job.origin and FOR_IDEA in (job.origin.payload or {}):                 # CW2: made while Image's For chip named an idea
            await asyncio.to_thread(ideas.made_for_landed, q, job, [a.id for a in assets])
        if assets and job.origin and isinstance(kid := (job.origin.payload or {}).get("keyframe_id"), str):   # D288: made for a keyframe → its sketches
            await asyncio.to_thread(_keyframe_sketches, q, job, kid, [a.id for a in assets])
            if job.origin.surface == look_redo.SURFACE:                                      # D295 (2g): made again in its look: who is in it goes along
                await asyncio.to_thread(look_redo.landed, q, job, assets)
        if assets and isinstance(recipe, T2I) and (nxt := count.follow(q, job, recipe)) is not None:   # D295 (2f): the people in them counted
            try:
                q.submit(nxt["recipe"], origin=nxt["origin"])
            except ValueError as e:
                job.log_tail.append(f"the people are not counted: {e}")
        # D161: an A-pose make's pictures land as the version's candidates only — the author picks the front and the back from them
        place = (job.origin.payload or {}).get("group_id") if job.origin else None          # 17 §3b: an Expand's candidates land on the version's page
        if assets and isinstance(place, str) and q.groups is not None and place in q.groups.groups:
            try:
                await asyncio.to_thread(q.groups.move, [("asset", a.id) for a in assets], place)
                q.hub.broadcast("group.changed", {"ids": [place]})
            except Exception as e:                                                          # a locked or deleted page: the results stay in Unprocessed
                job.log_tail.append(f"results not placed on {place}: {e}")


class CountFinisher:
    """D295 (2f): the number of people in each picture, kept with it (count.py)."""
    frees_cache = False
    free_force = False

    async def finish(self, job: JobRecord, recipe: CountPeople, files: list[dict], sub: Submission, q: JobQueue) -> None:
        await asyncio.to_thread(count.landed, q, job, recipe, files, sub.inputs["sizes"])


class PeopleFinisher:
    """D300 (3b): the people of each picture as bodies, kept with it (people.py)."""
    frees_cache = False
    free_force = False

    async def finish(self, job: JobRecord, recipe: ReadPeople, files: list[dict], sub: Submission, q: JobQueue) -> None:
        await asyncio.to_thread(people.landed, q, job, recipe, files, sub)


class JointsFinisher:
    """S3 (D316): the joints of a 3D model, kept with the member's version; the body's reading queues the hands' (model_joints.py)."""
    frees_cache = False
    free_force = False

    async def finish(self, job: JobRecord, recipe: ModelJoints, files: list[dict], sub: Submission, q: JobQueue) -> None:
        import json
        text = next((f["text"] for f in files if "text" in f), None)
        if text is None:
            raise ValueError("the engine finished but returned no joints")
        nxt = await asyncio.to_thread(model_joints.landed, q, job, recipe, json.loads(text), sub)
        if nxt is not None:
            job.result["next_job_id"] = q.submit(nxt, origin=job.origin)[0].id


class SelectionFinisher:
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: Segment, files: list[dict], sub: Submission, q: JobQueue) -> None:
        """The mask image → a document-sized selection, joined with the current one per `op`; saved so the ORA keeps it."""
        assert q.documents is not None
        src = output_path(q, files[0])
        if not src.is_file():
            raise ValueError(f"missing output {src}")
        od = await asyncio.to_thread(q.documents.get, recipe.document_id)
        q.progress(job, "paste-back")
        arr = await asyncio.to_thread(lambda: np.asarray(Image.open(src).convert("RGBA")))

        def apply() -> float:
            m = mask_from_engine(arr[..., 0], od.doc.w, od.doc.h, recipe.expand, recipe.feather)
            od.selection = combine_selection(od.selection, m, recipe.op)
            if recipe.edge_refine is not None:                       # D45: soft, image-aware edges against the visible composite
                od.selection = matting.refine(od.selection, od.flatten(), matting.params_from(recipe.edge_refine))
            od.doc.has_selection = True
            od.dirty = True
            od.save()
            return float(od.selection.mean() / 255.0)
        coverage = await asyncio.to_thread(apply)
        job.result["selection"] = {"w": od.doc.w, "h": od.doc.h, "coverage": round(coverage, 4), "op": recipe.op}
        job.log_tail.append(f"selection {recipe.op}: {coverage * 100:.1f} % of the canvas")
        q.hub.broadcast("document.changed", {"id": od.doc.id, "job_id": job.id, "selection": True, "coverage": round(coverage, 4)})
        if getattr(job, "origin", None) and job.origin.surface == redo.FIND_SURFACE:       # D295 (2e): somebody's outline, kept with their picture
            await asyncio.to_thread(redo.found, q, job, od)


class DocumentFinisher:
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: Inpaint | I2I | Upscale | Instruct, files: list[dict], sub: Submission, q: JobQueue) -> None:
        """Paste the engine result back as a new layer (or a Catalogue asset for upscale)."""
        assert q.documents is not None
        inputs = sub.inputs
        src = output_path(q, files[0])
        if not src.is_file():
            raise ValueError(f"missing output {src}")
        od = await asyncio.to_thread(q.documents.get, recipe.document_id)
        plan: RegionPlan = inputs["plan"]
        planned = tuple(inputs.get("source_size") or (od.doc.w, od.doc.h))
        if (od.doc.w, od.doc.h) != planned and not isinstance(recipe, Upscale):
            # review K25: a crop / enlarge while the job ran — the result was planned on the old canvas; nothing is pasted at stale coordinates
            raise ValueError(f"the canvas changed while the job ran ({planned[0]}×{planned[1]} → {od.doc.w}×{od.doc.h}) — run it again")
        q.progress(job, "paste-back")
        arr = await asyncio.to_thread(lambda: np.asarray(Image.open(src).convert("RGBA")))
        if isinstance(recipe, Upscale):
            parents = [od.doc.source_asset_id] if od.doc.source_asset_id else []
            rec = await asyncio.to_thread(q.catalogue.ingest_file, src, kind="image", move=True, job_id=job.id, batch_id=job.batch_id, suite="edit",
                                          model_id=recipe.model_id, seed=job.seed, params={"recipe": recipe.model_dump(), "document_id": od.doc.id},
                                          timings={"wall_s": q.wall_s(), "node_s": job.node_times}, parents=parents, origin=job.origin)
            rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec)
            q.hub.broadcast("asset.created", rec.model_dump())
            job.result["asset_ids"] = [rec.id]
            if recipe.as_layer and (od.doc.w, od.doc.h) != planned:      # review K25: the asset stands; the layer would land at stale coordinates
                job.log_tail.append(f"the canvas changed while the upscale ran ({planned[0]}×{planned[1]} → {od.doc.w}×{od.doc.h}): the Bin has it, no layer added")
            elif recipe.as_layer:
                factor = max(1, round(arr.shape[1] / max(1, plan.w)))
                rgba = assemble_layer(arr, plan, inputs.get("alpha_mask"), 0)     # C4: back to 1× with the source's alpha
                await add_result_layer(q, job, od, recipe, rgba, plan.x, plan.y, f"upscale ×{factor} at 1×")
            return
        if isinstance(recipe, Inpaint) and recipe.mode == "outpaint":
            if inputs.get("grown"):                                      # K2: an earlier candidate of the batch grew the canvas — this one joins it
                job.result["shift"] = {"left": 0, "top": 0}
                rgba = assemble_layer(arr, plan, strip_alpha(inputs["alpha_mask"], recipe.feather), 0)
                await add_result_layer(q, job, od, recipe, rgba, 0, 0, "outpaint", as_mask=True)
                return
            p = plan.pad or {}
            left, top = int(p.get("left", 0)), int(p.get("top", 0))
            job.result["shift"] = {"left": left, "top": top}          # C20: the editor shifts its own layers the same way
            for n in od.doc.walk():
                if isinstance(n, RasterLayer):
                    n.x += left; n.y += top
                if n.mask is not None and not n.mask.linked:
                    n.mask.x += left; n.mask.y += top
            old_w, old_h = od.doc.w, od.doc.h
            od.doc.w, od.doc.h = plan.w, plan.h
            if od.selection is not None:
                od.selection = np.pad(od.selection, ((top, plan.h - old_h - top), (left, plan.w - old_w - left)))
            rgba = assemble_layer(arr, plan, strip_alpha(inputs["alpha_mask"], recipe.feather), 0)
            await add_result_layer(q, job, od, recipe, rgba, 0, 0, "outpaint", as_mask=True)
            return
        if isinstance(recipe, Instruct):                                 # D151: the whole source back at its size, its own alpha kept
            part = recipe.source == "selection"                          # D305: only what was selected, its soft edge a mask that can be painted on
            rgba = await asyncio.to_thread(assemble_layer, arr, plan, inputs.get("alpha_mask"), recipe.feather if part else 0, inputs.get("context"), "feather")
            await add_result_layer(q, job, od, recipe, rgba, plan.x, plan.y, f"instruct · {recipe.prompt_text.strip()[:32]}", as_mask=part)
            return
        feather_px = recipe.feather if isinstance(recipe, Inpaint) or recipe.source == "selection" else 0
        if isinstance(recipe, Inpaint):
            rgba = await asyncio.to_thread(assemble_layer, arr, plan, inputs.get("alpha_mask"), feather_px, inputs.get("context"), recipe.blend)
        else:
            rgba = await asyncio.to_thread(assemble_layer, arr, plan, inputs.get("alpha_mask"), feather_px, inputs.get("context"), "feather",
                                           recipe.match_colour, "ring" if recipe.source == "selection" else "all")
        label = recipe.mode.replace("_", " ") if isinstance(recipe, Inpaint) else f"refine {recipe.strength:.2f}"
        # D47: a paste-back's soft edge is a layer mask (repaintable); a refine of a whole layer keeps the layer's own alpha
        await add_result_layer(q, job, od, recipe, rgba, plan.x, plan.y, label, as_mask=isinstance(recipe, Inpaint) or recipe.source == "selection")
        if isinstance(recipe, Inpaint) and getattr(job, "origin", None) and job.origin.surface == FINAL_PLATE_KEY_SURFACE:   # PF1 (D135): a filled plate's keyframe
            await asyncio.to_thread(_final_plate_key, q, job, od)
        if isinstance(recipe, Inpaint) and getattr(job, "origin", None) and job.origin.surface == place_sets.SET_FILL_SURFACE:   # CW6 (D143): a set's face
            rest = await asyncio.to_thread(place_sets.fill_landed, q, job, od)
            if rest:
                await place_sets.fill_next(q, job, rest)                                       # V22: the next face submitted on the loop
        if isinstance(recipe, Inpaint) and getattr(job, "origin", None) and job.origin.surface == surface_paint.PAINT_SURFACE:   # PW2c (D273): a block's face
            await asyncio.to_thread(surface_paint.landed, q, job, od)
        if isinstance(recipe, Inpaint) and getattr(job, "origin", None) and job.origin.surface == redo.REDO_SURFACE:   # D295 (2e): somebody painted again in a keyframe
            look = await asyncio.to_thread(redo.landed, q, job, od)
            if look:
                job.result["find_job_id"] = q.submit(look["recipe"], origin=look["origin"])[0].id        # V22: the look for the new outline, submitted on the loop
        if isinstance(recipe, Inpaint) and getattr(job, "origin", None) and job.origin.surface == place_things.CLEAN_SURFACE:   # D180: a built set's picture cleaned
            p = await asyncio.to_thread(place_things.clean_landed, q, job, od)
            if p is not None:
                q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        if isinstance(recipe, Inpaint) and getattr(job, "origin", None) and job.origin.surface == set_things.CLEAN_SURFACE:   # D123 (SC3c-3): a picture set's plate
            done = await asyncio.to_thread(set_things.clean_plate, q, job, od)
            q.hub.broadcast("asset.created", done["asset"].model_dump())
            nxt = q.submit({"kind": "image_to_set", "asset_id": done["asset"].id, "stage_id": done["stage_id"], "replace_set_id": done["set_id"], "lens_deg": done["lens_deg"]},
                           origin=JobOrigin(suite="stage", surface=set_things.REBUILD_SURFACE, ref=done["stage_id"], payload={"set_id": done["set_id"]}))[0]
            models = []
            for c in (job.origin.payload or {}).get("cutouts") or []:                    # then a model of each thing's cut-out
                models.append(q.submit({"kind": "image_to_mesh", "asset_id": c["cutout_id"]},
                                       origin=JobOrigin(suite="stage", surface=set_things.MODEL_SURFACE, ref=done["stage_id"],
                                                        payload={"set_id": done["set_id"], "thing_id": c["thing_id"]}))[0].id)
            job.result.update({"clean_plate_id": done["asset"].id, "next_job_id": nxt.id, "next_job_ids": [nxt.id, *models]})
            job.log_tail.append(f"the clean plate {done['asset'].id}; the relief rebuilt from it next ({nxt.id}), then {len(models)} model{'s' if len(models) != 1 else ''}")


class TakeApartFinisher:
    """D306: the model's layers, lowest first, become a group of layers in the open picture; a second seed is a second group, hidden."""
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: TakeApart, files: list[dict], sub: Submission, q: JobQueue) -> None:
        assert q.documents is not None
        paths = [p for p in (output_path(q, f) for f in sorted(files, key=lambda f: f["filename"])) if p.is_file()]
        if not paths:
            raise ValueError("the engine gave no layers")
        od = await asyncio.to_thread(q.documents.get, recipe.document_id)
        plan: RegionPlan = sub.inputs["plan"]
        planned = tuple(sub.inputs["source_size"])
        if (od.doc.w, od.doc.h) != planned:                             # review K25, as for every other change
            raise ValueError(f"the canvas changed while the job ran ({planned[0]}×{planned[1]} → {od.doc.w}×{od.doc.h}) — run it again")
        q.progress(job, "paste-back")

        def cut() -> list[np.ndarray]:
            return take_apart.parts(sub.inputs["picture"], [np.asarray(Image.open(p).convert("RGBA")) for p in paths], own_pixels=recipe.pixels == "picture", edge=recipe.edge)
        layers = await asyncio.to_thread(cut)                          # [0] is always the place
        if len(layers) == 1:
            job.log_tail.append("nothing stood out from the place: ask for more layers, or try another seed")
            if not recipe.keep_place:
                raise ValueError("nothing stood out from the place, so there is no layer to add — ask for more layers, or try another seed")
        prefix = f"grp_{job.batch_id or job.id}_"
        nth = sum(1 for n in od.doc.walk() if n.id.startswith(prefix)) + 1
        group = GroupLayer(id=f"{prefix}{nth}", name="Taken apart" if nth == 1 else f"Taken apart {nth}", passthrough=True, visible=nth == 1)
        meta = {**recipe.model_dump(), "seed": job.seed, "job_id": job.id, "batch_id": job.batch_id, "region": job.result.get("region")}
        above = recipe.layer_id if recipe.source == "active" else None    # a layer's parts stand over that layer, not over the whole stack
        home = od.doc.layers if above is None else next((n.children for n in od.doc.walk() if isinstance(n, GroupLayer) and any(c.id == above for c in n.children)), od.doc.layers)
        home.insert(next((k for k, n in enumerate(home) if n.id == above), 0), group)
        for i, whole in enumerate(layers):
            if i == 0 and not recipe.keep_place:
                continue
            rgba, x, y = take_apart.boxed(whole)
            lid = new_id("lyr")
            group.children.insert(0, RasterLayer(id=lid, name="Place" if i == 0 else f"Part {i}", x=plan.x + x, y=plan.y + y, w=int(rgba.shape[1]), h=int(rgba.shape[0]), recipe=meta,
                                                 lineage_asset_id=od.doc.source_asset_id))
            od.set_pixels(lid, rgba)
        od.dirty = True
        od.doc.revision += 1
        await asyncio.to_thread(od.save)
        added = [c.id for c in group.children]
        job.result.update({"layers": added, "group": group.id, "asked": recipe.parts, "found": len(layers)})
        q.hub.broadcast("document.changed", {"id": od.doc.id, "job_id": job.id, "batch_id": job.batch_id, "added": added, "group": group.id, "w": od.doc.w, "h": od.doc.h,
                                             "candidate": nth, "shift": None, "revision": od.doc.revision})


async def add_result_layer(q: Any, job: Any, od: Any, recipe: Inpaint | I2I | Upscale | Instruct, rgba: np.ndarray, x: int, y: int, label: str, as_mask: bool = False) -> None:
    """Candidates of one batch share a group at the top of the stack; only the first is visible (10 §4 variant strip). With
    `as_mask` (D47) the alpha becomes a linked layer mask over opaque pixels, so the paste-back edge can be repainted."""
    gid = f"grp_{job.batch_id or job.id}"
    group = od.doc.find(gid)
    if not isinstance(group, GroupLayer):
        prompt = str(getattr(recipe, "prompt_text", "") or "")
        group = GroupLayer(id=gid, name=f"AI {label}" + (f": {prompt[:28]}" if prompt else ""), passthrough=True)
        od.doc.layers.insert(0, group)
    n = len(group.children) + 1
    lid = new_id("lyr")
    multi = len(getattr(recipe, "seeds", [0])) > 1
    layer = RasterLayer(id=lid, name=f"candidate {n}" if multi else label, x=int(x), y=int(y), w=int(rgba.shape[1]), h=int(rgba.shape[0]), visible=(n == 1),
                        recipe={**recipe.model_dump(), "seed": job.seed, "job_id": job.id, "batch_id": job.batch_id, "region": job.result.get("region")},
                        lineage_asset_id=od.doc.source_asset_id)
    group.children.append(layer)
    if as_mask:
        mask = np.ascontiguousarray(rgba[..., 3])
        rgba = rgba.copy()
        rgba[..., 3] = 255
        od.set_pixels(lid, np.ascontiguousarray(rgba))
        od.set_mask(lid, mask)
    else:
        od.set_pixels(lid, np.ascontiguousarray(rgba))
    od.dirty = True
    od.doc.revision += 1                                 # C1: a client stack based on the previous revision is now stale
    await asyncio.to_thread(od.save)
    job.result.setdefault("layers", []).append(lid)
    job.result["group"] = gid
    q.hub.broadcast("document.changed", {"id": od.doc.id, "job_id": job.id, "batch_id": job.batch_id, "added": [lid], "group": gid, "w": od.doc.w, "h": od.doc.h, "candidate": n,
                                         "shift": job.result.get("shift"), "revision": od.doc.revision})


class ClipFinisher:
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: I2V, files: list[dict], sub: Submission, q: JobQueue) -> None:
        """The decoded frames become `clips/<id>/master`, the proxy is encoded, and the proxy is the Catalogue asset."""
        compiled = sub.compiled
        found = [(f, p) for f, p in ((f, output_path(q, f)) for f in sorted(files, key=lambda x: x["filename"])) if p.is_file()]

        def is_sound(f: dict, p: Path) -> bool:                       # review K85: the engine says which output is audio (SaveAudio's "audio");
            return f.get("key") == "audio" if f.get("key") else p.suffix.lower() in SOUND_SUFFIXES   # the suffix only for an old record
        sounds = [p for f, p in found if is_sound(f, p)]                # D193: H3's sound beside its frames
        paths = [p for f, p in found if not is_sound(f, p)]
        if not paths:
            raise ValueError("the engine produced no frames")
        tone_match = None
        if recipe.camera:                                             # D156 (E41): Fun-Camera starts ~15 levels brighter than the start image — matched back
            start = q.catalogue.get(recipe.start_asset)
            if start is not None:
                q.progress(job, "matching the tone to the start image")
                tone_match = await asyncio.to_thread(tone.match_frames_to, paths, q.catalogue.abs_path(start))
                job.log_tail.append(f"tone matched to the start image: gains {tone_match.get('gains')}, offsets {tone_match.get('offsets')}, "
                                    f"the first frame's MAE {tone_match.get('mae_before')} → {tone_match.get('mae_after')}")
        clips = ClipStore(q.ws)
        ep = compiled.summary | ({"tone_match": tone_match} if tone_match else {})
        q.progress(job, "writing the master")
        rec = await asyncio.to_thread(clips.create, paths, job_id=job.id, batch_id=job.batch_id, model_id=recipe.model_id, preset=recipe.preset, prompt=recipe.prompt_text,
                                      seed=job.seed, fps=int(ep.get("fps", recipe.fps)), start_asset_id=recipe.start_asset, end_asset_id=recipe.end_asset,
                                      beats=[b.model_dump() for b in recipe.beats], params={"recipe": recipe.model_dump(), "compiled": ep | {"graph_hash": compiled.graph_hash}},
                                      timings={"engine_wall_s": q.wall_s(), "node_s": job.node_times},
                                      chained_from=recipe.extend_from.clip_id if recipe.extend_from else None,
                                      overlap=int(recipe.extend_from.lead) if recipe.extend_from else 0,
                                      audio_asset_id=recipe.audio.asset_id if recipe.audio else None)
        if sounds:                                                    # D193: the model's own sound kept with the clip, carried by the proxy
            rec = await asyncio.to_thread(clips.keep_sound, rec, sounds[0])
        q.progress(job, "encoding the proxy")
        line = q.catalogue.get(recipe.audio.asset_id) if recipe.audio else None
        sound = q.catalogue.abs_path(line) if line else clips.sound_file(rec)
        rec = await asyncio.to_thread(clips.encode_proxy, rec, audio=sound)
        prev = clips.get(recipe.extend_from.clip_id) if recipe.extend_from else None
        parents = ([recipe.start_asset] if recipe.start_asset else []) + [r.asset_id for r in recipe.references] + ([recipe.end_asset] if recipe.end_asset else []) + [b.asset_id for b in recipe.beats] + ([recipe.guide.asset_id] if recipe.guide else []) \
            + ([prev.asset_id] if prev and prev.asset_id else []) + ([recipe.audio.asset_id] if recipe.audio else [])
        parents = list(dict.fromkeys(parents))
        from_stage = bool(job.origin and job.origin.suite == "stage")
        asset = await asyncio.to_thread(q.catalogue.ingest_file, q.ws.path / rec.proxy_path, kind="video", in_place=True, job_id=job.id, batch_id=job.batch_id,
                                        suite="stage" if from_stage else "animate", model_id=recipe.model_id, seed=job.seed, prompt_text=recipe.prompt_text,
                                        **({"lineage_kind": "stage-shot"} if recipe.guide else {}),
                                        params={"clip_id": rec.id, "preset": recipe.preset, "recipe": recipe.model_dump(), **ep},
                                        timings={"wall_s": q.wall_s(), "node_s": job.node_times}, compiled_graph_hash=compiled.graph_hash,
                                        parents=parents, frames=rec.frames, w=rec.w, h=rec.h, variant=job.variant, origin=job.origin)
        asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, clips.frame_path(rec.id, 0))
        rec.asset_id = asset.id
        rec.timings["wall_s"] = q.wall_s()
        clips.save(rec)
        q.hub.broadcast("asset.created", asset.model_dump())
        job.result["asset_ids"] = [asset.id]
        job.result["clip_id"] = rec.id
        job.log_tail.append(f"clip {rec.id}: {rec.frames} frames @ {rec.fps} fps, {rec.w}×{rec.h}, proxy {rec.proxy_bytes / 2**20:.1f} MiB"
                            + (f", its sound {rec.sound_path}" if rec.sound_path else ""))
        q.hub.broadcast("clip.ready", {"clip_id": rec.id, "asset_id": asset.id, "job_id": job.id, "frames": rec.frames, "fps": rec.fps, "w": rec.w, "h": rec.h,
                                       "origin": job.origin.model_dump() if job.origin else None})
        cam = (job.origin.payload or {}).get("camera_id") if job.origin else None
        if from_stage and recipe.guide and job.origin and job.origin.ref and isinstance(cam, str):      # 17 §3c: the clip of every shot pointing at this camera
            await asyncio.to_thread(_stage_result, q, job.origin.ref, cam, "clip", rec.id, _run(job, recipe, q))
        if job.origin and job.origin.surface == "lipsync" and job.origin.ref:   # D88 XL: a take on the shot version
            await asyncio.to_thread(_shot_takes, q, {"shot_id": job.origin.ref, "version": (job.origin.payload or {}).get("version")}, "clip", [rec.id], False, _run(job, recipe, q))
        if job.origin and job.origin.surface == FINAL_LAYER_SURFACE and job.origin.ref:   # D111 (PS5c): a character layer's batch
            await _final_layer_batch(q, job, recipe, rec.id)
        if job.origin and job.origin.surface == FINAL_PLATE_PATH_SURFACE and job.origin.ref:   # CA3 (D130): the plate generated along the path
            await asyncio.to_thread(_final_plate_path, q, job, rec.id)
        if job.origin and job.origin.surface == "anim_test" and job.origin.ref:   # CA0: the reference's test animation → the version's
            await asyncio.to_thread(_anim_test_result, q, job.origin.ref, job.origin.payload or {}, rec.id)
        if job.origin and job.origin.surface == "multishot":                 # D251 (KY5): the pass cut back into one take per shot
            from ..multishot import split_pass
            q.progress(job, "cutting the pass into its shots")
            try:
                job.result["pieces"] = await asyncio.to_thread(split_pass, q, job, rec.id, asset.id, job.origin.payload or {})
            except Exception as e:                                        # noqa: BLE001 — the pass stays a clip in the Bin
                job.log_tail.append(f"the pass was not cut into its shots: {e}")
            if (job.origin.payload or {}).get("next"):                      # D256: the chain's next pass, led in by this one
                from ..multishot import queue_next
                try:
                    nid = await asyncio.to_thread(queue_next, q, job, rec.id, job.origin.payload or {})
                    job.result["next_pass"] = nid
                    job.log_tail.append(f"the next pass queued, led in by this one: {nid}")
                    await q.flush()
                except Exception as e:                                    # noqa: BLE001 — the chain stops here, said
                    job.log_tail.append(f"the next pass was not queued: {e}")
        if job.origin and job.origin.surface == FOR_SHOT:                     # D90 (02 §5): Animate for a shot version → its takes
            await asyncio.to_thread(_shot_takes, q, job.origin.payload or {}, "clip", [rec.id], _use(job.origin.payload), _run(job, recipe, q))
            await _chain(q, job.origin.payload or {})
        if facesim.available(q.app.settings.models_root):             # advisory, off the job's critical path
            q.side(identity_task(q, rec.id))


async def _swatch_result(job: JobRecord, rec: Any, model_id: str | None, q: JobQueue) -> None:
    """D90 (02 §6.3): the first result, downscaled, becomes the preset's swatch under its key (the asset stays in the Catalogue with its
    lineage). Never the job's failure: a swatch that cannot be stored is logged, and the preset keeps its glyph or its text."""
    payload = (job.origin.payload or {}) if job.origin else {}
    field, value = payload.get("field"), payload.get("value")
    if not (isinstance(field, str) and isinstance(value, str)):
        job.log_tail.append("swatch: the origin names no field / value")
        return
    try:
        icon = await asyncio.to_thread(preset_icons.PresetIconStore(q.app.state_dir).store_from, field, value, q.catalogue.abs_path(rec),
                                       model_id=model_id, seed=job.seed, asset_id=rec.id)
    except Exception as e:
        job.log_tail.append(f"swatch not stored: {e}")
        return
    job.result["preset_icon"] = icon.key
    q.hub.broadcast(preset_icons.EVENT, {"keys": [icon.key], "deleted": False})


def _run(job: JobRecord, recipe: Any, q: JobQueue) -> dict[str, Any]:
    """RC0 (D96): what a shot's recipe records of a finished job — the resolved recipe it ran, its id and its wall time. U0 (BE#3): the
    recipe's seeds are this job's own seed — the submitted list (a batch, or 0 for random) made Run stale queue new random seeds and a
    whole batch again, and chain each of them on."""
    r = recipe.model_dump()
    if "seeds" in r:
        r["seeds"] = [job.seed]
    return {"recipe": r, "job_id": job.id, "seconds": q.wall_s()}


def _use(payload: dict | None) -> bool | None:
    """RC0: a Run stale job's result replaces the version's frame / clip (`use: true`); a For-chip job fills an empty slot only."""
    return True if (payload or {}).get("use") is True else None


async def _chain(q: JobQueue, payload: dict) -> None:
    """RC0 (D96, 05 §4): after a Run stale job, the steps of its plan that waited for it and run on the server are queued (one job at a time
    as always, D97). Never the job's failure: a plan that cannot go on is said on the shot's event."""
    chain = [c for c in payload.get("chain") or [] if isinstance(c, str)]
    if not chain:
        return
    from ..stages import StageStore
    from ..shot_recipe import StampReader, rerun_recipe, stale_plan, used_run
    from ..story import StoryStore, for_shot_target
    t = for_shot_target(payload)
    if t is None:
        return
    try:
        store = StoryStore(q.ws)
        s = await asyncio.to_thread(store.shot, t[0])
        v = s.version(t[1]) if s else None
        if v is None or v.state != "open" or v.recipe is None:
            return
        plan = await asyncio.to_thread(stale_plan, v, StampReader(stages=StageStore(q.ws), groups=q.groups, story=store))
        ready = [p for p in plan if p["id"] in chain and not p["after"] and p["how"] == "server"]
        rest = [c for c in chain if c not in {p["id"] for p in ready}]
        for p in ready:
            run = used_run(v.recipe.step(p["id"]), v)
            if run is None:
                continue
            q.submit(rerun_recipe(run, v), origin=JobOrigin(suite="animate", surface=FOR_SHOT, ref=None, payload={**payload, "chain": rest}))
        await q.flush()
    except Exception as e:                                                                      # noqa: BLE001 — never the job's failure
        q.hub.broadcast("story.changed", {"kind": "shot", "id": t[0], "revision": 0, "error": f"Run stale stopped: {e}"})


def _keyframe_sketches(q: JobQueue, job: JobRecord, kid: str, ids: list[str]) -> None:
    """D288: pictures made for a keyframe of the board join its sketches. Never the job's failure: without the keyframe they are sketches
    like any other."""
    from ..fsio import StateError
    from ..storyboard import BoardStore
    try:
        k = BoardStore(q.ws).add_sketches(kid, ids)
        q.hub.broadcast("story.changed", {"kind": "keyframe", "id": kid, "revision": k.revision})
    except (KeyError, ValueError, OSError, StateError) as e:
        job.log_tail.append(f"not among the sketches of {kid}: {e}")


def _shot_takes(q: JobQueue, payload: dict, kind: str, ids: list[str], use: bool | None, run: dict[str, Any] | None = None,
                stage_revision: int | None = None) -> None:
    """Results recorded as takes of a shot version (payload {shot_id, version}): D88 XL's talking clip with `use=False` (never the version's
    clip until the author picks it); D90 (02 §5) a frame or clip made for the shot with `use=None` (it fills an empty slot, as a stage
    camera's result does). Never the job's failure: a version finalized meanwhile, or a shot deleted, leaves the results in the Catalogue."""
    from ..story import StoryStore, for_shot_target
    t = for_shot_target(payload)
    try:
        if t is None:
            raise ValueError("the origin names no shot version")
        store = StoryStore(q.ws)
        for ref in ids:
            s = store.add_take(t[0], t[1], kind, ref, use=use, stage_revision=stage_revision)   # RC1: a final's clip stamps the stage it read
        if run is not None:                                                                     # RC0: the job, as a run of the version's step
            s = store.record_run(t[0], t[1], run["recipe"], outputs=ids, job_id=run.get("job_id"), seconds=run.get("seconds")) or s
        q.hub.broadcast("story.changed", {"kind": "shot", "id": s.id, "revision": s.revision})
    except Exception as e:                                                                      # never the job's failure
        q.hub.broadcast("story.changed", {"kind": "shot", "id": t[0] if t else None, "revision": 0, "error": str(e)})


async def _final_layer_batch(q: JobQueue, job: JobRecord, recipe: I2V, clip_id: str) -> None:
    """D111 (PS5c): a character layer's batch landed — the next batch is queued, carrying this one's last frames (E23a W1); after the last,
    the batches are stitched into the layer's frames (the carried frames dropped, the final's count kept) and the layer is done. A failure
    here fails the layer, not the job (the clip stays). V33: the record's reads and writes and the stitch (every frame copied) run on a
    thread; only the submits are on the loop (AGENTS.md rule 3)."""
    from ..finals import FinalStore, character_recipe, plan_batches, stitch
    from ..origin import JobOrigin
    fid, payload = str(job.origin.ref), job.origin.payload or {}
    lid, k = str(payload.get("layer") or ""), int(payload.get("batch") or 0)
    store = FinalStore(q.ws)

    def landed() -> tuple[Any, Any, list[dict], list[dict]] | None:
        f = store.get(fid)
        layer = next((x for x in f.layers if x.id == lid), None) if f else None
        if f is None or layer is None:
            raise ValueError(f"the final {fid} or its layer {lid} is gone")
        batches = [dict(b) for b in layer.batches]
        if k >= len(batches) or batches[k].get("job_id") != job.id:
            return None
        batches[k]["clip_id"] = clip_id
        return f, layer, batches, plan_batches(f.frames, layer.start)          # D216: from its first frame in view

    def stitched(batches: list[dict], frames: int, windowed: bool, start: int, size: tuple[int, int]) -> Any:
        clips = ClipStore(q.ws)
        seqs = [[clips.frame_path(b["clip_id"], i) for i in range(clips.get(b["clip_id"]).frames)] for b in batches]
        store.update_layer(fid, lid, batches=batches)
        made = stitch(seqs, frames - start)
        if start:                                                           # D216: the frames before it came in — empty (the matte finds nobody there)
            from PIL import Image
            blank = q.ws.temp_dir / "layer_blank" / f"{fid}_{lid}_{size[0]}x{size[1]}.png"
            blank.parent.mkdir(parents=True, exist_ok=True)
            Image.new("RGB", size, (128, 128, 128)).save(blank)
            made = [blank] * start + made
        return store.set_frames(fid, lid, made, status="running", into="window/frames" if windowed else "frames")   # D163: its matte pastes it back

    try:
        got = await asyncio.to_thread(landed)
        if got is None:
            job.log_tail.append(f"the layer {lid} was re-taken meanwhile; this batch is not used")
            return
        f, layer, batches, plan = got
        if k + 1 < len(plan):
            nxt = q.submit(character_recipe(f, layer, recipe.model_id, recipe.prompt_text, plan[k + 1], clip_id),
                           origin=JobOrigin(suite="stage", surface=job.origin.surface, ref=fid, payload={**payload, "batch": k + 1}))[0]
            batches.append({"k": k + 1, "job_id": nxt.id, "clip_id": None})
            f = await asyncio.to_thread(store.add_job, fid, lid, nxt.id, status="running", batches=batches)
            job.log_tail.append(f"layer {lid}: batch {k + 1} of {len(plan)} queued ({nxt.id})")
        else:
            from ..finals import WINDOW
            size = WINDOW if layer.window else (f.size["w"], f.size["h"])
            f = await asyncio.to_thread(stitched, batches, f.frames, bool(layer.window), layer.start, size)
            from ..recipes import matte_mode
            ms = layer.matte.model_dump() if getattr(layer, "matte", None) else {}           # RS6g (A32): the layer's matte settings, else E23b's
            mj = q.submit({"kind": "matte_sequence", "final_id": fid, "layer_id": lid, "mode": matte_mode(q.app.settings.variant), **ms},
                          origin=JobOrigin(suite="stage", surface=job.origin.surface, ref=fid, payload={"layer": lid, "matte": True}))[0]
            f = await asyncio.to_thread(store.add_job, fid, lid, mj.id)
            job.log_tail.append(f"layer {lid}: {len(batches)} batch(es) stitched into {f.frames} frames; its matte queued ({mj.id})")
        q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"layer {lid}: {e}")
        try:
            f = await asyncio.to_thread(store.update_layer, fid, lid, status="failed", error=str(e))
            q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        except Exception:  # noqa: BLE001
            pass


def _final_plate_result(q: JobQueue, fid: str, asset_id: str, beat: int | None = None) -> tuple[str | None, str | None, int | None]:
    """D111 (PS5b): the plate's still on its final — the layer waits for Stage to project it (status running), or, generated along the path
    (CA3), for its clip (queued next by the caller). D184 (C5): a beat's still lands on its anchor instead. Returns the plate's method,
    its first still and the next anchor frame still wanted (None when every anchor has its still). Never the job's failure."""
    from ..finals import FinalStore
    try:
        store = FinalStore(q.ws)
        f = store.get(fid)
        plate = next((x for x in f.layers if x.id == "plate"), None) if f else None
        method = plate.method if plate else None
        if beat is None:
            f = store.update_layer(fid, "plate", still_asset_id=asset_id, status="queued" if method == "generated" else "running", clip_id=None)
        else:
            beats = [{**b, "asset_id": asset_id} if int(b.get("frame", -1)) == beat else b for b in (plate.beats if plate else [])]
            f = store.update_layer(fid, "plate", beats=beats, status="queued")
        q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        plate = next((x for x in f.layers if x.id == "plate"), None)
        nxt = next((int(b["frame"]) for b in (plate.beats if plate else []) if not b.get("asset_id")), None)
        return method, (plate.still_asset_id if plate else None), nxt
    except Exception as e:  # noqa: BLE001
        q.hub.broadcast("final.updated", {"id": fid, "revision": 0, "error": f"plate not set: {e}"})
        return None, None, None


async def _plate_beat_still(q: JobQueue, job: JobRecord, fid: str, frame: int) -> None:
    """D184 (C5): the generated plate's next anchor — the plate's clay pass at that frame as a Stage shot like the first still (the same
    words, references, mentions, size and seed, from the landed job's payload), its origin naming the beat. A still that cannot be queued
    fails the plate, not the job."""
    from ..finals import FinalStore
    store = FinalStore(q.ws)
    pl = dict(job.origin.payload or {})
    try:
        src = store.pass_dir(fid, "plate", "clay") / f"{frame:04d}.png"
        if not src.is_file():
            raise ValueError(f"the plate's clay pass has no frame {frame}")
        f = await asyncio.to_thread(store.get, fid)
        if f is None:
            raise ValueError("the final is gone")
        rec = await asyncio.to_thread(q.catalogue.ingest_file, src, kind="image", move=False, suite="stage", lineage_kind="stage-pass",
                                      origin=JobOrigin(suite="stage", surface=FINAL_PLATE_SURFACE, ref=fid), params={"final_id": fid, "pass": "clay", "stage_id": f.stage_id, "frame": frame})
        rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec, src)
        q.hub.broadcast("asset.created", rec.model_dump())
        size = pl.get("size") or [1280, 720]
        recipe = {"kind": "stage_shot", "stage_id": f.stage_id, "camera_id": f.camera_id, "passes": {"clay": rec.id}, "method": "clay", "empty": not pl.get("people"),
                  "prompt_text": str(pl.get("text") or ""), "refs": list(pl.get("refs") or []), "mentions": list(pl.get("mentions") or []), "seeds": [int(pl.get("seed") or 0)],
                  "width": int(size[0]), "height": int(size[1]), "model_id": pl.get("model_id") or None, "te_id": pl.get("te_id") or None}   # D186: the first still's model, anchor by anchor; RS6j its encoder
        nxt = q.submit(recipe, origin=JobOrigin(suite="stage", surface=FINAL_PLATE_SURFACE, ref=fid, payload={**pl, "beat": frame}))[0]
        beats = [{**b, "job_id": nxt.id} if int(b.get("frame", -1)) == frame else b for b in next(x for x in f.layers if x.id == "plate").beats]
        f = await asyncio.to_thread(store.add_job, fid, "plate", nxt.id, status="queued", error=None, beats=beats)
        q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        job.log_tail.append(f"the plate's anchor at frame {frame}: {nxt.id} queued")
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the plate's anchor at frame {frame}: {e}")
        try:
            f = await asyncio.to_thread(store.update_layer, fid, "plate", status="failed", error=str(e))
            q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        except Exception:  # noqa: BLE001
            pass


async def queue_plate_path(q: JobQueue, fid: str, still_id: str, prompt: str) -> JobRecord:
    """CA3 (D130, E34): the plate generated along the path — the final's plate depth pass encoded as the guide (catalogued beside the
    final's other passes), LTX-2.3 queued from the plate's still on it (Stage's guided method); the plate layer waits on the clip. Raises
    ValueError when it cannot run (no guided model in this build, a final too long, the depth pass missing)."""
    from ..finals import FinalStore, plate_method_check, plate_path_frames, plate_path_guide, plate_path_recipe, plate_path_size
    store = FinalStore(q.ws)
    f = await asyncio.to_thread(store.get, fid)
    layer = next((x for x in f.layers if x.id == "plate"), None) if f else None
    if f is None or layer is None:
        raise ValueError(f"the final {fid} or its plate is gone")
    plate_method_check("generated", f.frames)
    spec = next((s for s in registry.video_specs() if s.recipes.guide_lora and registry.offered(s, q.app.settings.variant)), None)
    if spec is None:
        raise ValueError("no video model with a depth guide in this build (LTX-2.3 and its IC-LoRA) — project the plate")
    depth = sorted(store.pass_dir(fid, "plate", "depth").glob("*.png"))
    if len(depth) != f.frames:
        raise ValueError("the plate's depth pass is missing")
    w, h = plate_path_size(f, (spec.geometry.size or [1024, 576])[1], spec.recipes.guide_size_mult or spec.geometry.size_mult)
    n = plate_path_frames(f.frames)
    out = store.folder(fid) / "plate" / "depth.mp4"
    await asyncio.to_thread(plate_path_guide, depth, w, h, n, out, f.rate)
    g = await asyncio.to_thread(q.catalogue.ingest_file, out, kind="video", move=False, suite="stage", lineage_kind="stage-pass",
                                origin=JobOrigin(suite="stage", surface=FINAL_PLATE_PATH_SURFACE, ref=fid), params={"final_id": fid, "layer": "plate", "pass": "depth-sequence"},
                                frames=n, fps=float(f.rate), w=w, h=h)
    g = await asyncio.to_thread(q.catalogue.make_thumbs, g, depth[0])
    job = q.submit(plate_path_recipe(f, spec.id, still_id, g.id, prompt, (w, h), layer.seed, beats=layer.beats, people=bool(layer.extras), run=layer.plate_run),   # D184 (C5): the anchors, the people; RS6h: the plate's settings
                   origin=JobOrigin(suite="stage", surface=FINAL_PLATE_PATH_SURFACE, ref=fid, payload={"layer": "plate"}))[0]
    f = await asyncio.to_thread(store.add_job, fid, "plate", job.id, status="queued", error=None, still_asset_id=still_id, guide_asset_id=g.id, clip_id=None,
                                frames_done=0)
    q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    return job


async def _plate_path_or_fail(q: JobQueue, job: JobRecord, fid: str, still_id: str, prompt: str) -> None:
    """The still landed on a plate generated along the path: its clip is queued — a plate that cannot be generated fails, not the job."""
    from ..finals import FinalStore
    try:
        nxt = await queue_plate_path(q, fid, still_id, prompt)
        job.log_tail.append(f"the plate generated along the path: {nxt.id} queued")
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the plate along the path: {e}")
        try:
            f = await asyncio.to_thread(FinalStore(q.ws).update_layer, fid, "plate", status="failed", error=str(e))
            q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        except Exception:  # noqa: BLE001
            pass


def _final_plate_key(q: JobQueue, job: JobRecord, od: Any) -> None:
    """PF1 (D135): a keyframe's Fill landed on its document — the document flattened is the keyframe (a Catalogue image, lineage `plate-key`
    ← the projected composite), recorded on the plate's keyframe for that frame; the document is closed. A keyframe re-made meanwhile
    keeps its own. Never the job's failure."""
    from ..finals import FinalStore
    fid, frame = str(job.origin.ref), int((job.origin.payload or {}).get("frame") or 0)
    try:
        merged = od.flatten()
        path = q.ws.temp_dir / "plate_keys" / f"{new_id('pkey')}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(merged[..., :3]).save(path, "PNG")
        rec = q.catalogue.ingest_file(path, kind="image", move=True, job_id=job.id, suite="stage", lineage_kind="plate-key",
                                      parents=[od.doc.source_asset_id] if od.doc.source_asset_id else [], params={"final_id": fid, "frame": frame}, origin=job.origin)
        rec = q.catalogue.make_thumbs(rec)
        q.hub.broadcast("asset.created", rec.model_dump())
        f = FinalStore(q.ws).key_landed(fid, frame, job.id, rec.id)
        job.result["asset_ids"] = [rec.id]
        job.log_tail.append(f"the plate's keyframe {frame}: {rec.id}" if f else f"the plate's keyframe {frame} was made again meanwhile; {rec.id} not used")
        if f is not None:
            q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        if q.documents is not None:
            q.documents.close(od.doc.id)
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the plate's keyframe {frame}: {e}")


def _final_plate_path(q: JobQueue, job: JobRecord, clip_id: str) -> None:
    """CA3 (D130): the plate's clip landed — its frames at the final's size, trimmed to the final's count (LTX's 8k + 1 grid), are the
    plate's own; the layer is done. A clip of a plate made again meanwhile is not used. A failure fails the layer, not the job."""
    from ..finals import FinalStore
    fid = str(job.origin.ref)
    store = FinalStore(q.ws)
    try:
        f = store.get(fid)
        layer = next((x for x in f.layers if x.id == "plate"), None) if f else None
        if f is None or layer is None:
            raise ValueError(f"the final {fid} or its plate is gone")
        if not layer.job_ids or layer.job_ids[-1] != job.id:
            job.log_tail.append("the plate was made again meanwhile; this clip is not used")
            return
        clips = ClipStore(q.ws)
        clip = clips.get(clip_id)
        if clip is None or clip.frames < f.frames:
            raise ValueError(f"the clip has {clip.frames if clip else 0} frames, the final {f.frames}")
        tmp = store.folder(fid) / "plate" / "_path"
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        try:
            files = []
            for i in range(f.frames):
                with Image.open(clips.frame_path(clip_id, i)) as im:
                    im.convert("RGB").resize((f.size["w"], f.size["h"]), Image.LANCZOS).save(tmp / f"{i:04d}.png")
                files.append(tmp / f"{i:04d}.png")
            store.update_layer(fid, "plate", clip_id=clip_id)
            f = store.set_frames(fid, "plate", files, "done")
        finally:
            shutil.rmtree(tmp, ignore_errors=True)
        job.log_tail.append(f"the plate: {f.frames} frames generated along the path at {f.size['w']}×{f.size['h']}")
        q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the plate: {e}")
        try:
            f = store.update_layer(fid, "plate", status="failed", error=str(e))
            q.hub.broadcast("final.updated", {"id": fid, "revision": f.revision})
        except Exception:  # noqa: BLE001
            pass


def _anim_test_result(q: JobQueue, pid: str, payload: dict, clip_id: str) -> None:
    """CA0: a reference's test animation is recorded on its version (the latest one). Never the job's failure."""
    from ..story import StoryStore
    try:
        p = StoryStore(q.ws).set_anim_test(pid, str(payload.get("version") or ""), clip_id)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
    except Exception as e:  # noqa: BLE001
        q.hub.broadcast("story.changed", {"kind": "profile", "id": pid, "revision": 0, "error": f"test animation not recorded: {e}"})


def _panel_thumb(q: JobQueue, name: str, asset_id: str) -> None:
    """D92: the saved panel's picture is its most recent result. Never the job's failure (a panel renamed or deleted meanwhile)."""
    from ..library import set_panel_thumb
    try:
        if set_panel_thumb(q.ws.path, name, asset_id):
            q.hub.broadcast("story.changed", {"kind": "panels", "revision": 0})
    except Exception as e:  # noqa: BLE001
        q.hub.broadcast("story.changed", {"kind": "panels", "revision": 0, "error": str(e)})


def _shot_key_result(q: JobQueue, payload: dict, asset_id: str, frame: int | None) -> None:
    """D246 (KY2): a key drawn by the Still's model becomes the key's picture in use (its stamp the key's at the time). Never the job's
    failure (the key removed or the version made final meanwhile: the picture stays in the Bin)."""
    from ..story import ShotKeyPicture, StoryStore
    try:
        store = StoryStore(q.ws)
        sid, vid, kid = str(payload.get("shot_id") or ""), str(payload.get("version") or ""), str(payload.get("key_id") or "")
        s = store.shot(sid)
        v = next((x for x in (s.versions if s else []) if x.id == vid), None)
        k = next((x for x in (v.keys if v else []) if x.id == kid), None)
        s = store.add_key_picture(sid, vid, kid, ShotKeyPicture(asset_id=asset_id, kind="drawn", stamp=k.stamp if k else ""))
        q.hub.broadcast("story.changed", {"kind": "shot", "id": s.id, "revision": s.revision})
    except Exception as e:                                                                      # never the job's failure
        q.hub.broadcast("story.changed", {"kind": "shot", "id": None, "revision": 0, "error": f"the key's picture not recorded: {e}"})


def _stage_result(q: JobQueue, stage_id: str, camera_id: str, kind: str, ref_id: str, run: dict[str, Any] | None = None, skip: str | None = None,
                  use: bool | None = None) -> None:
    """17 §3c: a stage camera's frame or clip is recorded as a take of the shots that point at the camera (their slot filled when empty;
    `use` False: never by itself)."""
    from ..stages import StageStore
    from ..story import StoryStore
    try:
        st = StageStore(q.ws).get(stage_id)
        for s in StoryStore(q.ws).record_stage_result(stage_id, camera_id, kind, ref_id, st.revision if st else None, run, skip, use=use):
            q.hub.broadcast("story.changed", {"kind": "shot", "id": s.id, "revision": s.revision})
    except Exception as e:                                                                      # never the job's failure
        q.hub.broadcast("story.changed", {"kind": "shot", "id": None, "revision": 0, "error": str(e)})


def out_rate(ws: Any, f: Any) -> int:
    """RS6e (D197 P16, A43): the rate a final is delivered at — the Output's when named, else the shot's (its scene's rate), else 24; F16 and
    a scene at 24 is D27's RIFE to 24, as every final before."""
    rs = getattr(f, "render", None)
    if rs is not None and getattr(rs, "rate", None):
        return int(rs.rate)
    from ..stages import StageStore
    st = StageStore(ws).get(f.stage_id) if getattr(f, "stage_id", None) else None
    fps = int(st.size.get("fps", 24)) if st is not None and isinstance(st.size, dict) else 24
    return fps if 8 <= fps <= 60 else 24


def _final_take(q: JobQueue, f: Any, clip_id: str, use: bool | None, run: dict[str, Any] | None) -> None:
    """D125 (A1): a final's assembled or rendered clip as a take — of the Story shot version it was made for (the For chip's; a final made
    before D125 names no version: the shot's current one), else of the shots whose current open version points at its stage and camera, as
    a stage clip is (17 §3c). WB2: the take needs the version — `for_shot_target` takes a shot id and a version, never one alone."""
    if not f.shot_id:
        _stage_result(q, f.stage_id, f.camera_id, "clip", clip_id, run, use=use)
        return
    version = f.shot_version
    if not version:
        from ..story import StoryStore
        s = StoryStore(q.ws).shot(f.shot_id)
        version = s.current if s else None
    _shot_takes(q, {"shot_id": f.shot_id, "version": version}, "clip", [clip_id], use, run, stage_revision=f.stage_revision)


async def identity_task(q: JobQueue, clip_id: str) -> None:
    clips = ClipStore(q.ws)
    rec = clips.get(clip_id)
    if not rec:
        return
    refs = ((rec.params or {}).get("recipe") or {}).get("references") or []      # KY7: a clip from references is compared with its first picture
    start = q.catalogue.get(rec.start_asset_id or (refs[0]["asset_id"] if refs else ""))
    ref = q.catalogue.abs_path(start) if start else None
    try:
        result = await asyncio.wait_for(asyncio.to_thread(compute_identity, q.app.settings.models_root, clips, rec, ref), 240)
    except Exception as e:  # noqa: BLE001
        result = {"status": f"error: {type(e).__name__}: {e}", "sampled": 0, "with_face": 0}
    if clips.change(clip_id, lambda r: setattr(r, "identity", result)) is not None:   # review K86: on the record as it is now
        q.hub.broadcast("clip.updated", {"clip_id": clip_id, "identity": result})


class MeshFinisher:
    """P18 (D84): the GLB becomes a Catalogue asset of kind `mesh` (lineage `image-to-mesh` ← the source, the weights' licences in its params);
    the RenderMesh view saved beside it makes the thumbnail."""
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: ImageToMesh, files: list[dict], sub: Submission, q: JobQueue) -> None:
        from .graphs import recipe_weights
        paths = [output_path(q, f) for f in files]
        glb = next((p for p in paths if p.suffix.lower() in (".glb", ".gltf") and p.is_file()), None)
        view = next((p for p in paths if p.suffix.lower() == ".png" and "_matte" not in p.name and p.is_file()), None)
        matte = next((p for p in paths if p.suffix.lower() == ".png" and "_matte" in p.name and p.is_file()), None)
        if glb is None:
            raise ValueError("the engine finished but produced no mesh (no .glb among its outputs)")
        box = None
        if matte is not None:                                                                   # CS2 (E36): the figure's box in its picture, in the GLB too
            try:
                box = await asyncio.to_thread(figure_box, matte)
                if box:
                    await asyncio.to_thread(set_scene_extras, glb, {"figure_box": box})
            except Exception as e:  # noqa: BLE001
                job.log_tail.append(f"no figure box: {e}")
        upright = None
        shell = bool(job.origin and (job.origin.surface == SHELL_SURFACE or job.origin.surface == IDEA_CLAY_SURFACE))   # CS2 (E36): a character's shell stays front-on as made
        try:                                                                                    # D109: stood upright (the reference camera's tilt off)
            if recipe.sides:                                                                    # D282: its pictures are level and square on: kept as built
                job.log_tail.append("kept as built: the front picture faces forward")
            elif not shell:
                upright = await asyncio.to_thread(stand_upright, glb)
                job.log_tail.append(f"stood upright: turned {upright[0]}° / {upright[1]}° / {upright[2]}° about x / y / z")
        except Exception as e:  # noqa: BLE001  (an unusual GLB is kept as it came)
            job.log_tail.append(f"not stood upright: {e}")
        compiled = sub.compiled
        licences = {rid: ROSTER_BY_ID[rid].license for rid in recipe_weights(recipe) if rid in ROSTER_BY_ID}
        rec = await asyncio.to_thread(q.catalogue.ingest_file, glb, kind="mesh", move=True, job_id=job.id, batch_id=job.batch_id, suite="generate",
                                      model_id=recipe.model_id, seed=job.seed, prompt_text=None,
                                      params=compiled.summary | {"recipe": recipe.model_dump(), "licences": licences, "format": "glb", "upright_deg": upright, "figure_box": box},
                                      timings={"wall_s": q.wall_s(), "node_s": job.node_times}, compiled_graph_hash=compiled.graph_hash, variant=job.variant,
                                      parents=[recipe.asset_id, *recipe.sides.values()], lineage_kind="image-to-mesh", origin=job.origin)
        if view is not None:
            rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec, view)
        q.hub.broadcast("asset.created", rec.model_dump())
        job.result["asset_ids"] = [rec.id]
        job.log_tail.append(f"mesh {rec.id}: {glb.name} ({(rec.bytes or 0) / 2**20:.1f} MiB)" + (" with its view" if view else ", no view for the thumbnail"))
        if job.origin and job.origin.surface == PROP_MODEL_SURFACE:                            # D110 (PS2): a Cast prop version's own model
            await asyncio.to_thread(_prop_model_result, q, job, rec.id, {"front": recipe.asset_id, **recipe.sides} if recipe.sides else None)
        if job.origin and job.origin.surface == SHELL_SURFACE:                                 # CS2: a Cast character version's shell
            await asyncio.to_thread(_shell_result, q, job, rec.id, box)                       # D196: its soles under the ankles
            if (job.origin.payload or {}).get("skeleton"):                                     # S3 (D317): the tick in Make the 3D model
                _joints_next(q, job)
        if job.origin and job.origin.surface == IDEA_CLAY_SURFACE:                             # CW1: an idea variant's shell
            await asyncio.to_thread(ideas.clay_shell_landed, q, job, rec.id)
        if job.origin and job.origin.surface == set_things.MODEL_SURFACE:                      # D123 (SC3c-3): a picture set's thing, stood on its relief
            await asyncio.to_thread(set_things.model_landed, q, job, rec.id)
        if job.origin and job.origin.surface == place_things.MODEL_SURFACE:                    # D180 (W60): a built set's thing, a 3D model
            p = await asyncio.to_thread(place_things.model_landed, q, job, rec.id)
            if p is not None:
                q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})


class SidesFinisher:
    """D282: the cut-outs become framed pictures — one Bin thing a side (lineage `prop-side` ← the picture it was framed from) — and take
    the prop's slots."""
    frees_cache = False
    free_force = False

    async def finish(self, job: JobRecord, recipe: FrameSides, files: list[dict], sub: Submission, q: JobQueue) -> None:
        paths = [output_path(q, f) for f in files]
        mattes = {k: next((x for x in paths if f"_{k}_" in x.name and x.is_file()), None) for k in recipe.sides}
        lost = [k for k, x in mattes.items() if x is None]
        if lost:
            raise ValueError(f"the engine finished but gave no cut-out of: {', '.join(lost)}")
        tmp = q.ws.temp_dir / "sides"

        def frame() -> dict[str, Path]:
            raw = {}
            for k, aid in recipe.sides.items():
                a = q.catalogue.get(aid)
                if a is None:
                    raise ValueError(f"the {k} picture ({aid}) is gone from the Bin")
                with Image.open(q.catalogue.abs_path(a)) as im, Image.open(mattes[k]) as m:      # type: ignore[arg-type]
                    raw[k] = (im.convert("RGB"), m.convert("L"))
            tmp.mkdir(parents=True, exist_ok=True)
            out = {}
            for k, im in sides.framed(raw, recipe).items():
                out[k] = tmp / f"{job.id}-{k}.png"
                im.save(out[k], "PNG")
            return out
        q.progress(job, "framing them alike")
        try:
            done = await asyncio.to_thread(frame)
        finally:
            for x in paths:
                unlink(x, missing_ok=True)
        made: dict[str, str] = {}
        for k, path in done.items():
            rec = await asyncio.to_thread(q.catalogue.ingest_file, path, kind="image", move=True, job_id=job.id, batch_id=job.batch_id, suite="story", model_id=recipe.model_id, seed=job.seed,
                                          prompt_text=None, params=sub.compiled.summary | {"recipe": recipe.model_dump(), "side": k},
                                          timings={"wall_s": q.wall_s(), "node_s": job.node_times}, compiled_graph_hash=sub.compiled.graph_hash, variant=job.variant,
                                          parents=[recipe.sides[k]], lineage_kind=sides.LINEAGE, origin=job.origin)
            q.hub.broadcast("asset.created", rec.model_dump())
            rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec)
            q.hub.broadcast("asset.updated", rec.model_dump())
            made[k] = rec.id
        job.result["asset_ids"] = list(made.values())
        if job.origin and job.origin.surface == sides.FRAME_SURFACE:
            await asyncio.to_thread(sides.landed, q, job, made, dict(recipe.sides))


class SetFinisher:
    """SC3 (D120): the relief GLB becomes a Catalogue asset of kind `mesh` (lineage `image-to-set` ← the picture; the lens, the floor and the
    depth range read back from its vertices in `params.relief`; MoGe's depth render its thumbnail) and, when the recipe names a stage, that
    stage gets the set standing on its floor and the picture's camera as the active one."""
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: ImageToSet, files: list[dict], sub: Submission, q: JobQueue) -> None:
        from ..relief import lens_of_glb
        from ..stages import StageStore
        paths = [output_path(q, f) for f in files]
        glb = next((p for p in paths if p.suffix.lower() in (".glb", ".gltf") and p.is_file()), None)
        depth = next((p for p in paths if p.suffix.lower() == ".png" and "_depth" in p.name and p.is_file()), None)
        if glb is None:
            raise ValueError("the engine finished but produced no relief (no .glb among its outputs)")
        if job.origin and job.origin.surface == panorama.PANO_LENS_SURFACE:                     # D279: only the photograph's lens was asked for
            lens = await asyncio.to_thread(lens_of_glb, glb)
            for x in (glb, depth):
                if x is not None:
                    unlink(x, missing_ok=True)
            if not lens:
                raise ValueError("the photograph's lens could not be read: type it")
            job.result["lens_deg"] = lens["fov_x"]
            await asyncio.to_thread(panorama.lens_landed, q, job, float(lens["fov_x"]))
            return
        if recipe.pano is not None:                                                             # D279: a panorama's surface, closed all round
            await self._all_round(job, recipe, glb, sub, q)
            return
        lens = await asyncio.to_thread(lens_of_glb, glb)
        job.log_tail.append(f"the relief: {lens['vertices']} vertices, {lens['faces']} faces, lens {lens['fov_x']}×{lens['fov_y']}°, the floor {lens['y_floor']} m under the camera, "
                            f"median depth {lens['depth_median']} m" if lens else "the relief carries no UVs — the lens is not read from it")
        compiled = sub.compiled
        rec = await asyncio.to_thread(q.catalogue.ingest_file, glb, kind="mesh", move=True, job_id=job.id, batch_id=job.batch_id, suite="stage",
                                      model_id=recipe.model_id, seed=job.seed, prompt_text=None,
                                      params=compiled.summary | {"recipe": recipe.model_dump(), "format": "glb", "relief": lens or {}},
                                      timings={"wall_s": q.wall_s(), "node_s": job.node_times}, compiled_graph_hash=compiled.graph_hash, variant=job.variant,
                                      parents=[recipe.asset_id], lineage_kind="image-to-set", origin=job.origin)
        if depth is not None:
            rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec, depth)
        q.hub.broadcast("asset.created", rec.model_dump())
        job.result["asset_ids"] = [rec.id]
        job.result["relief"] = lens
        job.log_tail.append(f"relief {rec.id}: {glb.name} ({(rec.bytes or 0) / 2**20:.1f} MiB)")
        if job.origin and job.origin.surface == place_sets.SET_FIT_SURFACE:                     # CW6 (D143): a place's set fitted to the relief
            await asyncio.to_thread(place_sets.fit_landed, q, job, rec.id, q.catalogue.abs_path(rec))
        if recipe.stage_id:
            lens_deg, floor_y = (lens or {}).get("fov_x") or recipe.lens_deg, (lens or {}).get("y_floor")
            glb = q.catalogue.abs_path(rec)                                                      # SC3d: the store lays the set level by its floor
            store = StageStore(q.ws)
            if recipe.replace_set_id:                                                  # SC3b: the set rebuilt in place (a corrected lens; SC3c-3: a clean plate)
                st = await asyncio.to_thread(store.replace_image_set, recipe.stage_id, recipe.replace_set_id, rec.id, lens_deg, floor_y, recipe.asset_id, glb)
                obj = next(o for o in st.objects if o.id == recipe.replace_set_id)
            else:
                st = await asyncio.to_thread(store.add_image_set, recipe.stage_id, rec.id, recipe.asset_id, lens_deg, floor_y, glb)
                obj = st.objects[-1]
            if recipe.replace_set_id:                                                  # SC3f: the made things follow their set
                moved = await asyncio.to_thread(set_things.restand_things, store, q.catalogue, recipe.stage_id, obj.id)
                st = await asyncio.to_thread(store.get, recipe.stage_id) or st
                job.result["restood"] = moved
                if moved["stood"] or moved["left"] or moved["failed"]:
                    job.log_tail.append("the made things: " + "; ".join(x for x in (
                        f"stood again on the new relief: {', '.join(moved['stood'])}" if moved["stood"] else "",
                        f"left where you put them: {', '.join(moved['left'])}" if moved["left"] else "",
                        f"not stood again: {'; '.join(moved['failed'])}" if moved["failed"] else "") if x))
            job.result["stage_id"], job.result["set_id"], job.result["camera_id"] = st.id, obj.id, obj.plate_camera_id
            q.hub.broadcast("stage.updated", {"id": st.id, "revision": st.revision})
            job.log_tail.append(f"on stage {st.id}: {obj.name} with its camera {obj.plate_camera_id} (lens {obj.lens_deg}°, the floor {obj.floor_y} m under it)")
            job.result["level"] = obj.level
            job.log_tail.append(f"laid level: pitched {obj.level['pitch_deg']}°, turned {obj.level['roll_deg']}° sideways" if obj.level
                                else "not laid level (too little floor in the picture, or too steep a one)")


    async def _all_round(self, job: JobRecord, recipe: ImageToSet, glb: Path, sub: Submission, q: JobQueue) -> None:
        q.progress(job, "closing the surface")
        relief = await asyncio.to_thread(panorama.surface_of, glb, recipe.pano)
        job.log_tail.append(f"all round: {relief['vertices']} vertices, {'closed' if relief['closed'] else 'open where its ends meet'}, "
                            + (f"the ground {relief['drop']} under the eye in its own unit, {relief['slope_deg']}° off level" if relief.get("drop") else "no ground read under the eye"))
        rec = await asyncio.to_thread(q.catalogue.ingest_file, glb, kind="mesh", move=True, job_id=job.id, batch_id=job.batch_id, suite="story", model_id=recipe.model_id, seed=job.seed,
                                      prompt_text=None, params=sub.compiled.summary | {"recipe": recipe.model_dump(), "format": "glb", "relief": relief},
                                      timings={"wall_s": q.wall_s(), "node_s": job.node_times}, compiled_graph_hash=sub.compiled.graph_hash, variant=job.variant,
                                      parents=[recipe.asset_id], lineage_kind="image-to-set", origin=job.origin)
        pic = q.catalogue.get(recipe.asset_id)
        if pic is not None:                                                                     # its thumbnail: the panorama itself
            rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec, q.catalogue.abs_path(pic))
        q.hub.broadcast("asset.created", rec.model_dump())
        job.result["asset_ids"], job.result["relief"] = [rec.id], relief
        if job.origin and job.origin.surface == panorama.PANO_DEPTH_SURFACE:
            await asyncio.to_thread(panorama.landed, q, job, relief_asset_id=rec.id, relief_from=recipe.asset_id)


def _prop_model_result(q: JobQueue, job: JobRecord, asset_id: str, built: dict[str, str] | None = None) -> None:
    """D110 (PS2): the model becomes its prop version's, with the reference it was made from (a newer reference marks it stale). Never the
    job's failure: the mesh stays in the Catalogue and the Stage library either way."""
    from ..story import StoryStore
    pid, payload = str(job.origin.ref or ""), job.origin.payload or {}
    try:
        p = StoryStore(q.ws).set_model(pid, str(payload.get("version") or ""), asset_id, str(payload.get("from") or "") or None, built)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the model was not set on the prop: {e}")
        q.hub.broadcast("story.changed", {"kind": "profile", "id": pid, "revision": 0, "error": f"3D model not set: {e}"})


def _shell_result(q: JobQueue, job: JobRecord, asset_id: str, box: list | None = None) -> None:
    """CS2: the mesh becomes its character version's shell, with the reference it was made from (D196: and the body its sole, from the
    figure box). Never the job's failure."""
    from ..story import StoryStore
    pid, payload = str(job.origin.ref or ""), job.origin.payload or {}
    try:
        p = StoryStore(q.ws).set_shell(pid, str(payload.get("version") or ""), asset_id, str(payload.get("from") or "") or None, box)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the shell was not set on the character: {e}")
        q.hub.broadcast("story.changed", {"kind": "profile", "id": pid, "revision": 0, "error": f"shell not set: {e}"})


def _joints_next(q: JobQueue, job: JobRecord) -> None:
    """S3 (D317): the joints read from the 3D model that has just been made. Never the job's failure."""
    from ..story import StoryStore
    try:
        pid, vid = str(job.origin.ref or ""), str((job.origin.payload or {}).get("version") or "")
        p = StoryStore(q.ws).profile(pid)
        if p is None:
            raise ValueError("the member is gone")
        job.result["next_job_id"] = q.submit(model_joints.recipe_for(p.version(vid)), origin=model_joints.origin(pid, vid))[0].id
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the skeleton was not read after it: {e}")


class KeypointsFinisher:
    """CA1b (D104): the people SDPose found go on the job's result (largest first); a `body_fit` job fits its Cast version's body to the
    largest one. Nothing enters the Catalogue. RG1 (D187, D188): a read on a shrunk picture comes back in the picture's own pixels; a
    `hand_fit` / `feet_fit` job writes the version's hand or foot shape from it and the subject matte beside it (then deleted)."""
    frees_cache = False
    free_force = False

    async def finish(self, job: JobRecord, recipe: Keypoints, files: list[dict], sub: Submission, q: JobQueue) -> None:
        import json
        text = next((f["text"] for f in files if "text" in f), None)
        if text is None:
            raise ValueError("the engine finished but returned no keypoints")
        frames = json.loads(text)
        frame = (frames[0] if isinstance(frames, list) and frames else frames) or {}
        people = sorted(frame.get("people") or [], key=lambda p: -sum((p.get("pose_keypoints_2d") or [])[2::3]))
        job.result["people"] = people
        job.result["canvas"] = [frame.get("canvas_width"), frame.get("canvas_height")]
        if recipe.inset < 0.999 and all(job.result["canvas"]):
            from ..hands import unshrink
            people = unshrink(people, job.result["canvas"], recipe.inset)          # RG1: back in the picture's own pixels
            job.result["people"] = people
        if recipe.crop and all(job.result["canvas"]):
            from ..hands import uncrop
            people = uncrop(people, job.result["canvas"], recipe.crop)            # E83 (D228): back in the whole picture's pixels
            job.result["people"] = people
            job.result["crop"] = list(recipe.crop)
        job.log_tail.append(f"{len(people)} {'person' if len(people) == 1 else 'people'} found")
        mask = None
        if recipe.matte:                                                           # RG1: the subject matte beside the read
            mp = next((output_path(q, f) for f in files if f.get("filename")), None)
            if mp is not None and mp.is_file():
                mask = await asyncio.to_thread(_read_mask, mp)
        from ..story import PART_FIT_SURFACES
        if job.origin and job.origin.surface in PART_FIT_SURFACES:
            await asyncio.to_thread(_part_fit_result, q, job, recipe, people, mask, PART_FIT_SURFACES[job.origin.surface])
        if job.origin and job.origin.surface == BODY_FIT_SURFACE:
            p = await asyncio.to_thread(_body_fit_result, q, job, recipe, people)
            from ..story import shell_after_fit                                            # D183 (C2c): the shell follows the fit by itself
            try:
                if not (job.origin.payload or {}).get("alone") and shell_after_fit(q, p, str((job.origin.payload or {}).get("version") or ""), getattr(job, "variant", None)):
                    job.log_tail.append("the shell queued (D183)")
            except Exception as e:  # noqa: BLE001 — the fit landed; a shell not queued is said, not a failure
                job.log_tail.append(f"the shell was not queued: {e}")
        if job.origin and job.origin.surface == IDEA_CLAY_SURFACE:                             # CW1: an idea variant's fit → its shell
            await ideas.start_next(q, job, await asyncio.to_thread(ideas.clay_fit_landed, q, job, recipe, people))   # V22: submitted on the loop


def _read_mask(path: Path) -> Any:
    """RG1: the subject matte as a bool array (the picture's pixels); the file goes — nothing of a read is kept but what it measured."""
    import numpy as np
    from PIL import Image
    with Image.open(path) as im:
        m = np.asarray(im.convert("L")) > 127
    try:
        path.unlink()
    except OSError:
        pass
    return m


def _part_fit_result(q: JobQueue, job: JobRecord, recipe: Keypoints, people: list[dict], mask: Any, part: str) -> None:
    """RG1 (D187 R2, D188 F2): the version's hand (or foot) shape read from its picture — the right one, mirrored to the left unless the
    author unlinked it; the count and the claws stay the author's. A read that sees no hand (or foot) surely enough fails the job and says
    why on the version (its note), the last good read kept. A picture swapped meanwhile is not written over."""
    from ..hands import fit_foot, fit_hand
    from ..story import StoryStore, part_source
    store = StoryStore(q.ws)
    pid, payload = str(job.origin.ref or ""), job.origin.payload or {}
    vid, src = str(payload.get("version") or ""), str(payload.get("from") or recipe.asset_id)
    cur = store.profile(pid)
    if cur is None:
        raise ValueError(f"the profile {pid} is gone")
    v = cur.version(vid)
    if part_source(v, part) != src:
        job.log_tail.append(f"the {part} picture changed meanwhile — this read is not written")
        return
    body, canvas = v.body, job.result.get("canvas")
    try:
        if part == "hand":
            shape, report, pts = fit_hand(people, mask, body.hand_shape.right if body is not None and body.hand_shape else None)
            points: dict[str, Any] = {"from": src, "canvas": canvas, "hand": pts, "report": report}
        else:
            shape, report, got = fit_foot(people, mask, body.foot_shape.right if body is not None and body.foot_shape else None)
            points = {"from": src, "canvas": canvas, **got, "report": report}
    except ValueError as e:
        p = store.set_part_fit(pid, vid, part, note=str(e))
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        raise
    try:
        p = store.set_part_fit(pid, vid, part, shape=shape, points=points)
    except ValueError as e:                                                    # a read the body cannot keep: said on the version, as a failed read
        p = store.set_part_fit(pid, vid, part, note=f"the read could not be kept: {str(e).splitlines()[0]}")
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        raise
    job.result[part] = report
    job.log_tail.append(f"{part} read ({report['conf']:.2f} sure)" + (f": the middle finger {report['middle_palm']} palms, {len(report['widths'])} widths from the matte"
                                                                     if part == "hand" else f": pitch {report['pitch']}°, the heel {report['heel_up']} up"))
    q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})


def _body_fit_result(q: JobQueue, job: JobRecord, recipe: Keypoints, people: list[dict]) -> Any:
    """CA1b: the version's body fitted to the reference's proportions (the height, build, head, feet and attachments stay). A reference that
    shows no whole figure fails the job, so the author sees why."""
    from ..body import body_points, figures_in, reference_ratios, seed_body, stance_note
    from ..story import NOT_WHOLE, SEVERAL, FitSettings, StoryStore, fit_with, shell_box, with_sole
    store = StoryStore(q.ws)
    pid, vid = str(job.origin.ref or ""), str((job.origin.payload or {}).get("version") or "")
    cur = store.profile(pid)
    if cur is None:
        raise ValueError(f"the profile {pid} is gone")
    v = cur.version(vid)
    given = (job.origin.payload or {}).get("fit") if job.origin else None       # D232: the settings it was queued with (the form's then)
    fit = FitSettings.model_validate(given) if given else (v.fit or FitSettings())
    c = fit.calc()                                                             # D233: every value of the calculation the settings'
    if figures_in(people, c) > 1:                                              # W11: three Ines side by side — said on the version, not fitted
        p = store.set_stance_note(pid, v.id, "several")
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        raise ValueError(f"{cur.name}'s body fit: {SEVERAL} ({figures_in(people, c)} found)")
    try:
        if not people:
            raise ValueError("no figure found")
        reference_ratios(people[0], c=c)                                       # whole or not, before anything is written
    except ValueError as e:                                                    # W9: a cut figure — said on the version, so the slot shows why
        p = store.set_stance_note(pid, v.id, "not_whole")
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        raise ValueError(f"{cur.name}'s body fit: {NOT_WHOLE} ({e})") from e
    note = stance_note(people[0], c)
    if note == "arms_close":                                                   # D140: fitted only on an A-pose — the note kept, the body as it was
        p = store.set_stance_note(pid, v.id, note)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        from ..story import ARMS_DOWN
        raise ValueError(ARMS_DOWN)
    base = seed_body(v.body, " ".join([v.appearance, v.label, v.marks]))      # D168 (M9): an untouched body starts from the sheet's words
    body, report = fit_with(reference_ratios, people[0], base, fit)           # CS2: the locked factors stay the author's; D232: the version's settings
    pts = body_points(people[0], job.result.get("canvas"))
    body = with_sole(body, pts, recipe.asset_id, v.shell_from, shell_box(q.catalogue, v), fit)   # D196: the shell's shoes, when it is of this picture
    p = store.set_fitted_body(pid, v.id, body, recipe.asset_id, pts, note, report)
    job.result["body"] = body.model_dump()
    job.result["fit"] = report
    job.log_tail.append("body fitted: " + ", ".join(f"{k} {body.model_dump()[k]}" for k in ("neck", "torso", "shoulders", "arms", "legs", "hands")))
    q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
    return p


class MatteFinisher:
    """D111 (PS5d): SAM 3's masks become the character layer's `matte/` (one per frame, at the final's size); the layer is done. D163: a
    layer performed in its window is matted there (`window/matte/`), then its take and matte are pasted back into `frames/` and `matte/`
    at the final's size; every character layer's matte is checked against its Stage silhouette (`matte_check`). D164: a matte that strays
    is made once more by the other model (SAM 3 by text ↔ the subject matte) into `matte_retry/` — SAM 3 again on the same frames would
    give the same masks — and the one that strays less is kept; then the face work an owed run asked for is queued (owed.follow_up)."""
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: MatteSequence, files: list[dict], sub: Submission, q: JobQueue) -> None:
        from ..finals import FinalStore
        paths = [p for p in (output_path(q, f) for f in sorted(files, key=lambda x: x["filename"])) if p.is_file()]
        if recipe.clip_id:                                                     # a clip's masks, into its matte/ (the Matte node, K3a)
            rec = await asyncio.to_thread(_clip_matte, q, recipe.clip_id, paths)
            job.result["clip_id"] = rec.id
            job.log_tail.append(f"{len(paths)} masks of {rec.id}")
            return
        store = FinalStore(q.ws)
        f = store.get(recipe.final_id)
        if f is None:
            raise ValueError(f"the final {recipe.final_id} is gone")
        if len(paths) != f.frames:
            raise ValueError(f"SAM 3 returned {len(paths)} masks for {f.frames} frames")
        from ..finals import WINDOW, matte_check, paste_back
        layer = next((x for x in f.layers if x.id == recipe.layer_id), None)
        wins = layer.window if layer is not None and layer.window else None
        w, h = WINDOW if wins else (f.size["w"], f.size["h"])
        retry = bool(job.origin and (job.origin.payload or {}).get("retry"))  # D164: the other model's matte, beside the first
        name = "matte_retry" if retry else "matte"

        def fresh(name: str) -> Path:
            d = store.pass_dir(f.id, recipe.layer_id, name)
            if d.exists():
                for old in d.glob("*.png"):
                    unlink(old)
            d.mkdir(parents=True, exist_ok=True)
            return d

        def write() -> dict | None:
            d = fresh(f"window/{name}" if wins else name)
            for i, src in enumerate(paths):
                with Image.open(src) as im:
                    im = im.convert("L")
                    if im.size != (w, h):
                        im = im.resize((w, h), Image.BILINEAR)
                    im.save(d / f"{i:04d}.png")
            if wins:                                                         # D163: the take and its matte back in the frame
                fw, fh = f.size["w"], f.size["h"]
                take, matte = store.pass_dir(f.id, recipe.layer_id, "window/frames"), fresh(name)
                frames = None if retry else fresh("frames")                  # a retry's take is the one already pasted back
                for i, win in enumerate(wins[:f.frames]):
                    if frames is not None:
                        with Image.open(take / f"{i:04d}.png") as im:
                            paste_back(im.convert("RGB"), win, fw, fh, (128, 128, 128)).save(frames / f"{i:04d}.png")
                    with Image.open(d / f"{i:04d}.png") as im:
                        paste_back(im, win, fw, fh, 0).save(matte / f"{i:04d}.png")
            return matte_check(store, store.get(f.id) or f, recipe.layer_id, name)
        check = await asyncio.to_thread(write)
        note = ""
        if retry:                                                            # D164: the matte that strays less is kept
            first = (layer.matte_check if layer is not None else None) or {}
            n0, n1 = len(first.get("strays") or []), len(check["strays"]) if check else None
            better = n1 is not None and n1 < n0

            def settle() -> None:
                for part in (["window/"] if wins else []) + [""]:
                    kept, other = store.pass_dir(f.id, recipe.layer_id, f"{part}matte"), store.pass_dir(f.id, recipe.layer_id, f"{part}matte_retry")
                    if better:
                        _swap_frames(other, kept)
                    else:
                        shutil.rmtree(other, ignore_errors=True)
            await asyncio.to_thread(settle)
            spec = registry.get(recipe.model_id)
            label = spec.label if spec else recipe.model_id
            note = f"; made again by {label}: strays {n0} → {n1}, " + ("kept" if better else "the first kept")
            check = {**((check or {}) if better else first), "retried": f"{label}: strays {n0} → {n1}" + ("" if better else " — the first kept")}
        f = await asyncio.to_thread(store.update_layer, f.id, recipe.layer_id, status="done", error=None, matte_check=check)
        job.result["final_id"], job.result["layer_id"] = f.id, recipe.layer_id
        job.log_tail.append(f"matte: {len(paths)} masks for {recipe.layer_id}" + (" in its window, pasted back" if wins else "")
                            + (f"; it strays from the figure on {len(check['strays'])} of {check['frames']} frames" if check and check.get("strays") and not retry else "") + note)
        q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
        if not retry and check and check["strays"] and layer is not None and not layer.matte_retry and await self._again(q, job, recipe, f, check):
            return                                                           # the retry's finisher follows up
        from ..owed import follow_up
        try:
            said = await follow_up(q, f.id, recipe.layer_id, job.id)
        except Exception as e:  # noqa: BLE001 — the layer is done; its face work stays owed
            said = f"the face work not queued: {e}"
        if said:
            job.log_tail.append(said)

    async def _again(self, q: JobQueue, job: JobRecord, recipe: MatteSequence, f: Any, check: dict) -> bool:
        """D164: the stray matte made once more by the other model, when this build offers it; True when it is queued."""
        from ..finals import FinalStore
        other = "subject" if recipe.mode == "text" else "text"
        spec = registry.get(registry.segment_model(other))
        if spec is None or not registry.offered(spec, q.app.settings.variant):
            return False
        try:
            mj = q.submit({"kind": "matte_sequence", "final_id": f.id, "layer_id": recipe.layer_id, "mode": other, "text": recipe.text},
                          origin=JobOrigin(suite="stage", surface=job.origin.surface if job.origin else "final_layer", ref=f.id,
                                           payload={"layer": recipe.layer_id, "matte": True, "retry": True}))[0]
        except ValueError as e:
            job.log_tail.append(f"the matte is not made again by {spec.label}: {e}")
            return False
        f = await asyncio.to_thread(FinalStore(q.ws).add_job, f.id, recipe.layer_id, mj.id, matte_retry=True)
        job.log_tail.append(f"the matte strays on {len(check['strays'])} of {check['frames']} frames — made again by {spec.label} ({mj.id}); the one that strays less is kept")
        q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
        return True


def repair_composite(made: list[Path], below: list[Path], area: list[float], size: tuple[int, int], out: Path) -> list[Path]:
    """D207 (PO4a): Repair's frames at the Post's size — the picture below as it was, the area (feathered over a few pixels each way) from
    VACE's frames brought up to the Post's size. Only the area changes (E68f: the rest within 3.6 levels — here exactly)."""
    from PIL import ImageDraw, ImageFilter
    if len(below) < len(made):
        raise ValueError(f"the stack below has {len(below)} frames for {len(made)} repaired ones")
    w, h = size
    x, y, aw, ah = area
    feather = max(3, round(min(w, h) * 0.008))
    m = Image.new("L", (w, h), 0)
    ImageDraw.Draw(m).rectangle((round(x), round(y), round(x + aw) - 1, round(y + ah) - 1), fill=255)
    m = m.filter(ImageFilter.GaussianBlur(feather))
    out.mkdir(parents=True, exist_ok=True)
    paths = []
    for i, (a, b) in enumerate(zip(made, below)):
        with Image.open(b) as base, Image.open(a) as rep:
            frame = Image.composite(rep.convert("RGB").resize((w, h), Image.LANCZOS), base.convert("RGB"), m)
        p = out / f"{i:04d}.png"
        frame.save(p)
        paths.append(p)
    return paths


def widen_composite(made: list[Path], below: list[Path], sides: list[int], out: Path) -> list[Path]:
    """D224 (PO4b): Widen's frames on the grown canvas — VACE's frames brought up to it, the picture below pasted back at its place exactly
    (a few pixels of its edge feathered into the room so the seam does not show; the rest of it untouched)."""
    from PIL import ImageDraw, ImageFilter
    if len(below) < len(made):
        raise ValueError(f"the stack below has {len(below)} frames for {len(made)} widened ones")
    with Image.open(below[0]) as im:
        W, H = im.size
    l, t, r, b = (int(v) for v in sides)
    CW, CH = W + l + r, H + t + b
    feather = max(2, round(min(W, H) * 0.006))
    m = Image.new("L", (CW, CH), 0)
    inset = [feather if l else 0, feather if t else 0, feather if r else 0, feather if b else 0]   # a side not widened keeps its edge whole
    ImageDraw.Draw(m).rectangle((l + inset[0], t + inset[1], l + W - 1 - inset[2], t + H - 1 - inset[3]), fill=255)
    m = m.filter(ImageFilter.GaussianBlur(feather / 2))
    inner = Image.new("L", (CW, CH), 0)
    ImageDraw.Draw(inner).rectangle((l + 2 * inset[0], t + 2 * inset[1], l + W - 1 - 2 * inset[2], t + H - 1 - 2 * inset[3]), fill=255)
    m = Image.composite(inner, m, inner)                                 # well inside the edge: exactly the picture
    out.mkdir(parents=True, exist_ok=True)
    paths = []
    for i, (a, p_) in enumerate(zip(made, below)):
        with Image.open(p_) as base, Image.open(a) as wide:
            canvas = wide.convert("RGB").resize((CW, CH), Image.LANCZOS)
            pic = Image.new("RGB", (CW, CH))
            pic.paste(base.convert("RGB"), (l, t))
            frame = Image.composite(pic, canvas, m)
        q_ = out / f"{i:04d}.png"
        frame.save(q_)
        paths.append(q_)
    return paths


class LayerPassFinisher:
    """D118 (AE4a): the pass's frames become a take of the layer (`passes/<take>/`, cropped back from the model's padding, at the final's
    size), and the layer takes it as its source; the composition follows when the Final level syncs (routes: …/composition/sync)."""
    frees_cache = True
    free_force = False

    async def finish(self, job: JobRecord, recipe: LayerPass, files: list[dict], sub: Submission, q: JobQueue) -> None:
        from ..finals import FinalStore
        from ..fsio import new_id
        paths = [p for p in (output_path(q, f) for f in sorted((x for x in files if x.get("filename")), key=lambda x: x["filename"])) if p.is_file()]   # D208: the read's text beside
        if recipe.frames and recipe.preset not in ("face", "lipsync"):   # K4c (proto03 14): a node's frames — the result beside the job, no Final (PO5c-2: Lip-sync chains as Face)
            await finish_frames_pass(job, recipe, paths, sub, q)
            return
        if recipe.frames:                                                # K4c-2: the face chain over a node's frames — its place, no Final (PO5c-2: Lip-sync's too)
            from .pipeline import FramesPlace
            place = FramesPlace(q.ws, recipe)
            if recipe.step is not None and recipe.step.stage == "read":
                await _finish_face_read(job, recipe, files, paths, sub, q, place, place.f)
            else:
                await _finish_face_step(job, recipe, paths, q, place, place.f)
            return
        store = FinalStore(q.ws)
        f = store.get(recipe.final_id)
        if f is None:
            raise ValueError(f"the final {recipe.final_id} is gone")
        if recipe.step is not None and recipe.step.stage == "read":      # D208 (PO5b): the person followed, the face's plan written
            await _finish_face_read(job, recipe, files, paths, sub, q, store, f)
            return
        if recipe.preset in ("face", "lipsync"):
            await _finish_face_step(job, recipe, paths, q, store, f)
            return
        w, h = f.size["w"], f.size["h"]
        if recipe.preset == "detail":                                    # D206 (PO3): the padding trimmed off; the Post's (grown) size kept
            summ = sub.compiled.summary or {}
            paths = paths[: int(summ.get("keep") or f.frames)]
            w, h = int(summ.get("width") or w), int(summ.get("height") or h)
        if recipe.preset == "repair":                                    # D207 (PO4a): the area back over the stack below, feathered
            summ = sub.compiled.summary or {}
            paths = paths[: int(summ.get("keep") or f.frames)]
            proc0 = summ.get("processing") or {}
            below_dir = store.processing_dir(f.id, proc0.get("pid") or "") / "in"
            w, h = (int(v) for v in (summ.get("post") or [w, h]))
            paths = await asyncio.to_thread(repair_composite, paths, sorted(below_dir.glob("*.png")), [float(v) for v in summ.get("area") or [0, 0, w, h]],
                                            (w, h), q.ws.temp_dir / "passes" / f"{f.id}-repaired-{job.id}")
        if recipe.preset == "widen":                                     # D224 (PO4b): the grown canvas, the picture below at its place exactly
            summ = sub.compiled.summary or {}
            paths = paths[: int(summ.get("keep") or f.frames)]
            proc0 = summ.get("processing") or {}
            below_dir = store.processing_dir(f.id, proc0.get("pid") or "") / "in"
            sides = [int(v) for v in summ.get("widen") or recipe.widen or [0, 0, 0, 0]]
            paths = await asyncio.to_thread(widen_composite, paths, sorted(below_dir.glob("*.png")), sides, q.ws.temp_dir / "passes" / f"{f.id}-widened-{job.id}")
            with Image.open(paths[0]) as im:
                w, h = im.size
        if len(paths) != f.frames:
            raise ValueError(f"the pass returned {len(paths)} frames for {f.frames}")
        take_id = new_id("take")
        proc = (sub.compiled.summary or {}).get("processing") if recipe.scope == "below" else None
        if recipe.scope == "below" and not proc:
            raise ValueError("the pass over the stack below lost its record (pipeline.render_below)")
        d = store.processing_dir(f.id, proc["pid"]) / "frames" if proc else store.pass_dir(f.id, recipe.layer_id, f"passes/{take_id}")

        def write() -> None:
            if proc:
                shutil.rmtree(d, ignore_errors=True)
            d.mkdir(parents=True, exist_ok=True)
            for i, src in enumerate(paths):
                with Image.open(src) as im:
                    im = im.convert("RGB")
                    if im.size != (w, h):
                        im = im.crop((0, 0, w, h)) if im.width >= w and im.height >= h else im.resize((w, h), Image.BILINEAR)
                    im.save(d / f"{i:04d}.png")
        await asyncio.to_thread(write)
        if proc:                                                          # AE4e: a processing layer — the final's record; the composition brings it in on sync
            from ..finals import ProcessingLayer
            rec = ProcessingLayer(id=proc["pid"], above=recipe.layer_id, preset=recipe.preset, strength=recipe.strength, model_id=recipe.model_id, job_id=job.id,
                                  frames=len(paths), made_at=utc_now(), signature=str(proc.get("signature") or ""), below=[int(x) for x in proc.get("below") or []],
                                  widen=[int(v) for v in recipe.widen] if recipe.preset == "widen" and recipe.widen else None)
            shutil.rmtree(store.processing_dir(f.id, proc["pid"]) / "in", ignore_errors=True)
            f = await asyncio.to_thread(store.set_processing, f.id, rec)
            job.result["final_id"], job.result["layer_id"], job.result["processing_id"] = f.id, recipe.layer_id, proc["pid"]
            job.log_tail.append(f"{recipe.preset} pass at {recipe.strength:g} over the stack from {recipe.layer_id} down: {len(paths)} frames → processing layer {proc['pid']}")
            q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
            return
        take = {"id": take_id, "preset": recipe.preset, "strength": recipe.strength, "model_id": recipe.model_id, "job_id": job.id, "frames": len(paths),
                "seed": job.seed, "made_at": utc_now()}
        f = await asyncio.to_thread(store.add_take, f.id, recipe.layer_id, take, True)
        job.result["final_id"], job.result["layer_id"], job.result["take_id"] = f.id, recipe.layer_id, take_id
        job.log_tail.append(f"{recipe.preset} pass at {recipe.strength:g}: {len(paths)} frames → take {take_id} of {recipe.layer_id}, now its source")
        q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})


async def finish_frames_pass(job: JobRecord, recipe: LayerPass, paths: list[Path], sub: Submission, q: JobQueue) -> None:
    """K4c: a pass over a node's frames — the padding trimmed, Detail at its size, Repair's area back over the frames it read, feathered —
    written to the node's folder (`into`); `result.frames` names them, project-relative."""
    from .pipeline import frames_pass_dir
    src = [q.ws.path / p for p in recipe.frames or []]
    with Image.open(src[0]) as im:
        w, h = im.size
    n = len(src)
    summ = sub.compiled.summary or {}
    if recipe.preset == "detail":
        paths = paths[: int(summ.get("keep") or n)]
        w, h = int(summ.get("width") or w), int(summ.get("height") or h)
    if recipe.preset == "repair":
        paths = paths[: int(summ.get("keep") or n)]
        paths = await asyncio.to_thread(repair_composite, paths, src, [float(v) for v in summ.get("area") or recipe.area or [0, 0, w, h]], (w, h),
                                        frames_pass_dir(q, job.id) / "repaired")
    if len(paths) != n:
        raise ValueError(f"the pass returned {len(paths)} frames for {n}")
    out = (q.ws.path / (recipe.into or "")).resolve()                 # the node's folder — the job's own work folder is swept after it
    graphs, bench = (q.ws.path / "graphs").resolve(), (q.ws.path / "frames").resolve()   # JF1 (review J1): emptied below — checked again
    if not (recipe.into and node_folder(recipe.into) and ((out.is_relative_to(graphs) and len(out.relative_to(graphs).parts) >= 3)
                                                          or (out.is_relative_to(bench) and len(out.relative_to(bench).parts) >= 4))):   # FB4: a bench run's folder
        raise ValueError(f"the pass's result goes into a graph node's folder (graphs/grf_…/<node>/…) or a Frames run's, not {recipe.into!r}")

    def write() -> list[str]:
        shutil.rmtree(out, ignore_errors=True)
        out.mkdir(parents=True)
        rel = []
        for i, p in enumerate(paths):
            with Image.open(p) as im:
                im = im.convert("RGB")
                if im.size != (w, h):
                    im = im.crop((0, 0, w, h)) if im.width >= w and im.height >= h else im.resize((w, h), Image.BILINEAR)
                im.save(out / f"{i:04d}.png")
            rel.append((out / f"{i:04d}.png").relative_to(q.ws.path).as_posix())
        return rel
    job.result["frames"] = await asyncio.to_thread(write)
    job.result["size"] = [w, h]
    job.log_tail.append(f"{recipe.preset} pass at {recipe.strength:g} over {n} frames: {len(paths)} frames at {w}×{h} → {recipe.into}/")


async def finish_face_take(job: JobRecord, recipe: LayerPass, q: JobQueue, store: Any, f: Any, layer: Any, take_dir: Path, work: Path, plan: dict, heads: list[Path],
                           extra: dict[str, Any]) -> None:
    """D118 (AE4c): the face pass's last step — the rendered heads (RGBA, one per frame) pasted back onto the layer's shown frames at their
    boxes (heads.paste_take: the frames, head/, matte/, matte_comp/), the work dir dropped, the take recorded with `extra` (AE4d: the mouth
    by the model) and shown as the layer's source. Called by the head finisher, and by the mouth runner (lipsync.run_mouth)."""
    from ..boxes import sig as head_sig
    from ..compositions import CompositionStore
    from ..heads import paste_take
    step = recipe.step
    root = store.folder(f.id)
    n = f.frames
    base = sorted((root / plan["base"]).glob("*.png"))
    mattes = sorted((root / plan["matte"]).glob("*.png")) if plan.get("matte") else []
    comp_m = CompositionStore(q.ws).footage(f.id) / f"{layer.id}_matte"
    comp_mattes = sorted(comp_m.glob("*.png")) if comp_m.is_dir() else []
    boxes = [tuple(int(v) for v in b) for b in plan["boxes"]]

    def paste_all() -> None:
        paste_take(take_dir, heads, base, mattes, comp_mattes, boxes, n, recipe.head)   # the frames, head/, matte/, matte_comp/ (D238: the pass's head)
        shutil.rmtree(work, ignore_errors=True)
    await asyncio.to_thread(paste_all)
    take = {"id": step.take_id, "preset": recipe.preset, "strength": recipe.strength, "model_id": recipe.model_id, "job_id": job.id, "frames": n, "seed": job.seed,
            "made_at": utc_now(), "head": True, "matte": len(mattes) == n, "boxes": [list(boxes[0]), list(boxes[-1])], "head_sig": head_sig(boxes), "ref": plan.get("ref"), "mouth": recipe.mouth,
            "lines": [{"layer": w_.get("layer"), "text": w_.get("text"), "f0": w_["f0"], "f1": w_["f1"]} for w_ in plan.get("windows") or []], **extra}
    f = await asyncio.to_thread(store.add_take, f.id, recipe.layer_id, take, True)
    job.result["final_id"], job.result["layer_id"], job.result["take_id"] = f.id, recipe.layer_id, step.take_id
    job.log_tail.append(f"{recipe.preset} pass: {n} heads pasted back → take {step.take_id} of {recipe.layer_id}, now its source"
                        + (f" ({len(take['lines'])} line window(s){', the mouth by the model' if take.get('mouth') == 'model' else ''})" if recipe.preset == "lipsync" else ""))
    q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})


async def _queue_face_step(job: JobRecord, recipe: LayerPass, q: JobQueue, store: Any, f: Any, nxt: dict[str, Any], model: str) -> Any:
    """The face pass's next step queued (on the loop, V22) with the same origin; on a character layer it rides on the layer's jobs too."""
    nj = q.submit({**recipe.model_dump(), "model_id": model, "step": nxt, "seeds": [job.seed]},
                  origin=JobOrigin(**job.origin.model_dump()) if job.origin else None)[0]
    job.result["final_id"], job.result["layer_id"], job.result["take_id"], job.result["next_job_id"] = f.id, recipe.layer_id, nxt["take_id"], nj.id
    job.log_tail.append(f"next: {nxt['stage']} {nxt['k'] + 1} ({nj.id})")
    if recipe.frames:                                                 # K4c-2: a node's chain — no Final to tell; the node follows next_job_id
        return nj
    if any(x.id == recipe.layer_id for x in f.layers):
        f = await asyncio.to_thread(store.add_job, f.id, recipe.layer_id, nj.id)
    q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return nj


def _talking_head_model(q: JobQueue) -> str:
    """PO5c (D218): the talking head's model (S2V, D88) — Lip-sync's `face_video` steps."""
    spec = next((s for s in registry.lipsync_specs() if registry.offered(s, q.app.settings.variant)), None)
    if spec is None:
        raise ValueError("no talking-head model (S2V) in this build: Lip-sync needs it")
    return spec.id


def lipsync_windows(recipe: LayerPass, root: Path, rate: int, n: int, work: Path) -> list[dict[str, Any]]:
    """PO5c (D218): the line windows of a Lip-sync over everything below — from the lines the step was handed (the composition's lanes, or
    the shot's lines at Clay's places), each line's audio for its window cut into `work/line_<k>.wav` (AE4d's layer chain does the same from
    the lines attached to the layer)."""
    from ..heads import slice_audio, windows
    timing = [{"in": ln.t_in, "out": ln.t_out, "start": ln.start, "path": str(root / ln.path), "text": ln.text, "asset_id": ln.asset_id} for ln in recipe.lines or []]
    wins = windows(timing, rate, n)
    if not wins:
        raise ValueError("none of the speaker's lines plays over the shot's frames — place a line inside the shot")
    for wnd in wins:
        src = Path(wnd["path"])
        if not src.is_file():
            raise ValueError(f"a line's audio is missing: {src.name}")
        slice_audio(src, float(wnd["file_t0"]), wnd["frames"] / rate, work / f"line_{wnd['k']}.wav")
        wnd.pop("path", None)
    return wins


def lane_faces(recipe: LayerPass, root: Path, plan: dict[str, Any], work: Path) -> list[dict[str, Any]]:
    """FB5 (D223 b): the bench's mouth lane as the head's face video — each run of frames with a chart picture a window, its frames the
    pictures cut where the reference's head was cut (the chart's close-up is the reference, its shapes the same picture with another mouth),
    written as `work/face/<k>/`; the frames between take the reference's head (pipeline's compose)."""
    from ..heads import CROP, box_crop
    if not plan.get("ref_box"):
        raise ValueError("following a mouth lane needs the chart's close-up as the face's picture")
    with Image.open(work / "ref_src.png") as im:
        size = im.size
    box = tuple(int(v) for v in plan["ref_box"])
    lane = list(recipe.face_lane or [])
    wins: list[dict[str, Any]] = []
    i = 0
    while i < len(lane):
        if not lane[i]:
            i += 1
            continue
        j = i
        while j < len(lane) and lane[j]:
            j += 1
        k = len(wins)
        d = work / "face" / str(k)
        d.mkdir(parents=True, exist_ok=True)
        cache: dict[str, Image.Image] = {}
        for n, f in enumerate(range(i, j)):
            src = lane[f]
            if src not in cache:
                with Image.open(root / src) as im:
                    im = im.convert("RGB")
                    cache[src] = box_crop(im if im.size == size else im.resize(size, Image.LANCZOS), box, CROP)   # type: ignore[arg-type]
            cache[src].save(d / f"{n:04d}.png")
        wins.append({"k": k, "f0": i, "f1": j, "frames": j - i})
        i = j
    if not wins:
        raise ValueError("the mouth lane has no shape on these frames")
    return wins


def _animate_model(q: JobQueue) -> str:
    spec = next((s for s in registry.animate_specs() if registry.offered(s, q.app.settings.variant)), None)
    if spec is None:
        raise ValueError("no pose-driven model in this build")
    return spec.id


def face_read_plan(texts: dict[str, str], pose: list[Path], frames: list[Path], pick: list[float], work: Path, rate: int, ref_src: Path | None,
                   head: dict[str, float] | None = None) -> dict[str, Any]:
    """D208 (PO5b): the read's results into the face pass's plan — the person picked followed through the take (heads.follow), their head
    boxes (heads.head_boxes), the drawn pose cropped to the head as one video, the reference head (the character's picture's widest head, else
    the person's own head at the picked frame). Writes `pose_head.mp4`, `ref_head.png` under `work`; returns the plan."""
    from ..finals import plan_batches
    from ..heads import box_crop, follow, head_boxes, head_of, people
    from ..stages import encode_guide
    n = len(frames)
    if len(pose) < n:
        raise ValueError(f"the read drew the pose for {len(pose)} of {n} frames")
    with Image.open(frames[0]) as im:
        w, h = im.size
    ppl = people(texts.get("8") or "")
    if len(ppl) < n:
        raise ValueError(f"the read returned keypoints for {len(ppl)} of {n} frames")
    kps, seen = follow(ppl[:n], (float(pick[0]), float(pick[1]), int(pick[2])), w)
    boxes = head_boxes(kps, n, w, h, head=head)                         # D238: the pass's head rack
    pd = work / "pose_head"
    pd.mkdir(parents=True, exist_ok=True)
    crops = []
    for i, (p_, b) in enumerate(zip(pose[:n], boxes)):
        with Image.open(p_) as im:
            im = im.convert("RGB")
            if im.size != (w, h):
                im = im.resize((w, h), Image.BILINEAR)
            q_ = pd / f"{i:04d}.png"
            box_crop(im, b).save(q_)
        crops.append(q_)
    encode_guide(crops, work / "pose_head.mp4", rate)
    f0 = max(0, min(n - 1, int(pick[2])))
    ref = f"frame {f0 + 1}"
    if ref_src is not None:
        least = float((head or {}).get("head_conf", 0.3))
        rp = [p for p in (people(texts.get("23") or "") or [[]])[0] if head_of(p, least)]
        if not rp:
            raise ValueError("no one's face was found in the character's picture — give a picture where the face shows")
        best = max(rp, key=lambda p: head_of(p, least)[2])               # type: ignore[index]
        with Image.open(ref_src) as im:
            im = im.convert("RGB")
            ref_box = head_boxes([best], 1, im.width, im.height)[0]
            box_crop(im, ref_box).save(work / "ref_head.png")
        ref = "picture"
    else:
        with Image.open(frames[f0]) as im:
            box_crop(im.convert("RGB"), boxes[f0]).save(work / "ref_head.png")
    return {"schema_version": 1, "boxes": [list(b) for b in boxes], "batches": plan_batches(n), "windows": [], "base": "in", "matte": None, "ref": ref,
            "ref_box": list(ref_box) if ref_src is not None else None,                     # FB5: where the reference's head was cut (a lane's faces are cut alike)
            "w": w, "h": h, "rate": rate, "pick": list(pick), "seen": seen, "people": [len(x) for x in ppl[:n]]}


async def _finish_face_read(job: JobRecord, recipe: LayerPass, files: list[dict], paths: list[Path], sub: Submission, q: JobQueue, store: Any, f: Any) -> None:
    """D208 (PO5b): the face over everything below — the read landed: the plan written beside the stack below in the step's folder and the
    first head batch queued (Wan Animate). A failure drops the step's folder."""
    from ..fsio import atomic_write_json
    from .pipeline import face_dirs
    step = recipe.step
    assert step is not None
    summ = sub.compiled.summary or {}
    take_dir, work = face_dirs(store, f, recipe)
    try:
        texts = {str(x.get("node") or ""): x["text"] for x in files if "text" in x}
        frames = getattr(store, "frames", None) or sorted((take_dir / "in").glob("*.png"))   # K4c-2: the node's frames
        if len(frames) != f.frames:
            raise ValueError(f"the stack below has {len(frames)} frames, the final {f.frames}")
        ref_src = work / "ref_src.png" if recipe.ref_asset else None
        plan = await asyncio.to_thread(face_read_plan, texts, paths, frames, list(recipe.pick or [0, 0, 0]), work, f.rate, ref_src, recipe.head)
        plan |= {"processing": summ.get("processing") or {}}
        if recipe.preset == "lipsync" and recipe.face_lane is not None:   # FB5 (D223 b): the mouth lane's pictures are the face video — no talking head
            plan["windows"] = await asyncio.to_thread(lane_faces, recipe, q.ws.path, plan, work)
            plan["lane"] = True
        elif recipe.preset == "lipsync":                                  # PO5c (D218): the speaker's lines' windows, their audio cut
            wins = await asyncio.to_thread(lipsync_windows, recipe, q.ws.path, f.rate, f.frames, work)   # (checks the lines play over the frames)
            plan["windows"] = wins if recipe.mouth == "head" else []      # AE4d: the model's mouth — the head rendered calm, no talking head
        atomic_write_json(work / "plan.json", plan)
        job.log_tail.append(f"the person picked followed in {plan['seen']} of {f.frames} frames ({max(plan['people'] or [0])} people at most), "
                            f"the head {min(b[2] for b in plan['boxes'])}–{max(b[2] for b in plan['boxes'])} px, the face from the {plan['ref']}"
                            + (f"; {len(plan['windows'])} line window(s) to speak" if plan["windows"] else "")
                            + ("; the mouth by the lip-sync model after the head" if recipe.preset == "lipsync" and recipe.mouth == "model" else ""))
        first = (({"take_id": step.take_id, "stage": "face_video", "k": 0}, _talking_head_model(q)) if plan["windows"] and not plan.get("lane")
                 else ({"take_id": step.take_id, "stage": "head", "k": 0}, _animate_model(q)))
        await _queue_face_step(job, recipe, q, store, f, *first)
    except Exception:
        shutil.rmtree(work if recipe.frames else take_dir, ignore_errors=True)   # K4c-2: the node's folder is the node's — only the work goes
        raise


async def finish_face_below(job: JobRecord, recipe: LayerPass, q: JobQueue, store: Any, f: Any, take_dir: Path, work: Path, plan: dict, heads: list[Path]) -> None:
    """D208 (PO5b): the face over everything below, its last head batch — each rendered head pasted onto the stack below at its box (the
    colour under the head's silhouette pulled in and feathered, heads.BELOW_GROW: no matte here trims the render's shaded edge — rig 2026-11-19), the frames the step's; the step recorded as a processing layer
    above the picked point, `in/` and `work/` dropped."""
    from ..finals import ProcessingLayer
    from ..heads import BELOW_GROW, BELOW_SOFT, paste_head
    proc = plan.get("processing") or {}
    frames_mode = bool(recipe.frames)                                  # K4c-2: over a node's frames — its folder, no processing layer
    base = list(store.frames) if frames_mode else sorted((take_dir / "in").glob("*.png"))
    boxes = [tuple(int(v) for v in b) for b in plan["boxes"]]
    n = f.frames
    if len(base) != n or len(heads) < n:
        raise ValueError(f"the face's paste has {len(base)} frames below and {len(heads)} heads for {n}")
    out_dir = store.out if frames_mode else take_dir / "frames"

    def paste_all() -> None:
        shutil.rmtree(out_dir, ignore_errors=True)
        out_dir.mkdir(parents=True)
        for i in range(n):
            with Image.open(base[i]) as b_, Image.open(heads[i]) as h_:
                frame, _, _ = paste_head(np.asarray(b_.convert("RGB")), h_.convert("RGBA"), boxes[i], None, float((recipe.head or {}).get("below_grow", BELOW_GROW)),
                                         float((recipe.head or {}).get("below_soft", BELOW_SOFT)), calc=recipe.head)  # type: ignore[arg-type]   # D238
            Image.fromarray(frame).save(out_dir / f"{i:04d}.png")
        if not frames_mode:
            shutil.rmtree(take_dir / "in", ignore_errors=True)
        shutil.rmtree(work, ignore_errors=True)
    await asyncio.to_thread(paste_all)
    if frames_mode:
        job.result["frames"] = [(out_dir / f"{i:04d}.png").relative_to(q.ws.path).as_posix() for i in range(n)]
        job.result["size"] = [f.size["w"], f.size["h"]]
        job.log_tail.append(f"face over {n} frames: {n} heads pasted back → {recipe.into}/")
        return
    pid = take_dir.name
    rec = ProcessingLayer(id=pid, above=recipe.layer_id, preset=recipe.preset, strength=recipe.strength, model_id=recipe.model_id, job_id=job.id, frames=n, made_at=utc_now(),
                          signature=str(proc.get("signature") or ""), below=[int(x) for x in proc.get("below") or []], pick=list(recipe.pick or []) or None,
                          ref_asset=recipe.ref_asset, speaker=recipe.speaker, mouth=recipe.mouth if recipe.preset == "lipsync" else None)   # PO5c: a Lip-sync step keeps its speaker and mouth
    f = await asyncio.to_thread(store.set_processing, f.id, rec)
    job.result["final_id"], job.result["layer_id"], job.result["processing_id"] = f.id, recipe.layer_id, pid
    job.log_tail.append(f"{'lip-sync' if recipe.preset == 'lipsync' else 'face'} over the stack from {recipe.layer_id} down: {n} heads pasted back → processing layer {pid}")
    q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})


async def _finish_face_step(job: JobRecord, recipe: LayerPass, paths: list[Path], q: JobQueue, store: Any, f: Any) -> None:
    """D118 (AE4c): one step of the face pass landed. A talking head (`face_video` k) is kept under the take's work dir and the next window
    — or the first head batch — is queued; a head batch (`head` k, RGBA: the render and its silhouette) is kept and the next batch queued,
    carrying its last frames; after the last batch the heads are stitched (finals.stitch), pasted back onto the layer's shown frames at
    their boxes under the grown, feathered mask (heads.paste_head), the layer's matte updated in the box (the composition's matte footage
    too, keeping a nearer prop's cut), and the take is recorded as the layer's source. The same origin rides every step, so the Final
    level sees one running pass. A failure anywhere drops the take's folder."""
    from ..finals import stitch
    from ..fsio import read_json
    from ..heads import CROP
    step = recipe.step
    if step is None:
        raise ValueError("the face pass runs in steps")
    from .pipeline import face_dirs
    layer = next((x for x in f.layers if x.id == recipe.layer_id), None)
    if layer is None and recipe.scope != "below":
        raise ValueError(f"the final has no layer {recipe.layer_id}")
    take_dir, work = face_dirs(store, f, recipe)                       # D208: over everything below, the step's own folder
    try:
        plan = read_json(work / "plan.json")
        if step.stage == "face_video":
            wnd = plan["windows"][step.k]
            if len(paths) < int(wnd["frames"]):
                raise ValueError(f"the talking head returned {len(paths)} frames for {wnd['frames']}")

            def keep_face() -> None:
                d = work / "face" / str(step.k)
                d.mkdir(parents=True, exist_ok=True)
                for i, src in enumerate(paths[: int(wnd["frames"])]):
                    with Image.open(src) as im:
                        im = im.convert("RGB")
                        if im.size != (CROP, CROP):
                            im = im.resize((CROP, CROP), Image.LANCZOS)
                        im.save(d / f"{i:04d}.png")
            await asyncio.to_thread(keep_face)
            job.log_tail.append(f"talking head {step.k + 1} of {len(plan['windows'])}: {wnd['frames']} frames")
            if step.k + 1 < len(plan["windows"]):
                nxt = {"take_id": step.take_id, "stage": "face_video", "k": step.k + 1}
                model = recipe.model_id
            else:
                nxt = {"take_id": step.take_id, "stage": "head", "k": 0}
                model = _animate_model(q)
        else:
            batch = plan["batches"][step.k]
            if len(paths) < int(batch["frames"]):
                raise ValueError(f"the head batch returned {len(paths)} frames for {batch['frames']}")

            def keep_head() -> None:
                d = work / "head" / str(step.k)
                d.mkdir(parents=True, exist_ok=True)
                for i, src in enumerate(paths[: int(batch["frames"])]):
                    with Image.open(src) as im:
                        im = im.convert("RGBA")
                        if im.size != (CROP, CROP):
                            im = im.resize((CROP, CROP), Image.LANCZOS)
                        im.save(d / f"{i:04d}.png")
            await asyncio.to_thread(keep_head)
            job.log_tail.append(f"head batch {step.k + 1} of {len(plan['batches'])}: {batch['frames']} frames rendered and matted")
            if step.k + 1 < len(plan["batches"]):
                nxt = {"take_id": step.take_id, "stage": "head", "k": step.k + 1}
                model = recipe.model_id
            else:
                heads = stitch([sorted((work / "head" / str(k)).glob("*.png")) for k in range(len(plan["batches"]))], f.frames)
                if recipe.preset == "lipsync" and recipe.mouth == "model":   # AE4d: the lip-sync model redraws the mouth on the rendered heads first (PO5c: below too)
                    nxt = {"take_id": step.take_id, "stage": "mouth", "k": 0}
                    model = recipe.model_id
                elif recipe.scope == "below":                             # D208 (PO5b): pasted over the stack below, a step of the Post
                    await finish_face_below(job, recipe, q, store, f, take_dir, work, plan, heads)
                    return
                else:
                    await finish_face_take(job, recipe, q, store, f, layer, take_dir, work, plan, heads, {})
                    return
        await _queue_face_step(job, recipe, q, store, f, nxt, model)
    except Exception:
        shutil.rmtree(work if recipe.frames else take_dir, ignore_errors=True)
        raise


def _clip_matte(q: JobQueue, clip_id: str, paths: list[Path]) -> Any:
    """D174: SAM 3's masks of a clip at the clip's size, one a frame, into `clips/<id>/matte/`."""
    from ..clips import ClipStore
    clips = ClipStore(q.ws)
    rec = clips.get(clip_id)
    if rec is None:
        raise ValueError(f"the clip {clip_id} is gone")
    if len(paths) != rec.frames:
        raise ValueError(f"SAM 3 returned {len(paths)} masks for {rec.frames} frames")
    d = clips.dir(rec.id) / "matte"
    d.mkdir(parents=True, exist_ok=True)
    for old in d.glob("*.png"):
        unlink(old)
    for i, src in enumerate(paths):
        with Image.open(src) as im:
            im = im.convert("L")
            if im.size != (rec.w, rec.h):
                im = im.resize((rec.w, rec.h), Image.BILINEAR)
            im.save(d / f"{i:06d}.png")
    return rec


class PanoramaFinisher:
    """D279: a panorama lands — what is kept laid back over what was painted, one Bin picture (lineage `panorama`) among the place's
    candidates, and the place's current one."""
    frees_cache = False
    free_force = False

    async def finish(self, job: JobRecord, recipe: Panorama, files: list[dict], sub: Submission, q: JobQueue) -> None:
        src = output_path(q, files[0])
        if not src.is_file():
            raise ValueError(f"missing output {src}")

        def lay() -> tuple[Path, float]:
            with Image.open(src) as im:
                got = np.asarray(im.convert("RGB"), np.float32)
            out = panorama.finished(recipe, got, sub.inputs)
            if out is not got:
                Image.fromarray(out.clip(0, 255).astype(np.uint8)).save(src, "PNG")
            return src, panorama.closes(out)
        q.progress(job, "laying the kept picture back")
        path, closes = await asyncio.to_thread(lay)
        rec = await asyncio.to_thread(q.catalogue.ingest_file, path, kind="image", move=True, job_id=job.id, batch_id=job.batch_id, suite="story", model_id=recipe.model_id, seed=job.seed,
                                      prompt_text=sub.compiled.serialized_prompt, params=sub.compiled.summary | {"recipe": recipe.model_dump(), "all_round": True, "closes": closes},
                                      timings={"wall_s": q.wall_s(), "node_s": job.node_times}, compiled_graph_hash=sub.compiled.graph_hash, variant=job.variant,
                                      parents=[recipe.asset_id] if recipe.asset_id else [], lineage_kind=panorama.LINEAGE, origin=job.origin)
        q.hub.broadcast("asset.created", rec.model_dump())
        rec = await asyncio.to_thread(q.catalogue.make_thumbs, rec)
        q.hub.broadcast("asset.updated", rec.model_dump())
        job.result["asset_ids"] = [rec.id]
        job.result["closes"] = closes
        place = (job.origin.payload or {}).get("group_id") if job.origin else None
        if isinstance(place, str) and q.groups is not None and place in q.groups.groups:
            try:
                await asyncio.to_thread(q.groups.move, [("asset", rec.id)], place)
                q.hub.broadcast("group.changed", {"ids": [place]})
            except Exception as e:  # noqa: BLE001 — a locked or deleted page: the picture stays where the Bin puts it
                job.log_tail.append(f"not placed on {place}: {e}")
        if job.origin and job.origin.surface == panorama.PANO_SURFACE:
            sky = (job.origin.payload or {}).get("step") == "sky"                             # D281: the place's sky picture, not its own
            await asyncio.to_thread(panorama.landed, q, job, **({"sky_asset_id": rec.id} if sky else {"picture_asset_id": rec.id}))


def finisher_for(recipe: AnyRecipe) -> Finisher:
    if isinstance(recipe, LayerPass):
        return LayerPassFinisher()
    if isinstance(recipe, MatteSequence):
        return MatteFinisher()
    if isinstance(recipe, Keypoints):
        return KeypointsFinisher()
    if isinstance(recipe, CountPeople):
        return CountFinisher()
    if isinstance(recipe, ReadPeople):
        return PeopleFinisher()
    if isinstance(recipe, ModelJoints):
        return JointsFinisher()
    if isinstance(recipe, ImageToSet):
        return SetFinisher()
    if isinstance(recipe, FrameSides):
        return SidesFinisher()
    if isinstance(recipe, Panorama):
        return PanoramaFinisher()
    if isinstance(recipe, ImageToMesh):
        return MeshFinisher()
    if isinstance(recipe, I2V):
        return ClipFinisher()
    if isinstance(recipe, Segment):
        return SelectionFinisher()
    if isinstance(recipe, (Inpaint, I2I, Upscale, Instruct)):
        return DocumentFinisher()
    if isinstance(recipe, TakeApart):
        return TakeApartFinisher()
    fin = AssetFinisher()
    if isinstance(recipe, StageShot) and recipe.method == "refcontrol":
        # ST3 rig (journal 2026-10-13): a second exact-pose shot with the same prompt skips the text encode (ComfyUI's cache), so the
        # 6.8 GB encoder stays resident and the LoRA-patched base 9B streams from RAM — 15.7 s/it instead of 3.3 (474 s against 108).
        # Dropping the cache after the job costs a ~10 s reload from the page cache and keeps the next shot at its measured time.
        fin.frees_cache = True
        fin.free_force = True                                           # V13: the drop is the point here, not a pressure matter
    return fin


# ---- D62 Quick Remove: no engine -------------------------------------------------------------------------------------------------
def _swap_frames(src: Path, dst: Path) -> None:
    """Review K86: the retried matte's frames over the first's, file by file with D42's retries — an rmtree-then-rename left a frame the
    viewer held open in place and the rename then failed (Windows); frames the new set lacks go, then the retry's folder."""
    from ..fsio import replace, unlink
    dst.mkdir(parents=True, exist_ok=True)
    names = set()
    for p in sorted(src.iterdir()):
        if p.is_file():
            replace(p, dst / p.name)
            names.add(p.name)
    for p in list(dst.iterdir()):
        if p.is_file() and p.name not in names:
            unlink(p, missing_ok=True)
    shutil.rmtree(src, ignore_errors=True)


async def run_cpu(job: JobRecord, recipe: AnyRecipe, q: JobQueue) -> bool:
    """The jobs that never start the engine (plan().engine is False): Quick Remove (D62) and the sequence draft render (P17)."""
    if isinstance(recipe, Render):
        return await run_render(job, recipe, q)
    if isinstance(recipe, AssembleFinal):                              # D111 (PS5e): the final's layers composited into the shot
        return await run_assemble(job, recipe, q)
    if isinstance(recipe, CompRender):                                # AE1: the composition rendered by effectcraft-cli
        return await run_comp_render(job, recipe, q)
    if isinstance(recipe, FramesOpen):                                # FB0 (D222): the stack at a layer rendered for the Frames bench
        from ..frames_bench import run_open
        return await run_open(job, recipe.session_id, q)
    if isinstance(recipe, FramesWords):                               # FB5 (E82): a line's words placed for the Frames bench's lip-sync lane
        from ..frames_bench import run_words
        return await run_words(job, recipe, q)
    if isinstance(recipe, FilmClip):                                  # D287: an imported film's stretch as a clip
        from ..film_clip import run_film_clip
        return await run_film_clip(job, recipe, q)
    if isinstance(recipe, TrainLora):                                 # LT2: ai-toolkit in its venv, the engine stopped by the queue
        from ..trainer import run_train
        return await run_train(job, recipe, q)
    if isinstance(recipe, TTS):                                       # CN2: the TTS runner in the voices venv (the cloning tier with the engine stopped)
        from ..voices import run_tts
        return await run_tts(job, recipe, q)
    if isinstance(recipe, LayerPass):                                 # AE4d: the face pass's mouth step — the lip-sync model in its venv, the engine stopped
        from ..lipsync import run_mouth
        return await run_mouth(job, recipe, q)
    if isinstance(recipe, EnhanceWords):                              # D201: its own engine on the plain path, loom2's engine stopped by the queue
        from ..enhance import run_enhance
        return await run_enhance(job, recipe, q)
    if isinstance(recipe, Inpaint):
        return await run_quick_remove(job, recipe, q)
    raise ValueError(f"no CPU path for recipe kind {recipe.kind!r}")


async def run_assemble(job: JobRecord, recipe: AssembleFinal, q: JobQueue) -> bool:
    """D111 (PS5e): the final's layers composited frame by frame (final_assembly.py), the frames a clip (master, proxy, asset with lineage
    to the layers' sources); conformed to 24 fps by the local RIFE at F16 when it is there (D27); a take on the Story shot it was made for."""
    from ..final_assembly import assemble_frames, conform_24
    from ..finals import FinalStore
    store, clips = FinalStore(q.ws), ClipStore(q.ws)
    f = await asyncio.to_thread(store.get, recipe.final_id)
    if f is None:
        raise ValueError(f"the final {recipe.final_id} is not in the project")
    tmp = q.ws.temp_dir / f"assemble-{job.id}"
    shutil.rmtree(tmp, ignore_errors=True)

    def progress(done: int, total: int) -> None:
        job.progress = done / total
        job.progress_text = f"compositing {done}/{total}"
    stats = await asyncio.to_thread(assemble_frames, store, f, tmp / "f16", progress, store.folder(f.id) / "comp",   # AE1: + the composition's footage
                                    lambda: job.id in q._cancel_requested)                                           # review K89: a cancel every frame
    q.check_cancel(job)
    paths = sorted((tmp / "f16").glob("*.png"))
    fps = f.rate
    target = out_rate(q.ws, f)                                                                      # RS6e: the shot's rate (24 unless the scene or the Output says)
    kw = {} if (f.rate, target) == (16, 24) else {"rate_in": f.rate, "rate_out": target}
    conformed = await asyncio.to_thread(conform_24, tmp / "f16", tmp / "f24", f.frames, lambda: job.id in q._cancel_requested, **kw) if target != f.rate else None
    q.check_cancel(job)                                                                                 # V35: RIFE killed on a cancel
    if conformed:
        paths, fps = conformed, target
        stats["conform"] = f"RIFE v4.6 from {f.rate} to {target} fps (D27; RS6e: the shot's rate)"
    job.log_tail.append(f"assembly: {stats['frames']} frames in {stats['seconds']} s; offsets {stats['offsets_px']}; " + (f"conformed to {len(paths)} at {target} fps" if conformed else f"at {fps} fps"))
    q.progress(job, "writing the master")
    parents = [x.still_asset_id for x in f.layers if x.still_asset_id] + [x.reference_asset_id for x in f.layers if x.reference_asset_id]
    await q.irreversible(job)                        # review K24 (C8): the clip lands once — a crash from here never makes a second one
    rec = await asyncio.to_thread(clips.create, paths, job_id=job.id, batch_id=job.batch_id, model_id="final", preset="draft", prompt=f.name, seed=job.seed, fps=fps,
                                  start_asset_id=parents[0] if parents else "", beats=[], params={"recipe": recipe.model_dump(), "final_id": f.id, "assembly": stats},
                                  timings={"assemble_s": stats["seconds"]})
    q.progress(job, "encoding the proxy")
    rec = await asyncio.to_thread(clips.encode_proxy, rec)
    asset = await asyncio.to_thread(q.catalogue.ingest_file, q.ws.path / rec.proxy_path, kind="video", in_place=True, job_id=job.id, batch_id=job.batch_id,
                                    suite="stage", model_id="final", seed=job.seed, prompt_text=f.name,
                                    params={"clip_id": rec.id, "final_id": f.id, "recipe": recipe.model_dump(), "assembly": stats},
                                    timings={"wall_s": q.wall_s()}, parents=parents, lineage_kind="final", frames=rec.frames, w=rec.w, h=rec.h,
                                    variant=job.variant, origin=job.origin)
    asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, clips.frame_path(rec.id, 0))
    rec.asset_id = asset.id
    clips.save(rec)
    shutil.rmtree(tmp, ignore_errors=True)
    f = await asyncio.to_thread(store.set_result, f.id, rec.id, stats)
    q.hub.broadcast("asset.created", asset.model_dump())
    job.result["asset_ids"] = [asset.id]
    job.result["clip_id"] = rec.id
    q.hub.broadcast("clip.ready", {"clip_id": rec.id, "asset_id": asset.id, "job_id": job.id, "frames": rec.frames, "fps": rec.fps, "w": rec.w, "h": rec.h,
                                   "origin": job.origin.model_dump() if job.origin else None})
    q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    await asyncio.to_thread(_final_take, q, f, rec.id, False, _run(job, recipe, q))      # a draft composite: a take, never the clip by itself
    return True


async def run_comp_render(job: JobRecord, recipe: CompRender, q: JobQueue) -> bool:
    """AE1 (proto01_animate 20 §2, D114): the finished shot — the final's composition rendered by the pinned `effectcraft-cli render`
    (Best, Full, a PNG sequence, on the CPU: a render never takes the GPU beside a job, D97 / D113) into a clip (master, proxy, asset with
    lineage to the assembly's clip), conformed to 24 fps by the local RIFE at F16 (D27); it becomes the final's clip (the final's record
    does not move, so the composition stays fresh) and a take on the Story shot the final was made for."""
    from ..compositions import CompositionStore
    from ..effectcraft import render_argv
    from ..final_assembly import conform_24, conform_24_alpha, mix_audio, write_prores
    from ..finals import FinalStore
    from ..fsio import utc_now
    from ..trainer import _kill, killed_on_cancel
    from .supervisor import _assign_to_job
    store, clips, cs = FinalStore(q.ws), ClipStore(q.ws), CompositionStore(q.ws)
    f = await asyncio.to_thread(store.get, recipe.final_id)
    if f is None:
        raise ValueError(f"the final {recipe.final_id} is not in the project")
    c = await asyncio.to_thread(cs.get, f)
    if c is None:
        raise ValueError(f"the final {f.id} has no composition yet (make it first)")
    stale = [pid for pid, v in (c.processing_stale or {}).items() if v]
    if stale:                                                          # AE4e: the UI asked before; the log says what the shot carries
        job.log_tail.append(f"{len(stale)} processing layer(s) stale ({', '.join(stale)}): rendered as they are — a layer below changed since")
    tmp = q.ws.temp_dir / f"comp-render-{job.id}"
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "f16").mkdir(parents=True)
    rs = recipe.settings                                               # AE5: the final's render settings, as the route copied them
    argv = render_argv(q.app.settings.effectcraft, cs.ecproj(f.id), c.comp, tmp / "f16" / "f_[####].png", rs)
    env = {**os.environ, "RAYON_NUM_THREADS": str(q.app.settings.effectcraft.threads), "WGPU_BACKEND": "vulkan"}
    log_path = q.app.logs_dir / f"comp-render-{job.id}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    with log_path.open("ab") as lf:
        lf.write(f"==== launch {utc_now()} job {job.id} {' '.join(argv)}\n".encode("utf-8"))
        lf.flush()
        proc = subprocess.Popen(argv, stdout=lf, stderr=subprocess.STDOUT, env=env)
        _assign_to_job(proc)
    job.log_tail.append(f"effectcraft-cli render pid {proc.pid}")
    q.progress(job, "rendering the composition")
    async with killed_on_cancel(proc):                   # K3: the process goes with a cancelled task
        while proc.poll() is None:
            await asyncio.sleep(0.5)
            done = len(list((tmp / "f16").glob("*.png")))
            job.progress = min(1.0, done / max(1, f.frames))
            job.progress_text = f"rendering {done}/{f.frames}"
            if job.id in q._cancel_requested:
                _kill(proc.pid)
                await asyncio.to_thread(proc.wait)
                q.check_cancel(job)
    if proc.returncode != 0:
        tail = log_path.read_text(encoding="utf-8", errors="replace").strip()[-400:]
        raise ValueError(f"effectcraft-cli render failed ({proc.returncode}): {tail}")
    paths = sorted((tmp / "f16").glob("*.png"))
    if len(paths) != f.frames:
        raise ValueError(f"the render wrote {len(paths)} frames, the final has {f.frames}")
    render_s = round(time.time() - t0, 1)
    fps = f.rate
    for stray in (x for x in (tmp / "f16").iterdir() if x.suffix.lower() != ".png"):   # a render log or the like: RIFE reads every file in the folder
        unlink(stray)
    conform = conform_24_alpha if rs.alpha else conform_24
    target = out_rate(q.ws, f)                                                                      # RS6e: the shot's rate, else the Output's
    kw = {} if (f.rate, target) == (16, 24) else {"rate_in": f.rate, "rate_out": target}
    conformed = await asyncio.to_thread(conform, tmp / "f16", tmp / "f24", f.frames, lambda: job.id in q._cancel_requested, **kw) if target != f.rate else None
    q.check_cancel(job)                                                                                 # V35: RIFE killed on a cancel
    if conformed:
        paths, fps = conformed, target
    job.log_tail.append(f"composition rendered: {f.frames} frames in {render_s} s (revision {c.revision}; {rs.quality}, {rs.resolution}, "
                        f"{rs.depth}-bit{', alpha' if rs.alpha else ''}{', no motion blur' if rs.motion_blur == 'off' else ''}"
                        f"{', no frame blending' if rs.frame_blending == 'off' else ''})" + (f"; conformed to {len(paths)} at {target} fps" if conformed else ""))
    q.progress(job, "writing the master")
    await q.irreversible(job)                        # review K24 (C8): the clip and set_render land once
    previous = await asyncio.to_thread(clips.get, f.clip_id) if f.clip_id else None
    parents = [previous.asset_id] if previous and previous.asset_id else []
    stats = {"frames": f.frames, "render_s": render_s, "composition_revision": c.revision, "effectcraft": c.effectcraft, "conform": "RIFE v4.6 to 24 fps (D27)" if conformed else None,
             "settings": rs.model_dump()}
    rec = await asyncio.to_thread(clips.create, paths, job_id=job.id, batch_id=job.batch_id, model_id="composition", preset="best", prompt=f.name, seed=job.seed, fps=fps,
                                  start_asset_id=parents[0] if parents else "", beats=[], params={"recipe": recipe.model_dump(), "final_id": f.id, "render": stats},
                                  timings={"render_s": render_s})
    q.progress(job, "encoding the proxy")
    timing = await asyncio.to_thread(cs.audio_timing, f, c)                                             # D118 (AE4b): the lines ride the proxy
    mix = await asyncio.to_thread(mix_audio, timing, f.frames / float(f.rate or 16), tmp / "mix.wav") if timing else None
    rec = await asyncio.to_thread(clips.encode_proxy, rec, audio=mix)
    if mix is not None:
        rec.audio_asset_id = timing[0]["asset_id"]
        job.log_tail.append(f"{len(timing)} line{'s' if len(timing) != 1 else ''} mixed into the proxy")
    asset = await asyncio.to_thread(q.catalogue.ingest_file, q.ws.path / rec.proxy_path, kind="video", in_place=True, job_id=job.id, batch_id=job.batch_id,
                                    suite="stage", model_id="composition", seed=job.seed, prompt_text=f.name,
                                    params={"clip_id": rec.id, "final_id": f.id, "recipe": recipe.model_dump(), "render": stats},
                                    timings={"wall_s": q.wall_s()}, parents=parents, lineage_kind="render", frames=rec.frames, w=rec.w, h=rec.h,
                                    variant=job.variant, origin=job.origin)
    asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, clips.frame_path(rec.id, 0))
    rec.asset_id = asset.id
    clips.save(rec)
    if rs.prores:                                                      # AE5: the ProRes 4444 beside the master, from its frames
        q.progress(job, "writing the ProRes 4444")
        pr = await asyncio.to_thread(write_prores, [clips.frame_path(rec.id, i) for i in range(rec.frames)], clips.dir(rec.id) / "master_4444.mov", float(rec.fps), rs.alpha)
        job.result["prores"] = str(pr["path"].relative_to(q.ws.path)).replace("\\", "/")
        job.log_tail.append(f"ProRes 4444 beside the master: {pr['frames']} frames, {pr['bytes'] // 1024} KiB{' with its alpha' if rs.alpha else ''}")
    shutil.rmtree(tmp, ignore_errors=True)
    await asyncio.to_thread(cs.set_render, f.id, rec.id, c.revision, job.id)
    f = await asyncio.to_thread(store.set_clip, f.id, rec.id)
    q.hub.broadcast("asset.created", asset.model_dump())
    job.result["asset_ids"] = [asset.id]
    job.result["clip_id"] = rec.id
    q.hub.broadcast("clip.ready", {"clip_id": rec.id, "asset_id": asset.id, "job_id": job.id, "frames": rec.frames, "fps": rec.fps, "w": rec.w, "h": rec.h,
                                   "origin": job.origin.model_dump() if job.origin else None})
    q.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    await asyncio.to_thread(_final_take, q, f, rec.id, True if f.from_clip else None, _run(job, recipe, q))   # the finished shot: it fills an empty clip slot; RS6a: a take's composition replaces the take it was made from
    return True


async def run_render(job: JobRecord, recipe: Render, q: JobQueue) -> bool:
    """P17 (D83): the sequence as a Catalogue clip — every lane tick read from the clips' PNG masters (exact, not the proxies), two
    frames blended through a dissolve, frames mapped by nearest frame where a clip's rate differs from the lane's (D27: no conform
    here), at the first clip's size and the lane's fps; then the clip pipeline as for an i2v job (master, proxy, asset, lineage to
    every source clip's asset, `clip.ready`)."""
    if recipe.conform:
        return await run_conform(job, recipe, q)
    if recipe.movie:
        return await run_movie(job, recipe, q)
    store, clips = TimelineStore(q.ws), ClipStore(q.ws)
    tl = await asyncio.to_thread(store.get, recipe.timeline_id)
    if tl is None:
        raise ValueError(f"sequence {recipe.timeline_id} is not in the project")
    recs = {c.id: c for c in await asyncio.to_thread(clips.list)}
    missing = [c.clip_id for c in tl.clips if c.clip_id not in recs]
    if missing:
        raise ValueError(f"clips missing from the project: {', '.join(missing)}")
    fc = getattr(q, "filmcraft", None)
    if tl.file and fc is not None and fc.available():                # CE2 (30 §12): a FilmCraft cut's draft is its own export, to PNG
        paths, t0 = await _draft_frames_filmcraft(job, q, tl)
        return await _draft_clip(job, recipe, q, tl, recs, paths, t0)
    total = duration(tl)
    if total <= 0:
        raise ValueError("the sequence is empty")
    s = starts(tl)
    first = recs[tl.clips[0].clip_id]
    w, h = first.w, first.h
    tmp = q.ws.temp_dir / f"render-{job.id}"
    tmp.mkdir(parents=True, exist_ok=True)
    cache: dict[tuple[str, int], np.ndarray] = {}

    def frame(k: int, local: int) -> np.ndarray:
        rec = recs[tl.clips[k].clip_id]
        key = (rec.id, local)
        arr = cache.get(key)
        if arr is None:
            with Image.open(clips.frame_path(rec.id, local)) as im:
                im = im.convert("RGB")
                if im.size != (w, h):
                    im = im.resize((w, h), Image.LANCZOS)
                arr = np.asarray(im, dtype=np.float32)
            if len(cache) > 8:
                cache.pop(next(iter(cache)))
            cache[key] = arr
        return arr

    def chunk(f0: int, f1: int) -> list[Path]:
        out: list[Path] = []
        for f in range(f0, f1):
            what = at(tl, f, s)
            assert what is not None
            (ka, la), b, mix = what
            img = frame(ka, la)
            if b is not None:
                img = img * (1.0 - mix) + frame(b[0], b[1]) * mix
            p = tmp / f"{f:06d}.png"
            Image.fromarray(np.clip(img + 0.5, 0, 255).astype(np.uint8)).save(p)
            out.append(p)
        return out

    paths: list[Path] = []
    t0 = time.time()
    step = max(1, tl.fps)
    for f0 in range(0, total, step):
        q.check_cancel(job)
        q.progress(job, f"rendering {f0}/{total}")
        job.progress = f0 / total
        paths += await asyncio.to_thread(chunk, f0, min(total, f0 + step))
    q.check_cancel(job)
    job.log_tail.append(f"render: {total} frames at {w}×{h} @ {tl.fps} fps in {time.time() - t0:.1f} s (CPU)")
    return await _draft_clip(job, recipe, q, tl, recs, paths, t0)


async def _draft_clip(job: JobRecord, recipe: Render, q: JobQueue, tl: Any, recs: dict, paths: list[Path], t0: float) -> bool:
    """The draft's frames as a clip (master, proxy, asset with lineage to every source clip, `clip.ready`) — P17's tail, shared with CE2's
    FilmCraft draft."""
    clips = ClipStore(q.ws)
    q.progress(job, "writing the master")
    sources = [recs[c.clip_id] for c in tl.clips]
    parents = list(dict.fromkeys(r.asset_id for r in sources if r.asset_id))
    await q.irreversible(job)                        # review K24 (C8): the draft's clip lands once
    rec = await asyncio.to_thread(clips.create, paths, job_id=job.id, batch_id=job.batch_id, model_id="sequence", preset="draft", prompt=tl.name,
                                  seed=job.seed, fps=tl.fps, start_asset_id=parents[0] if parents else "", beats=[],
                                  params={"recipe": recipe.model_dump(), "timeline": {"id": tl.id, "name": tl.name, "revision": tl.revision, "clips": [c.model_dump(by_alias=True) for c in tl.clips], "overlaps": tl.overlaps}},
                                  timings={"render_s": round(time.time() - t0, 1)})
    q.progress(job, "encoding the proxy")
    rec = await asyncio.to_thread(clips.encode_proxy, rec)
    asset = await asyncio.to_thread(q.catalogue.ingest_file, q.ws.path / rec.proxy_path, kind="video", in_place=True, job_id=job.id, batch_id=job.batch_id,
                                    suite="animate", model_id="sequence", seed=job.seed, prompt_text=tl.name,
                                    params={"clip_id": rec.id, "preset": "draft", "recipe": recipe.model_dump(), "timeline_id": tl.id, "revision": tl.revision},
                                    timings={"wall_s": q.wall_s()}, parents=parents, lineage_kind="render", frames=rec.frames, w=rec.w, h=rec.h,
                                    variant=job.variant, origin=job.origin)
    asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, clips.frame_path(rec.id, 0))
    rec.asset_id = asset.id
    rec.timings["wall_s"] = q.wall_s()
    clips.save(rec)
    q.hub.broadcast("asset.created", asset.model_dump())
    job.result["asset_ids"] = [asset.id]
    job.result["clip_id"] = rec.id
    job.log_tail.append(f"clip {rec.id}: {rec.frames} frames @ {rec.fps} fps, {rec.w}×{rec.h}, proxy {rec.proxy_bytes / 2**20:.1f} MiB")
    q.hub.broadcast("clip.ready", {"clip_id": rec.id, "asset_id": asset.id, "job_id": job.id, "frames": rec.frames, "fps": rec.fps, "w": rec.w, "h": rec.h,
                                   "origin": job.origin.model_dump() if job.origin else None})
    return True


async def _draft_frames_filmcraft(job: JobRecord, q: JobQueue, tl: Any) -> tuple[list[Path], float]:
    """CE2: a FilmCraft cut's draft frames — `filmcraft-cli run` exports the saved project as a PNG sequence at draft size (the longer
    side 960) in a process of its own (software decoding, D97), cancellable."""
    import re

    from ..filmcraft import export_argv, export_script
    from ..fsio import utc_now
    from ..trainer import _kill, killed_on_cancel
    from .supervisor import _assign_to_job
    project = TimelineStore(q.ws).export_dir(tl.id) / tl.file
    tmp = q.ws.temp_dir / f"render-{job.id}"
    shutil.rmtree(tmp, ignore_errors=True)
    (tmp / "png").mkdir(parents=True)
    script = tmp / "export.jsonl"
    script.write_text(export_script(tmp / "png" / "frame.png", "png", tl.fps, scale=round(min(1.0, 960 / max(tl.w, tl.h)), 4)), encoding="utf-8")
    argv = export_argv(q.app.settings.filmcraft, q.app, project, script)
    log_path = q.app.logs_dir / f"render-{job.id}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    with log_path.open("ab") as lf:
        lf.write(f"==== launch {utc_now()} job {job.id} {' '.join(argv)}\n".encode("utf-8"))
        lf.flush()
        proc = subprocess.Popen(argv, stdout=lf, stderr=subprocess.STDOUT, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        _assign_to_job(proc)
    q.progress(job, "rendering the draft (FilmCraft)")
    async with killed_on_cancel(proc):                   # K3: the process goes with a cancelled task
        while proc.poll() is None:
            await asyncio.sleep(0.3)
            if job.id in q._cancel_requested:
                _kill(proc.pid)
                await asyncio.to_thread(proc.wait)
                q.check_cancel(job)
    paths = sorted((tmp / "png").glob("*.png"), key=lambda x: int(re.sub(r"\D", "", x.stem) or 0))
    if proc.returncode != 0 or not paths:
        tail = log_path.read_text(encoding="utf-8", errors="replace").strip()[-400:]
        raise ValueError(f"filmcraft-cli draft export failed ({proc.returncode}): {tail}")
    job.log_tail.append(f"render (FilmCraft): {len(paths)} frames @ {tl.fps} fps in {time.time() - t0:.1f} s (CPU)")
    return paths, t0


MOVIE_SR = 48_000


def _movie_audio(tl: Any, cues_of: Any, total: int) -> tuple[np.ndarray, int]:
    """RC3: the voice lane as one mono track at 48 kHz — each lane clip's spoken lines (`cues_of(clip)`: {path, duration_s} or None per line)
    where the exports place them (`line_spans`: laid evenly across the clip), resampled and summed, clipped to ±1. Returns the samples and
    the number of lines placed."""
    import soundfile as sf
    from ..timelines import line_spans, ticks
    out = np.zeros(int(round(total / tl.fps * MOVIE_SR)), dtype=np.float32)
    s = starts(tl)
    placed = 0
    for i, c in enumerate(tl.clips):
        cues = cues_of(c) or []
        for (a0, _), cue in zip(line_spans(ticks(tl, c), len(cues)), cues):
            if not cue or not cue.get("path"):
                continue
            data, sr = sf.read(cue["path"], dtype="float32", always_2d=True)
            mono = data.mean(axis=1)
            if sr != MOVIE_SR and len(mono) > 1:
                n = int(round(len(mono) * MOVIE_SR / sr))
                mono = np.interp(np.linspace(0, len(mono) - 1, n), np.arange(len(mono)), mono).astype(np.float32)
            at0 = int(round((s[i] + a0) / tl.fps * MOVIE_SR))
            if at0 >= len(out):
                continue
            seg = mono[: len(out) - at0]
            out[at0:at0 + len(seg)] += seg
            placed += 1
    return np.clip(out, -1.0, 1.0), placed


async def run_movie(job: JobRecord, recipe: Render, q: JobQueue) -> bool:
    """RC3 (D96, proto01_animate 29): the cut as a movie — every lane tick from the clips' PNG masters, a 16 fps clip on a 24 fps lane
    conformed by RIFE v4.6 (D27, D102) when the local tool is there (else the nearest frame, as the draft), each frame fitted into the cut's
    w × h (the project format; letterboxed, Lanczos), dissolves blended; the spoken lines mixed into one track where the exports place them;
    H.264 + AAC in one MP4 in the cut's folder (`timelines/<id>/<cut>/<cut>.mp4`, beside the Resolve export) and a Catalogue video with
    lineage to every clip. A CPU job (RIFE runs on its own, one job at a time, D97)."""
    from fractions import Fraction

    import av

    from ..final_assembly import conform_24, rife_binary
    from ..fsio import slugify
    from ..timelines import story_lookup
    store, clips = TimelineStore(q.ws), ClipStore(q.ws)
    tl = await asyncio.to_thread(store.get, recipe.timeline_id)
    if tl is None:
        raise ValueError(f"sequence {recipe.timeline_id} is not in the project")
    recs = {c.id: c for c in await asyncio.to_thread(clips.list)}
    missing = [c.clip_id for c in tl.clips if c.clip_id not in recs]
    if missing:
        raise ValueError(f"clips missing from the project: {', '.join(missing)}")
    fc = getattr(q, "filmcraft", None)
    if tl.file and fc is not None and fc.available():                  # CE1 (D126 #5): the cut is a FilmCraft project — its own export
        return await run_movie_filmcraft(job, recipe, q, tl, recs)     # (review K90: before the lane's length — placed media only renders)
    total = duration(tl)
    if total <= 0:
        raise ValueError("the sequence is empty")
    s = starts(tl)
    W, H = tl.w - tl.w % 2, tl.h - tl.h % 2
    tmp = q.ws.temp_dir / f"movie-{job.id}"
    tmp.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    # the conform: each 16 fps clip on a 24 fps lane, once (the RIFE frames cached for the whole render)
    conformed: dict[str, list[Path]] = {}
    if tl.fps == 24 and rife_binary() is not None:
        for cid in dict.fromkeys(c.clip_id for c in tl.clips):
            rec = recs[cid]
            if rec.fps == 16:
                q.progress(job, f"conforming {cid} to 24 fps (RIFE)")
                got = await asyncio.to_thread(conform_24, clips.frame_path(cid, 0).parent, tmp / "conform" / cid, rec.frames, lambda: job.id in q._cancel_requested)
                q.check_cancel(job)                                                                     # V35: RIFE killed on a cancel
                if got:
                    conformed[cid] = got
    job.log_tail.append(f"movie: {len(conformed)} clip(s) conformed to 24 fps by RIFE" if conformed else "movie: no RIFE conform (the nearest frame where a clip's rate differs)")
    cache: dict[tuple[str, int], np.ndarray] = {}

    def picture(k: int, f: int, local: int) -> np.ndarray:
        c = tl.clips[k]
        conf = conformed.get(c.clip_id)
        if conf is not None:                                                     # the conformed sequence at the lane's rate
            i = min(len(conf) - 1, round(c.in_ * 24 / 16) + (f - s[k]))
            path, key = conf[i], (c.clip_id + ":24", i)
        else:
            path, key = clips.frame_path(c.clip_id, local), (c.clip_id, local)
        arr = cache.get(key)
        if arr is None:
            with Image.open(path) as im:
                im = im.convert("RGB")
                scale = min(W / im.width, H / im.height)
                fw, fh = max(1, round(im.width * scale)), max(1, round(im.height * scale))
                canvas = Image.new("RGB", (W, H), (0, 0, 0))
                canvas.paste(im.resize((fw, fh), Image.LANCZOS), ((W - fw) // 2, (H - fh) // 2))
                arr = np.asarray(canvas, dtype=np.float32)
            if len(cache) > 8:
                cache.pop(next(iter(cache)))
            cache[key] = arr
        return arr

    def frame_at(f: int) -> np.ndarray:
        what = at(tl, f, s)
        assert what is not None
        (ka, la), b, mix = what
        img = picture(ka, f, la)
        if b is not None:
            img = img * (1.0 - mix) + picture(b[0], f, b[1]) * mix
        return np.ascontiguousarray(np.clip(img + 0.5, 0, 255).astype(np.uint8))

    _, _, cues_of = await asyncio.to_thread(story_lookup, q.ws, q.catalogue)
    audio, placed = await asyncio.to_thread(_movie_audio, tl, cues_of, total)
    folder = store.export_dir(tl.id) / slugify(tl.name, "sequence")
    folder.mkdir(parents=True, exist_ok=True)
    out, part = folder / f"{slugify(tl.name, 'sequence')}.mp4", tmp / "movie.tmp.mp4"
    first_png = tmp / "first.png"

    def encode() -> None:
        with av.open(str(part), "w", format="mp4", options={"movflags": "+faststart"}) as container:
            vs = container.add_stream("libx264", rate=tl.fps)
            vs.width, vs.height, vs.pix_fmt = W, H, "yuv420p"
            vs.options = {"crf": "18", "preset": "medium"}
            colours = name_colours(vs, H)                                 # D287: an HD movie names its colours as players read them
            ast = None
            if placed:
                ast = container.add_stream("aac", rate=MOVIE_SR)
                ast.layout = "mono"
            for f in range(total):
                if f % max(1, tl.fps) == 0:
                    q.check_cancel(job)
                    job.progress = f / total
                    q.progress(job, f"rendering {f}/{total}")
                arr = frame_at(f)
                if f == 0:
                    Image.fromarray(arr).save(first_png)
                for pkt in vs.encode(av.VideoFrame.from_ndarray(arr, format="rgb24").reformat(format="yuv420p", **colours)):
                    container.mux(pkt)
            for pkt in vs.encode():
                container.mux(pkt)
            if ast is not None:
                for i in range(0, len(audio), 1024):
                    af = av.AudioFrame.from_ndarray(np.ascontiguousarray(audio[i:i + 1024].reshape(1, -1)), format="fltp", layout="mono")
                    af.sample_rate, af.pts, af.time_base = MOVIE_SR, i, Fraction(1, MOVIE_SR)
                    for pkt in ast.encode(af):
                        container.mux(pkt)
                for pkt in ast.encode():
                    container.mux(pkt)
        part.replace(out)
    await asyncio.to_thread(encode)
    q.check_cancel(job)
    secs = round(time.time() - t0, 1)
    job.log_tail.append(f"movie: {total} frames at {W}×{H} @ {tl.fps} fps, {placed} spoken line(s), in {secs} s → {out.relative_to(q.ws.path).as_posix()}")
    parents = list(dict.fromkeys(recs[c.clip_id].asset_id for c in tl.clips if recs[c.clip_id].asset_id))
    await q.irreversible(job)                        # review K24 (C8): the movie's asset lands once (the file itself is rewritten in place)
    asset = await asyncio.to_thread(q.catalogue.ingest_file, out, kind="video", move=False, job_id=job.id, batch_id=job.batch_id, suite="animate", model_id="movie",
                                    seed=job.seed, prompt_text=tl.name, params={"recipe": recipe.model_dump(), "timeline_id": tl.id, "revision": tl.revision, "movie": True,
                                                                                 "conformed": sorted(conformed), "lines": placed},
                                    timings={"wall_s": q.wall_s(), "render_s": secs}, parents=parents, lineage_kind="render", frames=total, w=W, h=H,
                                    variant=job.variant, origin=job.origin)
    asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, first_png)
    q.hub.broadcast("asset.created", asset.model_dump())
    job.result["asset_ids"] = [asset.id]
    job.result["path"] = out.relative_to(q.ws.path).as_posix()
    job.result["lines"] = placed
    job.result["revision"] = tl.revision
    job.result["file"] = str(out)                                                  # the absolute path, for Reveal the movie
    shutil.rmtree(tmp, ignore_errors=True)
    return True


def _cut_moved(q: JobQueue, tl_id: str) -> Any:
    """U7c (06 §3): a job changed the cut's project — its revision moves on and the clients hear it (before, the live cut changed under
    them without either)."""
    t2 = TimelineStore(q.ws).touch(tl_id)
    q.hub.broadcast("timeline.updated", {"id": t2.id, "revision": t2.revision})
    return t2


async def _conform_cut(job: JobRecord, q: JobQueue, tl: Any, recs: dict, cuts: Any) -> list[str]:
    """U7c (05 §1 fix 2): each 16 fps take on a 24 fps FilmCraft cut conformed once by RIFE v4.6 (D27; FilmCraft repeats frames), cached
    beside its master (`clips/<id>/conform24/`), and swapped in for its proxy as one undoable change of the cut (`Cuts.conform`)."""
    from ..cuts import read
    from ..final_assembly import conform_24, rife_binary
    if tl.fps != 24 or rife_binary() is None:
        return []
    clips = ClipStore(q.ws)
    doc = await asyncio.to_thread(read, TimelineStore(q.ws).export_dir(tl.id) / tl.file)
    ready: dict[str, list[Path]] = {}
    for cid in sorted({cid for cid, _, _ in cuts.to_conform(doc) if cid in recs}):
        rec, dst = recs[cid], q.ws.path / "clips" / cid / "conform24"
        got = sorted(dst.glob("*.png"))
        if len(got) != round((rec.frames - 1) * 24 / 16) + 1:
            q.progress(job, f"conforming {cid} to 24 fps (RIFE)")
            got = await asyncio.to_thread(conform_24, clips.frame_path(cid, 0).parent, dst, rec.frames, lambda: job.id in q._cancel_requested) or []
            q.check_cancel(job)                                                                         # V35: RIFE killed on a cancel
        if got:
            ready[cid] = got
    done = await asyncio.to_thread(cuts.conform, tl, ready) if ready else []
    if done:
        await asyncio.to_thread(_cut_moved, q, tl.id)
    return done


async def run_conform(job: JobRecord, recipe: Render, q: JobQueue) -> bool:
    """U7c (05 §1 fix 2): a FilmCraft cut's 16 fps takes conformed to its 24 fps by RIFE as they land (*Assemble* queues it), one undoable
    change — before, only the movie conformed them. A CPU job (RIFE on its own, one job at a time, D97)."""
    from ..cuts import Cuts
    from ..timelines import story_lookup
    tl = await asyncio.to_thread(TimelineStore(q.ws).get, recipe.timeline_id)
    if tl is None:
        raise ValueError(f"sequence {recipe.timeline_id} is not in the project")
    fc = getattr(q, "filmcraft", None)
    if not tl.file or fc is None or not fc.available():
        raise ValueError("the conform needs a FilmCraft cut and FilmCraft built (scripts/build_filmcraft.py)")
    recs = {c.id: c for c in await asyncio.to_thread(ClipStore(q.ws).list)}
    name_of, _, audio_of = await asyncio.to_thread(story_lookup, q.ws, q.catalogue)
    done = await _conform_cut(job, q, tl, recs, Cuts(q.ws, fc, audio_of, name_of, host=getattr(q, "vsthost", None)))
    job.result["timeline_id"] = tl.id
    job.result["conformed"] = done
    job.log_tail.append(f"conform: {len(done)} take(s) conformed to 24 fps by RIFE and swapped in (one undo step)" if done
                        else "conform: nothing to conform (no 16 fps take on the cut, or no RIFE)")
    return True


async def run_movie_filmcraft(job: JobRecord, recipe: Render, q: JobQueue, tl: Any, recs: dict) -> bool:
    """CE1 (proto01_animate 30 §10, D126 #5): the movie of a cut whose file is a FilmCraft project — FilmCraft's own export, run by loom2.
    First each 16 fps take on a 24 fps cut is conformed once by RIFE v4.6 (D27; FilmCraft repeats frames), cached beside its master
    (`clips/<id>/conform24/`), and swapped into the project for its proxy as one undoable change (`_conform_cut`, U7c: before, the live
    cut changed without an undo step or a revision bump);
    then `filmcraft-cli run` exports the saved project in a process of its own (software decoding, D97) to H.264 + AAC; the file goes to the
    cut's folder and a copy to the Catalogue with lineage to every clip, as RC3's movie."""
    from ..cuts import lines as cut_lines
    from ..cuts import read
    from ..filmcraft import export_argv, export_script
    from ..fsio import slugify, utc_now
    from ..trainer import _kill, killed_on_cancel
    from .supervisor import _assign_to_job
    from ..cuts import Cuts
    from ..timelines import story_lookup
    fc, store = q.filmcraft, TimelineStore(q.ws)
    project = store.export_dir(tl.id) / tl.file
    t0 = time.time()
    name_of, _, audio_of = await asyncio.to_thread(story_lookup, q.ws, q.catalogue)
    cuts = Cuts(q.ws, fc, audio_of, name_of, host=getattr(q, "vsthost", None))
    synced = await asyncio.to_thread(cuts.sync_lines, tl)                              # a line voiced since the cut was made is in the movie
    if synced:
        job.log_tail.append(f"movie (FilmCraft): {synced} spoken line(s) brought onto A1")
        await asyncio.to_thread(_cut_moved, q, tl.id)                                    # U7c: the clients hear the cut moved
    printed = await asyncio.to_thread(cuts.sync_prints, tl)                            # AU4 (D127): a track with effects is heard through its print
    if printed:
        job.log_tail.append(f"movie (FilmCraft): {printed} track(s) printed through their effects")
    conformed = await _conform_cut(job, q, tl, recs, cuts)                              # U7c: one undoable change, the revision moved on
    if conformed or synced:
        tl = await asyncio.to_thread(store.get, tl.id) or tl                              # the movie is made from the cut as it stands now
    job.log_tail.append(f"movie (FilmCraft): {len(conformed)} take(s) conformed to 24 fps by RIFE and swapped in" if conformed
                        else "movie (FilmCraft): nothing to conform (no 16 fps proxy on the cut, or no RIFE)")
    tmp = q.ws.temp_dir / f"movie-{job.id}"
    shutil.rmtree(tmp, ignore_errors=True)
    tmp.mkdir(parents=True)
    ext = ".mov" if recipe.delivery == "prores" else ".mp4"          # CE5: the delivery — H.264 to watch, ProRes 422 HQ to finish
    part, script = tmp / f"movie{ext}", tmp / "export.jsonl"
    lufs = q.app.settings.audio.loudness_lufs                        # CE3: the movie normalised (D127: Settings › Audio › loudness)
    extra: dict = {"loudnessLufs": lufs} if lufs is not None else {}
    if recipe.delivery == "prores":
        extra["proresProfile"] = "hq"
    if recipe.burn_captions:
        extra["burnCaptions"] = True
    if recipe.captions_file:
        extra["captionSidecar"] = recipe.captions_file
    script.write_text(export_script(part, recipe.delivery, tl.fps, **extra), encoding="utf-8")
    argv = export_argv(q.app.settings.filmcraft, q.app, project, script)
    log_path = q.app.logs_dir / f"movie-{job.id}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("ab") as lf:
        lf.write(f"==== launch {utc_now()} job {job.id} {' '.join(argv)}\n".encode("utf-8"))
        lf.flush()
        proc = subprocess.Popen(argv, stdout=lf, stderr=subprocess.STDOUT, env={**os.environ, "PYTHONIOENCODING": "utf-8"})
        _assign_to_job(proc)
    job.log_tail.append(f"filmcraft-cli export pid {proc.pid}")
    q.progress(job, "exporting the movie (FilmCraft)")
    async with killed_on_cancel(proc):                   # K3: the process goes with a cancelled task
        while proc.poll() is None:
            await asyncio.sleep(0.5)
            if job.id in q._cancel_requested:
                _kill(proc.pid)
                await asyncio.to_thread(proc.wait)
                q.check_cancel(job)
    if proc.returncode != 0 or not part.is_file():
        tail = log_path.read_text(encoding="utf-8", errors="replace").strip()[-400:]
        raise ValueError(f"filmcraft-cli export failed ({proc.returncode}): {tail}")
    slug = slugify(tl.name, "sequence")
    folder = store.export_dir(tl.id) / slug
    folder.mkdir(parents=True, exist_ok=True)
    out = folder / f"{slug}{ext}"
    part.replace(out)
    side = None
    if recipe.captions_file and part.with_suffix(f".{recipe.captions_file}").is_file():   # FilmCraft writes the captions beside its export
        side = folder / f"{slug}.{recipe.captions_file}"
        part.with_suffix(f".{recipe.captions_file}").replace(side)
    secs = round(time.time() - t0, 1)
    placed = len(cut_lines(await asyncio.to_thread(read, project)))

    def first_frame() -> Path:
        import av
        with av.open(str(out)) as c:
            img = next(c.decode(video=0)).to_image()
        p = tmp / "first.png"
        img.save(p)
        return p
    first_png = await asyncio.to_thread(first_frame)
    W, H, total = await asyncio.to_thread(_video_size, out)
    job.log_tail.append(f"movie (FilmCraft): {total} frames at {W}×{H} @ {tl.fps} fps, {placed} spoken line(s), in {secs} s → {out.relative_to(q.ws.path).as_posix()}")
    parents = list(dict.fromkeys(recs[c.clip_id].asset_id for c in tl.clips if recs[c.clip_id].asset_id))
    await q.irreversible(job)                        # review K24 (C8): the movie's asset lands once
    asset = await asyncio.to_thread(q.catalogue.ingest_file, out, kind="video", move=False, job_id=job.id, batch_id=job.batch_id, suite="animate", model_id="movie",
                                    seed=job.seed, prompt_text=tl.name, params={"recipe": recipe.model_dump(), "timeline_id": tl.id, "revision": tl.revision, "movie": True,
                                                                                 "engine": "filmcraft", "conformed": sorted(conformed), "lines": placed},
                                    timings={"wall_s": q.wall_s(), "render_s": secs}, parents=parents, lineage_kind="render", frames=total, w=W, h=H,
                                    variant=job.variant, origin=job.origin)
    asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, first_png)
    q.hub.broadcast("asset.created", asset.model_dump())
    job.result.update({"asset_ids": [asset.id], "path": out.relative_to(q.ws.path).as_posix(), "lines": placed, "revision": tl.revision, "file": str(out),
                       "engine": "filmcraft", "loudness_lufs": lufs, "delivery": recipe.delivery, "burn_captions": recipe.burn_captions,
                       "captions_file": side.relative_to(q.ws.path).as_posix() if side else None})
    shutil.rmtree(tmp, ignore_errors=True)
    return True


def _video_size(path: Path) -> tuple[int, int, int]:
    """A movie's width, height and frame count."""
    import av
    with av.open(str(path)) as c:
        v = c.streams.video[0]
        return v.codec_context.width, v.codec_context.height, v.frames or sum(1 for _ in c.decode(video=0))


async def run_quick_remove(job: JobRecord, recipe: Inpaint, q: JobQueue) -> bool:
    """PhotoCraft's content-aware fill of the selection on the CPU, pasted back like the AI modes (a candidate layer with a feathered
    layer mask, seamless optional) — seconds, and no GPU. Returns False when the job ended early (cancelled or failed)."""
    if not native.available():
        raise ValueError("Quick Remove needs the native extension (uv sync --project orchestrator --extra native)")
    if q.documents is None:
        raise ValueError("documents are not available (no project open)")
    od = await asyncio.to_thread(q.documents.get, recipe.document_id)
    exclude = {f"grp_{job.batch_id or job.id}"}
    q.progress(job, "content-aware fill (CPU)")

    def work() -> tuple[np.ndarray, RegionPlan]:
        comp = od.flatten(exclude=exclude)
        sel = od.selection
        if sel is None or not sel.any():
            raise ValueError("Quick Remove needs a selection (the region to remove)")
        mask = dilate(sel, recipe.expand) if recipe.expand else sel
        plan = plan_region(mask, od.doc.w, od.doc.h, recipe.margin_pct, 0, max_size=1 << 20, max_pixels=1 << 40)   # 1×: no engine size limits
        if plan is None:
            raise ValueError("the selection is empty")
        crop = np.ascontiguousarray(comp[plan.y:plan.y + plan.h, plan.x:plan.x + plan.w, :3])
        hole = mask[plan.y:plan.y + plan.h, plan.x:plan.x + plan.w] > 127
        filled = native.content_aware_fill(crop, hole, seed=job.seed or 1)
        arr = np.dstack([filled, np.full(filled.shape[:2], 255, np.uint8)])
        return assemble_layer(arr, plan, mask, recipe.feather, crop, recipe.blend, calc=q.app.settings.edit_calc), plan   # D237

    q.check_cancel(job)
    t = time.time()
    rgba, plan = await asyncio.wait_for(asyncio.to_thread(work), 300.0)
    q.check_cancel(job)                              # R4: a cancel that arrived during the fill ends the job; no layer is added
    job.result["region"] = plan.to_dict()
    job.log_tail.append(f"quick remove: {plan.w}×{plan.h} at {plan.x},{plan.y} in {time.time() - t:.2f} s (CPU)")
    # R1: the document may have been deleted, or closed and reopened, during the fill — paste into the store's current copy
    # (never save the stale object: that would resurrect a deleted .ora or lose the layer from the fresh copy)
    try:
        current = await asyncio.to_thread(q.documents.get, recipe.document_id)
    except StateError:
        raise ValueError("the document was deleted while Quick Remove ran")
    if (current.doc.w, current.doc.h) != (od.doc.w, od.doc.h):
        raise ValueError("the document's canvas changed size while Quick Remove ran — run it again")
    await q.irreversible(job)                        # R5 (C8): from here the work must never run twice — persisted before the layer lands
    await add_result_layer(q, job, current, recipe, rgba, plan.x, plan.y, "quick remove", as_mask=True)
    return True
