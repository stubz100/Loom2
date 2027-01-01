"""`GET /capabilities` (07 §3d, T8): what the panels may offer — per-model presets, encoder options, video rules, the engine's live
enums, tiers. D65: generated from the model registry (`models/specs/*.toml`) and the roster; the keys of the first release are kept,
and every model gains `recipes` / `inputs` / `geometry` blocks the panels gate their controls on.
"""
from __future__ import annotations

from collections.abc import Callable

from .film_clip import MOST_FRAMES
from .engine.graphs import STAGE_DRAFT_PX, STAGE_HINTS, apart_weights, instruct_seconds, instruct_weights, paint_params, refine_params, refs_room, reangle_seconds, reangle_weights, stage_pass_for, te_alternates, te_label, te_options
from .engine.image_families import family
from .models import registry
from .models.spec import ModelSpec
from .params import all_params
from .recipes import CLAY_HOLDS, CLAY_SENTENCES, FLUX2_SCHEDULE, I2I, MOVE_VIEWS, MOVES, SAMPLERS, SCHEDULERS, STAGE_PASSES, TE_DEVICES, TURNS, WEIGHT_DTYPES, Inpaint, Instruct, Reangle, reangle_method
from .roster import ROSTER_BY_ID
from .services import Services
from . import matting, native
from .tools import facesim
from .finals import PerformSettings

RECIPES = ["t2i", "inpaint", "i2i", "upscale", "segment", "i2v"]
SHIFT_NODE_DEFAULTS = {"base": 0.5, "max": 1.15}                 # ModelSamplingFlux's own defaults
TILE_SIZE_DEFAULT = 512


def _by_family(specs: list[ModelSpec]) -> dict[str, ModelSpec]:
    """The first spec of each family (its geometry stands for the family's tiers)."""
    out: dict[str, ModelSpec] = {}
    for s in specs:
        out.setdefault(s.family, s)
    return out


def image_tiers() -> dict[str, dict[str, list[int]]]:
    """{tier: {family | model_id: [w, h]}} — Generate's Thumb / Draft / Full sizes: per model (V16: `krea2-raw`'s Full is 1344×768, the
    turbo's 1920×1088 — the family's first spec stood for both) and, keyed by the family, its first spec's as before."""
    out: dict[str, dict[str, list[int]]] = {}
    for fam, s in _by_family(registry.image_specs()).items():
        for tier, wh in s.geometry.tiers.items():
            out.setdefault(tier, {})[fam] = list(wh)
    for s in registry.image_specs():
        for tier, wh in s.geometry.tiers.items():
            out.setdefault(tier, {})[s.id] = list(wh)
    return out


def i2v_sizes() -> dict:
    """{"tiers": {draft: {family: [w, h]}, hd: …}, "portrait": {family: …}, "square": {family: …}} — Animate's size presets."""
    out: dict = {"tiers": {}}
    for fam, s in _by_family(registry.video_specs()).items():
        for tier, wh in s.geometry.tiers.items():
            (out["tiers"].setdefault(tier, {}) if tier in ("draft", "hd") else out.setdefault(tier, {}))[fam] = list(wh)
    return out


def advanced() -> dict:
    """Generate · Advanced: the model shift per family (or per id for a single-model family, the first release's keys)."""
    fams: dict[str, list[ModelSpec]] = {}
    for s in registry.image_specs():
        fams.setdefault(s.family, []).append(s)
    shift = {(group[0].id if len(group) == 1 else fam): group[0].sampling.model_shift for fam, group in fams.items() if group[0].sampling.model_shift is not None}
    return {"model_shift": shift, "shift_node_defaults": SHIFT_NODE_DEFAULTS, "tile_size_default": TILE_SIZE_DEFAULT, "flux2_schedule": FLUX2_SCHEDULE}


