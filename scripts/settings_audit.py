"""D60 (PC25, T8 "display == reality"): every Settings field, recipe field and /capabilities parameter must reach the code that runs.

A static scan (no engine, no network): a recipe field counts as read when the job code — the queue, the engine's graph builders, the
AI edit helpers and the CPU kernels they call — reads it from an object of that model: an attribute on a name the job code binds the
model to (`recipe.steps`, `l.model_id` for a LoRA, `b.frame` for a beat — RECEIVERS) or `getattr(recipe, "steps"`. A bare name (a
function parameter `steps=`, a dict key `"steps"`) does not count (R7). Fields several recipes share by name (`te_id`) are told apart
only by their receiver, not by type — a static scan cannot follow isinstance branches. A Settings field when any orchestrator module but config.py names it as an attribute; a /capabilities key when it is
mapped below to the recipe fields or settings it feeds (then those must be read) or listed as informational. Fields the UI owns, or
that exist for compatibility, go in ALLOW with the reason. Exit 1 on anything unread and unexplained.

    orchestrator/.venv/Scripts/python.exe scripts/settings_audit.py [-v]
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PKG = ROOT / "orchestrator" / "loom2"
sys.path.insert(0, str(ROOT / "orchestrator"))

from pydantic import BaseModel  # noqa: E402

from loom2 import config, recipes  # noqa: E402

# the code path that runs jobs (recipe fields must be read here)
JOB_CODE = ["queue.py", "engine/pipeline.py", "engine/finishers.py", "engine/graphs.py", "engine/client.py", "engine/supervisor.py", "trainer.py", "loras.py", "voices.py", "film_clip.py", "mentions.py", "edit_ai.py", "clay_picture.py", "count.py", "matting.py", "poisson.py", "tone.py", "maskops.py", "clips.py", "mentions.py", "frames_bench.py", "panorama.py", "look.py"]

# /capabilities keys → what they parameterise ("recipe:Model.field", "settings:field") or None for informational keys
CAPABILITIES: dict[str, list[str] | None] = {
    "recipes": None,                                   # which recipe kinds exist (the union in recipes.py)
    "i2v": ["recipe:I2V.model_id", "recipe:I2V.width", "recipe:I2V.height", "recipe:I2V.frames", "recipe:I2V.fps"],
    "models": ["recipe:T2I.model_id", "recipe:T2I.steps", "recipe:T2I.guidance", "recipe:T2I.cfg", "recipe:T2I.turbo", "recipe:T2I.sampler", "recipe:T2I.scheduler", "recipe:T2I.te_id"],
    "facesim": None,                                   # whether the face-similarity weights are installed (a panel badge)
    "train": ["recipe:TrainLora.model_id", "recipe:TrainLora.steps", "recipe:TrainLora.rank", "recipe:TrainLora.resolution", "recipe:TrainLora.lr"],   # LT2 (18 §4)
    "voice": ["recipe:TTS.voice_id", "recipe:TTS.tier", "recipe:TTS.language", "recipe:TTS.speed"],
    "experimental": ["recipe:I2V.extend_from", "recipe:I2V.audio", "recipe:I2V.preset"],   # D88: extend and lip-sync (experimental)   # CN2 (19 §3b): the tiers, their voices and languages, the pace
    "licences": ["settings:h3_licence_confirmed"],       # D199: the confirmations a model waits for — the startup question and Settings › Licences
    "variant": ["settings:variant"],
    "vram_budget_gb": ["settings:vram_budget_gb"],
    "samplers": ["recipe:T2I.sampler"],
    "schedulers": ["recipe:T2I.scheduler"],
    "weight_dtypes": ["recipe:T2I.weight_dtype"],
    "te_devices": ["recipe:T2I.te_device", "recipe:I2I.te_device", "recipe:Inpaint.te_device", "recipe:Upscale.te_device"],
    "te_alternates": ["recipe:T2I.te_id", "recipe:I2I.te_id", "recipe:Inpaint.te_id", "recipe:Upscale.te_id"],
    "advanced": ["recipe:T2I.base_shift", "recipe:T2I.max_shift", "recipe:T2I.tile_size"],
    "reangle": ["recipe:Reangle.move", "recipe:Reangle.method", "recipe:Reangle.te_id", "recipe:Reangle.turn"],   # P14 (D82): the Angle tab's moves and methods
    "inpaint": ["recipe:Inpaint.steps", "recipe:Inpaint.guidance", "recipe:Inpaint.hold"],             # D305: what each model paints a marked part at, shown where a setting is blank
    "refine": ["recipe:I2I.steps", "recipe:I2I.guidance", "recipe:I2I.negative", "recipe:I2I.turbo", "recipe:I2I.sampler", "recipe:I2I.scheduler"],   # D305: … and what it refines at
    "instruct": ["recipe:Instruct.model_id", "recipe:Instruct.source", "recipe:Instruct.max_pixels"],   # D151: the AI tab's edit by instruction — the model, what it edits, the engine size
    "take_apart": ["recipe:TakeApart.model_id"],         # D306: a picture into layers — its model tiles
    "stage": ["recipe:StageShot.method", "recipe:StageShot.passes", "recipe:StageShot.refs", "recipe:StageShot.te_id", "recipe:I2V.guide"],   # P13 ST3 / ST4: the Shot tab's methods, passes and the clip's guide
    "set": ["recipe:ImageToSet.model_id", "recipe:I2V.model_id", "recipe:I2V.preset"],   # RS2b: the set's run forms' tiles (the fit's model, the loop's models and presets)
    "film_clip": ["recipe:FilmClip.start_s", "recipe:FilmClip.end_s", "recipe:FilmClip.fps"],   # D287: the most frames a clip holds
    "panorama": ["recipe:Panorama.model_id"],              # D279: a place all round — its models, each step's default and settings
    "mesh": ["recipe:ImageToMesh.model_id", "recipe:ImageToMesh.resolution", "recipe:ImageToMesh.faces"],   # P18 (D84): image → mesh props
    "keypoints": ["recipe:Keypoints.model_id"],          # D232: the body fit's model tiles
    "read_people": ["recipe:ReadPeople.model_id"],       # D300 (3b): the sizes in Read from the picture
    "story": None,                                     # 17 (D85): the Expand route's model, presets and vocabulary (plan_expand builds T2I recipes from them)
    "tiers": ["recipe:T2I.tier"],
    "tools": ["recipe:Upscale.model_id", "recipe:Segment.model_id"],          # D65: the Edit tools from the registry
    "defaults": ["recipe:T2I.model_id", "recipe:I2I.model_id", "recipe:Inpaint.model_id", "recipe:Upscale.model_id", "recipe:Segment.model_id", "recipe:I2V.model_id"],
    "sample_models": ["settings:samples", "recipe:T2I.model_id", "recipe:T2I.width", "recipe:T2I.height"],   # D91: Settings › Samples › Sample model, its sample sizes
    "refine_edge": ["recipe:RefineEdge.radius"],
    "clay_sentences": ["recipe:Clay.sentence"],            # D295 (2f)
    "clay_holds": ["recipe:Clay.hold", "recipe:Clay.hold_until"],   # D307
    "content_aware": ["recipe:Inpaint.mode", "recipe:Inpaint.prefill"],     # D62: Quick Remove, the Remove pre-fill
    "cut": ["recipe:Render.conform", "settings:audio"],   # U7c: FilmCraft, the VST3 host and RIFE there; the strip's ranges (Settings › Audio's strips) and the grade's
    "params": ["recipe:ImageToMesh.resolution", "recipe:ImageToMesh.faces", "recipe:ImageToMesh.seeds"],   # K1 (D210, proto03 11): every recipe field's declaration; the run forms drawn from it (K1b: the mesh form)
}

# fields that are not read by the job code on purpose — each with its reason
ALLOW: dict[str, str] = {
    "*.kind": "the recipe union's discriminator (pydantic picks the model with it)",
    "T2I.style_id": "provenance (D85): the Story style's id, resolved at submit by look.resolve into style_text, its pictures and its LoRA files (the job reads those) — read by people, by look.state and by the Story suite",
    **{f"LookUsed.{f}": "provenance (D295 2g): what of the look the picture could not take, and why, stamped by look.py — the making bar shows it before a run, look.state tells by it whether a picture is older"
       for f in ("name", "no_room", "given", "why", "loras_out")},
    "LookLora.why": "provenance (D295 2g): see LookUsed.loras_out",
    "Mention.asset_ids": "provenance (D73): the images a mention gave, stamped at submit by mentions.py and kept with the recipe in the manifest — read by people, not by the job",
    "Mention.lora": "provenance (LT3): the version's LoRA the mention added to the slots, stamped by mentions.py (the slot itself is what runs) — the client restores the slots from it",
    "Mention.lora_available": "provenance (LT3): the version's LoRA whether or not it was added, stamped by mentions.py — the mention chip's on / off reads it, the job does not",
    **{f"ClayFrom.{f}": "provenance (D295 2f): where the clay picture was taken — the client draws it again from it; the job uses the picture"
       for f in ("stage_id", "camera_id", "frame", "revision", "member", "version", "view")},
    "Clay.taken": "provenance (D295 2f): see ClayFrom",
    "Clay.ground": "drawn by the client (D295 2f): the colour behind the clay in the picture the job is given",
    "Clay.behind": "drawn by the client (D295 2f): the arrangement's own background in that picture, or not",
    "ClayWho.profile_id": "provenance (D295 2f): who it is — the client says who is in the clay and not in the words",
    **{f"ClayWho.{f}": "provenance (D300 3c): from where the camera sees them — the client takes a basis picture of their clay from there" for f in ("turn", "tilt")},
    "Mention.sheet": "provenance (D295): the version's words when the mention was resolved, stamped by mentions.py — cast.py tells by it whether a picture was made with an older one",
    "Inpaint.image_blob": "10 §13 blob-fed request shape kept for compatibility; unused when document_id is given",
    "Inpaint.mask_blob": "10 §13 blob-fed request shape kept for compatibility; unused when document_id is given",
    "Settings.schema_version": "the record's own version (fsio)",
    "Settings.mounted_model_trees": "read by the roster when it resolves weights",
    "T2I.tier": "the panel's tier label (recorded with the recipe); width / height carry the size the engine runs",
    "RecipeEnvelope.recipe": "the union's wrapper: recipes.parse_recipe unwraps it before any job code sees the recipe",
    "Settings.licences_answered": "D199: which licence confirmations the startup question already asked — read by the client (LicencePrompt), not by a job",
    "Settings.h3_licence_confirmed": "read by name through the roster's `confirm` (D193): registry.unconfirmed hides H3 from /capabilities and the queue refuses it until set (D17, D192)",
    "StageShot.frame": "provenance (D184, C5): the stage frame the passes were rendered at, kept with the recipe on the still's record — the Stage clip card reads it to place the still as an anchor; the job does not",
}


def _sources(files: list[str]) -> str:
    out = []
    for f in files:
        p = PKG / f
        if p.is_file():
            out.append(p.read_text(encoding="utf-8"))
    return "\n".join(out)


def _models() -> dict[str, type[BaseModel]]:
    found: dict[str, type[BaseModel]] = {}
    for name in dir(recipes):
        obj = getattr(recipes, name)
        if isinstance(obj, type) and issubclass(obj, BaseModel) and obj.__module__ == recipes.__name__:
            found[name] = obj
    return found


# R7: the names the job code binds each recipe model to (a field read is an attribute on one of them), and the files it is read in
RECIPE_VARS = ("recipe", "early")                                   # the top-level recipes (pipeline / finishers / the graph builders)
RECEIVERS: dict[str, tuple[tuple[str, ...], list[str] | None]] = {
    "LoraRef": (("l", "ref"), None),                                # `for l in recipe.loras`, graphs._lora_chain `for ref in loras`
    "RefImage": (("ref", "r"), None),                               # queue: `for ref in recipe.refs`, the parents list `r.asset_id`
    "Beat": (("b",), None),                                         # `for b in recipe.beats`
    "Clay": (("clay",), None),                                      # D295 (2f): clay_picture.told(clay); graphs and pipeline read `recipe.clay`
    "ClayWho": (("w",), ["clay_picture.py"]),
    "LookUsed": (("recipe.look", "used"), ["look.py"]),              # D295 (2g): look.told(recipe, kept), resolve's own stamp
    "LookLora": (("x",), ["look.py"]),
    "Mention": (("m",), None),                                      # D73: mentions.py `for m in todo`
    "SubjectShot": (("shot",), ["story.py"]),                       # D93 (B4): story.compose_sheet reads the linked card's per-shot words
    # D45: matting.params_from copies the fields by name (getattr) into matting.RefineParams; the kernels read them there
    "RefineEdge": (("params", "self"), ["matting.py"]),
    "TtsItem": (("it",), ["voices.py", "film_clip.py", "engine/pipeline.py"]),      # CN2: `for it in recipe.items`
    "ExtendFrom": (("ext",), ["queue.py"]),                        # D88 XE: `ext = recipe.extend_from` in _check_extend
    "AnimateChain": (("chain",), None),                             # D111 (PS5c): `chain = recipe.chain` in the Wan Animate graph and prepare_i2v
    "PassStep": (("step",), None),                                  # D118 (AE4c): `step = recipe.step` in prepare_face_pass, build_face_pass and the face finisher
    "RenderSettings": (("rs",), ["effectcraft.py", "engine/finishers.py"]),   # AE5: `rs = recipe.settings` in run_comp_render, the render queue item in render_argv
    "PanoDepth": (("pd", "depth"), ["engine/graphs.py", "panorama.py"]),   # D279: `pd = recipe.pano` in build_set_from_image, `depth` in surface_of
    "JointsHow": (("how", "recipe"), ["model_joints.py", "engine/graphs.py", "engine/pipeline.py", "engine/finishers.py"]),   # S3 (D317): views(how), found(rows, how)
    "ModelJoints": (("how", "recipe"), ["model_joints.py", "engine/graphs.py", "engine/pipeline.py", "engine/finishers.py"]),
    "LineAt": (("ln",), ["engine/finishers.py"]),                  # PO5c (D218): `for ln in recipe.lines` in lipsync_windows
}


def read_in(text: str, field: str, receivers: tuple[str, ...] = RECIPE_VARS) -> bool:
    """True when `text` reads `field` from one of `receivers`: `recipe.field` or `getattr(recipe, "field"`. A bare name — a function
    parameter `field=`, a dict key `"field"` — does not count (R7)."""
    names = "|".join(re.escape(r) for r in receivers)
    return bool(re.search(rf"(?<![\w.])(?:{names})\.{field}\b|\bgetattr\(\s*(?:{names})\s*,\s*[\"']{field}[\"']", text))


def main() -> int:
    verbose = "-v" in sys.argv
    job = _sources(JOB_CODE)
    every = "\n".join(p.read_text(encoding="utf-8") for p in PKG.rglob("*.py") if p.name != "config.py")
    problems: list[str] = []
    checked = 0
    # recipes
    models = _models()
    for mname, model in sorted(models.items()):
        for field in model.model_fields:
            key = f"{mname}.{field}"
            if key in ALLOW or f"*.{field}" in ALLOW:
                continue
            checked += 1
            receivers, files = RECEIVERS.get(mname, (RECIPE_VARS, None))
            if not read_in(_sources(files) if files else job, field, receivers):
                where = ", ".join(files or JOB_CODE)
                problems.append(f"recipe field {key} is never read from a {mname} object ({' / '.join(r + '.' for r in receivers)}) by the job code ({where})")
            elif verbose:
                print(f"ok   {key}")
    # settings (the app's and the engine's)
    for mname, model in (("Settings", config.Settings), ("EngineSettings", config.EngineSettings), ("AudioSettings", config.AudioSettings),
                         ("TrackStrip", config.TrackStrip)):   # D127: Settings › Audio and each role's strip
        for field in model.model_fields:
            key = f"{mname}.{field}"
            if key in ALLOW or field == "engine":
                continue
            checked += 1
            if not re.search(rf"(\.{field}\b|[\"']{field}[\"'])", every):   # an attribute, or getattr / a key
                problems.append(f"setting {key} is never read outside config.py")
            elif verbose:
                print(f"ok   {key}")
    # capabilities: every key the route returns is mapped or informational, and what it maps to is a real field
    src = (PKG / "capabilities.py").read_text(encoding="utf-8")
    body = src[src.index("def capabilities("):src.index("def _image_models(")]
    keys: set[str] = set()
    depth = 0
    for m in re.finditer(r'[{}]|"([a-z_0-9]+)":', body.split("return {", 1)[1]):   # the returned dict's own keys, not nested ones
        if m.group(0) == "{":
            depth += 1
        elif m.group(0) == "}":
            if depth == 0:
                break
            depth -= 1
        elif depth == 0:
            keys.add(m.group(1))
    for k in sorted(keys):
        checked += 1
        if k not in CAPABILITIES:
            problems.append(f"/capabilities key {k!r} is neither mapped to the fields it feeds nor marked informational (CAPABILITIES in this script)")
            continue
        for target in CAPABILITIES[k] or []:
            kind, ref = target.split(":", 1)
            if kind == "recipe":
                m, f = ref.split(".")
                if m not in models or f not in models[m].model_fields:
                    problems.append(f"/capabilities {k!r} maps to {ref}, which is not a recipe field")
            elif ref not in config.Settings.model_fields:
                problems.append(f"/capabilities {k!r} maps to settings {ref}, which is not a setting")
        if verbose:
            print(f"ok   /capabilities {k} → {CAPABILITIES[k] or 'informational'}")
    for p in problems:
        print("FAIL", p)
    print(f"settings_audit: {checked} fields and parameters, {len(problems)} problem(s); {len(ALLOW)} allowed with a reason")
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
