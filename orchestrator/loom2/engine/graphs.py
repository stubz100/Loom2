"""Recipe → ComfyUI API graph (06 §3b, the recipe compiler). One builder per recipe kind; every builder resolves
roster ids through the `Roster`, never types a file name, and the result is contract-checked against
`/object_info` before submission. M3: T2I on FLUX.2 dev (JSON through the Mistral template) and Klein (prose),
with Turbo / LoRA chains, reference images and an exact serialisation preview (09 §3a).
"""
from __future__ import annotations

import copy
import hashlib
import json
import re
from pathlib import Path
from dataclasses import dataclass, field
from typing import Any

from ..recipes import (FLUX2_SCHEDULE, EnhanceWords, SAMPLERS, SCHEDULERS, TE_DEVICES, WEIGHT_DTYPES, T2I, I2I, ImageToMesh, ModelJoints, ReadPeople, FrameSides, ImageToSet, Panorama, RefImage, Inpaint, Instruct, Keypoints, LayerPass, MatteSequence, AssembleFinal, CompRender, CountPeople, FramesOpen, FramesWords, FilmClip, I2V, LoraRef, Reangle, RefImage, Render, Segment, StageShot, TakeApart, TrainLora, TTS, Upscale,
                       HEIGHTS, MOVE_VIEWS, TURNS, Height, inpaint_model_id, reangle_method, reangle_model_id, segment_model_id, stage_model_id)
from ..edit_ai import plan_tiles
from .. import clay_picture, look, panorama
from ..colour_names import in_words as colours_in_words
from ..sentences import called, renamed, with_looks
from ..models import registry
from ..models.spec import ModelSpec
from ..roster import Roster, ROSTER_BY_ID
from .contract import check_graph, resolve_names
from .image_families import family


def image_spec(model_id: str, what: str = "T2I preset") -> ModelSpec:
    """D65: the spec of an image model (the FLUX.2 family; D89's creative families) — a CompileError for anything else."""
    spec = registry.get(model_id)
    if spec is None or spec.graph not in registry.IMAGE_GRAPHS:
        raise CompileError(f"no {what} for model '{model_id}'")
    return spec


def te_options(spec: ModelSpec) -> list[str]:
    """The spec's encoder first, then its alternates (D31) — the order the panels list them in."""
    return [spec.roles.te.default, *spec.roles.te.alternates] if spec.roles.te else []


def te_alternates() -> dict[str, list[str]]:
    """{default encoder: alternates} across the image models (/capabilities.te_alternates)."""
    out: dict[str, list[str]] = {}
    for spec in registry.image_specs():
        if spec.roles.te and spec.roles.te.alternates:
            out.setdefault(spec.roles.te.default, list(spec.roles.te.alternates))
    return out


def te_label(te_id: str) -> str | None:
    for spec in registry.image_specs():
        if spec.roles.te and te_id in spec.roles.te.labels:
            return spec.roles.te.labels[te_id]
    return None


def resolve_te_id(spec: ModelSpec, te_id: str | None) -> str:
    """The spec's encoder, or a listed alternate — anything else (the 4B encoder on a 9B model, say) fails here as a
    CompileError, not minutes later as a shape error inside the engine."""
    assert spec.roles.te is not None
    if te_id is None or te_id == spec.roles.te.default:
        return spec.roles.te.default
    if te_id not in spec.roles.te.alternates:
        raise CompileError(f"text encoder {te_id!r} does not pair with this model (it takes {spec.roles.te.default} or {spec.roles.te.alternates})")
    return te_id


def recipe_te_id(recipe: T2I | I2I | Inpaint | Upscale | StageShot, variant: str = "full") -> str | None:
    """The encoder a FLUX.2-family recipe will load (None for recipes without one); raises CompileError on a bad override."""
    if isinstance(recipe, Inpaint):
        mid = inpaint_model_id(recipe, variant)
    elif isinstance(recipe, Upscale):
        if not recipe.refine:
            return None
        mid = recipe.refine_model_id
    elif isinstance(recipe, (T2I, I2I)):
        mid = recipe.model_id
    elif isinstance(recipe, StageShot):
        mid = stage_model_id(recipe, variant)                             # ST3: the model the method runs in this build
    else:
        return None
    spec = registry.get(mid)
    return None if spec is None or spec.roles.te is None or spec.graph not in registry.IMAGE_GRAPHS else resolve_te_id(spec, recipe.te_id)


def _te_loader(te_name: str, te_device: str | None, clip_type: str = "flux2") -> dict[str, Any]:
    """Core CLIPLoader for safetensors; ComfyUI-GGUF's CLIPLoaderGGUF for a .gguf (no device input — it loads on the default device).
    `clip_type` is the family's (D89: krea2, lumina2 for Z-Image, chroma)."""
    if te_device is not None and te_device not in TE_DEVICES:
        raise CompileError(f"unknown text-encoder device {te_device!r}")
    if te_name.lower().endswith(".gguf"):
        if te_device not in (None, "default"):
            raise CompileError("a GGUF text encoder loads on the default device (CLIPLoaderGGUF has no device input)")
        return {"class_type": "CLIPLoaderGGUF", "inputs": {"clip_name": te_name, "type": clip_type}}
    return {"class_type": "CLIPLoader", "inputs": {"clip_name": te_name, "type": clip_type, "device": te_device or "default"}}


# ---- image-to-video (M6; 11 §3b; D8 Wan 2.2, D9 LTX-2.3; recipes from the E4/E4b/E4c/E5b spikes) -------------
FOLLOWED = {"depth": "depth", "pose": "poses"}


def video_spec(model_id: str) -> ModelSpec:
    spec = registry.get(model_id)
    if spec is None or not (spec.recipes.i2v or spec.recipes.animate or spec.recipes.lipsync or spec.recipes.references or spec.recipes.follows) or spec.video is None:
        raise CompileError(f"{model_id!r} is not an image-to-video model ({registry.video_names()})")      # review K85: from the specs
    return spec


def animate_pad_size(recipe: I2V) -> tuple[int, int]:
    """CN4: the size the reference is padded to before upload (the clip's own, after the grid) — E19: never cropped."""
    ep = i2v_params(recipe)
    return int(ep["width"]), int(ep["height"])


def i2v_family(model_id: str) -> str:
    return video_spec(model_id).family




# D156 (E41): the recipe's camera moves as the core's WanCameraEmbedding names them
CAMERA_POSES = {"static": "Static", "pan_left": "Pan Left", "pan_right": "Pan Right", "pan_up": "Pan Up", "pan_down": "Pan Down", "zoom_in": "Zoom In",
                "zoom_out": "Zoom Out", "roll_cw": "ClockWise (CW)", "roll_ccw": "Anti Clockwise (ACW)"}


def i2v_params(recipe: I2V) -> dict[str, Any]:
    """What will actually run: sizes snapped to the model's multiple, frames to 4n+1 / 8n+1 / 17n+5 (D193: H3), preset values with
    overrides; a model with a fixed rate runs at it (D193: H3's sound is made at 24 fps), one with a pixel cap refuses a larger size."""
    spec = video_spec(recipe.model_id)
    fam, geo, presets = spec.family, spec.geometry, spec.video.presets   # type: ignore[union-attr]
    if recipe.preset not in presets:
        raise CompileError(f"{spec.label} has no preset {recipe.preset!r} ({', '.join(presets)})")
    mult, policy = geo.size_mult, recipe.size_policy
    if recipe.guide and spec.recipes.guide_size_mult:                  # CA3: the IC-LoRA's latent is halved (reference_downscale_factor 2) — ×64 on LTX
        mult = spec.recipes.guide_size_mult
    w, h = snap(recipe.width, mult, geo.size_mult * 8, policy, "width"), snap(recipe.height, mult, geo.size_mult * 8, policy, "height")
    if geo.max_px and w * h > geo.max_px:                              # D193 (E64): H3's 768p ran 21 min — not offered
        raise FieldError("width", recipe.width, [], f"{spec.short or spec.label} runs up to {geo.max_px:,} pixels on this card ({w}×{h} is {w * h:,}); "
                         f"E64 measured the larger sizes too slow — pick the Draft or HD tier")
    step, base = geo.frame_step or 1, geo.frame_base
    try:
        frames = snap(recipe.frames - base, step, step, policy, "frames") + base    # 4n+1 (Wan) / 8n+1 (LTX) / 17n+5 (H3)
    except FieldError as e:                                                    # reported in frames, not on the n grid
        raise FieldError("frames", recipe.frames, [a + base for a in e.allowed], f"frames {recipe.frames} is not {step}n+{base} for {spec.label}") from None
    fps = geo.fps if geo.fps_fixed and geo.fps else recipe.fps
    out: dict[str, Any] = {"family": fam, "width": w, "height": h, "frames": frames, "fps": fps, "preset": recipe.preset,
                           "flf": bool(recipe.end_asset), "beats": len(recipe.beats)}
    if recipe.turbo_strength is not None and spec.graph not in ("minimax_h3", "wan_animate"):   # KY7 (T8): never set and ignored
        raise FieldError("turbo_strength", recipe.turbo_strength, [], f"{spec.short or spec.label} has no turbo LoRA to set (MiniMax H3's, Wan Animate's)")
    for k in ("lora_high_strength", "lora_low_strength"):                # S3b
        if getattr(recipe, k) is not None and spec.graph != "wan22":
            raise FieldError(k, getattr(recipe, k), [], f"{spec.short or spec.label} has no Lightning LoRA (Wan 2.2's)")
    if recipe.references:                                                # D278 (KY7)
        out |= {"references": len(recipe.references), "reference_size": recipe.reference_size}
    p = presets[recipe.preset]
    if recipe.loras and spec.graph != "wan22":                         # D198 (T8): a slot no graph reads is refused, never ignored
        raise CompileError(f"{spec.short or spec.label} takes no LoRA slot — only Wan 2.2's image to video does (D198)")
    if spec.graph in ("wan_animate", "wan_s2v"):                      # CN4 / D88 XL: one window (77 frames; Animate up to 81, S3b)
        most = geo.frames_most or geo.frames
        if most and frames > most:
            raise FieldError("frames", recipe.frames, [most], f"{spec.label} makes one window of up to {most} frames (E19); shorten the range")
        steps = recipe.steps or p.steps
        out |= {"steps": steps, "cfg": recipe.cfg if recipe.cfg is not None else (p.cfg_high or 1.0), "shift": recipe.shift if recipe.shift is not None else (p.shift or 8.0),
                "label": p.label}
        if spec.graph == "wan_animate":                               # S3b: the quick LoRA's strength was 1 in the graph
            out |= {"turbo_strength": recipe.turbo_strength if recipe.turbo_strength is not None else 1.0}
    elif spec.graph == "wan22":
        steps = recipe.steps or p.steps
        split = recipe.split if recipe.split is not None else round(steps * p.split / p.steps)   # RS6i (B13): the author's, else the preset's scaled
        own = [k for k in ("split", "cfg_low", "lora_high", "lora_low", "lora_high_strength", "lora_low_strength") if getattr(recipe, k) is not None]
        out |= {"steps": steps, "split": max(1, min(steps - 1, split)), "cfg_high": recipe.cfg if recipe.cfg is not None else p.cfg_high,
                "cfg_low": recipe.cfg_low if recipe.cfg_low is not None else p.cfg_low, "shift": recipe.shift if recipe.shift is not None else p.shift,
                "lora_high": recipe.lora_high if recipe.lora_high is not None else p.lora_high, "lora_low": recipe.lora_low if recipe.lora_low is not None else p.lora_low,
                "lora_high_strength": recipe.lora_high_strength if recipe.lora_high_strength is not None else p.lora_high_strength,
                "lora_low_strength": recipe.lora_low_strength if recipe.lora_low_strength is not None else p.lora_low_strength,
                "label": p.label + (f" · {', '.join(own)} changed" if own else "") + (f" · {len(recipe.loras)} LoRA" if recipe.loras else "")}
    elif spec.graph == "minimax_h3":                                  # D193: no shift, no CFG — the turbo LoRA as the preset says
        steps = recipe.steps or p.steps
        strength = (recipe.turbo_strength if recipe.turbo_strength is not None else 1.0) if p.turbo else 0.0   # KY7: the LoRA's strength; 0 leaves it out
        out |= {"steps": steps, "turbo": strength > 0, "sound": bool(spec.video and spec.video.sound), **({"turbo_strength": strength} if recipe.turbo_strength is not None else {}),
                "label": f"{spec.label.split(' · ')[0]} · {steps} steps{', turbo' if strength > 0 else ''}{f' at {strength:g}' if strength not in (0.0, 1.0) else ''}"}
    elif spec.graph == "ltx25":                                       # D249: its own schedule — the steps are its sigmas', not the form's
        steps = len([x for x in (spec.sampling.sigmas or "").split(",") if x.strip()]) - 1 or p.steps
        if recipe.steps is not None and recipe.steps != steps:
            raise FieldError("steps", recipe.steps, [steps], f"{spec.short or spec.label} runs its own {steps}-step schedule")
        if recipe.shift is not None:
            raise FieldError("shift", recipe.shift, [], f"{spec.short or spec.label} takes no shift (its schedule is fixed)")
        out |= {"steps": steps, "shift": None, "label": f"{spec.label.split(' · ')[0]} · {steps} steps (its schedule)"}
    else:
        steps = recipe.steps or p.steps
        out |= {"steps": steps, "shift": recipe.shift, "label": f"{spec.label.split(' · ')[0]} · {steps} steps"}
    if recipe.camera:                                                  # D156: the move rides into the plan and the clip's record
        out["camera"] = {"move": recipe.camera.move, "speed": float(recipe.camera.speed)}
    return out


LTX_TILED_DECODE_FRAMES = 129                       # D257: past this an LTX clip is decoded in tiles (Comfy-Org's LTX-2.5 template's)


