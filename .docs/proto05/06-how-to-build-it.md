<!-- markdownlint-disable MD013 -->
# 06 · How to build it

Revised after the author's answers of 2026-12-28. What changed most: the trial on consistency comes first, reading figures out of a picture is no longer something the plan leans on, and the Bin, the
graphs and *Layered* are in.

## 1. From the ground up, or from what is there?

| Way | For it | Against it |
| --- | --- | --- |
| **A · A new interface beside the old one, on the same server** | the screens, the order of work and the records are new; the engine side, the canvases and 1311 server tests stay. It was done this way once before (D157) | old parts bring old habits: each has to be fitted, not copied |
| B · Everything new, server too | nothing old in the way | about 56,700 lines of tested server code written again, for a problem that is not in the server |
| C · Build on PhotoCraft itself (Rust) | its look and tools from the first day | it has no AI, no 3D and no timeline: all of those would be rewritten in Rust. Its own scorecard put it well under half of Photoshop and most speed targets as missed ([our study of it](../photocraft/01-overview.md), October) |
| D · Rearrange today's interface once more | least work | tried in D90, D157, D197 and D261. The rooms changed names; the work kept its order |

**A it is** (BQ6: this repository, the same server). The new part is what the author sees and the record of a keyframe. Of the interface's own code, about 61,000 lines, this is the plan:

| Part | Lines | What happens |
| --- | --- | --- |
| The image editor (`suites/edit`) | 8,300 | canvas, layers and tools kept; its window drawn new |
| The 3D scene (`suites/stage`) | 20,000 | engine, posing, motion, sets kept; its columns drawn new |
| The cut (`suites/story/episode`) | 2,400 | kept, plus the board's track |
| Shared things (`frame`): commands, menus, settings forms, queue | 3,300 | kept, plus the menu bar |
| Post and its timeline (`suites/animate`), Frames (`ui2/frames`) | 5,400 | working parts moved into the shot's one timeline |
| Make forms (`suites/generate`) | 2,200 | become the making bar |
| The shell and eight places (`ui2`, without Frames), the Flow, the rest of Story | about 16,000 | mostly replaced; what works (the Bin, the node editors, voices, sheets, the body and set steps) is moved |

## 2. The records

What is new on disk, beside what a project has. Old records are read, not changed.

```
board.json              the order, chapters, sizes on the board, which neighbours form a shot
keyframes/<id>.json     words, lines, seconds, notes
  ├─ picture            a picture of the project: any shape, layered when it was edited (the editor's file, as today)
  ├─ framing            x, y, width in the picture; the height follows from the project's format; how to fill what is missing
  ├─ sketches[]         other pictures made for it, each with how it was made (assets, as today)
  ├─ arrangement        only when wanted: a scene, a camera, poses, places of things
  └─ uses[]             member of the cast · version · basis pictures it was made with · where in the picture
story/profiles/…        the cast (as today), with its basis: a short ordered list of pictures and what each shows
```

- **A sketch needs no record of its own:** it is a picture in the store that no keyframe shows. That is why it can owe nothing.
- **Two keyframes may show one picture** with two framings. Changing the picture changes both, and loom2 says so before it does.
- **A shot** is today's shot record with a list of keyframes. A keyframe in a shot stands where a *shot key* stands today: a picture at a moment, with its clay.
- **What a model is given** is the framing, scaled to the clip's size. The picture itself is never cut.
- **Clay is made when it is asked for.** Today every new shot gets a scene, a draft and Post on the first day. Neighbouring keyframes of a shot share a scene; each keeps its own arrangement.
- **An older project** is opened as a copy: shots become keyframes, characters become the cast. The original stays as it is.

## 3. What has to be tried first

Five trials, one at a time on the card, on copies, each with its pass mark written before the run. The marks are proposals.

| # | Question | How | Passes when | If not | When |
| --- | --- | --- | --- | --- | --- |
| **T2** | **Which way keeps who *and* where?** | the same 8 keyframes made in five ways, with and without clay ([09 §6](09-consistency.md)) | right people in the right places in 8 of 8, and at least 6 of 8 "the same" to the author's eye | a LoRA for each main character (BQ9) | **first**, beside wave 1 |
| **T4** | Do the editor and the 3D view work in one window? | a 1920 × 1080 picture with ten layers, and its clay | turning the clay at 30 pictures a second or more, brush no slower than today | only one of the two is live; the other is a picture | in wave 1 |
| **T1** | Can the figures of a finished picture be read into poses? | **SAM 3D Body.** ComfyUI v0.39.0, which loom2 has, already holds the nodes. The weights are about 2.8 GB (2.0 GB in 8-bit). On 12 pictures: one person, two, sitting, from behind, cut by the frame, small in a wide view | visible joints within 5 % of the figure's height on at least 9 of 12, under a minute each, no fault on the card | posing by hand over the picture, as planned anyway | at the start of wave 3 |
| **T5** | Does a clip follow from one arrangement to the next? | two keyframes, 5 s, on the clay's depth, with and without the pictures as keys | both keyframes reached, one body throughout | the keyframes alone, or more of them | in wave 4 |

