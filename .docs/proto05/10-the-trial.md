<!-- markdownlint-disable MD013 -->
# 10 · The trial: which way keeps who and where

> **Judge the eight sheets before reading on.** This page says which way made which picture. The sheets are in `engine/spikes/out/t2/blind/`, on the author's machine only.

Run 2026-12-28 18:53 (the basis pictures; the keyframes from 19:27) to 2026-12-29 00:28, one job at a time, no fault. The plan and the pass marks are in [09 §6](09-consistency.md#6-the-trial-that-decides) and were set before the first picture.

## 1. The result

**Half decided.** The mark has two parts. The first can be counted: the right people, once each, on their own side, in 8 of 8. The second is the author's eye: "the same person, the same coat" in at least 6 of 8.
**The author's eye is still owed**, so no way has passed yet.

| Way | Right people, right sides | Her face ≥ 0.45 | His face ≥ 0.45 | Time a keyframe, middle (least to most) |
| --- | --- | --- | --- | --- |
| **A** words and basis, FLUX.2 dev | 4 of 8 | 3 of 6 | 7 of 7 | 5 min 13 s (1 min 47 s to 15 min 9 s) |
| **B** grey clay, Klein | 6 of 8 | 0 of 6 | 1 of 7 | 30 s |
| **C** coloured clay and basis, FLUX.2 dev | **8 of 8** | 3 of 6 | 6 of 7 | 6 min 29 s (2 min 4 s to 9 min 41 s) |
| **Ck** coloured clay and basis, Klein | 7 of 8 | 0 of 6 | 1 of 7 | 28 s |
| **D** coloured clay refined, FLUX.2 dev, strength 0.85 | **8 of 8** | 4 of 6 | 7 of 7 | 5 min 11 s (1 min 46 s to 8 min 45 s) |
| **E** B, then each person redone, FLUX.2 dev | 4 of 8 | 3 of 6 | 6 of 7 | 19 min 19 s (9 min 52 s to 21 min 17 s) |

The people were counted by eye, by the agent that ran the trial and knew which way was which. The face is measured against each person's close-up, in the keyframes where the face is seen: six for her, seven for him. The
close-ups look into the camera and most keyframes do not, so a low number for a turned head does not prove another person.

**So: only the two ways that show FLUX.2 dev the clay in its own colours (C and D) put the right people in the right places every time.** Which of the two, or whether either is good enough, is the author's to say.

## 2. What goes wrong with each

| Way | What was seen |
| --- | --- |
| **A** | adds a person: him twice in 1, 3 and 5, her a second time in 6. Poses come from the words alone, so they are only near (7) |
| **B** | him twice in 5, her twice in 8. Faces and clothes only roughly: her coat turns brown in warm light |
| **C** | nobody added, nobody missing. Steps back from a close picture: 5 shows him from the thighs up, 6 is no longer over the shoulder. Follows the clay's poses best of the FLUX.2 dev ways. The bookshop of the basis picture is recognisable in 6 of 8 |
| **Ck** | him twice in 5, a third arm in 2, half of the shop left as grey ground in 7 and 8 |
| **D** | **keeps part of the clay's grey ground in 6 of 8** (1, 2, 3, 6, 7, 8). Closest to the camera asked for: the only single close-up in 5. Loses poses: he points with both hands in 2, and both face the front in 7. In 8 the pump stands between the two instead of behind him |
| **E** | her twice in 1 and 3. In 5 and 8 the extra person was in B's picture already and stayed |

## 3. What this means for the plan

FLUX.2 dev also tends to turn heads towards the camera, whichever way it is used: in 4 the clay's two people look at each other, and in A, C and D they look at us. The words
for 4 did not say where they look, so A could not know.

If the author's eye passes C or D, the second row of the table in [09 §6](09-consistency.md#6-the-trial-that-decides) holds: **clay assets become part of the cast**, and waves 3 and 4 stay in their order. If it passes
neither, a LoRA for each main character is tried next (BQ9).

Two things to try before choosing between C and D. Neither has been tried:

- **The place in the clay.** The clay had no room behind the people, only grey, because the project has no bookshop set. That is where D fails. A place's picture cast onto its set (D283) would give both ways the real room to start from.
- **The camera for C.** It keeps the sides and loses the distance.

## 4. Time and basis pictures

FLUX.2 dev at 1280 × 720 and 8 steps, A, C and D together, the coloured clay counted as a picture in C: with three to five pictures a keyframe took 3 min 6 s in the middle (1 min 46 s to 6 min 15 s), with six or seven
8 min 25 s (4 min 9 s to 15 min 9 s). So past five pictures it is about two to three times slower, and not steady: two keyframes with the same six pictures took 15 and 8½ minutes. Klein took 25 to 35 s whatever it was given
(its first picture 52 s, with the model still loading).

The trial took 4 h 49 min on the card, not the two to three hours planned. E alone took 2 h 26 min: redoing one person takes about ten minutes.

## 5. How far to trust it

- **One seed, one picture a cell.** A second seed can move any row by one or two.
- **E was not given its best chance.** The outline to redo came from the clay, and B had not put her exactly there in 1 and 3, so the new woman was drawn beside the old one. An outline picked in B's own picture may avoid that.
- **D's strength was chosen on keyframe 1**, from 0.60, 0.75 and 0.85, before the main run. The two lower ones kept the grey ground entirely.
- **The ways did not get the same number of pictures.** A and D got 3 to 6 basis pictures, C the same and the coloured clay, B and Ck three beside the clay, because Klein takes fewer.
- **The clay itself has faults**: his raised arm smears, there is a lump behind his cap from behind (6), her crossed arms hold the hands before her face (2). The models mostly drew over them.
- One thing was changed before any run: her turn in keyframe 8, from 200 to −60 degrees. One basis picture was added: his close-up, because his first portrait came out as a whole figure.
- Keyframes 1 and 2 by A, and probably 6, were timed while tests ran beside them. The first A picture failed on a mistake in the script and was made again. The card's memory use was not recorded.

The script is `scripts/t2_consistency_rig.py`; `read` makes the numbers and the sheets again from the pictures.