def build_i2v(recipe: I2V, roster: Roster, seed: int, out_prefix: str, start_name: str, end_name: str | None = None,
              beat_names: dict[str, str] | None = None, guide_name: str | None = None, lead_name: str | None = None,
              audio_name: str | None = None, carry_names: list[str] | None = None, reference_names: list[str] | None = None) -> Compiled:
    """Wan: loaders → ModelSamplingSD3 ×2 → WanImageToVideo / WanFirstLastFrameToVideo → KSamplerAdvanced high → low → VAEDecode
    → SaveImage (one PNG per frame: the clip master; the proxy is encoded by the orchestrator). LTX: the E5 graph — joint
    audio-video latent, LTXVAddGuide for the end frame (frame_idx −1) and every beat — ending in SaveImage the same way. ST4 (D76): with
    `recipe.guide`, the IC-LoRA Union on the model, `GetICLoRAParameters` and one more `LTXVAddGuide` on the uploaded guide video at
    frame 0 — the E11 graph."""
    ep = i2v_params(recipe)
    spec = video_spec(recipe.model_id)
    if recipe.camera and not spec.recipes.camera:                    # review K87: LTX / Animate / S2V compiled without the move and recorded it
        raise CompileError(f"{spec.label} takes no camera move — pick the camera model")
    if recipe.extend_from and spec.recipes.extend_lead is None:
        raise CompileError(f"{spec.label} does not continue clips (extend)")
    if recipe.extend_from and recipe.extend_from.lead > 1 and not lead_name:
        raise CompileError("the lead-in frames were not uploaded to the engine (pipeline.prepare_i2v)")
    if spec.recipes.references:                                       # D278 (KY7): pictures of who and what, no start picture
        if not recipe.references:
            raise CompileError(f"{spec.label} makes a clip from reference pictures — give it at least one")
        if recipe.start_asset or recipe.end_asset or recipe.beats or recipe.guide or recipe.extend_from or recipe.audio or recipe.camera:
            raise CompileError(f"{spec.label} takes reference pictures alone — no start or end picture, keys, guide, extension, line or camera move")
        if len(reference_names or []) != len(recipe.references):
            raise CompileError("the reference pictures were not uploaded to the engine (pipeline.prepare_i2v)")
    elif recipe.references:
        raise CompileError(f"{spec.label} takes no reference pictures — a clip from references is made by a model that reads them")
    if spec.graph == "wan_s2v":                                       # D88 XL: the line is the whole point
        if not recipe.audio or not audio_name:
            raise CompileError(f"{spec.label} follows a spoken line — give it the line's audio")
        if recipe.end_asset or recipe.beats or recipe.guide or recipe.extend_from:
            raise CompileError(f"{spec.label} takes one image and one line — no end frame, beats, guide or extension")
    elif recipe.audio:
        raise CompileError(f"{spec.label} does not follow audio (lip-sync is the S2V model's)")
    if spec.graph == "wan_animate":                                   # CN4: the pose pass is the whole point
        if not recipe.guide or recipe.guide.kind != "pose":
            raise CompileError(f"{spec.label} performs the Stage's pose sequence — render the pose sequence and pass it as the guide")
        if recipe.end_asset or recipe.beats:
            raise CompileError(f"{spec.label} takes one reference image — no end frame, no beats")
        chain = recipe.chain
        if chain and chain.clip_id and len(carry_names or []) != chain.carry:
            raise CompileError("the previous batch's last frames were not uploaded to the engine (pipeline.prepare_i2v)")
    elif recipe.chain:
        raise CompileError(f"{spec.label} does not perform in batches (a pose-driven model does)")
    elif recipe.guide and recipe.guide.kind not in spec.recipes.follows:
        raise CompileError(f"{spec.label} does not follow a clay's {FOLLOWED[recipe.guide.kind]} — pick a model that does ({', '.join(s.short or s.label for s in registry.following_specs(recipe.guide.kind))})")
    elif spec.recipes.follows and not spec.recipes.i2v and not recipe.guide:   # S3b: Fun Control without a drawing
        raise CompileError(f"{spec.label} makes a clip along a drawing of the clay — give it one (the guide)")
    if spec.graph == "wan22" and recipe.guide and (recipe.end_asset or recipe.camera):
        raise CompileError(f"{spec.label} begins with one picture and follows the clay from there — no end picture, no camera move")
    if recipe.guide and not guide_name:
        raise CompileError("the guide video was not uploaded to the engine (pipeline.prepare_i2v)")
    roles, video = spec.roles, spec.video
    assert roles.te is not None and roles.vae is not None and video is not None
    w, h, frames, fps = ep["width"], ep["height"], ep["frames"], ep["fps"]
    g: dict[str, Any] = {}

    def load_scaled(nid: str, name: str) -> list:
        g[nid] = {"class_type": "LoadImage", "inputs": {"image": name}}
        g[nid + "s"] = {"class_type": "ImageScale", "inputs": {"image": [nid, 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
        return [nid + "s", 0]

    if spec.graph == "wan_animate":                                   # CN4 (E19's graph): the reference padded by prepare_i2v, the pose pass scaled to the clip
        _, unet = roster.require(spec.id)
        _, lora = roster.require(roles.extra["lightning"])
        _, cv = roster.require(roles.extra["clip_vision"])
        _, te = roster.require(roles.te.default)
        _, vae = roster.require(roles.vae)
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}}
        g["1l"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": lora, "strength_model": ep["turbo_strength"]}}
        g["1s"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1l", 0], "shift": ep["shift"]}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "wan", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        g["4"] = {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": cv}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.prompt_text, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative if recipe.negative is not None else video.negative, "clip": ["2", 0]}}
        ref = load_scaled("100", start_name)
        g["8"] = {"class_type": "CLIPVisionEncode", "inputs": {"clip_vision": ["4", 0], "image": ref, "crop": "center"}}
        g["52"] = {"class_type": "LoadVideo", "inputs": {"file": guide_name}}
        g["53"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["52", 0]}}
        g["54"] = {"class_type": "ImageScale", "inputs": {"image": ["53", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
        g["11"] = {"class_type": "WanAnimateToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": w, "height": h, "length": frames,
                                                                "batch_size": 1, "clip_vision_output": ["8", 0], "reference_image": ref, "pose_video": ["54", 0],
                                                                "continue_motion_max_frames": chain.carry if chain else 5,
                                                                "video_frame_offset": chain.offset if chain else 0}}
        if carry_names:                                               # D111 (PS5c, E23a W1): the previous batch's last frames continue the motion
            link: list = ["c0", 0]
            for i, n in enumerate(carry_names):
                g[f"c{i}"] = {"class_type": "LoadImage", "inputs": {"image": n}}
                if i:
                    g[f"cb{i}"] = {"class_type": "ImageBatch", "inputs": {"image1": link, "image2": [f"c{i}", 0]}}
                    link = [f"cb{i}", 0]
            g["11"]["inputs"]["continue_motion"] = link
        g["12"] = {"class_type": "KSampler", "inputs": {"model": ["1s", 0], "seed": seed, "steps": ep["steps"], "cfg": ep["cfg"], "sampler_name": "euler", "scheduler": "simple",
                                                        "positive": ["11", 0], "negative": ["11", 1], "latent_image": ["11", 2], "denoise": 1.0}}
        g["13"] = {"class_type": "TrimVideoLatent", "inputs": {"samples": ["12", 0], "trim_amount": ["11", 3]}}
        g["14"] = {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["3", 0]}}
        out_node = "15"
        g[out_node] = {"class_type": "SaveImage", "inputs": {"images": ["14", 0], "filename_prefix": out_prefix}}
    elif spec.graph == "wan_s2v":                                     # D88 XL (E18's graph): wav2vec2 on the line → WanSoundImageToVideo
        _, unet = roster.require(spec.id)
        _, te = roster.require(roles.te.default)
        _, vae = roster.require(roles.vae)
        _, aenc = roster.require(roles.extra["audio_encoder"])
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "wan", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        g["4"] = {"class_type": "AudioEncoderLoader", "inputs": {"audio_encoder_name": aenc}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.prompt_text, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative if recipe.negative is not None else video.negative, "clip": ["2", 0]}}
        g["8"] = {"class_type": "LoadAudio", "inputs": {"audio": audio_name}}
        g["9"] = {"class_type": "AudioEncoderEncode", "inputs": {"audio_encoder": ["4", 0], "audio": ["8", 0]}}
        g["10"] = {"class_type": "WanSoundImageToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": w, "height": h, "length": frames,
                                                                    "batch_size": 1, "audio_encoder_output": ["9", 0], "ref_image": load_scaled("100", start_name)}}
        g["11"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": ep["shift"]}}
        g["12"] = {"class_type": "KSampler", "inputs": {"model": ["11", 0], "seed": seed, "steps": ep["steps"], "cfg": ep["cfg"], "sampler_name": "uni_pc", "scheduler": "simple",
                                                        "positive": ["10", 0], "negative": ["10", 1], "latent_image": ["10", 2], "denoise": 1.0}}
        g["13"] = {"class_type": "VAEDecode", "inputs": {"samples": ["12", 0], "vae": ["3", 0]}}
        out_node = "14"
        g[out_node] = {"class_type": "SaveImage", "inputs": {"images": ["13", 0], "filename_prefix": out_prefix}}
    elif spec.graph == "minimax_h3":                                  # D193 (E64's graph): the core's H3 nodes, the clip and its sound
        if recipe.camera:
            raise CompileError(f"{spec.label} takes pictures at their frames — no camera move")
        _, unet = roster.require(spec.id)
        _, te = roster.require(roles.te.default)
        _, vvae = roster.require(roles.vae)
        _, avae = roster.require(roles.extra["audio_vae"])
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": spec.sampling.weight_dtype}}
        h3_model: list = ["1", 0]
        if ep["turbo"]:
            _, turbo = roster.require(roles.extra["turbo_lora"])
            g["1t"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": turbo, "strength_model": ep.get("turbo_strength", 1.0)}}
            h3_model = ["1t", 0]
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "minimax", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vvae}}
        g["99"] = {"class_type": "VAELoader", "inputs": {"vae_name": avae}}
        h3_cond: dict[str, Any] = {"clip": ["2", 0], "vae": ["3", 0], "prompt": recipe.prompt_text, "width": w, "height": h, "length": frames}
        if spec.recipes.references:                                   # D278 (KY7, E91's graph): each picture whole — the node brings it to size, nothing is cut off
            h3_cond |= {"audio_vae": ["99", 0], "ref_image_size": recipe.reference_size}
            for i, name in enumerate(reference_names or []):
                g[f"14{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
                h3_cond[f"ref_images.ref_image_{i}"] = [f"14{i}", 0]
            g["7"] = {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": h3_cond}
        else:
            # the frames scaled and centre-cropped to the canvas first (as for Wan and LTX): the node would stretch the first frame to it
            h3_cond["first_frame"] = load_scaled("100", start_name)
            if end_name and not recipe.beats:
                h3_cond["last_frame"] = load_scaled("101", end_name)
            g["7"] = {"class_type": "MiniMaxH3ImageToVideo", "inputs": h3_cond}
        # D278 (KY6, E91): every later picture an AddGuide at its frame, chained on the conditioning — the end picture among them when there are
        # keys, as E91's last key at the clip's last frame was; the node takes no strength
        h3_pos: list = ["7", 0]
        h3_guides: list[tuple[str, int, str]] = []
        for i, b in enumerate(recipe.beats):
            name = (beat_names or {}).get(b.asset_id)
            if not name:
                raise CompileError(f"beat at frame {b.frame}: asset {b.asset_id} was not uploaded")
            h3_guides.append((name, min(b.frame, frames - 1), f"13{i}"))
        if end_name and recipe.beats:
            h3_guides.append((end_name, frames - 1, "101"))
        for k, (name, idx, nid) in enumerate(h3_guides):
            g[f"guide{k}"] = {"class_type": "MiniMaxH3AddGuide", "inputs": {"positive": h3_pos, "vae": ["3", 0], "latent": ["7", 1], "image": load_scaled(nid, name),
                                                                          "frame_idx": idx}}
            h3_pos = [f"guide{k}", 0]
        g["14"] = {"class_type": "BasicGuider", "inputs": {"model": h3_model, "conditioning": h3_pos}}
        g["15"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}}
        g["16"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": spec.sampling.sampler}}
        g["17"] = {"class_type": "BasicScheduler", "inputs": {"model": h3_model, "scheduler": spec.sampling.scheduler, "steps": ep["steps"], "denoise": 1.0}}
        g["18"] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["15", 0], "guider": ["14", 0], "sampler": ["16", 0], "sigmas": ["17", 0],
                                                                     "latent_image": ["7", 1]}}
        g["21"] = {"class_type": "VAEDecode", "inputs": {"samples": ["18", 0], "vae": ["3", 0]}}
        g["23"] = {"class_type": "VAEDecodeAudio", "inputs": {"samples": ["18", 0], "vae": ["99", 0]}}
        g["24"] = {"class_type": "SaveAudio", "inputs": {"audio": ["23", 0], "filename_prefix": out_prefix}}   # the sound beside the frames (FLAC)
        out_node = "22"
        g[out_node] = {"class_type": "SaveImage", "inputs": {"images": ["21", 0], "filename_prefix": out_prefix}}
    elif spec.graph == "wan22":
        _, high = roster.require(spec.id)
        _, low = roster.require(roles.extra["low_expert"])
        _, te = roster.require(roles.te.default)
        _, vae = roster.require(roles.vae)
        g["1h"] = {"class_type": "UNETLoader", "inputs": {"unet_name": high, "weight_dtype": "default"}}
        g["1l"] = {"class_type": "UNETLoader", "inputs": {"unet_name": low, "weight_dtype": "default"}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "wan", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        mh: list = ["1h", 0]
        ml: list = ["1l", 0]
        if ep["lora_high"]:
            _, lh = roster.require(roles.extra["lightning_high"])
            g["4h"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": mh, "lora_name": lh, "strength_model": ep["lora_high_strength"]}}
            mh = ["4h", 0]
        if ep["lora_low"]:
            _, ll = roster.require(roles.extra["lightning_low"])
            g["4l"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ml, "lora_name": ll, "strength_model": ep["lora_low_strength"]}}
            ml = ["4l", 0]
        if recipe.loras:                                               # D198: the slots after Lightning, each on the expert it names (none: both)
            mh, _ = _lora_chain(g, mh, [ref for ref in recipe.loras if ref.expert in (None, "both", "high")], roster, 500)
            ml, _ = _lora_chain(g, ml, [ref for ref in recipe.loras if ref.expert in (None, "both", "low")], roster, 520)
        g["8h"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": mh, "shift": ep["shift"]}}
        g["8l"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ml, "shift": ep["shift"]}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.prompt_text, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative if recipe.negative is not None else video.negative, "clip": ["2", 0]}}
        cond: dict[str, Any] = {"positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": w, "height": h, "length": frames, "batch_size": 1,
                                "start_image": load_scaled("100", start_name)}
        if recipe.guide:                                               # S3b (E68c's graph): the drawing of the clay, as large as the clip, from its first picture on
            g["52"] = {"class_type": "LoadVideo", "inputs": {"file": guide_name}}
            g["53"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["52", 0]}}
            g["7"] = {"class_type": "Wan22FunControlToVideo", "inputs": {**{k: v for k, v in cond.items() if k != "start_image"}, "ref_image": cond["start_image"], "control_video": ["53", 0]}}
        elif recipe.camera:                                            # D156 (E41): the Fun-Camera model's two nodes; the plain model has no camera to move
            if not spec.recipes.camera:
                raise CompileError(f"{spec.label} takes no camera move — pick the camera model")
            if end_name:
                raise CompileError("a camera move and an end frame do not go together")
            g["13"] = {"class_type": "WanCameraEmbedding", "inputs": {"camera_pose": CAMERA_POSES[recipe.camera.move], "width": w, "height": h, "length": frames, "speed": float(recipe.camera.speed)}}
            cond["camera_conditions"] = ["13", 0]
            g["7"] = {"class_type": "WanCameraImageToVideo", "inputs": cond}
        elif end_name:
            cond["end_image"] = load_scaled("101", end_name)
            g["7"] = {"class_type": "WanFirstLastFrameToVideo", "inputs": cond}
        else:
            g["7"] = {"class_type": "WanImageToVideo", "inputs": cond}
        g["9"] = {"class_type": "KSamplerAdvanced", "inputs": {"model": ["8h", 0], "add_noise": "enable", "noise_seed": seed, "steps": ep["steps"], "cfg": ep["cfg_high"],
                                                              "sampler_name": "euler", "scheduler": "simple", "positive": ["7", 0], "negative": ["7", 1], "latent_image": ["7", 2],
                                                              "start_at_step": 0, "end_at_step": ep["split"], "return_with_leftover_noise": "enable"}}
        g["10"] = {"class_type": "KSamplerAdvanced", "inputs": {"model": ["8l", 0], "add_noise": "disable", "noise_seed": seed, "steps": ep["steps"], "cfg": ep["cfg_low"],
                                                               "sampler_name": "euler", "scheduler": "simple", "positive": ["7", 0], "negative": ["7", 1], "latent_image": ["9", 0],
                                                               "start_at_step": ep["split"], "end_at_step": 10000, "return_with_leftover_noise": "disable"}}
        g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": ["3", 0]}}
        out_node = "12"
        g[out_node] = {"class_type": "SaveImage", "inputs": {"images": ["11", 0], "filename_prefix": out_prefix}}
    else:                                                              # LTX: LTX-2.3 (D9) — and LTX-2.5 on the same chain (D249, E68e/E69)
        ltx25 = spec.graph == "ltx25"
        _, unet = roster.require(spec.id)
        _, te1 = roster.require(roles.te.default)
        _, vvae = roster.require(roles.vae)
        _, avae = roster.require(roles.extra["audio_vae"])
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": spec.sampling.weight_dtype if ltx25 else "default"}}
        if ltx25:                                                      # its one encoder carries its projection
            g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te1, "type": "ltxv", "device": "default"}}
        else:
            _, te2 = roster.require(roles.extra["projection"])
            g["2"] = {"class_type": "DualCLIPLoader", "inputs": {"clip_name1": te1, "clip_name2": te2, "type": "ltxv"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vvae}}
        g["99"] = {"class_type": "VAELoader", "inputs": {"vae_name": avae}}      # core 0.38: the joint AV latent needs an audio VAE even for silent clips (E5)
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.prompt_text, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative if recipe.negative is not None else video.negative, "clip": ["2", 0]}}
        g["7"] = {"class_type": "LTXVConditioning", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "frame_rate": float(fps)}}

        def guide_image(nid: str, name: str) -> list:
            scaled = load_scaled(nid, name)
            g[nid + "p"] = {"class_type": "LTXVPreprocess", "inputs": {"image": scaled, "img_compression": 35}}
            return [nid + "p", 0]

        g["8"] = {"class_type": "LTXVImgToVideo", "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "image": guide_image("100", start_name),
                                                            "width": w, "height": h, "length": frames, "batch_size": 1, "strength": 1.0}}
        pos, neg, lat = ["8", 0], ["8", 1], ["8", 2]
        guides: list[tuple[str, int, float, str]] = []
        if end_name:
            guides.append((end_name, -1, 1.0, "101"))
        for i, b in enumerate(recipe.beats):
            name = (beat_names or {}).get(b.asset_id)
            if not name:
                raise CompileError(f"beat at frame {b.frame}: asset {b.asset_id} was not uploaded")
            guides.append((name, min(b.frame, frames - 1), b.strength, f"13{i}"))
        for k, (name, idx, strength, nid) in enumerate(guides):
            gid = f"guide{k}"
            g[gid] = {"class_type": "LTXVAddGuide", "inputs": {"positive": pos, "negative": neg, "vae": ["3", 0], "latent": lat, "image": guide_image(nid, name),
                                                             "frame_idx": idx, "strength": strength}}
            pos, neg, lat = [gid, 0], [gid, 1], [gid, 2]
        model_link: list = ["1", 0]
        if recipe.guide and guide_name:                                     # ST4: the IC-LoRA and the guide video, last in the chain (E11)
            _, ic = roster.require(spec.recipes.guide_lora or "")
            g["50"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": ic, "strength_model": 1.0}}
            g["51"] = {"class_type": "GetICLoRAParameters", "inputs": {"iclora_model": ["50", 0]}}
            g["52"] = {"class_type": "LoadVideo", "inputs": {"file": guide_name}}
            g["53"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["52", 0]}}
            g["54"] = {"class_type": "LTXVAddGuide", "inputs": {"positive": pos, "negative": neg, "vae": ["3", 0], "latent": lat, "image": ["53", 0],
                                                            "frame_idx": 0, "strength": float(recipe.guide.strength), "iclora_parameters": ["51", 0]}}
            pos, neg, lat = ["54", 0], ["54", 1], ["54", 2]
            model_link = ["50", 0]
        if recipe.extend_from and lead_name:                               # D88 XE (E17 A): the previous clip's last frames pinned at frame 0, last in the chain
            g["56"] = {"class_type": "LoadVideo", "inputs": {"file": lead_name}}
            g["57"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["56", 0]}}
            g["58"] = {"class_type": "ImageScale", "inputs": {"image": ["57", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
            g["59"] = {"class_type": "LTXVAddGuide", "inputs": {"positive": pos, "negative": neg, "vae": ["3", 0], "latent": lat, "image": ["58", 0],
                                                            "frame_idx": 0, "strength": 1.0}}
            pos, neg, lat = ["59", 0], ["59", 1], ["59", 2]
        g["12"] = {"class_type": "LTXVEmptyLatentAudio", "inputs": {"frames_number": frames, "frame_rate": fps, "batch_size": 1, "audio_vae": ["99", 0]}}
        g["13"] = {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": lat, "audio_latent": ["12", 0]}}
        g["14"] = {"class_type": "BasicGuider", "inputs": {"model": model_link, "conditioning": pos}}
        g["15"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": seed}}
        g["16"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": spec.sampling.sampler if ltx25 else "euler"}}
        if ltx25 and spec.sampling.sigmas:                             # D249: its distilled schedule (E68e)
            g["17"] = {"class_type": "ManualSigmas", "inputs": {"sigmas": spec.sampling.sigmas}}
        else:
            g["17"] = {"class_type": "LTXVScheduler", "inputs": {"steps": ep["steps"], "max_shift": 2.05, "base_shift": 0.95, "stretch": True, "terminal": 0.1, "latent": ["13", 0]}}
        g["18"] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["15", 0], "guider": ["14", 0], "sampler": ["16", 0], "sigmas": ["17", 0], "latent_image": ["13", 0]}}
        g["19"] = {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["18", 0]}}
        g["20"] = {"class_type": "LTXVCropGuides", "inputs": {"positive": pos, "negative": neg, "latent": ["19", 0]}}
        if frames > LTX_TILED_DECODE_FRAMES:                               # D257: a long clip decoded in tiles (two stalls in one-piece decodes of 241 frames)
            g["21"] = {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["20", 2], "vae": ["3", 0], "tile_size": 512, "overlap": 64,
                                                                  "temporal_size": 64, "temporal_overlap": 8}}
        else:
            g["21"] = {"class_type": "VAEDecode", "inputs": {"samples": ["20", 2], "vae": ["3", 0]}}
        out_node = "22"
        g[out_node] = {"class_type": "SaveImage", "inputs": {"images": ["21", 0], "filename_prefix": out_prefix}}
    summary = {"model_id": recipe.model_id, **{k: v for k, v in ep.items() if k != "label"}, "label": ep["label"],
               **({"guide": recipe.guide.kind, "guide_strength": recipe.guide.strength} if recipe.guide else {}),
               **({"extend_from": recipe.extend_from.clip_id, "lead": recipe.extend_from.lead} if recipe.extend_from else {}),
               **({"audio": recipe.audio.asset_id} if recipe.audio else {}), **({"experimental": True} if recipe.extend_from or recipe.audio else {}),
               **({"loras": [{**x, "expert": ref.expert or "both"} for x, ref in zip(loras_summary(recipe.loras, roster), recipe.loras)]} if recipe.loras else {})}   # D198
    return Compiled(graph=g, output_node=out_node, summary=summary, serialized_prompt=recipe.prompt_text)


def estimate_i2v_seconds(recipe: I2V) -> dict[str, Any]:
    """The plain clip's estimate; a guided clip (ST4) is scaled by E11's measured ratio (guide_seconds over the Draft preset's seconds)."""
    est = _estimate_i2v_plain(recipe)
    if recipe.audio:
        return {**est, "source": "baseline (E18 2026-10-15: S2V, 77 frames at 832×480) — experimental"}
    if recipe.guide and (registry.get(recipe.model_id) or video_spec(recipe.model_id)).recipes.animate:
        return {**est, "source": "baseline (E19 2026-10-15: Animate Move, 77 frames at 832×480)"}     # its preset's seconds are the guided figure
    if recipe.guide and not (registry.get(recipe.model_id) or video_spec(recipe.model_id)).recipes.guide_lora:    # S3b: Fun Control's presets are the guided figures
        return {**est, "source": "baseline (S0 (c) 2027-01-01: Fun Control, 81 frames at 832×480)"}
    if recipe.guide:
        spec = registry.get(recipe.model_id)
        draft = (spec.video.presets.get("draft").seconds if spec and spec.video and spec.video.presets.get("draft") else None) if spec else None
        ratio = (spec.recipes.guide_seconds / draft) if spec and spec.recipes.guide_seconds and draft else 1.25
        if est.get("seconds") is not None:
            est = {**est, "seconds": round(float(est["seconds"]) * ratio, 1), "source": f"{est.get('source', 'baseline')} × {ratio:.2f} for the IC-LoRA guide ({'E11 2026-10-12' if spec and spec.graph == 'ltx23' else 'S0 (c) 2027-01-01'})"}
    return est


def _estimate_i2v_plain(recipe: I2V) -> dict[str, Any]:
    """ETA from the E4/E5 spike baselines at the Draft tier, scaled by pixel-frames and (half) by the step ratio — the VAE
    passes are a fixed share of a Wan clip (Q18). D193: the pixel-frames ratio to the spec's `work_exponent` (E64: H3's 576p took
    1.75× its 480p for 1.42× the pixels)."""
    ep = i2v_params(recipe)
    spec = video_spec(recipe.model_id)
    p = spec.video.presets[recipe.preset]                          # type: ignore[union-attr]
    size, frames = spec.geometry.size or [ep["width"], ep["height"]], spec.geometry.frames or ep["frames"]
    work = (ep["width"] * ep["height"] * ep["frames"]) / (size[0] * size[1] * frames)
    base, steps_ref = p.seconds or 240.0, p.steps
    work = work ** spec.estimates.work_exponent
    src = spec.estimates.source or "baseline (E4/E5 spikes)"        # review K85: the spec's own, not told by its graph
    return {"seconds": round(base * work * (0.5 + 0.5 * ep["steps"] / steps_ref), 1), "source": src}


class CompileError(ValueError):
    pass


class FieldError(CompileError):
    """D65: a recipe value the model does not take — answered as 422 {field, value, allowed, message} so the panel can mark the field."""

    def __init__(self, field: str, value: Any, allowed: list, message: str) -> None:
        super().__init__(message)
        self.field, self.value, self.allowed = field, value, allowed

    def detail(self) -> dict[str, Any]:
        return {"message": str(self), "field": self.field, "value": self.value, "allowed": self.allowed}


@dataclass
class Compiled:
    graph: dict[str, Any]
    output_node: str
    notes: list[str] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    graph_hash: str = ""
    summary: dict[str, Any] = field(default_factory=dict)
    serialized_prompt: str = ""


def flatten_json_prompt(p: dict | list | str | int | float | None, depth: int = 0) -> str:
    """BFL tree → prose for Klein (04 §3c: subject + action + style + context; keys become light structure)."""
    if p is None:
        return ""
    if isinstance(p, (str, int, float)):
        return str(p)
    if isinstance(p, list):
        return ", ".join(flatten_json_prompt(x, depth + 1) for x in p if x not in (None, ""))
    parts = []
    for k, v in p.items():
        text = flatten_json_prompt(v, depth + 1)
        if not text:
            continue
        parts.append(f"{k}: {text}" if depth == 0 else text)
    return ". ".join(parts) if depth == 0 else ", ".join(parts)


def kept_refs(recipe: T2I | Inpaint | I2I | Instruct, spec: ModelSpec) -> list:
    """D73: the references the model takes (its `refs_max`, in order); the rest are dropped — and said so (`refs_dropped`), never silently.
    D152: the Edit graphs chain references only on the FLUX.2 family (ReferenceLatent); another family takes none there."""
    return recipe.refs[:refs_room(type(recipe), spec)]


def refs_room(kind: type, spec: ModelSpec) -> int:
    """How many basis pictures a run of this kind takes on this model."""
    if kind is Instruct or (kind is Inpaint and spec.recipes.control):         # D305: the picture that is changed takes the first place
        return max(0, spec.inputs.refs_max - 1)
    return spec.inputs.refs_max if kind is T2I or spec.graph in registry.BASIS_GRAPHS else 0


def _ref_chain(g: dict[str, Any], cond: list, refs: list, ref_files: dict[str, str] | None, vae: list, max_px: int, nid: int = 30) -> tuple[list, int]:
    """D73 / D152: the reference images chained on the conditioning — LoadImage → (an ImageScale guard) → VAEEncode → ReferenceLatent each —
    as the T2I graph has done since D73 (node ids from 30); the Edit graphs chain them after the source's own ReferenceLatent. Returns the
    conditioning the sampler takes, and the next free node id."""
    ref_files = ref_files or {}
    for i, ref in enumerate(refs):
        key = ref.asset_id or ref.blob or ""
        name = ref_files.get(key)
        if not name:
            raise CompileError(f"reference {i + 1} ({key}) was not uploaded to the engine")
        g[str(nid)] = {"class_type": "LoadImage", "inputs": {"image": name}}
        img: list = [str(nid), 0]
        nid += 1
        # K1: no ImageScale here — at the pin it resizes to exactly the size given, so `max_px × max_px` stretched every reference to a
        # square (D152's 1024×576 hero went in 1.78× tall). The orchestrator fits each reference inside max_px × max_px, keeping its aspect,
        # before the upload (pipeline.fit_reference); `max_px` stays in the signature for the callers and the load estimate.
        g[str(nid)] = {"class_type": "VAEEncode", "inputs": {"pixels": img, "vae": vae}}
        lat = [str(nid), 0]
        nid += 1
        g[str(nid)] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": cond, "latent": lat}}
        cond = [str(nid), 0]
        nid += 1
    return cond, nid


def _words_and_pictures(g: dict[str, Any], clip: list, vae: list, words: str, negative: str, refs: list, ref_files: dict[str, str] | None, nid: int = 30, source: list | None = None) -> int:
    """D305: Qwen-Image-2.1's own text node as "5" (positive 0, negative 1): the words, and the basis pictures its encoder looks at. They come fitted to
    the recipe's `ref_max_px` (pipeline.fit_reference), so the node only rounds them to sides of 32 (budget 0). `source`: the picture that is changed, always its first. Returns the next free node id."""
    g["5"] = {"class_type": "TextEncodeQwenImage21", "inputs": {"clip": clip, "prompt": words, "negative_prompt": negative, "vae": vae, "resolution": 0}}
    if source:
        g["5"]["inputs"]["images.image_1"] = source
    for i, ref in enumerate(refs, 2 if source else 1):
        key = ref.asset_id or ref.blob or ""
        name = (ref_files or {}).get(key)
        if not name:
            raise CompileError(f"reference {i} ({key}) was not uploaded to the engine")
        g[str(nid)] = {"class_type": "LoadImage", "inputs": {"image": name}}
        g["5"]["inputs"][f"images.image_{i}"] = [str(nid), 0]
        nid += 1
    return nid


_PICTURE = re.compile(r"\b(?:reference )?(?:image (\d{1,2})|images (\d{1,2}(?:(?:–|, )\d{1,2})*))\b(?!\.\d)", re.I)


def name_pictures(text: str, spec: ModelSpec, n: int) -> str:
    """D305: *image 2* and *reference images 1–3* as this model's words call them (`inputs.picture_name`: <image2>), so the same words, notes and
    sentences serve every model. Only pictures it was given (1 to `n`); the preview and the record show what it got."""
    form = spec.inputs.picture_name
    if not form or n < 1:
        return text

    def said(m: re.Match[str]) -> str:
        at: list[int] = []
        for part in (m[1] or m[2]).split(", "):
            a, _, b = part.partition("–")
            at += range(int(a), int(b or a) + 1)
        return ", ".join(form.format(n=i) for i in at) if at and all(1 <= i <= n for i in at) else m[0]
    return _PICTURE.sub(said, text)


def _unmention(v: Any, names: list[str], said: dict[str, str] | None = None) -> Any:
    """D73: '@hero' → 'hero' in every string of the prompt (the mention's images and note carry the rest). D302: or what it is called
    instead (`said`)."""
    if isinstance(v, str):
        if said:
            v = renamed(v, {n: said.get(n, n) for n in names})
        for n in names:
            v = v.replace("@" + n, n)
        return v
    if isinstance(v, list):
        return [_unmention(x, names, said) for x in v]
    if isinstance(v, dict):
        return {k: _unmention(x, names, said) for k, x in v.items()}
    return v


def _said(recipe: T2I | Inpaint | Instruct, spec: ModelSpec, first: int = 1) -> dict[str, str]:
    """D302: name → what the model is told instead, for the mentions that say so. `first`: the number of the first basis picture."""
    kept = kept_refs(recipe, spec)
    return {m.name: called(m.called, m.name, [first + i for i, r in enumerate(kept) if r.mention == m.group_id]) for m in recipe.mentions if m.name and m.called}


def _then(text: str, more: str) -> str:
    """`text`, then `more` as the next sentence."""
    text = text.rstrip()
    if not more:
        return text
    if not text:
        return more
    return f"{text}{'' if text[-1] in '.!?' else '.'} {more}"


def ref_notes(recipe: T2I, spec: ModelSpec, bound: set[int] | None = None) -> list[tuple[int, str]]:
    """(index, note) of the kept references that have a note — 1-based, the numbering the prompt uses ('image 1'). D93 (A3): the ones a
    subject binds (`bound`) are said by the subject instead. D295 (2f): none is said where the clay is painted over."""
    if not clay_picture.says_pictures(recipe.clay):
        return []
    return [(i + 1, r.note.strip()) for i, r in enumerate(kept_refs(recipe, spec)) if r.note and r.note.strip() and (i + 1) not in (bound or set())]


def inpaint_words(recipe: Inpaint | Instruct, spec: ModelSpec) -> str:
    """The words of a masked change (D305: or of a change by words) as the engine gets them. D295 (2e): a name from the cast loses its @, and what each basis picture it
    brought shows follows the words; the picture itself is image 1, so they start at 2. Without names: the words as written."""
    text = recipe.prompt_text.strip()
    if not recipe.mentions:
        return text
    notes = [(i + 2, r.note.strip().rstrip(".")) for i, r in enumerate(kept_refs(recipe, spec)) if r.mention and r.note and r.note.strip()]
    return _then(_unmention(text, [m.name for m in recipe.mentions if m.name], _said(recipe, spec, 2)), " ".join(f"Image {i} shows {n}." for i, n in notes))


def binds_refs(recipe: T2I, spec: ModelSpec) -> bool:
    """D93 (A3): whether the prompt binds linked subjects to their references — the recipe's choice, else the model's spec."""
    return bool(spec.inputs.refs_max) and (recipe.bind_refs if recipe.bind_refs is not None else spec.inputs.bind_refs)


def ref_span(idx: list[int]) -> str:
    """'reference image 2', 'reference images 1–3', 'reference images 1, 3' (the words the prompt and the subject card use)."""
    if len(idx) == 1:
        return f"reference image {idx[0]}"
    run = idx == list(range(idx[0], idx[0] + len(idx)))
    return f"reference images {idx[0]}–{idx[-1]}" if run else "reference images " + ", ".join(map(str, idx))


def _binding(m: Any, role: str, at: int | None, refs: list, kept: list, offset: int = 0) -> dict[str, Any]:
    """One linked mention's binding: the kept references it gave (numbered as the prompt numbers them, from `offset` + 1) and how many of its
    set did not fit (left out by the resolver, or cut at the model's limit)."""
    idx = [offset + i + 1 for i, r in enumerate(kept) if r.mention == m.group_id]
    cut = len([r for r in refs[len(kept):] if r.mention == m.group_id])
    return {"subject": at, "role": role, "name": m.name, "profile_id": m.profile_id, "version": m.version, "refs": idx, "span": ref_span(idx) if idx else None,
            "skipped": (m.skipped or 0) + cut}


def subject_bindings(recipe: T2I, spec: ModelSpec) -> list[dict[str, Any]]:
    """D93 (A3): each subject card linked to a profile (a resolved mention with `subject`) and the kept references its mention gave, 1-based;
    `skipped` counts the set's images that did not fit (left out by the resolver, or cut at the model's limit). Only subjects the prompt
    has (tree / JSON modes). D93 (C6): also each prop a subject holds (`role` held, `subject` = its holder) and the place of the scene
    (`role` scene, `subject` None)."""
    tree = (recipe.prompt_json or {}) if recipe.prompt_mode in ("tree", "json") else {}
    subs = tree.get("subjects")
    subs = subs if isinstance(subs, list) else []
    kept = kept_refs(recipe, spec)
    ok = lambda k: k is not None and k < len(subs) and isinstance(subs[k], dict)  # noqa: E731
    out: list[dict[str, Any]] = []
    for m in recipe.mentions:
        if not m.profile_id:
            continue
        if m.subject is not None:
            if ok(m.subject) and not any(b["role"] == "subject" and b["subject"] == m.subject for b in out):
                out.append(_binding(m, "subject", m.subject, recipe.refs, kept))
        elif m.held_by is not None:
            if ok(m.held_by) and subs[m.held_by].get("holding") and not any(b["role"] == "held" and b["subject"] == m.held_by for b in out):
                out.append(_binding(m, "held", m.held_by, recipe.refs, kept))
        elif m.scene and isinstance(tree.get("scene"), str) and tree.get("scene") and not any(b["role"] == "scene" for b in out):
            out.append(_binding(m, "scene", None, recipe.refs, kept))
    return out


def _lead(text: str, name: str, span: str | None) -> str:
    """D93 (A3): the name with the range in brackets leading a clause ("Mara (reference images 1–3), a wiry courier …"); a clause that does
    not start with the name gets it. Without a range the clause is returned as it is."""
    d = (text or "").strip()
    if not span:
        return d
    lead = f"{name} ({span})"
    if name and d.lower().startswith(name.lower()):
        return lead + d[len(name):]
    return f"{lead}, {d}" if d else lead


def _bind_subject(sub: dict, name: str, span: str, prose: bool) -> dict:
    """D93 (A3): a subject that names its references the way its family reads them — a JSON field for the JSON-prompted models
    (`"reference": "reference images 1–3"`), the name with the range in brackets leading the description in prose ("Mara (reference
    images 1–3), a wiry courier …")."""
    if not prose:
        return {**sub, "reference": span}
    return {**sub, "description": _lead(str(sub.get("description") or ""), name, span)}


def _hold(sub: dict, prose: bool, name: str = "", span: str | None = None) -> dict:
    """D93 (C6): the prop a subject holds, said as its family reads it — prose: ", holding <the prop's clause>" after the description (its name
    and range leading it when bound: "holding the compass (reference image 3), a brass compass …"); JSON: `"holding": "<clause>"`, or
    `{"description", "reference"}` when bound."""
    clause = str(sub.get("holding") or "").strip()
    if not clause:
        return {k: v for k, v in sub.items() if k != "holding"}
    if not prose:
        return {**sub, "holding": {"description": clause, "reference": span} if span else clause}
    d = str(sub.get("description") or "").strip().rstrip(",")
    held = "holding " + _lead(clause, name, span)
    return {**{k: v for k, v in sub.items() if k != "holding"}, "description": f"{d}, {held}" if d else held}


def serialize_prompt(recipe: T2I, spec: ModelSpec | None = None) -> tuple[str, str]:
    """`_serialized`, its pictures called as the model's words call them (D305)."""
    spec = spec or registry.get(recipe.model_id) or registry.SPECS[registry.default_model("t2i")]
    text, how = _serialized(recipe, spec)
    return name_pictures(text, spec, len(kept_refs(recipe, spec))), how


def _serialized(recipe: T2I, spec: ModelSpec) -> tuple[str, str]:
    """The exact string the engine receives and how it was produced: 'json' | 'prose' | 'text'. D73: reference notes go in per model
    family — a JSON-prompted model (dev) gets a `references: [{index, note}]` section, prose and text prompts (Klein) a sentence per
    image ("Image 2 shows the hero."); @mentions read as the plain name."""
    names = sorted((m.name for m in recipe.mentions if m.name), key=len, reverse=True)
    binds = [b for b in subject_bindings(recipe, spec) if b["refs"]] if binds_refs(recipe, spec) else []   # D93 (A3, C6)
    notes = ref_notes(recipe, spec, {i for b in binds for i in b["refs"]})
    sentences = " ".join(f"Image {i} shows {n.rstrip('.')}." for i, n in notes)
    said = _said(recipe, spec)                                                  # D302: what a name is called instead
    clay = clay_picture.told(recipe.clay, said, spec) if recipe.clay else ""         # D295 (2f): what the model is told about the clay leads
    style = (recipe.style_text or "").strip()                                   # D85: the Story style's fragment, appended after the prompt (loom R104)
    seen = look.told(recipe, kept_refs(recipe, spec))                           # D295 (2g): what the look's pictures are there for, last
    looks = {m.name: colours_in_words(m.sheet) if m.colours == "words" else m.sheet for m in recipe.mentions if m.in_words and m.name and m.sheet}      # D295 (2f): how they look, once, behind their name
    prompt_text = _unmention(with_looks(recipe.prompt_text.strip(), looks, names, said), names, said)
    if recipe.prompt_mode in ("tree", "json") and recipe.prompt_json:
        tree = {k: v for k, v in _unmention(recipe.prompt_json, names, said).items() if v not in (None, "", [], {})}
        prose = not spec.sampling.json_prompt
        if isinstance(tree.get("subjects"), list):                             # D93 (A3): each linked subject names its own references
            subs = list(tree["subjects"])
            for b in binds:
                if b["role"] == "subject":
                    subs[b["subject"]] = _bind_subject(subs[b["subject"]], b["name"] or "", b["span"], prose)
            held = {b["subject"]: b for b in binds if b["role"] == "held"}       # D93 (C6): the prop a subject holds — "holding …", bound when it has images
            subs = [_hold(x, prose, (held[k]["name"] or "") if k in held else "", held[k]["span"] if k in held else None) if isinstance(x, dict) else x for k, x in enumerate(subs)]
            tree["subjects"] = subs
        place = next((b for b in binds if b["role"] == "scene"), None)
        if place and isinstance(tree.get("scene"), str):                       # D93 (C6): the place's range leads the scene it composed
            tree["scene"] = _lead(tree["scene"], place["name"] or "", place["span"])
        if style:                                                               # the tree's own style slot (04 §3c) takes the fragment, after what is there
            cur = tree.get("style")
            tree["style"] = f"{cur}, {style}" if isinstance(cur, str) and cur.strip() else style
        if spec.sampling.json_prompt:
            if notes:
                tree["references"] = [{"index": i, "note": n} for i, n in notes]
            if seen:
                tree["look"] = seen
            if clay:
                tree = {"arrangement": clay, **tree}
            return json.dumps(tree, ensure_ascii=False, separators=(",", ":")), "json"
        prose = flatten_json_prompt(tree)
        text = f"{prompt_text}. {prose}" if prompt_text else prose
        return _then(clay, _then(_then(text, sentences), seen)), "prose"
    return _then(clay, _then(_then(_then(prompt_text, style), sentences), seen)), "text"


def word_count(text: str) -> int:
    return len([w for w in text.replace("{", " ").replace("}", " ").replace('"', " ").split() if w.strip(",.:;")])


def snap(value: int, mult: int, lo: int, policy: str, field: str) -> int:
    """D65 size policy: a value on the grid (a multiple of `mult`, at least `lo`) passes; otherwise it is snapped down (the default),
    up, or refused with a FieldError naming the field and the two grid values around it."""
    down = max(lo, (int(value) // mult) * mult)
    up = max(lo, -(-int(value) // mult) * mult)
    if value == down:
        return down
    if policy == "error":
        raise FieldError(field, value, sorted({down, up}), f"{field} {value} is not on the model's grid (a multiple of {mult}, at least {lo})")
    return up if policy == "snap_up" else down


def _lora_chain(g: dict, model_link: list, loras: list[LoraRef], roster: Roster, first_id: int) -> tuple[list, int]:
    """LT1 (18 §3b): the slots' LoRAs after the preset's own (Turbo, Lightning) and after the reference nodes (B11); a roster id by its
    file name, a `file:` id by its path under the loras folder (the contract check matches the engine's listing)."""
    from ..loras import lora_name                                                  # the slots' module reads the roster; no cycle at import
    nid = first_id
    for ref in loras:
        name = lora_name(roster, ref.model_id)
        g[str(nid)] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model_link, "lora_name": name, "strength_model": float(ref.strength)}}
        model_link = [str(nid), 0]
        nid += 1
    return model_link, nid


def loras_summary(loras: list[LoraRef], roster: Roster | None) -> list[dict[str, Any]]:
    """The slots as the preview and the manifest show them: id, strength and the loader's name (display == reality, T8); without a
    roster (the estimate's effective_params) the name stays None."""
    from ..loras import lora_name
    out = []
    for l in loras:
        try:
            name = lora_name(roster, l.model_id) if roster is not None else None
        except (FileNotFoundError, KeyError):
            name = None
        out.append({**l.model_dump(), "lora_name": name})                         # D198: the expert only where one was named (LoraRef's dump)
    return out


def effective_params(recipe: T2I, roster: Roster | None = None) -> dict[str, Any]:
    """What will actually run (the UI shows exactly this: 07 §1.4 'display == reality'). A sampler, scheduler, weight
    dtype or encoder device the engine does not offer is an error here — never a silent fall-back to the preset."""
    spec = image_spec(recipe.model_id)
    sm = spec.sampling
    if not spec.recipes.t2i:
        raise CompileError(f"no T2I preset for model '{recipe.model_id}'")
    turbo = bool(recipe.turbo and sm.turbo)
    steps = recipe.steps if recipe.steps else (sm.turbo.steps if turbo and sm.turbo else sm.steps)
    if sm.distilled:
        steps = sm.steps                                      # fixed for distilled variants (09 §3b)
    fam = family(spec)
    guidance = (recipe.guidance if recipe.guidance is not None else sm.guidance) if fam.flux_guidance else None   # D89: no FluxGuidance, no guidance
    cfg = sm.cfg if (sm.distilled or sm.cfg_fixed) else (recipe.cfg if recipe.cfg is not None else sm.cfg)   # K: dev's CFG stays (a Klein base CFG carried over burnt it)
    sampler = recipe.sampler or sm.sampler
    if sampler not in SAMPLERS:
        raise CompileError(f"unknown sampler {sampler!r} (the pinned engine offers {len(SAMPLERS)})")
    scheduler = recipe.scheduler or sm.scheduler
    if scheduler not in SCHEDULERS and scheduler != FLUX2_SCHEDULE:
        raise CompileError(f"unknown scheduler {scheduler!r}")
    if scheduler == FLUX2_SCHEDULE and spec.graph not in registry.FLUX_GRAPHS:
        raise CompileError(f"the {FLUX2_SCHEDULE} schedule is FLUX.2's; {spec.short or spec.label} takes one of the engine's schedulers")
    weight_dtype = recipe.weight_dtype or sm.weight_dtype
    if weight_dtype not in WEIGHT_DTYPES:
        raise CompileError(f"unknown weight dtype {weight_dtype!r}")
    te_device = recipe.te_device or "default"
    if te_device not in TE_DEVICES:
        raise CompileError(f"unknown text-encoder device {te_device!r}")
    shift = recipe.base_shift is not None or recipe.max_shift is not None
    if shift and not fam.flux_shift:
        raise CompileError(f"base / max shift (ModelSamplingFlux) does not apply to {spec.short or spec.label}; its shift is {sm.model_shift}")
    base_shift = recipe.base_shift if recipe.base_shift is not None else (0.5 if shift else None)      # ModelSamplingFlux node defaults
    max_shift = recipe.max_shift if recipe.max_shift is not None else (1.15 if shift else None)
    mult = spec.geometry.size_mult
    w, h = snap(recipe.width, mult, mult, recipe.size_policy, "width"), snap(recipe.height, mult, mult, recipe.size_policy, "height")
    refs_max = spec.inputs.refs_max
    if len(recipe.refs) > refs_max and recipe.size_policy == "error":           # D73: no silent truncation — refused, field-named, on request
        raise FieldError("refs", len(recipe.refs), [refs_max], f"{spec.short or spec.label} takes at most {refs_max} reference image{'s' if refs_max != 1 else ''}; {len(recipe.refs)} given")
    if w * h > 4_200_000 or w < 64 or h < 64:
        raise CompileError(f"size {w}×{h} outside the 64 px – 4 MP range")
    clay = recipe.clay
    if clay is not None and (why := clay_picture.cannot(clay, spec)):
        raise FieldError("clay", clay.way, [], why)
    text, mode = serialize_prompt(recipe, spec)
    bind = binds_refs(recipe, spec)
    bindings = subject_bindings(recipe, spec)                                   # D93 (A3): what each linked subject got (the card shows its slots)
    return {"model_id": recipe.model_id, "te_id": resolve_te_id(spec, recipe.te_id) if spec.roles.te else None, "width": w, "height": h, "steps": steps, "guidance": guidance, "cfg": cfg,
            "sampler": sampler, "scheduler": scheduler, "turbo": turbo, "turbo_strength": float(recipe.turbo_strength) if turbo else None,
            "distilled": sm.distilled, "negative_used": bool(recipe.negative) and not sm.distilled and cfg > 1.0,   # K: at CFG 1 the sampler skips the uncond pass
            "weight_dtype": weight_dtype, "te_device": te_device, "base_shift": base_shift, "max_shift": max_shift,
            "tiled_vae": bool(recipe.tiled_vae), "tile_size": int(recipe.tile_size) if recipe.tiled_vae else None,
            "prompt_mode": mode, "serialized_prompt": text, "word_count": word_count(text), "token_estimate": int(word_count(text) * 1.4) + 8,
            "refs": min(len(recipe.refs), refs_max), "max_refs": refs_max, "refs_dropped": max(0, len(recipe.refs) - refs_max),
            "ref_notes": len(ref_notes(recipe, spec, {i for b in bindings for i in b["refs"]} if bind else None)), "loras": loras_summary(recipe.loras, roster),
            "bind_refs": bind, "bindings": bindings,
            **({"clay": {"way": clay.way, "told": clay_picture.told(clay, _said(recipe, spec), spec), "strength": clay.strength if clay.way == "over" else None,
                         **({"shows": clay.shows, "hold": clay.hold, "hold_until": clay.hold_until} if clay.way == "held" else {})}} if clay else {}),
            **({"look": {**recipe.look.model_dump(), "told": look.told(recipe, kept_refs(recipe, spec))}} if recipe.look else {}),   # D295 (2g): its pictures and LoRA files
            "style_id": recipe.style_id, "style_text": recipe.style_text}                                   # D85: what the Story style added (the manifest keeps both)


def build_t2i(recipe: T2I, roster: Roster, seed: int, out_prefix: str, ref_files: dict[str, str] | None = None, clay_name: str | None = None) -> Compiled:
    """`clay_name`: the clay picture at the new picture's own size, when it is painted over (D295 2f) or holds the picture (D307)."""
    spec = image_spec(recipe.model_id)
    ep = effective_params(recipe, roster)
    fam = family(spec)
    text = ep["serialized_prompt"]
    if not text.strip():
        raise CompileError("empty prompt")
    w, h = ep["width"], ep["height"]

    g: dict[str, Any] = {}
    model_link, clip, vae = _image_loaders(g, roster, spec, ep["te_id"], ep["te_device"], ep["weight_dtype"])
    prefix = spec.sampling.prompt_prefix or ""                                  # D91: Lumina 2's system prompt leads the positive (its example's)
    nid = 30
    if fam.own_words:
        nid = _words_and_pictures(g, clip, vae, prefix + text, recipe.negative if ep["negative_used"] else "", kept_refs(recipe, spec), ref_files)
    else:
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prefix + text, "clip": clip}}
    denoise = 1.0
    clay = recipe.clay
    if clay is not None and clay.way != "guide" and not clay_name:
        raise CompileError("the clay picture was not uploaded to the engine")
    if clay is not None and clay.way == "over":                                  # the way of Refine: the picture's own latent, and the schedule's last part
        denoise = float(clay.strength)
        g["100"] = {"class_type": "LoadImage", "inputs": {"image": clay_name}}
        g["8"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["100", 0], "vae": vae}}
    else:
        g["8"] = {"class_type": fam.latent, "inputs": {"width": w, "height": h, "batch_size": 1}}
    g["11"] = {"class_type": "SaveImage", "inputs": {"images": ["10", 0], "filename_prefix": out_prefix}}
    # decode: plain, or tiled for headroom on the Full tier (D13)
    if ep["tiled_vae"]:
        g["10"] = {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["9", 0], "vae": vae, "tile_size": int(ep["tile_size"]), "overlap": min(64, int(ep["tile_size"]) // 4),
                                                              "temporal_size": 64, "temporal_overlap": 8}}
    else:
        g["10"] = {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": vae}}
    if fam.clear:                                                                # D305: the picture without its alpha
        g["18"] = {"class_type": "SplitImageWithAlpha", "inputs": {"image": ["10", 0]}}
        g["11"]["inputs"]["images"] = ["18", 0]
    # reference images: LoadImage → (downscale) → VAEEncode → ReferenceLatent chained on the conditioning (D152: one helper with the Edit graphs)
    cond, nid = (["5", 0], nid) if fam.own_words else _ref_chain(g, ["5", 0], kept_refs(recipe, spec), ref_files, vae, recipe.ref_max_px)
    positive: list = cond
    negative: list = ["7", 0]
    if fam.flux_guidance:
        g["6"] = {"class_type": "FluxGuidance", "inputs": {"conditioning": cond, "guidance": float(ep["guidance"])}}
        positive = ["6", 0]
    if fam.own_words:
        negative = ["5", 1]
    elif ep["negative_used"] or not (fam.flux_guidance or ep["distilled"]):     # D89: a real-CFG family encodes its negative, empty or not (the templates')
        g["7"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative, "clip": clip}}
    else:
        g["7"] = {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}}
    if ep["base_shift"] is not None:                          # resolution-dependent shift instead of the model's constant (FLUX.2: 2.02)
        g["12"] = {"class_type": "ModelSamplingFlux", "inputs": {"model": model_link, "max_shift": float(ep["max_shift"]), "base_shift": float(ep["base_shift"]), "width": w, "height": h}}
        model_link = ["12", 0]
    if ep["turbo"]:
        _, lora = roster.require(spec.sampling.turbo.lora)  # type: ignore[union-attr]
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model_link, "lora_name": lora, "strength_model": float(ep["turbo_strength"])}}
        model_link = ["4", 0]
    model_link, nid = _lora_chain(g, model_link, recipe.loras, roster, nid)     # B11: after the reference nodes, never over them
    if clay is not None and clay.way == "held":                                  # D307: the control model is shown the clay's depth, its poses or its lines
        g["100"] = {"class_type": "LoadImage", "inputs": {"image": clay_name}}
        shown: list = ["100", 0]
        if clay.shows == "lines":                                                # drawn black on white; an outline is white on black to it
            g["101"] = {"class_type": "ImageInvert", "inputs": {"image": shown}}
            shown = ["101", 0]
        _, control = roster.require(spec.recipes.control or "")
        g["24"] = {"class_type": "ModelPatchLoader", "inputs": {"name": control}}
        g["25"] = {"class_type": "ZImageFunControlnet", "inputs": {"model": model_link, "model_patch": ["24", 0], "vae": vae, "strength": float(clay.hold), "start_percent": 0.0,
                                                                  "end_percent": float(clay.hold_until), "image": shown}}
        model_link = ["25", 0]
    if ep["scheduler"] == FLUX2_SCHEDULE:
        # BFL's resolution-shifted sigmas (Flux2Scheduler) need the custom sampler path; CFG > 1 keeps the negative through CFGGuider
        g["13"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": int(seed)}}
        g["14"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": ep["sampler"]}}
        sigmas: list = ["15", 0]
        whole = int(int(ep["steps"]) / denoise)                                 # as KSampler does it: a longer schedule, of which the last steps run
        g["15"] = {"class_type": "Flux2Scheduler", "inputs": {"steps": whole, "width": w, "height": h}}
        if whole > int(ep["steps"]):
            g["17"] = {"class_type": "SplitSigmas", "inputs": {"sigmas": ["15", 0], "step": whole - int(ep["steps"])}}
            sigmas = ["17", 1]
        if float(ep["cfg"]) > 1.0:
            g["16"] = {"class_type": "CFGGuider", "inputs": {"model": model_link, "positive": positive, "negative": negative, "cfg": float(ep["cfg"])}}
        else:
            g["16"] = {"class_type": "BasicGuider", "inputs": {"model": model_link, "conditioning": positive}}
        g["9"] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["13", 0], "guider": ["16", 0], "sampler": ["14", 0], "sigmas": sigmas, "latent_image": ["8", 0]}}
    else:
        g["9"] = {"class_type": "KSampler", "inputs": {"model": model_link, "seed": int(seed), "steps": int(ep["steps"]), "cfg": float(ep["cfg"]),
                                                     "sampler_name": ep["sampler"], "scheduler": ep["scheduler"], "positive": positive, "negative": negative,
                                                     "latent_image": ["8", 0], "denoise": denoise}}
    summary = {k: v for k, v in ep.items() if k != "serialized_prompt"}
    if prefix:
        summary["prompt_prefix"] = prefix                                           # the manifest keeps what the encoder saw before the prompt
    return Compiled(graph=g, output_node="11", summary=summary, serialized_prompt=text)