def capabilities(svc: Services) -> dict:
    variant = svc.app.settings.variant
    live = svc.queue.engine_enum if svc.queue else (lambda cls, key: None)      # the running engine's own enums when it has answered
    return {"recipes": RECIPES, "i2v": {"models": _i2v_models(svc, variant), "along": _i2v_models(svc, variant, along=True), **i2v_sizes(), "references": _reference_clip(svc, variant)}, "models": _image_models(svc, variant),
            "tools": _tools(svc, variant),
            "defaults": {kind: registry.default_model(kind, variant) for kind in [*RECIPES, "swatch"]},   # D90 (02 §6.3): + the preset swatch pack's t2i model
            "sample_models": _sample_models(svc, variant),                       # D91: Settings › Samples › Sample model
            "facesim": {"available": facesim.available(svc.app.settings.models_root), "dir": str(facesim.weights_dir(svc.app.settings.models_root))},
            "variant": variant, "vram_budget_gb": svc.app.settings.vram_budget_gb,
            "samplers": live("KSampler", "sampler_name") or SAMPLERS, "schedulers": (live("KSampler", "scheduler") or SCHEDULERS) + [FLUX2_SCHEDULE],
            "weight_dtypes": live("UNETLoader", "weight_dtype") or WEIGHT_DTYPES, "te_devices": TE_DEVICES, "te_alternates": te_alternates(),
            "advanced": advanced(), "tiers": image_tiers(), "refine_edge": matting.capabilities(),
            "clay_sentences": CLAY_SENTENCES,                                  # D295 (2f): what the model is told about the clay, by its way and what is shown of it
            "clay_holds": CLAY_HOLDS,                                          # D307: … and what a hold begins with, by what is shown of it
            "content_aware": native.capabilities(),                            # D62: Quick Remove, the Remove pre-fill, Spot Healing
            "reangle": _reangle(svc, variant),                                 # P14 (D82): the Angle tab's moves and methods
            "instruct": _change_models(svc, variant, "instruct", registry.instruct_specs(), instruct_weights, lambda s: instruct_seconds(Instruct(model_id=s.id), s)),   # D151: the AI tab's edit by instruction
            "inpaint": _paint_models(variant),                                 # D305: what each model paints a marked part at
            "refine": _refine_models(variant),                                 # … and what it refines at
            "take_apart": _change_models(svc, variant, "take_apart", registry.apart_specs(), apart_weights, lambda s: s.estimates.base_seconds),     # D306: a picture into layers
            "stage": _stage(svc, variant),                                     # P13 ST3 (D78): the Shot tab's methods and passes
            "mesh": _mesh(svc, variant), "keypoints": _keypoints(variant), "read_people": _read_people(variant), "set": _set(variant), "panorama": _panorama(variant), "film_clip": {"most_frames": MOST_FRAMES}, "story": _story(svc, variant), "train": _train(svc, variant), "voice": _voice(svc, variant), "experimental": _experimental(svc, variant), "licences": licences(), "cut": _cut(svc),
            "params": all_params()}                                            # K1 (D210, proto03 11): every parameter, declared once   # LT2 (D86): the LoRA trainer                                       # P18 (D84): image → mesh props


def _sample_models(svc: Services, variant: str) -> list[dict]:
    """D91: the sample models this build offers — the default swatch model first, then by order — with the health of every weight each
    loads (the picker marks a missing one "not fetched") and the square sizes it renders the style sample and a swatch at."""
    default = registry.default_model("swatch", variant)
    out = []
    for spec in registry.sample_specs(variant):
        healths = {x: svc.roster.resolve(x).health for x in spec.weights()}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        out.append({"id": spec.id, "label": spec.label, "short": spec.short or spec.label, "default": spec.id == default,
                    "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"), "missing": missing,
                    "style_px": spec.geometry.sample_px.style, "swatch_px": spec.geometry.sample_px.swatch, "license": ROSTER_BY_ID[spec.id].license,
                    "seconds": spec.estimates.base_seconds})
    return out


