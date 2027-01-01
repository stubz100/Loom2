"""Reduce a captured ComfyUI `/object_info` to the node classes loom2's graph builders use, for offline contract
tests (06 §9). Re-run after an engine pin bump:

  engine/.venv/Scripts/python.exe scripts/make_object_info_fixture.py \
      [--capture engine/spikes/out/object_info_v0.39.0.json] [--out orchestrator/tests/fixtures/object_info.json]

The capture is produced by GET /object_info (+ /system_stats) on the running engine; the fixture keeps the
engine version and only the listed classes, so it stays small enough to commit.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

CLASSES = [
    # loaders
    "UNETLoader", "UnetLoaderGGUF", "CLIPLoader", "CLIPLoaderGGUF", "DualCLIPLoader", "VAELoader", "LoraLoaderModelOnly", "LoraLoader", "LoadImage", "LoadImageMask",
    # FLUX.2 / Klein
    "CLIPTextEncode", "FluxGuidance", "ConditioningZeroOut", "EmptyFlux2LatentImage", "KSampler", "KSamplerAdvanced", "VAEDecode", "VAEEncode",
    "SaveImage", "PreviewImage", "ReferenceLatent", "InpaintModelConditioning", "DifferentialDiffusion", "ImageCompositeMasked", "EmptyImage",
    "ImagePadForOutpaint", "ImageScale", "ImageCrop", "Flux2Scheduler", "BasicGuider", "RandomNoise", "KSamplerSelect", "SamplerCustomAdvanced",
    "ModelSamplingFlux", "ModelSamplingSD3", "VAEDecodeTiled", "CFGGuider",
    # M5 slice 2: AI Select and the tiled refine
    # CA1b (D104): body keypoints
    "RTDETR_detect", "SDPoseKeypointExtractor", "PreviewAny",
    # D201: LTX's prompt enhancer (run on its own plain-path engine, loom2/enhance.py)
    "TextGenerateLTX2Prompt",
    "CheckpointLoaderSimple", "SAM3_Detect", "CreateBoundingBoxes", "LoadBackgroundRemovalModel", "RemoveBackground", "MaskToImage", "ImageToMask",
    "SolidMask", "FeatherMask", "GrowMask", "InvertMask", "ThresholdMask", "PrimitiveString",
    # D111 (PS5c): a character layer's carried frames, batched for continue_motion (deprecated in 0.39, as E23a used it)
    "ImageBatch",
    # LanPaint (custom node, pinned)
    "LanPaint_ImageEncode", "LanPaint_ImageDecode", "LanPaint_SamplerCustomAdvanced", "LanPaint_KSampler",
    # Wan 2.2
    "WanImageToVideo", "WanFirstLastFrameToVideo", "CreateVideo", "SaveVideo",
    # LTX-2.3
    "LTXVImgToVideo", "LTXVAddGuide", "LTXVConditioning", "LTXVScheduler", "LTXVEmptyLatentAudio", "LTXVConcatAVLatent", "LTXVSeparateAVLatent",
    "GetICLoRAParameters", "LoadVideo", "GetVideoComponents",                                         # ST4 (D76): the IC-LoRA guide
    # P18 (D84): the Pixal3D template's branch (engine/pixal3d_graph.json) and the thumbnail view
    "CLIPVisionLoader", "LoadMoGeModel", "MoGeInference", "MoGeGeometryToFOV", "Pixal3DConditioning", "EmptyTrellis2LatentStructure", "VaeDecodeStructureTrellis2",
    "Trellis2ShapeStage", "Trellis2UpsampleStage", "Trellis2TextureStage", "VaeDecodeShapeTrellis", "VaeDecodeTextureTrellis", "RemeshMesh", "DecimateMesh",
    "MeshSmoothNormals", "UnwrapMesh", "BakeTextureFromVoxel", "BakeAmbientOcclusion", "BakeNormalMapFromMesh", "ApplyTextureToMesh", "MeshToFile3D",
    "Save3DAdvanced", "RenderMesh", "CFGOverride", "RescaleCFG", "ImageCropToMask", "PrimitiveInt", "GetMeshInfo",
    "LTXVCropGuides", "LTXVPreprocess",
    # upscale / tools
    "UpscaleModelLoader", "ImageUpscaleWithModel",
    # P14 (D82): Qwen-Image-Edit 2509 + the angles LoRA
    "TextEncodeQwenImageEditPlus", "ModelSamplingAuraFlow", "CFGNorm", "ImageScaleToTotalPixels",
    # wave CN (D87): Animate (CN4) and the lip-sync nodes (CN3) — merged from a v0.39.0 capture 2026-10-15
    "WanAnimateToVideo", "CLIPVisionEncode", "TrimVideoLatent", "AudioEncoderLoader", "AudioEncoderEncode", "WanSoundImageToVideo", "LoadAudio",
    "LTXVAudioVAEEncode",
    # wave CR (D89): the creative families' T2I / I2I graphs (Krea 2, Z-Image, Chroma; SD 3.5 through CheckpointLoaderSimple)
    "EmptyLatentImage", "EmptySD3LatentImage", "T5TokenizerOptions",
    # SC3 (D120): a picture set — MoGe's point map to a relief, its render, the GLB; the sigma split and the alpha join of the later graphs
    # (in the fixture by hand since 2026-10-22; listed here at the v0.43.1 bump, 2026-10-28, so a re-capture keeps them)
    "MoGePointMapToMesh", "MoGeRender", "SaveGLB", "SplitSigmasDenoise", "JoinImageWithAlpha",
    # D153 (E40): SeedVR2 — the Upscale tool's "add real detail" model on the core nodes
    "ImageScaleBy", "VAEEncodeTiled", "SeedVR2Preprocess", "SeedVR2Conditioning", "SeedVR2PostProcessing",
    # D156 (E41): Wan 2.2 Fun-Camera — the camera move on the I2V graph
    "WanCameraEmbedding", "WanCameraImageToVideo",
    # D193 (E64): MiniMax H3 — the core's own image-to-video node, the scheduler, the sound's decode and its save (merged from a v0.39.0
    # capture 2026-11-05, engine/spikes/out/object_info_v0.39.0_h3.json)
    "MiniMaxH3ImageToVideo", "BasicScheduler", "VAEDecodeAudio", "SaveAudio",
    # merged into the fixture by hand since 2026-10-28 (PO3 Detail on LTX-2.5, PO4 Repair on VACE, D208 SDPose draw), listed at the v0.47.3 bump (D219)
    "ImageFromBatch", "LTXVAddLatentGuide", "LTXVImgToVideoInplace", "LTXVLatentUpsampler", "LatentUpscaleModelLoader", "ManualSigmas", "RepeatImageBatch",
    "SDPoseDrawKeypoints", "WanVaceToVideo",
    # D279: a place all round — the depth of a panorama, the band or the ground round a photograph painted (merged from the v0.39.0 capture 2026-12-27)
    "MoGePanoramaInference", "SetLatentNoiseMask",
    # D282: a prop's model from its sides (merged from the v0.39.0 capture 2026-12-27)
    "Pixal3DMultiViewConditioning",
    # D278 (KY6): H3 in From keys — a picture held at its frame (merged from the v0.39.0 capture 2026-12-28)
    "MiniMaxH3AddGuide",
    # D278 (KY7): a clip from reference pictures (merged from the v0.39.0 capture 2026-12-28)
    "MiniMaxH3ReferenceToVideo",
    # D300 (proto05 wave 3): the people of a picture read as bodies (merged from the v0.39.0 capture 2026-12-30)
    "SAM3DBody_Loader", "SAM3DBody_Predict", "BuildPoseFile",
    # D305 / D306: Qwen-Image-Layered, and Qwen-Image-2.1 with its control model (merged from the v0.39.0 capture 2026-12-31)
    "EmptyQwenImageLayeredLatentImage", "LatentCut", "LatentCutToBatch", "TextEncodeQwenImage21", "QwenImage21Cache", "ModelPatchLoader", "ZImageFunControlnet", "SplitImageWithAlpha", "ImageInvert",
    # D315 (proto05 S3b): Wan 2.2 Fun Control follows a drawing of the clay (merged from the v0.39.0 capture 2027-01-01)
    "Wan22FunControlToVideo",
]


def _members(spec: object) -> list | None:
    """An enum input's members — the old form (`[[...], {...}]`) or the COMBO form (`["COMBO", {"options": [...]}]`); None for any other input."""
    if isinstance(spec, list) and spec and isinstance(spec[0], list):
        return spec[0]
    if isinstance(spec, list) and len(spec) > 1 and spec[0] == "COMBO" and isinstance(spec[1], dict) and isinstance(spec[1].get("options"), list):
        return spec[1]["options"]
    return None