# ---- M5 edit recipes (10 §4, D7; graphs ported from engine/spikes/e8_inpaint.py) ------------------------------
def _flux2_loaders(g: dict[str, Any], roster: Roster, model_id: str, spec: ModelSpec, te_device: str | None = None,
                   te_id: str | None = None) -> list:
    """UNET / text encoder / VAE loaders for a FLUX.2-family model; returns the model link (the Turbo LoRA when the spec has one).
    `te_id` swaps in a listed alternate encoder (D31); a .gguf goes through CLIPLoaderGGUF."""
    if spec.graph not in registry.FLUX_GRAPHS:                     # D89: inpaint, tiled refine, Angle and Stage are FLUX.2-family graphs
        raise CompileError(f"{spec.short or spec.label} runs Generate and Refine only; this graph needs a FLUX.2-family model")
    if te_device is not None and te_device not in TE_DEVICES:
        raise CompileError(f"unknown text-encoder device {te_device!r}")
    _, unet = roster.require(model_id)
    _, te = roster.require(resolve_te_id(spec, te_id))
    _, vae = roster.require(spec.roles.vae or "")
    g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": spec.sampling.weight_dtype}}
    g["2"] = _te_loader(te, te_device)
    g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
    if spec.sampling.turbo:
        _, lora = roster.require(spec.sampling.turbo.lora)
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": lora, "strength_model": 1.0}}
        return ["4", 0]
    return ["1", 0]


def _image_loaders(g: dict[str, Any], roster: Roster, spec: ModelSpec, te_id: str | None, te_device: str | None,
                   weight_dtype: str) -> tuple[list, list, list]:
    """D89: the (model, clip, vae) links of a T2I / I2I graph for any image family — UNET + CLIP (the family's type) + VAE as "1" / "2" / "3"
    (the FLUX.2 graphs' ids, unchanged), or one CheckpointLoaderSimple as "1" (SD 3.5); then Chroma's T5 options ("21") and the family's
    shift node at the spec's `model_shift` ("22"). No Turbo LoRA — T2I chains it itself, the Edit graphs through `_flux2_loaders`."""
    fam = family(spec)
    _, main = roster.require(spec.id)
    if fam.clip_type is None:
        if te_id is not None or te_device not in (None, "default"):
            raise CompileError(f"{spec.short or spec.label} carries its encoders in one checkpoint: no encoder choice or device")
        g["1"] = {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": main}}
        model, clip, vae = ["1", 0], ["1", 1], ["1", 2]
    else:
        _, te = roster.require(resolve_te_id(spec, te_id))
        _, vae_name = roster.require(spec.roles.vae or "")
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": main, "weight_dtype": weight_dtype}}
        g["2"] = _te_loader(te, te_device, fam.clip_type)
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae_name}}
        model, clip, vae = ["1", 0], ["2", 0], ["3", 0]
    if fam.t5_options:
        g["21"] = {"class_type": "T5TokenizerOptions", "inputs": {"clip": clip, "min_padding": 0, "min_length": 0}}
        clip = ["21", 0]
    if fam.shift_node and spec.sampling.model_shift is not None:
        g["22"] = {"class_type": fam.shift_node, "inputs": {"model": model, "shift": float(spec.sampling.model_shift)}}
        model = ["22", 0]
    return model, clip, vae


def paint_params(recipe: Inpaint, spec: ModelSpec) -> dict[str, Any]:
    """D305: what a masked change paints at — the recipe's settings over the model's preset, as the form, the preview and the record show them. LanPaint
    (Fill, Outpaint) runs at the model's own steps and guidance for a change, the ICM modes and a control model at its preset."""
    sm, own = spec.sampling, bool(spec.recipes.control)
    lan = not own and recipe.mode in ("fill", "fill_hero", "outpaint")
    fast = bool(own and recipe.turbo and sm.turbo)
    steps = sm.turbo.steps if fast and sm.turbo else (sm.edit_steps if lan and sm.edit_steps is not None else sm.steps)
    guidance = (sm.edit_guidance if sm.edit_guidance is not None else sm.guidance) if lan else sm.cfg
    out: dict[str, Any] = {"steps": int(recipe.steps or steps), "guidance": float(recipe.guidance if recipe.guidance is not None else guidance)}
    if not own:
        return out
    sampler, scheduler = recipe.sampler or sm.sampler, recipe.scheduler or sm.scheduler
    if sampler not in SAMPLERS:
        raise CompileError(f"unknown sampler {sampler!r} (the pinned engine offers {len(SAMPLERS)})")
    if scheduler not in SCHEDULERS:
        raise CompileError(f"unknown scheduler {scheduler!r}")
    return out | {"sampler": sampler, "scheduler": scheduler, "shift": recipe.shift if recipe.shift is not None else sm.model_shift, "turbo": fast,
                  "turbo_strength": float(recipe.turbo_strength) if fast else None, "hold": float(recipe.hold), "hold_until": float(recipe.hold_until),
                  "reads_picture": bool(kept_refs(recipe, spec) or _PICTURE.search(recipe.prompt_text))}


def painted_seconds(recipe: Inpaint, spec: ModelSpec) -> float | None:
    """D305: a masked change with a control model at its engine size — `control_step` for each step, and the pictures read first (T6)."""
    if not spec.estimates.control_step:
        return None
    still, size, beside = spec.estimates.control_step
    ep, mp = paint_params(recipe, spec), recipe.max_pixels / 1_048_576
    pics = (mp if ep["reads_picture"] else 0.0) + ref_load(len(kept_refs(recipe, spec)), recipe.ref_max_px) / 4
    paint = ep["steps"] * (still + size * mp + beside * pics)
    return round(paint * (2.0 if ep["guidance"] > 1.0 else 1.0) + 4 * pics * (spec.estimates.ref_read_seconds or 0.0) + 4.0, 1)


