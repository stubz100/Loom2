<!-- markdownlint-disable MD013 -->
# loom2 · proto05 — storyboard first: a study for a new version

Written 2026-12-28 at `a35f0ab9` (D287). **Status: answered by the author the same day ([07](07-questions.md)) and revised; the trial on consistency is
judged (2026-12-29); wave 1, the Storyboard room, wave 2, the cast ([11](11-the-cast.md)), wave 3, the clay ([12](12-the-clay.md)), and wave 4, the shot ([14](14-the-shot.md)), are built.** The decisions are D288–D307 in the [decision log](../proto01/13-decision-log-and-open-questions.md).

## The request

The author, 2026-12-28, shortened:

> I get lost very early on when I'm trying to create something. Maybe this workflow strategy was a mistake and we should reconsider how the
> application is used.
> 1) Storyboards are the first thing to build, which are images, like a comic book. … currently each image is meant to be an asset - this is
> probably not right. We should create full images first, then pick elements of those images - characters, places, props … Ideally, every image
> should have a clay still. I imagine a similar UI like photocraft.
> 2) When we have a full storyboard ready, then we can think about motion … all the animation and post-processing tools accessible from one
> place, with a timeline for the shot.
> 3) Shots can be assembled into an episode, using the storyboard as guidance, relying on the tools from effectcraft and filmcraft.
>
> Please list all features considered in the new application that we currently have, and also all the features that we may not need.

## The answer in short

**The author is right, and it is not a matter of polish.** loom2 asks for the parts before the picture. The review ([01](01-the-app-today.md))
found that no place in the app is the storyboard, that a picture has to be declared something before it can be used, and that the author's own
project has 24 things in it, all of them parts of characters and places, and not one storyboard picture or clip. The last review
([proto04_UI](../proto04_UI/00-README.md)) added more doors to the same rooms. The rooms were the problem.

**The new shape: three rooms in place of eight tabs, the Bin beside them, and one thing that goes through all of them, the keyframe.**

| Room | What happens there | Built like |
| --- | --- | --- |
| **Storyboard** | many free sketches; the few that are kept become keyframes on the board; the cast is picked out of them | PhotoCraft |
| **Shot** | one or more keyframes given time: clips, movement, finishing and frame fixes on one timeline | EffectCraft |
| **Episode** | the shots along the board; a keyframe holds the place of a shot that is not made yet | FilmCraft |
| *Bin* | everything the project holds, in one place | today's |

![The sketches](img/new-sketches.png)

**Consistency** is what a storyboard stands on. FLUX.2 dev, shown a few accurate pictures, keeps *who* people are; clay keeps *where* they are. Clay is made on demand, from keyframes that exist, to show the model a side
nobody has drawn yet. No way measured before kept both at once, so a trial came first ([09](09-consistency.md)). Judged blind by the author, **FLUX.2 dev shown the clay in its own colours keeps both**, in 8 of 8 keyframes ([10](10-the-trial.md)).

**Most of loom2 stays.** The engine side, the image editor's canvas, the 3D engine and the cut are kept and get new surroundings ([06](06-how-to-build-it.md)).

## The documents