**T2 passed, 2026-12-29, for two of its ways** (D293): FLUX.2 dev shown the clay in its own colours, as a guide (C) or refined (D). Both had the right people in the right places in 8 of 8, and to the author's eye nobody looked like somebody else.
Basis pictures alone (A) had somebody twice in 4 of 8. So clay assets are part of the cast, and no LoRA is needed now. [10](10-the-trial.md) has the rest.

**T4 passed, 2026-12-29: both can be live in one window.** A 1920 × 1080 picture with ten layers on the left, the clay of two people and a pump on the right, on the author's 4K screen:

| | Mark | Measured |
| --- | --- | --- |
| The clay turned beside the open picture | at least 30 pictures a second, 95 of 100 frames within 33.3 ms | 643 a second, 1.8 ms, with the display's own rate switched off |
| The brush, mouse to picture, middle | at most 1 ms slower with the clay there | 6.0 ms without, 6.0 ms with |
| The brush, 95 of 100 | at most 1 ms slower | 7.0 ms without, 7.1 ms with |
| The clay put away and brought back five times | both still drawn, no error | yes |

While the clay turns, the brush takes 6.3 ms (8.5 ms for 95 of 100). The clay adds about 300 MB on the graphics card. At the screen's own rate everything follows the screen, which ran at 29 pictures a second: the clay
turns at 29 and the brush takes 39 ms, with or without the clay. Not measured: a clay with a full set around the people, and a graphics job running at the same time.

The first two runs were thrown away, both for mistakes in the check: the clay had covered the picture instead of standing beside it, then the added layers lay under the photograph. The check now stops unless both are seen.
The marks were not changed. The script is `scripts/t4_both_rig.py`.

T3 of the first version (a picture over the clay with the right person in the right place) is now part of T2.

