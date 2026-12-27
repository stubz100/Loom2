# 07 · PW5: the spikes' candidates (E-W1, E-W2) — licences, sizes, what runs here

Read 2026-12-26 from the model cards, repositories and Hugging Face's file lists; nothing downloaded. Rules: D17 (licences against EU
terms), D26 (`open` = Apache / MIT only), D97 (one GPU job at a time), D274 (every candidate spiked, licences first), D269 (every setting
reachable). The card: RX 9070 XT, 16 GB, ROCm on Windows. **F: has 96 GB free of 1.9 TB.**

## What the pinned ComfyUI (v0.39.0) already has

`MoGePanoramaInference` (a panorama's depth from twelve views) with `MoGePointMapToMesh`, and `Pixal3DMultiViewConditioning`. So one route for
each spike needs a model file and no new code environment.

## E-W1 · a place all round, from a picture or words

| Candidate | Licence | Size | Gives | Here |
| --- | --- | --- | --- | --- |
| **A. Klein 9B base + 360° panorama LoRA** ([crafiq](https://huggingface.co/crafiq/flux-2-klein-9b-360-panorama-lora)), depth by MoGe | LoRA marked Apache 2.0; its base is Klein 9B (non-commercial): `full` only | **0.33 GB** | a 360° picture from words, or from a picture ("Convert to…"); then a relief all round | the base, MoGe and the nodes are installed |
| B. Qwen-Image 2512 + panorama LoRA ([furaidosu](https://huggingface.co/furaidosu/panorama-v2-qwen-image-2512)) | Apache 2.0, base too: fit for `open` | about 30 GB (20.4 GB transformer, text encoder, VAE, 0.24 GB LoRA) | a 360° picture from words only | a new model family in loom2 |
| C. Qwen-Image 2.1 + 360° outpaint LoRA ([nomadoor](https://huggingface.co/nomadoor/qwen-image-2.1-360-panorama-outpaint-lora)) | Qwen Research licence (to be read in full first) | 33 GB + 0.16 GB, unquantised | **keeps the author's photograph where it is placed** and paints the rest round it | whether the pin runs Qwen-Image 2.1 is not checked; v0.1, "the seam still breaks on some scenes" |
| D. Matrix-3D ([Skywork](https://github.com/SkyworkAI/Matrix-3D)) | MIT | 3.4 GB of add-ons, plus its Wan 2.1 / 2.2 base models | a moving panorama video, then a 3D scene | tested by its authors on Linux with NVIDIA only; 12 GB for its 5B video step alone; its demo app on one GPU takes words only and asks 62 GB |
| E. DreamX-World 5B ([AMAP](https://github.com/AMAP-ML/DreamX-World)) | MIT (weights), Apache 2.0 (code) | 21–25 GB, plus Wan 2.2 5B | a video that follows a camera — no 3D | 38–40 GB at its peak on their card; needs flash_attn |
| F. WorldGen ([Xie](https://github.com/ZiYang-xie/WorldGen)) | Apache 2.0 code; needs FLUX.1-dev (non-commercial, gated) | 0.1 GB of LoRAs + FLUX.1-dev | a panorama, its depth, a mesh — A's method with an older model | pytorch3d and more to build |
| ~~G. Lyra 2.0~~ ([NVIDIA](https://huggingface.co/nvidia/Lyra-2.0)) | code Apache 2.0, **weights "Internal Scientific Research and Development" only: no production use, nothing shown publicly** | **98 GB** (more than is free) | video, then splats or a mesh | **out**: the licence. (04's table said Apache 2.0: that is its code) |

Also out: HY-World 2.0 (its licence excludes the EU), Gimbal360 and DiT360 (on FLUX.1 dev, non-commercial).

## E-W2 · a prop's model and texture from several pictures

| Candidate | Licence | Size | Here |
| --- | --- | --- | --- |
| **A. Pixal3D multi-view, int8** ([Comfy-Org](https://huggingface.co/Comfy-Org/Pixal3D)) | MIT; reads through DINOv3 as today's: `full` only | **5.6 GB** | the node is in the pin; the other parts are installed for today's Pixal3D |
| B. TRELLIS.2 texturing a model that exists ([Microsoft](https://github.com/microsoft/TRELLIS.2)) | MIT, same DINOv3 | about 3–8 GB | its own code is tested on Linux only and uses CUDA packages; E14 / E33 had its shapes at 1 of 5 |

## Recommended

1. **E-W1 A** (0.33 GB): one place from words and one from a photograph; the seam, the photograph's likeness, MoGe's depth all round, the
   relief looked round in Clay, against today's fitted room.
2. **E-W2 A** (5.6 GB): E14's five props from two to four pictures each, against today's one-picture model, silhouette and texture by eye.
3. **Only if A changes the photograph too much: E-W1 C**, after its licence is read in full and the pin checked.
4. Not D, E, F: large, made for other hardware, or A's method with an older model. **G is out by its licence.**

Bars go into each spike's script before its run; losers deleted.

## Beside it: MoGe-2's licence changed

Its authors moved MoGe-2 to Microsoft's page and relicensed the weights **CC BY-NC-SA 4.0 (non-commercial)**. loom2's file came from Comfy-Org's
copy, marked MIT when fetched and today. It reads the depth of every set from a picture and serves Pixal3D. Nothing changes for the
author's own use; to decide: whether `open` keeps it (D26). Depth Anything 3 (Apache 2.0, 1.34 GB, its nodes in the pin) is the likely
stand-in, not measured.

## Results (2026-12-26 23:37): the two run, E-W1 A and E-W2 A

On the scratch copy's engine, one job at a time, no OOM and no GPU fault. Bars are in the scripts' docstrings, set before the first run
(`engine/spikes/ew1_panorama.py`, `ew2_views.py`); numbers in `engine/spikes/out/ew1/scored.json` and `ew2/results.jsonl` (not in git).

### E-W1 A · a place all round: usable, after two repairs the first round needed

| Bar | First round (`base` 20 steps · `dist` 4 steps) | After the repairs |
| --- | --- | --- |
| Picture ≤ 240 s, depth and mesh ≤ 120 s | pass: 98–157 s · 18–24 s; 22–53 s | the photograph kept 32–34 s (4 steps) / 156 s (20); the seam 25 s |
| Closes (≤ 2.0, 4 of 5) | **fail**: 1.5–4.8 · 1.7–9.2, each 1 of 5 | pass, all: 0.49–1.53 with the seam painted again |
| Poles ≤ 0.35 (4 of 5) | `base` 4 of 5 pass · `dist` 3 of 5 **fail** | `keepy` (20 steps) 3 of 3 |
| The photograph found again (≥ 0.60 and the same place, 2 of 3) | **not met**: 0.61 / 0.58 / 0.61, by eye only the bookshop | pass: 0.95–0.98 with the photograph laid in at its own lens |
| Ground flat to 5 cm | `base` all · `dist` 3 of 5 | `keepy` all: 1.2–4.9 cm |

- **From words:** 4 steps are as good as 20. The LoRA is needed: without it the picture does not close (10.4) and has no poles.
- **From a photograph:** lay it in and paint the rest, at **20 steps**; at 4 the bare room's photograph hung on the wall like a painting.
- **By eye, what is left:** the 4-step bookshops keep a see-through gap in the shelves at the seam; the kept room a small dark mark, the kept
  alley a tone patch; what is painted round a photograph is darker than it. So the seam is a mask the author paints with Fill, not a fixed step.
- **The relief** holds from the middle and a step aside; things standing in the room (desk, lamp) smear at their edges a step aside.
- It has no scale of its own: an eye height has to be given (1.6 m assumed here).
- Candidate C (33 GB) is not needed.

### E-W2 A · a prop from four views: better shape, not passed

| Bar | Result |
| --- | --- |
| Warm ≤ 300 s, ≤ 50 000 triangles | **fail**: four views 702–785 s, two 401–441 s, one (today's) 250–270 s; triangles pass |
| Right pictures: silhouette ≥ 0.90 and ≥ one picture's + 0.05, 3 of 3 | **fail, 2 of 3**: lantern 0.94 (one 0.85), boat 0.97 (0.82), chest 0.99 (0.98: one picture is already right) |
| Right pictures: the back's colour gap ≤ 0.6 × one picture's, 2 of 3 | **fail, 0 of 3**: 15.2 / 13.7 / 12.7 against 10.1 / 15.1 / 11.9; colours drift brown, red or mossy |
| Klein's pictures: silhouette ≥ 0.85, 4 of 5 | pass: 0.87, 0.92, 0.95, 0.89; the boat 0.83 |
| Klein's pictures: by eye right, 4 of 5 | **fail, 3 of 5**: lantern, chest and wheel usable with small faults (a broken guard wire, a peaked lid, a rough patch); the compass's base slumps and its dial loses its needle; the boat's stern is closed over |

- Two views (front and back) are no safe middle: the lantern came out worse than from one (0.84 against 0.85).
- The pictures are half the trouble: Klein drew the front again for the back of some props, the sides needed the Angle tool. Wrong views
  in, a wrong model out.
- What it does well: shape. On the lantern and the boat four right pictures bring back what one cannot know.

### Recommended next (to be decided, nothing built)

1. **Build E-W1 as tools in a place's Make and Set** (`full` only): a picture all round from words or round a photograph; the seam turned to the
   middle and painted with Fill; the depth and relief; each its own step with every setting in Properties (D269). The picture also serves
   PW4's sky.
2. **Do not build E-W2 now.** Its 5.2 GB file (`pixal3d_multiview_int8_convrot.safetensors`) goes by D30, unless the author wants four views as a slow,
   hand-fed option (own pictures, 12–13 minutes).