| # | Document | What it holds |
| --- | --- | --- |
| 01 | [The app today](01-the-app-today.md) | the review: what a person meets on the way to a first storyboard, measured, and why they get lost |
| 02 | [The new workflow](02-the-new-workflow.md) | sketches, keyframes, shot, episode; one short story made from start to end |
| 03 | [The rooms](03-the-rooms.md) | each room's screen, with mock-ups; the rules that keep them coherent |
| 04 | [Features kept](04-features-kept.md) | everything the new version takes from today's, where it goes, and what is new |
| 05 | [Features left out](05-features-left-out.md) | what the new version may not need, what is lost with each, and what is only put off |
| 06 | [How to build it](06-how-to-build-it.md) | what is reused, the new records, the trials on the graphics card, the waves, the risks, licences until the alpha |
| 07 | [Questions and answers](07-questions.md) | BQ1–BQ10 with the author's answers, and what changed because of them |
| 08 | [The dictionary](08-dictionary.md) | what each word means, and the words that go |
| 09 | [Consistency](09-consistency.md) | keeping people, things and places the same: what was measured, basis pictures, clay, the trial |
| 10 | [The trial](10-the-trial.md) | what the trial of 2026-12-28 measured, the author's verdict on its eight blind sheets, and what follows |
| 11 | [The cast](11-the-cast.md) | wave 2: what is kept about the cast, its tools, and the seven steps it is built in |
| 12 | [The clay](12-the-clay.md) | wave 3: a keyframe's arrangement, the clay of the cast, the steps and the marks of its trials |
| 13 | [Runs, and what the model is told for a name](13-runs-and-names.md) | every press of *Make* kept beside the selector, names and colours in the words, the trial on places that change |
| 14 | [The shot](14-the-shot.md) | wave 4: what a shot of keyframes keeps, the Shot room, its seven steps, the marks of its runs and what came out |
| 15 | [The Qwen picture models](15-the-qwen-family.md) | what the family offers, the trials T6 and T7 with their marks, and what came out |
| 16 | [Moving by hand, and fingers](16-moving-by-hand.md) | a proposal, answered by D313: nobody follows the mouse; fingers that bend on the models' own hands stay wanted |
| 17 | [Moving a skeleton: a study](17-moving-a-skeleton.md) | how joints, curves and movements laid over one another could work; what Blender does, which AI models fit, and in which order; its eight questions are answered (D315) |
| 18 | [The movement trials](18-the-movement-trials.md) | step S0: a model that fills the way between two poses, films read as movements, and which model follows openpose, with one and with two people; the marks and the results |
| 19 | [One skeleton](19-one-skeleton.md) | step S2, built: the 52 joints, keys that hold only what was moved, what an old scene is promised, and how that was checked |
| 20 | [The skeleton in the model](20-the-skeleton-in-the-model.md) | step S3: why the openpose lies beside the clay, the joints read from many sides of the model, and the place where they are set by hand |
| 21 | [From the clay to a clip](21-from-the-clay-to-a-clip.md) | step S3b: the models that follow a clay's poses or its depth, the first keyframe under the openpose, and the clip beside what it followed |
| 22 | [Calm curves](22-calm-curves.md) | step S3c: a joint's curves say what they do and the joint goes where they go, how far it goes, and what that changes for scenes that were there |
| 23 | [Motions over one another](23-motions-over-one-another.md) | step S4: a walk, an arm and a hand as three bars in rows, what a bar says, keys inside a bar, and how it was checked |
| 24 | [Movements kept healthy](24-movements-kept-healthy.md) | the known faults of movements mended, and what was tried and measured for the author to decide on: safeguards over the finished movement, physics, and a model that joins two movements |

The mock-ups are drawn by hand in [mock/rooms.html](mock/rooms.html) (open it with `?m=sketches`, `board`, `keyframe`, `clay`, `cast`, `shot` or `episode`). They
show an idea, not a finished design; the pictures in them are drawings.

## How the review was done

- **Read:** the current documentation, every command in the interface (about 720), the last workflow review, the shot, stage and document records, and
  the interfaces of PhotoCraft, EffectCraft and FilmCraft beside this repository (read only).
- **Walked:** an empty project towards a first storyboard picture, then every place with a small story in it, at 1600 × 1000, on a stand-in engine
  that returns pink pictures. Controls were counted on each screen. No model ran.
- **Looked at, without changing anything:** what the author's own project `stubz001` holds.
- **Not done:** no real person other than the author was watched; the new workflow has not been tried by anyone. That is why the first wave in
  [06](06-how-to-build-it.md) is a storyboard room to try, before the rest is built.