def _paint_held(recipe: Inpaint, spec: ModelSpec, roster: Roster, seed: int, out_prefix: str, image_name: str, mask_name: str, w: int, h: int,
                ref_files: dict[str, str] | None) -> Compiled:
    """D305: Fill and Outpaint on Qwen-Image-2.1 — its control model is given the picture with the marked part blanked and holds what stands around it, the
    model paints there from the words alone. With basis pictures (or words that speak of image 1) it reads the picture as <image1> and them after it; that
    takes twice as long. What lies outside the mark is put back pixel for pixel."""
    ep = paint_params(recipe, spec)
    kept = kept_refs(recipe, spec)
    prompt = name_pictures(inpaint_words(recipe, spec), spec, 1 + len(kept) if ep["reads_picture"] else 0)
    g: dict[str, Any] = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}, "102": {"class_type": "LoadImageMask", "inputs": {"image": mask_name, "channel": "red"}}}
    model, clip, vae = _image_loaders(g, roster, spec, recipe.te_id, recipe.te_device, spec.sampling.weight_dtype)
    if ep["turbo"]:
        _, lora = roster.require(spec.sampling.turbo.lora)                           # type: ignore[union-attr]
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model, "lora_name": lora, "strength_model": ep["turbo_strength"]}}
        model = ["4", 0]
    model, _ = _lora_chain(g, model, recipe.loras, roster, 300)
    if ep["shift"] is not None:
        g["23"] = {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": model, "shift": float(ep["shift"])}}
        model = ["23", 0]
    _, control = roster.require(spec.recipes.control or "")
    g["24"] = {"class_type": "ModelPatchLoader", "inputs": {"name": control}}
    g["25"] = {"class_type": "ZImageFunControlnet", "inputs": {"model": model, "model_patch": ["24", 0], "vae": vae, "strength": ep["hold"], "start_percent": 0.0, "end_percent": ep["hold_until"],
                                                              "inpaint_image": ["100", 0], "mask": ["102", 0]}}
    _words_and_pictures(g, clip, vae, prompt, recipe.negative if ep["guidance"] > 1.0 else "", kept, ref_files, source=["100", 0] if ep["reads_picture"] else None)
    g["9"] = {"class_type": "EmptyLatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}}
    g["10"] = {"class_type": "KSampler", "inputs": {"model": ["25", 0], "seed": int(seed), "steps": ep["steps"], "cfg": ep["guidance"], "sampler_name": ep["sampler"], "scheduler": ep["scheduler"],
                                                  "positive": ["5", 0], "negative": ["5", 1], "latent_image": ["9", 0], "denoise": 1.0}}
    g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": vae}}
    g["12"] = {"class_type": "SplitImageWithAlpha", "inputs": {"image": ["11", 0]}}
    g["13"] = {"class_type": "ImageCompositeMasked", "inputs": {"destination": ["100", 0], "source": ["12", 0], "x": 0, "y": 0, "resize_source": False, "mask": ["102", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["13", 0], "filename_prefix": out_prefix}}
    summary = {"mode": recipe.mode, "model_id": spec.id, "width": w, "height": h, "seed": int(seed), "feather": recipe.feather, "margin_pct": recipe.margin_pct,
               "loras": loras_summary(recipe.loras, roster), **ep, "refs": len(kept)}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


def build_inpaint(recipe: Inpaint, roster: Roster, seed: int, out_prefix: str, image_name: str, mask_name: str, w: int, h: int,
                  variant: str = "full", ref_files: dict[str, str] | None = None) -> Compiled:
    model_id = inpaint_model_id(recipe, variant)
    spec = image_spec(model_id, "preset for inpaint model")
    if spec.recipes.control:
        if recipe.mode not in spec.recipes.inpaint:
            raise CompileError(f"{spec.short or spec.label} paints Fill and Outpaint only")
        return _paint_held(recipe, spec, roster, seed, out_prefix, image_name, mask_name, w, h, ref_files)
    ep = paint_params(recipe, spec)
    g: dict[str, Any] = {}
    model_link = _flux2_loaders(g, roster, model_id, spec, recipe.te_device, recipe.te_id)
    model_link, _ = _lora_chain(g, model_link, recipe.loras, roster, 300)           # LT1: the slots, after the Turbo LoRA the loaders chain
    prompt = inpaint_words(recipe, spec)
    g["100"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
    g["102"] = {"class_type": "LoadImageMask", "inputs": {"image": mask_name, "channel": "red"}}
    image, mask = ["100", 0], ["102", 0]
    summary: dict[str, Any] = {"mode": recipe.mode, "model_id": model_id, "width": w, "height": h, "seed": int(seed), "feather": recipe.feather, "margin_pct": recipe.margin_pct,
                               "loras": loras_summary(recipe.loras, roster)}
    if recipe.mode in ("fill", "fill_hero", "outpaint"):
        # LanPaint: image-encode with the mask, ReferenceLatent of the same image, custom sampler with LanPaint steps
        steps, guidance = ep["steps"], ep["guidance"]
        prompt_first = recipe.prompt_mode == "prompt_first"
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}}
        g["6"] = {"class_type": "FluxGuidance", "inputs": {"conditioning": ["5", 0], "guidance": guidance}}
        g["7"] = {"class_type": "LanPaint_ImageEncode", "inputs": {"image": image, "vae": ["3", 0], "mask": mask}}
        g["8"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["6", 0], "latent": ["7", 0]}}
        cond, _ = _ref_chain(g, ["8", 0], kept_refs(recipe, spec), ref_files, ["3", 0], recipe.ref_max_px)   # D152: the deck after the source
        g["9"] = {"class_type": "BasicGuider", "inputs": {"model": model_link, "conditioning": cond}}
        g["10"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": int(seed)}}
        g["11"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}}
        g["12"] = {"class_type": "Flux2Scheduler", "inputs": {"steps": steps, "width": w, "height": h}}
        g["13"] = {"class_type": "LanPaint_SamplerCustomAdvanced", "inputs": {"noise": ["10", 0], "guider": ["9", 0], "sampler": ["11", 0], "sigmas": ["12", 0],
                                                                              "latent_image": ["7", 0], "LanPaint_NumSteps": 5, "LanPaint_Lambda": 8.0 if prompt_first else 5.0,
                                                                              "LanPaint_StepSize": 0.15, "LanPaint_PromptMode": "Prompt First" if prompt_first else "Image First", "LanPaint_Info": "loom2"}}
        g["14"] = {"class_type": "LanPaint_ImageDecode", "inputs": {"samples": ["13", 0], "vae": ["3", 0], "image": image, "mask": mask, "blend_overlap": 9}}
        out = "14"
        summary |= {"sampler": "lanpaint", "steps": steps, "guidance": guidance, "lambda": 8.0 if prompt_first else 5.0, "prompt_mode": recipe.prompt_mode}
    else:
        # ICM: InpaintModelConditioning + ReferenceLatent (+ the hole neutralised to mid grey for Remove, E8b / Q17)
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["2", 0]}}
        ref_pixels: list = image
        if recipe.mode == "remove" and not recipe.prefill:          # D62: a content-aware pre-fill is the reference instead of mid grey
            g["15"] = {"class_type": "EmptyImage", "inputs": {"width": w, "height": h, "batch_size": 1, "color": 0x808080}}
            g["16"] = {"class_type": "ImageCompositeMasked", "inputs": {"destination": image, "source": ["15", 0], "x": 0, "y": 0, "resize_source": False, "mask": mask}}
            ref_pixels = ["16", 0]
        g["7"] = {"class_type": "VAEEncode", "inputs": {"pixels": ref_pixels, "vae": ["3", 0]}}
        g["8"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["5", 0], "latent": ["7", 0]}}
        cond, _ = _ref_chain(g, ["8", 0], kept_refs(recipe, spec), ref_files, ["3", 0], recipe.ref_max_px)   # D152: the deck after the source
        g["9"] = {"class_type": "InpaintModelConditioning", "inputs": {"positive": cond, "negative": ["6", 0], "vae": ["3", 0], "pixels": image, "mask": mask, "noise_mask": True}}
        g["10"] = {"class_type": "DifferentialDiffusion", "inputs": {"model": model_link}}
        g["11"] = {"class_type": "KSampler", "inputs": {"model": ["10", 0], "seed": int(seed), "steps": ep["steps"], "cfg": ep["guidance"],
                                                        "sampler_name": "euler", "scheduler": "simple", "positive": ["9", 0], "negative": ["9", 1],
                                                        "latent_image": ["9", 2], "denoise": 1.0}}
        g["12"] = {"class_type": "VAEDecode", "inputs": {"samples": ["11", 0], "vae": ["3", 0]}}
        g["13"] = {"class_type": "ImageCompositeMasked", "inputs": {"destination": image, "source": ["12", 0], "x": 0, "y": 0, "resize_source": False, "mask": mask}}
        out = "13"
        summary |= {"sampler": "icm", "steps": ep["steps"], "cfg": ep["guidance"], "hole": recipe.mode == "remove", "prefill": bool(recipe.prefill)}
    summary["refs"] = len(kept_refs(recipe, spec))
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": [out, 0], "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


REFINE_NEGATIVE = "blurry, low quality, text, watermark"


def refine_params(recipe: I2I, spec: ModelSpec) -> dict[str, Any]:
    """D305: what a refine runs at — the recipe's settings over the model's, as the form, the preview and the record show them. `guidance` is the model's own
    (FLUX.2), else the CFG; `negative` None: this model runs without one."""
    sm, fam = spec.sampling, family(spec)
    fast = bool(fam.own_words and recipe.turbo and sm.turbo)
    steps = sm.turbo.steps if fast and sm.turbo else (sm.edit_steps if sm.edit_steps is not None else sm.steps)
    cfg = float(recipe.guidance if recipe.guidance is not None and not fam.flux_guidance else sm.cfg)
    flux = spec.graph in registry.FLUX_GRAPHS
    sampler, scheduler = recipe.sampler or ("euler" if flux else sm.sampler), recipe.scheduler or ("simple" if flux else sm.scheduler)
    if sampler not in SAMPLERS:
        raise CompileError(f"unknown sampler {sampler!r} (the pinned engine offers {len(SAMPLERS)})")
    if scheduler not in SCHEDULERS:
        raise CompileError(f"unknown scheduler {scheduler!r}")
    none = sm.edit_negative == "zero_out" or (not flux and sm.distilled and cfg <= 1.0) or (fam.own_words and cfg <= 1.0)
    return {"steps": int(recipe.steps or steps), "cfg": cfg, "guidance": float(recipe.guidance if recipe.guidance is not None else sm.guidance) if fam.flux_guidance else None,
            "sampler": sampler, "scheduler": scheduler, "negative": None if none else (recipe.negative.strip() or REFINE_NEGATIVE),
            "turbo": fast, "turbo_strength": float(recipe.turbo_strength) if fast else None}


def refined_seconds(recipe: I2I, spec: ModelSpec) -> float | None:
    """D305: a refine on 2.1 at 1280 × 720 (the picture's own size is read when it runs): all its steps, whatever the strength, and its basis pictures."""
    est, sm = spec.estimates, spec.sampling
    if est.base_seconds is None or est.ref_read_seconds is None:
        return est.doc_seconds
    ep, load = refine_params(recipe, spec), ref_load(len(kept_refs(recipe, spec)), recipe.ref_max_px)
    paint = est.base_seconds * (1280 * 720) / (960 * 544) * ep["steps"] / max(1, sm.steps) + load * (est.ref_step_seconds or 0.0) * ep["steps"]
    return round(paint * (2.0 if ep["cfg"] > 1.0 else 1.0) + load * est.ref_read_seconds + 7.0, 1)


def build_i2i(recipe: I2I, roster: Roster, seed: int, out_prefix: str, image_name: str, w: int, h: int, ref_files: dict[str, str] | None = None) -> Compiled:
    spec = image_spec(recipe.model_id, "preset for refine model")
    sm = spec.sampling
    if not spec.recipes.i2i:
        raise CompileError("refine needs Klein base or FLUX.2 dev: distilled Klein cannot partial-denoise (04 §4)")
    fam = family(spec)
    flux = spec.graph in registry.FLUX_GRAPHS
    ep = refine_params(recipe, spec)
    g: dict[str, Any] = {}
    if flux:
        model_link = _flux2_loaders(g, roster, recipe.model_id, spec, recipe.te_device, recipe.te_id)
        clip, vae = ["2", 0], ["3", 0]
    else:                                                                           # D89: the creative families, at their own sampler / scheduler
        model_link, clip, vae = _image_loaders(g, roster, spec, recipe.te_id, recipe.te_device, sm.weight_dtype)
    if ep["turbo"]:                                                                 # D305: 2.1's fast LoRA
        _, lora = roster.require(sm.turbo.lora)                                     # type: ignore[union-attr]
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model_link, "lora_name": lora, "strength_model": ep["turbo_strength"]}}
        model_link = ["4", 0]
    model_link, _ = _lora_chain(g, model_link, recipe.loras, roster, 300)           # LT1: the slots
    strength = max(0.05, min(1.0, float(recipe.strength)))
    kept = kept_refs(recipe, spec)
    prompt = name_pictures(recipe.prompt_text.strip(), spec, len(kept))
    positive: list = ["5", 0]
    if fam.own_words:
        _words_and_pictures(g, clip, vae, prompt, ep["negative"] or "", kept, ref_files)
    else:
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": (sm.prompt_prefix or "") + prompt, "clip": clip}}   # D91: a system prompt first (Lumina 2)
    if fam.flux_guidance:
        g["6"] = {"class_type": "FluxGuidance", "inputs": {"conditioning": ["5", 0], "guidance": ep["guidance"]}}
        positive = ["6", 0]
    if flux:                                                                        # D152: the deck's references on the FLUX.2 family (ReferenceLatent)
        positive, _ = _ref_chain(g, positive, kept, ref_files, vae, recipe.ref_max_px)
    negative: list = ["7", 0]
    if fam.own_words:
        negative = ["5", 1]
    elif ep["negative"] is None:
        g["7"] = {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}}
    else:
        g["7"] = {"class_type": "CLIPTextEncode", "inputs": {"text": ep["negative"], "clip": clip}}
    g["100"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
    g["8"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["100", 0], "vae": vae}}
    g["9"] = {"class_type": "KSampler", "inputs": {"model": model_link, "seed": int(seed), "steps": ep["steps"], "cfg": ep["cfg"], "sampler_name": ep["sampler"], "scheduler": ep["scheduler"],
                                                 "positive": positive, "negative": negative, "latent_image": ["8", 0], "denoise": strength}}
    g["10"] = {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": vae}}
    if fam.clear:                                                                   # D305: the picture without its alpha
        g["12"] = {"class_type": "SplitImageWithAlpha", "inputs": {"image": ["10", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["12" if fam.clear else "10", 0], "filename_prefix": out_prefix}}
    summary = {"model_id": recipe.model_id, "source": recipe.source, "strength": strength, "loras": loras_summary(recipe.loras, roster), "steps": ep["steps"], "cfg": ep["cfg"],
               "guidance": ep["guidance"], "width": w, "height": h, "seed": int(seed)}
    if not flux or recipe.sampler or recipe.scheduler:
        summary |= {"sampler": ep["sampler"], "scheduler": ep["scheduler"]}
    if fam.own_words:
        summary |= {"turbo": ep["turbo"], "turbo_strength": ep["turbo_strength"], "refs": len(kept)}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


# ---- P14 (D82): a new viewpoint of an asset — the E12 pair (D77), ported from engine/spikes/e12_angles.py --------------------
# The angles LoRA's own instructions (dx8152; Chinese, no trigger word) and the Klein prompt shape that kept identity in E12 (C2).
ANGLE_INSTRUCTIONS: dict[str, str] = {
    "left45": "将镜头向左旋转45度", "right45": "将镜头向右旋转45度", "left90": "将镜头向左旋转90度", "right90": "将镜头向右旋转90度",   # E-W2: a quarter turn
    "topdown": "将镜头转为俯视", "closeup": "将镜头转为特写镜头", "wide": "将镜头转为广角镜头",
}
KLEIN_VIEWS: dict[str, tuple[str, str]] = {
    "left45": ("a 45-degree front three-quarter view from the subject's left", "a front three-quarter angle 45 degrees to the left, eye-level"),
    "right45": ("a 45-degree front three-quarter view from the subject's right", "a front three-quarter angle 45 degrees to the right, eye-level"),
    "left90": ("a side view in exact profile", "a quarter turn round it to the left, eye-level: what is at the left of the input image now faces the camera"),
    "right90": ("a side view in exact profile", "a quarter turn round it to the right, eye-level: what is at the right of the input image now faces the camera"),
    "topdown": ("a high-angle top-down view", "directly above, looking straight down"),
    "closeup": ("a close-up detail view of the main subject's face and shoulders", "close up"),
    "wide": ("a wide shot showing the whole scene around the subject", "far back, a wide angle"),
}
KLEIN_VIEW_PROMPT = ("Using the input image as the strict visual reference, create {view} of the same subject. Preserve the exact identity, "
                     "proportions, silhouette, materials, colours, clothing, markings and design language from the input image. Preserve the "
                     "same expression, pose, posture, gesture and object positions; the subject stays in the same moment, only viewed from "
                     "{angle}. Photorealistic, same subject, same pose, same setting and lighting, only the viewing angle changes.")


def reangle_view(recipe: Reangle) -> tuple[int, Height, bool]:
    """Where the camera stands (`views`): as set, and what is blank as the move says."""
    turn, height, close = MOVE_VIEWS[recipe.move]
    return (turn if recipe.turn is None else recipe.turn, recipe.height or height, close if recipe.close is None else recipe.close)


def reangle_prompt(recipe: Reangle, variant: str = "full") -> str:
    """The exact text the engine gets: the method's own instruction for the move, then the recipe's sentence (if any)."""
    extra = recipe.prompt_text.strip()
    if reangle_method(recipe, variant) == "views":
        turn, height, close = reangle_view(recipe)
        return f"<mva> {TURNS[turn]}, {HEIGHTS[height]}{' close-up' if close else ''}" + (f". {extra}" if extra else "")
    if reangle_method(recipe, variant) == "angles_lora":
        return ANGLE_INSTRUCTIONS[recipe.move] + (f"，{extra}" if extra else "")
    view, angle = KLEIN_VIEWS[recipe.move]
    return KLEIN_VIEW_PROMPT.format(view=view, angle=angle) + (f" {extra}" if extra else "")


def _as_change(recipe: Reangle, spec: ModelSpec, words: str = "") -> Instruct:
    """D305: a new angle with the settings of a change by words; `views` is one, in the words its LoRA was taught."""
    return Instruct(model_id=spec.id, prompt_text=words, max_pixels=recipe.max_pixels, turbo=recipe.turbo, turbo_strength=recipe.turbo_strength, steps=recipe.steps, cfg=recipe.cfg,
                    negative=recipe.negative, sampler=recipe.sampler, scheduler=recipe.scheduler, loras=[LoraRef(model_id=spec.recipes.angles, strength=recipe.strength)] if spec.recipes.angles else [])


def reangle_params(recipe: Reangle, spec: ModelSpec) -> dict[str, Any]:
    """What a new angle runs at, as the preview and the record show it."""
    ep = instruct_params(_as_change(recipe, spec), spec)
    klein = spec.recipes.reangle == "klein_prompt"                     # at the picture's own size, and no LoRA turns its camera
    turn, height, close = reangle_view(recipe)
    return {**{k: ep[k] for k in ("steps", "cfg", "sampler", "scheduler")}, **({"turn": turn, "height": height, "close": close, "turbo": ep["turbo"], "turbo_strength": ep["turbo_strength"]} if spec.recipes.angles else {}),
            "strength": None if klein else float(recipe.strength), "max_pixels": None if klein else recipe.max_pixels}


def reangle_seconds(recipe: Reangle, spec: ModelSpec) -> float | None:
    return instruct_seconds(_as_change(recipe if spec.recipes.reangle != "klein_prompt" else recipe.model_copy(update={"max_pixels": 1_048_576}), spec), spec)


def reangle_weights(spec: ModelSpec, turbo: bool = False) -> list[str]:
    """What `build_reangle` loads; `recipe_weights` and `/capabilities.reangle` read this one list."""
    return [*instruct_weights(spec, turbo), spec.recipes.angles] if spec.recipes.angles else spec.weights()


def build_reangle(recipe: Reangle, roster: Roster, seed: int, out_prefix: str, image_name: str, w: int, h: int, variant: str = "full") -> Compiled:
    """angles_lora: Qwen-Image-Edit 2509 fp8 + Lightning 4-step + the Multiple-angles LoRA, the source through TextEncodeQwenImageEditPlus and
    as the latent (1 MP, the LoRA's training size). klein_prompt: Klein 9B (4B under `open`), the source as ReferenceLatent, the
    strict-reference prompt, the output at the source's size. Both measured in E12 (journal 2026-10-12). views (D305): Qwen-Image-2.1 with the
    Multiple Angles LoRA, its graph of a change by words."""
    method = reangle_method(recipe, variant)
    try:
        spec = registry.get(reangle_model_id(recipe, variant))
    except ValueError as e:
        raise CompileError(str(e)) from e
    if spec is None or spec.recipes.reangle != method:
        raise CompileError(f"no spec implements the angles method {method!r}")
    prompt, ep = reangle_prompt(recipe, variant), reangle_params(recipe, spec)
    summary = {"model_id": spec.id, "method": method, "method_requested": recipe.method, "move": recipe.move, **ep, "seed": int(seed), "source_size": [w, h]}   # what was asked and what ran
    if method == "views":
        c = build_instruct(_as_change(recipe, spec, prompt), roster, seed, out_prefix, image_name)
        return Compiled(graph=c.graph, output_node=c.output_node, summary=summary, serialized_prompt=c.serialized_prompt)
    g: dict[str, Any] = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}}
    if method == "angles_lora":
        _, unet = roster.require(spec.id)
        _, te = roster.require(spec.roles.te.default)                  # type: ignore[union-attr]
        _, vae = roster.require(spec.roles.vae or "")
        _, lightning = roster.require(spec.roles.extra["lightning"])
        _, angles = roster.require(spec.roles.extra["angles"])
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": spec.sampling.weight_dtype}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "qwen_image", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": lightning, "strength_model": 1.0}}
        g["41"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["4", 0], "lora_name": angles, "strength_model": ep["strength"]}}
        g["5"] = {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["41", 0], "shift": float(spec.sampling.model_shift or 3.0)}}
        g["6"] = {"class_type": "CFGNorm", "inputs": {"model": ["5", 0], "strength": 1.0}}
        g["20"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": ["100", 0], "upscale_method": "lanczos", "megapixels": round(recipe.max_pixels / 1048576, 2), "resolution_steps": 8}}
        g["7"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["2", 0], "prompt": prompt, "vae": ["3", 0], "image1": ["20", 0]}}
        g["8"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["2", 0], "prompt": recipe.negative, "vae": ["3", 0], "image1": ["20", 0]}}
        g["9"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["20", 0], "vae": ["3", 0]}}
        g["10"] = {"class_type": "KSampler", "inputs": {"model": ["6", 0], "seed": int(seed), "steps": ep["steps"], "cfg": ep["cfg"],
                                                      "sampler_name": ep["sampler"], "scheduler": ep["scheduler"],
                                                      "positive": ["7", 0], "negative": ["8", 0], "latent_image": ["9", 0], "denoise": 1.0}}
    else:
        model_link = _flux2_loaders(g, roster, spec.id, spec, None, recipe.te_id)
        mult = spec.geometry.size_mult
        ow, oh = max(mult, (w // mult) * mult), max(mult, (h // mult) * mult)
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative, "clip": ["2", 0]}}
        g["7"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["100", 0], "vae": ["3", 0]}}
        g["8"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["5", 0], "latent": ["7", 0]}}
        g["9"] = {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": ow, "height": oh, "batch_size": 1}}
        g["10"] = {"class_type": "KSampler", "inputs": {"model": model_link, "seed": int(seed), "steps": ep["steps"], "cfg": ep["cfg"],
                                                      "sampler_name": ep["sampler"], "scheduler": ep["scheduler"],
                                                      "positive": ["8", 0], "negative": ["6", 0], "latent_image": ["9", 0], "denoise": 1.0}}
    g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": ["3", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["11", 0], "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


def instruct_weights(spec: Any, turbo: bool = False) -> list[str]:
    """Review K28: what `build_instruct` loads — the transformer, the encoder, the VAE and the Lightning LoRA (not the angles LoRA, which
    is Reangle's); `recipe_weights` and `/capabilities.instruct` read this one list. D305: 2.1's fast LoRA where it is asked for."""
    ids = [spec.id, spec.roles.te.default if spec.roles.te else None, spec.roles.vae, spec.roles.extra.get("lightning"),
           spec.sampling.turbo.lora if turbo and spec.sampling.turbo else None]
    return list(dict.fromkeys(x for x in ids if x))


def instruct_params(recipe: Instruct, spec: ModelSpec) -> dict[str, Any]:
    """D305: what a change by words runs at — the recipe's settings over the model's preset, as the preview and the record show them."""
    sm = spec.sampling
    fast = bool(recipe.turbo and sm.turbo)
    sampler, scheduler = recipe.sampler or sm.sampler, recipe.scheduler or sm.scheduler
    if sampler not in SAMPLERS:
        raise CompileError(f"unknown sampler {sampler!r} (the pinned engine offers {len(SAMPLERS)})")
    if scheduler not in SCHEDULERS:
        raise CompileError(f"unknown scheduler {scheduler!r}")
    if recipe.te_device is not None and recipe.te_device not in TE_DEVICES:
        raise CompileError(f"unknown text-encoder device {recipe.te_device!r}")
    kept, most = kept_refs(recipe, spec), max(0, spec.inputs.refs_max - 1)
    return {"steps": int(recipe.steps or (sm.turbo.steps if fast and sm.turbo else sm.steps)), "cfg": float(recipe.cfg if recipe.cfg is not None else sm.cfg),
            "sampler": sampler, "scheduler": scheduler, "shift": recipe.shift if recipe.shift is not None else sm.model_shift, "turbo": fast,
            "turbo_strength": float(recipe.turbo_strength) if fast else None, "refs": len(kept), "max_refs": most, "refs_dropped": len(recipe.refs) - len(kept),
            "words": name_pictures(inpaint_words(recipe, spec), spec, 1 + len(kept))}


def instruct_seconds(recipe: Instruct, spec: ModelSpec) -> float | None:
    """D305: a change by words at its engine size. 2.1 reads the picture and every basis picture first (`ref_read_seconds`), then paints with them beside it."""
    est, sm, ep = spec.estimates, spec.sampling, instruct_params(recipe, spec)
    if est.base_seconds is None:
        return None
    twice = 2.0 if ep["cfg"] > 1.0 else 1.0
    if est.ref_read_seconds is None:                                                # 2509: measured at 1 MP and its four steps (E12)
        return round(est.base_seconds * (recipe.max_pixels / 1_048_576) * (ep["steps"] / max(1, sm.steps)) * twice, 1)
    load = recipe.max_pixels / 512 ** 2 + ref_load(ep["refs"], recipe.ref_max_px)
    paint = est.base_seconds * recipe.max_pixels / (960 * 544) * ep["steps"] / max(1, sm.steps) + load * (est.ref_step_seconds or 0.0) * ep["steps"]
    return round(paint * twice + load * est.ref_read_seconds + 7.0, 1)               # T6: 68 s with the picture alone, about 7 of them bringing the encoder in


def build_instruct(recipe: Instruct, roster: Roster, seed: int, out_prefix: str, image_name: str, ref_files: dict[str, str] | None = None) -> Compiled:
    """D151: an edit by instruction — the angles verb's graph (build_reangle, angles_lora) without the angles LoRA: Qwen-Image-Edit 2509 fp8 +
    Lightning 4-step, the source through TextEncodeQwenImageEditPlus with the instruction and as the latent at ≤ max_pixels (the
    pipeline brings the result back to the source's size). D305: Qwen-Image-2.1 instead, whose own text node takes the source as <image1>, the basis
    pictures after it, and gives the latent of the source's size."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.instruct:
        raise CompileError(f"{recipe.model_id!r} does not edit by instruction")
    if not recipe.prompt_text.strip():
        raise CompileError("an edit by instruction needs the instruction (what to change)")
    ep = instruct_params(recipe, spec)
    prompt = ep["words"]
    summary = {"model_id": spec.id, "instruction": prompt, "source": recipe.source, "max_pixels": recipe.max_pixels, "seed": int(seed), "loras": loras_summary(recipe.loras, roster),
               **{k: v for k, v in ep.items() if k != "words"}}
    if spec.graph in registry.BASIS_GRAPHS:
        g = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}}
        model, clip, vae = _image_loaders(g, roster, spec, None, recipe.te_device, spec.sampling.weight_dtype)
        if ep["turbo"]:
            _, lora = roster.require(spec.sampling.turbo.lora)                       # type: ignore[union-attr]
            g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model, "lora_name": lora, "strength_model": ep["turbo_strength"]}}
            model = ["4", 0]
        model, _ = _lora_chain(g, model, recipe.loras, roster, 300)
        if ep["shift"] is not None:
            g["23"] = {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": model, "shift": float(ep["shift"])}}
            model = ["23", 0]
        _words_and_pictures(g, clip, vae, prompt, recipe.negative if ep["cfg"] > 1.0 else "", kept_refs(recipe, spec), ref_files, source=["100", 0])
        g["10"] = {"class_type": "KSampler", "inputs": {"model": model, "seed": int(seed), "steps": ep["steps"], "cfg": ep["cfg"], "sampler_name": ep["sampler"], "scheduler": ep["scheduler"],
                                                      "positive": ["5", 0], "negative": ["5", 1], "latent_image": ["5", 2], "denoise": 1.0}}
        g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": vae}}
        g["12"] = {"class_type": "SplitImageWithAlpha", "inputs": {"image": ["11", 0]}}
        g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["12", 0], "filename_prefix": out_prefix}}
        return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)
    _, unet = roster.require(spec.id)
    _, te = roster.require(spec.roles.te.default)                      # type: ignore[union-attr]
    _, vae = roster.require(spec.roles.vae or "")
    _, lightning = roster.require(spec.roles.extra["lightning"])
    g: dict[str, Any] = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}}
    g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": spec.sampling.weight_dtype}}
    g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "qwen_image", "device": recipe.te_device or "default"}}
    g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
    g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": lightning, "strength_model": 1.0}}
    model, _ = _lora_chain(g, ["4", 0], recipe.loras, roster, 300)
    g["5"] = {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": model, "shift": float(ep["shift"] if ep["shift"] is not None else 3.0)}}
    g["6"] = {"class_type": "CFGNorm", "inputs": {"model": ["5", 0], "strength": 1.0}}
    g["20"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": ["100", 0], "upscale_method": "lanczos", "megapixels": round(recipe.max_pixels / 1048576, 2), "resolution_steps": 8}}
    g["7"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["2", 0], "prompt": prompt, "vae": ["3", 0], "image1": ["20", 0]}}
    g["8"] = {"class_type": "TextEncodeQwenImageEditPlus", "inputs": {"clip": ["2", 0], "prompt": recipe.negative, "vae": ["3", 0], "image1": ["20", 0]}}
    g["9"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["20", 0], "vae": ["3", 0]}}
    g["10"] = {"class_type": "KSampler", "inputs": {"model": ["6", 0], "seed": int(seed), "steps": ep["steps"], "cfg": ep["cfg"],
                                                  "sampler_name": ep["sampler"], "scheduler": ep["scheduler"],
                                                  "positive": ["7", 0], "negative": ["8", 0], "latent_image": ["9", 0], "denoise": 1.0}}
    g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": ["3", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["11", 0], "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


def apart_weights(spec: Any) -> list[str]:
    """What `build_take_apart` loads; `recipe_weights` and `/capabilities.take_apart` read this one list."""
    ids = [spec.id, spec.roles.te.default if spec.roles.te else None, spec.roles.vae]
    return list(dict.fromkeys(x for x in ids if x))


def build_take_apart(recipe: TakeApart, roster: Roster, seed: int, out_prefix: str, image_name: str, w: int, h: int) -> Compiled:
    """D306: a picture into layers — the pinned engine's template image_qwen_image_layered. The latent holds the picture itself first (cut off), then the
    layers, the lowest first; each is decoded to RGBA and saved as a picture of its own."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.apart:
        raise CompileError(f"{recipe.model_id!r} does not take a picture apart")
    sm = spec.sampling
    _, unet = roster.require(spec.id)
    _, te = roster.require(spec.roles.te.default)                      # type: ignore[union-attr]
    _, vae = roster.require(spec.roles.vae or "")
    steps, cfg, shift = int(recipe.steps or sm.steps), float(recipe.cfg if recipe.cfg is not None else sm.cfg), float(recipe.shift if recipe.shift is not None else sm.model_shift or 1.0)
    sampler, scheduler = recipe.sampler or sm.sampler, recipe.scheduler or sm.scheduler
    if sampler not in SAMPLERS:
        raise CompileError(f"unknown sampler {sampler!r}")
    if scheduler not in SCHEDULERS:
        raise CompileError(f"unknown scheduler {scheduler!r}")
    words = recipe.prompt_text.strip()
    if words == recipe.negative.strip():                               # both sides say the same: guidance compares nothing, and leaving it out halves each step
        cfg = 1.0
    g: dict[str, Any] = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}}
    g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": sm.weight_dtype}}
    g["2"] = _te_loader(te, recipe.te_device, "qwen_image")
    g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
    g["4"] = {"class_type": "ModelSamplingAuraFlow", "inputs": {"model": ["1", 0], "shift": shift}}
    g["5"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["100", 0], "vae": ["3", 0]}}
    g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": words, "clip": ["2", 0]}}
    g["7"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative.strip(), "clip": ["2", 0]}}
    g["8"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["6", 0], "latent": ["5", 0]}}
    g["9"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["7", 0], "latent": ["5", 0]}}
    g["10"] = {"class_type": "EmptyQwenImageLayeredLatentImage", "inputs": {"width": w, "height": h, "layers": int(recipe.parts), "batch_size": 1}}
    g["11"] = {"class_type": "KSampler", "inputs": {"model": ["4", 0], "seed": int(seed), "steps": steps, "cfg": cfg, "sampler_name": sampler, "scheduler": scheduler,
                                                  "positive": ["8", 0], "negative": ["9", 0], "latent_image": ["10", 0], "denoise": 1.0}}
    g["12"] = {"class_type": "LatentCut", "inputs": {"samples": ["11", 0], "dim": "t", "index": 1, "amount": 16384}}
    g["13"] = {"class_type": "LatentCutToBatch", "inputs": {"samples": ["12", 0], "dim": "t", "slice_size": 1}}
    g["14"] = {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["3", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["14", 0], "filename_prefix": out_prefix}}
    summary = {"model_id": spec.id, "parts": int(recipe.parts), "width": w, "height": h, "steps": steps, "cfg": cfg, "model_shift": shift, "sampler": sampler, "scheduler": scheduler,
               "seed": int(seed), "source": recipe.source, "pixels": recipe.pixels}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=words)


