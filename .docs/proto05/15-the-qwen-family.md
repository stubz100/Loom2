# 15 · The Qwen picture models

2026-12-31, D305. The author: "I'd add qwen image 2.1 to the image generation options also, it looks to be on par with flux.2, there may be other options too - I paint, put paint, motion, camera, etc... I'd also try to use Layered's larger model as it might have better results."

This page says what the family offers, what is tried on the card and by which marks, and what came out. Nothing is built before its trial.

## 1. What there is

| What | File | For loom2 | Licence |
| --- | --- | --- | --- |
| **Qwen-Image-2.1**, 7B, one model for making and editing | 14.2 GB (8-bit 7.3) | words to picture, up to 10 basis pictures, edits by words, transparent output | Qwen Research, **non-commercial** |
| its fast LoRA, 8 steps | 0.9 GB | small drafts | as above |
| its control model (*Fun ControlNet Union*) | 7.5 GB (8-bit 3.8) | the clay as depth, pose or lines; also repaints inside a mask | as above |
| **Multiple Angles** LoRA | 0.3 GB | the camera: 12 directions round, 4 heights, close-up | Apache 2.0, for a non-commercial model |
| **AnyAngle** LoRA | 0.1 GB | the camera: a rough render from the new camera and the picture together | Apache 2.0, for a non-commercial model |
| **Next Scene** LoRA | 0.3 GB | the next picture of a story, from the last one and a camera direction | Apache 2.0, for a non-commercial model |
| **Qwen-Image-Layered**, 20B | 40.9 GB (8-bit 20.5) | a picture taken apart into transparent layers | Apache 2.0 |
| **Qwen3-VL-4B** | here already (Krea 2's encoder) | words from pictures and from images of a clip | Apache 2.0 |

- **The engine has it all.** ComfyUI v0.39.0 loads 2.1, its control model and Layered, and the pinned LanPaint paints inside a mask with 2.1. No new custom node (rule 2).
- **Nothing in the family makes moving pictures.** Motion stays with Wan, LTX and H3. *Next Scene* makes the next picture, not a clip.
- **The licence of 2.1** (read 2026-12-31): "for research or evaluation purposes only"; anything commercial needs a licence of its own from Alibaba. The EU is not excluded, Chinese law governs, and it does not say what holds for the pictures made with it. So: `full` only, accepted by default while loom2 is built (BQ7), and to be decided again before an alpha.

## 2. T6: Qwen-Image-2.1 against FLUX.2 dev

The same words, seeds, people and clay as in T2 and wave 3, one job at a time, on copies.

| Part | What is made | Passed when |
| --- | --- | --- |
| a · from words | 6 pictures, 25 steps and 8 steps | runs without a fault within 16 GB; at least 4 of 6 as good as dev's to the eye |
| b · with basis pictures | the same keyframes with two people and a place | the right people in 5 of 6, nobody twice |
| c · with the clay | clay as a guide by the control model, and as a basis picture | everybody where the clay has them in 5 of 6 |
| d · Inpaint, Outpaint | LanPaint and the control model on 4 masks, 2 wider frames | no seam, nothing changed outside the mask |
| e · edits by words | 6 edits | done in 4 of 6 with the rest of the picture unchanged |
| f · camera | Multiple Angles on 3 people and 1 place; AnyAngle on a picture cast on its set | the right side seen in 7 of 10; no grey left of the set |
| g · next scene | 4 steps on from a keyframe | the same people and place in 3 of 4 |

What passes becomes an option where that task is done today: on the model cards of the making bar, in *Inpaint*, *Outpaint* and *Refine*, in the clay's form and in *Angle*, each with all its settings (D269). What does not pass is written here and left out.

## 3. T7: a picture into layers

Layered in its larger version first, because the author expects more of it. The smaller one is fetched only if the larger is too slow or does not run.

| What | Passed when |
| --- | --- |
| 6 keyframes, 2 to 4 layers each | people and things apart from the place in 4 of 6 |
| the edges, looked at large | no halo when a layer is put on another background |
| what stands behind somebody taken out | believable in 4 of 6 |
| its layers used as masks on the full-size picture | as sharp as the original: it works at 640 pixels, a keyframe is larger |
| time | under 10 minutes a picture |

## 4. What came out

Not run yet.
