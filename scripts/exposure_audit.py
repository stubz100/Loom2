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
    "TakeApart": ["suites/edit/aiRecipes.ts", "suites/edit/aiPanelStore.ts"],   # D306
    "I2V": ["suites/animate/animateStore.ts", "suites/stage/stageStore.ts", "ui2/clay/refPictures.ts", "studio/steps.ts"],   # the panel; the stage clip (its guide); KY7: Clip from references' node; S3b: a shot's steps
    "Reangle": ["suites/generate/generateStore.ts"],
    "StageShot": ["suites/stage/stageStore.ts"],
    "ImageToMesh": ["suites/story/MeshRunForm.tsx", "suites/story/storyStore.ts", "ui2/bin/MeshSheet.tsx"],   # RS9: the Bin's Make a 3D prop
    "FrameSides": ["suites/story/PropSides.tsx", "suites/story/sidesStore.ts"],                                 # D282: World › a prop › Clay › Four sides
    "ImageToSet": ["suites/story/SetRunForms.tsx", "suites/stage/stageStore.ts", "suites/story/setBuilder.ts"],   # RS2b: the fit's form
    "Panorama": ["suites/story/PlaceRound.tsx"],                                  # D279: World › a place › Clay › All round
    "Render": ["suites/story/episode/sequenceStore.ts", "suites/story/episode/SequencePanel.tsx"],
    "TTS": ["suites/story/storyStore.ts", "suites/story/VoicesBlock.tsx"],
    "CompRender": ["suites/animate/RenderSettingsBlock.tsx", "suites/animate/FinalSuite.tsx"],
    "LayerPass": ["suites/animate/compositionStore.ts", "suites/animate/FinalEditor.tsx"],
    "MatteSequence": ["suites/stage/finalShot.ts", "suites/stage/FinalPanel.tsx"],   # RS6g: the layer's matte fields
    "EnhanceWords": ["frame/enhanceWords.ts"],                                    # D201: the words field's Enhance words button
    "FilmClip": ["ui2/bin/filmClip.ts"],                                    # D287: an imported film as a clip
    "CountPeople": ["studio/counts.ts", "studio/CountForm.tsx"],                 # 2f (D295): Count the people…, and after each new picture
    "ReadPeople": ["studio/ReadWay.tsx", "studio/readPeople.ts"],                # 3b (D300): Read from the picture
    "ModelJoints": ["studio/SkeletonView.tsx", "studio/skeletonStore.ts"],       # S3 (D316): Cast › Clay › Skeleton, How they are read
    "FramesOpen": ["ui2/frames/framesStore.ts"],
    "FramesWords": ["ui2/frames/framesStore.ts"],                                 # FB5: a laid line's words placed for the lip-sync lane                                  # FB0 (D222): the Frames bench opens the stack at a layer
    "Keypoints": ["suites/stage/FitRunForm.tsx", "suites/stage/benchState.ts"],   # D232: the body fit's run form; D234: Read the hands closer (crop_px)
    "AssembleFinal": [],
    "TrainLora": [],
}

# K1 (D210, proto03 11): what a job acts on (STRUCTURAL) and what is not the author's to set (ALLOW, with the reason) are declared once, in
# loom2.params; this audit reads them from there.
from loom2.params import ALLOW, STRUCTURAL, declare, model_name, recipe_models  # noqa: E402

# K1's ratchet: setting fields whose declaration (a label and help on the recipe's field) is not written yet. It may only go down; K1 closes
# at 0. Lower it when a wave declares more.
UNDECLARED_MAX = 0                                   # K1 closed 2026-11-30: every setting is declared — a new one is declared with it

OWED: dict[str, str] = {
    # K1e (2026-11-30): empty — Edit's AI tab shows its twelve through their declarations, the Keypoints four are allowed (params.ALLOW).
    # The list only shrinks: a new hidden field is given a form, a reason or a wave.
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
    # A13 the Bin's Make a 3D prop — struck by RS9: its run form (ui2/bin/MeshSheet.tsx: the model, the resolution, the faces, the seed, the
    #     cost) before it queues; kept for the session (a Bin picture has no version)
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
    undeclared = [f"{model_name(k)}.{x.key}" for k in recipe_models() for x in declare(k) if x.role == "setting" and not x.declared]
    settings = sum(1 for k in recipe_models() for x in declare(k) if x.role == "setting")
    if len(undeclared) > UNDECLARED_MAX:
        problems.append(f"{len(undeclared)} setting fields undeclared, more than the ratchet's {UNDECLARED_MAX} — declare the new field (params.p)")
    for key in (*OWED, *ALLOW):
        if key not in seen:
            problems.append(f"{key}: listed but no such recipe field — remove it from the list")
    if verbose or problems:
        for line in problems:
            print("  " + line)
    print(f"exposure_audit: {shown} shown, {structural} structural, {allowed} allowed with a reason, {len(owed)} owed, {len(problems)} problem(s); "
          f"{len(ROUTES_OWED)} server-built jobs owed a run form; K1: {settings - len(undeclared)} of {settings} settings declared "
          f"(ratchet {UNDECLARED_MAX}{' — lower it to ' + str(len(undeclared)) if len(undeclared) < UNDECLARED_MAX else ''})")
    if verbose:
        for line in owed:
            print("  owed: " + line)
        for line in ROUTES_OWED:
            print("  route: " + line)
        for line in undeclared:
            print("  undeclared: " + line)
    return 1 if problems else 0


if __name__ == "__main__":
    raise SystemExit(main())
