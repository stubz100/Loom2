<!-- markdownlint-disable MD013 -->
# 12 · Wave 3: the clay, how it is built

Written 2026-12-30, before the building, from what the author asked for (BQ1–BQ10, D269, D298), what the trial showed ([10](10-the-trial.md)), what wave 2 left open ([11](11-the-cast.md)) and what loom2 already has.
**The wave is done when the author has made a keyframe from behind or above that agrees with the others** ([06 §4](06-how-to-build-it.md)).

## 1. What is kept, and where (D300)

**A keyframe can have an arrangement: a camera, and who and what stands where.** It is made only when the author asks for it. Most keyframes never get one.

**An arrangement is the record today's Clay already uses for a scene**, so the 3D view, the library, poses, sets, ground, sky, lights and the undo work in it as they are. Three things are different:

- it belongs to one keyframe, and does not show among today's scenes;
- nothing in it moves. It has no timeline. Movement comes with the Shot room (wave 4), which starts from the same arrangements;
- its picture has the project's format, because that is what a framing has.

**The picture and its clay agree through the framing.** What the arrangement's camera sees is what the framing shows. So *Both* lays the framed part of the picture exactly over the clay's camera, whatever shape the whole picture has.

**Neither changes the other by itself.** Moving somebody in the clay leaves the picture as it is. A picture drawn over the clay is one more sketch of the keyframe, until the author uses it.

**Copied, never shared.** Taking the clay of keyframe 1 for keyframe 5 makes a copy. Changing one leaves the other alone. The members of the cast in it are not copied: a new body of Mara shows in every arrangement she stands in, as today.

## 2. The screen

An open keyframe gets a switch, **Picture · Clay · Both**. With *Clay* or *Both*:

| Where | What |
| --- | --- |
| in the row above the picture | the switch; with *Both* a slider, for how much of the picture shows, or where the split runs; the camera's lens; *Copy from…*; *Draw over it…* |
| at the left | the clay's tools: pick, move, turn, size, path, draw, erase, snap |
| in the middle | the 3D view, looked at through the keyframe's camera or freely |
| at the right | *the keyframe* (its words, as always) · *picked* (everything about the thing picked) · *in it* (the list, with the eye and the lock) · *add* (the cast, blocks, ground and sky, pictures, lights) |
| underneath | the board, and the band, as with any open picture |

A **Clay** menu in the menu bar holds every command. No timeline, no recording, no passes: those are the Shot room's.

**A keyframe without clay** shows its picture and the ways to begin, side by side. None is hidden behind another, and each only makes the first arrangement, to be changed by hand:

| Way | What it does | Needs |
| --- | --- | --- |
| **Read from the picture** (built in 3b) | everybody in it in their pose, where they stand, seen by the camera the picture looks taken with; who is who, the tilt and the height of the camera can be said before | a picture with people in it; one short job |
| **Who is in the picture** | puts each member where their outline is: the feet on the floor, as far away as their height says. They stand; poses are set by hand. The lens and the camera's tilt are settings | outlines ([11 §1](11-the-cast.md)) |
| **Like another keyframe** | a copy of its arrangement | one that has clay |
| **A place** | the place's set, seen by its own camera | a place with a set |
| **From today's Clay** | a scene at one moment: where everybody is at that frame, without the movement | a scene |
| **Empty** | a floor and a camera | – |

## 3. In which order

Each step can be used by itself and is tested before the next.

| Step | What | Checked by |
| --- | --- | --- |
| **3a**, built | the record, the switch, the view, the ways to begin (without reading) | offline and browser tests, pictures |
| **T1** | can the figures of a finished picture be read into poses? | on the card, §4 |
| **3b**, built | *Read from the picture* (T1 passed), and one person's pose for a figure picked in the clay | T1's pictures again, through the room |
| **3c**, built | *Draw over it…*: the keyframe's own clay behind the next picture in one click, and the basis pictures that fit the side somebody is seen from | browser tests, §4 on the card |
| **3d** | the clay of the cast, made in the Cast: a character's *3D body* (standing pictures, body, skeleton, poses), a prop's *3D model*, a place's *Set*, *All round* and *Sky* | browser tests, pictures |
| **3e** | a keyframe's picture cast onto its place's set, and kept with the place; a basis picture from any side of a place or a prop too | browser tests |
| **3f** | the whole way once on the card: a keyframe from behind and one from above, of the trial's bookshop, that agree with the others | on the card, §4 |

