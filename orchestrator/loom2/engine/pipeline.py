"""D64 (ArtCraft P2): a recipe runs as plan → finalize → submit.

- `plan(recipe, variant, history)` is pure — no I/O, no engine: the effective parameters, what the job needs (references, a
  document region, video frames), the weights it loads, the warm group, the VRAM and time estimates. `/recipes/preview` returns it
  for every kind; the queue's admission reads the same numbers.
- `finalize(job, recipe, q)` does the I/O: references fitted and uploaded, the document region cropped and uploaded, the i2v frames
  uploaded, a fresh object_info, then the compile and its contract check. It raises `JobCancelled` between steps when a cancel arrived.
- `preview_problems(recipe, roster, object_info, variant)` compiles with placeholder inputs against the engine's last object_info, so
  the panel shows contract problems (a missing node, a weight the engine cannot see) before anything is submitted.
"""
from __future__ import annotations

import asyncio
import json
import os
import shutil
import time
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np
from PIL import Image, ImageOps

from .. import native, panorama, take_apart
from ..documents import RasterLayer
from ..edit_ai import RegionPlan, crop_inputs, dilate, in_steps, layer_plan, outpaint_inputs, outpaint_plan, plan_region, sized_plan, whole_plan
from ..fsio import unlink
from ..recipes import inpaint_model_id, I2I, I2V, T2I, TTS, CountPeople, ReadPeople, ModelJoints, EnhanceWords, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip, ImageToMesh, FrameSides, ImageToSet, Panorama, Inpaint, Instruct, Keypoints, LayerPass, MatteSequence, Reangle, Render, Segment, StageShot, TakeApart, Upscale, reangle_method, reangle_model_id, stage_model_id, warm_group, TrainLora
from ..models import registry
from ..people import fov_of
from ..roster import Roster
from .graphs import STAGE_DRAFT_PX, STAGE_GUEST_REF_STEP_S  # D186: a guest model's stage estimate
from .graphs import (inpaint_words, name_pictures, paint_params, refine_params, instruct_params, instruct_seconds, kept_refs, panorama_params, panorama_refs, CompileError, Compiled, compile_recipe, doc_estimate_seconds, effective_params, estimate_i2v_seconds, estimate_seconds,
                     estimate_vram_gb, i2v_params, reangle_params, reangle_prompt, reangle_seconds, recipe_weights, stage_binds, stage_bindings, stage_pass_for, stage_prompt, stage_refs)

if TYPE_CHECKING:
    from ..queue import JobQueue, JobRecord

AnyRecipe = T2I | I2I | Inpaint | Upscale | Segment | I2V
DOCUMENT_KINDS = (Inpaint, I2I, Upscale, Segment, Instruct, TakeApart)        # D151: + an edit by instruction


class JobCancelled(Exception):
    """A cancel arrived while the job was preparing (engine start, uploads, region crop) — B5."""


