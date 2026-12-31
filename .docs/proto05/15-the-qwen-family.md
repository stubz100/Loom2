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

As of 2026-12-31, 22:05. Every picture was made with the trial's own scripts (`engine/spikes/t6_qwen21.py`, `t7_layers.py`), one job at a time, without a fault. **loom2 itself has not made one on the card yet**: that run is written (`scripts/w8_qwen_rig.py`) and comes next. The words, seeds and people are those of T2, in the later clay.

### Qwen-Image-2.1

| Part | Came out | Passed |
| --- | --- | --- |
| a · from words | nobody twice in 6 of 6, darker than FLUX.2 dev; 31 to 38 s at 1280 × 720, 12 s fast. FLUX.2 dev from the same words alone is still to be made: what stood beside it at first had basis pictures too | open |
| b · with basis pictures | **the right people in 8 of 8, nobody twice in 16 of 16**, the same shop throughout; FLUX.2 dev doubled somebody in 4 of 8. Weak: raised arms are not raised, faces like to turn to the camera | yes |
| c · the clay's depth as a hold | camera, places and sizes kept in 7 of 8, the shop is the one of its basis picture; fast in 6 of 8. The eighth (somebody crouching in front of two others) went its own way, and the raised arms of the seventh were not taken. By its poses: kept in 2 of 2 | yes |
| d · Inpaint, Outpaint | with its control model no seam and nothing changed outside in 6 of 6: somebody taken out for another man, a coat for a jumper, the pump gone, a clock added, two wider pictures; 54 to 65 s, fast 20 s once the words are read. Three first masks were cut from the clay and wrong for the picture, and were made again. LanPaint took 300 to 400 s | yes for its control model |
| e · changes by words | done in 6 of 6, the rest unchanged; 68 s | yes |
| f · camera | people turned as far round as asked every time, the pump all but once, on a plain ground; **to which side is not followed**: right and left of the same person came out the same, for two people, and nearly for the pump. Places came out as other places. AnyAngle left grey and strangers in the picture | Multiple Angles for people and things; AnyAngle no |
| g · next scene | with *Next Scene* the picture before hardly changed; 2.1 alone followed the words better. The woman, who had no basis picture there, was somebody else | no |
| h · refine | keeps the picture, harsh when made with the seed of the picture it goes on from; with another seed still to be made | open |

- **The time goes into reading.** About 17 s for each megapixel of basis pictures, once for the same words and pictures: 129 to 277 s for a picture with four to six of them, 25 to 40 s for the next one with another seed and the fast LoRA.
- **Never the same seed twice in a row.** A picture that goes on from one made with the same seed burns, more with every step; with a seed of its own each, four in a row stayed clean.
- **Lines drawn by hand** are followed to the letter at 0.8: table, window and lamp stood where they were drawn, and a woman drawn as a few strokes became those strokes. A softer hold is being tried.

### Qwen-Image-Layered

People and things apart from the place in 5 of 6 keyframes, clean edges with hair and fingers; what stood behind them believable in about 3 of 6, which is under its mark. At 640 pixels with words 143 to 157 s, without words 84 s and cleaner; at 1024 with words 213 to 250 s. Words that name somebody make the model keep them in the place. Its layers get the picture's own size and sharpness in loom2 ([D306](../proto01/13-decision-log-and-open-questions.md)). Six more at 1024 without words are being made.

## 5. What is built

| Where | What |
| --- | --- |
| the making band, today's making column | 2.1 among the models, with up to ten basis pictures, called `<image1>` for the model whatever the words say; its fast way |
| *Instruct*, *Inpaint*, *Outpaint*, *Refine* | 2.1 among their models. *Refine* got the settings it never showed, for every model: guidance, what should not be in it, the fast way, sampler, scheduler |
| the clay behind a picture | *a hold* (D307): depth, poses or lines, how strongly and for how long |
| *Angle* | *any side*: twelve directions, four heights, a close-up |
| the changes of an open picture | *Take apart* (D306) |

Left out: LanPaint with 2.1 (five times as slow as its control model), AnyAngle, *Next Scene*. Not looked at: the 8-bit files, pictures with a clear ground made by 2.1, words from pictures with Qwen3-VL.