# ---- P13 ST3 (D78, 16 §7): the Stage → image graphs, ported from engine/spikes/e10_stage.py ----------------------------------------
STAGE_CLAY_LEAD = ("Image 1 is a grey clay blocking of this exact shot: the grey mannequins stand for the people described below, the grey blocks for the "
                   "set and props. Render it as a finished cinematic still: keep image 1's camera, framing, composition, and every figure's pose, "
                   "position and size exactly; replace every mannequin with its person and the clay with the real scene, nothing stays grey.")
STAGE_POSE_LEAD = "apply pose from image 1 with reference from image 2."
# D111 (PS5b): a plate — the clay lead names mannequins and people, and the rig's first plate came back with two men in the empty room
STAGE_SET_LEAD = ("Image 1 is a grey clay blocking of an empty set: the grey surfaces stand for the place described below. Render it as a finished "
                  "cinematic still of the empty place: keep image 1's camera, framing and composition exactly, and replace the clay with the real "
                  "surfaces. There are no people, no figures and no objects in it; nothing stays grey.")
# K5d (D212, E81): a sketch pass read by Klein 9B — t2i with the sketch as image 1 (a reference latent) and this lead, E81's own words
STAGE_SKETCH_LEAD = ("Image 1 is a rough sketch of this exact shot, drawn with a mouse: black lines on white. Render it as a finished cinematic photograph: "
                     "keep image 1's camera, framing, composition, perspective and every figure's place and pose; the lines are outlines, not objects — "
                     "draw no lines, no paper and no pencil marks.")
STAGE_NEG = "blurry, low quality, deformed, extra limbs, text, watermark"
STAGE_HINTS = {"clay": "keeps the blocking (E10: 10/10 on the sheet); limbs may drift (PCK 0.60)",
               "refcontrol": "exact limbs (PCK 0.86) from the pose pass; needs one reference image, ≈ 6× slower"}


def stage_pass_for(method: str) -> str:
    """The pass a method takes as image 1: the clay for `clay`, the pose map for `refcontrol` (D81: the pose pass alone)."""
    return "pose" if method == "refcontrol" else "clay"


def stage_refs(recipe: StageShot, spec: ModelSpec) -> list[RefImage]:
    """The references that follow image 1: `refcontrol` takes exactly one (image 2), `clay` fills the model's remaining slots."""
    room = 1 if spec.recipes.stage == "refcontrol" else max(0, spec.inputs.refs_max - 1)
    return recipe.refs[:room]


def stage_binds(recipe: StageShot, spec: ModelSpec | None) -> bool:
    """D93 (C8): whether the prompt binds each figure to its references — the recipe's choice, else the method's spec (`inputs.bind_refs`)."""
    return bool(spec) and (recipe.bind_refs if recipe.bind_refs is not None else bool(spec.inputs.bind_refs))


def stage_bindings(recipe: StageShot, spec: ModelSpec | None) -> list[dict[str, Any]]:
    """D93 (C8): each figure bound to a character (resolved mentions with `figure`, in screen order left to right — `figure` N is its place,
    1-based) and the images it was given, numbered as the prompt numbers them (image 1 is the pass, the references follow from 2)."""
    kept = stage_refs(recipe, spec) if spec else []
    out = []
    for k, m in enumerate(m for m in recipe.mentions if m.figure and m.profile_id):
        b = _binding(m, "figure", k, recipe.refs, kept, offset=1)
        out.append({**b, "figure": k + 1, "object_id": m.figure, "composed": m.composed})
    return out


def stage_prompt(recipe: StageShot, variant: str = "full") -> str:
    """The exact text the engine gets: the method's lead sentence about image 1, then a sentence per noted reference ("Image 2 shows …",
    D73), then the recipe's own sentence. D93 (C8): the figures bound to characters, left to right, each with its sheet — and, when the
    method binds, its own range ("figure 1 is Mara (reference images 2–3), …"; those images' sentences are then said by the figure)."""
    spec = registry.get(stage_model_id(recipe, variant))
    extra = recipe.prompt_text.strip()
    figs = stage_bindings(recipe, spec)
    bind = stage_binds(recipe, spec)
    bound = {i for b in figs for i in b["refs"]} if bind else set()
    named = lambda b: _lead(b["composed"] or "", b["name"] or "", "") if (b["composed"] or "").lower().startswith((b["name"] or "").lower()) else ", ".join(x for x in (b["name"], b["composed"]) if x)  # noqa: E731
    who = "; ".join(f"figure {b['figure']} is " + (_lead(named(b), b["name"] or "", b["span"]) if bind else named(b)) for b in figs)
    figures = f"From left to right in image 1: {who}." if figs else ""
    if recipe.method == "refcontrol":
        text = STAGE_POSE_LEAD
    else:
        text = STAGE_SET_LEAD if recipe.empty else STAGE_CLAY_LEAD
    notes = [(i + 2, r.note.strip().rstrip(".")) for i, r in enumerate(stage_refs(recipe, spec) if spec else []) if r.note and r.note.strip() and (i + 2) not in bound]
    if recipe.method == "refcontrol":
        notes = []                                                              # E10's exact-pose sentence names image 2 itself
    text = _then(text, figures)
    for i, n in notes:
        text = _then(text, f"Image {i} shows {n}.")
    return _then(text, extra)