# ---- plan (pure) ------------------------------------------------------------------------------------------------------------------
@dataclass
class Plan:
    kind: str
    model_id: str | None
    engine: bool                          # False: runs on the CPU, the engine is never started (Quick Remove)
    warm_group: str
    vram_gb: float
    estimate: dict[str, Any]              # {seconds, source} per image / clip / candidate
    params: dict[str, Any]                # effective parameters (t2i, i2v) or the recipe's settings that shape the run
    needs: list[str]                      # "refs" · "document" · "frames"
    weights: list[str]                    # every roster id it loads (the open-variant gate, the missing-weights list)
    count: int                            # jobs one submission makes (one per seed)
    gpu: bool = False                     # LT2: a CPU-path job that needs the card — the queue stops the engine for it (train_lora)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def plan(recipe: AnyRecipe, variant: str = "full", history: list[dict] | None = None) -> Plan:
    """Raises CompileError for parameters no graph accepts (an unsupported size, a beat past the clip)."""
    mouth = isinstance(recipe, LayerPass) and recipe.step is not None and recipe.step.stage == "mouth"   # AE4d: the lip-sync model in its venv
    quick = (isinstance(recipe, Inpaint) and recipe.mode == "quick_remove") or isinstance(recipe, (Render, TrainLora, TTS, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip, EnhanceWords)) or mouth   # D201: the enhancer's own engine
    needs: list[str] = []
    if isinstance(recipe, TrainLora):
        needs.append("reference set")
    if isinstance(recipe, TTS):
        needs.append("voice")
    if isinstance(recipe, EnhanceWords):
        needs += ["words", "source"]
    if getattr(recipe, "refs", None):
        needs.append("refs")
    if isinstance(recipe, Render):
        needs.append("timeline")
    if isinstance(recipe, DOCUMENT_KINDS):
        needs.append("document")
    if isinstance(recipe, I2V):
        needs.append("frames")
    if isinstance(recipe, Reangle):
        needs.append("source")
    if isinstance(recipe, StageShot):
        needs.append("passes")
    if isinstance(recipe, (ImageToMesh, ImageToSet, Keypoints)):
        needs.append("source")
    if isinstance(recipe, (FrameSides, CountPeople, ReadPeople, ModelJoints)):
        needs.append("source")
    if isinstance(recipe, T2I) and recipe.clay is not None:
        needs.append("clay")
    if isinstance(recipe, Panorama) and recipe.step != "words":
        needs.append("source")
    if isinstance(recipe, FilmClip):
        needs.append("source")
    if isinstance(recipe, (FramesOpen, FramesWords)):
        needs.append("session")
    if isinstance(recipe, (MatteSequence, AssembleFinal, CompRender, LayerPass)):
        needs.append("clip" if isinstance(recipe, MatteSequence) and recipe.clip_id else "frames" if isinstance(recipe, LayerPass) and recipe.frames else "final")
    if isinstance(recipe, T2I):
        params = effective_params(recipe)
        est = estimate_seconds(recipe, history)
    elif isinstance(recipe, I2V):
        params = i2v_params(recipe)
        est = estimate_i2v_seconds(recipe)
    elif isinstance(recipe, TrainLora):                               # LT2 (18 §3c): ai-toolkit on the base, E16's measured rate
        spec = registry.get(recipe.model_id)
        tr = spec.recipes.train if spec else None
        if spec is None or tr is None:
            raise CompileError(f"{recipe.model_id!r} is not a trainable base (18 §2)")
        params = {"model_id": spec.id, "label": spec.label, "arch": tr.arch, "offload": tr.offload, "steps": recipe.steps, "rank": recipe.rank,
                  "resolution": recipe.resolution, "lr": recipe.lr, "trigger": recipe.trigger, "profile_id": recipe.profile_id, "version": recipe.version}
        est = {"seconds": round(recipe.steps * tr.s_per_it) if tr.s_per_it else None,
               "source": "E16 2026-10-14: the base's measured s/it on this card at 512², plus the model loads"}
    elif isinstance(recipe, TTS):                                     # CN2 (19 §3b): the tier's measured pace on this machine (E20)
        from ..voices import RATES as TTS_RATES, estimate_seconds as tts_seconds
        params = {"tier": recipe.tier, "voice_id": recipe.voice_id, "language": recipe.language, "speed": recipe.speed, "lines": len(recipe.items),
                  "words": sum(len(it.text.split()) for it in recipe.items), "vram_gb": TTS_RATES[recipe.tier]["vram_gb"]}
        est = {"seconds": tts_seconds(recipe), "source": "E20 2026-10-14: the tier's real-time factor on this machine, plus the model's load"}
    elif isinstance(recipe, EnhanceWords):                            # D201 (E68h): its own engine started for it — the load, then a few seconds
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.enhance:
            raise CompileError(f"{recipe.model_id!r} does not enhance words (D201)")
        params = {"model_id": spec.id, "label": spec.label, "asset_id": recipe.asset_id, "max_tokens": recipe.max_tokens, "words": len(recipe.words.split())}
        est = {"seconds": (spec.estimates.cold_seconds or 25.0) + 15.0,
               "source": "E68h 2026-11-17: 20 s for the first prompt with the model's load, 4 s after; plus the enhancer engine's start"}
    elif isinstance(recipe, MatteSequence):                           # D111 (PS5d): SAM 3 over a layer's frames (E23b: ≈ 56 s for 161 frames)
        spec = registry.get(recipe.model_id)
        params = {"model_id": recipe.model_id, "label": spec.label if spec else recipe.model_id, "final_id": recipe.final_id, "layer_id": recipe.layer_id, "text": recipe.text,
                  **({"clip_id": recipe.clip_id} if recipe.clip_id else {})}
        est = {"seconds": 60.0, "source": "E23b 2026-10-19: SAM 3 on 161 frames at 832×480, 56 s"}
    elif isinstance(recipe, LayerPass):                               # D118 (AE4a): a video model over a layer's frames (E24's measures)
        spec = registry.get(recipe.model_id)
        params = {"model_id": recipe.model_id, "label": spec.label if spec else recipe.model_id, "final_id": recipe.final_id, "layer_id": recipe.layer_id,
                  "preset": recipe.preset, "strength": recipe.strength}
        if recipe.preset in ("face", "lipsync"):                      # AE4c (E29b): one step of the chain — the talking head, or a head batch
            params["step"] = recipe.step.model_dump() if recipe.step else None
            params["mouth"] = recipe.mouth
            if recipe.pick:                                           # D208: the person picked over everything below
                params["pick"], params["ref_asset"] = recipe.pick, recipe.ref_asset
            est = ({"seconds": 200.0, "source": "E71 2026-11-19: the pose of the stack below read by SDPose, 81 frames in 42 s, 161 in 196 s (after its CPU render)"}
                   if recipe.step and recipe.step.stage == "read"
                   else {"seconds": 560.0, "source": "E29 2026-10-21: S2V on a 512² head, 77 frames at 20 steps, 554 s"} if recipe.step and recipe.step.stage == "face_video"
                   else {"seconds": 120.0, "source": "E29b 2026-10-21: LatentSync 1.5 on 77 head frames (120 at 25 fps) in 104 s, the engine stopped"} if mouth
                   else {"seconds": 252.0, "source": "E45 2026-10-30: Wan Animate on the 512² head crop, 77 frames, 252 s (65 in 205 s, 49 in 177 s); the matte and the paste after"})
        else:
            est = ({"seconds": 950.0, "source": "E24 2026-10-21: the low-noise expert over 81 frames at 832×480 took 913–965 s whatever the strength"} if recipe.preset == "cleanup"
                   else {"seconds": 120.0, "source": "E24 2026-10-21: LTX-2.3 locked to the depth over 81 frames at 832×512 took 54–118 s"})
    elif isinstance(recipe, AssembleFinal):                           # D111 (PS5e): a CPU job — the final's layers composited
        params = {"final_id": recipe.final_id}
        est = {"seconds": None, "source": "CPU (the layers' PNG sequences → clip); the Dock shows frames done"}
    elif isinstance(recipe, FramesOpen):                              # FB0 (D222): a CPU job — the stack at a layer rendered for the Frames bench
        params = {"session_id": recipe.session_id}
        est = {"seconds": 5.0, "source": "as AE1's render: effectcraft-cli, 81 frames at 832×480 in 2.2 s on the CPU (E27)"}
    elif isinstance(recipe, FramesWords):                             # FB5 (E82): a CPU job — a line's words placed by the aligner in the voices venv
        params = {"session_id": recipe.session_id, "layer": recipe.layer}
        est = {"seconds": 8.0, "source": "E82 2026-12-09: the aligner loads in 4.6 s and places a 3 s line in about 2.4 s on the CPU"}
    elif isinstance(recipe, FilmClip):                                # D287: a CPU job — a film's stretch read into a clip
        params = recipe.model_dump(exclude={"kind", "seeds"})
        est = {"seconds": None, "source": "CPU (the film's frames → a clip); the Dock shows frames done"}
    elif isinstance(recipe, CompRender):                              # AE1: a CPU job — the composition rendered by effectcraft-cli
        params = {"final_id": recipe.final_id}
        est = {"seconds": 5.0, "source": "E27 2026-10-20: effectcraft-cli render, 81 frames at 832×480 in 2.2 s on the CPU"}
    elif isinstance(recipe, Render):                                  # P17: a CPU job — frames from the masters, seconds unknown before the document is read
        params = {"timeline_id": recipe.timeline_id, "movie": recipe.movie}
        est = {"seconds": None, "source": ("CPU (PNG masters, RIFE to 24 fps where the tool is there, the voice lane → MP4)" if recipe.movie   # RC3
                                           else "CPU (PNG masters → clip)") + "; the Dock shows frames done"}
    elif isinstance(recipe, Reangle):                                 # P14 (D82): the method `auto` resolved to in this build, and its measured time
        try:
            mid = reangle_model_id(recipe, variant)
        except ValueError as e:
            raise CompileError(str(e)) from e
        spec = registry.get(mid)
        params = {"move": recipe.move, "method": reangle_method(recipe, variant), "model_id": mid, "prompt": reangle_prompt(recipe, variant),
                  "label": spec.label if spec else mid, **(reangle_params(recipe, spec) if spec else {})}
        est = {"seconds": reangle_seconds(recipe, spec) if spec else None, "source": f"baseline ({(spec.estimates.source if spec else None) or 'E12 2026-10-12, warm'})"}
    elif isinstance(recipe, Instruct):                                # D151: the angles verb's weights, one LoRA fewer — E12's warm seconds
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.instruct:
            raise CompileError(f"{recipe.model_id!r} does not edit by instruction")
        params = {"model_id": spec.id, "label": spec.label, "instruction": recipe.prompt_text, "source": recipe.source, "max_pixels": recipe.max_pixels, **instruct_params(recipe, spec)}
        est = {"seconds": instruct_seconds(recipe, spec), "source": f"baseline ({spec.estimates.source or 'E12 2026-10-12, warm; D151 rig'})"}
    elif isinstance(recipe, TakeApart):                               # D306
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.apart:
            raise CompileError(f"{recipe.model_id!r} does not take a picture apart")
        params = {"model_id": spec.id, "label": spec.label, "source": recipe.source, "parts": recipe.parts, "size": recipe.size, "pixels": recipe.pixels}
        words, cfg = recipe.prompt_text.strip(), recipe.cfg if recipe.cfg is not None else spec.sampling.cfg
        est = {"seconds": take_apart.seconds(recipe.parts, recipe.size, bool(words or recipe.negative.strip()), spec.estimates.base_seconds or 0,
                                            (recipe.steps or spec.sampling.steps) / spec.sampling.steps, guided=words != recipe.negative.strip() and cfg > 1), "source": "baseline (T7 2026-12-31, the model already read from the disk)"}
    elif isinstance(recipe, ImageToMesh):                             # P18 (D84): a background job — E14's warm and cold seconds shown together
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.mesh:
            raise CompileError(f"{recipe.model_id!r} is not an image → mesh model")
        params = {"model_id": spec.id, "label": spec.label, "resolution": recipe.resolution, "faces": recipe.faces, "cold_seconds": spec.estimates.cold_seconds}
        est = {"seconds": spec.estimates.base_seconds, "cold_seconds": spec.estimates.cold_seconds, "source": "baseline (E14 2026-10-12, warm; the cold figure beside it)"}
        if spec.recipes.mesh_sides:                                    # D282: by how many sides it reads
            less = (3 - len(recipe.sides)) * (spec.recipes.mesh_side_seconds or 0)
            params |= {"sides": ["front", *recipe.sides], "cold_seconds": (spec.estimates.cold_seconds or 0) - less}
            est = {"seconds": (spec.estimates.base_seconds or 0) - less, "cold_seconds": params["cold_seconds"], "source": "baseline (E-W2 2026-12-26: 702–785 s from four pictures, 401–441 s from two)"}
    elif isinstance(recipe, FrameSides):                              # D282: the cut-out's seconds a picture; the framing is the CPU's
        spec = registry.get(recipe.model_id)
        if spec is None or "subject" not in (spec.recipes.segment or []):
            raise CompileError(f"{recipe.model_id!r} does not cut an object out")
        params = {"model_id": spec.id, "label": spec.label, "sides": list(recipe.sides)}
        est = {"seconds": (spec.estimates.doc_seconds or 2.5) * len(recipe.sides), "source": "baseline (BiRefNet, warm, a picture)"}
    elif isinstance(recipe, ImageToSet):                              # SC3 (D120): E30's seconds — the load first, under a second a picture after
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.set:
            raise CompileError(f"{recipe.model_id!r} is not an image → set model")
        params = {"model_id": spec.id, "label": spec.label, "relief": recipe.relief, "lens_deg": recipe.lens_deg, "decimation": recipe.decimation}
        est = {"seconds": spec.estimates.base_seconds, "cold_seconds": spec.estimates.cold_seconds, "source": "baseline (E30 2026-10-22, warm; the cold figure beside it)"}
        if recipe.pano is not None:                                   # D279: twelve views read and merged
            params = {"model_id": spec.id, "label": spec.label, "all_round": True, **recipe.pano.model_dump()}
            est = {"seconds": 40.0, "source": "baseline (E-W1 2026-12-26: 23–53 s at a 1920 px depth map)"}
    elif isinstance(recipe, Panorama):                                # D279: E-W1's seconds at 2048×1024, by the pixels and the steps
        params = panorama_params(recipe)
        spec = registry.get(recipe.model_id)
        base = spec.recipes.panorama_seconds if spec else None
        k = (recipe.width / 2048) ** 2 * params["steps"] / max(1, spec.sampling.steps if spec else 1)
        est = {"seconds": round(base * k, 1) if base else None, "source": "baseline (E-W1 2026-12-26, warm, 2048×1024 at the model's own steps)"}
    elif isinstance(recipe, Keypoints):                               # CA1b (D104): E10's scorer — a second or two warm, the checkpoint's load cold
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.keypoints:
            raise CompileError(f"{recipe.model_id!r} does not read body keypoints")
        params = {"model_id": spec.id, "label": spec.label, "asset_id": recipe.asset_id}
        est = {"seconds": spec.estimates.doc_seconds, "source": "baseline (E10 2026-10-12, warm)"}
    elif isinstance(recipe, CountPeople):                             # D295 (2f): 48 pictures took 13 s once the model was loaded
        spec = registry.get(recipe.model_id)
        params = {"model_id": recipe.model_id, "label": spec.label if spec else recipe.model_id, "pictures": len(recipe.pictures), "words": recipe.words, "most": recipe.most,
                  "least": recipe.least, "threshold": recipe.threshold}
        est = {"seconds": round((spec.estimates.doc_seconds or 3.5 if spec else 3.5) + 0.3 * len(recipe.pictures), 1), "source": "baseline (2e 2026-12-29: 48 pictures in 13 s)"}
    elif isinstance(recipe, ReadPeople):                              # D300 (3b)
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.people:
            raise CompileError(f"{recipe.model_id!r} does not read people as bodies")
        params = {"model_id": spec.id, "label": spec.label, "words": recipe.words, "most": recipe.most, "threshold": recipe.threshold,
                  "lens_mm": recipe.lens_mm, "hands": recipe.hands}
        est = {"seconds": spec.estimates.doc_seconds or 2.0, "source": "baseline (T1 2026-12-30, warm; 10 s more the first time)"}
    elif isinstance(recipe, ModelJoints):                             # S3 (D316)
        from ..model_joints import views
        spec = registry.get(recipe.model_id)
        if spec is None or not spec.recipes.keypoints:
            raise CompileError(f"{recipe.model_id!r} does not read body keypoints")
        n = len(views(recipe, recipe.step, recipe.aim))
        params = {"label": spec.label, **recipe.model_dump(exclude={"kind", "aim"}), "pictures": n}
        est = {"seconds": round(4 + n * (0.3 + 0.7), 1), "source": "S3a 2027-01-01: 56 pictures in 54 to 61 s on the card, about a third of a second each to draw"}
    elif isinstance(recipe, StageShot):                               # P13 ST3 (D78): the method's model in this build and E10's measured time
        try:
            mid = stage_model_id(recipe, variant)
        except ValueError as e:
            raise CompileError(str(e)) from e
        spec = registry.get(mid)
        kept = stage_refs(recipe, spec) if spec else recipe.refs
        if recipe.method == "refcontrol" and not kept:
            raise CompileError("the exact-pose method needs one reference image (image 2)")
        figs = stage_bindings(recipe, spec)                            # D93 (C8): the figures bound to characters and the images each was given
        params = {"method": recipe.method, "model_id": mid, "label": spec.label if spec else mid, "prompt": stage_prompt(recipe, variant),
                  "image1": stage_pass_for(recipe.method), "width": recipe.width, "height": recipe.height, "refs": len(kept),
                  "max_refs": 1 if recipe.method == "refcontrol" else max(0, (spec.inputs.refs_max if spec else 1) - 1),
                  "refs_dropped": max(0, len(recipe.refs) - len(kept)), "bind_refs": stage_binds(recipe, spec), "figures": figs,
                  "ref_list": [{"image": i + 2, "asset_id": r.asset_id, "figure": next((b["figure"] for b in figs if (i + 2) in b["refs"]), None),
                                "mention": r.mention} for i, r in enumerate(kept)]}   # D186 follow-up: the place's slot is told by its mention ("place:<name>")
        own = bool(spec and spec.recipes.stage == recipe.method)       # D186: a guest model runs the method at its edit settings (dev: Turbo, 8 steps)
        measured = spec.recipes.stage_seconds if spec and own else None
        guest = None
        if spec is not None:                                           # the model's own figure at 960×544, scaled to the still's size, plus its reference latents
            base = spec.estimates.turbo_seconds if spec.sampling.turbo and spec.estimates.turbo_seconds else spec.estimates.base_seconds
            steps = int(spec.recipes.stage_steps or spec.sampling.steps) if own else int(spec.sampling.edit_steps if spec.sampling.edit_steps is not None else spec.sampling.steps)
            px = recipe.width * recipe.height
            load = px / 512 ** 2 + 4.0 * len(kept)                     # image 1 at the still's size; each reference ≈ 1 MP (four 512² units)
            guest = round(base * px / (960 * 544) + (load * STAGE_GUEST_REF_STEP_S * steps if not own else 0.0), 1)   # STAGE_DRAFT_PX scales the card's figure (capabilities)
        est = {"seconds": measured if measured is not None else guest,
               "source": "baseline (E10 2026-10-12, warm)" if measured is not None
               else ("the model's own figure at the still's size, its reference latents added (one measurement on the walk's shot, 2026-11-04: 125 s with four)" if not own
                     else "the model's own estimate (this method is unmeasured on it)")}
    else:
        keep = ("mode", "model_id", "source", "strength", "margin_pct", "min_size", "feather", "expand", "blend", "refine", "refine_model_id", "as_layer", "op", "max_size")
        params = {k: v for k, v in recipe.model_dump().items() if k in keep}
        if isinstance(recipe, (Inpaint, I2I)):                        # D152: the deck the model takes, and what it leaves out
            spec = registry.get(inpaint_model_id(recipe, variant) if isinstance(recipe, Inpaint) else recipe.model_id)   # the model that runs: Fill Hero takes ten
            kept = kept_refs(recipe, spec) if spec else []
            most = 0 if spec is None or spec.graph not in registry.BASIS_GRAPHS else max(0, spec.inputs.refs_max - 1) if isinstance(recipe, Inpaint) and spec.recipes.control else spec.inputs.refs_max
            params |= {"refs": len(kept), "max_refs": most, "refs_dropped": max(0, len(recipe.refs) - len(kept))}
            if isinstance(recipe, Inpaint) and spec and recipe.mode != "quick_remove":
                params |= paint_params(recipe, spec)                   # D305: the steps and the rest it paints at
            if isinstance(recipe, I2I) and spec and spec.recipes.i2i:
                params |= refine_params(recipe, spec)
            if isinstance(recipe, Inpaint) and recipe.mentions and spec:
                params["words"] = name_pictures(inpaint_words(recipe, spec), spec, 1 + len(kept) if spec.recipes.control else 0)   # D295 (2e): the words with the names' pictures said, as the engine gets them
        est = doc_estimate_seconds(recipe, variant, history)
    resolved = isinstance(recipe, (Reangle, StageShot))               # the model the method runs in this build, not the property's `full` answer
    return Plan(kind=recipe.kind, model_id=None if quick else str(params["model_id"]) if resolved else getattr(recipe, "model_id", None), engine=not quick,
                warm_group=warm_group(recipe, variant), vram_gb=estimate_vram_gb(recipe, variant), estimate=est, params=params, needs=needs,
                weights=recipe_weights(recipe, variant), count=len(getattr(recipe, "seeds", None) or [0]),
                gpu=isinstance(recipe, (TrainLora, EnhanceWords)) or (isinstance(recipe, TTS) and recipe.tier == "cloning") or mouth)   # CN2: the cloning tier takes the card (2.6 GB, the engine stopped); AE4d: the mouth step too


def _placeholder_image(object_info: dict) -> str:
    """An image name the engine already lists (its LoadImage enum), so the preview's compile passes the enum check."""
    try:
        names = list(object_info["LoadImage"]["input"]["required"]["image"][0])
    except (KeyError, IndexError, TypeError):
        names = []
    return names[0] if names else "loom2-preview.png"


def _placeholder_video(object_info: dict) -> str:
    """A video name the engine already lists (LoadVideo's enum) for the preview's compile of a guided clip."""
    try:
        spec = object_info["LoadVideo"]["input"]["required"]["file"]
        names = list(spec[1]["options"]) if isinstance(spec[0], str) else list(spec[0])      # V3 dynamic combo: ["COMBO", {options}]; classic: [[...]]
    except (KeyError, IndexError, TypeError):
        names = []
    return names[0] if names else "loom2-guide.mp4"