def _reangle(svc: Services, variant: str) -> dict:
    """The angles verb (P14): every move, the methods with the model each runs, its health, measured seconds and the moves it is good for,
    and what `auto` picks per move — the Angle tab shows the method and its time before the job is queued."""
    methods = {}
    for spec in registry.reangle_specs():                             # by order: the first offered spec of a method is the one that runs
        if not spec.recipes.reangle or not _offered(spec, variant) or spec.recipes.reangle in methods:
            continue
        needs = reangle_weights(spec)
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        methods[spec.recipes.reangle] = {"model_id": spec.id, "label": spec.label, "short": spec.short or spec.label, "hint": spec.hint,
                                         "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
                                         "missing": missing, "seconds": reangle_seconds(Reangle(asset_id="x", move="left45"), spec), "moves": list(spec.recipes.reangle_moves),
                                         "around": bool(spec.recipes.angles), "turbo_steps": spec.sampling.turbo.steps if spec.recipes.angles and spec.sampling.turbo else None,
                                         "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1)}
    auto = {}
    for move in MOVES:
        try:
            auto[move] = reangle_method(Reangle(asset_id="x", move=move), variant)  # type: ignore[arg-type]
        except ValueError:
            continue
    return {"moves": list(MOVES), "methods": methods, "auto": auto, "views": {m: dict(zip(("turn", "height", "close"), v)) for m, v in MOVE_VIEWS.items()}, "turns": TURNS}


def _stage(svc: Services, variant: str) -> dict:
    """Stage → image (P13 ST3): each method with the model it runs in this build, its health, E10's measured seconds (or none), the
    pass it takes as image 1 and how many references follow — the Shot tab shows the method and its time before the job is queued."""
    from .recipes import stage_models
    methods = {}
    for spec in registry.stage_specs():                               # by order: the first offered spec of a method is the one that runs
        m = spec.recipes.stage
        if not m or not _offered(spec, variant) or m in methods:
            continue
        needs = spec.weights() + ([spec.recipes.stage_lora] if spec.recipes.stage_lora else [])
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        models = []                                                   # D186: the models the method may run on, the measured default first (the Still's card)
        for g in stage_models(m, variant):
            gn = g.weights() + ([g.recipes.stage_lora] if g.recipes.stage_lora else [])
            gh = {x: svc.roster.resolve(x).health for x in gn}
            gm = [ROSTER_BY_ID[x].name for x, hh in gh.items() if hh in ("missing", "retired")]
            own = g.recipes.stage == m
            models.append({"id": g.id, "label": g.label, "short": g.short or g.label, "hint": g.hint, "license": ROSTER_BY_ID[g.id].license,
                           "health": "missing" if gm else ("verified" if all(h == "verified" for h in gh.values()) else "present"), "missing": gm,
                           "seconds": g.recipes.stage_seconds if own and g.recipes.stage_seconds is not None else round((g.estimates.turbo_seconds if g.sampling.turbo and g.estimates.turbo_seconds else g.estimates.base_seconds) * STAGE_DRAFT_PX / (960 * 544), 1),   # a guest: its own figure at the Draft still (the references add to it)
                           "measured": own and g.recipes.stage_seconds is not None, "max_refs": 1 if m == "refcontrol" else max(0, g.inputs.refs_max - 1),
                           "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in gn), 1)})
        methods[m] = {"model_id": spec.id, "label": spec.label, "short": spec.short or spec.label, "hint": STAGE_HINTS.get(m),
                      "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
                      "missing": missing, "seconds": spec.recipes.stage_seconds, "measured": spec.recipes.stage_seconds is not None,
                      "image1": stage_pass_for(m), "max_refs": 1 if m == "refcontrol" else max(0, spec.inputs.refs_max - 1),
                      "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1), "models": models}
    clip = None
    for spec in registry.video_specs():                               # ST4 (D76): the first offered video model with an IC-LoRA animates the stage
        if not spec.recipes.guide_lora or not _offered(spec, variant):
            continue
        needs = [*spec.weights(), spec.recipes.guide_lora]
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        clip = {"model_id": spec.id, "label": spec.label, "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
                "missing": missing, "seconds": spec.recipes.guide_seconds, "kinds": ["depth", "pose"], "fps": spec.geometry.fps, "frame_step": spec.geometry.frame_step,
                "size_mult": spec.recipes.guide_size_mult or spec.geometry.size_mult,
                "size": list(spec.geometry.size or []), "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1)}
        break
    animate = None
    for spec in registry.animate_specs():                             # CN4 (D87, E19): the pose-driven clip method
        if not _offered(spec, variant):
            continue
        needs = spec.weights()
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        animate = {"model_id": spec.id, "label": spec.label, "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
                   "missing": missing, "seconds": spec.recipes.guide_seconds, "kinds": ["pose"], "fps": spec.geometry.fps, "frame_step": spec.geometry.frame_step,
                   "size": list(spec.geometry.size or []), "frames_max": spec.geometry.frames, "figures_max": spec.recipes.guide_figures,
                   "presets": list(spec.video.presets),                                  # RS2c (G2): the turn test's form
                   "perform": PerformSettings().model_dump(),                            # RS6d (A31, T8): a character layer's form, as the worker runs it
                   "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1)}
        break
    return {"methods": methods, "passes": list(STAGE_PASSES), "default": "clay" if "clay" in methods else (next(iter(methods)) if methods else None), "clip": clip,
            "animate": animate, "layer_passes": _layer_passes(variant, animate), "plate_run": _plate_run()}


def licences() -> list[dict[str, str]]:
    """D199: the licence confirmations a model waits for — the startup question and Settings › Licences show these."""
    from .config import LICENCE_CONFIRMATIONS, LICENCES_GIVEN
    return [] if LICENCES_GIVEN else [dict(x) for x in LICENCE_CONFIRMATIONS]                # D290: nothing asks until the alpha


def _plate_run() -> dict:
    """RS6h (T8): the plate's path and Fills settings as they run when none are kept, and the sentences they are told (with the people the
    clay shows on the plate, the path's own pair)."""
    from .finals import FILL_LEAD, PLATE_LEAD, PLATE_LEAD_PEOPLE, PLATE_PATH_TAIL, PLATE_PATH_TAIL_PEOPLE, PlateRun
    return {"defaults": PlateRun().model_dump(), "path_lead": PLATE_LEAD, "path_tail": PLATE_PATH_TAIL, "path_lead_people": PLATE_LEAD_PEOPLE,
            "path_tail_people": PLATE_PATH_TAIL_PEOPLE, "fill_lead": FILL_LEAD}


def _layer_passes(variant: str, animate: dict | None) -> dict:
    """RS6f (D197 G2, A33–A35 · B25): Final's passes — the model each runs on (the route's choice: Clean up on Wan 2.2's low-noise expert,
    Creative on LTX-2.3 with its depth IC-LoRA, Face and Lip-sync on Wan Animate) and the sentence each is told unless the author writes
    another (T8: what the worker runs)."""
    from .engine.graphs import DETAIL_PROMPT, FACE_PROMPT, LIPSYNC_PROMPT, PASS_PROMPT, REPAIR_PROMPT, WIDEN_MAX, WIDEN_PROMPT
    out: dict[str, dict] = {}
    for preset, graph in (("cleanup", "wan22"), ("creative", "ltx23")):
        spec = next((s for s in registry.video_specs() if s.graph == graph and _offered(s, variant) and (graph != "ltx23" or s.recipes.guide_lora)), None)
        out[preset] = {"model_id": spec.id if spec else None, "label": spec.label if spec else None, "words": PASS_PROMPT}
    for preset, words in (("face", FACE_PROMPT), ("lipsync", LIPSYNC_PROMPT)):
        out[preset] = {"model_id": animate.get("model_id") if animate else None, "label": animate.get("label") if animate else None, "words": words}
    reader = next((s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector") and _offered(s, variant)), None)
    out["face"] |= {"reader_id": reader.id if reader else None, "reader_label": reader.label if reader else None,   # D208 (PO5b): over everything below,
                    "read_seconds_per_frame": 1.2}                                                                # the pose read first (E71: 196 s / 161 f)
    spec = next((s for s in registry.SPECS.values() if s.recipes.detail and _offered(s, variant)), None)        # D206 (PO3): Detail on LTX-2.5
    out["detail"] = {"model_id": spec.id if spec else None, "label": spec.label if spec else None, "words": DETAIL_PROMPT,
                     "px": spec.recipes.detail_px if spec else None, "frames": spec.recipes.detail_frames if spec else None,
                     "seconds_per_frame": spec.recipes.detail_seconds_per_frame if spec else None}
    spec = next((s for s in registry.SPECS.values() if s.recipes.repair and _offered(s, variant)), None)        # D207 (PO4a): Repair on VACE
    out["repair"] = {"model_id": spec.id if spec else None, "label": spec.label if spec else None, "words": REPAIR_PROMPT,
                     "px": spec.recipes.repair_px if spec else None, "piece": spec.recipes.repair_piece if spec else None,
                     "seconds_per_frame": spec.recipes.repair_seconds_per_frame if spec else None}
    out["widen"] = {**out["repair"], "words": WIDEN_PROMPT, "max": WIDEN_MAX}                                   # D224 (PO4b): Repair's model, room beyond the frame
    return out


def _story(svc: Services, variant: str) -> dict:
    """Story (17 §3b, D85): the model Expand runs on in this build (D78's clay model: it takes the hero as a reference), its health and warm
    seconds — the Cast tab says the cost before the jobs are queued — the presets with their cell counts and the coverage vocabulary."""
    from .story import ANGLES, EXPRESSIONS, PRESETS, SHOTS, anim_ref_sentence, expand_spec, preset_cells
    presets = {k: {"label": v["label"], "hint": v["hint"], "cells": len(preset_cells(k)),
                   "plan": [{"shot": c["shot"], "angle": c["angle"], "expression": c["expression"]} for c in preset_cells(k) if c["take"] == 1]}   # D115: the cells, once each
               for k, v in PRESETS.items()}
    coverage = {"shots": [s for s, _ in SHOTS], "angles": [a for a, _ in ANGLES], "expressions": EXPRESSIONS,
                "phrases": {"shots": dict(SHOTS), "angles": dict(ANGLES)}}                                              # D115: the words a cell puts in the prompt
    # D162: the reference sentences an animation reference (a prop's reference, a place's set picture) is made with — Build's makes and
    # Make's reference framings send the same words
    references = {"character": {"front": anim_ref_sentence("character", "front"), "back": anim_ref_sentence("character", "back"),
                                "side": anim_ref_sentence("character", "side"),                        # D175
                                "hand": anim_ref_sentence("character", "hand"), "feet": anim_ref_sentence("character", "feet")},   # RG1 (D187, D188)
                  "prop": {k: anim_ref_sentence("prop", k) for k in ("front", "side_front", "side_left", "side_back", "side_right")}, "place": {"front": anim_ref_sentence("place", "front"), "sky": anim_ref_sentence("place", "sky")}}   # D281
    spec = expand_spec(variant)
    if spec is None:
        return {"model_id": None, "label": None, "short": None, "health": "unavailable", "missing": [], "seconds": None, "presets": presets, "coverage": coverage,
                "references": references}
    needs = spec.weights()
    healths = {x: svc.roster.resolve(x).health for x in needs}
    missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
    return {"model_id": spec.id, "label": spec.label, "short": spec.short or spec.label,
            "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"), "missing": missing,
            "seconds": spec.recipes.stage_seconds if spec.recipes.stage_seconds is not None else spec.estimates.base_seconds,
            "presets": presets, "coverage": coverage, "references": references}


def _train(svc: Services, variant: str) -> dict:
    """LT2 (18 §4): the trainer's bases (specs with `recipes.train`, offered under the variant) with E16's figures and health, whether the
    venv is there (RS8: the Cast dialog that offered ranges is retired, D157)."""
    from .trainer import MIN_REFS, trainer_available
    bases = []
    for spec in registry.image_specs():
        tr = spec.recipes.train
        if tr is None or not _offered(spec, variant):
            continue
        bases.append({"model_id": spec.id, "label": spec.label, "offload": tr.offload, "vram_gb": tr.vram_gb, "s_per_it": tr.s_per_it,
                      "health": svc.roster.resolve(spec.id).health})
    why = trainer_available(svc.app.settings)
    return {"available": why is None and any(b["health"] in ("present", "verified") for b in bases), "why": why, "bases": bases,
            "min_refs": MIN_REFS}                                     # RS8 (D157): the dialog's option lists retired with it


def _voice(svc: Services, variant: str) -> dict:
    """CN2 (19 §3b): whether the TTS runner can run, the tiers with E20's figures and whether their models are cached (a first run fetches
    them), the draft tier's voices, the languages, the pace range — T8: the Inspector offers exactly what the job runs."""
    from .voices import CLONING_LANGUAGES, DRAFT_LANGUAGES, DRAFT_VOICES, RATES, REFERENCE_S, model_cached, voices_available
    s = svc.app.settings
    why = voices_available(s)
    return {"available": why is None, "why": why,
            "draft": {"model": s.voices.draft_model, "cached": model_cached(s, s.voices.draft_model), "languages": DRAFT_LANGUAGES, "voices": DRAFT_VOICES, **RATES["draft"]},
            "cloning": {"model": s.voices.cloning_model, "cached": model_cached(s, s.voices.cloning_model), "languages": CLONING_LANGUAGES,
                        "reference_s": list(REFERENCE_S), **RATES["cloning"]},
            "speed": {"min": 0.5, "max": 2.0, "default": 1.0}}


EXTEND_CAVEAT = ("experimental (E17): the join is seamless on LTX, but the character's face is not kept across it when they leave the middle "
                 "of the frame; Wan continues from the last frame (a visible seam is possible)")
LIPSYNC_CAVEAT = ("experimental (E18): English lines only, up to 4.8 s; the lips follow most English lines (sync 0.5–0.7) but not every one; "
                  "≈ 16 min a line at Draft, ≈ 9 min at Fast — staged by default")


def _cut(svc: Services) -> dict:
    """U7c (06 §3, rule 5): the cut editor's facts and ranges — the editor kept its own copies of the strip's and the grade's."""
    from .config import STRIP_GAIN_DB, STRIP_PAN, STRIP_VOLUME_DB, STRIP_WIDTH
    from .cuts import GRADE_PARAMS
    from .final_assembly import rife_binary
    fc, host = getattr(svc, "filmcraft", None), getattr(svc, "vsthost", None)
    return {"available": bool(fc is not None and fc.available()), "vst": bool(host is not None and host.available()), "conform": rife_binary() is not None,
            "strip": {"gain_db": STRIP_GAIN_DB, "volume_db": STRIP_VOLUME_DB, "pan": STRIP_PAN, "width": STRIP_WIDTH}, "grade": dict(GRADE_PARAMS)}


def _experimental(svc: Services, variant: str) -> dict:
    """D88: extend and lip-sync, shipped as experimental with E17 / E18's measured caveats (T8: the UI shows what was measured)."""
    models = {s.id: int(s.recipes.extend_lead) for s in registry.video_specs() if s.recipes.extend_lead and _offered(s, variant)}
    lip: dict = {"available": False, "why": "no lip-sync model in this build", "caveat": LIPSYNC_CAVEAT}
    for spec in registry.lipsync_specs():
        if not _offered(spec, variant):
            continue
        needs = spec.weights()
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        presets = {k: {"label": p.label, "steps": p.steps, "seconds": p.seconds} for k, p in (spec.video.presets.items() if spec.video else [])}
        fps, frames = spec.geometry.fps or 16, spec.geometry.frames or 77
        lip = {"available": not missing, "why": f"weights missing: {', '.join(missing)} — Models › Fetch" if missing else None, "model_id": spec.id,
               "label": spec.label, "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
               "missing": missing, "presets": presets, "frames_max": frames, "fps": fps, "seconds_max": round(frames / fps, 2),
               "languages": spec.recipes.lipsync_languages, "caveat": LIPSYNC_CAVEAT}
        break
    return {"extend": {"models": models, "caveat": EXTEND_CAVEAT}, "lipsync": lip, "mouth_model": _mouth_model(svc)}


def _mouth_model(svc: Services) -> dict:
    """D118 (AE4d): whether the lip-sync model (LatentSync 1.5 in its own venv, tools/lipsync) can redraw a face pass's mouth — `full` only
    (the weights are OpenRAIL++), E29b's measured pace."""
    from .lipsync import SECONDS_PER_77, lipsync_available
    s = svc.app.settings
    why = lipsync_available(s)
    return {"available": why is None, "why": why, "steps": s.lipsync.steps, "guidance": s.lipsync.guidance, "seconds_per_77": SECONDS_PER_77,
            "licence": "LatentSync 1.5 — the code Apache-2.0, the weights OpenRAIL++ (the full variant only)"}


def _set(variant: str) -> dict:
    """RS2b (D197 G2): a place's set jobs — the model that reads the set picture's depth (the fit's tile), the sentences the jobs add, the
    bake's texel by kind. D213: the loop's models went with the crowd."""
    def card(s: Any) -> dict:
        return {"id": s.id, "label": s.label, "short": s.short or s.label, "hint": s.hint}
    fit = registry.get(registry.default_model("set", variant)) if any(s.recipes.default_for and "set" in s.recipes.default_for for s in registry.SPECS.values()) else None
    from .place_sets import SET_WORDS, TEXEL_BY_KIND
    return {"fit_models": [card(fit)] if fit is not None else [],
            "words": [{"key": k, "label": label, "default": text} for k, (label, text) in SET_WORDS.items()],   # RS2c: the sentences and their defaults
            "texel_by_kind": dict(TEXEL_BY_KIND)}


def _panorama(variant: str) -> dict:
    """D279: a place all round — the models that paint one (a 360° LoRA beside them) with E-W1's seconds, each step's default model, what a
    step runs with when nothing was set, and the model that reads the depth."""
    from .panorama import STEPS, PlacePano, default_kind
    specs = [x for x in registry.SPECS.values() if x.recipes.panorama_lora and _offered(x, variant)]
    dep = next((s for s in registry.SPECS.values() if s.recipes.set and _offered(s, variant)), None)
    return {"models": [{"id": x.id, "seconds": x.recipes.panorama_seconds} for x in sorted(specs, key=lambda x: x.order)],
            "default_model": {s: registry.default_model(default_kind(s), variant) for s in STEPS} if specs else {},
            "defaults": PlacePano().model_dump(), "depth_model": {"id": dep.id, "label": dep.label, "short": dep.short or dep.label, "hint": dep.hint} if dep else None}


def _keypoints(variant: str) -> dict:
    """D232: the body fit's run form's tiles — the models that read a body's points in this build (SDPose today)."""
    specs = [x for x in registry.SPECS.values() if x.recipes.keypoints and _offered(x, variant)]
    default = registry.default_model("keypoints", variant) if specs else None
    return {"model_id": default, "models": [{"id": x.id, "label": x.label, "short": x.short or x.label, "hint": x.hint, "seconds": x.estimates.base_seconds}
                                            for x in sorted(specs, key=lambda x: x.id != default)]}


def _read_people(variant: str) -> dict:
    """D300 (3b): the sizes of the model that reads the people of a picture as bodies."""
    specs = [x for x in registry.SPECS.values() if x.recipes.people and _offered(x, variant)]
    default = registry.default_model("read_people", variant) if specs else None
    return {"model_id": default, "models": [{"id": x.id, "label": x.label, "short": x.short or x.label, "hint": x.hint, "seconds": x.estimates.doc_seconds}
                                            for x in sorted(specs, key=lambda x: x.id != default)]}


def _health_of(svc: Services, spec: ModelSpec) -> tuple[str, list[str]]:
    """A spec's weights together: missing when one is, verified when all are; and the names of what is missing."""
    healths = {x: svc.roster.resolve(x).health for x in spec.weights()}
    missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
    return "missing" if missing else "verified" if all(h == "verified" for h in healths.values()) else "present", missing


def _mesh(svc: Services, variant: str) -> dict:
    """Image → mesh (P18): the model that makes props in this build (none under `open` while DINOv3 keeps it full-only), its health, E14's warm
    and cold seconds — shown before the job is queued — the resolutions and the face count."""
    for spec in registry.mesh_specs():
        if not _offered(spec, variant):
            continue
        needs = spec.weights()
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        offered = [{"id": x.id, "label": x.label, "short": x.short or x.label, "hint": x.hint, "seconds": x.estimates.base_seconds,
                    "sides": x.recipes.mesh_sides, "side_seconds": x.recipes.mesh_side_seconds, "health": _health_of(svc, x)[0], "missing": _health_of(svc, x)[1]} for x in registry.mesh_specs() if _offered(x, variant)]
        return {"model_id": spec.id, "label": spec.label, "short": spec.short or spec.label, "hint": spec.hint, "models": offered,   # RS2 (G2): the run form's tiles
                "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"), "missing": missing,
                "seconds": spec.estimates.base_seconds, "cold_seconds": spec.estimates.cold_seconds,   # K1b: the resolutions, faces and seed are params.image_to_mesh
                "licences": {x: ROSTER_BY_ID[x].license for x in needs}, "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1)}
    return {"model_id": None, "label": None, "short": None, "hint": None, "health": "unavailable", "missing": [], "seconds": None, "cold_seconds": None,
            "models": [], "licences": {}, "approx_gb": 0.0,
            "why": "no image → mesh model is offered in this build (DINOv3's licence keeps Pixal3D full-only, D17 / D26)" if variant == "open" else "no image → mesh spec"}


def _offered(spec: ModelSpec, variant: str) -> bool:
    return registry.offered(spec, variant)


def _blocks(spec: ModelSpec) -> dict:
    return {"recipes": spec.recipes.model_dump(), "inputs": spec.inputs.model_dump(), "geometry": spec.geometry.model_dump(),
            "short": spec.short or spec.label.split(" · ")[0], "hint": spec.hint, "order": spec.order}


def _change_models(svc: Services, variant: str, verb: str, specs: list, weights: Callable, seconds: Callable) -> dict:
    """D151 / D306: the models this build offers for one change of the open picture (Instruct, Take apart) — the default first — with the health
    of every weight each loads, the measured seconds and the size; the AI tab's cards pick from them. D305: and each one's own preset, and what it takes
    besides (basis pictures, a fast LoRA), so the form shows what runs and only what counts."""
    models = {}
    for spec in specs:
        if not _offered(spec, variant):
            continue
        needs = weights(spec)                                            # review K28: what the graph loads — not the angles LoRA
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        models[spec.id] = {"label": spec.label, "short": spec.short or spec.label, "hint": spec.hint, "license": ROSTER_BY_ID[spec.id].license,
                           "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
                           "missing": missing, "seconds": seconds(spec), "vram_gb": spec.estimates.vram_gb,
                           "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1),
                           "steps": spec.sampling.steps, "cfg": spec.sampling.cfg, "sampler": spec.sampling.sampler, "scheduler": spec.sampling.scheduler, "shift": spec.sampling.model_shift,
                           "max_refs": max(0, spec.inputs.refs_max - 1), "turbo": spec.sampling.turbo is not None, "turbo_steps": spec.sampling.turbo.steps if spec.sampling.turbo else None}
    default = next((i for i in models), None)
    try:
        default = registry.default_model(verb, variant)
    except Exception:  # noqa: BLE001  (no spec offered under this variant)
        pass
    return {"models": models, "default": default if default in models else next(iter(models), None)}


def _paint_models(variant: str) -> dict:
    """D305: what each model paints a marked part at, by the mode — the values the AI tab's form shows where a setting is blank, from the very function the
    run goes by (`paint_params`); `held`: it has a control model that holds what stands around, so its own settings are shown too."""
    out = {}
    for spec in registry.image_specs():
        modes = [*spec.recipes.inpaint, *(["fill_hero"] if spec.recipes.inpaint_hero else [])]
        if not modes or not _offered(spec, variant):
            continue
        held, turbo = bool(spec.recipes.control), spec.sampling.turbo
        out[spec.id] = {"held": held, "turbo_steps": turbo.steps if held and turbo else None, "max_refs": max(0, spec.inputs.refs_max - 1) if held else spec.inputs.refs_max,
                        "modes": {m: paint_params(Inpaint(model_id=spec.id, mode=m), spec) for m in modes}}   # type: ignore[arg-type]
    return {"models": out}


def _refine_models(variant: str) -> dict:
    """D305: what each model refines at with nothing set (`refine_params`, the function the run goes by), for the form's blank fields; `turbo_steps`: it has a
    fast LoRA to switch; `negative` None: it runs without one until its guidance is raised."""
    out = {}
    for spec in registry.image_specs():
        if spec.recipes.i2i and _offered(spec, variant):
            own, turbo = family(spec).own_words, spec.sampling.turbo
            ep = refine_params(I2I(model_id=spec.id), spec)
            out[spec.id] = {**ep, "max_refs": refs_room(I2I, spec), "guidance": ep["guidance"] if ep["guidance"] is not None else ep["cfg"], "turbo_steps": turbo.steps if own and turbo else None,
                            "negative_on_guidance": refine_params(I2I(model_id=spec.id, guidance=2.0), spec)["negative"] is not None}
    return {"models": out}


def _image_models(svc: Services, variant: str) -> dict:
    models = {}
    for spec in registry.image_specs():
        if not _offered(spec, variant):
            continue
        e, sm = ROSTER_BY_ID[spec.id], spec.sampling
        r = svc.roster.resolve(spec.id)
        te_default = spec.roles.te.default if spec.roles.te else None
        models[spec.id] = {"family": spec.family, "label": spec.label, "health": r.health, "steps": sm.steps, "guidance": sm.guidance, "cfg": sm.cfg,
                           "distilled": sm.distilled, "turbo": sm.turbo is not None, "turbo_steps": sm.turbo.steps if sm.turbo else 8, "json_prompt": sm.json_prompt,
                           "max_refs": spec.inputs.refs_max, "sampler": sm.sampler, "scheduler": sm.scheduler, "vram_gb": spec.estimates.vram_gb,
                           "wired": spec.wired, "license": e.license, "variants": e.variants, "base": spec.base or spec.family,   # LT2: the adapter base it takes LoRAs for
                           "cfg_fixed": sm.cfg_fixed, "cfg_note": sm.cfg_note, "model_shift": sm.model_shift,
                           # D89: guidance is a control only where the graph has FluxGuidance; tiled refine and the Edit graphs stay on the FLUX.2 family
                           "guidance_node": family(spec).flux_guidance, "tiled_refine": spec.recipes.i2i and spec.graph in registry.FLUX_GRAPHS,
                           "flux_shift": family(spec).flux_shift,                    # D90 (B12): ModelSamplingFlux in the graph — Advanced shows base / max shift only then
                           # D31: the encoder that runs by default and the alternates a recipe may name in `te_id` (the panels' picker)
                           "te_id": te_default,
                           "te_options": [{"id": t, "label": te_label(t) or ROSTER_BY_ID[t].name, "name": ROSTER_BY_ID[t].name, "health": svc.roster.resolve(t).health,
                                           "approx_gb": ROSTER_BY_ID[t].approx_gb, "gguf": ROSTER_BY_ID[t].name.lower().endswith(".gguf"), "default": t == te_default}
                                          for t in te_options(spec)],
                           **_blocks(spec)}
    return models


def _reference_clip(svc: Services, variant: str) -> dict | None:
    """D278 (KY7): the model *Clip from references* runs, how many pictures it reads, and what it still waits for (its licence's tick in
    Settings, a weight) — None where this build has none."""
    spec = next((s for s in registry.reference_specs() if _offered(s, variant)), None)
    if spec is None:
        return None
    missing = [ROSTER_BY_ID[x].name for x in spec.weights() if svc.roster.resolve(x).health in ("missing", "retired")]
    return {"model_id": spec.id, "label": spec.label, "short": spec.short or spec.label, "max": int(spec.recipes.references or 0),
            "confirmed": not registry.unconfirmed(spec, svc.app.settings), "missing": missing, "geometry": spec.geometry.model_dump(), "size_mult": spec.geometry.size_mult,
            "license": ROSTER_BY_ID[spec.id].license, "hint": spec.hint}


def _i2v_models(svc: Services, variant: str, along: bool = False) -> dict:
    """The video models; `along` (S3b): those whose clip follows a clay's movement, with the file LTX follows it through among what they need."""
    out = {}
    for spec in registry.following_specs() if along else registry.video_specs():
        if not _offered(spec, variant):                          # C3: LTX-2.3 is community-licensed, full only
            continue
        if registry.unconfirmed(spec, svc.app.settings):         # D193: H3 waits for Settings' licence confirmation (D17, D192)
            continue
        e, geo, video = ROSTER_BY_ID[spec.id], spec.geometry, spec.video
        assert video is not None
        needs = [*spec.weights(), *([spec.recipes.guide_lora] if along and spec.recipes.guide_lora else [])]
        healths = {x: svc.roster.resolve(x).health for x in needs}
        missing = [ROSTER_BY_ID[x].name for x, hh in healths.items() if hh in ("missing", "retired")]
        out[spec.id] = {"family": spec.family, "label": spec.label, "health": "missing" if missing else ("verified" if all(h == "verified" for h in healths.values()) else "present"),
                        "missing": missing, "fps": geo.fps, "frames": geo.frames, "frame_step": geo.frame_step, "size_mult": geo.size_mult, "size": list(geo.size or []),
                        "presets": {k: p.label for k, p in video.presets.items()}, "beats": spec.recipes.beats, "flf": spec.recipes.flf,
                        "sound": video.sound, "takes_negative": video.takes_negative,       # D193: H3 makes its sound and takes no negative
                        "lora_slots": spec.graph == "wan22",                                  # D198: the slots, per expert
                        "preset_params": {k: p.model_dump() for k, p in video.presets.items()},
                        "vram_gb": spec.estimates.vram_gb, "license": e.license, "approx_gb": round(sum((ROSTER_BY_ID[x].approx_gb or 0) for x in needs), 1),
                        **_blocks(spec)}
    return out


def _tools(svc: Services, variant: str) -> dict:
    """D65: the Edit tools (upscalers, AI Select) with their health — the panels list these instead of naming ids; D201: the words enhancer a
    video model names in `recipes.enhancer` (the run forms find it there and show Enhance words while its weight is present)."""
    out = {}
    for spec in registry.SPECS.values():
        if not (spec.recipes.upscale_factor or spec.recipes.segment or spec.recipes.enhance) or not _offered(spec, variant):
            continue
        out[spec.id] = {"family": spec.family, "label": spec.label, "graph": spec.graph, "health": svc.roster.resolve(spec.id).health,
                        "vram_gb": spec.estimates.vram_gb, "license": ROSTER_BY_ID[spec.id].license, **_blocks(spec)}
    return out