def build_stage_shot(recipe: StageShot, roster: Roster, seed: int, out_prefix: str, inputs: dict[str, Any], ref_files: dict[str, str] | None = None,
                     variant: str = "full") -> Compiled:
    """clay: Klein 9B (4B under `open`) with the clay pass as a ReferenceLatent on the prompt, the deck's images chained after it, the
    output at the recipe's size. refcontrol: Klein base 9B + RefControl's pose LoRA (0.9), the pose pass as image 1, the first
    reference (fitted to 0.6 MP) as image 2, the E10 negative, 30 steps at CFG 4. Both measured in E10 (journal 2026-10-12)."""
    try:
        mid = stage_model_id(recipe, variant)
    except ValueError as e:
        raise CompileError(str(e)) from e
    spec = registry.get(mid)
    if spec is None:                                                            # stage_model_id resolved the pick against the method's models (D186)
        raise CompileError(f"no spec implements the Stage method {recipe.method!r}")
    key = stage_pass_for(recipe.method)
    pass_name = inputs.get(key)
    if not pass_name:
        raise CompileError(f"the {key} pass was not uploaded to the engine")
    refs = stage_refs(recipe, spec)
    if recipe.method == "refcontrol" and not refs:
        raise CompileError("the exact-pose method needs one reference image (image 2)")
    prompt = stage_prompt(recipe, variant)
    mult = spec.geometry.size_mult
    w, h = max(mult, (recipe.width // mult) * mult), max(mult, (recipe.height // mult) * mult)
    g: dict[str, Any] = {}
    model_link = _flux2_loaders(g, roster, mid, spec, None, recipe.te_id)      # D186: a guest's Turbo LoRA (dev) chains here, as in the Edit graphs
    own = spec.recipes.stage == recipe.method                                   # E10's measured graph; a guest (D186) runs at its edit settings
    sm = spec.sampling
    steps = int(spec.recipes.stage_steps or sm.steps) if own else int(sm.edit_steps if sm.edit_steps is not None else sm.steps)
    cfg = float(spec.recipes.stage_cfg if spec.recipes.stage_cfg is not None else sm.cfg) if own else float(sm.cfg)
    guidance = None if own else float(sm.edit_guidance if sm.edit_guidance is not None else sm.guidance)   # FluxGuidance only on a guest (Klein's measured graph has none)
    if recipe.method == "refcontrol":
        if not spec.recipes.stage_lora:
            raise CompileError("the exact-pose spec names no pose LoRA")
        _, lora = roster.require(spec.recipes.stage_lora)
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model_link, "lora_name": lora, "strength_model": 0.9}}
        model_link = ["4", 0]
    g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}}
    g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "" if (sm.distilled or cfg <= 1.0) else STAGE_NEG, "clip": ["2", 0]}}
    g["100"] = {"class_type": "LoadImage", "inputs": {"image": pass_name}}
    g["7"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["100", 0], "vae": ["3", 0]}}
    g["8"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": ["5", 0], "latent": ["7", 0]}}          # image 1: the pass
    cond: list = ["8", 0]
    nid = 30
    ref_files = ref_files or {}
    for i, ref in enumerate(refs):
        rkey = ref.asset_id or ref.blob or ""
        rname = ref_files.get(rkey)
        if not rname:
            raise CompileError(f"reference image {i + 2} ({rkey}) was not uploaded to the engine")
        g[str(nid)] = {"class_type": "LoadImage", "inputs": {"image": rname}}
        img: list = [str(nid), 0]
        nid += 1
        if recipe.method == "refcontrol":                                       # E10: the reference at 0.6 MP beside a 0.9 MP pose map
            g[str(nid)] = {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": img, "upscale_method": "lanczos", "megapixels": 0.6, "resolution_steps": 16}}
            img = [str(nid), 0]
            nid += 1
        g[str(nid)] = {"class_type": "VAEEncode", "inputs": {"pixels": img, "vae": ["3", 0]}}
        lat = [str(nid), 0]
        nid += 1
        g[str(nid)] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": cond, "latent": lat}}
        cond = [str(nid), 0]
        nid += 1
    if guidance is not None:                                                    # D186: a guest's guidance embedding (dev: 4.0 at its 8 Turbo steps)
        g["12"] = {"class_type": "FluxGuidance", "inputs": {"conditioning": cond, "guidance": guidance}}
        cond = ["12", 0]
    g["9"] = {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": w, "height": h, "batch_size": 1}}
    g["10"] = {"class_type": "KSampler", "inputs": {"model": model_link, "seed": int(seed), "steps": steps, "cfg": cfg,
                                                  "sampler_name": spec.sampling.sampler, "scheduler": spec.sampling.scheduler,
                                                  "positive": cond, "negative": ["6", 0], "latent_image": ["9", 0], "denoise": 1.0}}
    g["11"] = {"class_type": "VAEDecode", "inputs": {"samples": ["10", 0], "vae": ["3", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["11", 0], "filename_prefix": out_prefix}}
    summary = {"model_id": mid, "method": recipe.method, "stage_id": recipe.stage_id, "camera_id": recipe.camera_id, "image1": key, "steps": steps,
               "cfg": cfg, "guidance": guidance, "turbo": bool(sm.turbo), "seed": int(seed), "width": w, "height": h, "refs": len(refs),
               "refs_dropped": max(0, len(recipe.refs) - len(refs))}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


# ---- P18 (D84): image → mesh from the frozen Pixal3D graph --------------------------------------------------------------------------------
_MESH_GRAPH: dict[str, Any] | None = None


def mesh_graph_fixture() -> dict[str, Any]:
    """The template's Pixal3D branch as scripts/make_mesh_graph.py froze it: `graph` (blank loader names) and `roles` (node id → role)."""
    global _MESH_GRAPH
    if _MESH_GRAPH is None:
        _MESH_GRAPH = json.loads((Path(__file__).parent / "pixal3d_graph.json").read_text(encoding="utf-8"))
    return _MESH_GRAPH


def _num(x: float) -> int | float:
    return int(x) if float(x).is_integer() else float(x)


def _reached(g: dict[str, Any], out: str) -> set[str]:
    """The nodes an output reads, itself included (a link is `[node id, slot]`)."""
    seen: set[str] = set()
    todo = [out]
    while todo:
        k = todo.pop()
        if k in seen or k not in g:
            continue
        seen.add(k)
        todo += [v[0] for v in g[k]["inputs"].values() if isinstance(v, list) and len(v) == 2 and isinstance(v[0], str)]
    return seen


def build_mesh(recipe: ImageToMesh, roster: Roster, seed: int, out_prefix: str, image_name: str, sides: dict[str, str] | None = None) -> Compiled:
    """The frozen graph with the roster's file names in its loaders, the source image, one seed in every sampler, the face count, the
    upsample resolution and the output prefix; a `RenderMesh` view of the final mesh saved beside the GLB for the thumbnail. D282: a model
    that reads an object's sides takes the uploaded `sides` beside the front, as they are — no cut-out, no lens read (E-W2)."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.mesh or spec.graph != "pixal3d":
        raise CompileError(f"{recipe.model_id!r} is not an image → mesh model")
    many = spec.recipes.mesh_sides
    if many and not sides:
        raise CompileError(f"{spec.label} reads an object's sides: the front and at least one of the left, the back and the right")
    if sides and not many:
        raise CompileError(f"{spec.label} reads one picture, not an object's sides")
    fx = mesh_graph_fixture()
    g: dict[str, Any] = copy.deepcopy(fx["graph"])
    roles: dict[str, str] = fx["roles"]
    by_role = {r: k for k, r in roles.items()}
    files = {"model": roster.require(spec.id)[1]}
    for role in ("shape_vae", "texture_vae", "dino") if many else ("shape_vae", "texture_vae", "dino", "moge", "matte"):
        rid = spec.roles.extra.get(role)
        if not rid:
            raise CompileError(f"the {spec.label} spec names no {role}")
        files[role] = roster.require(rid)[1]
    for k, role in roles.items():
        node = g[k]
        if role in ("moge", "matte") and many:                          # the lens and the cut-out of one picture: unreached below
            continue
        if role == "model":
            node["inputs"]["unet_name"] = files["model"]
        elif role in ("shape_vae", "texture_vae"):
            node["inputs"]["vae_name"] = files[role]
        elif role == "dino":
            node["inputs"]["clip_name"] = files["dino"]
        elif role == "moge":
            node["inputs"]["model_name"] = files["moge"]
        elif role == "matte":
            node["inputs"]["bg_removal_name"] = files["matte"]
        elif role == "image":
            node["inputs"]["image"] = image_name
        elif role == "sampler":
            node["inputs"]["seed"] = int(seed)
        elif role == "decimate":
            node["inputs"]["target_face_count"] = int(recipe.faces)
        elif role == "upsample":
            node["inputs"]["target_resolution"] = int(recipe.resolution)
        elif role == "save":
            node["inputs"]["filename_prefix"] = out_prefix
    # D232: the stages' own values (the frozen template's node ids: each checked, so a re-frozen template fails here, not silently)
    def at(nid: str, cls: str) -> dict[str, Any]:
        if g.get(nid, {}).get("class_type") != cls:
            raise CompileError(f"the Pixal3D template's node {nid} is not a {cls} — the stage settings need its node ids checked")
        return g[nid]["inputs"]
    for nid, steps, cfg in (("3", recipe.structure_steps, recipe.structure_cfg), ("18", recipe.shape_steps, recipe.shape_cfg),
                            ("23", recipe.detail_steps, recipe.detail_cfg), ("12", recipe.texture_steps, recipe.texture_cfg)):
        at(nid, "KSampler").update(steps=int(steps), cfg=_num(cfg))     # a whole number stays one: the defaults' graph is the template's, byte for byte
    at("241", "RemeshMesh")["resolution"] = int(recipe.remesh)
    at("312", "ImageCropToMask")["pad_factor"] = _num(recipe.pad)
    at("56", "MoGeInference")["refine_steps"] = int(recipe.refine)
    final = by_role.get("final_mesh")
    if not recipe.texture:                                              # the shape only: the smoothed, reduced mesh saved; the texture stages unreached
        at("285", "MeshToFile3D")["mesh"] = ["238", 0]
        at("238", "MeshSmoothNormals")
        final = "238"
        for nid in [k for k in g if k not in _reached(g, by_role.get("save", "322"))]:
            g.pop(nid)
    if final:
        g["900"] = {"class_type": "RenderMesh", "inputs": {"mesh": [final, 0], "mode": "auto", "width": 512, "height": 512, "background": "#2a2a2e"}}
        g["901"] = {"class_type": "SaveImage", "inputs": {"images": ["900", 0], "filename_prefix": out_prefix + "_view"}}
    if many:                                                            # D282: the four-sided rig in the one picture's place (E-W2's graph)
        cond: dict[str, Any] = {"clip_vision_model": at("298", "Pixal3DConditioning")["clip_vision_model"], "fov": _num(recipe.sides_lens_deg)}
        for i, (side, name) in enumerate({"front": image_name, **(sides or {})}.items()):
            g[f"95{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
            cond[side] = [f"95{i}", 0]
        g["298"] = {"class_type": "Pixal3DMultiViewConditioning", "inputs": cond}
        keep = _reached(g, by_role.get("save", "322")) | (_reached(g, "901") if "901" in g else set())
        for nid in [k for k in g if k not in keep]:
            g.pop(nid)
    cut = next((k for k, n in g.items() if n["class_type"] == "RemoveBackground"), None)
    if cut:                                                             # CS2 (E36): the cut-out Pixal3D is given — the figure's box in its picture
        g["902"] = {"class_type": "MaskToImage", "inputs": {"mask": [cut, 0]}}
        g["903"] = {"class_type": "SaveImage", "inputs": {"images": ["902", 0], "filename_prefix": out_prefix + "_matte"}}
    summary = {"model_id": spec.id, "resolution": recipe.resolution, "faces": recipe.faces, "seed": int(seed), "nodes": len(g), "template": fx.get("source"),
               "texture": recipe.texture, "steps": [recipe.structure_steps, recipe.shape_steps, recipe.detail_steps, recipe.texture_steps],
               "cfg": [recipe.structure_cfg, recipe.shape_cfg, recipe.detail_cfg, recipe.texture_cfg], "remesh": recipe.remesh,
               **({"sides": ["front", *(sides or {})], "lens_deg": recipe.sides_lens_deg} if many else {"pad": recipe.pad, "refine": recipe.refine})}
    return Compiled(graph=g, output_node=by_role.get("save", "322"), summary=summary, serialized_prompt="")


def build_frame_sides(recipe: FrameSides, roster: Roster, out_prefix: str, sides: dict[str, str]) -> Compiled:
    """D282: the cut-out of each side's picture, one model load for all; the framing is the finisher's (sides.framed)."""
    spec = registry.get(recipe.model_id)
    if spec is None or "subject" not in (spec.recipes.segment or []):
        raise CompileError(f"{recipe.model_id!r} does not cut an object out")
    g: dict[str, Any] = {"1": {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": roster.require(spec.id)[1]}}}
    out = ""
    for i, (side, name) in enumerate(sides.items(), 1):
        g[f"{i}0"] = {"class_type": "LoadImage", "inputs": {"image": name}}
        g[f"{i}1"] = {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["1", 0], "image": [f"{i}0", 0]}}
        g[f"{i}2"] = {"class_type": "MaskToImage", "inputs": {"mask": [f"{i}1", 0]}}
        out = f"{i}3"
        g[out] = {"class_type": "SaveImage", "inputs": {"images": [f"{i}2", 0], "filename_prefix": f"{out_prefix}_{side}"}}
    summary = {"model_id": spec.id, "sides": list(sides), "pad": recipe.pad, "scale": recipe.scale, "cut": recipe.cut, "edge": recipe.edge}
    return Compiled(graph=g, output_node=out, summary=summary, serialized_prompt="")


# ---- SC3 (D120): a set from an image — E30's graph ----------------------------------------------------------------------------------------
RELIEF_THRESHOLD = {"cut": 0.04, "sheet": 0.0}                          # MoGePointMapToMesh's discontinuity threshold per relief kind


def panorama_params(recipe: Panorama) -> dict[str, Any]:
    """D279: what a panorama's painting runs with — the model's own value where the form names none; a distilled model's steps and CFG are fixed."""
    spec = image_spec(recipe.model_id, "panorama")
    if not spec.recipes.panorama_lora:
        raise CompileError(f"{spec.short or spec.label} has no 360° LoRA: it paints no place all round (D279)")
    sm = spec.sampling
    sampler, scheduler = recipe.sampler or sm.sampler, recipe.scheduler or sm.scheduler
    if sampler not in SAMPLERS:
        raise CompileError(f"unknown sampler {sampler!r} (the pinned engine offers {len(SAMPLERS)})")
    if scheduler not in SCHEDULERS:
        raise CompileError(f"unknown scheduler {scheduler!r} (a panorama's are the sampler's own, not {FLUX2_SCHEDULE})")
    cfg = sm.cfg if (sm.distilled or sm.cfg_fixed) or recipe.cfg is None else recipe.cfg
    out = {"model_id": spec.id, "label": spec.label, "step": recipe.step, "prompt": panorama.prompt_of(recipe), "width": recipe.width, "height": recipe.width // 2,
           "steps": sm.steps if sm.distilled or not recipe.steps else recipe.steps, "cfg": cfg, "negative_used": bool(cfg != 1.0 and recipe.negative.strip()),
           "sampler": sampler, "scheduler": scheduler, "pano_strength": recipe.pano_strength, "te_id": resolve_te_id(spec, recipe.te_id), "te_device": recipe.te_device or "default",
           "refs": len(panorama_refs(recipe, spec))}
    if recipe.step == "around":
        out |= {"lens_deg": recipe.lens_deg, "heading_deg": recipe.heading_deg, "tilt_deg": recipe.tilt_deg, "edge_px": recipe.edge_px, "source_ref": recipe.source_ref}
    elif recipe.step == "seam":
        out |= {"band_at_deg": recipe.band_at_deg, "band_px": recipe.band_px, "band_soft_px": recipe.band_soft_px, "source_ref": recipe.source_ref}
    return out


def panorama_refs(recipe: Panorama, spec: ModelSpec) -> list:
    """The pictures the model looks at: the one it paints on first (when asked), then the author's — as many as the model takes."""
    own = [RefImage(asset_id=recipe.asset_id)] if recipe.source_ref and recipe.asset_id and recipe.step != "words" else []
    return [*own, *recipe.refs][: spec.inputs.refs_max]


def build_panorama(recipe: Panorama, roster: Roster, seed: int, out_prefix: str, ref_files: dict[str, str] | None, inputs: dict[str, Any]) -> Compiled:
    """E-W1's graphs: the 360° LoRA on a Klein, painted whole from words, or only where the mask is white over a canvas (a photograph laid in,
    a turned panorama) — the canvas encoded, its latent masked, DifferentialDiffusion for the soft edge. What is kept is laid back after
    (`panorama.finished`)."""
    ep = panorama_params(recipe)
    spec = image_spec(recipe.model_id, "panorama")
    if not recipe.prompt_text.strip():
        raise CompileError("no words: say what the picture shows")
    g: dict[str, Any] = {}
    model, clip, vae = _image_loaders(g, roster, spec, recipe.te_id, recipe.te_device, spec.sampling.weight_dtype)
    if recipe.pano_strength > 0:
        _, lora = roster.require(spec.recipes.panorama_lora or "")
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model, "lora_name": lora, "strength_model": float(recipe.pano_strength)}}
        model = ["4", 0]
    g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": ep["prompt"], "clip": clip}}
    g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.negative if ep["negative_used"] else "", "clip": clip}}
    refs = panorama_refs(recipe, spec)
    positive, nid = _ref_chain(g, ["5", 0], refs, ref_files, vae, recipe.ref_max_px)
    negative: list = ["6", 0]
    for i in range(len(refs)):                                                   # the base's CFG compares like with like: the same pictures on both sides
        g[str(nid)] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": negative, "latent": [str(31 + 3 * i), 0]}}
        negative, nid = [str(nid), 0], nid + 1
    model, nid = _lora_chain(g, model, recipe.loras, roster, nid)
    w, h = ep["width"], ep["height"]
    if recipe.step == "words":
        g["7"] = {"class_type": family(spec).latent, "inputs": {"width": w, "height": h, "batch_size": 1}}
    else:
        if "image" not in inputs or "mask_name" not in inputs:
            raise CompileError("painting on a picture needs it uploaded with its mask (pipeline.prepare_panorama)")
        g["12"] = {"class_type": "LoadImage", "inputs": {"image": inputs["image"]}}
        g["13"] = {"class_type": "LoadImageMask", "inputs": {"image": inputs["mask_name"], "channel": "red"}}
        g["14"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["12", 0], "vae": vae}}
        g["7"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["14", 0], "mask": ["13", 0]}}
        g["15"] = {"class_type": "DifferentialDiffusion", "inputs": {"model": model}}
        model = ["15", 0]
    g["8"] = {"class_type": "KSampler", "inputs": {"model": model, "seed": int(seed), "steps": int(ep["steps"]), "cfg": float(ep["cfg"]), "sampler_name": ep["sampler"],
                                                   "scheduler": ep["scheduler"], "positive": positive, "negative": negative, "latent_image": ["7", 0], "denoise": 1.0}}
    g["10"] = {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": vae}}
    g["11"] = {"class_type": "SaveImage", "inputs": {"images": ["10", 0], "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="11", summary={k: v for k, v in ep.items() if k != "prompt"}, serialized_prompt=ep["prompt"])


def build_set_from_image(recipe: ImageToSet, roster: Roster, out_prefix: str, image_name: str) -> Compiled:
    """MoGe-2 on the picture (its lens when the recipe gives one, else MoGe's own), the point map triangulated with the picture as the
    texture and saved as a GLB; MoGe's depth render saved beside it for the thumbnail."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.set:
        raise CompileError(f"{recipe.model_id!r} is not an image → set model")
    _, name = roster.require(spec.id)
    if recipe.pano is not None:                                                  # D279: twelve flat views of a panorama, their depths merged
        pd = recipe.pano
        cut = pd.cut_at if pd.relief == "cut" else 0.0
        g = {"1": {"class_type": "LoadImage", "inputs": {"image": image_name}}, "2": {"class_type": "LoadMoGeModel", "inputs": {"model_name": name}},
             "3": {"class_type": "MoGePanoramaInference", "inputs": {"moge_model": ["2", 0], "image": ["1", 0], "resolution_level": pd.resolution_level, "split_resolution": pd.split_resolution,
                                                                     "merge_resolution": pd.merge_resolution, "batch_size": pd.batch_size, "refine_steps": pd.refine_steps}},
             "4": {"class_type": "MoGePointMapToMesh", "inputs": {"moge_geometry": ["3", 0], "batch_index": 0, "decimation": pd.decimation, "discontinuity_threshold": cut, "texture": True}},
             "5": {"class_type": "SaveGLB", "inputs": {"mesh": ["4", 0], "filename_prefix": out_prefix}}}
        return Compiled(graph=g, output_node="5", summary={"model_id": spec.id, "all_round": True, **pd.model_dump()}, serialized_prompt="")
    g: dict[str, Any] = {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "LoadMoGeModel", "inputs": {"model_name": name}},
        "3": {"class_type": "MoGeInference", "inputs": {"moge_model": ["2", 0], "image": ["1", 0], "resolution_level": 9,
                                                        "fov_x_degrees": float(recipe.lens_deg or 0.0), "batch_size": 1, "force_projection": True,
                                                        "apply_mask": True, "refine_steps": 0}},
        "4": {"class_type": "MoGePointMapToMesh", "inputs": {"moge_geometry": ["3", 0], "batch_index": 0, "decimation": int(recipe.decimation),
                                                             "discontinuity_threshold": RELIEF_THRESHOLD[recipe.relief], "texture": True}},
        "5": {"class_type": "SaveGLB", "inputs": {"mesh": ["4", 0], "filename_prefix": out_prefix}},
        "7": {"class_type": "MoGeRender", "inputs": {"moge_geometry": ["3", 0], "output": "depth"}},
        "99": {"class_type": "SaveImage", "inputs": {"images": ["7", 0], "filename_prefix": out_prefix + "_depth"}},
    }
    summary = {"model_id": spec.id, "relief": recipe.relief, "threshold": RELIEF_THRESHOLD[recipe.relief], "decimation": recipe.decimation,
               "lens_deg": recipe.lens_deg, "stage_id": recipe.stage_id}
    return Compiled(graph=g, output_node="5", summary=summary, serialized_prompt="")


def upscale_factor(model_id: str) -> int:
    spec = registry.get(model_id)
    if spec is None or spec.recipes.upscale_factor is None:
        raise CompileError(f"{model_id!r} is not an upscaler")
    return spec.recipes.upscale_factor


def build_upscale(recipe: Upscale, roster: Roster, out_prefix: str, image_name: str, w: int = 0, h: int = 0, seed: int = 0) -> Compiled:
    """Model upscale, optionally followed by the tiled refine (10 §4): every tile of the upscaled image is re-sampled at
    `strength` with the refine model and pasted back through a feathered mask, in one engine graph.
    Two upscalers by the spec's graph: `esrgan` (a spandrel model, ×2 / ×4) and `seedvr2` (D153, E40: a Lanczos resize by the factor, then
    SeedVR2's one-step restoration at that size — the core nodes as the engine's own template wires them — the colour matched in Lab to the
    resize; the VAE is the spec's `roles.vae`)."""
    spec = registry.get(recipe.model_id)
    _, name = roster.require(recipe.model_id)
    g: dict[str, Any] = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}}
    summary: dict[str, Any] = {"model_id": recipe.model_id, "source": recipe.source, "factor": upscale_factor(recipe.model_id)}
    if spec is not None and spec.graph == "seedvr2":
        if not spec.roles.vae:
            raise CompileError(f"{recipe.model_id!r} names no VAE (roles.vae)")
        _, vae = roster.require(spec.roles.vae)
        tiles_vae = {"tile_size": 512, "overlap": 128, "temporal_size": 4096, "temporal_overlap": 8}
        g |= {
            "101": {"class_type": "ImageScaleBy", "inputs": {"image": ["100", 0], "upscale_method": "lanczos", "scale_by": float(summary["factor"])}},
            "102": {"class_type": "SeedVR2Preprocess", "inputs": {"resized_images": ["101", 0]}},
            "103": {"class_type": "VAELoader", "inputs": {"vae_name": vae}},
            "104": {"class_type": "VAEEncodeTiled", "inputs": {"pixels": ["102", 0], "vae": ["103", 0], **tiles_vae}},
            "105": {"class_type": "UNETLoader", "inputs": {"unet_name": name, "weight_dtype": "default"}},
            "106": {"class_type": "SeedVR2Conditioning", "inputs": {"model": ["105", 0], "vae_conditioning": ["104", 0]}},
            "107": {"class_type": "KSampler", "inputs": {"model": ["105", 0], "seed": int(seed), "steps": 1, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple",
                                                        "positive": ["106", 0], "negative": ["106", 1], "latent_image": ["104", 0], "denoise": 1.0}},
            "108": {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["107", 0], "vae": ["103", 0], **tiles_vae}},
            "109": {"class_type": "SeedVR2PostProcessing", "inputs": {"images": ["108", 0], "original_resized_images": ["101", 0], "color_correction_method": "lab"}},
        }
        out: list = ["109", 0]
        summary["colour_match"] = "lab"
    else:
        g |= {
            "101": {"class_type": "UpscaleModelLoader", "inputs": {"model_name": name}},
            "102": {"class_type": "ImageUpscaleWithModel", "inputs": {"upscale_model": ["101", 0], "image": ["100", 0]}},
        }
        out = ["102", 0]
    upscaled = out
    prompt = ""
    if recipe.refine:
        if not (w and h):
            raise CompileError("tiled refine needs the input size")
        spec = registry.get(recipe.refine_model_id)
        if spec is None or spec.graph not in registry.FLUX_GRAPHS or not spec.recipes.i2i:      # D89: the creative families refine, not tile
            raise CompileError("tiled refine needs Klein base or FLUX.2 dev (distilled Klein cannot partial-denoise)")
        sm = spec.sampling
        model_link = _flux2_loaders(g, roster, recipe.refine_model_id, spec, recipe.te_device, recipe.te_id)
        steps = int(recipe.steps or (sm.edit_steps if sm.edit_steps is not None else sm.steps))
        prompt = recipe.prompt_text.strip()
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}}
        g["6"] = {"class_type": "FluxGuidance", "inputs": {"conditioning": ["5", 0], "guidance": float(sm.guidance)}}
        g["7"] = ({"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}} if sm.edit_negative == "zero_out"
                  else {"class_type": "CLIPTextEncode", "inputs": {"text": "blurry, low quality, text, watermark", "clip": ["2", 0]}})
        W, H = w * summary["factor"], h * summary["factor"]
        tiles = plan_tiles(W, H, recipe.tile, recipe.overlap)
        half = int(recipe.overlap) // 2
        nid = 200
        for i, (x, y, tw, th) in enumerate(tiles):
            crop, enc, ks, dec, solid, feath, comp = (str(nid + k) for k in range(7))
            nid += 7
            g[crop] = {"class_type": "ImageCrop", "inputs": {"image": upscaled, "width": tw, "height": th, "x": x, "y": y}}
            g[enc] = {"class_type": "VAEEncode", "inputs": {"pixels": [crop, 0], "vae": ["3", 0]}}
            g[ks] = {"class_type": "KSampler", "inputs": {"model": model_link, "seed": int(seed) + i, "steps": steps, "cfg": float(sm.cfg), "sampler_name": "euler",
                                                        "scheduler": "simple", "positive": ["6", 0], "negative": ["7", 0], "latent_image": [enc, 0], "denoise": float(recipe.strength)}}
            g[dec] = {"class_type": "VAEDecode", "inputs": {"samples": [ks, 0], "vae": ["3", 0]}}
            g[solid] = {"class_type": "SolidMask", "inputs": {"value": 1.0, "width": tw, "height": th}}
            g[feath] = {"class_type": "FeatherMask", "inputs": {"mask": [solid, 0], "left": half if x > 0 else 0, "top": half if y > 0 else 0,
                                                              "right": half if x + tw < W else 0, "bottom": half if y + th < H else 0}}
            g[comp] = {"class_type": "ImageCompositeMasked", "inputs": {"destination": out, "source": [dec, 0], "x": x, "y": y, "resize_source": False, "mask": [feath, 0]}}
            out = [comp, 0]
        summary |= {"refine_model_id": recipe.refine_model_id, "strength": float(recipe.strength), "steps": steps, "tile": recipe.tile, "overlap": recipe.overlap,
                    "tiles": len(tiles), "upscaled": [W, H]}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": out, "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


def how_many(words: str, most: int) -> str:
    """The words SAM 3 is told: it gives back one of each unless a number follows (chair:8). A number the author wrote stays."""
    words = words.strip()
    if most <= 1:
        return words
    return ", ".join(w if re.search(r":\s*[\d.]+$", w) else f"{w}:{most}" for w in (x.strip() for x in words.split(",")) if w)


def build_segment(recipe: Segment, roster: Roster, out_prefix: str, image_name: str, points: list[dict] | None = None, box: list[int] | None = None,
                  w: int = 0, h: int = 0) -> Compiled:
    """AI Select → a mask image (MaskToImage → SaveImage). `points` / `box` are already in engine pixels; `w`×`h` is the engine image."""
    g: dict[str, Any] = {"100": {"class_type": "LoadImage", "inputs": {"image": image_name}}}
    seg_id = registry.segment_model(recipe.mode)
    if recipe.mode == "subject":
        _, name = roster.require(seg_id)
        g["1"] = {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": name}}
        g["2"] = {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["1", 0], "image": ["100", 0]}}
        mask: list = ["2", 0]
        summary: dict[str, Any] = {"model_id": seg_id, "mode": "subject"}
    else:
        _, ckpt = roster.require(seg_id)
        g["1"] = {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}}
        inputs: dict[str, Any] = {"model": ["1", 0], "image": ["100", 0], "threshold": float(recipe.threshold), "refine_iterations": int(recipe.refine_iterations), "individual_masks": False}
        if recipe.mode == "text":
            if not recipe.text.strip():
                raise CompileError("SAM 3 text mode needs a prompt")
            g["2"] = {"class_type": "CLIPTextEncode", "inputs": {"text": how_many(recipe.text, recipe.most), "clip": ["1", 1]}}
            inputs["conditioning"] = ["2", 0]
        elif recipe.mode == "points":
            pos = [{"x": int(p["x"]), "y": int(p["y"])} for p in (points or []) if int(p.get("label", 1)) == 1]
            neg = [{"x": int(p["x"]), "y": int(p["y"])} for p in (points or []) if int(p.get("label", 1)) == 0]
            if not pos:
                raise CompileError("SAM 3 points mode needs at least one positive point")
            inputs["positive_coords"] = json.dumps(pos)
            if neg:
                inputs["negative_coords"] = json.dumps(neg)
        else:
            if not box or len(box) != 4:
                raise CompileError("SAM 3 box mode needs a box")
            x0, y0, x1, y1 = (int(v) for v in box)
            # CreateBoundingBoxes parses a JSON list of {x, y, width, height} in the pixel grid given by width/height (nodes_bounding_boxes.py)
            g["3"] = {"class_type": "CreateBoundingBoxes", "inputs": {"bboxes": json.dumps([{"x": x0, "y": y0, "width": max(1, x1 - x0), "height": max(1, y1 - y0)}]), "width": int(w), "height": int(h), "editor_state": {}}}
            # C32: `editor_state` is the canvas widget's own state and must be *empty* so the JSON `bboxes` win — but not an empty
            # list: ComfyUI's API validator reads every list value as a link ("Bad linked input, must be a length-2 list"); `{}` is
            # falsy for the node (`editor_state or []`) and passes validation (seen on the rig 2026-10-07)
            inputs["bboxes"] = ["3", 1]            # C32: output 0 is the preview IMAGE; 1 is the BOUNDING_BOX (C9's type check caught it)
        g["4"] = {"class_type": "SAM3_Detect", "inputs": inputs}
        mask = ["4", 0]
        summary = {"model_id": seg_id, "mode": recipe.mode, "threshold": recipe.threshold, "points": len(points or []), "box": box}
    g["5"] = {"class_type": "MaskToImage", "inputs": {"mask": mask}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["5", 0], "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="99", summary=summary | {"op": recipe.op, "expand": recipe.expand, "feather": recipe.feather}, serialized_prompt=recipe.text)


def build_count(recipe: CountPeople, roster: Roster, images: list[str]) -> Compiled:
    """D295 (2f): SAM 3 looks for the words in each picture and gives a box to every one it finds; PreviewAny returns the boxes as text, one
    answer a picture (`d<n>` of the picture's place in the recipe)."""
    _, ckpt = roster.require(recipe.model_id)
    g: dict[str, Any] = {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}},
                         "2": {"class_type": "CLIPTextEncode", "inputs": {"text": f"{recipe.words.strip()}:{recipe.most}", "clip": ["1", 1]}}}
    for i, name in enumerate(images):
        g[f"i{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
        g[f"s{i}"] = {"class_type": "SAM3_Detect", "inputs": {"model": ["1", 0], "image": [f"i{i}", 0], "conditioning": ["2", 0], "threshold": float(recipe.threshold),
                                                              "refine_iterations": 0, "individual_masks": True}}
        g[f"d{i}"] = {"class_type": "PreviewAny", "inputs": {"source": [f"s{i}", 1]}}
    return Compiled(graph=g, output_node="d0", summary={"model_id": recipe.model_id, "pictures": len(images), "words": recipe.words, "threshold": recipe.threshold})


def build_read_people(recipe: ReadPeople, roster: Roster, image: str, fov: float, out_prefix: str = "loom2/read") -> Compiled:
    """D300 (3b, T1): SAM 3 boxes everybody the words name, SAM 3D Body reads each one, and the core's own writer gives the bodies as a GLB —
    every bone at rest and as it is, where the camera sees it."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.people:
        raise CompileError(f"{recipe.model_id!r} does not read people as bodies")
    _, finder = roster.require(spec.roles.extra["finder"])
    _, weights = roster.require(spec.id)
    skeleton = {"format": "glb", "format.bone_smooth_window": 0, "format.mesh_style": "bones_only", "format.mesh_style.bone_vis": "octahedrons",
                "format.mesh_style.bone_vis.bone_vis_radius_m": 0.02, "format.mesh_style.bone_vis.bone_vis_color": "white"}
    g: dict[str, Any] = {
        "1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": finder}},
        "2": {"class_type": "CLIPTextEncode", "inputs": {"text": f"{recipe.words.strip()}:{recipe.most}", "clip": ["1", 1]}},
        "3": {"class_type": "SAM3DBody_Loader", "inputs": {"model_file": weights}},
        "4": {"class_type": "LoadImage", "inputs": {"image": image}},
        "5": {"class_type": "SAM3_Detect", "inputs": {"model": ["1", 0], "image": ["4", 0], "conditioning": ["2", 0], "threshold": float(recipe.threshold),
                                                      "refine_iterations": 0, "individual_masks": True}},
        "6": {"class_type": "SAM3DBody_Predict", "inputs": {"sam3d_body_model": ["3", 0], "image": ["4", 0], "bboxes": ["5", 1], "run_hand_refinement": recipe.hands,
                                                            "fov": round(fov, 4), "batch_size": 8}},
        "7": {"class_type": "BuildPoseFile", "inputs": {"pose_data": ["6", 0], "sam3d_body_model": ["3", 0], **skeleton, "fps": 24.0, "camera_translation": "absolute", "track_index": -1}},
        "8": {"class_type": "SaveGLB", "inputs": {"mesh": ["7", 0], "filename_prefix": out_prefix}}}
    return Compiled(graph=g, output_node="8", summary={"model_id": spec.id, "words": recipe.words, "threshold": recipe.threshold, "hands": recipe.hands, "fov": round(fov, 2)})


def build_keypoints(recipe: Keypoints, roster: Roster, image_name: str, read_name: str | None = None, out_prefix: str = "loom2/keypoints") -> Compiled:
    """CA1b (D104): E10's scorer as a job — RT-DETR boxes the people, SDPose wholebody reads each one; PreviewAny returns the keypoints as
    text (the finisher parses them; nothing is saved to the Catalogue). RG1 (E62 a): without the boxes SDPose reads the whole picture — the
    shrunk one when there is one (`read_name`) — and BiRefNet's subject matte of the picture itself is saved beside (the finisher reads it)."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.keypoints:
        raise CompileError(f"{recipe.model_id!r} does not read body keypoints")
    _, ckpt = roster.require(spec.id)
    g: dict[str, Any] = {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}}}
    summary: dict[str, Any] = {"model_id": spec.id, "asset_id": recipe.asset_id}
    if recipe.boxes:
        _, det = roster.require(spec.roles.extra["detector"])
        g["2"] = {"class_type": "UNETLoader", "inputs": {"unet_name": det, "weight_dtype": "default"}}
    g["3"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
    src = "3"
    if read_name:
        g["30"] = {"class_type": "LoadImage", "inputs": {"image": read_name}}
        src = "30"
    sd: dict[str, Any] = {"model": ["1", 0], "vae": ["1", 2], "image": [src, 0], "batch_size": 1}
    if recipe.boxes:
        g["4"] = {"class_type": "RTDETR_detect", "inputs": {"model": ["2", 0], "image": [src, 0], "threshold": float(recipe.box_threshold), "class_name": "person",
                                                 "max_detections": int(recipe.max_people)}}   # D233: the fit's rack
        sd["bboxes"] = ["4", 0]
        summary["detector"] = spec.roles.extra["detector"]
    g["5"] = {"class_type": "SDPoseKeypointExtractor", "inputs": sd}
    g["6"] = {"class_type": "PreviewAny", "inputs": {"source": ["5", 0]}}
    if recipe.inset < 0.999:
        summary["inset"] = recipe.inset
    if recipe.matte:
        mid = registry.segment_model("subject")
        _, name = roster.require(mid)
        g["40"] = {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": name}}
        g["41"] = {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["40", 0], "image": ["3", 0]}}
        g["42"] = {"class_type": "MaskToImage", "inputs": {"mask": ["41", 0]}}
        g["43"] = {"class_type": "SaveImage", "inputs": {"images": ["42", 0], "filename_prefix": out_prefix}}
        summary["matte"] = mid
    return Compiled(graph=g, output_node="6", summary=summary)


def build_model_joints(recipe: ModelJoints, roster: Roster, video_name: str) -> Compiled:
    """S3 (D316): SDPose on every side of a 3D model in one go: each picture holds one person, so no boxes are looked for; the pictures come as one
    near-lossless video (stages.encode_guide), PreviewAny returns what it read of each as text."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.keypoints:
        raise CompileError(f"{recipe.model_id!r} does not read body keypoints")
    _, ckpt = roster.require(spec.id)
    g: dict[str, Any] = {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}},
                         "2": {"class_type": "LoadVideo", "inputs": {"file": video_name}},
                         "3": {"class_type": "GetVideoComponents", "inputs": {"video": ["2", 0]}},
                         "5": {"class_type": "SDPoseKeypointExtractor", "inputs": {"model": ["1", 0], "vae": ["1", 2], "image": ["3", 0], "batch_size": recipe.at_once}},
                         "6": {"class_type": "PreviewAny", "inputs": {"source": ["5", 0]}}}
    return Compiled(graph=g, output_node="6", summary={"model_id": spec.id, "asset_id": recipe.asset_id, "step": recipe.step})


# D201 (E68h): the enhancer's sampling as measured — near-greedy so the same words and picture give the same text; the node's own LTX system prompt
ENHANCE_SAMPLING = {"temperature": 0.01, "top_k": 0, "top_p": 1.0, "min_p": 0.0, "repetition_penalty": 1.15, "seed": 0, "presence_penalty": 0.0}
ENHANCE_IMAGE = (256, 144)                       # E68h: the start picture as the node reads it (it describes the subject, the place, the light)


def build_enhance_words(recipe: EnhanceWords, roster: Roster, image_name: str | None) -> Compiled:
    """D201: LTX's prompt enhancer — the instruct model loaded as an LTX text encoder, `TextGenerateLTX2Prompt` with its default (LTX) template
    on the words and, when given, the start picture; PreviewAny returns the text. Runs only on the enhancer's own plain-path engine
    (`loom2/enhance.py`), never in loom2's engine."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.enhance:
        raise CompileError(f"{recipe.model_id!r} does not enhance words (D201)")
    _, name = roster.require(spec.id)
    gen: dict[str, Any] = {"clip": ["1", 0], "prompt": recipe.words, "max_length": recipe.max_tokens, "sampling_mode": "on",
                           **{f"sampling_mode.{k}": v for k, v in ENHANCE_SAMPLING.items()}, "thinking": False, "use_default_template": True, "mtp": "auto"}
    g: dict[str, Any] = {"1": {"class_type": "CLIPLoader", "inputs": {"clip_name": name, "type": "ltxv", "device": "default"}}}
    if image_name:
        w, h = ENHANCE_IMAGE
        g["2"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
        g["3"] = {"class_type": "ImageScale", "inputs": {"image": ["2", 0], "upscale_method": "area", "width": w, "height": h, "crop": "center"}}
        gen["image"] = ["3", 0]
    g["4"] = {"class_type": "TextGenerateLTX2Prompt", "inputs": gen}
    g["5"] = {"class_type": "PreviewAny", "inputs": {"source": ["4", 0]}}
    return Compiled(graph=g, output_node="5", summary={"model_id": spec.id, "asset_id": recipe.asset_id, "max_tokens": recipe.max_tokens,
                                                       "words_in": len(recipe.words.split())})


def build_matte_sequence(recipe: MatteSequence, roster: Roster, video_name: str, out_prefix: str) -> Compiled:
    """D111 (PS5d): SAM 3 by text on every frame of a character layer (E22's per-frame detection follows a walking figure), the masks
    saved as images, one per frame."""
    sid = recipe.model_id
    g: dict[str, Any] = {"2": {"class_type": "LoadVideo", "inputs": {"file": video_name}},
                         "3": {"class_type": "GetVideoComponents", "inputs": {"video": ["2", 0]}}}
    if recipe.mode == "subject":                                      # `open`: BiRefNet's subject matte on every frame
        _, name = roster.require(sid)
        g["1"] = {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": name}}
        g["5"] = {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["1", 0], "image": ["3", 0]}}
    else:
        _, ckpt = roster.require(sid)
        g["1"] = {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}}
        g["4"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.text.strip() or "person", "clip": ["1", 1]}}
        g["5"] = {"class_type": "SAM3_Detect", "inputs": {"model": ["1", 0], "image": ["3", 0], "conditioning": ["4", 0], "threshold": recipe.threshold,
                                                          "refine_iterations": 2, "individual_masks": False}}
    g["7"] = {"class_type": "MaskToImage", "inputs": {"mask": ["5", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["7", 0], "filename_prefix": out_prefix}}
    return Compiled(graph=g, output_node="99", summary={"model_id": sid, "mode": recipe.mode, "text": recipe.text, "threshold": recipe.threshold}, serialized_prompt=recipe.text)


PASS_PROMPT = "the same scene, the same people and things, sharp and clean, natural motion, steady camera"
DETAIL_PROMPT = "the same shot in fine detail: sharp faces, eyes and hands, crisp textures and edges, the same motion and light"   # D206 (PO3)
DETAIL_SIGMAS = "0.909375, 0.725, 0.421875, 0.0"            # E70: DFR's detail stage — the distilled schedule's last three steps


REPAIR_PROMPT = "the same shot, the area filled with what belongs there, nothing new added"   # D207 (PO4a): the author names what is there instead
WIDEN_PROMPT = "the same shot seen wider, the place continuing beyond the frame, nothing new added"   # D224 (PO4b): the author may say what lies beyond
WIDEN_MAX = 0.5                                                        # D224: up to half the frame again on each axis


def repair_pieces(n: int, piece: int = 81, lead: int = 9) -> list[tuple[int, int]]:
    """D207 (PO4a): the (start, length) of each VACE piece over `n` frames — 81 frames (4k + 1) each, every next one starting `lead` frames
    before the last ended (those led in from the repaired ones); the last padded up to 4k + 1 (the control video repeats its last frame)."""
    def up4(x: int) -> int:
        return x + (-(x - 1)) % 4
    if n <= piece:
        return [(0, up4(max(n, 5)))]
    out, start = [], 0
    while True:
        if n - start <= piece:
            out.append((start, up4(max(n - start, lead + 4))))
            return out
        out.append((start, piece))
        start += piece - lead


def build_repair(recipe: LayerPass, roster: Roster, seed: int, out_prefix: str, i: dict[str, Any]) -> Compiled:
    """D207 (PO4a, from E68f): Wan 2.2 Fun VACE paints a still area out of the picture below — the control video (the stack below at the
    work size, the area grey) and the area's mask, the T2V Lightning pair at 2 + 2 steps, CFG 1, shift 8. Over several pieces in one graph:
    each next piece's control video starts with the last `lead` repaired frames of the one before, unmasked (VACE keeps them), so the area
    continues across; the pieces' frames joined without the overlap. The finisher puts the area back over the stack at the Post's size."""
    spec = registry.get(recipe.model_id)
    if spec is None or spec.graph != "wan22_vace" or not spec.recipes.repair:
        raise CompileError(f"{recipe.preset.title()} runs on Wan 2.2 Fun VACE; {recipe.model_id!r} is not it")
    words = recipe.prompt_text or (WIDEN_PROMPT if recipe.preset == "widen" else REPAIR_PROMPT)
    roles, w, h = spec.roles, int(i["w"]), int(i["h"])
    pieces: list[tuple[int, int]] = [(int(x[0]), int(x[1])) for x in i["pieces"]]
    lead = int(spec.recipes.repair_lead or 9)
    _, hi = roster.require(spec.id)
    _, lo = roster.require(roles.extra["low_expert"])
    _, lh = roster.require(roles.extra["lightning_high"])
    _, ll = roster.require(roles.extra["lightning_low"])
    _, te = roster.require(roles.te.default)
    _, vae = roster.require(roles.vae)
    neg = next((s.video.negative for s in registry.video_specs() if s.graph == "wan22" and s.video), "")

    def n(cls: str, **inputs: Any) -> dict[str, Any]:
        return {"class_type": cls, "inputs": inputs}
    g: dict[str, Any] = {
        "1": n("UNETLoader", unet_name=hi, weight_dtype="default"), "2": n("UNETLoader", unet_name=lo, weight_dtype="default"),
        "3": n("LoraLoaderModelOnly", model=["1", 0], lora_name=lh, strength_model=1.0), "4": n("LoraLoaderModelOnly", model=["2", 0], lora_name=ll, strength_model=1.0),
        "5": n("ModelSamplingSD3", model=["3", 0], shift=8.0), "6": n("ModelSamplingSD3", model=["4", 0], shift=8.0),
        "7": n("CLIPLoader", clip_name=te, type="wan", device="default"), "10": n("VAELoader", vae_name=vae),
        "8": n("CLIPTextEncode", text=words, clip=["7", 0]), "9": n("CLIPTextEncode", text=neg, clip=["7", 0]),
        "11": n("LoadVideo", file=i["video"]), "12": n("GetVideoComponents", video=["11", 0]),
        "20": n("LoadImageMask", image=i["mask"], channel="red"), "21": n("MaskToImage", mask=["20", 0]),
        "22": n("LoadImageMask", image=i["zero"], channel="red"), "23": n("MaskToImage", mask=["22", 0]),
    }
    joined: list[Any] | None = None
    prev: tuple[str, int] | None = None
    for k, (start, length) in enumerate(pieces):
        p = f"p{k}_"
        if prev is None:
            g[p + "ctl"] = n("ImageFromBatch", image=["12", 0], batch_index=start, length=length)
            g[p + "mrep"] = n("RepeatImageBatch", image=["21", 0], amount=length)
        else:
            g[p + "led"] = n("ImageFromBatch", image=[prev[0], 0], batch_index=prev[1] - lead, length=lead)
            g[p + "rest"] = n("ImageFromBatch", image=["12", 0], batch_index=start + lead, length=length - lead)
            g[p + "ctl"] = n("ImageBatch", image1=[p + "led", 0], image2=[p + "rest", 0])
            g[p + "zrep"] = n("RepeatImageBatch", image=["23", 0], amount=lead)
            g[p + "arep"] = n("RepeatImageBatch", image=["21", 0], amount=length - lead)
            g[p + "mrep"] = n("ImageBatch", image1=[p + "zrep", 0], image2=[p + "arep", 0])
        g[p + "mask"] = n("ImageToMask", image=[p + "mrep", 0], channel="red")
        g[p + "vace"] = n("WanVaceToVideo", positive=["8", 0], negative=["9", 0], vae=["10", 0], width=w, height=h, length=length, batch_size=1, strength=1.0,
                          control_video=[p + "ctl", 0], control_masks=[p + "mask", 0])
        g[p + "hi"] = n("KSamplerAdvanced", model=["5", 0], add_noise="enable", noise_seed=int(seed), steps=4, cfg=1.0, sampler_name="euler", scheduler="simple",
                        positive=[p + "vace", 0], negative=[p + "vace", 1], latent_image=[p + "vace", 2], start_at_step=0, end_at_step=2, return_with_leftover_noise="enable")
        g[p + "lo"] = n("KSamplerAdvanced", model=["6", 0], add_noise="disable", noise_seed=0, steps=4, cfg=1.0, sampler_name="euler", scheduler="simple",
                        positive=[p + "vace", 0], negative=[p + "vace", 1], latent_image=[p + "hi", 0], start_at_step=2, end_at_step=10000, return_with_leftover_noise="disable")
        g[p + "trim"] = n("TrimVideoLatent", samples=[p + "lo", 0], trim_amount=[p + "vace", 3])
        g[p + "dec"] = n("VAEDecode", samples=[p + "trim", 0], vae=["10", 0])
        if joined is None:
            joined = [p + "dec", 0]
        else:
            g[p + "new"] = n("ImageFromBatch", image=[p + "dec", 0], batch_index=lead, length=length - lead)
            g[p + "join"] = n("ImageBatch", image1=joined, image2=[p + "new", 0])
            joined = [p + "join", 0]
        prev = (p + "dec", length)
    g["99"] = n("SaveImage", images=joined, filename_prefix=out_prefix)
    summary = {"model_id": spec.id, "label": spec.label, "preset": recipe.preset, "strength": 1.0, "final_id": recipe.final_id, "layer_id": recipe.layer_id,
               "width": w, "height": h, "frames": int(i["frames"]), "fps": int(i["fps"]), "pad": [0, 0], "seed": int(seed), "scope": recipe.scope,
               "keep": int(i.get("keep") or i["frames"]), "pieces": [list(x) for x in pieces], "area": list(recipe.area or []), "widen": list(recipe.widen or []),
               "post": [int(i["post_w"]), int(i["post_h"])]}
    if i.get("pid"):
        summary["processing"] = {"pid": i["pid"], "below": list(i.get("below") or []), "signature": i.get("signature")}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=words)