def _placeholder_audio(object_info: dict) -> str:
    """D88 XL: an audio name the engine already lists (LoadAudio's enum) for the preview's compile of a lip-sync clip."""
    try:
        spec = object_info["LoadAudio"]["input"]["required"]["audio"]
        names = list(spec[1]["options"]) if isinstance(spec[0], str) else list(spec[0])
    except (KeyError, IndexError, TypeError):
        names = []
    return names[0] if names else "loom2-line.wav"


def placeholder_inputs(recipe: AnyRecipe, object_info: dict) -> dict[str, Any]:
    """Inputs shaped like finalize()'s for the preview's compile."""
    img = _placeholder_image(object_info)
    if isinstance(recipe, I2V):
        return {"start": img, "end": img if recipe.end_asset else None, "beats": {b.asset_id: img for b in recipe.beats}, "references": [img for _ in recipe.references],
                **({"guide": _placeholder_video(object_info)} if recipe.guide else {}),
                **({"lead": _placeholder_video(object_info)} if recipe.extend_from and recipe.extend_from.lead > 1 else {}),
                **({"audio": _placeholder_audio(object_info)} if recipe.audio else {})}
    if isinstance(recipe, T2I):
        return {"clay": img} if recipe.clay is not None and recipe.clay.way in ("over", "held") else {}
    if isinstance(recipe, CountPeople):
        return {"images": [img for _ in recipe.pictures]}
    if isinstance(recipe, ReadPeople):
        return {"image": img, "fov": 47.0}
    if isinstance(recipe, ModelJoints):
        return {"video": _placeholder_video(object_info)}
    if isinstance(recipe, DOCUMENT_KINDS):
        return {"image": img, "mask": img, "w": 1024, "h": 576, "points": [], "box": None}
    if isinstance(recipe, ImageToMesh):
        return {"image": img, "sides": {k: img for k in recipe.sides}}
    if isinstance(recipe, FrameSides):
        return {"sides": {k: img for k in recipe.sides}}
    if isinstance(recipe, Panorama):
        return {} if recipe.step == "words" else {"image": img, "mask_name": img}
    if isinstance(recipe, Reangle):
        return {"image": img, "w": 1024, "h": 576}
    if isinstance(recipe, StageShot):
        return {"clay": img, "pose": img}
    if isinstance(recipe, (ImageToMesh, ImageToSet, Keypoints)):
        return {"image": img}
    if isinstance(recipe, MatteSequence):
        return {"video": _placeholder_video(object_info)}
    if isinstance(recipe, LayerPass):
        if recipe.step is not None and recipe.step.stage == "read":   # D208: the stack below as one video
            return {"stage": "read", "video": _placeholder_video(object_info), "frames": 81, "w": 832, "h": 480, "fps": 16, "ref": None}
        if recipe.preset in ("face", "lipsync"):                      # AE4c: the step's inputs at the head crop's size
            return {"stage": recipe.step.stage if recipe.step else "head", "k": 0, "of": 1, "ref": img, "audio": _placeholder_audio(object_info),
                    "pose": _placeholder_video(object_info), "face": _placeholder_video(object_info) if recipe.preset == "lipsync" else None, "carry": [],
                    "w": 512, "h": 512, "frames": 77, "offset": 0, "fps": 16}
        return {"video": _placeholder_video(object_info), "first": img, "depth": _placeholder_video(object_info), "w": 832, "h": 480, "frames": 81, "fps": 16, "pad": [0, 0]}
    return {}


def preview_problems(recipe: AnyRecipe, roster: Roster, object_info: dict | None, variant: str = "full") -> list[str] | None:
    """The contract problems a submission would hit, or None before the engine has answered once (no object_info to check against)."""
    if not object_info:
        return None
    if (isinstance(recipe, Inpaint) and recipe.mode == "quick_remove") or isinstance(recipe, (Render, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip)):
        return []
    img = _placeholder_image(object_info)
    refs = {(r.asset_id or r.blob or ""): img for r in getattr(recipe, "refs", []) or []}
    if isinstance(recipe, Panorama) and recipe.asset_id:
        refs[recipe.asset_id] = img                                    # D279: the picture painted on, as a reference
    try:
        c = compile_recipe(recipe, roster, object_info, 1, "loom2/preview", ref_files=refs or None, inputs=placeholder_inputs(recipe, object_info) or None,
                           variant=variant)
    except NotImplementedError:                                  # V14: train_lora, tts — no engine graph, nothing to check (was a 500)
        return []
    except (CompileError, KeyError, ValueError, FileNotFoundError) as e:   # D186: a weight not fetched is a problem the preview says, not a 500 (the card names it)
        return [str(e)]
    return c.problems


# ---- finalize (I/O) ---------------------------------------------------------------------------------------------------------------
@dataclass
class Submission:
    compiled: Compiled
    inputs: dict[str, Any] = field(default_factory=dict)     # the document region plan, the uploaded names, the alpha / context arrays


def quiet_nodes(recipe: AnyRecipe, graph: dict[str, Any]) -> dict[str, tuple[float, str]]:
    """D282: the nodes of this graph that work for minutes without a progress event — how long each may stay quiet before it counts as hung, and
    what the job says meanwhile. Pixal3D reads all of an object's sides in one node (about 11 minutes for four): half as long again is allowed."""
    spec = registry.get(recipe.model_id) if isinstance(recipe, ImageToMesh) and recipe.sides else None
    if spec is None or not spec.recipes.mesh_side_seconds:
        return {}
    n = 1 + len(recipe.sides)                                          # type: ignore[union-attr, arg-type]
    s = n * spec.recipes.mesh_side_seconds
    return {k: (1.5 * s, f"reading the {n} pictures, about {round(s / 60)} min with no steps to count")
            for k, x in graph.items() if x.get("class_type") == "Pixal3DMultiViewConditioning"}


