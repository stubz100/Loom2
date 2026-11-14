# 03 — The candidates and spike E68

## 1. Candidates

Engine support is read from the pinned ComfyUI v0.39.0 (`comfy/supported_models.py`, `comfy_extras/nodes_*.py`). Licences from the model cards
on 2026-11-14 (Hugging Face licence tag); *read* = the licence text still to be read against D17 before a fetch.

| Model | Native nodes | Licence | 16 GB (to measure) | Functions / uses |
| --- | --- | --- | --- | --- |
| **MiniMax H3** — Ref2VA, guides, ControlNet Union | `MiniMaxH3ReferenceToVideo`, `MiniMaxH3AddGuide`, `MiniMaxH3FunControlNetApply` | MiniMax H3 community — the author's use cleared by MiniMax (D192); **the ControlNet Union (alibaba-pai) to read** | ✓ the base runs (E64: 8.4–9.7 GB peak, weights streamed); refs and ControlNet add memory | F3, F5, F6, F7, F12, F13 · U1, U3, U4, U5, U7, U8, U10 |
| **LTX-2.5** (Aug 2026) | LTX nodes; Gemma-4-12B encoder | LTX Community (as 2.3) | official 32 GB; community GGUF Q4 ≈ 15.7 GB (GGUF was 15× slower than streamed fp8 for 2.3, E5b) — fp8 streamed to measure | F1, F2, F3, F7, F11, F13 · U4, U8, U12 |
| **Kandinsky 5.0 I2V** Lite 2B / Pro 19B | `Kandinsky5ImageToVideo` | MIT | Lite easy; Pro streamed | F1 · U9, U10 |
| **Wan 2.2 Fun Control / Fun InP** A14B | `Wan22FunControlToVideo`, `WanFunInpaintToVideo` | Apache-2.0 | as Wan I2V (fp8 experts, 9–10 GB) | F2, F7, F8, F12, F13 · U5, U7 |
| **Wan 2.1 VACE 14B** | `WanVaceToVideo` | Apache-2.0 | 14B fp8 streamed | F3, F7, F11, F12 · U1, U5, U6, U7 |
| **Wan Phantom** | `WanPhantomSubjectToVideo` | Apache-2.0 | 14B | U1 |
| **Wan Move** | `WanMoveTrackToVideo`, `GenerateTracks` | *read* (the paper says free; the card not checked) | a LoRA on Wan 2.1 I2V 14B | F4 · U2 |
| **InfiniteTalk** | `WanInfiniteTalkToVideo` | Apache-2.0 | Wan 2.1 I2V 14B + an audio encoder | F6, F10 · U3 |
| **HuMo** | `WanHuMoImageToVideo` | Apache-2.0 | 17B / 1.7B | F6, F9, F10 · U3 |
| **Wan Animate 2** | `WanAnimate2ToVideo` | *read* (Animate 1: Apache-2.0) | as Animate | F8, F9, F15 |
| Wan 2.2 TI2V-5B | Wan 2.2 nodes | Apache-2.0 | 8–10 GB | F1 · U9 — rejected in M6 (identity, RDNA4 colour), re-check only |
| Wan Dancer | `WanDancerVideo` | *read* | — | U11 |
| MiniMax Music 3 · ACE-Step 1.5 | music nodes | *read* | — | U13 (a separate study) |