def build_detail(recipe: LayerPass, roster: Roster, seed: int, out_prefix: str, i: dict[str, Any]) -> Compiled:
    """D206 (PO3, from E70): DFR's detail stage on the Post's picture — the stack below (`i["video"]`, at the Post's size) scaled to half
    and VAE-encoded as the pixel IC-LoRA's in-context reference (its own v2v use: "carries over composition, motion and subject
    identity"), ×2 by LTX-2.5's latent spatial upscaler, the first frame in place, the reference as a latent guide, 3 steps with the IC-LoRA
    at its strength, the joint latent's audio half left empty, decoded tiled at the Post's size. The take's motion kept (E70: 4–6 grey
    levels from it), detail added — generative: a step to compare and hide."""
    spec = registry.get(recipe.model_id)
    if spec is None or spec.graph != "ltx25" or not spec.recipes.detail:
        raise CompileError(f"Detail runs on LTX-2.5 with its detailing IC-LoRA; {recipe.model_id!r} is not it")
    roles, w, h, frames, fps = spec.roles, int(i["w"]), int(i["h"]), int(i["frames"]), int(i["fps"])
    if w % 64 or h % 64:
        raise CompileError(f"Detail runs at a size in multiples of 64 (the reference is half of it); {w}×{h} is not")
    _, unet = roster.require(spec.id)
    _, te = roster.require(roles.te.default)
    _, vvae = roster.require(roles.vae)
    _, avae = roster.require(roles.extra["audio_vae"])
    _, ups = roster.require(roles.extra["upscaler"])
    _, ic = roster.require(spec.recipes.detail)
    lora = float(spec.recipes.detail_strength or 0.5)

    def n(cls: str, **inputs: Any) -> dict[str, Any]:
        return {"class_type": cls, "inputs": inputs}
    g: dict[str, Any] = {
        "1": n("UNETLoader", unet_name=unet, weight_dtype="fp8_e4m3fn"),
        "2": n("CLIPLoader", clip_name=te, type="ltxv", device="default"),
        "3": n("VAELoader", vae_name=vvae), "4": n("VAELoader", vae_name=avae),
        "5": n("LatentUpscaleModelLoader", model_name=ups),
        "6": n("LoraLoaderModelOnly", model=["1", 0], lora_name=ic, strength_model=lora),
        "10": n("LoadVideo", file=i["video"]), "11": n("GetVideoComponents", video=["10", 0]),
        "12": n("ImageFromBatch", image=["11", 0], batch_index=0, length=frames),
        "13": n("ImageScale", image=["12", 0], upscale_method="lanczos", width=w // 2, height=h // 2, crop="center"),
        "14": n("VAEEncode", pixels=["13", 0], vae=["3", 0]),                                     # the draft as the IC-LoRA's half-size reference
        "15": n("LTXVLatentUpsampler", samples=["14", 0], upscale_model=["5", 0], vae=["3", 0]),
        "16": n("ImageFromBatch", image=["13", 0], batch_index=0, length=1),
        "17": n("LTXVImgToVideoInplace", vae=["3", 0], image=["16", 0], latent=["15", 0], strength=1.0, bypass=False),
        "20": n("CLIPTextEncode", text=recipe.prompt_text or DETAIL_PROMPT, clip=["2", 0]), "21": n("CLIPTextEncode", text="", clip=["2", 0]),
        "22": n("LTXVConditioning", positive=["20", 0], negative=["21", 0], frame_rate=float(fps)),
        "23": n("LTXVAddLatentGuide", positive=["22", 0], negative=["22", 1], vae=["3", 0], latent=["17", 0], guiding_latent=["14", 0], latent_idx=0, strength=1.0),
        "24": n("LTXVEmptyLatentAudio", frames_number=frames, frame_rate=fps, batch_size=1, audio_vae=["4", 0]),
        "25": n("LTXVConcatAVLatent", video_latent=["23", 2], audio_latent=["24", 0]),
        "26": n("CFGGuider", model=["6", 0], positive=["23", 0], negative=["23", 1], cfg=1.0),
        "27": n("KSamplerSelect", sampler_name="euler"), "28": n("RandomNoise", noise_seed=int(seed)),
        "29": n("ManualSigmas", sigmas=DETAIL_SIGMAS),
        "30": n("SamplerCustomAdvanced", noise=["28", 0], guider=["26", 0], sampler=["27", 0], sigmas=["29", 0], latent_image=["25", 0]),
        "31": n("LTXVSeparateAVLatent", av_latent=["30", 0]),
        "32": n("LTXVCropGuides", positive=["23", 0], negative=["23", 1], latent=["31", 0]),
        "33": n("VAEDecodeTiled", samples=["32", 2], vae=["3", 0], tile_size=512, overlap=64, temporal_size=64, temporal_overlap=8),
        "99": n("SaveImage", images=["33", 0], filename_prefix=out_prefix),
    }
    summary = {"model_id": spec.id, "label": spec.label, "preset": "detail", "strength": lora, "final_id": recipe.final_id, "layer_id": recipe.layer_id,
               "width": w, "height": h, "frames": frames, "fps": fps, "pad": [0, 0], "seed": int(seed), "scope": recipe.scope, "keep": int(i.get("keep") or frames)}
    if i.get("pid"):                                                   # the step's record (pipeline.render_below), as build_layer_pass's
        summary["processing"] = {"pid": i["pid"], "below": list(i.get("below") or []), "signature": i.get("signature")}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=recipe.prompt_text or DETAIL_PROMPT)


def build_layer_pass(recipe: LayerPass, roster: Roster, seed: int, out_prefix: str, i: dict[str, Any]) -> Compiled:
    """D118 (AE4a, from E24): a video model over a layer's frames. `cleanup` — Wan 2.2's low-noise expert with WanImageToVideo's conditioning
    from the clip's first frame (the concat channels the model was trained on), the clip VAE-encoded as the latent, KSampler on the quality
    preset's 20-step schedule at `strength`. `creative` — LTX-2.3 with its IC-LoRA on the layer's depth over the clip's latent, the distilled
    8-step schedule split at `strength` (SplitSigmasDenoise), the AV latent as the model wants it, the guides cropped off. D206: `detail` —
    build_detail."""
    if recipe.preset == "detail":
        return build_detail(recipe, roster, seed, out_prefix, i)
    if recipe.preset in ("repair", "widen"):                          # D224: Widen is Repair's graph over a grown canvas, the room masked
        return build_repair(recipe, roster, seed, out_prefix, i)
    spec = registry.get(recipe.model_id)
    if spec is None or spec.video is None:
        raise CompileError(f"{recipe.model_id!r} is not a video model of this build")
    roles, w, h, frames, fps = spec.roles, int(i["w"]), int(i["h"]), int(i["frames"]), int(i["fps"])
    strength = max(0.02, min(0.9, float(recipe.strength)))
    g: dict[str, Any] = {}
    if recipe.preset == "cleanup":
        if spec.graph != "wan22" or "low_expert" not in roles.extra:
            raise CompileError(f"the clean-up pass runs on Wan 2.2's low-noise expert; {spec.label} has none")
        _, low = roster.require(roles.extra["low_expert"])
        _, te = roster.require(roles.te.default)
        _, vae = roster.require(roles.vae)
        ep = spec.video.presets.get("quality") or next(iter(spec.video.presets.values()))
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": low, "weight_dtype": "default"}}
        g["1s"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": float(ep.shift)}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "wan", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.prompt_text or PASS_PROMPT, "clip": ["2", 0]}}   # RS6f: the author's words, else the pass's
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": spec.video.negative, "clip": ["2", 0]}}
        g["20"] = {"class_type": "LoadVideo", "inputs": {"file": i["video"]}}
        g["21"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["20", 0]}}
        g["22"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["21", 0], "vae": ["3", 0]}}
        g["100"] = {"class_type": "LoadImage", "inputs": {"image": i["first"]}}
        g["7"] = {"class_type": "WanImageToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": w, "height": h, "length": frames, "batch_size": 1,
                                                              "start_image": ["100", 0]}}
        g["9"] = {"class_type": "KSampler", "inputs": {"model": ["1s", 0], "seed": int(seed), "steps": int(ep.steps), "cfg": float(ep.cfg_low), "sampler_name": "euler", "scheduler": "simple",
                                                     "positive": ["7", 0], "negative": ["7", 1], "latent_image": ["22", 0], "denoise": strength}}
        g["10"] = {"class_type": "VAEDecode", "inputs": {"samples": ["9", 0], "vae": ["3", 0]}}
    else:
        if spec.graph != "ltx23" or not spec.recipes.guide_lora:
            raise CompileError(f"the creative pass runs on LTX-2.3 with its IC-LoRA; {spec.label} has none")
        if not i.get("depth"):
            raise CompileError("the creative pass needs the layer's depth video (pipeline.prepare_layer_pass)")
        _, unet = roster.require(spec.id)
        _, ic = roster.require(spec.recipes.guide_lora)
        _, te1 = roster.require(roles.te.default)
        _, te2 = roster.require(roles.extra["projection"])
        _, vvae = roster.require(roles.vae)
        _, avae = roster.require(roles.extra["audio_vae"])
        ep = spec.video.presets.get("draft") or next(iter(spec.video.presets.values()))
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}}
        g["50"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": ic, "strength_model": 1.0}}
        g["51"] = {"class_type": "GetICLoRAParameters", "inputs": {"iclora_model": ["50", 0]}}
        g["2"] = {"class_type": "DualCLIPLoader", "inputs": {"clip_name1": te1, "clip_name2": te2, "type": "ltxv"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vvae}}
        g["99a"] = {"class_type": "VAELoader", "inputs": {"vae_name": avae}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": recipe.prompt_text or PASS_PROMPT, "clip": ["2", 0]}}   # RS6f: the author's words, else the pass's
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": spec.video.negative, "clip": ["2", 0]}}
        g["7"] = {"class_type": "LTXVConditioning", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "frame_rate": float(fps)}}
        g["30"] = {"class_type": "LoadVideo", "inputs": {"file": i["video"]}}
        g["31"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["30", 0]}}
        g["32"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["31", 0], "vae": ["3", 0]}}
        g["52"] = {"class_type": "LoadVideo", "inputs": {"file": i["depth"]}}
        g["53"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["52", 0]}}
        g["54"] = {"class_type": "LTXVAddGuide", "inputs": {"positive": ["7", 0], "negative": ["7", 1], "vae": ["3", 0], "latent": ["32", 0], "image": ["53", 0],
                                                            "frame_idx": 0, "strength": 0.8, "iclora_parameters": ["51", 0]}}
        g["12"] = {"class_type": "LTXVEmptyLatentAudio", "inputs": {"frames_number": frames, "frame_rate": fps, "batch_size": 1, "audio_vae": ["99a", 0]}}
        g["13"] = {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["54", 2], "audio_latent": ["12", 0]}}
        g["14"] = {"class_type": "BasicGuider", "inputs": {"model": ["50", 0], "conditioning": ["54", 0]}}
        g["15"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": int(seed)}}
        g["16"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}}
        g["17"] = {"class_type": "LTXVScheduler", "inputs": {"steps": int(ep.steps), "max_shift": 2.05, "base_shift": 0.95, "stretch": True, "terminal": 0.1, "latent": ["13", 0]}}
        g["18"] = {"class_type": "SplitSigmasDenoise", "inputs": {"sigmas": ["17", 0], "denoise": strength}}
        g["19"] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["15", 0], "guider": ["14", 0], "sampler": ["16", 0], "sigmas": ["18", 1], "latent_image": ["13", 0]}}
        g["60"] = {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["19", 0]}}
        g["61"] = {"class_type": "LTXVCropGuides", "inputs": {"positive": ["54", 0], "negative": ["54", 1], "latent": ["60", 0]}}
        g["10"] = {"class_type": "VAEDecode", "inputs": {"samples": ["61", 2], "vae": ["3", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["10", 0], "filename_prefix": out_prefix}}
    summary = {"model_id": spec.id, "label": spec.label, "preset": recipe.preset, "strength": strength, "final_id": recipe.final_id, "layer_id": recipe.layer_id,
               "width": w, "height": h, "frames": frames, "fps": fps, "pad": list(i.get("pad") or [0, 0]), "seed": int(seed), "scope": recipe.scope}
    if i.get("pid"):                                                      # AE4e: a processing layer — what went in, for the record
        summary["processing"] = {"pid": i["pid"], "below": list(i.get("below") or []), "signature": i.get("signature")}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=recipe.prompt_text or PASS_PROMPT)


FACE_PROMPT = "the character's head and shoulders, following the motion, a calm natural face, sharp, soft light"
LIPSYNC_PROMPT = "the character's head and shoulders, speaking the line with natural mouth movements, following the motion, sharp, soft light"
TALK_PROMPT = "a close-up of the character speaking the line softly to the camera, small natural mouth movements, a calm still face, steady camera, soft light"


def build_take_pose(recipe: LayerPass, roster: Roster, out_prefix: str, i: dict[str, Any]) -> Compiled:
    """D208 (PO5, E71): the face over everything below — its `read` step: the pose of the stack below from its own frames in one batch, the
    engine's core nodes (RT-DETR boxes the people in every frame, SDPose wholebody reads each box), the keypoints as text and the pose drawn
    (the pictures Wan Animate's head is driven by). The finisher follows the picked person and writes the face pass's plan."""
    spec = registry.get(recipe.model_id)
    if spec is None or not spec.recipes.keypoints:
        raise CompileError(f"{recipe.model_id!r} does not read body keypoints")
    _, ckpt = roster.require(spec.id)
    _, det = roster.require(spec.roles.extra["detector"])
    n = int(i["frames"])

    def node(cls: str, **inputs: Any) -> dict[str, Any]:
        return {"class_type": cls, "inputs": inputs}
    g: dict[str, Any] = {
        "1": node("CheckpointLoaderSimple", ckpt_name=ckpt), "2": node("UNETLoader", unet_name=det, weight_dtype="default"),
        "3": node("LoadVideo", file=i["video"]), "4": node("GetVideoComponents", video=["3", 0]),
        "5": node("ImageFromBatch", image=["4", 0], batch_index=0, length=n),
        "6": node("RTDETR_detect", model=["2", 0], image=["5", 0], threshold=0.4, class_name="person", max_detections=6),
        "7": node("SDPoseKeypointExtractor", model=["1", 0], vae=["1", 2], image=["5", 0], batch_size=16, bboxes=["6", 0]),
        "8": node("PreviewAny", source=["7", 0]),
        "9": node("SDPoseDrawKeypoints", keypoints=["7", 0], draw_body=True, draw_hands=True, draw_face=True, draw_feet=False, stick_width=4, face_point_size=3,
                  score_threshold=0.3, draw_head=True),
        "99": node("SaveImage", images=["9", 0], filename_prefix=out_prefix),
    }
    if i.get("ref"):                                                  # the character's picture: its head found the same way (the finisher crops it)
        g |= {"20": node("LoadImage", image=i["ref"]), "21": node("RTDETR_detect", model=["2", 0], image=["20", 0], threshold=0.4, class_name="person", max_detections=6),
              "22": node("SDPoseKeypointExtractor", model=["1", 0], vae=["1", 2], image=["20", 0], batch_size=1, bboxes=["21", 0]),
              "23": node("PreviewAny", source=["22", 0])}
    summary = {"model_id": spec.id, "label": spec.label, "preset": recipe.preset, "stage": "read", "final_id": recipe.final_id, "layer_id": recipe.layer_id,
               "frames": n, "width": int(i["w"]), "height": int(i["h"]), "fps": int(i["fps"]), "pick": list(recipe.pick or []), "scope": recipe.scope, "ref": bool(i.get("ref"))}
    if i.get("pid"):
        summary["processing"] = {"pid": i["pid"], "below": list(i.get("below") or []), "signature": i.get("signature")}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt="")