**T1 passed on 2026-12-30**, 9 pictures of 12, about a second each ([12 §4](12-the-clay.md#4-the-trials-with-their-marks-written-before-the-run)).
**T1 moved.** The study first wanted it early, because every picture was to get a clay read from it. Now clay is made for a few keyframes and mostly arranged by hand or copied, so T1 decides about a help, not about
the plan. T2 took its place: consistency is what the storyboard stands on.

About T1: Meta's code and weights are under the [SAM License](https://github.com/facebookresearch/sam-3d-body), the family of licence loom2 already accepts for SAM 3
in `full`; it has to be read for the EU first (D17), with what the model was trained on in mind (D185). In a later ComfyUI version
[one of the two weight files is reported not to work](https://github.com/Comfy-Org/ComfyUI/issues/16494), so both would be tried. No report of it on
an AMD card was found.

## 4. The waves

Each ends with something the author makes with it. Nothing old is removed before the last wave.

| Wave | What | Done when the author has |
| --- | --- | --- |
| **1 · The storyboard** | Sketches, Board, *Keep*, framing, the editor, the making bar with basis pictures added by hand, the Bin, the menu bar, bringing pictures in, PDF, the list of all models, licences taken as accepted. T2 beside it, T4 | made many sketches and kept a board of six keyframes of their own |
| **2 · The cast** | clicking things, *Add to the cast*, the basis, the look, *Side by side*, *Redo in the picked keyframes*. From T2: a member of the cast can hold a clay asset beside its basis pictures, and the making bar can take the clay in its own colours (C and D) | changed a coat and had six keyframes agree |
| **3 · The clay** | bodies, models and sets out of the cast, arrangements made in the room itself, a keyframe cast on its place, basis pictures from any side. T1 | made a keyframe from behind or above that agrees with the others |
| **4 · The shot, moving** | one timeline; first *From the keyframes* without any clay, then the clay's movement; *Open as a graph*. T5 | made a first shot from two keyframes |
| **5 · The shot, finished** | finishing, frame fixes, voices, lip-sync, colour, several shots in one pass, *Layered* | finished that shot without leaving the room |
| **6 · The episode** | the board's track, fill from the board, today's cut | watched the whole board, one shot of it moving |
| **7 · Farewell** | today's interface goes; what was put off is asked about again; documentation | made one minute of film in the new version only |

**Where it stands (2026-12-28).** Wave 1 is built, beside today's version: *New version* in the top bar opens it, *File › Back to today's loom2* goes back. The Shot and Episode rooms say
that they are not built and lead to today's places. It is used on the same project as today's version; the copy of an older project (§2) comes with the wave that turns shots into keyframes.
T2 has run and is judged ([10](10-the-trial.md)).

**On 2026-12-29 the author asked for wave 2**, so it does not wait for their six keyframes. The masks of the picture editor were made easier to work with first (D294).
It was built in seven steps, 2a to 2g, all done on 2026-12-30 ([11](11-the-cast.md)): the records, the Cast view, picking a thing in a picture, names in the words, *Redo in the picked keyframes*, the clay behind a picture, and the look.
What the wave is done *with* is still the author's: a coat changed, and six keyframes that agree.

**Wave 3 was asked for the same day** and built in six steps, 3a to 3f, by 2026-12-31 ([12](12-the-clay.md)): a keyframe's own clay, *Read from the picture*, the basis pictures that fit a side, the clay of the cast made in the Cast, a picture cast on its place,
and the whole way once on the card. What the author found on the way changed the band and the way into editing (D298, D299, D301, D302; [13](13-runs-and-names.md)).

**Wave 4 was asked for on 2026-12-31** and is built in seven steps, 4a to 4g ([14](14-the-shot.md)): the shot out of keyframes with its timeline, the ways to a clip without clay, the clay that moves, clips that follow it, *Open as a graph*, and the way once on the card. T5 passed in half: both keyframes are reached,
but with the clay and both pictures held fully somebody was doubled for about a second; held by half, or the first alone, never (14 §4).

**The author's own six keyframes still matter most.** Three earlier reorganisations were judged from plans and pictures. This one should be judged by the author making six
keyframes. If they still get lost, the plan changes, whichever wave is being built then.

**Waves 3 and 4 keep their order.** They could have changed places if basis pictures alone had kept the storyboard together. T2 says they do not. From the keyframes to a clip still needs no clay.

## 5. Risks

| Risk | What is done about it |
| --- | --- |
| It becomes one more reshuffle | the keyframe is new, not only the rooms; wave 1 can be tried by itself, and what the author finds in it goes before the wave being built |
| Two interfaces to keep alive for a while | today's gets repairs only, no new features. The server serves both |
| The new version grows the same thicket | the seven rules in [03 §1](03-the-rooms.md), two of them as tests: ten entries in a right-click menu, no retired words |
| No way keeps both who and where | answered by T2 for two people, one place and one prop: C and D do. More people were not tried |
| Faithful pictures are slow (5 to 6½ minutes in T2, up to 10) | quick models for sketches; fewer basis pictures beside the coloured clay, which was not tried yet; several keyframes queued together |
| Reading figures fails on this card | nothing depends on it |
| A timeline with everything on it is as crowded as five tabs | empty tracks are not drawn, groups fold, tools follow what is shown |
| Features the author misses | [05](05-features-left-out.md) is the list to go through; today's version still has them |

## 6. Decisions it would replace

| Stays in force | Replaced once the new version takes over |
| --- | --- |
| Every setting in reach, tools not solutions (D269); mouse first (D32); one job on the card (D97); several ways to a result (D259, D260); places are background (D271); the Bin as the place for everything (D265, D268); *Layered* (D111); the node editors (D210); files are the truth (D10); every model rule | the eight tabs and their order (D157, D261, D265); World's Make · Edit · Clay (D197, D161); clay as the main road (D259 in part); Post and Frames as places (D204, D222); the start sheet (D262); the Flow (D85, D96); no marks for keep and reject (D122, in part: *Keep* puts a picture on the board, there is still no reject); the `open` build (D26) |

## 7. What happens to the plan of today

[05-open](../current/05-open.md) has two small things left. *A picture of another node for Clip from references* is answered by the cast and would not be built.
*Whether the prop model from four pictures can be made faster* is worth doing either way.

## 8. Licences while loom2 is being built

The author's answer to BQ7. Until the alpha, every model that waits for a licence tick counts as accepted and nothing asks. Today that is one model, H3 (`h3_licence_confirmed`, D193); the switch sits in one place so
that new ones follow it.

**At the alpha, before anyone else gets a copy, this has to be undone:** the ticks ask again, and H3's is a personal statement by the author (D192) that holds for nobody else. It stands on the list for the alpha together with the
question whether an `open` build is wanted.

What this does not change: Hunyuan3D stays out, because its licence leaves out the EU altogether; and files that a publisher hands out only to an account are still fetched with the author's own.
