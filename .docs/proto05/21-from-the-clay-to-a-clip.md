<!-- markdownlint-disable MD013 -->
# 21 · From the clay to a clip (step S3b)

*Written on 2027-01-01. The author, the same day: "So 3d skeleton for clay and openpose for the AI models - I wonder if it is possible to unify these - so we create a clay draft animation and then convert it to openpose, so we can test it with an AI model also - would this be possible?" Trial (c) of [18](18-the-movement-trials.md) said yes, on three models. The order of the steps stands in [17 §7](17-moving-a-skeleton.md); this page says what S3b is.*

## 1. What is there, and what is missing

*From the clay's movement* in the *Shot* room has followed the clay since wave 4: **its depth** or **its poses**, drawn by a click. But by one model only, LTX-2.3, and that is the one which did least well with the poses of two people. The two that did better are not there: Wan Animate only in today's version, Wan Fun Control nowhere.

| | Today | After S3b |
| --- | --- | --- |
| Models | LTX-2.3 | those that follow what is picked, each with all its settings |
| Two people by their poses | 0.78 of the joints in the worst case | 0.86 and better, by the models offered first |
| Does the first keyframe stand as the clay does? | one finds out from the clip | seen before it is made |
| Did the clip do what the clay does? | two films, looked at one after the other | both at the playhead, side by side, and the openpose over the clip |

## 2. The models

| Model | Follows | Keyframes it holds | How long at once | Made at | Its settings |
| --- | --- | --- | --- | --- | --- |
| **Wan Fun Control** | poses, depth | the first | 5 s and more, as Wan does | 832 × 480, 16 a second | steps, where the second half begins, CFG of both halves, shift, the quick LoRA on each half **and how strongly**, LoRA files of one's own, what to avoid |
| **Wan Animate** | poses | the first | 5 s | 832 × 480, 16 a second | steps, CFG, shift, the quick LoRA's strength, what to avoid |
| **LTX-2.3** | poses, depth | each at its moment | 10 s | 1024 × 576, the shot's rate | as now |
| **LTX-2.5** | poses, its trial passed ([18](18-the-movement-trials.md)); its depth was tried in §6 and is not offered | each at its moment | 10 s | 1024 × 576, the shot's rate | how closely it follows; its 8 steps are its own and fixed |

- **Which are offered.** Only those that follow what is picked. For the poses Fun Control and Wan Animate stand first, for the depth LTX-2.3, as today. A way that exists keeps its model.
- **A change of what is followed** keeps the model if it can follow that too. If it cannot, the first one that can takes its place, and loom2 says so, with *Undo*.
- **Only the first keyframe.** Fun Control and Wan Animate know no picture in the middle. *Each at its moment* can then not be picked, and says why. What the later keyframes show has to come from the clay and the words.
- **The quick LoRA's strength was fixed in the code** for Wan: 0.7 and 1.0. The trial ran with 1.0 and 1.0. It becomes two settings, for every way that runs Wan; whoever sets nothing gets what there was (D269).
- **The drawing has the clip's size** for Wan, for it is read as large as the clip. LTX reads it at half, and keeps the small one.

## 3. The first picture decides

Trial (c) found it three times: a model keeps to its first picture. If somebody stands there otherwise than in the clay, or somebody too many, the clip stays with the picture.

- **Shown, not judged.** The form shows the first keyframe with the clay's openpose over it, as both are now. No model runs for that. Whether they fit is seen at a glance; a number would need a reading on the card and would say less.
- **If they do not fit**, two ways stand below it, both there already: *Move the clay* opens the clay at that moment, over the picture; *A picture in this pose* opens the making of pictures with the clay behind it: held to its poses by a model that can (Qwen-Image-2.1), the clay itself as a guide for any other. Nothing is made by that press; words, model and settings are the author's.

*(The verdict of trial (c) says that S3b "says so when the two are far apart". This takes its place: one sees it.)*

## 4. Did it do what the clay does?

The author wants no second player (D313). Both looks therefore hang on the one playhead and the one *Play*:

- **Beside the clip** stands the film it followed, its openpose or depth, at the same moment. A small icon over the clip shows and hides it.
- **The openpose over the clip**: in the clay, the openpose can lie over the clay, on black or over the keyframe's picture. With a clip there is a fourth, *over the clip*. An arm that goes elsewhere is seen at once, frame by frame.

## 5. What is not in it

- **Movements longer than one piece.** Wan Animate could go on from its own last images, as today's version does for its finals. Here a longer shot says how long the model can go.
- **More than two people.** Nobody tried it. The form says so when there are more, and lets it be made.
- **Fingers.** They are in the drawing since S3. At this size a hand is 35 to 50 pixels; no promise.
- **SCAIL-2**, and whatever else follows a skeleton: a description of the model is enough to add one, if its graph is like one of these.

## 6. The marks, before the first run

On the rigs' copy of the project, through loom2 itself as the author would press it, one job at a time. The two shots of T5, *still* and *above*, with two people in both.

