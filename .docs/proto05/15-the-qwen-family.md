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

As of 2026-12-31, late. The pictures of the two trials were made with their own scripts (`engine/spikes/t6_qwen21.py`, `t7_layers.py`); each way was then asked for once through loom2 itself (`scripts/w8_qwen_rig.py`, below). One job at a time, without a fault. The words, seeds and people are those of T2, in the later clay.

### Qwen-Image-2.1

| Part | Came out | Passed |
| --- | --- | --- |
| a · from words | nobody twice in 6 of 6, 31 to 38 s at 1280 × 720, 12 s fast. FLUX.2 dev from the same words alone doubles nobody either, takes 48 s, is brighter and raises the arms as told. 2.1 is darker and more like a film; one of its pictures has a black wall over a third of it. As good to my eye in 4 of 6, the author's look is wanted | yes |
| b · with basis pictures | **the right people in 8 of 8, nobody twice in 16 of 16**, the same shop throughout; FLUX.2 dev doubled somebody in 4 of 8. Weak: raised arms are not raised, faces like to turn to the camera | yes |
| c · the clay's depth as a hold | camera, places and sizes kept in 7 of 8, the shop is the one of its basis picture; fast in 6 of 8. The eighth (somebody crouching in front of two others) went its own way, and the raised arms of the seventh were not taken. By its poses: kept in 2 of 2. More on these two below | yes |
| d · Inpaint, Outpaint | with its control model no seam and nothing changed outside in 6 of 6: somebody taken out for another man, a coat for a jumper, the pump gone, a clock added, two wider pictures; 54 to 65 s, fast 20 s once the words are read. Three first masks were cut from the clay and wrong for the picture, and were made again. LanPaint took 300 to 400 s | yes for its control model |
| e · changes by words | done in 6 of 6, the rest unchanged; 68 s | yes |
| f · camera | people turned as far round as asked every time, the pump all but once, on a plain ground; **to which side is not followed**: right and left of the same person came out the same, for two people, and nearly for the pump. Places came out as other places. AnyAngle left grey and strangers in the picture | Multiple Angles for people and things; AnyAngle no |
| g · next scene | with *Next Scene* the picture before hardly changed; 2.1 alone followed the words better. The woman, who had no basis picture there, was somebody else | no |
| h · refine | with another seed clean at 0.30 and at 0.55, the fast way too: the same picture, a little calmer and flatter. With the seed of the picture itself harsh at both | yes, with another seed |

- **The time goes into reading.** About 17 s for each megapixel of basis pictures, once for the same words and pictures: 129 to 277 s for a picture with four to six of them, 25 to 40 s for the next one with another seed and the fast LoRA.
- **Never the same seed twice in a row.** A picture that goes on from one made with the same seed and at the same size burns, more with every step, the fast way too; with a seed of its own each, four in a row stayed clean, and so did one with the same seed at another size. loom2 says so before *Make*, with *another seed* beside it.
- **When 0.8 is too little** (keyframes 7 and 8, people and things on an empty ground): with the basis pictures left out 0.8 kept everything, raised arms too; with them, 1.2 did, but the ground behind everybody stayed plain and there was no shop. 1.0 was neither, and for half of the steps instead of all changed nothing at 1.2.
- **The place in the clay does not mend that.** Two keyframes of 3f with the bookshop standing in their clay, made through loom2 (`w8_qwen_rig.py room`, 30 to 94 s, fast): at 0.8 the people and the shop are right, but the view from above became one from eye level, as in the shop's own basis picture; at 1.0 the first is the best of all, hood and shop as in the clay, and in the second the camera is right and the shop gone; at 1.2 the shop is gone in both. So 0.8 stays the beginning, 1.0 is worth a second try, and above 1 is for people alone, whose ground is painted afterwards.
- **Lines drawn by hand** need a softer hold than a depth. Two rough drawings, three seeds: at 0.8 a comic, or a shape where a person was drawn, whether held for all of the steps or for half; at 0.6 for the first half a photograph with everything where it was drawn, in 7 of 7, one of them with a screen's buttons and letters painted along its edges. So lines begin there; a depth and poses begin at 0.8 to the end.
- **The older Qwen-Image-Edit 2509 stays.** Asked for the same six changes it made all six, in 17 to 19 s each against 57 to 68, 2.1's a little closer to the picture before. Asked for the left and the right side of her, him and the pump it gave the side that was asked for in 6 of 6, on the picture's own ground, in 17 to 19 s; 2.1 gave one and the same side for both people. 2.1 goes to more sides and higher; 2509 is the one for a quarter turn that has to be right.

### Qwen-Image-Layered

| What | At 640, with words | At 1024, without words |
| --- | --- | --- |
| people and things apart from the place | 5 of 6 | everybody in 4 of 6; in the other two (4 and 8) the woman stayed in the place and a layer came empty |
| edges | clean, with hair and fingers | the same |
| what stood behind them | believable in about 3 of 6, under its mark | in 4 of 6; behind somebody very near (3) smeared, behind the pump (8) a faint ghost |
| time | 143 to 157 s | 136 s for two layers, 168 s for three, 205 s for four |

- Without words at 640 a picture took 84 s, with words at 1024 213 to 250 s. loom2 is quicker than the trial without words, for guidance has nothing to compare then and its second look at each step is left out: 110 s for three layers at 1024 and 125 for four, about 50 more for the first after a start. Words that name somebody make the model keep them in the place, so the words begin empty.
- Somebody who stayed in the place can be taken out of it next: *Take apart* works on one layer too.
- The layers get the picture's own size and sharpness in loom2 ([D306](../proto01/13-decision-log-and-open-questions.md)).

### Each way once through loom2 itself

`scripts/w8_qwen_rig.py`, on a scratch copy, asked for as the forms ask. 8.5 to 9.8 GB, no fault.

| Way | Seconds | Came out |
| --- | --- | --- |
| from words with four basis pictures | 84 | the right two people in the right shop |
| held to the clay's depth (keyframe 6) | 95 | she and he where the clay has them, but he has a second, small body on his back, without a head: a failure, the trial's own picture of the same clay was right |
| changed by words | 57 | her hood is off, all else as it was |
| a marked part | 60 | a green coat for his jumper, nothing else touched |
| wider | 59, 72 | goes on well. The first had a stripe of 16 pixels at each join that one could see through: **an old fault of *Outpaint*, of every model since October**, mended; the second is whole |
| him from the side · the pump from behind and above | 71 · 70 | as asked |
| taken apart into three | 110 | she, he and the place on a layer each, and together the picture again |

## 5. What is built

| Where | What |
| --- | --- |
| the making band, today's making column | 2.1 among the models, with up to ten basis pictures, called `<image1>` for the model whatever the words say; its fast way |
| *Instruct*, *Inpaint*, *Outpaint*, *Refine* | 2.1 among their models. *Refine* got the settings it never showed, for every model: guidance, what should not be in it, the fast way, sampler, scheduler |
| the clay behind a picture | *a hold* (D307): depth, poses or lines, how strongly and for how long; lines begin softer than the other two |
| beside *Make*, and in the changes of an open picture | *image 2 has this seed, it would burn*, with *another seed* |
| *Angle* | *any side*: twelve directions, four heights, a close-up; the quarter turns stay with 2509 |
| the changes of an open picture | *Take apart* (D306) |

Left out: LanPaint with 2.1 (five times as slow as its control model), AnyAngle, *Next Scene*. Not looked at: the 8-bit files, pictures with a clear ground made by 2.1, words from pictures with Qwen3-VL.