**Out:** HunyuanVideo 1.5 (Tencent's licence excludes the EU, D17 — as Hunyuan3D); SkyReels V3 (Skywork licence, territorial); Wan 2.5–3.0
(API only); FLUX 3 Video (early access, no open weights); LongCat-Video (MIT, but a custom node — rule 2, a decision of its own); Cosmos
(physical-AI simulation, not storytelling); CogVideoX, Mochi (superseded).

## 2. Spike E68 — how each part is measured

As every video spike before it: **one GPU job at a time** (rule 10); the frozen bench (`bench/i2v`, tasks 01–05) plus the cases each part needs;
the same seed against today's model on the same day (alternate the A/B); time (warm and cold), the lowest free VRAM, FaceSim where a face
is in frame (blind under ~48 px, D164), and a frame sheet **sent to the author** for the look. A part ends with a verdict per function (adopt,
an alternate, or delete the weights) and, for an adoption, a decision before the build.

## 3. The parts, cheapest first

| Part | What | Downloads | Measures | Feeds |
| --- | --- | --- | --- | --- |
| **E68a** | **H3 beyond FL2V**: Ref2VA from a Cast character's references (no start still); beats by `AddGuide` on bench 03; a voiced line as an audio reference; a 10 s clip | **none** — on disk (needs the licence tick, D199) | identity vs Wan I2V from the hero (FaceSim); beat holding vs LTX (E61's anchors); lip sync r vs S2V; time per second of clip | U1, F3, F6, U8 |
| **E68b** | **Speaking**: InfiniteTalk and HuMo vs S2V — one English line, one German line, one 12 s line | InfiniteTalk (Wan 2.1 I2V 14B fp8 + its audio model), HuMo | sync r (as D88), the language, length, time | F6, F10, U3 |
| **E68c** | **Control on Clay's passes**: Wan 2.2 Fun Control (pose, depth), H3 ControlNet Union (pose, depth) vs LTX IC-LoRA and Wan Animate on the market walk's passes (propo02 stage) | Fun Control A14B pair; the H3 ControlNet (after its licence is read) | PCK to the pose (as E19), identity, the set held, time | F7, F8, F12, F13, U7 |
| **E68d** | **Motion drawn**: Wan Move with two paths on bench 01 (the hand, the head) and a camera-like drift on bench 04 | the Wan Move LoRA (+ Wan 2.1 I2V 14B if not shared with E68b) | does the drawn part follow the path (tracked point error), does the rest stay | F4, U2 |
| **E68e** | **LTX-2.5** fp8 streamed vs LTX-2.3 on F1 / F2 / F3 / F13 at Draft and 1080p | the LTX-2.5 transformer fp8 + Gemma-4 | s/it, peak VRAM, 1080p feasibility; motion and identity vs 2.3 | F1–F3, F13, U4, U12 |
| **E68f** | **Repair inside a take**: VACE and Fun InP with a painted mask on a take (a hand, a passer-by) | VACE 14B fp8; Fun InP pair | the masked part fixed, the rest unchanged (difference outside the mask), time | U5, U6, F2 |
| **E68g** | **Variety and preview**: Kandinsky 5 I2V Lite and Pro on bench 01–05 | both | time (Lite as a preview tier: target < 30 s), look against Wan / H3 | F1, U9 |

E68a costs nothing but GPU time and answers the most questions; E68b and E68c touch the functions the storyboard leans on most (dialogue,
blocking); E68e–g widen the menu. After E68: a decision per adopted model, then the build as waves in the proto02 plan (a model card in the
image-to-video form, a pass in Final, a tool on the start slot), each with its rig acceptance.

## Sources

- ComfyUI pinned engine: `engine/comfyui` at v0.39.0 (nodes listed above).
- [MiniMax H3 Day-0 Support in ComfyUI](https://blog.comfy.org/p/minimax-h3-day-0-support-in-comfyui) ·
  [H3 Fun ControlNet Union](https://comfyui-wiki.com/en/news/2026-08-24-minimax-h3-fun-controlnet-union) ·
  [Union 2.0](https://comfyui-wiki.com/en/news/2026-09-22-minimax-h3-fun-controlnet-union-2) ·
  [ComfyUI docs: H3 Fun ControlNet](https://docs.comfy.org/tutorials/video/minimax/minimax-h3-fun-controlnet)
- [Can I run LTX-2.5 locally](https://openclawdc.com/blog/can-i-run-ltx-2-5-locally/) · [unsloth/LTX-2.5-GGUF](https://huggingface.co/unsloth/LTX-2.5-GGUF)
- [Kandinsky 5.0 I2V Lite](https://huggingface.co/kandinskylab/Kandinsky-5.0-I2V-Lite-5s) · [I2V Pro](https://huggingface.co/kandinskylab/Kandinsky-5.0-I2V-Pro-sft-5s) ·
  [ComfyUI workflow](https://comfy.org/workflows/video_kandinsky5_i2v-56e17946ef8c/)
- [Wan 2.1 VACE 14B](https://huggingface.co/Wan-AI/Wan2.1-VACE-14B) · [Wan 2.2 Fun A14B Control](https://huggingface.co/alibaba-pai/Wan2.2-Fun-A14B-Control) ·
  [Fun A14B InP](https://huggingface.co/alibaba-pai/Wan2.2-Fun-A14B-InP) · [Phantom](https://huggingface.co/bytedance-research/Phantom) ·
  [Wan 2.2 Animate](https://huggingface.co/Wan-AI/Wan2.2-Animate-14B)
- [Wan Move in ComfyUI](https://docs.comfy.org/tutorials/video/wan/wan-move) · [Wan-Move paper](https://arxiv.org/abs/2512.08765v1)
- [InfiniteTalk](https://huggingface.co/MeiGen-AI/InfiniteTalk) · [InfiniteTalk in ComfyUI (wav2vec2 note)](https://lilting.ch/articles/infinitetalk-comfyui-lipsync) ·
  [HuMo](https://huggingface.co/bytedance-research/HuMo)
- [Wan 2.2 TI2V-5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B) · [LongCat-Video](https://huggingface.co/meituan-longcat/LongCat-Video) ·
  [Cosmos Predict 2.5](https://huggingface.co/nvidia/Cosmos-Predict2.5-2B)
- [AI image & video news roundup, 2026-11-07](https://www.kombitz.com/2026/11/07/ai-image-video-model-news-roundup-november-7-2026/)