| Mark | Passes when |
| --- | --- |
| **The poses are followed** | Fun Control and Wan Animate, two clips each: 0.8 of the joints for each of the two people, counted as in trial (c) |
| **The depth is followed by Fun Control** | both shots: one body throughout for everybody, and the camera rises in *above*. Otherwise it is offered for poses only |
| Nobody is doubled, merged or exchanged | in none of the clips |
| **The depth is followed by LTX-2.5** | the same two shots, the same mark as Fun Control. Otherwise it is offered for poses only |
| Wan Animate at 81 images | the trial ran at 77, which is 4.8 s; a shot of 5 s needs 81. As good as at 77: the same 0.8, and the last second no worse than the rest |
| It is quick enough to test a movement | under 3 minutes for 5 s, Fun Control and Wan Animate |
| **Nothing made before changes** | a clip along the clay from wave 4 is the same one by its settings, is not called older, and asks for the same things of the engine; so does every other way with Wan |
| Every setting within reach | the audits; the form by eye |

And what 17 §7 asks for: the same seconds as clay, openpose and clip, side by side, as one film for the author.

### What came out

Nine clips on the card on 2027-01-01 between 18:52 and 19:44, one at a time, no fault. Two people, 5 s; Wan at 832 × 480 and 81 images, LTX-2.5 at 1024 × 576 and 121. The joints are counted at eleven moments; in brackets the worst moment.

| Clip | Followed | Time | Card | Her joints | His joints |
| --- | --- | --- | --- | --- | --- |
| *still*, Fun Control | poses | 151 s, the first | 7.2 GB | 0.99 (0.94) | 1.00 (1.00) |
| *above*, Fun Control | poses | 121 s | 7.7 GB | 0.84 (0.41) | 0.92 (0.78) |
| *still*, Wan Animate | poses | 220 s, the first, the engine's start in it | 9.5 GB | 1.00 (1.00) | 0.92 (0.88) |
| *above*, Wan Animate | poses | 134 s | 8.3 GB | 0.86 (0.53) | 0.91 (0.72) |
| *still*, Fun Control | depth | 153 s, the first | 8.2 GB | 0.99 (0.94) | 0.81 (0.76) |
| *above*, Fun Control | depth | 116 s | 9.6 GB | 0.68 (0.24) | 0.90 (0.78) |
| *still*, LTX-2.5 | depth | 256 s, the first | 10.3 GB | 0.99 (0.94) | 0.95 (0.88) |
| *above*, LTX-2.5 | depth | 168 s | 10.3 GB | 0.65 (0.0) | 0.88 (0.78) |
| *still*, Fun Control, 10 + 10 steps | poses | 871 s | 7.0 GB | 0.95 (0.88) | 1.00 (1.00) |

| Mark | |
| --- | --- |
| The poses are followed | **passed** by both, 0.84 at the least. In *above* the camera rises as in the clay, from the openpose alone |
| The depth is followed by Fun Control | **passed, by eye**: one body throughout, the camera rises. Her joints in *above* are badly counted because she stands with her back to the camera in a long coat and the reader finds her at ten of eleven moments; beside the depth her outline is the same |
| Nobody doubled, merged or exchanged | **passed** by Fun Control and Wan Animate; not by LTX-2.5 with the depth |
| The depth is followed by LTX-2.5 | **not passed**. In *above* two rooms lie over each other from 0.3 to 1.3 s and she is seen twice. It is offered for the poses only |
| Wan Animate at 81 images | **passed**, the last second no worse |
| Quick enough | **passed but for one**: Wan Animate's first clip took 220 s, with the engine's start. The next took 134 s |
| Nothing made before changes | **passed**: every graph recorded before is the same, and no clip is called older |
| Every setting within reach | **passed**: the audits, and the form by eye |

- **The depth carries the clay's faults, the poses do not.** Where his sleeve tears open in the clay's armpit, LTX-2.5 knits a grey rope onto the sweater. And a thing that is only a block in the clay becomes something: Fun Control made an orange chest of it. For a movement to be tested, the poses are the better guide; for where things stand, the depth.
- **Ten and ten steps are not worth it here.** Seven times as long, the same movement, the joints no better, the sweater and the hands a little calmer. It stays as a setting.
- **One drawing of each kind.** A shot keeps one depth and one openpose. Going from an LTX model to a Wan model asks for another size and another number of images, so it has to be drawn again; the form says so and does not start until it is.
- **A fault in the counting, mine.** *above* was counted first against the camera of the shot's beginning, which stands elsewhere at every later moment. The numbers here are from the second count, with the camera of each moment; 366 of 379 joints then lie on the drawn openpose.

The film for the author: `engine/spikes/out/s3b/rig/clay_openpose_clip.mp4`, clay, openpose, Fun Control and Wan Animate at the same moment, both shots.

## 7. What is built

| Part | What |
| --- | --- |
| What a model can follow | one word in its description (*depth*, *pose*) instead of the question whether it has LTX's file |
| Fun Control | its description, its two files in the list of weights (on the disk since November, Apache 2.0), its step in Wan's graph |
| Wan Animate | two people instead of one; its first picture as the clip's frame has it, not with a border, when it is a whole picture |
| The quick LoRA's strengths | two settings, wherever Wan runs |
| The form | models by what is followed, the first keyframe under the openpose, the reasons |
| The looks | the film beside the clip, the openpose over the clip |
