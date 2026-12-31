"""Fetch loom2 weights into the ComfyUI-layout models root with sha256 recorded (seed of the roster tool, 04 §1b).

Run (engine venv has huggingface_hub):
  engine/.venv/Scripts/python.exe scripts/fetch_weights.py [--only e8|e4|e5|klein4b] [--root F:/loom2-models]

Each entry: repo, file in repo, destination folder (ComfyUI key), optional rename, licence, spike. Files are
downloaded with hf_hub_download(local_dir=<tmp>) (resumable), hashed, moved into place, and appended to
<root>/roster.index.json. Existing destinations with the right size are skipped. Gated repos use the
HF token already stored in HF_HOME (F:/HF_HOME/token).

Stall watchdog (D91 follow-up: the SD 3.5 Medium transfer sat at 8.25 GB for ~4 min with the connection open): each download runs in
a child process; when nothing in the run's staging folder has grown for --stall-s seconds (default 120) the child is stopped and the
download started again — hf_hub_download resumes from its `.incomplete` file — up to --stall-retries times, each one logged.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Callable

MANIFEST = [
    # ---- T6 (D305, .docs/proto05/15): Qwen-Image-2.1, one 7B model for making and editing, with its fast LoRA, its control model and three camera / story LoRAs.
    #      Qwen Research licence, read 2026-12-31: "for research or evaluation purposes only", no country excluded, silent on the pictures made with it.
    dict(spike="t6", repo="Comfy-Org/Qwen-Image-2.1", file="vae/qwen_image_2.1_vae_bf16.safetensors", dest="vae", license="qwen-research (non-commercial; full only)"),
    dict(spike="t6", repo="Comfy-Org/Qwen-Image-2.1", file="text_encoders/qwen3vl_8b_int8_convrot.safetensors", dest="text_encoders", license="apache-2.0 (Qwen3-VL-8B, Comfy-Org repack)"),
    dict(spike="t6", repo="Comfy-Org/Qwen-Image-2.1", file="diffusion_models/qwen_image_2.1_bf16.safetensors", dest="diffusion_models", license="qwen-research (non-commercial; full only)"),
    dict(spike="t6", repo="Comfy-Org/Qwen-Image-2.1", file="loras/qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors", dest="loras", license="qwen-research (non-commercial; full only)"),
    dict(spike="t6", repo="Comfy-Org/Qwen-Image-2.1", file="model_patches/qwen_image_2.1_fun_controlnet_union_bf16.safetensors", dest="model_patches", license="qwen-research (non-commercial; full only)"),
    dict(spike="t6", repo="akhaliq/Qwen-Image-2.1-Multiple-Angles-LoRA", file="checkpoints_v2/angles_v2_full_qwen21_multiple_angles_v2_qwen21_multiple_angles_v2_000001500.safetensors",
         dest="loras", rename="qwen_image_2.1_multiple_angles_v2.safetensors", license="apache-2.0 (a LoRA for Qwen-Image-2.1, itself non-commercial)"),
    dict(spike="t6", repo="lilylilith/QI_2.1_AnyAngle", file="QI2.1_AnyAngle.safetensors", dest="loras", rename="qwen_image_2.1_any_angle.safetensors", license="apache-2.0 (a LoRA for Qwen-Image-2.1, itself non-commercial)"),
    dict(spike="t6", repo="akhaliq/Qwen-Image-2.1-Next-Scene-LoRA", file="next_scene_step2500.safetensors", dest="loras", rename="qwen_image_2.1_next_scene.safetensors", license="apache-2.0 (a LoRA for Qwen-Image-2.1, itself non-commercial)"),
    # ---- T7 (D305): Qwen-Image-Layered in its larger version; its encoder, Qwen2.5-VL 7B, is here for the edit model. The smaller one (20.5 GB) only if this is too slow.
    dict(spike="t7", repo="Comfy-Org/Qwen-Image-Layered_ComfyUI", file="split_files/vae/qwen_image_layered_vae.safetensors", dest="vae", license="apache-2.0"),
    dict(spike="t7", repo="Comfy-Org/Qwen-Image-Layered_ComfyUI", file="split_files/diffusion_models/qwen_image_layered_bf16.safetensors", dest="diffusion_models", license="apache-2.0"),
    # ---- T1 (proto05 wave 3): the figures of a finished picture read into poses, by core ComfyUI's SAM 3D Body nodes. Both files are tried: one of
    #      them is reported not to work in a later ComfyUI (Comfy-Org/ComfyUI issue 16494). SAM License (2025-11-19): worldwide, no earnings limit, EEA users with Meta
    #      Ireland, as SAM 3 here; its body model MHR is Apache 2.0. Read 2026-12-30.
    dict(spike="t1", repo="Comfy-Org/sam-3d-body", file="detection/sam_3d_body_dinov3_bf16.safetensors", dest="detection", license="sam-license (Meta; full only)"),
    dict(spike="t1", repo="Comfy-Org/sam-3d-body", file="detection/sam_3d_body_dinov3_int8_convrot.safetensors", dest="detection", license="sam-license (Meta; full only)"),
    # ---- M5 Edit AI tools ----
    dict(spike="m5", repo="ai-forever/Real-ESRGAN", file="RealESRGAN_x2.pth", dest="upscale_models", license="bsd-3-clause"),
    dict(spike="m5", repo="ai-forever/Real-ESRGAN", file="RealESRGAN_x4.pth", dest="upscale_models", license="bsd-3-clause"),
    # ---- E14 image → mesh (D74): ComfyUI's Pixal3D + TRELLIS.2 template (core nodes); int8 first, bf16 only if int8 fails on ROCm (08 §7).
    #      DINOv3 ships in an MIT repo but its weights carry Meta's DINOv3 licence: `full` only until reviewed (D17 / D26). BiRefNet is already here.
    dict(spike="e14", repo="Comfy-Org/TRELLIS.2", file="diffusion_models/trellis_2_int8_convrot.safetensors", dest="diffusion_models", license="mit",
         retired="E14 2026-10-12: silhouette IoU 1/5 (one prop a crumpled shell) against Pixal3D's 5/5; the VAEs, DINOv3 and MoGe are shared and stay"),
    dict(spike="e14", repo="Comfy-Org/Pixal3D", file="diffusion_models/pixal3d_int8_convrot.safetensors", dest="diffusion_models", license="mit"),
    dict(spike="e14", repo="Comfy-Org/Pixal3D", file="vae/trellis_2_shape_vae_bf16.safetensors", dest="vae", license="mit"),
    dict(spike="e14", repo="Comfy-Org/Pixal3D", file="vae/trellis_2_texture_vae_bf16.safetensors", dest="vae", license="mit"),
    dict(spike="e14", repo="Comfy-Org/Pixal3D", file="clip_vision/dino_v3_L_naf_fp32.safetensors", dest="clip_vision", license="dinov3 (Meta custom; full only until reviewed)"),
    dict(spike="e14", repo="Comfy-Org/MoGe", file="geometry_estimation/moge_2_vitl_normal_fp16.safetensors", dest="geometry_estimation", license="mit"),
    # ---- E11 Stage → video (D74): LTX-2.3's IC-LoRA Union (canny + depth + pose) through core GetICLoRAParameters + LTXVAddGuide
    dict(spike="e11", repo="Lightricks/LTX-2.3-22b-IC-LoRA-Union-Control", file="ltx-2.3-22b-ic-lora-union-control-ref0.5.safetensors", dest="loras",
         license="ltx-2.x community (as the LTX-2.3 weights, D9)"),
    # ---- E10 Stage → image (D74): method 2 — RefControl's pose LoRA for Klein base 9B; method 3 — Z-Image Turbo + Fun ControlNet Union 2.1
    #      lite (core ModelPatchLoader + ZImageFunControlnet). Z-Image's encoder is the Klein 4B Qwen3-4B file already here (same sha256) and its
    #      VAE the FLUX.1 ae in the mounted D: tree (same sha256), so neither is fetched again.
    dict(spike="e10", repo="thedeoxen/refcontrol-FLUX.2-klein-9B-reference-pose-lora", file="refcontrol_v2_poses.safetensors", dest="loras", license="apache-2.0"),
    dict(spike="e10", repo="Comfy-Org/z_image_turbo", file="split_files/diffusion_models/z_image_turbo_bf16.safetensors", dest="diffusion_models", license="apache-2.0",
         retired="E10 2026-10-12: method 3 lost — PCK 0.30 depth / 0.08 pose, the figure at the wrong scale, same blocking 6/10"),
    dict(spike="e10", repo="alibaba-pai/Z-Image-Turbo-Fun-Controlnet-Union-2.1", file="Z-Image-Turbo-Fun-Controlnet-Union-2.1-lite-2602-8steps.safetensors", dest="model_patches", license="apache-2.0",
         retired="E10 2026-10-12: with method 3"),
    # E10 scoring only (evaluation, never a product path): SDPose wholebody for keypoints, RT-DETR to box several people, DA3-BASE for depth
    dict(spike="e10", repo="Comfy-Org/SDPose", file="checkpoints/sdpose_wholebody_fp16.safetensors", dest="checkpoints", license="mit"),
    dict(spike="e10", repo="Comfy-Org/SDPose", file="diffusion_models/rt_detr_v4-x-hgnet_fp16.safetensors", dest="diffusion_models", license="mit (Comfy-Org repack; RT-DETRv4 apache-2.0)"),
    dict(spike="e10", repo="Comfy-Org/Depth-Anything-3", file="geometry_estimation/depth_anything_3_base.safetensors", dest="geometry_estimation", license="apache-2.0"),
    # ---- E12 angles, method B (D74): Qwen-Image-Edit 2511 as a Q4_K_M GGUF + fal's 96-pose angles LoRA + lightx2v's 4-step LoRA ----
    # E12 method D2 (2026-10-12, the author's web-search follow-up): fal-trained multi-angle LoRA for FLUX.2 dev — dev is `full` only (flux-nc)
    dict(spike="e12", repo="lovis93/Flux-2-Multi-Angles-LoRA-v2", file="flux-multi-angles-v2-72poses-comfy.safetensors", dest="loras",
         license="creativeml-openrail-m (LoRA; its base FLUX.2 dev is flux-nc, so full only)",
         retired="E12 2026-10-12: method D2 (dev + Turbo 8 steps) 105 s warm against the 60 s bar, rotations 4-5/10; identity 0.74 was good"),
    dict(spike="e12", repo="unsloth/Qwen-Image-Edit-2511-GGUF", file="qwen-image-edit-2511-Q4_K_M.gguf", dest="diffusion_models", license="apache-2.0",
         retired="E12 2026-10-12: method B warm 154 s against the 90 s kill rule (08 §7); identity 0.72 was the best, speed killed it"),
    dict(spike="e12", repo="fal/Qwen-Image-Edit-2511-Multiple-Angles-LoRA", file="qwen-image-edit-2511-multiple-angles-lora.safetensors", dest="loras", license="apache-2.0",
         retired="E12 2026-10-12: with method B"),
    dict(spike="e12", repo="lightx2v/Qwen-Image-Edit-2511-Lightning", file="Qwen-Image-Edit-2511-Lightning-4steps-V1.0-bf16.safetensors", dest="loras", license="apache-2.0",
         retired="E12 2026-10-12: with method B"),
    # ---- E8 inpaint bake-off (and M5 Klein tiers) ----
    dict(spike="e8", repo="Comfy-Org/flux2-klein-9B", file="split_files/text_encoders/qwen_3_8b_fp8mixed.safetensors",
         dest="text_encoders", license="flux-nc (TE: Qwen3 Apache-2.0 repack)"),
    dict(spike="e8", repo="black-forest-labs/FLUX.1-Fill-dev", file="flux1-fill-dev.safetensors",
         dest="diffusion_models", license="flux-nc (gated, official)", retired="E8 2026-10-05: weakest on 3 of 4 bench tasks"),
    # FLUX.1 ae, clip_l and t5xxl fp8 already exist in the mounted D:\comfyui tree (vae/flux1/ae.safetensors,
    # text_encoders/clip_l.safetensors, text_encoders/t5/t5xxl_fp8_e4m3fn_scaled.safetensors) — not re-fetched.
    # ---- E4 Wan 2.2 I2V-A14B ----
    dict(spike="e4", repo="QuantStack/Wan2.2-I2V-A14B-GGUF", file="HighNoise/Wan2.2-I2V-A14B-HighNoise-Q5_K_M.gguf",
         dest="diffusion_models", license="apache-2.0 (QuantStack GGUF)", retired="E4c 2026-10-05: fp8 scaled is 1.8x faster at sampling"),
    dict(spike="e4", repo="QuantStack/Wan2.2-I2V-A14B-GGUF", file="LowNoise/Wan2.2-I2V-A14B-LowNoise-Q5_K_M.gguf",
         dest="diffusion_models", license="apache-2.0 (QuantStack GGUF)", retired="E4c 2026-10-05: fp8 scaled is 1.8x faster at sampling"),
    dict(spike="e4", repo="Comfy-Org/Wan_2.1_ComfyUI_repackaged", file="split_files/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors",
         dest="text_encoders", license="apache-2.0"),
    dict(spike="e4", repo="Comfy-Org/Wan_2.1_ComfyUI_repackaged", file="split_files/vae/wan_2.1_vae.safetensors",
         dest="vae", license="apache-2.0"),
    dict(spike="e4", repo="lightx2v/Wan2.2-Lightning", file="Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/high_noise_model.safetensors",
         dest="loras", rename="Wan2.2-I2V-A14B-Lightning-4steps-high.safetensors", license="apache-2.0"),
    dict(spike="e4", repo="lightx2v/Wan2.2-Lightning", file="Wan2.2-I2V-A14B-4steps-lora-rank64-Seko-V1/low_noise_model.safetensors",
         dest="loras", rename="Wan2.2-I2V-A14B-Lightning-4steps-low.safetensors", license="apache-2.0"),
    # E4c (2026-10-05, performance-first policy D30): fp8-scaled experts to replace the GGUF Q5_K_M pair if faster
    dict(spike="e4", repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_i2v_high_noise_14B_fp8_scaled.safetensors",
         dest="diffusion_models", license="apache-2.0 (Comfy-Org repack)"),
    dict(spike="e4", repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_i2v_low_noise_14B_fp8_scaled.safetensors",
         dest="diffusion_models", license="apache-2.0 (Comfy-Org repack)"),
    # ---- E5 LTX-2.3 ----
    dict(spike="e5", repo="unsloth/LTX-2.3-GGUF", file="distilled-1.1/ltx-2.3-22b-distilled-1.1-Q4_K_M.gguf",
         dest="diffusion_models", license="ltx-2.x community (unsloth GGUF)", retired="E5b 2026-10-05: 68-81 s/it vs 4.7 s/it fp8"),
    dict(spike="e5", repo="unsloth/gemma-3-12b-it-GGUF", file="gemma-3-12b-it-Q4_K_M.gguf",
         dest="text_encoders", license="gemma", retired="E5 2026-10-05: gemma fp8 used instead"),
    dict(spike="e5", repo="Lightricks/LTX-2.3", file="ltx-2.3-spatial-upscaler-x2-1.1.safetensors",
         dest="upscale_models", license="ltx-2.x community"),
    # ComfyUI-native LTX-2.3 pieces (added 2026-10-05 after reading the Kijai / Comfy-Org repacks):
    dict(spike="e5", repo="Kijai/LTX2.3_comfy", file="vae/LTX23_video_vae_bf16.safetensors",
         dest="vae", rename="ltx-2.3_video_vae_bf16.safetensors", license="ltx-2.x community (Kijai repack)"),
    # ComfyUI 0.38 requires an audio VAE on LTXVEmptyLatentAudio even for silent clips (E5 preflight 2026-10-05):
    dict(spike="e5", repo="Kijai/LTX2.3_comfy", file="vae/LTX23_audio_vae_bf16.safetensors",
         dest="vae", rename="ltx-2.3_audio_vae_bf16.safetensors", license="ltx-2.x community (Kijai repack)"),
    dict(spike="e5", repo="Kijai/LTX2.3_comfy", file="text_encoders/ltx-2.3_text_projection_bf16.safetensors",
         dest="text_encoders", license="ltx-2.x community (Kijai repack)"),
    dict(spike="e5", repo="Comfy-Org/ltx-2", file="split_files/text_encoders/gemma_3_12B_it_fp8_scaled.safetensors",
         dest="text_encoders", license="gemma (Comfy-Org repack)"),
    # E5b (2026-10-05): GGUF Q4 runs at 68-81 s/it on the 9070 XT; fp8 with weight streaming is the fast path (E0)
    dict(spike="e5", repo="Kijai/LTX2.3_comfy", file="diffusion_models/ltx-2.3-22b-distilled-1.1_transformer_only_fp8_scaled.safetensors",
         dest="diffusion_models", license="ltx-2.x community (Kijai repack)"),
    # ---- E18 lip-sync (D87): Wan2.2 S2V-14B fp8 + its wav2vec2 audio encoder (Comfy-Org repack, Apache-2.0) ----
    dict(spike="e18", repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_s2v_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0"),
    dict(spike="e18", repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/audio_encoders/wav2vec2_large_english_fp16.safetensors", dest="audio_encoders", license="apache-2.0"),
    # ---- E19 pose-driven shots (D87): Wan2.2 Animate-14B fp8 (Kijai's scaled repack, the ComfyUI template's file), clip_vision_h, the LightX2V 4-step I2V LoRA ----
    dict(spike="e19", repo="Kijai/WanVideo_comfy_fp8_scaled", file="Wan22Animate/Wan2_2-Animate-14B_fp8_e4m3fn_scaled_KJ.safetensors", dest="diffusion_models", license="apache-2.0 (Kijai repack)"),
    dict(spike="e19", repo="Comfy-Org/Wan_2.1_ComfyUI_repackaged", file="split_files/clip_vision/clip_vision_h.safetensors", dest="clip_vision", license="apache-2.0"),
    dict(spike="e19", repo="Kijai/WanVideo_comfy", file="Lightx2v/lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors", dest="loras", license="apache-2.0 (lightx2v; Kijai repack)"),
    # ---- wave CR (D89, .docs/creative_image/04 §3): creative t2i / i2i — Krea 2 Turbo + Raw, Z-Image base, Chroma1-HD, SD 3.5 Large (Refine only).
    #      Krea 2's VAE is the qwen_image_vae already here and Z-Image's encoder the Klein 4B qwen_3_4b (same sha256); the FLUX.1 ae serves Z-Image and Chroma.
    dict(spike="cr", repo="Comfy-Org/Krea-2", file="diffusion_models/krea2_turbo_fp8_scaled.safetensors", dest="diffusion_models", license="krea-2-community"),
    dict(spike="cr", repo="Comfy-Org/Krea-2", file="diffusion_models/krea2_raw_fp8_scaled.safetensors", dest="diffusion_models", license="krea-2-community"),
    dict(spike="cr", repo="Comfy-Org/Krea-2", file="text_encoders/qwen3vl_4b_fp8_scaled.safetensors", dest="text_encoders", license="apache-2.0 (Qwen3-VL, Comfy-Org repack)"),
    *[dict(spike="cr", repo="Comfy-Org/Krea-2", file=f"loras/krea2_{s}.safetensors", dest="loras", license="krea-2-community")
      for s in ("darkbrush", "dotmatrix", "kidsdrawing", "neondrip", "rainywindow", "retroanime", "softwatercolor", "sunsetblur", "vintagetarot", "style_reference")],
    dict(spike="cr", repo="Comfy-Org/z_image", file="split_files/diffusion_models/z_image_bf16.safetensors", dest="diffusion_models", license="apache-2.0"),
    dict(spike="cr", repo="Comfy-Org/z_image_turbo", file="split_files/vae/ae.safetensors", dest="vae", license="apache-2.0 (FLUX.1 VAE)"),
    dict(spike="cr", repo="Comfy-Org/Chroma1-HD_repackaged", file="split_files/diffusion_models/Chroma1-HD-fp8mixed.safetensors", dest="diffusion_models", license="apache-2.0"),
    dict(spike="cr", repo="comfyanonymous/flux_text_encoders", file="t5xxl_fp8_e4m3fn_scaled.safetensors", dest="text_encoders", license="apache-2.0 (T5)"),
    dict(spike="cr", repo="Comfy-Org/stable-diffusion-3.5-fp8", file="sd3.5_large_fp8_scaled.safetensors", dest="checkpoints", license="stabilityai-ai-community"),
    # ---- D91 sample models: Lumina Image 2.0 (all-in-one: Gemma 2B encoder + VAE inside) and SD 3.5 Medium (its CLIP-L / CLIP-G / T5 fp8 inside) ----
    dict(spike="sm", repo="Comfy-Org/Lumina_Image_2.0_Repackaged", file="all_in_one/lumina_2.safetensors", dest="checkpoints", license="apache-2.0"),
    dict(spike="sm", repo="Comfy-Org/stable-diffusion-3.5-fp8", file="sd3.5_medium_incl_clips_t5xxlfp8scaled.safetensors", dest="checkpoints", license="stabilityai-ai-community"),
    # ---- open variant: Klein 4B text encoder (transformer already present) ----
    dict(spike="klein4b", repo="Comfy-Org/flux2-klein-4B", file="split_files/text_encoders/qwen_3_4b.safetensors",
         dest="text_encoders", license="apache-2.0"),
    # ---- E41 (2026-10-28, post-MVP item 6): camera control — Wan 2.2 Fun-Camera (Alibaba PAI, Apache-2.0; Comfy-Org's fp8 repack) on the pinned core's
    #      WanCameraEmbedding + WanCameraImageToVideo, the I2V Lightning LoRAs on top. Two experts like the I2V model. The loser is deleted (D30).
    dict(spike="e41", repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_fun_camera_high_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0"),
    dict(spike="e41", repo="Comfy-Org/Wan_2.2_ComfyUI_Repackaged", file="split_files/diffusion_models/wan2.2_fun_camera_low_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0"),
    # ---- E40 (2026-10-28, post-MVP item 5): SeedVR2 as the "add real detail" upscaler — ComfyUI core nodes at the pin (nodes_seedvr), Apache-2.0
    #      (ByteDance-Seed; Comfy-Org's repack). The 3B in the template's int8 convrot and in fp8 (04 §4 named fp8); the shared VAE. The loser is deleted (D30).
    dict(spike="e40", repo="Comfy-Org/SeedVR2", file="vae/seedvr2_ema_vae_fp16.safetensors", dest="vae", license="apache-2.0"),
    dict(spike="e40", repo="Comfy-Org/SeedVR2", file="diffusion_models/seedvr2_3b_int8_convrot.safetensors", dest="diffusion_models", license="apache-2.0"),
    dict(spike="e40", repo="Comfy-Org/SeedVR2", file="diffusion_models/seedvr2_3b_fp8_e4m3fn.safetensors", dest="diffusion_models", license="apache-2.0",
         retired="E40 2026-10-28: equal to int8 convrot on the sheet and the numbers (Laplacian 308 against 334, the same seconds and peak); int8 — the template's — kept"),
    # ---- E64 MiniMax H3 (D192): the hero clip's first + last frame model on the core's own nodes (ComfyUI v0.39.0 carries it); the ComfyUI
    #      repackaging at precisions this card runs — the pruned transformer fp8 scaled (int8 convrot NaN / black on gfx1201, D30), the H3
    #      encoder bf16 (no fp8 offered; NVFP4 is CUDA's), the video VAE fp16, the audio VAE (H3 makes sound with the picture), the 8-step turbo.
    dict(spike="e64", repo="Comfy-Org/MiniMax-H3", file="diffusion_models/minimax_h3_fl2va_pruned_fp8_scaled.safetensors", dest="diffusion_models",
         license="minimax-h3-community (the author, an individual without income from it: MiniMax's reply, D192)"),
    dict(spike="e64", repo="Comfy-Org/MiniMax-H3", file="text_encoders/qwen3vl_32b_minimax_h3_bf16.safetensors", dest="text_encoders",
         license="minimax-h3-community (D192)"),
    dict(spike="e64", repo="Comfy-Org/MiniMax-H3", file="vae/minimax_h3_video_vae_fp16.safetensors", dest="vae", license="minimax-h3-community (D192)"),
    dict(spike="e64", repo="Comfy-Org/MiniMax-H3", file="vae/minimax_h3_audio_vae_fp32.safetensors", dest="vae", license="minimax-h3-community (D192)"),
    dict(spike="e64", repo="Comfy-Org/MiniMax-H3", file="loras/minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors", dest="loras",
         license="minimax-h3-community (a LoRA on H3, D192)"),
    # E68a (.docs/video_models 03): H3's reference-to-video — its own transformer (the same pruned fp8 scaled precision) and its 4-step turbo;
    #      the encoder and both VAEs are E64's.
    dict(spike="e68a", repo="Comfy-Org/MiniMax-H3", file="diffusion_models/minimax_h3_ref2va_pruned_fp8_scaled.safetensors", dest="diffusion_models",
         license="minimax-h3-community (D192)"),
    dict(spike="e68a", repo="Comfy-Org/MiniMax-H3", file="loras/minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors", dest="loras",
         license="minimax-h3-community (a LoRA on H3, D192)"),
    # E68b (.docs/video_models 03): speaking — InfiniteTalk on Wan 2.1 I2V 14B (ComfyUI's template: the single-speaker patch, the Chinese
    #      wav2vec2 base, the lightx2v I2V LoRA already on disk) and HuMo (17B fp8 and the 1.7B, Whisper large v3). HuMo lost E68b (it re-draws
    #      the person from the reference, sync r 0.25–0.40): its three files deleted 2026-11-17 — the entries kept as the record.
    dict(spike="e68b", repo="Comfy-Org/Wan-2.1", file="split_files/diffusion_models/wan2.1_i2v_480p_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0"),
    dict(spike="e68b", repo="Comfy-Org/Wan-2.1", file="split_files/model_patches/wan2.1_infiniteTalk_single_fp16.safetensors", dest="model_patches", license="apache-2.0 (MeiGen-AI/InfiniteTalk)"),
    dict(spike="e68b", repo="Kijai/wav2vec2_safetensors", file="wav2vec2-chinese-base_fp16.safetensors", dest="audio_encoders", license="mit (TencentGameMate/chinese-wav2vec2-base)"),
    dict(spike="e68b", repo="Comfy-Org/HuMo", file="split_files/diffusion_models/humo_17B_fp8_e4m3fn.safetensors", dest="diffusion_models", license="apache-2.0 (bytedance-research/HuMo)"),
    dict(spike="e68b", repo="Comfy-Org/HuMo", file="split_files/diffusion_models/humo_1.7B_fp16.safetensors", dest="diffusion_models", license="apache-2.0 (bytedance-research/HuMo)"),
    dict(spike="e68b", repo="Comfy-Org/HuMo", file="split_files/audio_encoders/whisper_large_v3_fp16.safetensors", dest="audio_encoders", license="apache-2.0 (openai/whisper-large-v3)"),
    # E68c (.docs/video_models 03): control on Clay's passes — Wan 2.2 Fun Control A14B (the fp8 scaled pair) and H3's Fun ControlNet Union 2.0
    #      (bf16: the int8 convrot repacks give NaN / black on gfx1201, D30). The H3 ControlNet lost E68c (re-draws the figure, ignores the depth):
    #      deleted 2026-11-17 — the entry kept as the record.
    dict(spike="e68c", repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0 (alibaba-pai/Wan2.2-Fun-A14B-Control)"),
    dict(spike="e68c", repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_control_low_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0 (alibaba-pai/Wan2.2-Fun-A14B-Control)"),
    dict(spike="e68c", repo="Comfy-Org/MiniMax-H3", file="model_patches/minimax_h3_fun_controlnet_union_2.0_pruned_bf16.safetensors", dest="model_patches", license="minimax-h3-community (D192; alibaba-pai's ControlNet Union 2.0 under the same agreement)"),
    # E68d (.docs/video_models 03): motion drawn as a path — Wan-Move 14B 480P (Wan 2.1 I2V based) in Kijai's fp8 scaled repack (ComfyUI's template).
    dict(spike="e68d", repo="Kijai/WanVideo_comfy_fp8_scaled", file="WanMove/Wan21-WanMove_fp8_scaled_e4m3fn_KJ.safetensors", dest="diffusion_models", license="apache-2.0 (Ruihang/Wan-Move-14B-480P)"),
    # E68e (.docs/video_models 03): LTX-2.5 against LTX-2.3 — no fp8 is published (the int8 convrot repacks give NaN / black on gfx1201, D30; NVFP4 is
    #      CUDA's): the distilled transformer in bf16, cast to fp8 at load and streamed from RAM as 2.3's was; the Gemma-4 12B encoder in bf16; both VAEs.
    dict(spike="e68e", repo="Lightricks/LTX-2.5", file="diffusion_models/ltx-2.5-22b-distilled-transformer-bf16.safetensors", dest="diffusion_models", license="ltx-2.x-community (as LTX-2.3)"),
    dict(spike="e68e", repo="Lightricks/LTX-2.5", file="text_encoders/gemma4-12b-with-proj-ltx-2.5-bf16.safetensors", dest="text_encoders", license="ltx-2.x-community (Gemma 4 terms)"),
    dict(spike="e68e", repo="Lightricks/LTX-2.5", file="vae/ltx-2.5-video-vae-bf16.safetensors", dest="vae", license="ltx-2.x-community"),
    dict(spike="e68e", repo="Lightricks/LTX-2.5", file="vae/ltx-2.5-audio-vae-bf16.safetensors", dest="vae", license="ltx-2.x-community"),
    dict(spike="e68e", repo="Lightricks/LTX-2.5", file="latent_upscale_models/ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors", dest="latent_upscale_models",
         license="ltx-2.x-community"),
    # (E68e: Lightricks/LTX-2.5 is gated — the author asked access with their account, granted 2026-11-17; not fetched from a mirror. Run 2026-11-17:
    #  kept as the U12 (1080p) candidate, LTX-2.3 stays the Draft model.)
    # E68h (.docs/video_models 04): LTX-2.5's other improvements — DFR's detailing IC-LoRA (own gated repository) and the temporal ×2 upscaler, the conv
    #      VAE (the lighter decoder), the duration head, and the Gemma-4 E2B instruct model the prompt enhancer runs on (Comfy-Org repack, Apache-2.0).
    dict(spike="e68h2", repo="Lightricks/LTX-2.5-22b-IC-LoRA-Pixel-Spatial-Upscaler", file="ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors", dest="loras",
         license="ltx-2.x-community"),
    dict(spike="e68h", repo="Lightricks/LTX-2.5", file="latent_upscale_models/ltx-2.5-latent-temporal-upscaler-x2-bf16-1.0.safetensors", dest="latent_upscale_models",
         license="ltx-2.x-community"),
    dict(spike="e68h", repo="Lightricks/LTX-2.5", file="vae/ltx-2.5-video-vae-conv-bf16.safetensors", dest="vae", license="ltx-2.x-community"),
    dict(spike="e68h", repo="Lightricks/LTX-2.5", file="model_patches/ltx-2.5-duration-head-bf16.safetensors", dest="model_patches", license="ltx-2.x-community"),
    dict(spike="e68h", repo="Comfy-Org/gemma-4", file="text_encoders/gemma4_e2b_it_bf16.safetensors", dest="text_encoders", license="apache-2.0"),
    # E68f (.docs/video_models 03): repair inside a take — Wan 2.2 Fun VACE A14B (mask, outpaint) and Wan 2.2 Fun Inpaint A14B (first + last frame).
    #      Fun Inpaint lost E68f (rises at once then holds; Wan's FLF did not morph): deleted 2026-11-17 — the entries kept as the record.
    dict(spike="e68f", repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_vace_high_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0 (alibaba-pai/Wan2.2-VACE-Fun-A14B)"),
    dict(spike="e68f", repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_vace_low_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0 (alibaba-pai/Wan2.2-VACE-Fun-A14B)"),
    dict(spike="e68f", repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_inpaint_high_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0 (alibaba-pai/Wan2.2-Fun-A14B-InP)"),
    dict(spike="e68f", repo="Comfy-Org/Wan-2.2", file="split_files/diffusion_models/wan2.2_fun_inpaint_low_noise_14B_fp8_scaled.safetensors", dest="diffusion_models", license="apache-2.0 (alibaba-pai/Wan2.2-Fun-A14B-InP)"),
    # Fun VACE is built on Wan 2.2 T2V: its 4-step Lightning pair (the I2V pair on disk does not fit it).
    dict(spike="e68f2", repo="Comfy-Org/Wan-2.2", file="split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors", dest="loras", license="apache-2.0 (lightx2v)"),
    dict(spike="e68f2", repo="Comfy-Org/Wan-2.2", file="split_files/loras/wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors", dest="loras", license="apache-2.0 (lightx2v)"),
    # PW5 (.docs/proto04_world 07, D274): E-W1 a place all round — Klein 9B base with a 360° LoRA, its depth by MoGe's panorama node;
    #      E-W2 a prop from two to four pictures — Pixal3D's multi-view transformer (the VAEs, DINOv3 and MoGe are e14's). A loser is deleted (D30).
    dict(spike="ew1", repo="crafiq/flux-2-klein-9b-360-panorama-lora", file="flux-2-klein-9b-360-panorama-lora.safetensors", dest="loras",
         license="apache-2.0 (the LoRA; its base Klein 9B is non-commercial: full only)"),
    dict(spike="ew2", repo="Comfy-Org/Pixal3D", file="diffusion_models/pixal3d_multiview_int8_convrot.safetensors", dest="diffusion_models", license="mit"),
]


def sha256_of(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(16 * 2**20), b""):
            h.update(chunk)
    return h.hexdigest()


class Stalled(RuntimeError):
    """A download made no progress for the stall window more often than the retries allow."""


def watch(start: Callable[[], "object"], probe: Callable[[], int], *, stall_s: float = 120.0, retries: int = 3, poll_s: float = 5.0,
          log: Callable[[str], None] = print, clock: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep):
    """Run a download under a stall watchdog. `start()` returns a worker with `alive()`, `stop()` and `result()` (raises if it failed);
    `probe()` is the bytes on disk so far. No growth for `stall_s` → stop the worker and start a new one (the download resumes from its
    partial file), at most `retries` times; then `Stalled`. Pure on its arguments so the offline test drives it with a fake clock."""
    restarts = 0
    while True:
        w = start()
        last, since = probe(), clock()
        while w.alive():
            sleep(poll_s)
            n = probe()
            if n != last:
                last, since = n, clock()
            elif clock() - since >= stall_s:
                w.stop()
                if restarts >= retries:
                    log(f"[stall] no growth for {stall_s:.0f} s at {last / 2**30:.2f} GiB; {retries} restart(s) used, giving up")
                    raise Stalled(f"no progress for {stall_s:.0f} s after {retries} restart(s)")
                restarts += 1
                log(f"[stall] no growth for {stall_s:.0f} s at {last / 2**30:.2f} GiB; restart {restarts}/{retries} (resumes from the partial file)")
                break
        else:
            return w.result()


_CHILD = "import sys; from huggingface_hub import hf_hub_download; hf_hub_download(sys.argv[1], sys.argv[2], local_dir=sys.argv[3], token=True)"


class _Proc:
    """One hf_hub_download in a child process (the same interpreter) — a thread blocked on a dead socket cannot be stopped, a process can."""

    def __init__(self, repo: str, file: str, local_dir: Path) -> None:
        self.target = local_dir / file
        self.p = subprocess.Popen([sys.executable, "-c", _CHILD, repo, file, str(local_dir)])

    def alive(self) -> bool:
        return self.p.poll() is None

    def stop(self) -> None:
        self.p.kill()
        self.p.wait(30)

    def result(self) -> Path:
        if self.p.wait() != 0 or not self.target.is_file():
            raise RuntimeError(f"download failed (exit {self.p.returncode})")
        return self.target


def staged_bytes(tmp: Path) -> int:
    """Everything in this run's staging folder (the `.incomplete` under .cache/huggingface/download and the finished file)."""
    n = 0
    for f in tmp.rglob("*"):
        try:
            if f.is_file():
                n += f.stat().st_size
        except OSError:
            pass
    return n


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--root", default=os.environ.get("LOOM2_MODELS", "F:/loom2-models"))
    ap.add_argument("--only", action="append", help="spike tag(s) to fetch; default all")
    ap.add_argument("--no-hash", action="store_true")
    ap.add_argument("--include-retired", action="store_true", help="also fetch entries marked retired=... (deleted by policy D30)")
    ap.add_argument("--stall-s", type=float, default=120.0, help="restart a transfer whose partial file has not grown for this long (s)")
    ap.add_argument("--stall-retries", type=int, default=3, help="restarts per file before giving up")
    a = ap.parse_args()
    root = Path(a.root)
    # one staging folder per run: two fetches at once (2026-10-11) shared `_incoming`, and one's clean-up removed the folder the other's
    # download was being copied into
    tmp = root / "_incoming" / f"run-{os.getpid()}"
    tmp.mkdir(parents=True, exist_ok=True)
    index_path = root / "roster.index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"files": []}
    known = {f["path"] for f in index["files"]}
    todo = [m for m in MANIFEST if (not a.only or m["spike"] in a.only) and (a.include_retired or not m.get("retired"))]
    print(f"[fetch] {len(todo)} entries → {root}")
    for m in todo:
        dest = root / m["dest"] / (m.get("rename") or Path(m["file"]).name)
        if dest.exists() and str(dest) in known:
            print(f"[skip]  {dest.name} (indexed)")
            continue
        t0 = time.time()
        print(f"[get]   {m['repo']} :: {m['file']}")
        local = watch(lambda m=m: _Proc(m["repo"], m["file"], tmp), lambda: staged_bytes(tmp), stall_s=a.stall_s, retries=a.stall_retries)
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.exists():
            dest.unlink()
        shutil.move(str(local), str(dest))
        size = dest.stat().st_size
        dt = time.time() - t0
        digest = None if a.no_hash else sha256_of(dest)
        print(f"[done]  {dest.name}  {size/2**30:.2f} GiB in {dt:.0f} s ({size/2**20/max(dt,1):.0f} MiB/s)  sha256={digest[:16] if digest else '-'}…")
        index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {"files": []}   # re-read: another run may have written
        index["files"] = [f for f in index["files"] if f["path"] != str(dest)] + [dict(
            path=str(dest), folder=m["dest"], repo=m["repo"], file=m["file"], size=size, sha256=digest,
            license=m["license"], spike=m["spike"], fetched=time.strftime("%Y-%m-%d %H:%M:%S"))]
        part = index_path.with_name(f"{index_path.name}.{os.getpid()}-{int(time.time() * 1000)}.tmp")   # review K87: never written in place —
        part.write_text(json.dumps(index, indent=1), encoding="utf-8")                                  # a reader (the app's Models sheet) or a
        os.replace(part, index_path)                                                                    # crash never sees half an index
    # clean this run's empty staging dirs (only its own)
    for p in sorted(tmp.rglob("*"), reverse=True):
        if p.is_dir() and not any(p.iterdir()):
            p.rmdir()
    if tmp.is_dir() and not any(tmp.iterdir()):
        tmp.rmdir()
    print("[fetch] complete; index:", index_path)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