T1 runs beside 3a, because a wait on the card costs no work.

## 4. The trials, with their marks written before the run

**T1, the figures read into poses.** SAM 3D Body, whose nodes the engine already holds, on 12 pictures: one person, two, sitting, from behind, cut by the frame, small in a wide view.

- *What is true* is marked by hand on each picture before the model has seen it: head, neck, shoulders, elbows, wrists, hips, knees, ankles, as far as one can see them.
- *A picture passes* when at least nine in ten of its visible joints lie within 5 % of the figure's height, for everybody in it.
- **The trial passes** at 9 pictures of 12, under a minute each, with no fault on the card. That is the mark of [06 §3](06-how-to-build-it.md).
- *Beside it, not a mark:* the same joints once loom2's own figure has taken the pose, because that is what the author will see.

**T1 passed, 2026-12-30: 9 of 12, with both sizes of the weights.** Everybody was found in every picture. The middle error of a joint is 1.3 to 3.6 % of the figure's height. A picture takes about a second; the first one 10 to 13 s, with loading. No fault on the card.

| Missed | Joints within the mark | What was off |
| --- | --- | --- |
| 07, small in a wide view | 10 of 12 | the hips, by 5 to 7 % |
| 08, from above | 17 of 22 | shoulders and elbows, by 5 to 9 % |
| 09, from behind | 15 of 18 | an elbow and the hips, by 5 to 7 % |

In the three misses the drawn skeletons lie inside the bodies; the hand-set marks sit on the cloth of coats and jumpers. That is an observation from the sheets and does not move the mark.
The 8-bit weights read as well as the large ones, are smaller and load faster, so they are the default and the others stay as a choice.

**The same joints on loom2's own figure** (3b, 2026-12-30; beside the mark): the twelve pictures read once more by loom2 itself, and its plain grey figure put where *Read from the picture* puts it. The middle error is 2.7 % of the figure's height; 84 % of the 195 joints lie within 5 % and 99 % within 10 %.
By T1's rule 6 of 12 pictures would pass. The figure has loom2's proportions, not the person's; the hips are off most (5.7 % in the middle), hand-set marks and joints not meaning quite the same point there.

**3c, from the side** (marks written 2026-12-30 before the run). In 2f a woman whose clay is seen from the side faced the camera ([11 §3](11-the-cast.md)). FLUX.2 dev, the clay as a guide, the bookshop:

- *The one that failed*, her clay alone, made once more with the same seed and her other sides left out: she is turned as the clay is.
- *Both seen from the side*: she and Walter face each other in profile; three seeds, three ways: all their basis pictures, only what fits (none of theirs shows a side, so the words alone), and a side view taken from their own clay with the rest left out.
  Turned as the clay is, within about 30°: at least 5 of 6 figures for each of the last two. The first way is counted beside them; if it does as well, the click is not needed.
- The same person in the same clothes: at least 5 of 6 with the view from the clay. With the words alone it is counted.

**3f, the whole way.** Two keyframes, one from behind and one from above, three seeds each, FLUX.2 dev with the clay as a guide, the place standing there as its set with a keyframe's picture cast on it.

- the right people in the right places in at least 5 of 6;
- the place agrees in at least 5 of 6: what stands left, right and behind them in the clay stands there in the picture;
- nobody stands *on* the furniture, as in 2 of the trial's 8 ([10 §2](10-the-trial.md#2-what-goes-wrong-with-each)).

The author judges the sheets. The numbers only say which ones to look at first.

**About the licence.** SAM 3D Body is under Meta's SAM License of 2025-11-19, read on 2026-12-30: worldwide, free of charge, no limit on earnings; for somebody in the EEA the other party is Meta Ireland; no military use. The same text is accepted for SAM 3
already. Its body model (MHR) is Apache 2.0. The weights are 2.8 GB, or 2.0 GB in 8-bit.

## 5. How the steps came out

### 3b, *Read from the picture* (2026-12-30)