def build_face_pass(recipe: LayerPass, roster: Roster, seed: int, out_prefix: str, i: dict[str, Any], variant: str = "full") -> Compiled:
    """D118 (AE4c, from E29b): one step of the face pass at the head crop's size (512²). `face_video` — the S2V graph (D88 XL) on the
    reference's head crop with the window's audio: the talking head Animate takes as its face video. `head` — Wan Animate (CN4's graph) on
    the pose pass cropped to the head, the reference's head crop as the reference, the face video when a line plays, the previous batch's
    last frames continuing the motion (E23a W1), then the rendered head matted by PS5d's model (SAM 3 by text, BiRefNet under `open`) and
    saved RGBA — the colour and the silhouette in one file (JoinImageWithAlpha writes 1 − mask, so the mask is inverted first)."""
    from ..recipes import matte_mode
    spec = registry.get(recipe.model_id)
    if spec is None or spec.video is None:
        raise CompileError(f"{recipe.model_id!r} is not a video model of this build")
    roles, video = spec.roles, spec.video
    w, h, frames, fps = int(i["w"]), int(i["h"]), int(i["frames"]), int(i["fps"])
    stage = i.get("stage") or "head"
    g: dict[str, Any] = {}
    if stage == "face_video":
        if spec.graph != "wan_s2v" or not i.get("audio"):
            raise CompileError(f"the talking head runs on the S2V model with the line's audio; {spec.label} is not it")
        _, unet = roster.require(spec.id)
        _, te = roster.require(roles.te.default)
        _, vae = roster.require(roles.vae)
        _, aenc = roster.require(roles.extra["audio_encoder"])
        ep = video.presets.get("draft") or next(iter(video.presets.values()))
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "wan", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        g["4"] = {"class_type": "AudioEncoderLoader", "inputs": {"audio_encoder_name": aenc}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": TALK_PROMPT, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": video.negative, "clip": ["2", 0]}}
        g["100"] = {"class_type": "LoadImage", "inputs": {"image": i["ref"]}}
        g["100s"] = {"class_type": "ImageScale", "inputs": {"image": ["100", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
        g["8"] = {"class_type": "LoadAudio", "inputs": {"audio": i["audio"]}}
        g["9"] = {"class_type": "AudioEncoderEncode", "inputs": {"audio_encoder": ["4", 0], "audio": ["8", 0]}}
        g["7"] = {"class_type": "WanSoundImageToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": w, "height": h, "length": frames,
                                                                   "batch_size": 1, "audio_encoder_output": ["9", 0], "ref_image": ["100s", 0]}}
        g["11"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1", 0], "shift": float(ep.shift or 8.0)}}
        g["12"] = {"class_type": "KSampler", "inputs": {"model": ["11", 0], "seed": int(seed), "steps": int(ep.steps), "cfg": float(ep.cfg_high or 6.0), "sampler_name": "uni_pc",
                                                        "scheduler": "simple", "positive": ["7", 0], "negative": ["7", 1], "latent_image": ["7", 2], "denoise": 1.0}}
        g["10"] = {"class_type": "VAEDecode", "inputs": {"samples": ["12", 0], "vae": ["3", 0]}}
        prompt = TALK_PROMPT
    else:
        if spec.graph != "wan_animate":
            raise CompileError(f"the head renders on the pose-driven model; {spec.label} is not it")
        if not i.get("pose") or not i.get("ref"):
            raise CompileError("the head step needs the pose crop video and the head reference (pipeline.prepare_face_pass)")
        _, unet = roster.require(spec.id)
        _, lora = roster.require(roles.extra["lightning"])
        _, cv = roster.require(roles.extra["clip_vision"])
        _, te = roster.require(roles.te.default)
        _, vae = roster.require(roles.vae)
        ep = video.presets.get("draft") or next(iter(video.presets.values()))
        prompt = recipe.prompt_text or (LIPSYNC_PROMPT if i.get("face") else FACE_PROMPT)   # RS6f: the author's words for the head, else the pass's
        g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": unet, "weight_dtype": "default"}}
        g["1l"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": lora, "strength_model": 1.0}}
        g["1s"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["1l", 0], "shift": float(ep.shift or 8.0)}}
        g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": te, "type": "wan", "device": "default"}}
        g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": vae}}
        g["4"] = {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": cv}}
        g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["2", 0]}}
        g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": video.negative, "clip": ["2", 0]}}
        g["100"] = {"class_type": "LoadImage", "inputs": {"image": i["ref"]}}
        g["100s"] = {"class_type": "ImageScale", "inputs": {"image": ["100", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
        g["8"] = {"class_type": "CLIPVisionEncode", "inputs": {"clip_vision": ["4", 0], "image": ["100s", 0], "crop": "center"}}
        g["52"] = {"class_type": "LoadVideo", "inputs": {"file": i["pose"]}}
        g["53"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["52", 0]}}
        g["54"] = {"class_type": "ImageScale", "inputs": {"image": ["53", 0], "upscale_method": "lanczos", "width": w, "height": h, "crop": "center"}}
        g["11"] = {"class_type": "WanAnimateToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["3", 0], "width": w, "height": h, "length": frames,
                                                                "batch_size": 1, "clip_vision_output": ["8", 0], "reference_image": ["100s", 0], "pose_video": ["54", 0],
                                                                "continue_motion_max_frames": 5, "video_frame_offset": int(i.get("offset") or 0)}}
        if i.get("face"):
            g["70"] = {"class_type": "LoadVideo", "inputs": {"file": i["face"]}}
            g["71"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["70", 0]}}
            g["11"]["inputs"]["face_video"] = ["71", 0]
        carry = list(i.get("carry") or [])
        if carry:
            link: list = ["c0", 0]
            for n_, name in enumerate(carry):
                g[f"c{n_}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
                if n_:
                    g[f"cb{n_}"] = {"class_type": "ImageBatch", "inputs": {"image1": link, "image2": [f"c{n_}", 0]}}
                    link = [f"cb{n_}", 0]
            g["11"]["inputs"]["continue_motion"] = link
        g["12"] = {"class_type": "KSampler", "inputs": {"model": ["1s", 0], "seed": int(seed), "steps": int(ep.steps), "cfg": float(ep.cfg_high or 1.0), "sampler_name": "euler",
                                                        "scheduler": "simple", "positive": ["11", 0], "negative": ["11", 1], "latent_image": ["11", 2], "denoise": 1.0}}
        g["13"] = {"class_type": "TrimVideoLatent", "inputs": {"samples": ["12", 0], "trim_amount": ["11", 3]}}
        g["14"] = {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["3", 0]}}
        mode = matte_mode(variant)                                        # the rendered head's silhouette, PS5d's way
        sid = registry.segment_model(mode)
        if mode == "subject":
            _, bg = roster.require(sid)
            g["m1"] = {"class_type": "LoadBackgroundRemovalModel", "inputs": {"bg_removal_name": bg}}
            g["m5"] = {"class_type": "RemoveBackground", "inputs": {"bg_removal_model": ["m1", 0], "image": ["14", 0]}}
        else:
            _, ckpt = roster.require(sid)
            g["m1"] = {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": ckpt}}
            g["m4"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "person", "clip": ["m1", 1]}}
            g["m5"] = {"class_type": "SAM3_Detect", "inputs": {"model": ["m1", 0], "image": ["14", 0], "conditioning": ["m4", 0], "threshold": 0.4, "refine_iterations": 2,
                                                              "individual_masks": False}}
        g["m6"] = {"class_type": "InvertMask", "inputs": {"mask": ["m5", 0]}}
        g["10"] = {"class_type": "JoinImageWithAlpha", "inputs": {"image": ["14", 0], "alpha": ["m6", 0]}}
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": ["10", 0], "filename_prefix": out_prefix}}
    step = recipe.step
    summary = {"model_id": spec.id, "label": spec.label, "preset": recipe.preset, "strength": recipe.strength, "final_id": recipe.final_id, "layer_id": recipe.layer_id,
               "stage": stage, "k": int(i.get("k") or 0), "of": int(i.get("of") or 1), "take_id": step.take_id if step else None, "width": w, "height": h, "frames": frames,
               "fps": fps, "offset": int(i.get("offset") or 0), "face": bool(i.get("face")), "carry": len(i.get("carry") or []), "seed": int(seed)}
    return Compiled(graph=g, output_node="99", summary=summary, serialized_prompt=prompt)


def compile_recipe(recipe: T2I | I2I | Inpaint | Upscale | I2V | Reangle | Instruct | TakeApart | StageShot | ImageToMesh | ImageToSet | Keypoints | MatteSequence | LayerPass, roster: Roster, object_info: dict, seed: int, out_prefix: str,
                   ref_files: dict[str, str] | None = None, inputs: dict[str, Any] | None = None, variant: str = "full") -> Compiled:
    """`inputs` carries the uploaded engine input names and sizes for the document recipes (queue._prepare_document_inputs)."""
    if isinstance(recipe, T2I):
        c = build_t2i(recipe, roster, seed, out_prefix, ref_files, (inputs or {}).get("clay"))
    elif isinstance(recipe, Inpaint):
        i = inputs or {}
        c = build_inpaint(recipe, roster, seed, out_prefix, i["image"], i["mask"], int(i["w"]), int(i["h"]), variant, ref_files=ref_files)
    elif isinstance(recipe, I2I):
        i = inputs or {}
        c = build_i2i(recipe, roster, seed, out_prefix, i["image"], int(i["w"]), int(i["h"]), ref_files=ref_files)
    elif isinstance(recipe, Upscale):
        i = inputs or {}
        c = build_upscale(recipe, roster, out_prefix, i["image"], int(i.get("w", 0)), int(i.get("h", 0)), seed)
    elif isinstance(recipe, Segment):
        i = inputs or {}
        c = build_segment(recipe, roster, out_prefix, i["image"], i.get("points"), i.get("box"), int(i.get("w", 0)), int(i.get("h", 0)))
    elif isinstance(recipe, I2V):
        i = inputs or {}
        if "start" not in i:
            raise CompileError("i2v needs the uploaded start frame (queue._prepare_i2v_inputs)")
        c = build_i2v(recipe, roster, seed, out_prefix, i["start"], i.get("end"), i.get("beats"), i.get("guide"), i.get("lead"), i.get("audio"), i.get("carry"), i.get("references"))
    elif isinstance(recipe, Reangle):
        i = inputs or {}
        if "image" not in i:
            raise CompileError("reangle needs the uploaded source (pipeline.prepare_reangle)")
        c = build_reangle(recipe, roster, seed, out_prefix, i["image"], int(i.get("w", 0)), int(i.get("h", 0)), variant)
    elif isinstance(recipe, Instruct):                                 # D151: the document's source, uploaded by prepare_document
        i = inputs or {}
        if "image" not in i:
            raise CompileError("an edit by instruction needs the uploaded source (pipeline.prepare_document)")
        c = build_instruct(recipe, roster, seed, out_prefix, i["image"], ref_files)
    elif isinstance(recipe, TakeApart):                                # D306: the same way in
        i = inputs or {}
        if "image" not in i:
            raise CompileError("taking a picture apart needs the uploaded source (pipeline.prepare_document)")
        c = build_take_apart(recipe, roster, seed, out_prefix, i["image"], int(i["w"]), int(i["h"]))
    elif isinstance(recipe, StageShot):
        i = inputs or {}
        if not (i.get("clay") or i.get("pose")):
            raise CompileError("stage_shot needs the uploaded passes (pipeline.prepare_stage_shot)")
        c = build_stage_shot(recipe, roster, seed, out_prefix, i, ref_files, variant)
    elif isinstance(recipe, ImageToMesh):
        i = inputs or {}
        if "image" not in i:
            raise CompileError("image_to_mesh needs the uploaded source (pipeline.prepare_mesh)")
        c = build_mesh(recipe, roster, seed, out_prefix, i["image"], i.get("sides"))
    elif isinstance(recipe, FrameSides):
        i = inputs or {}
        if not i.get("sides"):
            raise CompileError("frame_sides needs the uploaded pictures (pipeline.upload_sides)")
        c = build_frame_sides(recipe, roster, out_prefix, i["sides"])
    elif isinstance(recipe, ImageToSet):
        i = inputs or {}
        if "image" not in i:
            raise CompileError("image_to_set needs the uploaded picture (pipeline.prepare_set)")
        c = build_set_from_image(recipe, roster, out_prefix, i["image"])
    elif isinstance(recipe, Panorama):
        c = build_panorama(recipe, roster, seed, out_prefix, ref_files, inputs or {})
    elif isinstance(recipe, Keypoints):
        i = inputs or {}
        if "image" not in i:
            raise CompileError("keypoints needs the uploaded image (pipeline.prepare_keypoints)")
        c = build_keypoints(recipe, roster, i["image"], i.get("read"), out_prefix)
    elif isinstance(recipe, CountPeople):
        i = inputs or {}
        if not i.get("images"):
            raise CompileError("count_people needs the uploaded pictures (pipeline.finalize)")
        c = build_count(recipe, roster, i["images"])
    elif isinstance(recipe, ReadPeople):
        i = inputs or {}
        if not i.get("image"):
            raise CompileError("read_people needs the uploaded picture (pipeline.finalize)")
        c = build_read_people(recipe, roster, i["image"], i["fov"], out_prefix)
    elif isinstance(recipe, ModelJoints):
        if not (inputs or {}).get("video"):
            raise CompileError("model_joints needs the model's sides (pipeline.finalize)")
        c = build_model_joints(recipe, roster, (inputs or {})["video"])
    elif isinstance(recipe, MatteSequence):
        i = inputs or {}
        if "video" not in i:
            raise CompileError("matte_sequence needs the uploaded frames (pipeline.prepare_matte)")
        c = build_matte_sequence(recipe, roster, i["video"], out_prefix)
    elif isinstance(recipe, LayerPass):
        i = inputs or {}
        if recipe.preset in ("face", "lipsync"):                          # AE4c: a step of the face pass
            if "stage" not in i:
                raise CompileError("the face pass needs its step's uploads (pipeline.prepare_face_pass)")
            c = build_take_pose(recipe, roster, out_prefix, i) if i["stage"] == "read" else build_face_pass(recipe, roster, seed, out_prefix, i, variant)   # D208
        else:
            if "video" not in i or ("first" not in i and recipe.preset not in ("detail", "repair", "widen")):      # D206 / D207 / D224: their first frame is in the video
                raise CompileError("layer_pass needs the uploaded frames (pipeline.prepare_layer_pass)")
            c = build_layer_pass(recipe, roster, seed, out_prefix, i)
    elif isinstance(recipe, EnhanceWords):                               # D201: on the enhancer's own engine (loom2/enhance.py)
        c = build_enhance_words(recipe, roster, (inputs or {}).get("image"))
    else:
        raise NotImplementedError(f"recipe kind '{recipe.kind}' has no compiler")
    c.notes = resolve_names(object_info, c.graph)
    c.problems = check_graph(object_info, c.graph)
    c.graph_hash = hashlib.sha256(json.dumps(c.graph, sort_keys=True).encode("utf-8")).hexdigest()[:16]
    return c


def _vram(model_id: str) -> float:
    spec = registry.get(model_id)
    return spec.estimates.vram_gb if spec else 12.0


def estimate_vram_gb(recipe: T2I | I2I | Inpaint | Upscale | Segment | I2V, variant: str = "full") -> float:
    if (isinstance(recipe, Inpaint) and recipe.mode == "quick_remove") or isinstance(recipe, (Render, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip)):
        return 0.0                                                    # R3 (D62) / P17 / D111: CPU only, the engine is never started
    if isinstance(recipe, TrainLora):                                 # LT2: E16's measured peak of the base (the engine is stopped for it)
        spec = registry.get(recipe.model_id)
        return float(spec.recipes.train.vram_gb) if spec and spec.recipes.train else 14.0
    if isinstance(recipe, TTS):                                       # CN2: E20's peak of the cloning tier; the draft tier never touches the card
        from ..voices import RATES
        return float(RATES[recipe.tier]["vram_gb"])
    if isinstance(recipe, Upscale) and recipe.refine:
        return _vram(recipe.refine_model_id)
    if isinstance(recipe, Inpaint):
        return _vram(inpaint_model_id(recipe, variant))               # C10: Fill Hero runs dev, whatever the panel named
    if isinstance(recipe, Reangle):
        return _vram(reangle_model_id(recipe, variant))
    if isinstance(recipe, StageShot):
        return _vram(stage_model_id(recipe, variant))
    if isinstance(recipe, Segment):
        return _vram(segment_model_id(recipe))                       # K5: the mode's model (SAM 3 is 5 GB, the matte 2.5)
    return _vram(recipe.model_id)


def recipe_weights(recipe: T2I | I2I | Inpaint | Upscale | Segment | I2V | Reangle | Render | StageShot | ImageToMesh, variant: str = "full") -> list[str]:
    """Every roster id a recipe would load — the open-variant gate (C3, D26) and the admission estimate read this."""
    if isinstance(recipe, TrainLora):
        return [recipe.model_id]                                      # LT2: the base's transformer (its encoder comes from HF_HOME, its VAE from the hub)
    if isinstance(recipe, TTS):
        return []                                                     # CN2: the TTS models live in HF_HOME, not the roster
    if isinstance(recipe, (ImageToMesh, FrameSides, ImageToSet, Keypoints, MatteSequence, CountPeople, ReadPeople, ModelJoints)):
        spec = registry.get(recipe.model_id)
        ids = spec.weights() if spec else [recipe.model_id]            # P18: the transformer, both VAEs, DINOv3, MoGe, BiRefNet; CA1b: SDPose + RT-DETR
        if isinstance(recipe, Keypoints) and recipe.matte:             # RG1: the subject matte beside the read
            m = registry.get(registry.segment_model("subject"))
            ids = [*ids, *(x for x in (m.weights() if m else []) if x not in ids)]
        return ids
    if isinstance(recipe, LayerPass):                                 # D118: the pass's model (the creative one rides its IC-LoRA)
        if recipe.step is not None and recipe.step.stage == "mouth":
            return []                                                 # AE4d: the lip-sync model lives in its own venv, not the roster
        spec = registry.get(recipe.model_id)
        ids = spec.weights() if spec else [recipe.model_id]
        if recipe.preset == "creative" and spec is not None and spec.recipes.guide_lora:
            ids = [*ids, spec.recipes.guide_lora]
        if recipe.preset in ("face", "lipsync") and (recipe.step is None or recipe.step.stage == "head"):   # AE4c: the head step mattes its result too
            from ..recipes import matte_mode
            m = registry.get(registry.segment_model(matte_mode(variant)))
            ids = [*ids, *(m.weights() if m else [])]
        return ids
    if isinstance(recipe, I2V):
        spec = registry.get(recipe.model_id)
        ids = spec.weights() if spec else [recipe.model_id]
        if recipe.guide and spec is not None and spec.recipes.guide_lora:
            ids = [*ids, spec.recipes.guide_lora]                      # ST4: the IC-LoRA rides only on a guided clip
        return ids
    if (isinstance(recipe, Inpaint) and recipe.mode == "quick_remove") or isinstance(recipe, (Render, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip)):
        return []                                                     # R3 (D62) / P17 / D111: no weights at all

    te_over = getattr(recipe, "te_id", None)
    if isinstance(recipe, Panorama):                                  # D279: the model with its encoder and VAE, the 360° LoRA, the slots'
        spec = registry.get(recipe.model_id)
        ids = spec.weights(te_over, False) if spec else [recipe.model_id]
        if spec is not None and spec.recipes.panorama_lora and recipe.pano_strength > 0:
            ids = [*ids, spec.recipes.panorama_lora]
        return list(dict.fromkeys([*ids, *(l.model_id for l in recipe.loras if l.model_id in ROSTER_BY_ID)]))

    def model_ids(mid: str, turbo: bool) -> list[str]:
        spec = registry.get(mid)
        return spec.weights(te_over, turbo) if spec else [mid]

    ids: list[str] = []
    if isinstance(recipe, T2I):
        ids += model_ids(recipe.model_id, bool(recipe.turbo))
        if recipe.clay is not None and recipe.clay.way == "held" and (spec := registry.get(recipe.model_id)) is not None and spec.recipes.control:
            ids.append(spec.recipes.control)                           # D307
    elif isinstance(recipe, Reangle):
        mid = reangle_model_id(recipe, variant)
        spec = registry.get(mid)
        ids += reangle_weights(spec, recipe.turbo) if spec is not None and spec.recipes.angles else model_ids(mid, False)     # the spec's extras carry the Lightning and angles LoRAs
    elif isinstance(recipe, StageShot):
        mid = stage_model_id(recipe, variant)
        ids += model_ids(mid, True)                                    # D186: _flux2_loaders chains a guest's Turbo LoRA (dev), as in the Edit graphs; Klein has none
        spec = registry.get(mid)
        if spec is not None and spec.recipes.stage_lora:
            ids.append(spec.recipes.stage_lora)                        # ST3: the pose LoRA rides only on the Stage graph
    elif isinstance(recipe, Inpaint):
        spec = registry.get(mid := inpaint_model_id(recipe, variant))
        own = spec is not None and bool(spec.recipes.control)
        ids += model_ids(mid, recipe.turbo if own else True)           # _flux2_loaders chains the spec's Turbo LoRA in the Edit graphs; 2.1's is a switch
        ids += [spec.recipes.control] if own and spec and spec.recipes.control else []       # D305
    elif isinstance(recipe, I2I):
        ids += model_ids(recipe.model_id, recipe.turbo if (spec := registry.get(recipe.model_id)) is not None and family(spec).own_words else True)   # D305: 2.1's fast LoRA is a switch
    elif isinstance(recipe, Segment):
        ids += model_ids(segment_model_id(recipe), False)              # K5: SAM 3 (full only, D26) for points / text / box — what the graph loads
    elif isinstance(recipe, Instruct):
        spec = registry.get(recipe.model_id)
        ids += instruct_weights(spec, recipe.turbo) if spec else [recipe.model_id]    # review K28: the encoder, VAE and Lightning named when missing
    elif isinstance(recipe, TakeApart):
        spec = registry.get(recipe.model_id)
        ids += apart_weights(spec) if spec else [recipe.model_id]
    elif isinstance(recipe, Upscale):
        ids += model_ids(recipe.model_id, False)                       # D153: SeedVR2 loads its VAE too
        if recipe.refine:
            ids += model_ids(recipe.refine_model_id, True)
    else:
        ids.append(recipe.model_id)
    ids += [l.model_id for l in getattr(recipe, "loras", []) if l.model_id in ROSTER_BY_ID]   # LT1: `file:` and trained ids are not roster weights
    return list(dict.fromkeys(ids))


# D64: Quick Remove has no model — its baseline is the D62 rig (CPU, seconds); every other document job reads its model's spec
CPU_SECONDS = 1.0


def painted_like(recipe: Inpaint, variant: str = "full") -> dict[str, Any]:
    """What the time of a masked change goes by: the model that runs, how it paints, the size it paints at and its basis pictures."""
    spec = registry.get(mid := inpaint_model_id(recipe, variant))
    steps = paint_params(recipe, spec)["steps"] if spec and recipe.mode != "quick_remove" else None              # D305: a run with other steps says nothing about this one
    return {"kind": "inpaint", "model_id": mid, "mode": recipe.mode, "steps": steps, "max_pixels": recipe.max_pixels, "ref_load": ref_load(min(len(recipe.refs), spec.inputs.refs_max if spec else 0), recipe.ref_max_px)}


def doc_estimate_seconds(recipe: I2I | Inpaint | Upscale | Segment, variant: str = "full", history: list[dict] | None = None) -> dict[str, Any]:
    """ETA of one document job (per candidate), from the spec of the model that runs. A tiled refine adds about one `tile_seconds` per
    tile of the upscaled image — the region is not known before the document is read, so the source says so. A masked change goes by this
    project's own ones with as many basis pictures (`painted_like`) once there are two, else its basis pictures are reckoned on top."""
    if isinstance(recipe, Inpaint) and recipe.mode == "quick_remove":
        return {"seconds": CPU_SECONDS, "source": "baseline (D62 rig, CPU)"}
    if isinstance(recipe, Segment):
        spec = registry.get(registry.segment_model(recipe.mode))
        return {"seconds": spec.estimates.doc_seconds if spec else None, "source": "baseline (M5 acceptance, warm)"}
    if isinstance(recipe, Upscale):
        spec = registry.get(recipe.model_id)
        out = {"seconds": spec.estimates.doc_seconds if spec else None, "source": f"baseline ({spec.label if spec else recipe.model_id})"}
        if recipe.refine:
            ref = registry.get(recipe.refine_model_id)
            tile = ref.estimates.tile_seconds if ref and ref.estimates.tile_seconds else None
            out["source"] += f"; tiled refine adds ≈ {tile:.0f} s per {recipe.tile}² tile" if tile else "; tiled refine adds time per tile"
        return out
    if isinstance(recipe, Inpaint) and recipe.mode != "remove":
        like = painted_like(recipe, variant)
        load, spec = like["ref_load"], registry.get(like["model_id"])
        same = [h for h in history or [] if all(h.get(k) == v for k, v in like.items() if k != "ref_load") and abs(h["ref_load"] - load) <= 0.25 * load][-5:]
        if len(same) >= 2:
            return {"seconds": round(sum(h["wall_s"] for h in same) / len(same), 1), "source": f"measured ({len(same)} jobs)"}
        if spec and spec.estimates.control_step:                               # D305
            return {"seconds": painted_seconds(recipe, spec), "source": f"baseline ({spec.estimates.source})"}
        per = spec.estimates.doc_ref_seconds if spec else None
        if load and per and spec.estimates.doc_seconds is not None:
            return {"seconds": round(spec.estimates.doc_seconds + load * per, 1), "source": f"baseline (rig, warm, incl. model swap); basis pictures ≈ {load * per:.0f} s", "refs_seconds": round(load * per, 1)}
    mid = inpaint_model_id(recipe, variant) if isinstance(recipe, Inpaint) else recipe.model_id
    spec = registry.get(mid)
    if isinstance(recipe, I2I) and spec and spec.estimates.ref_read_seconds:           # D305: 2.1
        return {"seconds": refined_seconds(recipe, spec), "source": f"baseline ({spec.estimates.source}), at 1280 × 720"}
    return {"seconds": spec.estimates.doc_seconds if spec else None, "source": "baseline (rig, warm, incl. model swap)"}


def ref_load(n: int, ref_max_px: int) -> float:
    """F27 (U0): a recipe's reference load in ≤ 512² references — a reference's tokens grow with its area, so one at ≤ 1024² counts four
    and one at its original size (0) counts as 1536²."""
    return n * ((ref_max_px or 1536) / 512) ** 2


REF_SPILL = 4.0                                   # F27: FLUX.2 dev's 8 refs at ≤ 1024² ran ≈ 4× the linear estimate (117 s/it) once they spilled
STAGE_DRAFT_PX = 1280 * 720                       # D186: the Still's Draft size (shotSize: 720 high at the project's aspect) a guest's card time is scaled to
STAGE_GUEST_REF_STEP_S = 0.35                     # D186 (rig 2026-11-04): a guest's reference latents on the clay method, seconds per 512² unit per step —
                                                  # dev Turbo at 1280×720 with the pass and four ≈ 1 MP references took 125 s warm (70 s the size-scaled base)


def estimate_seconds(recipe: T2I, history: list[dict] | None = None) -> dict[str, Any]:
    """ETA per image (09 §3c): rolling average of this project's matching jobs, else the spike baseline scaled by
    pixels (≈ linear) and steps. `history` rows: {model_id, px, steps, wall_s, ref_load}. F27 (U0): the references count — a measured
    job matches only with a like load, the baseline adds each reference by its area, and a load past the model's fit says it spills."""
    ep = effective_params(recipe)
    px = ep["width"] * ep["height"]
    spec = registry.get(recipe.model_id)
    est = spec.estimates if spec else None
    n = min(len(recipe.refs), spec.inputs.refs_max if spec else len(recipe.refs))
    load = ref_load(n, recipe.ref_max_px)
    fit = est.ref_fit if est else None
    spill = fit is not None and load > fit
    per = est.ref_step_seconds if est else None
    read = est.ref_read_seconds if est else None                       # D305: once for the words and their pictures, whatever the steps
    ref_s = (load * per * ep["steps"] if per is not None else 4 * load) + load * (read or 0.0)
    held = recipe.clay is not None and recipe.clay.way == "held" and bool(est and est.control_step)      # D307: the control model beside it, at every step
    if held and est and est.control_step:
        ref_s = load / 4 * est.control_step[2] * ep["steps"] + load * (read or 0.0)
    refs: dict[str, Any] = {"refs_fit": ("spill" if spill else "ok") if n else None, "refs_seconds": round(ref_s * (REF_SPILL if spill else 1.0), 1) if n else None,
                            "refs_fit_px": next((s for s in (768, 512) if ref_load(n, s) <= fit), None) if spill and fit is not None else None}
    matches = [h for h in (history or []) if h.get("model_id") == recipe.model_id and bool(h.get("held")) == held and h.get("wall_s") and abs(h.get("px", 0) - px) / px < 0.25 and h.get("steps") == ep["steps"]
               and abs(h.get("ref_load", 0.0) - load) <= 0.25 * load]
    if len(matches) >= 2:
        recent = matches[-5:]
        return {"seconds": round(sum(h["wall_s"] for h in recent) / len(recent), 1), "source": f"measured ({len(recent)} jobs)", **refs}
    base = (est.turbo_seconds if ep["turbo"] else est.base_seconds) if est else None
    base = base if base is not None else 60.0
    turbo = spec.sampling.turbo if spec else None
    base_steps = (turbo.steps if ep["turbo"] and turbo else (spec.sampling.steps if spec else 20))
    seconds = (base * (px / (960 * 544)) * (ep["steps"] / max(1, base_steps)) + ref_s) * (REF_SPILL if spill else 1.0)
    if held and est and est.control_step:
        seconds = ep["steps"] * (est.control_step[0] + est.control_step[1] * px / 1_048_576) * (2.0 if ep["cfg"] > 1.0 else 1.0) + ref_s + 4.0
    source = "baseline (spikes)" + (f"; {n} reference{'s' if n > 1 else ''} ≈ {ref_s:.0f} s" if n else "") + ("; they spill out of VRAM" if spill else "")
    return {"seconds": round(seconds, 1), "source": source, **refs}
