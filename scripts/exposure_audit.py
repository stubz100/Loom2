"""RS2 (D197 G2, proto02 01 §9.1): every generation shows its parameters — the audit.

D60's settings audit checks that a recipe field reaches the code that runs; this one checks the other end: that the author can set it.
A static scan (no engine, no network). Every field of every recipe (`recipes.AnyRecipe`) must be one of:

- **shown** — the frontend module that builds the recipe from a form names the field (SURFACE: the recipe → that module; a field is
  counted when the module contains its name as a word). A coarse test on purpose: it finds a field no form sends, not a field sent fixed;
- **structural** — what the job acts on or a seam between jobs, not a setting (STRUCTURAL, by name);
- **allowed** — not the author's to set, with the reason (ALLOW);
- **owed** — hidden today, with the wave of proto02 03 that shows it (OWED). Owed fields are listed and counted, and do not fail the
  audit: the list is the ratchet — it may only shrink, and RS9 closes at zero.

A field in none of them fails (exit 1): a new recipe field must be given a form, a reason or a wave. Jobs the server builds with fixed
values (a character layer's performance, the plate's paths, the crowd's loop, the turn test — proto02 05 §A) set recipe fields that *are*
shown elsewhere, so the scan cannot see them; they are listed in ROUTES_OWED and printed, to be struck as their run forms land.

    orchestrator/.venv/Scripts/python.exe scripts/exposure_audit.py [-v]
"""
from __future__ import annotations

import re
import sys
import typing
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FE = ROOT / "frontend" / "src"
sys.path.insert(0, str(ROOT / "orchestrator"))

from loom2 import recipes  # noqa: E402

# the module that builds each recipe from what the author set
SURFACE: dict[str, list[str]] = {
    "T2I": ["suites/generate/generateStore.ts"],
    "I2I": ["suites/edit/aiRecipes.ts", "suites/edit/aiPanelStore.ts"],
    "Inpaint": ["suites/edit/aiRecipes.ts", "suites/edit/aiPanelStore.ts"],
    "Upscale": ["suites/edit/aiRecipes.ts", "suites/edit/aiPanelStore.ts"],
    "Segment": ["suites/edit/aiRecipes.ts", "suites/edit/aiPanelStore.ts", "suites/edit/EditSuite.tsx"],
    "Instruct": ["suites/edit/aiRecipes.ts", "suites/edit/aiPanelStore.ts"],
    "I2V": ["suites/animate/animateStore.ts", "suites/stage/stageStore.ts"],          # the panel; the stage clip (its guide)
    "Reangle": ["suites/generate/generateStore.ts"],
    "StageShot": ["suites/stage/stageStore.ts"],
    "ImageToMesh": ["suites/story/MeshRunForm.tsx", "suites/story/storyStore.ts"],
    "ImageToSet": ["suites/story/SetRunForms.tsx", "suites/stage/stageStore.ts", "suites/story/setBuilder.ts"],   # RS2b: the fit's form
    "Render": ["suites/story/episode/sequenceStore.ts", "suites/story/episode/SequencePanel.tsx"],
    "TTS": ["suites/story/storyStore.ts", "suites/story/VoicesBlock.tsx"],
    "CompRender": ["suites/animate/RenderSettingsBlock.tsx", "suites/animate/FinalSuite.tsx"],
    "LayerPass": ["suites/animate/compositionStore.ts", "suites/animate/FinalEditor.tsx"],
    "MatteSequence": ["suites/stage/finalShot.ts", "suites/stage/FinalPanel.tsx"],   # RS6g: the layer's matte fields
    "EnhanceWords": ["frame/enhanceWords.ts"],                                    # D201: the words field's Enhance words button
    "Keypoints": [],
    "AssembleFinal": [],
    "TrainLora": [],
}

# what a job acts on, or a seam between jobs — not a setting
STRUCTURAL = {
    "kind", "document_id", "layer_id", "asset_id", "stage_id", "camera_id", "final_id", "clip_id", "timeline_id", "group_id", "profile_id", "version",
    "replace_set_id", "start_asset", "end_asset", "image_blob", "mask_blob", "passes", "items", "mentions", "points", "box", "source", "as_layer", "op",
    "prompt_json", "chain", "frame", "empty", "extend_from", "audio", "bind_refs", "auto_lora", "outpaint", "settings", "voice_id", "step", "scope", "conform",
}