- **One short job reads a picture**, and the reading stays with it: 22 s the first time, with loading, then about 2 s. It is asked for with a button; its settings are folded beside it (the lens if it is known, the words that find people, how many, how sure, the hands).
- **Before anything is made** the card shows the bones over the picture with a number on everybody. Who is who comes from the outlines and can be changed for each: a member, *Somebody else*, or *Leave out*. Very small ones, such as faces on portraits, are left out until asked for.
- **The camera is worked out from the people**: those who stand are upright, soles lie on a floor, one floor carries them all. How far it looks down and how high it stands are shown and can be typed over.
- **Whose height is known** (a member with a 3D body) stands as far away as that height says. Everybody else is as tall as the floor under their feet makes them, so a child comes out small.
- *Pose from the picture*, on a figure picked in the clay and in *Clay ▸ Pose*, gives it one person's pose and leaves where it stands and faces.

**On six keyframes whose clay is known** (2f's pictures, each drawn over an arrangement): the camera's tilt 0 to 10° off, its height 3 to 31 cm. How far away people stand is 16 % off in the middle and 81 % at worst; that says little where the picture itself had drawn them smaller than its clay (keyframes 5 and 6).
Laid over the picture, the clay lies well on all six: an arm that points, crossed arms, from behind, from above, a man half cut by the frame. Everybody was found in all six.

**What it does not do:** fingers (the clay keeps a model's own hands, D296), what people hold, and furniture; a prop of the cast stands where its outline is, if it has a 3D model.

### 3c, the basis pictures that fit the side somebody is seen from (2026-12-30)

- **Which picture fits which side** goes by what it says it shows. From the front: the front and the face. From the side: the side. From behind: from behind. A detail, or words of the author's own, fits every side.
- **The form of the clay says it in one line** for everybody in it whom the words name: how many of their basis pictures show another side, and whether one shows this one. Two buttons stand beside it. *Leave them out* takes the other sides out of this picture, and the same place then
  offers *Take them along*. *Take one from the clay* draws their own clay just as this camera sees it, turned and from above or below, and puts it into the basis of that version, with Undo. Somebody without clay, or a version that is final, gets *Show in the Cast* there.
- **Without clay it is the same choice**: a click on the name over the basis pictures, *Only those that show them ▸ from the front (2) · from the side (1) · from behind (1)*, with how many go. *Redo in the picked keyframes* has it beside its pictures, and so has *Change it…*.
- **Nothing is left out or added by itself**, and each picture can still be clicked in or out alone.
- ***Draw over it…*** was in 3a already: one click puts the keyframe's own clay behind the next picture. The form now also offers *Keyframe 3's words and model again*: what its picture was made with comes back into the band, and the clay stays behind it.

**On the card** (2026-12-30, 18:03 to 18:18; FLUX.2 dev, the clay as a guide, no look, one job at a time, no fault). All three marks of §4 are met. The reading is mine, by eye; the sheets are for the author to judge.

| Way | Turned as the clay is | Somebody there twice | The same people and clothes | Seconds a picture |
| --- | --- | --- | --- | --- |
| *2f's picture again*, her clay alone, the same seed, the other sides left out | 1 of 1; in 2f she faced the camera | no | yes | 77 |
| both from the side, all their basis pictures | 5 of 6 figures | **in 2 of 3 pictures** | not counted | 144 to 151 |
| both from the side, only what fits: here the words alone | 6 of 6 | none of 3 | 6 of 6 | 56 to 62 |
| both from the side, a side view from their own clay | 6 of 6 | none of 3 | 6 of 6 | 78 to 85 |

- **The clay already turned them.** With every basis picture going along, 5 of 6 were turned as well. What went wrong there was something else: they stood in the picture a second time, from behind, much as their basis picture *from behind* shows them.
- **So the same line is said about somebody who faces the camera**, when a picture from behind goes along. That was added after the run and was not itself run.
- **It is a lead, not a proof.** Three seeds of one arrangement say little about other keyframes; 3f runs both ways again.
- In *2f's picture again* her head is turned a little towards the viewer; her body stands as the clay does.
- The first two runs were spoiled: the look of the copied project went along with the request. Their pictures are kept apart and count for nothing; the script now stops when a look goes along.

## 6. What this wave leaves alone

- **Movement**: keys, motions, paths walked, the animatic, guides for clips (wave 4).
- **View layers** and everything of *Layered* (wave 5).
- **Fingers that bend on the model's own hands** (`05-open`).
- Today's World and Clay stay as they are and open the same records.