async def finalize(job: JobRecord, recipe: AnyRecipe, q: JobQueue) -> Submission:
    """Everything between a started engine and a graph ready to queue. Raises JobCancelled, ValueError (a missing reference, an
    empty selection) or CompileError."""
    object_info = await q.object_info_fresh()
    slot_loras = getattr(recipe, "loras", None) or []
    if slot_loras:                                                     # LT1: a file copied in since the engine last listed its loras folder (E16; LT2's cache)
        from ..loras import lora_name, lora_names_listed
        names = []
        for l in slot_loras:
            try:
                names.append(lora_name(q.roster, l.model_id))
            except (FileNotFoundError, KeyError):
                pass
        if names and not lora_names_listed(object_info, names):
            object_info = await q.object_info_refresh()
    ref_files: dict[str, str] = {}
    refs = getattr(recipe, "refs", []) or []
    if isinstance(recipe, Panorama) and (spec := registry.get(recipe.model_id)):
        refs = panorama_refs(recipe, spec)                             # D279: the picture painted on first, when the author asked for it
    elif isinstance(recipe, (T2I, Inpaint, I2I, Instruct)) and (spec := registry.get(inpaint_model_id(recipe, q.app.settings.variant) if isinstance(recipe, Inpaint) else recipe.model_id)):
        refs = kept_refs(recipe, spec)                                 # D73 / D152: references over the model's limit are not uploaded (preview says so)
    for ref in refs:
        key = ref.asset_id or ref.blob or ""
        src = None
        if ref.asset_id:
            a = q.catalogue.get(ref.asset_id)
            src = q.catalogue.abs_path(a) if a else None
        elif ref.blob:
            src = q.ws.temp_dir / "blobs" / ref.blob
        if not src or not Path(src).is_file():
            raise ValueError(f"reference image {key} is missing")
        fitted = await asyncio.to_thread(fit_reference, q, Path(src), int(getattr(recipe, "ref_max_px", 0) or 0), key)
        ref_files[key] = await q.engine.client.upload_image(fitted)   # top level: LoadImage's enum ignores sub-folders
    if ref_files:                                                      # uploaded names appear in LoadImage's enum only after a refresh (E8)
        object_info = await q.object_info_refresh()
    q.check_cancel(job)
    inputs: dict[str, Any] = {}
    clay = recipe.clay if isinstance(recipe, T2I) else None
    if clay is not None and clay.way in ("over", "held"):              # D295 (2f), D307: the clay picture at the new one's size
        ep, aid = effective_params(recipe), clay.asset_id or ""
        start = await asyncio.to_thread(cover, q, picture_file(q, aid, "the clay picture"), ep["width"], ep["height"], aid)
        inputs = {"clay": await q.engine.client.upload_image(start)}
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, CountPeople):
        q.progress(job, "uploading the pictures")
        names, sizes = [], []
        for aid in recipe.pictures:
            fitted = await asyncio.to_thread(fit_reference, q, picture_file(q, aid, "the picture"), 1536, f"count-{aid}")   # SAM 3 reads at 1008 px whatever it is given
            names.append(await q.engine.client.upload_image(fitted))
            with Image.open(fitted) as im:
                sizes.append([im.width, im.height])
        inputs = {"images": names, "sizes": sizes}
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, ReadPeople):                                 # D300 (3b)
        q.progress(job, "uploading the picture")
        fitted = await asyncio.to_thread(fit_reference, q, picture_file(q, recipe.picture, "the picture"), 1536, f"read-{recipe.picture}")
        with Image.open(fitted) as im:
            w, h = im.size
        inputs = {"image": await q.engine.client.upload_image(fitted), "size": [w, h], "fov": fov_of(recipe.lens_mm, w, h)}
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, ModelJoints):                                # S3 (D316): the model drawn from its sides, on the processor
        inputs = {"video": await q.engine.client.upload_image(await model_sides(job, recipe, q))}
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, DOCUMENT_KINDS):                             # M5: crops of the document go in through /upload/image
        q.progress(job, "preparing region")
        inputs = await prepare_document(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, I2V):                                        # M6: start / end / beat frames go in through /upload/image
        q.progress(job, "uploading frames")
        inputs = await prepare_i2v(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, Reangle):                                    # P14: the source asset goes in through /upload/image
        q.progress(job, "uploading source")
        inputs = await prepare_reangle(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, StageShot):                                  # ST3: the pass the method takes goes in through /upload/image
        q.progress(job, "uploading passes")
        inputs = await prepare_stage_shot(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, Keypoints):                                  # CA1b: the image goes in through /upload/image
        q.progress(job, "uploading image")
        inputs = await prepare_keypoints(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, MatteSequence):                              # D111 (PS5d): the layer's frames go in as one video
        q.progress(job, "uploading frames")
        inputs = await prepare_matte(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, LayerPass):                                  # D118 (AE4a): the layer's frames as one video, its first frame, its depth
        q.progress(job, "uploading frames")
        inputs = await prepare_layer_pass(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, ImageToMesh):                                # P18: the source photo goes in through /upload/image
        q.progress(job, "uploading source")
        inputs = await prepare_mesh(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, FrameSides):                                 # D282: the side pictures, whole
        q.progress(job, "uploading the pictures")
        inputs = {"sides": await upload_sides(recipe.sides, q)}
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, ImageToSet):                                 # SC3: the picture goes in whole (MoGe reads it at its own size)
        q.progress(job, "uploading the picture")
        inputs = await prepare_set(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    if isinstance(recipe, Panorama) and recipe.step != "words":            # D279: the photograph laid in, or the picture turned, with its mask
        q.progress(job, "laying the picture in")
        inputs = await prepare_panorama(job, recipe, q)
        object_info = await q.object_info_refresh()
        q.check_cancel(job)
    compiled = compile_recipe(recipe, q.roster, object_info, job.seed, out_prefix=f"loom2/{job.id}", ref_files=ref_files, inputs=inputs or None,
                              variant=q.app.settings.variant)
    try:                                                                   # D184 (E61): the graph as sent, kept beside the queue — a spike patches it
        graphs = q.ws.queue_path.with_name("graphs")                       # after the engine's own history is gone (it goes with the engine)
        graphs.mkdir(parents=True, exist_ok=True)
        (graphs / f"{job.id}.json").write_text(json.dumps(compiled.graph), encoding="utf-8")
    except Exception:  # noqa: BLE001 — a note for spikes, never the job's failure
        pass
    return Submission(compiled=compiled, inputs=inputs)


def fit_reference(q: JobQueue, src: Path, max_px: int, key: str) -> Path:
    """References are downscaled to ≤ max_px² before upload (09 §3d); PNG so the engine's LoadImage is exact."""
    out_dir = q.ws.temp_dir / "refs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"loom2ref-{key[:24]}.png"                         # unique in the engine's input dir
    with Image.open(src) as im:
        im = im.convert("RGB")
        if max_px and (im.width > max_px or im.height > max_px):
            im.thumbnail((max_px, max_px), Image.LANCZOS)
        im.save(out, "PNG")
    return out


def picture_file(q: JobQueue, aid: str, what: str) -> Path:
    a = q.catalogue.get(aid)
    src = Path(q.catalogue.abs_path(a)) if a is not None and a.kind == "image" else None
    if src is None or not src.is_file():
        raise ValueError(f"{what} ({aid}) is not in the project any more")
    return src


def cover(q: JobQueue, src: Path, w: int, h: int, key: str) -> Path:
    """D295 (2f): a picture at exactly w × h, the middle of it where its shape is another one."""
    out = q.ws.temp_dir / "refs" / f"loom2clay-{key[:24]}-{w}x{h}.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    with Image.open(src) as im:
        ImageOps.fit(im.convert("RGB"), (w, h), Image.Resampling.LANCZOS).save(out, "PNG")
    return out


def pad_reference(q: JobQueue, src: Path, w: int, h: int, key: str) -> Path:
    """CN4 (E19): the reference fitted inside w × h on its own mean edge colour — a portrait centre-cropped to landscape came back as a ghost
    in the background of the Animate clip. D146 (2026-10-28): at any aspect — CA0's full-figure reference padded into a 480×848 clip performed
    three of three at PCK 1.0, as its cut-out placed did; what the rule needs is a full figure (a close-up stays a close-up, V81's rig)."""
    out_dir = q.ws.temp_dir / "refs"
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / f"loom2ref-{key[:24]}-{w}x{h}.png"
    with Image.open(src) as im:
        im = im.convert("RGB")
        im.thumbnail((w, h), Image.LANCZOS)
        a = np.asarray(im)
        edge = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]]).mean(axis=0).astype(int)
        canvas = Image.new("RGB", (w, h), tuple(int(x) for x in edge))
        canvas.paste(im, ((w - im.width) // 2, (h - im.height) // 2))
        canvas.save(out, "PNG")
    return out


# ---- M5 document jobs (10 §4, D7): the region in ----------------------------------------------------------------------------------
async def prepare_document(job: JobRecord, recipe: Inpaint | I2I | Upscale | Segment | Instruct | TakeApart, q: JobQueue) -> dict[str, Any]:
    """Crop/scale the document's composite (and mask) for the engine, upload them and keep the plan (edit_ai)."""
    if q.documents is None:
        raise ValueError("documents are not available (no project open)")
    od = await asyncio.to_thread(q.documents.get, recipe.document_id)
    tmp = q.ws.temp_dir / "ai" / job.id
    tmp.mkdir(parents=True, exist_ok=True)
    # B3: candidates of one batch are alternatives — the engine must not see the candidate layers already pasted back
    exclude = {f"grp_{job.batch_id or job.id}"}
    exclude |= {n.id for n in od.doc.walk() if n.id.startswith(f"grp_{job.batch_id or job.id}_")}   # D306: a take apart's seeds, a group each

    def work() -> dict[str, Any]:
        comp = od.flatten(exclude=exclude)
        out: dict[str, Any] = {}
        of = registry.get(inpaint_model_id(recipe, q.app.settings.variant) if isinstance(recipe, Inpaint) else recipe.model_id) if isinstance(recipe, (Inpaint, Instruct, I2I)) else None
        sides = (lambda pl: in_steps(pl, 32)) if of is not None and of.graph in registry.BASIS_GRAPHS and of.graph not in registry.FLUX_GRAPHS else (lambda pl: pl)   # noqa: E731  D305: 2.1 reads a picture at sides of 32
        if isinstance(recipe, Inpaint):
            if recipe.mode == "outpaint":
                pad = recipe.outpaint or {}
                pl, pt, pr, pb = (int(pad.get(k, 0)) for k in ("left", "top", "right", "bottom"))
                grown = any(od.doc.find(g) is not None for g in exclude)   # K2: an earlier candidate of this batch already grew the canvas
                w0, h0 = (od.doc.w - pl - pr, od.doc.h - pt - pb) if grown else (od.doc.w, od.doc.h)
                if grown:
                    comp = comp[pt:pt + h0, pl:pl + w0]                  # the picture the batch started from, not the grown canvas's empty strips
                plan = sides(outpaint_plan(w0, h0, pad, max_pixels=recipe.max_pixels))
                if plan.w == w0 and plan.h == h0:
                    raise ValueError("outpaint needs at least one side to grow")
                img, msk, strips = outpaint_inputs(comp, plan)
                out["alpha_mask"] = strips
                out["grown"] = grown
                out["source_size"] = (od.doc.w, od.doc.h)                # K: the finisher refuses a canvas changed while the job ran
            else:
                sel = od.selection
                if sel is None or not sel.any():
                    raise ValueError("inpaint needs a selection (the region to repaint)")
                mask = dilate(sel, recipe.expand) if recipe.expand else sel
                plan = plan_region(mask, od.doc.w, od.doc.h, recipe.margin_pct, recipe.min_size, max_pixels=recipe.max_pixels)
                if plan is None:
                    raise ValueError("the selection is empty")
                plan = sides(plan)
                img, msk = crop_inputs(comp, mask, plan)
                if recipe.mode == "remove" and recipe.prefill:      # D62: the hole content-aware filled before the engine sees it
                    if not native.available():
                        raise ValueError("the content-aware pre-fill needs the native extension (uv sync --project orchestrator --extra native)")
                    img = native.content_aware_fill(img, np.asarray(msk) > 127, seed=job.seed or 1)
                    job.log_tail.append("hole pre-filled by content-aware fill (CPU)")
                out["alpha_mask"] = mask
                out["context"] = np.ascontiguousarray(comp[plan.y:plan.y + plan.h, plan.x:plan.x + plan.w, :3])   # D47 / D48: the plate
            Image.fromarray(img, "RGB").save(tmp / "image.png")
            Image.fromarray(msk, "L").save(tmp / "mask.png")          # type: ignore[arg-type]
            out["mask_path"] = tmp / "mask.png"
        elif isinstance(recipe, Segment):
            # AI Select reads the whole visible composite at ≤ max_size; prompts are scaled into engine pixels
            plan = whole_plan(od.doc.w, od.doc.h, max_size=recipe.max_size)
            img, _ = crop_inputs(comp, None, plan)
            sx, sy = plan.ew / od.doc.w, plan.eh / od.doc.h
            out["points"] = [{"x": int(round(p["x"] * sx)), "y": int(round(p["y"] * sy)), "label": int(p.get("label", 1))} for p in recipe.points]
            out["box"] = [int(round(recipe.box[0] * sx)), int(round(recipe.box[1] * sy)), int(round(recipe.box[2] * sx)), int(round(recipe.box[3] * sy))] if recipe.box else None
            out["alpha_mask"] = None
            Image.fromarray(img, "RGB").save(tmp / "image.png")
        elif isinstance(recipe, I2I):
            if recipe.source == "active":
                node = od.doc.find(recipe.layer_id or "")
                px = od.pixels.get(recipe.layer_id or "")
                if node is None or px is None or not isinstance(node, RasterLayer):
                    raise ValueError("refine on the active layer needs a raster layer with pixels")
                plan = sides(layer_plan(node.x, node.y, int(px.shape[1]), int(px.shape[0])))
                img = np.ascontiguousarray(px[..., :3])
                if (plan.ew, plan.eh) != (plan.w, plan.h):
                    img = np.asarray(Image.fromarray(img).resize((plan.ew, plan.eh), Image.Resampling.LANCZOS))
                out["alpha_mask"] = np.ascontiguousarray(px[..., 3])
                out["context"] = np.ascontiguousarray(px[..., :3])                # D48: the layer as it was
            elif recipe.source == "selection":
                sel = od.selection
                if sel is None or not sel.any():
                    raise ValueError("refine on the selection needs a selection")
                plan = plan_region(sel, od.doc.w, od.doc.h, recipe.margin_pct, 0)
                if plan is None:
                    raise ValueError("the selection is empty")
                plan = sides(plan)
                img, _ = crop_inputs(comp, None, plan)
                out["alpha_mask"] = sel
                out["context"] = np.ascontiguousarray(comp[plan.y:plan.y + plan.h, plan.x:plan.x + plan.w, :3])
            else:
                plan = sides(whole_plan(od.doc.w, od.doc.h))
                img, _ = crop_inputs(comp, None, plan)
                out["alpha_mask"] = None
                out["context"] = np.ascontiguousarray(comp[..., :3])
            Image.fromarray(img, "RGB").save(tmp / "image.png")
        elif isinstance(recipe, Instruct):                                 # D151: the source at ≤ max_pixels; the result comes back at its size
            if recipe.source == "active":
                node = od.doc.find(recipe.layer_id or "")
                px = od.pixels.get(recipe.layer_id or "")
                if node is None or px is None or not isinstance(node, RasterLayer):
                    raise ValueError("an edit by instruction on the active layer needs a raster layer with pixels")
                plan = sides(layer_plan(node.x, node.y, int(px.shape[1]), int(px.shape[0]), max_pixels=recipe.max_pixels))
                img = np.ascontiguousarray(px[..., :3])
                if (plan.ew, plan.eh) != (plan.w, plan.h):
                    img = np.asarray(Image.fromarray(img).resize((plan.ew, plan.eh), Image.Resampling.LANCZOS))
                out["alpha_mask"] = np.ascontiguousarray(px[..., 3])         # the layer keeps its own alpha
            elif recipe.source == "selection":                               # D305: the model sees what is around it, and what is selected alone is changed
                sel = od.selection
                if sel is None or not sel.any():
                    raise ValueError("a change of the selection needs a selection")
                plan = sides(plan_region(sel, od.doc.w, od.doc.h, recipe.margin_pct, max_pixels=recipe.max_pixels))   # type: ignore[arg-type]
                img, _ = crop_inputs(comp, None, plan)
                out["alpha_mask"] = sel
                out["context"] = np.ascontiguousarray(comp[plan.y:plan.y + plan.h, plan.x:plan.x + plan.w, :3])
            else:
                plan = sides(whole_plan(od.doc.w, od.doc.h, max_pixels=recipe.max_pixels))
                img, _ = crop_inputs(comp, None, plan)
                out["alpha_mask"] = None
            Image.fromarray(img, "RGB").save(tmp / "image.png")
        elif isinstance(recipe, TakeApart):                                # D306: at the asked size; `take_apart` puts the layers on the picture as it is here
            if recipe.source == "active":
                node = od.doc.find(recipe.layer_id or "")
                px = od.pixels.get(recipe.layer_id or "")
                if node is None or px is None or not isinstance(node, RasterLayer):
                    raise ValueError("taking the active layer apart needs a layer with a picture in it")
                plan, picture = sized_plan(node.x, node.y, int(px.shape[1]), int(px.shape[0]), recipe.size), np.array(px)
            else:
                plan, picture = sized_plan(0, 0, od.doc.w, od.doc.h, recipe.size), np.array(comp)
            img = np.asarray(Image.fromarray(np.ascontiguousarray(picture[..., :3])).resize((plan.ew, plan.eh), Image.Resampling.LANCZOS))
            out["picture"] = picture
            Image.fromarray(img, "RGB").save(tmp / "image.png")
        else:
            if recipe.source == "active":
                node = od.doc.find(recipe.layer_id or "")
                px = od.pixels.get(recipe.layer_id or "")
                if node is None or px is None or not isinstance(node, RasterLayer):
                    raise ValueError("upscale of the active layer needs a raster layer with pixels")
                plan = layer_plan(node.x, node.y, int(px.shape[1]), int(px.shape[0]), max_size=0)
                Image.fromarray(px, "RGBA").save(tmp / "image.png")
                out["alpha_mask"] = np.ascontiguousarray(px[..., 3])         # C4: the engine returns RGB; the layer keeps its alpha
            else:
                plan = whole_plan(od.doc.w, od.doc.h, max_size=0)
                Image.fromarray(comp, "RGBA").save(tmp / "image.png")
                out["alpha_mask"] = np.ascontiguousarray(comp[..., 3])
        out["plan"] = plan
        out["image_path"] = tmp / "image.png"
        out.setdefault("source_size", (od.doc.w, od.doc.h))            # review K25: every paste-back is planned on this canvas
        return out

    inputs = await asyncio.wait_for(asyncio.to_thread(work), 300.0)      # B4: region preparation is bounded too
    plan: RegionPlan = inputs["plan"]
    inputs["image"] = await q.engine.client.upload_image(inputs["image_path"])
    if inputs.get("mask_path"):
        inputs["mask"] = await q.engine.client.upload_image(inputs["mask_path"])
    inputs["w"], inputs["h"] = plan.ew, plan.eh
    job.result["region"] = plan.to_dict()
    job.log_tail.append(f"region {plan.w}×{plan.h} at {plan.x},{plan.y} → engine {plan.ew}×{plan.eh} (×{plan.scale:.2f})")
    return inputs


# ---- M6 video jobs (11 §10): the frames in ----------------------------------------------------------------------------------------
async def prepare_reangle(job: JobRecord, recipe: Reangle, q: JobQueue) -> dict[str, Any]:
    """Upload the source asset as PNG (≤ 2048 px, the angles graph scales to 1 MP itself) and report its size for Klein's output latent."""
    a = q.catalogue.get(recipe.asset_id)
    src = q.catalogue.abs_path(a) if a else None
    if not src or not Path(src).is_file():
        raise ValueError(f"the source image ({recipe.asset_id}) is missing from the Catalogue")
    fitted = await asyncio.to_thread(fit_reference, q, Path(src), 2048, f"angle-{recipe.asset_id}")
    if reangle_method(recipe, q.app.settings.variant) == "views":      # D305: 2.1 reads a picture at sides of 32
        with Image.open(fitted) as im:
            k = (recipe.max_pixels / (im.width * im.height)) ** 0.5
            size = tuple(max(32, round(v * k / 32) * 32) for v in im.size)
            im.resize(size, Image.Resampling.LANCZOS).save(fitted, "PNG")
    with Image.open(fitted) as im:
        w, h = im.size
    name = await q.engine.client.upload_image(fitted)
    job.log_tail.append(f"source uploaded: {w}×{h}, move {recipe.move}, method {reangle_method(recipe, q.app.settings.variant)}")
    return {"image": name, "w": w, "h": h}


async def prepare_stage_shot(job: JobRecord, recipe: StageShot, q: JobQueue) -> dict[str, Any]:
    """Upload the pass the method takes as image 1 (the clay, or the pose map) as PNG at its own size — it was rendered at the recipe's."""
    key = stage_pass_for(recipe.method)
    aid = recipe.passes.get(key)
    a = q.catalogue.get(aid) if aid else None
    src = q.catalogue.abs_path(a) if a else None
    if not aid or not src or not Path(src).is_file():
        raise ValueError(f"the {key} pass ({aid or 'none'}) is missing from the Catalogue — render the passes first")
    fitted = await asyncio.to_thread(fit_reference, q, Path(src), 0, f"pass-{aid}")
    name = await q.engine.client.upload_image(fitted)
    job.log_tail.append(f"{key} pass uploaded: {a.w}×{a.h}, method {recipe.method}, model {stage_model_id(recipe, q.app.settings.variant)}")
    return {key: name}


async def model_sides(job: JobRecord, recipe: ModelJoints, q: JobQueue) -> Path:
    """S3 (D316): a 3D model drawn from all its sides, as one near-lossless video."""
    from ..model_joints import prepare
    from ..stages import encode_guide
    from ..tools.model_views import read
    a = q.catalogue.get(recipe.asset_id)
    src = Path(q.catalogue.abs_path(a)) if a is not None and a.kind == "mesh" else None
    if src is None or not src.is_file():
        raise ValueError("the 3D model is not in the project any more")
    folder = q.ws.temp_dir / "sides" / job.id
    out = folder / "sides.mp4"

    def work() -> None:
        frames = prepare(read(src), recipe, folder, lambda: q.check_cancel(job))
        encode_guide(frames, out, 8)
        for f in frames:
            unlink(f, missing_ok=True)
    q.progress(job, "drawing the model from its sides")
    await asyncio.to_thread(work)
    return out


async def prepare_matte(job: JobRecord, recipe: MatteSequence, q: JobQueue) -> dict[str, Any]:
    """D111 (PS5d): the layer's frames as one near-lossless video (the guide encoding), uploaded for LoadVideo. D174: a clip's master."""
    from ..finals import FinalStore
    from ..stages import encode_guide
    if recipe.clip_id:
        from ..clips import ClipStore
        clips = ClipStore(q.ws)
        rec = clips.get(recipe.clip_id)
        if rec is None:
            raise ValueError(f"the clip {recipe.clip_id} is gone")
        cframes = [clips.frame_path(rec.id, i) for i in range(rec.frames)]
        out = q.ws.temp_dir / "mattes" / f"clip-{rec.id}-{job.id}.mp4"
        await asyncio.to_thread(encode_guide, cframes, out, rec.fps)
        name = await q.engine.client.upload_image(out)
        job.log_tail.append(f"{len(cframes)} frames of {rec.id} uploaded for SAM 3 ({recipe.text!r})")
        return {"video": name}
    store = FinalStore(q.ws)
    f = store.get(recipe.final_id)
    layer = next((x for x in f.layers if x.id == recipe.layer_id), None) if f else None
    frames = sorted(store.pass_dir(recipe.final_id, recipe.layer_id, "window/frames" if layer is not None and layer.window else "frames").glob("*.png"))   # D163: matted in its window
    if not frames:
        raise ValueError(f"the layer {recipe.layer_id} has no frames to matte — perform it first")
    out = q.ws.temp_dir / "mattes" / f"{recipe.final_id}-{recipe.layer_id}-{job.id}.mp4"
    await asyncio.to_thread(encode_guide, frames, out, f.rate if f else 16)
    name = await q.engine.client.upload_image(out)
    job.log_tail.append(f"{len(frames)} frames of {recipe.layer_id} uploaded for SAM 3 ({recipe.text!r})")
    return {"video": name}


def _pad_rows_cols(a, py: int, px: int):
    """Edge-replicated padding at the bottom and the right (the picture stays at the origin; the finisher crops it back)."""
    import numpy as np
    if py:
        a = np.concatenate([a, np.repeat(a[-1:], py, axis=0)], axis=0)
    if px:
        a = np.concatenate([a, np.repeat(a[:, -1:], px, axis=1)], axis=1)
    return a


async def prepare_layer_pass(job: JobRecord, recipe: LayerPass, q: JobQueue) -> dict[str, Any]:
    """D118 (AE4a): the layer's active frames as one near-lossless video (the guide encoding) and its first frame as PNG, uploaded; for the
    creative pass the layer's Stage depth as a video too (its own depth pass, else the shot's — the max over every layer's inverse depth).
    The picture is padded to the model's cell (LTX's IC-LoRA wants an even latent height: 64 px) by edge rows / columns; the finisher crops.
    The face pass (AE4c) prepares its step instead (prepare_face_pass)."""
    import numpy as np
    from PIL import Image
    from ..finals import FinalStore
    from ..stages import encode_guide
    if recipe.preset in ("face", "lipsync"):
        return await prepare_face_pass(job, recipe, q)
    if recipe.frames:                                                  # K4c (proto03 14): a node's frames, no Final
        return await prepare_frames_pass(job, recipe, q)
    store = FinalStore(q.ws)
    f = store.get(recipe.final_id)
    if f is None:
        raise ValueError(f"the final {recipe.final_id} is not in the project")
    layer = next((x for x in f.layers if x.id == recipe.layer_id), None)
    step = next((p for p in f.processing if p.id == recipe.layer_id), None) if recipe.scope == "below" else None   # PO2a (R3): from a step
    if layer is None and step is None:
        raise ValueError(f"the final has no layer {recipe.layer_id}")
    name = layer.name if layer is not None else f"the step {recipe.layer_id}"
    extra: dict[str, Any] = {}
    if recipe.scope == "below":                                        # AE4e: the stack from this layer down, rendered apart, is the input
        frames, extra = await render_below(job, recipe, q, store, f)
    else:
        frames = sorted(store.frames_dir(recipe.final_id, recipe.layer_id).glob("*.png"))
    if len(frames) != f.frames:
        raise ValueError(f"the layer {name} has {len(frames)} frames, the final {f.frames} — make it first")
    if recipe.preset == "detail":                                      # D206 (PO3): DFR over the Post's picture at its (grown) size
        return await _prepare_detail(job, recipe, q, f, frames, extra)
    if recipe.preset == "repair":                                      # D207 (PO4a): VACE paints the area out at the work size
        return await _prepare_repair(job, recipe, q, f, frames, extra)
    if recipe.preset == "widen":                                       # D224 (PO4b): VACE paints room beyond the frame
        return await _prepare_widen(job, recipe, q, f, frames, extra)
    spec = registry.get(recipe.model_id)
    mult = 64 if recipe.preset == "creative" else int(spec.geometry.size_mult if spec and spec.geometry else 16)
    w, h = f.size["w"], f.size["h"]
    px, py = (-w) % mult, (-h) % mult
    tmp = q.ws.temp_dir / "passes" / f"{recipe.final_id}-{recipe.layer_id}-{job.id}"
    tmp.mkdir(parents=True, exist_ok=True)

    def padded(paths: list[Path], sub: str, mode: str = "RGB") -> list[Path]:
        if not (px or py):
            return paths
        d = tmp / sub
        d.mkdir(exist_ok=True)
        out = []
        for i, p in enumerate(paths):
            a = np.asarray(Image.open(p).convert(mode))
            q_ = d / f"{i:04d}.png"
            Image.fromarray(_pad_rows_cols(a, py, px)).save(q_)
            out.append(q_)
        return out
    rgb = await asyncio.to_thread(padded, frames, "rgb")
    await asyncio.to_thread(encode_guide, rgb, tmp / "in.mp4", f.rate)
    video = await q.engine.client.upload_image(tmp / "in.mp4")
    first = await q.engine.client.upload_image(rgb[0])
    inputs: dict[str, Any] = {"video": video, "first": first, "w": w + px, "h": h + py, "frames": len(frames), "fps": f.rate, "pad": [px, py], **extra}
    if recipe.preset == "creative":
        own = sorted(store.pass_dir(recipe.final_id, recipe.layer_id, "depth").glob("*.png"))
        if len(own) == f.frames:
            depth = own
        else:                                                              # the shot's depth: the nearest surface over every layer's pass
            dirs = [d for d in (store.pass_dir(recipe.final_id, x.id, "depth") for x in f.layers) if d.is_dir()]

            def compose() -> list[Path]:
                d_out = tmp / "depth_in"
                d_out.mkdir(exist_ok=True)
                out = []
                for i in range(f.frames):
                    acc = None
                    for d in dirs:
                        p = d / f"{i:04d}.png"
                        if p.is_file():
                            a = np.asarray(Image.open(p).convert("L"))
                            acc = a if acc is None else np.maximum(acc, a)
                    if acc is None:
                        raise ValueError("the final has no depth passes to lock the creative pass to")
                    p_ = d_out / f"{i:04d}.png"
                    Image.fromarray(np.repeat(acc[..., None], 3, axis=2)).save(p_)
                    out.append(p_)
                return out
            depth = await asyncio.to_thread(compose)
        depth = await asyncio.to_thread(padded, depth, "depth")
        await asyncio.to_thread(encode_guide, depth, tmp / "depth.mp4", f.rate)
        inputs["depth"] = await q.engine.client.upload_image(tmp / "depth.mp4")
    job.log_tail.append(f"{len(frames)} frames of {'the stack from ' + name + ' down' if recipe.scope == 'below' else name} uploaded for the {recipe.preset} pass at {recipe.strength:g}"
                        + (f" (padded {px}×{py})" if px or py else ""))
    return inputs


async def prepare_frames_pass(job: JobRecord, recipe: LayerPass, q: JobQueue) -> dict[str, Any]:
    """K4c (proto03 14): a pass over a node's frames — Detail and Repair as over the stack below (the frames are that picture), Clean up and
    Creative as over a layer (Creative locked to the depth the node was given); the size and rate the frames'. The finisher writes the result
    beside the job (`frames_pass_dir`), not into a Final."""
    from types import SimpleNamespace
    import numpy as np
    from ..stages import encode_guide
    frames = [q.ws.path / p for p in recipe.frames or []]
    missing = [p for p in frames if not p.is_file()]
    if missing:
        raise ValueError(f"{len(missing)} of the pass's {len(frames)} frames are not in the project (the first: {missing[0].name})")
    with Image.open(frames[0]) as im:
        w, h = im.size
    f = SimpleNamespace(id=f"frames-{job.id}", size={"w": w, "h": h}, frames=len(frames), rate=int(recipe.rate or 16))
    if recipe.preset == "detail":
        return await _prepare_detail(job, recipe, q, f, frames, {})
    if recipe.preset == "repair":
        return await _prepare_repair(job, recipe, q, f, frames, {})
    if recipe.preset == "widen":
        raise ValueError("Widen is a step of the Post (its layer grows beyond the frame), not a pass over a node's frames")
    spec = registry.get(recipe.model_id)
    mult = 64 if recipe.preset == "creative" else int(spec.geometry.size_mult if spec and spec.geometry else 16)
    px, py = (-w) % mult, (-h) % mult
    tmp = frames_pass_dir(q, job.id)
    tmp.mkdir(parents=True, exist_ok=True)

    def padded(paths: list[Path], sub: str, mode: str = "RGB") -> list[Path]:
        if not (px or py):
            return paths
        d = tmp / sub
        d.mkdir(exist_ok=True)
        out = []
        for i, p in enumerate(paths):
            with Image.open(p) as im:
                a = np.asarray(im.convert(mode))
            q_ = d / f"{i:04d}.png"
            Image.fromarray(_pad_rows_cols(a, py, px)).save(q_)
            out.append(q_)
        return out
    rgb = await asyncio.to_thread(padded, frames, "rgb")
    await asyncio.to_thread(encode_guide, rgb, tmp / "in.mp4", f.rate)
    inputs: dict[str, Any] = {"video": await q.engine.client.upload_image(tmp / "in.mp4"), "first": await q.engine.client.upload_image(rgb[0]),
                              "w": w + px, "h": h + py, "frames": len(frames), "fps": f.rate, "pad": [px, py]}
    if recipe.preset == "creative":
        depth = await asyncio.to_thread(padded, [q.ws.path / p for p in recipe.depth or []], "depth")
        await asyncio.to_thread(encode_guide, depth, tmp / "depth.mp4", f.rate)
        inputs["depth"] = await q.engine.client.upload_image(tmp / "depth.mp4")
    job.log_tail.append(f"{len(frames)} frames at {w}×{h} uploaded for the {recipe.preset} pass at {recipe.strength:g}" + (f" (padded {px}×{py})" if px or py else ""))
    return inputs


def frames_pass_dir(q: JobQueue, job_id: str) -> Path:
    """K4c: where a pass over a node's frames works and leaves its result (`out/`), for the node to take."""
    return q.ws.temp_dir / "passes" / f"frames-{job_id}"


def repair_work_size(w: int, h: int, px: int) -> tuple[int, int]:
    """D207: the size VACE works at — the Post's frame scaled to about `px` pixels (never up), each side a multiple of 16."""
    import math
    k = min(1.0, math.sqrt(px / float(w * h)))
    return max(16, round(w * k / 16) * 16), max(16, round(h * k / 16) * 16)


async def _prepare_repair(job: JobRecord, recipe: LayerPass, q: JobQueue, f: Any, frames: list[Path], extra: dict[str, Any]) -> dict[str, Any]:
    """D207 (PO4a): the stack below at the work size as VACE's control video, the area grey in every frame (E68f), its mask and a blank one
    (the led-in frames of a next piece are kept), the pieces; padded with the last frame to the last piece's end."""
    from ..stages import encode_guide
    from .graphs import repair_pieces
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.repair:
        raise ValueError(f"{recipe.model_id} does not repair")
    with Image.open(frames[0]) as im:
        W, H = im.size
    ww, wh = repair_work_size(W, H, int(spec.recipes.repair_px or 399360))
    x, y, aw, ah = (float(v) for v in (recipe.area or [0, 0, 0, 0]))
    sx, sy = ww / W, wh / H
    box = (int(x * sx), int(y * sy), int(round((x + aw) * sx)), int(round((y + ah) * sy)))
    pieces = repair_pieces(len(frames), int(spec.recipes.repair_piece or 81), int(spec.recipes.repair_lead or 9))
    total = max(s + n for s, n in pieces)
    tmp = q.ws.temp_dir / "passes" / f"{recipe.final_id}-repair-{job.id}"
    (tmp / "ctl").mkdir(parents=True, exist_ok=True)

    def write() -> list[Path]:
        from PIL import ImageDraw
        out = []
        for i in range(total):
            with Image.open(frames[min(i, len(frames) - 1)]) as im:
                c = im.convert("RGB").resize((ww, wh), Image.LANCZOS)
            ImageDraw.Draw(c).rectangle((box[0], box[1], box[2] - 1, box[3] - 1), fill=(127, 127, 127))
            p_ = tmp / "ctl" / f"{i:04d}.png"
            c.save(p_)
            out.append(p_)
        m = Image.new("RGB", (ww, wh), (0, 0, 0))
        ImageDraw.Draw(m).rectangle((box[0], box[1], box[2] - 1, box[3] - 1), fill=(255, 255, 255))
        m.save(tmp / "mask.png")
        Image.new("RGB", (ww, wh), (0, 0, 0)).save(tmp / "zero.png")
        return out
    ctl = await asyncio.to_thread(write)
    await asyncio.to_thread(encode_guide, ctl, tmp / "ctl.mp4", f.rate)
    video = await q.engine.client.upload_image(tmp / "ctl.mp4")
    mask = await q.engine.client.upload_image(tmp / "mask.png")
    zero = await q.engine.client.upload_image(tmp / "zero.png")
    job.log_tail.append(f"{len(frames)} frames of the stack from {recipe.layer_id} down at {W}×{H} → {ww}×{wh} for Repair, the area {box}, "
                        f"{len(pieces)} piece{'s' if len(pieces) != 1 else ''}")
    return {"video": video, "mask": mask, "zero": zero, "w": ww, "h": wh, "frames": len(frames), "fps": f.rate, "keep": len(frames),
            "pieces": [list(x) for x in pieces], "post_w": W, "post_h": H, **extra}


async def _prepare_widen(job: JobRecord, recipe: LayerPass, q: JobQueue, f: Any, frames: list[Path], extra: dict[str, Any]) -> dict[str, Any]:
    """D224 (PO4b, from E68f's outpaint): the canvas grown by the sides [left, top, right, bottom], the stack below pasted at its place and
    the room grey in every frame, scaled to VACE's work size; the mask white over the room; the pieces as Repair's."""
    from ..stages import encode_guide
    from .graphs import repair_pieces
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.repair:
        raise ValueError(f"{recipe.model_id} does not widen")
    with Image.open(frames[0]) as im:
        W, H = im.size
    l, t, r, b = (int(v) for v in (recipe.widen or [0, 0, 0, 0]))
    CW, CH = W + l + r, H + t + b
    ww, wh = repair_work_size(CW, CH, int(spec.recipes.repair_px or 399360))
    sx, sy = ww / CW, wh / CH
    box = (int(round(l * sx)), int(round(t * sy)), int(round((l + W) * sx)), int(round((t + H) * sy)))   # the picture's place at the work size
    pieces = repair_pieces(len(frames), int(spec.recipes.repair_piece or 81), int(spec.recipes.repair_lead or 9))
    total = max(s + n for s, n in pieces)
    tmp = q.ws.temp_dir / "passes" / f"{recipe.final_id}-widen-{job.id}"
    (tmp / "ctl").mkdir(parents=True, exist_ok=True)

    def write() -> list[Path]:
        from PIL import ImageDraw
        out = []
        for i in range(total):
            with Image.open(frames[min(i, len(frames) - 1)]) as im:
                pic = im.convert("RGB").resize((box[2] - box[0], box[3] - box[1]), Image.LANCZOS)
            c = Image.new("RGB", (ww, wh), (127, 127, 127))
            c.paste(pic, box[:2])
            p_ = tmp / "ctl" / f"{i:04d}.png"
            c.save(p_)
            out.append(p_)
        m = Image.new("RGB", (ww, wh), (255, 255, 255))
        ImageDraw.Draw(m).rectangle((box[0], box[1], box[2] - 1, box[3] - 1), fill=(0, 0, 0))
        m.save(tmp / "mask.png")
        Image.new("RGB", (ww, wh), (0, 0, 0)).save(tmp / "zero.png")
        return out
    ctl = await asyncio.to_thread(write)
    await asyncio.to_thread(encode_guide, ctl, tmp / "ctl.mp4", f.rate)
    video = await q.engine.client.upload_image(tmp / "ctl.mp4")
    mask = await q.engine.client.upload_image(tmp / "mask.png")
    zero = await q.engine.client.upload_image(tmp / "zero.png")
    job.log_tail.append(f"{len(frames)} frames of the stack from {recipe.layer_id} down at {W}×{H} → widened to {CW}×{CH} (left {l}, top {t}, right {r}, "
                        f"bottom {b}) → {ww}×{wh} for Widen, {len(pieces)} piece{'s' if len(pieces) != 1 else ''}")
    return {"video": video, "mask": mask, "zero": zero, "w": ww, "h": wh, "frames": len(frames), "fps": f.rate, "keep": len(frames),
            "pieces": [list(x) for x in pieces], "post_w": W, "post_h": H, **extra}


async def _prepare_detail(job: JobRecord, recipe: LayerPass, q: JobQueue, f: Any, frames: list[Path], extra: dict[str, Any]) -> dict[str, Any]:
    """D206 (PO3): the stack below, rendered at the Post's size (grown to the detail size when the step was asked), as one video — padded
    to LTX's 8n + 1 frames with its last frame (`keep`: the finisher trims them off again); at most the model's longest."""
    from ..stages import encode_guide
    spec = registry.get(recipe.model_id)
    cap = int(spec.recipes.detail_frames or 257) if spec else 257
    if len(frames) > cap:
        raise ValueError(f"Detail runs on at most {cap} frames; this shot has {len(frames)}")
    with Image.open(frames[0]) as im:
        w, h = im.size
    if w % 64 or h % 64:
        raise ValueError(f"the Post is {w}×{h}: Detail needs it at the detail size (multiples of 64) — the route grows it first")
    n = len(frames)
    m = n + (-(n - 1)) % 8
    tmp = q.ws.temp_dir / "passes" / f"{recipe.final_id}-detail-{job.id}"
    tmp.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(encode_guide, frames + [frames[-1]] * (m - n), tmp / "in.mp4", f.rate)
    video = await q.engine.client.upload_image(tmp / "in.mp4")
    job.log_tail.append(f"{n} frames of the stack from {recipe.layer_id} down at {w}×{h} uploaded for Detail" + (f" (padded to {m})" if m != n else ""))
    return {"video": video, "w": w, "h": h, "frames": m, "fps": f.rate, "keep": n, **extra}


async def render_below(job: JobRecord, recipe: LayerPass, q: JobQueue, store: Any, f: Any, pid: str | None = None) -> tuple[list[Path], dict[str, Any]]:
    """D118 (AE4e): the composition rendered with only the layers from this one down (a copy of the project with the layers above
    switched off, `effectcraft-cli render` on the CPU beside the idle engine — D113's on-demand render) into the processing layer's
    `in/`; the engine layers that went in and their signature ride along for the record."""
    from ..compositions import CompositionStore
    cs = CompositionStore(q.ws)
    c = cs.get(f)
    if c is None:
        raise ValueError("the final has no composition yet — make it first (Open in Final)")
    point = next((cl for cl in c.layers if cl.id == recipe.layer_id), None)          # PO2a (D204): a step may start from another step
    if point is None:
        raise ValueError(f"the composition has no layer for {recipe.layer_id}")
    pid = pid or store.next_processing_id(f, recipe.layer_id)                         # PO2a: every run a layer of its own (R1); D208: the face's from its take
    pdir = store.processing_dir(f.id, pid)
    frames, below, signature = await render_stack(job, q, f, c, point, pdir / "in")
    return frames, {"pid": pid, "below": below, "signature": signature}


async def render_stack(job: JobRecord, q: JobQueue, f: Any, c: Any, point: Any, in_dir: Path) -> tuple[list[Path], list[int], str]:
    """The composition rendered with only the layers from `point` down into `in_dir` (render_below's render; FB0: the Frames bench opens
    the stack at a layer the same way). Returns the frames, the engine layers that went in and their signature."""
    import subprocess
    from ..compositions import CompositionStore
    from ..effectcraft import render_argv
    from ..fsio import utc_now
    cs = CompositionStore(q.ws)
    shutil.rmtree(in_dir, ignore_errors=True)
    in_dir.mkdir(parents=True)
    tmp_proj = cs.folder(f.id) / f"comp.below.{job.id}.ecproj"
    below, signature = await asyncio.to_thread(cs.below_copy, f, point.layer, tmp_proj)
    q.progress(job, f"rendering the stack from {point.name} down")
    argv = render_argv(q.app.settings.effectcraft, tmp_proj, c.comp, in_dir / "f_[####].png")
    env = {**os.environ, "RAYON_NUM_THREADS": str(q.app.settings.effectcraft.threads), "WGPU_BACKEND": "vulkan"}
    log_path = q.app.logs_dir / f"below-{job.id}.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)

    def run() -> int:
        with log_path.open("ab") as lf:
            lf.write(f"==== launch {utc_now()} job {job.id} {' '.join(argv)}\n".encode("utf-8"))
            lf.flush()
            return subprocess.run(argv, stdout=lf, stderr=subprocess.STDOUT, env=env, timeout=1800).returncode
    try:
        rc = await asyncio.to_thread(run)
    finally:
        unlink(tmp_proj, missing_ok=True)
    if rc != 0:
        tail = log_path.read_text(encoding="utf-8", errors="replace").strip()[-400:]
        raise ValueError(f"effectcraft-cli render of the stack below failed ({rc}): {tail}")
    frames = sorted(in_dir.glob("*.png"))
    if len(frames) != f.frames:
        raise ValueError(f"the render of the stack below wrote {len(frames)} frames, the final has {f.frames}")
    job.log_tail.append(f"the stack from {point.name} down rendered: {len(below)} layer(s), {len(frames)} frames")
    return frames, below, signature


class FramesPlace:
    """K4c-2 (proto03 14): what the Final and its store give the face chain, for a node's frames — the frames, their size, rate and count, the
    node's folder (`into`'s parent: `work/` beside the result). Nothing of a Final is read or written."""

    def __init__(self, ws: Any, recipe: LayerPass) -> None:
        from types import SimpleNamespace
        self.ws = ws
        self.frames = [ws.path / p for p in recipe.frames or []]
        missing = [p for p in self.frames if not p.is_file()]
        if missing:
            raise ValueError(f"{len(missing)} of the face's {len(self.frames)} frames are not in the project")
        with Image.open(self.frames[0]) as im:
            w, h = im.size
        self.dir = (ws.path / (recipe.into or "")).parent
        self.out = ws.path / (recipe.into or "")
        self.f = SimpleNamespace(id="frames", size={"w": w, "h": h}, frames=len(self.frames), rate=int(recipe.rate or 16), layers=[], processing=[], revision=0)


def face_dirs(store: Any, f: Any, recipe: LayerPass) -> tuple[Path, Path]:
    """The face pass's take folder and its work folder: on a character layer `passes/<take>/` (AE4c); over everything below (D208) the
    step's own processing folder, named after the take (`proc_<take's hex>`); K4c-2: over a node's frames, the node's folder."""
    step = recipe.step
    assert step is not None
    if isinstance(store, FramesPlace):
        return store.dir, store.dir / "work"
    if recipe.scope == "below":
        d = store.processing_dir(f.id, "proc_" + step.take_id.split("_", 1)[-1])
    else:
        d = store.pass_dir(f.id, recipe.layer_id, f"passes/{step.take_id}")
    return d, d / "work"


async def _prepare_face_read(job: JobRecord, recipe: LayerPass, q: JobQueue, store: Any, f: Any, work: Path) -> dict[str, Any]:
    """D208 (PO5b): the face over everything below, its first step — the stack from the picked point down rendered into the step's `in/`
    (render_below, the step's id from the take), uploaded as one video for SDPose; the character's picture too when the author gave one
    (fitted ≤ 2048, kept as `work/ref_src.png` so the finisher crops the head SDPose finds in it)."""
    from ..stages import encode_guide
    step = recipe.step
    assert step is not None
    pid = face_dirs(store, f, recipe)[0].name
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    if isinstance(store, FramesPlace):                                 # K4c-2: the node's frames are the picture
        frames, extra = store.frames, {}
    else:
        frames, extra = await render_below(job, recipe, q, store, f, pid)
    with Image.open(frames[0]) as im:
        w, h = im.size
    tmp = q.ws.temp_dir / "passes" / f"{recipe.final_id}-faceread-{job.id}"
    tmp.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(encode_guide, frames, tmp / "in.mp4", f.rate)
    inputs: dict[str, Any] = {"stage": "read", "video": await q.engine.client.upload_image(tmp / "in.mp4"), "frames": len(frames), "w": w, "h": h, "fps": f.rate,
                              "ref": None, **extra}
    if recipe.ref_asset:
        a = q.catalogue.get(recipe.ref_asset)
        src = q.catalogue.abs_path(a) if a else None
        if not src or not Path(src).is_file() or (a is not None and a.kind != "image"):
            raise ValueError(f"the character's picture ({recipe.ref_asset}) is missing from the Bin")
        fitted = await asyncio.to_thread(fit_reference, q, Path(src), 2048, f"faceref-{recipe.ref_asset}")
        await asyncio.to_thread(shutil.copyfile, fitted, work / "ref_src.png")
        inputs["ref"] = await q.engine.client.upload_image(work / "ref_src.png")
    job.log_tail.append(f"{len(frames)} frames of the stack from {recipe.layer_id} down at {w}×{h} uploaded for the face's read"
                        + (" with the character's picture" if inputs["ref"] else ""))
    return inputs


async def prepare_face_pass(job: JobRecord, recipe: LayerPass, q: JobQueue) -> dict[str, Any]:
    """D118 (AE4c, from E29b): one step of the face pass. The first step writes the take's plan under `passes/<take>/work/`: the head boxes
    from the layer's keypoints, the Animate batches (finals.plan_batches), the reference's head crop (the placed reference, else the
    layer's first shown frame), the pose pass cropped to the head as one video, and for Lip-sync the line windows (heads.windows) with
    their audio cut from the lines' files. A `face_video` step uploads the head crop and its window's audio for the S2V talking head; a
    `head` step uploads the pose crop video, the head crop, the face video composed from the talking heads (the reference's head where no
    line plays) and the previous batch's last frames to carry the motion."""
    from PIL import Image
    from ..compositions import CompositionStore
    from ..finals import CARRY, FinalStore, plan_batches
    from ..fsio import atomic_write_json, read_json
    from ..heads import CROP, box_crop, slice_audio, windows
    from ..stages import encode_guide
    step = recipe.step
    if step is None:
        raise ValueError("the face pass runs in steps")
    if recipe.frames:                                                  # K4c-2: over a node's frames — the node's folder, no Final
        place = FramesPlace(q.ws, recipe)
        store, f, layer, below, name = place, place.f, None, True, "the frames"
        work = face_dirs(place, f, recipe)[1]
        if step.stage == "read":
            return await _prepare_face_read(job, recipe, q, place, f, work)
    else:
        store = FinalStore(q.ws)
        f = store.get(recipe.final_id)
        if f is None:
            raise ValueError(f"the final {recipe.final_id} is not in the project")
        layer = next((x for x in f.layers if x.id == recipe.layer_id), None)
        below = recipe.scope == "below"                                   # D208 (PO5b): over everything below, on the person picked
        if layer is None and not (below and any(p.id == recipe.layer_id for p in f.processing)):
            raise ValueError(f"the final has no layer {recipe.layer_id}")
        name = layer.name if layer is not None else "the step below"
        work = face_dirs(store, f, recipe)[1]
        if below and step.stage == "read":
            return await _prepare_face_read(job, recipe, q, store, f, work)
    root = store.dir if isinstance(store, FramesPlace) else store.folder(f.id)
    work.mkdir(parents=True, exist_ok=True)
    plan_p = work / "plan.json"
    if not plan_p.is_file():
        if below:
            raise ValueError("the face's read step left no plan — run the face again")

        def first() -> dict[str, Any]:
            kps = store.keypoints(f.id, layer.id)
            if len(kps) < f.frames:
                raise ValueError(f"{layer.name} has keypoints for {len(kps)} of {f.frames} frames — the face pass tracks the head from them")
            base_dir = store.frames_dir(f.id, layer.id)
            base = sorted(base_dir.glob("*.png"))
            if len(base) != f.frames:
                raise ValueError(f"{layer.name} has {len(base)} frames, the final {f.frames} — make it first")
            matte_dir = store.matte_dir(f.id, layer.id)
            w, h = f.size["w"], f.size["h"]
            from ..boxes import layer_heads
            boxes = layer_heads(layer, kps, f.frames, w, h, recipe.head)    # D165: the author's head keys, or the tracked boxes (D238: the pass's head)
            if boxes is None:
                raise ValueError(f"{layer.name}'s head box was removed by hand — add it back in Performance's Windows view")
            placed = root / layer.id / "reference.png"
            ref_src = placed if placed.is_file() else base[0]
            ref_box = boxes[0]
            if placed.is_file() and layer.window:                           # D163: its reference is placed in its window — the same region there
                wx, wy, ws_ = layer.window[0]
                ref_box = (round((boxes[0][0] - wx) * ws_), round((boxes[0][1] - wy) * ws_), max(1, round(boxes[0][2] * ws_)))
            box_crop(Image.open(ref_src).convert("RGB"), ref_box).save(work / "ref_head.png")
            pose = sorted(store.pass_dir(f.id, layer.id, "pose").glob("*.png"))
            if len(pose) != f.frames:
                raise ValueError(f"{layer.name} has no pose pass for every frame")
            pd = work / "pose_head"
            pd.mkdir(exist_ok=True)
            crops = []
            for i, (p_, b) in enumerate(zip(pose, boxes)):
                q_ = pd / f"{i:04d}.png"
                box_crop(Image.open(p_).convert("RGB"), b).save(q_)
                crops.append(q_)
            encode_guide(crops, work / "pose_head.mp4", f.rate)
            wins: list[dict[str, Any]] = []
            if recipe.preset == "lipsync":
                cs = CompositionStore(q.ws)
                c = cs.get(f)
                timing = [t for t in (cs.audio_timing(f, c) if c else []) if t.get("final_layer") == layer.id and t.get("path")]
                if not timing:
                    raise ValueError(f"no line is attached to {layer.name} — attach one in the Layers toolbar first")
                wins = windows(timing, f.rate, f.frames)
                for wnd in wins:
                    slice_audio(Path(wnd["path"]), float(wnd["file_t0"]), wnd["frames"] / f.rate, work / f"line_{wnd['k']}.wav")
                    wnd.pop("path", None)
            return {"schema_version": 1, "boxes": boxes, "batches": plan_batches(f.frames), "windows": wins, "base": base_dir.relative_to(root).as_posix(),
                    "matte": matte_dir.relative_to(root).as_posix() if len(list(matte_dir.glob("*.png"))) == f.frames else None,
                    "ref": "reference" if ref_src == placed else "frame 0", "w": w, "h": h, "rate": f.rate}
        plan = await asyncio.to_thread(first)
        atomic_write_json(plan_p, plan)
    plan = read_json(plan_p)
    up = q.engine.client.upload_image
    if step.stage == "face_video":
        wins = plan["windows"]
        if step.k >= len(wins):
            raise ValueError(f"the plan has {len(wins)} line window(s), not a window {step.k}")
        wnd = wins[step.k]
        inputs: dict[str, Any] = {"stage": "face_video", "k": step.k, "of": len(wins), "ref": await up(work / "ref_head.png"), "audio": await up(work / f"line_{step.k}.wav"),
                                  "w": CROP, "h": CROP, "frames": int(wnd["frames"]), "offset": 0, "fps": f.rate}
        job.log_tail.append(f"line window {step.k + 1} of {len(wins)}: {wnd['frames']} frames of the head of {name} for the talking head")
        return inputs
    batches = plan["batches"]
    if step.k >= len(batches):
        raise ValueError(f"the plan has {len(batches)} batch(es), not a batch {step.k}")
    batch = batches[step.k]
    inputs = {"stage": "head", "k": step.k, "of": len(batches), "pose": await up(work / "pose_head.mp4"), "ref": await up(work / "ref_head.png"), "face": None, "carry": [],
              "w": CROP, "h": CROP, "frames": int(batch["frames"]), "offset": int(batch["offset"]), "fps": f.rate}
    if recipe.preset == "lipsync":
        face_mp4 = work / "face.mp4"
        if not face_mp4.is_file():

            def compose() -> None:                                       # the talking heads in their windows, the reference's head elsewhere
                d = work / "face_all"
                d.mkdir(exist_ok=True)
                ref = work / "ref_head.png"
                src = [ref] * f.frames
                for wnd in plan["windows"]:
                    heads = sorted((work / "face" / str(wnd["k"])).glob("*.png"))
                    for j, i in enumerate(range(int(wnd["f0"]), int(wnd["f1"]))):
                        if j < len(heads):
                            src[i] = heads[j]
                out = []
                for i, p_ in enumerate(src):
                    q_ = d / f"{i:04d}.png"
                    shutil.copyfile(p_, q_)
                    out.append(q_)
                encode_guide(out, face_mp4, f.rate)
            await asyncio.to_thread(compose)
        inputs["face"] = await up(face_mp4)
    if step.k > 0:
        prev = sorted((work / "head" / str(step.k - 1)).glob("*.png"))[-CARRY:]
        if len(prev) != CARRY:
            raise ValueError(f"batch {step.k - 1} left {len(prev)} frames to carry, not {CARRY}")
        cd = work / "carry"
        cd.mkdir(exist_ok=True)
        def rgb_copies() -> list[Path]:                                  # RGB copies: LoadImage would read the matte as the mask (V20: off the loop)
            out = []
            for i, p_ in enumerate(prev):
                q_ = cd / f"{step.k:02d}_{i}.png"
                Image.open(p_).convert("RGB").save(q_)
                out.append(q_)
            return out
        for q_ in await asyncio.to_thread(rgb_copies):
            inputs["carry"].append(await up(q_))
    job.log_tail.append(f"head batch {step.k + 1} of {len(batches)}: {batch['frames']} frames of the head crop of {name} from frame {batch['offset']}"
                        + (" with the talking head as the face" if inputs["face"] else ""))
    return inputs


async def prepare_keypoints(job: JobRecord, recipe: Keypoints, q: JobQueue) -> dict[str, Any]:
    """CA1b: upload the image as PNG (≤ 2048 px: SDPose crops each person box itself). RG1 (E62 a): with an inset, the picture shrunk into
    its canvas is uploaded too — SDPose reads that one, the matte the picture itself."""
    a = q.catalogue.get(recipe.asset_id)
    src = q.catalogue.abs_path(a) if a else None
    if not src or not Path(src).is_file() or (a is not None and a.kind != "image"):
        raise ValueError(f"the image ({recipe.asset_id}) is missing from the Catalogue")
    if recipe.crop:                                                          # E83 (D228): that part alone, sized up
        fitted = await asyncio.to_thread(crop_image, q, Path(src), recipe.crop, f"kp-{recipe.asset_id}", recipe.crop_px)
        job.log_tail.append(f"read closer: {round(recipe.crop[2])} × {round(recipe.crop[3])} px at {recipe.crop_px} px")
    else:
        fitted = await asyncio.to_thread(fit_reference, q, Path(src), 2048, f"kp-{recipe.asset_id}")
    out = {"image": await q.engine.client.upload_image(fitted)}
    if recipe.inset < 0.999:
        shrunk = await asyncio.to_thread(inset_image, fitted, recipe.inset)
        out["read"] = await q.engine.client.upload_image(shrunk)
        job.log_tail.append(f"read shrunk to {round(recipe.inset * 100)} % of its canvas" + ("" if recipe.boxes else ", without person boxes"))
    return out


KEYPOINTS_CROP = 768                                                         # E83: a crop read at this size


def crop_image(q: JobQueue, src: Path, crop: list[float], key: str, size: int = KEYPOINTS_CROP) -> Path:
    """E83 (D228): the picture's part `crop` (x, y, w, h in its pixels; what falls outside its canvas filled with the colour of its top
    rows, its plain ground) sized up to KEYPOINTS_CROP px on its longer side, as PNG."""
    out_dir = q.ws.temp_dir / "refs"
    out_dir.mkdir(parents=True, exist_ok=True)
    x0, y0, w, h = (round(float(v)) for v in crop)
    out = out_dir / f"{key}-crop{x0}_{y0}_{w}_{h}-{size}.png"
    with Image.open(src) as im:
        im = im.convert("RGB")
        a = np.asarray(im)
        bg = tuple(int(x) for x in np.median(a[: max(1, min(4, a.shape[0]))].reshape(-1, 3), axis=0))
        part = Image.new("RGB", (max(1, w), max(1, h)), bg)
        l, t, r, b = max(0, x0), max(0, y0), min(im.width, x0 + w), min(im.height, y0 + h)
        if r > l and b > t:                                                  # a box wholly off the picture: its ground alone
            part.paste(im.crop((l, t, r, b)), (l - x0, t - y0))
        k = size / max(part.width, part.height)                            # D234: the rack's size (KEYPOINTS_CROP by default)
        part.resize((max(1, round(part.width * k)), max(1, round(part.height * k))), Image.LANCZOS).save(out, "PNG")
    return out


def inset_image(src: Path, inset: float) -> Path:
    """RG1 (E62 a): the picture shrunk to `inset` of its canvas, centred on the median colour of its top and bottom rows (its plain ground) —
    hands.unshrink maps the points read on it back."""
    out = src.with_name(f"{src.stem}-in{round(inset * 100)}.png")
    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        a = np.asarray(im)
        bg = tuple(int(x) for x in np.median(np.concatenate([a[0], a[-1]]), axis=0))
        canvas = Image.new("RGB", (w, h), bg)
        small = im.resize((round(w * inset), round(h * inset)), Image.LANCZOS)
        canvas.paste(small, ((w - small.width) // 2, (h - small.height) // 2))
        canvas.save(out, "PNG")
    return out


async def upload_sides(sides: dict[str, str], q: JobQueue) -> dict[str, str]:
    """D282: each side's picture uploaded as PNG (≤ 2048 px) → {side: the engine's name}."""
    out: dict[str, str] = {}
    for k, aid in sides.items():
        a = q.catalogue.get(aid)
        src = q.catalogue.abs_path(a) if a else None
        if a is None or not src or not Path(src).is_file() or a.kind != "image":
            raise ValueError(f"the {k} picture ({aid}) is missing from the Bin")
        out[k] = await q.engine.client.upload_image(await asyncio.to_thread(fit_reference, q, Path(src), 2048, f"side-{aid}"))
    return out


async def prepare_mesh(job: JobRecord, recipe: ImageToMesh, q: JobQueue) -> dict[str, Any]:
    """Upload the source photo as PNG (≤ 2048 px; the graph crops to the cut-out at 1024 itself)."""
    a = q.catalogue.get(recipe.asset_id)
    src = q.catalogue.abs_path(a) if a else None
    if not src or not Path(src).is_file() or (a is not None and a.kind != "image"):
        raise ValueError(f"the source image ({recipe.asset_id}) is missing from the Catalogue")
    fitted = await asyncio.to_thread(fit_reference, q, Path(src), 2048, f"mesh-{recipe.asset_id}")
    name = await q.engine.client.upload_image(fitted)
    job.log_tail.append(f"source uploaded: {a.w}×{a.h}, {recipe.resolution} / {recipe.faces} faces")
    return {"image": name, "sides": await upload_sides(recipe.sides, q)}      # type: ignore[arg-type]


async def prepare_panorama(job: JobRecord, recipe: Panorama, q: JobQueue) -> dict[str, Any]:
    """D279: the canvas a panorama is painted on and the mask of what is painted, made on the CPU and uploaded; the arrays are kept for the
    finisher, which lays what is kept back over the result."""
    if recipe.step == "words":
        return {}
    a = q.catalogue.get(recipe.asset_id or "")
    src = q.catalogue.abs_path(a) if a else None
    if not src or not Path(src).is_file() or a is None or a.kind != "image":
        raise ValueError(f"the {'photograph' if recipe.step == 'around' else 'panorama'} ({recipe.asset_id}) is missing from the Bin")
    out: dict[str, Any] = await asyncio.to_thread(panorama.prepared, recipe, Path(src))
    tmp = q.ws.temp_dir / "panorama"

    def write() -> tuple[Path, Path]:
        tmp.mkdir(parents=True, exist_ok=True)
        ip, mp = tmp / f"loom2pano-{job.id}.png", tmp / f"loom2pano-{job.id}-mask.png"
        Image.fromarray(out["canvas"].clip(0, 255).astype(np.uint8)).save(ip, "PNG")
        Image.fromarray((out["mask"] * 255).astype(np.uint8)).convert("RGB").save(mp, "PNG")
        return ip, mp
    ip, mp = await asyncio.to_thread(write)
    try:
        out["image"], out["mask_name"] = await q.engine.client.upload_image(ip), await q.engine.client.upload_image(mp)
    finally:
        for x in (ip, mp):
            unlink(x, missing_ok=True)
    job.log_tail.append(f"the {'photograph laid in' if recipe.step == 'around' else 'picture turned'}: {float(out['mask'].mean()) * 100:.0f} % of {recipe.width}×{recipe.width // 2} is painted")
    return out


async def prepare_set(job: JobRecord, recipe: ImageToSet, q: JobQueue) -> dict[str, Any]:
    """SC3: upload the picture as PNG (≤ 2048 px — MoGe reads it at its own working size; the relief's texture is this upload)."""
    a = q.catalogue.get(recipe.asset_id)
    src = q.catalogue.abs_path(a) if a else None
    if not src or not Path(src).is_file() or (a is not None and a.kind != "image"):
        raise ValueError(f"the picture ({recipe.asset_id}) is missing from the Catalogue")
    fitted = await asyncio.to_thread(fit_reference, q, Path(src), 2048, f"set-{recipe.asset_id}")
    name = await q.engine.client.upload_image(fitted)
    job.log_tail.append(f"picture uploaded: {a.w}×{a.h}, relief {recipe.relief}, lens {recipe.lens_deg or 'MoGe'}")
    return {"image": name, "w": a.w, "h": a.h}


async def prepare_i2v(job: JobRecord, recipe: I2V, q: JobQueue) -> dict[str, Any]:
    """Upload the start, end and beat frames as PNG (the graph's ImageScale fits them to the clip size)."""
    names: dict[str, Any] = {"beats": {}}

    async def up(asset_id: str, what: str) -> str:
        a = q.catalogue.get(asset_id)
        src = q.catalogue.abs_path(a) if a else None
        if not src or not Path(src).is_file():
            raise ValueError(f"the {what} frame ({asset_id}) is missing from the Catalogue")
        fitted = await asyncio.to_thread(fit_reference, q, Path(src), 0, f"i2v-{asset_id}")
        return await q.engine.client.upload_image(fitted)

    spec = registry.get(recipe.model_id)
    if spec is not None and spec.recipes.animate and recipe.start_fit != "crop":   # CN4 (E19): the reference fitted inside the clip, never cropped; S3b: unless it is the clip's first picture
        a = q.catalogue.get(recipe.start_asset)
        src = q.catalogue.abs_path(a) if a else None
        if not src or not Path(src).is_file():
            raise ValueError(f"the reference image ({recipe.start_asset}) is missing from the Catalogue")
        from .graphs import animate_pad_size
        w, h = animate_pad_size(recipe)
        padded = await asyncio.to_thread(pad_reference, q, Path(src), w, h, f"anim-{recipe.start_asset}")
        names["start"] = await q.engine.client.upload_image(padded)
        job.log_tail.append(f"reference padded into {w}×{h}")
    elif recipe.references:                                            # D278 (KY7): the pictures whole, in the order the words count them; no start
        names["start"] = ""
        names["references"] = [await up(r.asset_id, f"reference {i + 1}") for i, r in enumerate(recipe.references)]
        job.log_tail.append(f"{len(recipe.references)} reference picture(s) uploaded")
    else:
        names["start"] = await up(recipe.start_asset, "start")
    names["end"] = await up(recipe.end_asset, "end") if recipe.end_asset else None
    for b in recipe.beats:
        names["beats"][b.asset_id] = await up(b.asset_id, f"beat {b.frame}")
    if recipe.guide:                                                   # ST4: the pass sequence (an mp4 asset) goes up as it is — LoadVideo reads it by name
        a = q.catalogue.get(recipe.guide.asset_id)
        src = q.catalogue.abs_path(a) if a else None
        if not src or not Path(src).is_file() or a is None or a.kind != "video":
            raise ValueError(f"the {recipe.guide.kind} guide ({recipe.guide.asset_id}) is missing from the Catalogue — render the sequence first")
        names["guide"] = await q.engine.client.upload_image(Path(src))
        job.log_tail.append(f"{recipe.guide.kind} guide uploaded: {a.frames} frames @ {a.fps} fps")
    if recipe.extend_from and recipe.extend_from.lead > 1:              # D88 XE: the previous clip's last frames as an mp4 for LoadVideo
        from ..clips import ClipStore
        clips = ClipStore(q.ws)
        prev = clips.get(recipe.extend_from.clip_id)
        if prev is None:
            raise ValueError(f"the clip to extend ({recipe.extend_from.clip_id}) is gone")
        out = q.ws.temp_dir / "lead" / f"lead-{job.id}.mp4"
        await asyncio.to_thread(clips.encode_tail, prev, recipe.extend_from.lead, out)
        names["lead"] = await q.engine.client.upload_image(out)
        job.log_tail.append(f"lead-in: the last {recipe.extend_from.lead} frames of {prev.id}")
    chain = recipe.chain
    if chain and chain.clip_id:                                        # D111 (PS5c): the previous batch's last frames, as PNGs for LoadImage
        from ..clips import ClipStore
        clips = ClipStore(q.ws)
        prev = clips.get(chain.clip_id)
        if prev is None:
            raise ValueError(f"the previous batch ({chain.clip_id}) is gone")
        n = chain.carry
        names["carry"] = [await q.engine.client.upload_image(clips.frame_path(prev.id, i)) for i in range(prev.frames - n, prev.frames)]
        job.log_tail.append(f"carried on: the last {n} frames of {prev.id}, the pose guide from frame {chain.offset}")
    if recipe.audio:                                                   # D88 XL: the line as it is (a WAV master); LoadAudio reads it by name
        a = q.catalogue.get(recipe.audio.asset_id)
        src = q.catalogue.abs_path(a) if a else None
        if not src or not Path(src).is_file():
            raise ValueError(f"the line ({recipe.audio.asset_id}) is missing from the Catalogue")
        names["audio"] = await q.engine.client.upload_image(Path(src))
        job.log_tail.append(f"line uploaded: {a.duration_s} s")
    if recipe.start_asset:
        job.log_tail.append("frames uploaded: start" + (", end" if names["end"] else "") + (f", {len(recipe.beats)} beat(s)" if recipe.beats else ""))
    return names


def wall_since(t0: float) -> float:
    return round(time.time() - t0, 1)