ALLOW: dict[str, str] = {
    "EnhanceWords.model_id": "D201 — the video model's spec names its enhancer (recipes.enhancer); the result is shown in the words field before anything runs",
    "EnhanceWords.max_tokens": "D201 — a safety cap; the node stops on its own (E68h: 160–280 words came back)",
    "MatteSequence.mode": "RS6g — the build's (SAM 3 by text under full; BiRefNet's subject matte under open, SAM 3's licence gated)",
    "TTS.speed": "RS4b — each line's own pace (FlowLine.speed, the Lines track's editor) sets it; the job is grouped by voice and pace",
    "LayerPass.model_id": "RS6f — one model per pass, picked by the route (Clean up: Wan 2.2's low-noise expert; Creative: LTX-2.3 with its depth IC-LoRA; Face / Lip-sync: Wan Animate); the Passes form says which",
    "LayerPass.seeds": "RS6f — the Passes form's `seed` (one run, one seed; none: the layer's) — the route's PassBody.seed sets it",
    "LayerPass.prompt_text": "RS6f — the Passes form's `words` (PassBody.words; blank: the pass's own sentence, shown as the field's placeholder)",
    "T2I.style_text": "the Look's words, stamped by the server from style_id at submit (D85) — the author picks the style",
    "ImageToSet.model_id": "one model reads a picture's depth (MoGe-2): the fit's form shows its tile from /capabilities.set; nothing to pick",
    "T2I.size_policy": "how a size off the model's grid is snapped — the panel shows the snapped size (T8), the policy is the server's",
    "I2V.size_policy": "as T2I's",
    "Segment.seeds": "segmentation is deterministic — the field exists for the queue's batch seam",
    "Segment.loras": "no LoRA applies to a segmenter — the queue's shared seam",
    "Upscale.seeds": "one result per upscale — the queue's batch seam (the refine pass's seed is the document's)",
    "Upscale.loras": "the queue's shared seam; the refine pass takes the panel's LoRAs through I2I",
    "Render.seeds": "a render has no seed — the queue's batch seam",
    "AssembleFinal.seeds": "an assembly has no seed — the queue's batch seam",
    "CompRender.seeds": "a render has no seed — the queue's batch seam",
    "MatteSequence.seeds": "a matte has no seed — the queue's batch seam",
    "TTS.seeds": "a voiced line has no seed today — the queue's batch seam",
    "TTS.tier": "the voice's own tier (draft / cloning), set when the voice is made (VoicesBlock)",
    "TTS.language": "the voice's own language, set when the voice is made",
    **{f"TrainLora.{f}": "LoRA training was taken out (D157); its recipe is removed with its leftovers in RS8 (proto02 Q21)"
       for f in ("model_id", "steps", "rank", "resolution", "lr", "seed", "trigger", "name", "setting", "seeds")},
}

OWED: dict[str, str] = {
    "Keypoints.model_id": "RS9 — the body fit's form, or allowed as a measurement",
    "Keypoints.boxes": "RS9 — as above",
    "Keypoints.inset": "RS9 — as above",
    "Keypoints.matte": "RS9 — as above",
    "I2I.steps": "RS9 — Edit's AI tab",
    "I2I.loras": "RS9 — Edit's AI tab (Make has the slots)",
    "I2I.te_device": "RS9 — Edit's AI tab (Make has it)",
    "Inpaint.loras": "RS9 — Edit's AI tab",
    "Inpaint.te_device": "RS9 — Edit's AI tab",
    "Upscale.steps": "RS9 — Edit's Upscale (the refine pass)",
    "Upscale.te_device": "RS9 — Edit's Upscale",
    "Segment.max_size": "RS9 — Edit's Select",
    "Inpaint.max_pixels": "RS9 — Edit's AI tab",
    "Instruct.max_pixels": "RS9 — Edit's AI tab",
    "Segment.threshold": "RS9 — Edit's Select",
    "Segment.refine_iterations": "RS9 — Edit's Select",
}

# jobs the server builds with fixed values (proto02 05 §A) — printed, struck as their run forms land
ROUTES_OWED: list[str] = [
    # A31 a character layer's performance — struck by RS6d: its form (preset, pose strength, view, words, seed); the window (D163) and the
    #     77-frame batches (E23a) are structural
    # A28 / A29 the plate along the path and its keyframe Fills — struck by RS6h: the depth's and the anchors' hold, the sentences, a Fill's growth,
    #     edge and sentence in the plate's form (kept on the plate); LTX's preset is the guide's measured Draft (D130)
    # A34 / A35 the face pass and lip-sync — struck by RS6f: the model said, the words and the seed in the Passes form; the 512 crop and the
    #     head-size band (E45) are structural, the strength unused (the head is rendered whole)
    # A38 the stage clip — struck by RS6g: its preset, the guide's strength and the seed in the clip's form (kept on the shot); the model is the method's one
    "A13 the Bin's Make a 3D prop… (Pixal3D at the recipe's defaults; the forms are World's, the Bin's import has no version) — RS9",
]


def main() -> int:
    verbose = "-v" in sys.argv
    texts: dict[str, str] = {}

    def has(model: str, field: str) -> bool:
        for rel in SURFACE.get(model, []):
            if rel not in texts:
                p = FE / rel
                if not p.is_file():
                    print(f"exposure_audit: SURFACE names a missing file: {rel}")
                    texts[rel] = ""
                else:
                    texts[rel] = p.read_text(encoding="utf-8")
            if re.search(rf"\b{re.escape(field)}\b", texts[rel]):
                return True
        return False

    shown = structural = allowed = 0
    owed: list[str] = []
    problems: list[str] = []
    seen: set[str] = set()
    for m in typing.get_args(recipes.AnyRecipe):
        if m.__name__ not in SURFACE:
            problems.append(f"{m.__name__}: a recipe with no SURFACE entry — name the module that builds it from a form")
            continue
        for f in m.model_fields:
            key = f"{m.__name__}.{f}"
            seen.add(key)
            if key in OWED:
                owed.append(f"{key} — {OWED[key]}")
                if has(m.__name__, f) and verbose:
                    print(f"  note: {key} is owed but its surface names it — strike it if a form sets it now")
            elif key in ALLOW:
                allowed += 1
            elif f in STRUCTURAL:
                structural += 1
            elif has(m.__name__, f):
                shown += 1
            else:
                problems.append(f"{key}: no form sends it — give it a control, a reason (ALLOW) or a wave (OWED)")
    for key in (*OWED, *ALLOW):
        if key not in seen:
            problems.append(f"{key}: listed but no such recipe field — remove it from the list")
    if verbose or problems:
        for line in problems:
            print("  " + line)
    print(f"exposure_audit: {shown} shown, {structural} structural, {allowed} allowed with a reason, {len(owed)} owed, {len(problems)} problem(s); "
          f"{len(ROUTES_OWED)} server-built jobs owed a run form")
    if verbose:
        for line in owed:
            print("  owed: " + line)
        for line in ROUTES_OWED:
            print("  route: " + line)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