def keep_enums(reduced: dict, old: dict) -> int:
    """D219: the members a previous fixture's enum inputs had (the files the tests name — `image.png`, a model's file) kept beside the
    capture's (the files on this machine at capture time): a list is the engine's view of a folder, not the node's contract."""
    kept = 0
    for cls, c in reduced.items():
        oc = old.get(cls)
        if not oc:
            continue
        for grp in ("required", "optional"):
            for k, spec in (c.get("input", {}).get(grp) or {}).items():
                mine, theirs = _members(spec), _members((oc.get("input", {}).get(grp) or {}).get(k))
                if mine is None or theirs is None:
                    continue
                add = [x for x in theirs if x not in mine]
                mine.extend(add)
                kept += len(add)
    return kept


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--capture", default="engine/spikes/out/object_info_v0.39.0.json")
    ap.add_argument("--out", default="orchestrator/tests/fixtures/object_info.json")
    ap.add_argument("--keep-enums-from", default=None, help="a previous fixture whose enum members (the files tests name) are kept beside the capture's")
    a = ap.parse_args()
    cap = json.loads(Path(a.capture).read_text(encoding="utf-8"))
    info = cap["object_info"]
    missing = [c for c in CLASSES if c not in info]
    reduced = {c: info[c] for c in CLASSES if c in info}
    # enum inputs list the files present at capture time; keep them (tests resolve names by basename against them)
    if a.keep_enums_from:
        print(f"kept {keep_enums(reduced, json.loads(Path(a.keep_enums_from).read_text(encoding='utf-8'))['object_info'])} enum member(s) from {a.keep_enums_from}")
    out = {"system": cap.get("system"), "classes": sorted(reduced), "missing_at_capture": missing, "object_info": reduced}
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(out, indent=1, ensure_ascii=False), encoding="utf-8")
    print(f"fixture: {len(reduced)} classes, {Path(a.out).stat().st_size/1024:.0f} KiB -> {a.out}; missing at capture: {missing}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
