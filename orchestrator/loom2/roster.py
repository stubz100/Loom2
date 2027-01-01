"""Weights roster (04 §1b, D1, D30): the authored catalogue of every weight loom2 may use, resolved against the
ComfyUI-layout models root and the mounted trees, with health from the fetch ledger (`roster.index.json`).

Recipes reference `RosterEntry.id`; the compiler resolves an id to the `(folder, filename)` pair a loader node
takes. File identity is by basename inside a ComfyUI folder key, never a hand-typed path (E8 lesson).
"""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

Folder = Literal["diffusion_models", "text_encoders", "vae", "loras", "clip_vision", "upscale_models", "audio_encoders",
                 "controlnet", "checkpoints", "sam3", "background_removal", "embeddings", "geometry_estimation", "latent_upscale_models", "detection", "model_patches"]   # D206: LTX-2.5's latent ×2; D305: 2.1's control model
Health = Literal["present", "verified", "missing", "retired"]


QWEN21 = "qwen-research (for research or evaluation only, D305)"


class RosterEntry(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    id: str
    name: str                                  # basename as ComfyUI lists it inside `folder`
    folder: Folder
    family: str                                # flux2 | klein | wan22 | ltx23 | tools
    role: str                                  # transformer | text_encoder | vae | lora | upscaler | tool
    repo: str | None = None
    file: str | None = None                    # path inside the repo (fetch source)
    license: str = "unknown"
    variants: list[str] = Field(default_factory=lambda: ["full"])
    approx_gb: float | None = None
    retired: str | None = None                 # D30: struck by a spike; deleted from disk, re-fetchable
    note: str | None = None
    base: str | None = None                    # LT1 (18 §3b): a LoRA's base — the model base it fits (klein-9b, flux2, wan22 …); the family when absent
    preset: str | None = None                  # LT1: the mechanism that applies this LoRA (turbo | lightning | angles | stage | guide) — never a slot
    confirm: str | None = None                 # D193: the Settings flag the author sets before it is offered or run (H3: h3_licence_confirmed, D17 / D192)


# P18 (D84): weights loom2 never lists or suggests, by a name fragment, with the licence reason the Models suite shows.
IGNORED_UNLISTED: list[tuple[str, str]] = [
    ("hunyuan3d", "Hunyuan3D's licence excludes the EU (D17); loom2 makes props with Pixal3D (D79)"),
    ("hunyuan_3d", "Hunyuan3D's licence excludes the EU (D17); loom2 makes props with Pixal3D (D79)"),
]


def ignore_reason(name: str) -> str | None:
    low = name.lower()
    return next((why for frag, why in IGNORED_UNLISTED if frag in low), None)


# The catalogue. Order: family, then role. `open` variant = Apache/MIT only (D26).
ROSTER: list[RosterEntry] = [
    # ---- tools (M5 Edit AI: upscalers, segmentation) ----
    RosterEntry(id="birefnet", name="BiRefNet-general.safetensors", folder="background_removal", family="tools", role="tool",
                repo="ZhengPeng7/BiRefNet", file="model.safetensors", license="mit", variants=["full", "open"], approx_gb=0.89,
                note="subject matte for AI Select · Subject (core LoadBackgroundRemovalModel / RemoveBackground, 1024² input)"),
    # CA1b (D104): body keypoints for fitting a figure to its character's animation reference (E10's scorer, now a product path)
    RosterEntry(id="sdpose-wholebody", name="sdpose_wholebody_fp16.safetensors", folder="checkpoints", family="tools", role="tool",
                repo="Comfy-Org/SDPose", file="checkpoints/sdpose_wholebody_fp16.safetensors", license="mit", variants=["full", "open"], approx_gb=1.92,
                note="SDPose wholebody (core SDPoseKeypointExtractor): body, hands, feet and face keypoints of each boxed person"),
    RosterEntry(id="rtdetr-v4", name="rt_detr_v4-x-hgnet_fp16.safetensors", folder="diffusion_models", family="tools", role="tool",
                repo="Comfy-Org/SDPose", file="diffusion_models/rt_detr_v4-x-hgnet_fp16.safetensors", license="mit (Comfy-Org repack; RT-DETRv4 apache-2.0)",
                variants=["full", "open"], approx_gb=0.12, note="RT-DETR v4 person boxes for SDPose (core RTDETR_detect)"),
    RosterEntry(id="sam3", name="sam3.pt", folder="sam3", family="tools", role="tool",
                repo="facebook/sam3", file="sam3.pt", license="sam-license (gated)", variants=["full"], approx_gb=3.45,
                note="SAM 3 detector + its text encoder in one checkpoint; loads through CheckpointLoaderSimple (the sam3 folder is mounted as a checkpoints path)"),
    # T1 → D300 (2026-12-30): SAM 3D Body, a body from one picture (core nodes); both sizes read alike (9 of 12). SAM License of 2025-11-19, read that day: worldwide,
    #      free of charge, no earnings limit, the EEA contracts with Meta Ireland, no military use; its body model MHR is Apache 2.0.
    RosterEntry(id="sam3d-body-int8", name="sam_3d_body_dinov3_int8_convrot.safetensors", folder="detection", family="tools", role="tool",
                repo="Comfy-Org/sam-3d-body", file="detection/sam_3d_body_dinov3_int8_convrot.safetensors", license="sam-license (Meta)", variants=["full"], approx_gb=1.99,
                note="SAM 3D Body, 8 bit (core SAM3DBody_Loader): everybody in a picture as a whole skeleton; T1: about 1 s a picture, 10 s with loading"),
    RosterEntry(id="sam3d-body-bf16", name="sam_3d_body_dinov3_bf16.safetensors", folder="detection", family="tools", role="tool",
                repo="Comfy-Org/sam-3d-body", file="detection/sam_3d_body_dinov3_bf16.safetensors", license="sam-license (Meta)", variants=["full"], approx_gb=2.83,
                note="SAM 3D Body, 16 bit: as the 8-bit one in T1, larger and slower to load"),
    # E40 → D153 (2026-10-28): SeedVR2 3B, the "add real detail" upscaler (04 §4) on ComfyUI's core nodes; Comfy-Org's repack of ByteDance-Seed's, Apache-2.0.
    #      int8 convrot (the template's) kept over fp8 e4m3fn (equal on the sheet and the numbers; deleted, D30). The VAE is shared by every SeedVR2 size.
    RosterEntry(id="seedvr2-3b", name="seedvr2_3b_int8_convrot.safetensors", folder="diffusion_models", family="tools", role="upscaler",
                repo="Comfy-Org/SeedVR2", file="diffusion_models/seedvr2_3b_int8_convrot.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=3.22,
                note="SeedVR2 3B (UNETLoader + the core SeedVR2 nodes): one-step restoration at the resized size — hair, weave, skin drawn in; E40: ×2 of a 960×544 board 7–8 s, peak 8.7 GB"),
    RosterEntry(id="seedvr2-vae", name="seedvr2_ema_vae_fp16.safetensors", folder="vae", family="tools", role="vae",
                repo="Comfy-Org/SeedVR2", file="vae/seedvr2_ema_vae_fp16.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=0.47),
    RosterEntry(id="realesrgan-x2", name="RealESRGAN_x2.pth", folder="upscale_models", family="tools", role="upscaler",
                repo="ai-forever/Real-ESRGAN", file="RealESRGAN_x2.pth", license="bsd-3-clause", variants=["full", "open"], approx_gb=0.07,
                note="Real-ESRGAN 2× (spandrel loader); cheap detail-preserving upscale (10 §4)"),
    RosterEntry(id="realesrgan-x4", name="RealESRGAN_x4.pth", folder="upscale_models", family="tools", role="upscaler",
                repo="ai-forever/Real-ESRGAN", file="RealESRGAN_x4.pth", license="bsd-3-clause", variants=["full", "open"], approx_gb=0.07,
                note="Real-ESRGAN 4×"),
    # ---- FLUX.2 dev (Hero / Generate default, D21/D29) ----
    RosterEntry(id="flux2-dev-fp8mixed", name="flux2_dev_fp8mixed.safetensors", folder="diffusion_models", family="flux2", role="transformer",
                repo="Comfy-Org/flux2-dev", file="split_files/diffusion_models/flux2_dev_fp8mixed.safetensors", license="flux-nc", approx_gb=33.0),
    RosterEntry(id="mistral3-small-flux2-fp8", name="mistral_3_small_flux2_fp8.safetensors", folder="text_encoders", family="flux2", role="text_encoder",
                repo="Comfy-Org/flux2-dev", file="split_files/text_encoders/mistral_3_small_flux2_fp8.safetensors", license="apache-2.0 (Mistral)", approx_gb=16.8),
    RosterEntry(id="flux2-vae", name="flux2-vae.safetensors", folder="vae", family="flux2", role="vae",
                repo="Comfy-Org/flux2-dev", file="split_files/vae/flux2-vae.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=0.31),
    RosterEntry(id="flux2-small-decoder", name="flux2-small-decoder.safetensors", folder="vae", family="flux2", role="vae",
                license="apache-2.0", variants=["full", "open"], approx_gb=0.23, note="fast preview decoder"),
    RosterEntry(id="flux2-turbo-lora", name="Flux2TurboComfyv2.safetensors", folder="loras", family="flux2", role="lora",
                license="flux-nc", approx_gb=2.6, note="8-step Turbo LoRA for dev (E0: ≈ 40 s per 960×544)", base="flux2", preset="turbo"),
    # ---- FLUX.2 Klein (Edit workhorse, Iterate/Quality tiers, D6/D7) ----
    RosterEntry(id="klein-4b", name="flux-2-klein-4b.safetensors", folder="diffusion_models", family="klein", role="transformer",
                repo="Comfy-Org/flux2-klein-4B", file="split_files/diffusion_models/flux-2-klein-4b.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=7.2),
    RosterEntry(id="klein-base-4b", name="flux-2-klein-base-4b.safetensors", folder="diffusion_models", family="klein", role="transformer",
                repo="Comfy-Org/flux2-klein-4B", file="split_files/diffusion_models/flux-2-klein-base-4b.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=7.2),
    RosterEntry(id="qwen3-4b", name="qwen_3_4b.safetensors", folder="text_encoders", family="klein", role="text_encoder",
                repo="Comfy-Org/flux2-klein-4B", file="split_files/text_encoders/qwen_3_4b.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=7.5),
    # 2026-10-17 (ledger_verify): the 9B transformers live in BFL's gated repos (Comfy-Org/flux2-klein-9B holds only the encoder and VAE); the
    #   files on disk match those repos' LFS sha256, as the Lightning (a subfolder) and the angles LoRA (the repo's 镜头转换.safetensors, renamed) do
    RosterEntry(id="klein-9b", name="flux-2-klein-9b.safetensors", folder="diffusion_models", family="klein", role="transformer",
                repo="black-forest-labs/FLUX.2-klein-9B", file="flux-2-klein-9b.safetensors", license="flux-nc", approx_gb=16.9),
    RosterEntry(id="klein-base-9b", name="flux-2-klein-base-9b.safetensors", folder="diffusion_models", family="klein", role="transformer",
                repo="black-forest-labs/FLUX.2-klein-base-9B", file="flux-2-klein-base-9b.safetensors", license="flux-nc", approx_gb=16.9, note="refine path only (E8)"),
    RosterEntry(id="klein-9b-kv", name="flux-2-klein-9b-kv.safetensors", folder="diffusion_models", family="klein", role="transformer",
                repo="black-forest-labs/FLUX.2-klein-9b-kv", file="flux-2-klein-9b-kv.safetensors", license="flux-nc", approx_gb=16.9, note="multi-ref KV cache; unbenchmarked"),
    RosterEntry(id="qwen3-8b-fp8mixed", name="qwen_3_8b_fp8mixed.safetensors", folder="text_encoders", family="klein", role="text_encoder",
                repo="Comfy-Org/flux2-klein-9B", file="split_files/text_encoders/qwen_3_8b_fp8mixed.safetensors", license="apache-2.0", approx_gb=8.1,
                note="alternate 9B encoder since D31 (2026-10-07): with it the 9B transformer streams on a cold engine (tiled refine 1157 s vs 279 s)"),
    # Klein 9B text encoder (D31, 2026-10-07): the fp8 encoder (8.3 GB resident) and the fp8-cast 9B transformer (8.7 GB) do not fit 16 GB
    # together, so DynamicVRAM streams the sampler; unsloth's llama.cpp quantization of the same Qwen3-8B, loaded through ComfyUI-GGUF's
    # CLIPLoaderGGUF, keeps the pair resident. Q4_K_M is the default; Q4_K_S / Q3_K_M measured identical in speed and were deleted (D30).
    # 9B family only — the 4B models have a different hidden size.
    RosterEntry(id="qwen3-8b-q4km", name="Qwen3-8B-Q4_K_M.gguf", folder="text_encoders", family="klein", role="text_encoder",
                repo="unsloth/Qwen3-8B-GGUF", file="Qwen3-8B-Q4_K_M.gguf", license="apache-2.0", approx_gb=5.03,
                note="default Klein 9B encoder (D31): 6.8 GB resident, cold tiled refine 279 s instead of 1157 s; renders match fp8 by eye"),
    RosterEntry(id="qwen3-8b-q4ks", name="Qwen3-8B-Q4_K_S.gguf", folder="text_encoders", family="klein", role="text_encoder",
                repo="unsloth/Qwen3-8B-GGUF", file="Qwen3-8B-Q4_K_S.gguf", license="apache-2.0", approx_gb=4.80, retired="D31 2026-10-07: same speed as Q4_K_M, no reason to keep both"),
    RosterEntry(id="qwen3-8b-q3km", name="Qwen3-8B-Q3_K_M.gguf", folder="text_encoders", family="klein", role="text_encoder",
                repo="unsloth/Qwen3-8B-GGUF", file="Qwen3-8B-Q3_K_M.gguf", license="apache-2.0", approx_gb=4.12, retired="D31 2026-10-07: same speed as Q4_K_M, a little looser on pose"),
    # ---- Wan 2.2 I2V-A14B (primary i2v, D8) ----
    RosterEntry(id="wan22-i2v-high-q5", name="Wan2.2-I2V-A14B-HighNoise-Q5_K_M.gguf", folder="diffusion_models", family="wan22", role="transformer",
                repo="QuantStack/Wan2.2-I2V-A14B-GGUF", file="HighNoise/Wan2.2-I2V-A14B-HighNoise-Q5_K_M.gguf", license="apache-2.0", variants=["full", "open"], approx_gb=10.1, retired="E4c 2026-10-05: fp8 scaled experts are 1.8× faster at sampling (D30)"),
    RosterEntry(id="wan22-i2v-low-q5", name="Wan2.2-I2V-A14B-LowNoise-Q5_K_M.gguf", folder="diffusion_models", family="wan22", role="transformer",
                repo="QuantStack/Wan2.2-I2V-A14B-GGUF", file="LowNoise/Wan2.2-I2V-A14B-LowNoise-Q5_K_M.gguf", license="apache-2.0", variants=["full", "open"], approx_gb=10.1, retired="E4c 2026-10-05: fp8 scaled experts are 1.8× faster at sampling (D30)"),
    RosterEntry(id="wan22-i2v-high-fp8", name="wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=13.3, note="E4c 2026-10-05: 236 s per 81 f clip vs 322 s GGUF; D8 recipe"),
    RosterEntry(id="wan22-i2v-low-fp8", name="wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=13.3, note="E4c 2026-10-05: 236 s per 81 f clip vs 322 s GGUF; D8 recipe"),
    # ---- wave CN (D87, 19 §2): E18 lip-sync and E19 pose-driven shots — Apache-2.0 repacks, both variants ----
    RosterEntry(id="wan22-s2v-fp8", name="wan2.2_s2v_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_s2v_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=15.3, note="Wan2.2 S2V-14B: a reference image + audio → a talking clip (E18)"),
    RosterEntry(id="wav2vec2-large-english", name="wav2vec2_large_english_fp16.safetensors", folder="audio_encoders", family="wan22", role="audio_encoder",
                repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/audio_encoders/wav2vec2_large_english_fp16.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=0.6, note="the S2V audio encoder (core AudioEncoderLoader)"),
    RosterEntry(id="wan22-animate-fp8", name="Wan2_2-Animate-14B_fp8_e4m3fn_scaled_KJ.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Kijai/WanVideo_comfy_fp8_scaled", file="Wan22Animate/Wan2_2-Animate-14B_fp8_e4m3fn_scaled_KJ.safetensors", license="apache-2.0 (Kijai repack)",
                variants=["full", "open"], approx_gb=17.1, note="Wan2.2 Animate-14B: a reference image + a pose video → the character performing it (E19, Move)"),
    RosterEntry(id="clip-vision-h", name="clip_vision_h.safetensors", folder="clip_vision", family="wan22", role="clip_vision",
                repo="Comfy-Org/Wan_2.1_ComfyUI_repackaged", file="split_files/clip_vision/clip_vision_h.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=1.2, note="the CLIP vision Animate conditions the reference on"),
    RosterEntry(id="lightx2v-i2v-4step", name="lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors", folder="loras", family="wan22", role="lora",
                repo="Kijai/WanVideo_comfy", file="Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors", license="apache-2.0 (lightx2v; Kijai repack)",
                variants=["full", "open"], approx_gb=0.7, base="wan22", preset="lightning", note="the 4-step distillation LoRA the Animate template samples with"),
    RosterEntry(id="umt5-xxl-fp8", name="umt5_xxl_fp8_e4m3fn_scaled.safetensors", folder="text_encoders", family="wan22", role="text_encoder",
                repo="Comfy-Org/Wan_2.1_ComfyUI_repackaged", file="split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=6.3),
    RosterEntry(id="wan21-vae", name="wan_2.1_vae.safetensors", folder="vae", family="wan22", role="vae",
                repo="Comfy-Org/Wan_2.1_ComfyUI_repackaged", file="split_files/vae/wan_2.1_vae.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=0.24),
    RosterEntry(id="wan22-lightning-high", name="Wan2.2-I2V-A14B-Lightning-4steps-high.safetensors", folder="loras", family="wan22", role="lora",
                repo="lightx2v/Wan2.2-Lightning", file="Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/high_noise_model.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=1.1,
                base="wan22", preset="lightning"),
    RosterEntry(id="wan22-lightning-low", name="Wan2.2-I2V-A14B-Lightning-4steps-low.safetensors", folder="loras", family="wan22", role="lora",
                repo="lightx2v/Wan2.2-Lightning", file="Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/low_noise_model.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=1.1,
                base="wan22", preset="lightning"),
    # E41 → D156 (2026-10-28): Wan 2.2 Fun-Camera (Alibaba PAI, Apache-2.0; Comfy-Org's fp8-scaled experts) — the camera model: the I2V graph with the core's
    #      camera nodes when a move is set. Two experts like the I2V model; the I2V Lightning LoRAs, the text encoder and the VAE are shared.
    RosterEntry(id="wan22-fun-camera-high-fp8", name="wan2.2_fun_camera_high_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_fun_camera_high_noise_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=15.3, note="Wan 2.2 Fun-Camera high-noise expert: the camera moves as told (E41: pan, zoom, static read off the frames)"),
    RosterEntry(id="wan22-fun-camera-low-fp8", name="wan2.2_fun_camera_low_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_fun_camera_low_noise_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=15.3, note="Wan 2.2 Fun-Camera low-noise expert"),
    # ---- S3b (D315): Wan 2.2 Fun-Control — a clip that follows a drawing of the clay (E68c, trial (c) of S0) ----
    RosterEntry(id="wan22-fun-control-high-fp8", name="wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=14.3, note="Wan 2.2 Fun-Control high-noise expert: follows a drawing of the clay, its poses or its depth"),
    RosterEntry(id="wan22-fun-control-low-fp8", name="wan2.2_fun_control_low_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_control_low_noise_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=14.3, note="Wan 2.2 Fun-Control low-noise expert"),
    # ---- LTX-2.3 distilled (secondary i2v, D9, fp8 only after E5b) ----
    RosterEntry(id="ltx23-distilled-fp8", name="ltx-2.3-22b-distilled-1.1_transformer_only_fp8_scaled.safetensors", folder="diffusion_models", family="ltx23", role="transformer",
                repo="Kijai/LTX2.3_comfy", file="diffusion_models/ltx-2.3-22b-distilled-1.1_transformer_only_fp8_scaled.safetensors", license="ltx-2.x community", approx_gb=23.5),
    RosterEntry(id="gemma3-12b-fp8", name="gemma_3_12B_it_fp8_scaled.safetensors", folder="text_encoders", family="ltx23", role="text_encoder",
                repo="Comfy-Org/ltx-2", file="split_files/text_encoders/gemma_3_12B_it_fp8_scaled.safetensors", license="gemma", approx_gb=12.3),
    RosterEntry(id="ltx23-text-projection", name="ltx-2.3_text_projection_bf16.safetensors", folder="text_encoders", family="ltx23", role="text_encoder",
                repo="Kijai/LTX2.3_comfy", file="text_encoders/ltx-2.3_text_projection_bf16.safetensors", license="ltx-2.x community", approx_gb=2.2),
    RosterEntry(id="ltx23-video-vae", name="ltx-2.3_video_vae_bf16.safetensors", folder="vae", family="ltx23", role="vae",
                repo="Kijai/LTX2.3_comfy", file="vae/LTX23_video_vae_bf16.safetensors", license="ltx-2.x community", approx_gb=1.35),
    RosterEntry(id="ltx23-audio-vae", name="ltx-2.3_audio_vae_bf16.safetensors", folder="vae", family="ltx23", role="vae",
                repo="Kijai/LTX2.3_comfy", file="vae/LTX23_audio_vae_bf16.safetensors", license="ltx-2.x community", approx_gb=0.34, note="core 0.38 needs it on LTXVEmptyLatentAudio"),
    RosterEntry(id="ltx23-upscaler-x2", name="ltx-2.3-spatial-upscaler-x2-1.1.safetensors", folder="upscale_models", family="ltx23", role="upscaler",
                repo="Lightricks/LTX-2.3", file="ltx-2.3-spatial-upscaler-x2-1.1.safetensors", license="ltx-2.x community", approx_gb=0.93),
    # ---- Wan 2.2 Fun VACE A14B for Post's Repair (D207, PO4a; E68f): the two experts in fp8 (Comfy-Org's repack), on Wan 2.2 T2V's 4-step
    #      Lightning pair (Fun VACE is built on T2V — the I2V pair does not fit it). Apache-2.0 ----
    RosterEntry(id="wan22-fun-vace-high-fp8", name="wan2.2_fun_vace_high_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_vace_high_noise_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=16.5, note="E68f: a still area painted out of a take (199 s / 81 f at 832×480, 7.8 GB), the rest within 3.6 levels"),
    RosterEntry(id="wan22-fun-vace-low-fp8", name="wan2.2_fun_vace_low_noise_14B_fp8_scaled.safetensors", folder="diffusion_models", family="wan22", role="transformer",
                repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_vace_low_noise_14B_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=16.5, note="Wan 2.2 Fun VACE low-noise expert"),
    RosterEntry(id="wan22-t2v-lightning-high", name="wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors", folder="loras", family="wan22", role="lora",
                repo="Comfy-Org/Wan-2.2", file="split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=1.2, base="wan22-t2v", preset="lightning"),
    RosterEntry(id="wan22-t2v-lightning-low", name="wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors", folder="loras", family="wan22", role="lora",
                repo="Comfy-Org/Wan-2.2", file="split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=1.2, base="wan22-t2v", preset="lightning"),
    # ---- LTX-2.5 distilled for Post's Detail (D206, PO3; E68e, E68h, E70): DFR's detail stage on the draft — the bf16 transformer streamed
    #      by Dynamic VRAM, the Gemma-4 12B encoder with its projection, the video and audio VAEs, the latent ×2 spatial upscaler and the pixel
    #      IC-LoRA at 0.5. Gated repositories: the author's access (E68e). The community licence as LTX-2.3's: `full` only ----
    RosterEntry(id="ltx25-distilled-bf16", name="ltx-2.5-22b-distilled-transformer-bf16.safetensors", folder="diffusion_models", family="ltx25", role="transformer",
                repo="Lightricks/LTX-2.5", file="diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors", license="ltx-2.x community", approx_gb=40.1,
                note="E70: the detail stage on a draft — 53–116 s, under 10 GB (streamed)"),
    RosterEntry(id="gemma4-12b-ltx25", name="gemma4-12b-with-proj-ltx-2.5-bf16.safetensors", folder="text_encoders", family="ltx25", role="text_encoder",
                repo="Lightricks/LTX-2.5", file="text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors", license="ltx-2.x community", approx_gb=25.0,
                note="Gemma 4 terms with LTX-2.5's projection"),
    RosterEntry(id="ltx25-video-vae", name="ltx-2.5-video-vae-bf16.safetensors", folder="vae", family="ltx25", role="vae",
                repo="Lightricks/LTX-2.5", file="vae/ltx-2.5-video-vae-bf16.safetensors", license="ltx-2.x community", approx_gb=1.4),
    RosterEntry(id="ltx25-audio-vae", name="ltx-2.5-audio-vae-bf16.safetensors", folder="vae", family="ltx25", role="vae",
                repo="Lightricks/LTX-2.5", file="vae/ltx-2.5-audio-vae-bf16.safetensors", license="ltx-2.x community", approx_gb=0.35,
                note="the joint latent's audio half (left silent by Detail)"),
    RosterEntry(id="ltx25-spatial-up-x2", name="ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors", folder="latent_upscale_models", family="ltx25", role="upscaler",
                repo="Lightricks/LTX-2.5", file="latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors", license="ltx-2.x community", approx_gb=0.95),
    RosterEntry(id="ltx25-ic-lora-pixel", name="ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors", folder="loras", family="ltx25", role="lora",
                repo="Lightricks/LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler", file="ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors", license="ltx-2.x community",
                approx_gb=0.31, note="DFR's detailing IC-LoRA (E68h, E70): the draft at half size as its in-context reference", base="ltx25", preset="detail"),
    # ---- MiniMax H3 (D9, D192, D193): the hero clip — the pruned first + last frame transformer (FL2VA) in fp8 scaled, the H3 encoder
    #      (Qwen3-VL-32B) in bf16 streamed from RAM by Dynamic VRAM, the video and audio VAEs, the 8-step turbo LoRA (E64). The community
    #      licence excludes the EU; MiniMax answered the author that an individual without income from it needs no authorization (D192) —
    #      offered only while Settings' H3 confirmation is on ----
    RosterEntry(id="minimax-h3-fl2va-fp8", name="minimax_h3_fl2va_pruned_fp8_scaled.safetensors", folder="diffusion_models", family="minimax_h3", role="transformer",
                repo="Comfy-Org/MiniMax-H3", file="diffusion_models/minimax_h3_fl2va_pruned_fp8_scaled.safetensors", license="minimax-h3-community (D192)",
                approx_gb=20.96, confirm="h3_licence_confirmed", note="E64: 864×480 × 124 f @ 24 with sound in 138 s warm (8 turbo steps), VRAM peak 8.4–9.7 GB"),
    RosterEntry(id="minimax-h3-encoder-bf16", name="qwen3vl_32b_minimax_h3_bf16.safetensors", folder="text_encoders", family="minimax_h3", role="text_encoder",
                repo="Comfy-Org/MiniMax-H3", file="text_encoders/qwen3vl_32b_minimax_h3_bf16.safetensors", license="minimax-h3-community (D192)",
                approx_gb=51.5, confirm="h3_licence_confirmed", note="no fp8 is offered; the template's NVFP4 is CUDA's (D192)"),
    RosterEntry(id="minimax-h3-video-vae", name="minimax_h3_video_vae_fp16.safetensors", folder="vae", family="minimax_h3", role="vae",
                repo="Comfy-Org/MiniMax-H3", file="vae/minimax_h3_video_vae_fp16.safetensors", license="minimax-h3-community (D192)", approx_gb=5.21,
                confirm="h3_licence_confirmed"),
    RosterEntry(id="minimax-h3-audio-vae", name="minimax_h3_audio_vae_fp32.safetensors", folder="vae", family="minimax_h3", role="vae",
                repo="Comfy-Org/MiniMax-H3", file="vae/minimax_h3_audio_vae_fp32.safetensors", license="minimax-h3-community (D192)", approx_gb=0.6,
                confirm="h3_licence_confirmed", note="H3 makes the clip's sound with the picture (D193: kept as the clip's sound.flac)"),
    RosterEntry(id="minimax-h3-turbo-8step", name="minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors", folder="loras", family="minimax_h3", role="lora",
                repo="Comfy-Org/MiniMax-H3", file="loras/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors", license="minimax-h3-community (D192)",
                approx_gb=1.95, confirm="h3_licence_confirmed", base="minimax_h3", preset="turbo",
                note="E64: 8 steps with it look as 20 without (258.6 s) at Draft"),
    # D278 (KY7): H3's reference model and its turbo — a clip from up to nine pictures, no start picture (E68a, E91); the encoder and the VAEs are the ones above
    RosterEntry(id="minimax-h3-ref2va-fp8", name="minimax_h3_ref2va_pruned_fp8_scaled.safetensors", folder="diffusion_models", family="minimax_h3", role="transformer",
                repo="Comfy-Org/MiniMax-H3", file="diffusion_models/minimax_h3_ref2va_pruned_fp8_scaled.safetensors", license="minimax-h3-community (D192)",
                approx_gb=20.96, confirm="h3_licence_confirmed", note="E91: 864×480 × 124 f @ 24 with sound from two or three pictures in 95–96 s (4 turbo steps), VRAM peak 8.8–9.8 GB"),
    RosterEntry(id="minimax-h3-ref-turbo-4step", name="minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors", folder="loras", family="minimax_h3", role="lora",
                repo="Comfy-Org/MiniMax-H3", file="loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors", license="minimax-h3-community (D192)",
                approx_gb=1.95, confirm="h3_licence_confirmed", base="minimax_h3", preset="turbo", note="for the reference model alone"),
    # ---- Qwen-Image-Edit 2509 (P14 / D82): E12's angles method — the fp8 transformer, its Qwen2.5-VL encoder and VAE, lightx2v's Lightning
    #      and dx8152's Multiple-angles LoRA; all Apache-2.0, so `full` and `open` ----
    RosterEntry(id="qwen-edit-2509-fp8", name="qwen_image_edit_2509_fp8_e4m3fn.safetensors", folder="diffusion_models", family="qwen_image", role="transformer",
                repo="Comfy-Org/Qwen-Image-Edit_ComfyUI", file="split_files/diffusion_models/qwen_image_edit_2509_fp8_e4m3fn.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=20.4, note="E12 method A (D77): a new viewpoint with the Multiple-angles LoRA; 31.6 s warm, 27 s cold from F:"),
    RosterEntry(id="qwen25vl-7b-fp8", name="qwen_2.5_vl_7b_fp8_scaled.safetensors", folder="text_encoders", family="qwen_image", role="text_encoder",
                repo="Comfy-Org/Qwen-Image_ComfyUI", file="split_files/text_encoders/qwen_2.5_vl_7b_fp8_scaled.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=9.4),
    RosterEntry(id="qwen-image-vae", name="qwen_image_vae.safetensors", folder="vae", family="qwen_image", role="vae",
                repo="Comfy-Org/Qwen-Image_ComfyUI", file="split_files/vae/qwen_image_vae.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=0.25),
    RosterEntry(id="qwen-edit-2509-lightning-4", name="Qwen-Image-Edit-2509-Lightning-4steps-V1.0-bf16.safetensors", folder="loras", family="qwen_image", role="lora",
                repo="lightx2v/Qwen-Image-Lightning", file="Qwen-Image-Edit-2509/Qwen-Image-Edit-2509-Lightning-4steps-V1.0-bf16.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=0.85, base="qwen_image", preset="lightning"),
    RosterEntry(id="qwen-edit-2509-angles", name="Qwen-Edit-2509-Multiple-angles.safetensors", folder="loras", family="qwen_image", role="lora",
                repo="dx8152/Qwen-Edit-2509-Multiple-angles", file="镜头转换.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=0.24, note="camera instructions in Chinese (将镜头向左旋转45度 …); used with the Lightning LoRA", base="qwen_image", preset="angles"),
    # ---- Qwen-Image-Layered (D305 / D306, T7): the larger bf16 version; its encoder is 2509's `qwen25vl-7b-fp8`, its VAE writes RGBA ----
    RosterEntry(id="qwen-image-layered-bf16", name="qwen_image_layered_bf16.safetensors", folder="diffusion_models", family="qwen_image", role="transformer",
                repo="Comfy-Org/Qwen-Image-Layered_ComfyUI", file="split_files/diffusion_models/qwen_image_layered_bf16.safetensors", license="apache-2.0",
                approx_gb=40.9, note="T7: a picture into 2-4 layers in 84-250 s, streamed from RAM; `full` only by choice (D306)"),
    RosterEntry(id="qwen-image-layered-vae", name="qwen_image_layered_vae.safetensors", folder="vae", family="qwen_image", role="vae",
                repo="Comfy-Org/Qwen-Image-Layered_ComfyUI", file="split_files/vae/qwen_image_layered_vae.safetensors", license="apache-2.0", approx_gb=0.25),
    # ---- Image → mesh props (P18, D79 / D84): ComfyUI's Pixal3D template — Pixal3D int8, the two TRELLIS.2 VAEs, MoGe (MIT) and DINOv3 ----
    RosterEntry(id="pixal3d-int8", name="pixal3d_int8_convrot.safetensors", folder="diffusion_models", family="pixal3d", role="transformer",
                repo="Comfy-Org/Pixal3D", file="diffusion_models/pixal3d_int8_convrot.safetensors", license="mit", variants=["full"], approx_gb=5.6,
                note="E14 (D79): props from a cut-out, IoU 0.90–0.99, 46–50k triangles, warm 243 s / cold 361 s at 1024; full only while DINOv3 is (D17)"),
    RosterEntry(id="pixal3d-sides-int8", name="pixal3d_multiview_int8_convrot.safetensors", folder="diffusion_models", family="pixal3d", role="transformer",
                repo="Comfy-Org/Pixal3D", file="diffusion_models/pixal3d_multiview_int8_convrot.safetensors", license="mit", variants=["full"], approx_gb=5.6,
                note="E-W2 (D282): props from two to four pictures of their sides, 401-441 s / 702-785 s; full only while DINOv3 is (D17)"),
    RosterEntry(id="trellis2-shape-vae", name="trellis_2_shape_vae_bf16.safetensors", folder="vae", family="pixal3d", role="vae",
                repo="Comfy-Org/Pixal3D", file="vae/trellis_2_shape_vae_bf16.safetensors", license="mit", variants=["full", "open"], approx_gb=1.1),
    RosterEntry(id="trellis2-texture-vae", name="trellis_2_texture_vae_bf16.safetensors", folder="vae", family="pixal3d", role="vae",
                repo="Comfy-Org/Pixal3D", file="vae/trellis_2_texture_vae_bf16.safetensors", license="mit", variants=["full", "open"], approx_gb=0.95),
    RosterEntry(id="dinov3-l", name="dino_v3_L_naf_fp32.safetensors", folder="clip_vision", family="pixal3d", role="text_encoder",
                repo="Comfy-Org/Pixal3D", file="clip_vision/dino_v3_L_naf_fp32.safetensors", license="dinov3 (Meta custom)", variants=["full"], approx_gb=1.2,
                note="the image encoder of Pixal3D and TRELLIS.2; its licence keeps P18 full-only until reviewed (D17 / D26)"),
    RosterEntry(id="moge2-vitl", name="moge_2_vitl_normal_fp16.safetensors", folder="geometry_estimation", family="pixal3d", role="tool",
                repo="Comfy-Org/MoGe", file="geometry_estimation/moge_2_vitl_normal_fp16.safetensors", license="mit", variants=["full", "open"], approx_gb=0.66,
                note="the field of view the template estimates for Pixal3D's conditioning"),
    # ---- Stage → clip (P13 ST4, D76): LTX-2.3's IC-LoRA Union — the depth (or pose) sequence as the guide at frame 0 ----
    RosterEntry(id="ltx23-ic-lora-union", name="ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors", folder="loras", family="ltx23", role="lora",
                repo="Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control", file="ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors", license="ltx-2.x community",
                approx_gb=0.65, note="E11 (D76): GetICLoRAParameters + LTXVAddGuide on the rendered depth sequence; 1.22× plain LTX, the pose followed 4/5", base="ltx23", preset="guide"),
    # ---- Stage → image (P13 ST3, D78): E10's exact-pose method — RefControl's pose LoRA for Klein base 9B (apache-2.0) ----
    RosterEntry(id="refcontrol-v2-poses", name="refcontrol_v2_poses.safetensors", folder="loras", family="klein", role="lora",
                repo="thedeoxen/refcontrol-FLUX.2-klein-9B-reference-pose-lora", file="refcontrol_v2_poses.safetensors", license="apache-2.0",
                variants=["full"], approx_gb=0.17, note="E10 (D78): 'apply pose from image 1 with reference from image 2', strength 0.9 — PCK 0.86 at ≈ 74 s", base="klein-9b", preset="stage"),
    # ---- a place all round (D277, D279; E-W1): the 360° LoRA for Klein 9B and its base — full only, as its base is ----
    RosterEntry(id="klein-360-panorama", name="flux-2-klein-9b-360-panorama-lora.safetensors", folder="loras", family="klein", role="lora",
                repo="crafiq/flux-2-klein-9b-360-panorama-lora", file="flux-2-klein-9b-360-panorama-lora.safetensors", license="apache-2.0",
                variants=["full"], approx_gb=0.33, note="E-W1 (2026-12-26): a 2:1 picture that closes on itself, from words in 4 steps or round a kept photograph in 20", base="klein-9b", preset="panorama"),
    # ---- Qwen-Image-2.1 (D305, T6): words to picture with up to ten basis pictures, edits by words. Its licence is "for research or evaluation
    #      purposes only": `full` alone, and to be asked again before an alpha (proto05/15 §1) ----
    RosterEntry(id="qwen-image-21-bf16", name="qwen_image_2.1_bf16.safetensors", folder="diffusion_models", family="qwen21", role="transformer",
                repo="Comfy-Org/Qwen-Image-2.1", file="diffusion_models/qwen_image_2.1_bf16.safetensors", license=QWEN21, approx_gb=14.23),
    RosterEntry(id="qwen3vl-8b-int8", name="qwen3vl_8b_int8_convrot.safetensors", folder="text_encoders", family="qwen21", role="text_encoder",
                repo="Comfy-Org/Qwen-Image-2.1", file="text_encoders/qwen3vl_8b_int8_convrot.safetensors", license="apache-2.0 (Qwen3-VL-8B)", approx_gb=9.35),
    RosterEntry(id="qwen-image-21-vae", name="qwen_image_2.1_vae_bf16.safetensors", folder="vae", family="qwen21", role="vae",
                repo="Comfy-Org/Qwen-Image-2.1", file="vae/qwen_image_2.1_vae_bf16.safetensors", license=QWEN21, approx_gb=0.68, note="writes RGBA"),
    RosterEntry(id="qwen-image-21-turbo", name="qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors", folder="loras", family="qwen21", role="lora",
                repo="Comfy-Org/Qwen-Image-2.1", file="loras/qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors", license=QWEN21, approx_gb=0.91,
                note="8 steps at CFG 1", base="qwen21", preset="turbo"),
    RosterEntry(id="qwen-image-21-control", name="qwen_image_2.1_fun_controlnet_union_bf16.safetensors", folder="model_patches", family="qwen21", role="control",
                repo="Comfy-Org/Qwen-Image-2.1", file="model_patches/qwen_image_2.1_fun_controlnet_union_bf16.safetensors", license=QWEN21, approx_gb=7.55,
                note="holds what stands around a marked part, or a clay's depth, pose or lines"),
    RosterEntry(id="qwen-image-21-angles", name="qwen_image_2.1_multiple_angles_v2.safetensors", folder="loras", family="qwen21", role="lora",
                repo="akhaliq/Qwen-Image-2.1-Multiple-Angles-LoRA", file="checkpoints_v2/angles_v2_full_qwen21_multiple_angles_v2_qwen21_multiple_angles_v2_000001500.safetensors",
                license="apache-2.0 (a LoRA for Qwen-Image-2.1, itself for research or evaluation only)", approx_gb=0.32,
                note="<mva> right side view, eye-level shot — 12 directions round, 4 heights, close-up", base="qwen21", preset="angles"),
    # ---- wave CR (D89, .docs/creative_image/04 §3): creative t2i / i2i. Krea 2's VAE is `qwen-image-vae` and Z-Image's encoder `qwen3-4b`
    #      (the same files, sha256-checked 2026-10-15); the FLUX.1 ae serves Z-Image and Chroma. Krea 2's licence: commercial use under
    #      USD 1 M revenue, content filters are the deployer's duty — the author's, recorded here (no filter in loom2, D89) ----
    RosterEntry(id="krea2-turbo-fp8", name="krea2_turbo_fp8_scaled.safetensors", folder="diffusion_models", family="krea2", role="transformer",
                repo="Comfy-Org/Krea-2", file="diffusion_models/krea2_turbo_fp8_scaled.safetensors", approx_gb=13.14,
                license="krea-2-community (commercial use under USD 1 M revenue; content filters are the deployer's duty — the author's, D89)"),
    RosterEntry(id="krea2-raw-fp8", name="krea2_raw_fp8_scaled.safetensors", folder="diffusion_models", family="krea2", role="transformer",
                repo="Comfy-Org/Krea-2", file="diffusion_models/krea2_raw_fp8_scaled.safetensors", approx_gb=13.14,
                license="krea-2-community (commercial use under USD 1 M revenue; content filters are the deployer's duty — the author's, D89)"),
    RosterEntry(id="qwen3vl-4b-fp8", name="qwen3vl_4b_fp8_scaled.safetensors", folder="text_encoders", family="krea2", role="text_encoder",
                repo="Comfy-Org/Krea-2", file="text_encoders/qwen3vl_4b_fp8_scaled.safetensors", license="apache-2.0 (Qwen3-VL-4B)", variants=["full", "open"], approx_gb=5.24),
    *[RosterEntry(id=f"krea2-lora-{s.replace('_', '-')}", name=f"krea2_{s}.safetensors", folder="loras", family="krea2", role="lora",
                  repo="Comfy-Org/Krea-2", file=f"loras/krea2_{s}.safetensors", license="krea-2-community", approx_gb=0.47, note=f"Krea's {label} style LoRA (strength 0.8–1.0)")
      for s, label in (("darkbrush", "dark brush"), ("dotmatrix", "dot-matrix"), ("kidsdrawing", "kid's drawing"), ("neondrip", "neon drip"),
                       ("rainywindow", "rainy window"), ("retroanime", "retro anime"), ("softwatercolor", "soft watercolour"), ("sunsetblur", "sunset blur"),
                       ("vintagetarot", "vintage tarot"))],
    RosterEntry(id="krea2-style-reference", name="krea2_style_reference.safetensors", folder="loras", family="krea2", role="lora",
                repo="Comfy-Org/Krea-2", file="loras/krea2_style_reference.safetensors", license="krea-2-community", approx_gb=0.46, preset="style_reference",
                note="Krea 2's style reference (1–2 style images through TextEncodeQwenImageEditPlus); wired in CR+, not a slot"),
    RosterEntry(id="zimage-bf16", name="z_image_bf16.safetensors", folder="diffusion_models", family="zimage", role="transformer",
                repo="Comfy-Org/z_image", file="split_files/diffusion_models/z_image_bf16.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=12.31,
                note="Z-Image base (Tongyi-MAI): the undistilled checkpoint — real CFG, negatives, high seed diversity"),
    RosterEntry(id="flux1-ae", name="ae.safetensors", folder="vae", family="zimage", role="vae",
                repo="Comfy-Org/z_image_turbo", file="split_files/vae/ae.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=0.34,
                note="the FLUX.1 VAE (16 channels) — Z-Image and Chroma1-HD"),
    RosterEntry(id="chroma1-hd-fp8mixed", name="Chroma1-HD-fp8mixed.safetensors", folder="diffusion_models", family="chroma", role="transformer",
                repo="Comfy-Org/Chroma1-HD_repackaged", file="split_files/diffusion_models/Chroma1-HD-fp8mixed.safetensors", license="apache-2.0",
                variants=["full", "open"], approx_gb=9.19, note="Chroma1-HD (lodestones): FLUX.1-schnell retrained on artistic and niche styles; uncensored"),
    RosterEntry(id="t5xxl-fp8-scaled", name="t5xxl_fp8_e4m3fn_scaled.safetensors", folder="text_encoders", family="chroma", role="text_encoder",
                repo="comfyanonymous/flux_text_encoders", file="t5xxl_fp8_e4m3fn_scaled.safetensors", license="apache-2.0 (T5)", variants=["full", "open"], approx_gb=5.16),
    RosterEntry(id="sd35-large-fp8", name="sd3.5_large_fp8_scaled.safetensors", folder="checkpoints", family="sd3", role="transformer",
                repo="Comfy-Org/stable-diffusion-3.5-fp8", file="sd3.5_large_fp8_scaled.safetensors", approx_gb=14.93,
                license="stabilityai-ai-community (commercial use under USD 1 M revenue; accepted by the author, D89)",
                note="SD 3.5 Large with CLIP-L, CLIP-G and T5 fp8 in one checkpoint (CheckpointLoaderSimple); Refine only"),
    # ---- D91 sample models: small t2i models for the style samples and the preset swatches (also in Generate) ----
    RosterEntry(id="lumina-image-2", name="lumina_2.safetensors", folder="checkpoints", family="lumina2", role="transformer",
                repo="Comfy-Org/Lumina_Image_2.0_Repackaged", file="all_in_one/lumina_2.safetensors", license="apache-2.0", variants=["full", "open"], approx_gb=10.62,
                note="Lumina Image 2.0 (Alpha-VLLM, 2.6B) with its Gemma 2B encoder and the FLUX.1 VAE in one checkpoint (CheckpointLoaderSimple)"),
    RosterEntry(id="sd35-medium-fp8", name="sd3.5_medium_incl_clips_t5xxlfp8scaled.safetensors", folder="checkpoints", family="sd3", role="transformer",
                repo="Comfy-Org/stable-diffusion-3.5-fp8", file="sd3.5_medium_incl_clips_t5xxlfp8scaled.safetensors", approx_gb=11.64,
                license="stabilityai-ai-community (commercial use under USD 1 M revenue; accepted by the author, D89 / D91)",
                note="SD 3.5 Medium (2.5B) with CLIP-L, CLIP-G and T5 fp8 in one checkpoint (CheckpointLoaderSimple)"),
    # ---- retired by spikes (D30: deleted, re-fetchable) ----
    RosterEntry(id="flux1-fill-dev", name="flux1-fill-dev.safetensors", folder="diffusion_models", family="flux1", role="transformer",
                repo="black-forest-labs/FLUX.1-Fill-dev", file="flux1-fill-dev.safetensors", license="flux-nc (gated)", approx_gb=22.2, retired="E8 2026-10-05"),
    RosterEntry(id="ltx23-distilled-q4", name="ltx-2.3-22b-distilled-1.1-Q4_K_M.gguf", folder="diffusion_models", family="ltx23", role="transformer",
                repo="unsloth/LTX-2.3-GGUF", file="distilled-1.1/ltx-2.3-22b-distilled-1.1-Q4_K_M.gguf", license="ltx-2.x community", approx_gb=13.2, retired="E5b 2026-10-05: 68–81 s/it vs 4.7 fp8"),
    RosterEntry(id="flux2-dev-q4", name="flux2-dev-Q4_K_M.gguf", folder="diffusion_models", family="flux2", role="transformer",
                repo="unsloth/FLUX.2-dev-GGUF", file="flux2-dev-Q4_K_M.gguf", license="flux-nc", approx_gb=18.6, retired="E0: 11× slower than fp8mixed"),
]

ROSTER_BY_ID: dict[str, RosterEntry] = {e.id: e for e in ROSTER}
assert len(ROSTER_BY_ID) == len(ROSTER), "duplicate roster ids"


def _check_confirms() -> None:
    """Review K85: a roster `confirm` names a boolean Settings field — a misspelt one hid its model for good, silently."""
    from .config import Settings
    for e in ROSTER:
        f = Settings.model_fields.get(e.confirm or "") if e.confirm else None
        assert not e.confirm or (f is not None and f.annotation is bool), f"roster {e.id}: confirm {e.confirm!r} is not a Settings flag"


_check_confirms()


class ResolvedModel(BaseModel):
    entry: RosterEntry
    path: str | None
    health: Health
    size: int | None = None
    sha256: str | None = None
    source_tree: str | None = None            # which root the file was found in


class Roster:
    """Scans the models root (and the mounted trees) for roster files; merges sha256 from the fetch ledger."""

    def __init__(self, models_root: Path, mounted: list[Path] | None = None, variant: str = "full") -> None:
        self.models_root = Path(models_root)
        self.mounted = [Path(m) for m in (mounted or [])]
        self.variant = variant
        self._found: dict[tuple[str, str], tuple[Path, Path]] = {}
        self.trained: dict[str, dict] = {}          # LT2 (18 §3a): the open project's trained LoRAs — id → {name (the loader's), base, label, trigger, steps, size}; loras.publish fills it
        self._ledger: dict[str, dict] = {}
        self.scanned_at: float | None = None

    def scan(self) -> "Roster":
        found: dict[tuple[str, str], tuple[Path, Path]] = {}
        for root in [self.models_root, *self.mounted]:
            if not root.is_dir():
                continue
            for folder_dir in root.iterdir():
                if not folder_dir.is_dir() or folder_dir.name.startswith(("_", ".")):
                    continue
                for p in folder_dir.rglob("*"):
                    if p.is_file() and p.suffix.lower() in (".safetensors", ".gguf", ".pt", ".pth", ".onnx", ".ckpt"):
                        found.setdefault((folder_dir.name, p.name), (p, root))
        ledger_path = self.models_root / "roster.index.json"
        ledger: dict[str, dict] = {}
        if ledger_path.is_file():
            try:
                for f in json.loads(ledger_path.read_text(encoding="utf-8")).get("files", []):
                    ledger[Path(f["path"]).name] = f
            except (OSError, ValueError):
                pass
        self._found, self._ledger = found, ledger      # D37: swapped whole, so a reader on the event loop never sees half a scan
        self.scanned_at = time.time()
        return self

    def resolve(self, model_id: str) -> ResolvedModel:
        entry = ROSTER_BY_ID.get(model_id)
        if entry is None:
            raise KeyError(f"unknown roster id: {model_id}")
        hit = self._found.get((entry.folder, entry.name))
        if entry.retired and hit is None:
            return ResolvedModel(entry=entry, path=None, health="retired")
        if hit is None:
            return ResolvedModel(entry=entry, path=None, health="missing")
        path, root = hit
        led = self._ledger.get(entry.name)
        size = path.stat().st_size
        return ResolvedModel(entry=entry, path=str(path), size=size, sha256=(led or {}).get("sha256"),
                             health="verified" if led and led.get("sha256") and led.get("size") == size else "present",
                             source_tree=str(root))

    def require(self, model_id: str) -> tuple[str, str]:
        """(folder, filename) for a loader node; raises if the file is not on disk."""
        r = self.resolve(model_id)
        if r.path is None:
            raise FileNotFoundError(f"weight '{model_id}' ({r.entry.name}) is {r.health}")
        return r.entry.folder, r.entry.name

    def listing(self, include_retired: bool = False, settings: object | None = None) -> list[dict]:
        from .config import licence_given                                  # D290: given until the alpha
        out = []
        for e in ROSTER:
            if e.retired and not include_retired:
                continue
            if self.variant == "open" and "open" not in e.variants:
                continue
            if settings is not None and not licence_given(settings, e.confirm):
                continue                                                # D193 / K: H3's files wait for Settings' confirmation, like its card
            r = self.resolve(e.id)
            out.append({**e.model_dump(), "path": r.path, "health": r.health, "size": r.size, "sha256": r.sha256, "source_tree": r.source_tree})
        return out

    def lora_files(self) -> list[dict]:
        """LT1 (18 §3b): files under the loras folders (the models root and the mounted trees, subfolders included) no roster entry claims —
        `rel` is the loader's name relative to the folder (with "/"), the slots' `file:<rel>` id. The engine's cache of trained LoRAs
        (`loras/projects/…`, LT2) is left out: the project's registry lists those."""
        claimed = {e.name for e in ROSTER if e.folder == "loras"}
        out = []
        for (folder, name), (path, root) in sorted(self._found.items()):
            if folder != "loras" or name in claimed or ignore_reason(name) or path.suffix.lower() != ".safetensors":
                continue
            rel = path.relative_to(root / folder).as_posix()
            if rel.startswith("projects/"):
                continue
            out.append({"rel": rel, "name": name, "path": str(path), "size": path.stat().st_size, "root": str(root)})
        return out

    def unlisted_files(self) -> list[dict]:
        """Files on disk no roster entry claims — surfaced in the Models suite as 'unknown'; the ignore list's files are left out (ignored_files)."""
        claimed = {(e.folder, e.name) for e in ROSTER}
        return [{"folder": k[0], "name": k[1], "path": str(v[0]), "size": v[0].stat().st_size}
                for k, v in sorted(self._found.items()) if k not in claimed and not ignore_reason(k[1])
                and not (k[0] == "loras" and v[0].relative_to(v[1] / "loras").as_posix().startswith("projects/"))]   # LT2's cache is the registry's

    def ignored_files(self) -> list[dict]:
        """P18 (D84): files on disk loom2 will never suggest, with the reason (Hunyuan3D: its licence excludes the EU, D17)."""
        claimed = {(e.folder, e.name) for e in ROSTER}
        return [{"folder": k[0], "name": k[1], "path": str(v[0]), "size": v[0].stat().st_size, "reason": ignore_reason(k[1]) or ""}
                for k, v in sorted(self._found.items()) if k not in claimed and ignore_reason(k[1])]
