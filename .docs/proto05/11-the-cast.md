<!-- markdownlint-disable MD013 -->
# 11 · Wave 2: the cast, how it is built

Written 2026-12-29, before the building, from what the author asked for (BQ1–BQ10), what the trial showed ([10](10-the-trial.md)) and what loom2 already has.
**The wave is done when the author has changed a coat and had six keyframes agree** ([06 §4](06-how-to-build-it.md)).

## 1. What is kept, and where (D295)

**A member of the cast is the character, prop or place loom2 has already.** Nothing is copied or converted: whoever is in World today is in the Cast, and the other way round.
A *version* is one state of a member: *Mara, raincoat*.

**The basis is a list of its own on each version**, in the order the models get it. Each picture says what it shows (the face, from the front, from the side, from behind, a detail, or the author's own words) and where it came from.
A version nobody has chosen a basis for goes on as today: its reference pictures are used. Once a basis is chosen, only that is shown to the models, in both interfaces.

**Who is in a picture is kept with the picture**, not with the keyframe, because the keyframe can show another picture tomorrow. For each member in it:

| Kept | Why |
| --- | --- |
| who, and in which version | *Side by side*, *Redo* |
| the basis pictures and the words they were made with | to see later that it was made with an older one |
| the outline, in the picture's own size | to cut them out, and to redo only them |
| how loom2 knows: said by the author, made with the name in the words, or redone | a guess is never shown as a fact |

A new version of the same picture (*Save*, in the editor) takes this along when its size is the same.

**"Made with an older one"** is shown when one of these is true, and says which:

- a basis picture it was made from is no longer in the basis;
- the keyframe is asked to show another version of the member than the one in the picture;
- the member's words have changed since.

Adding a picture to the basis marks nothing. Otherwise every new view of Mara's back would mark the whole board. *Leave them as they are* takes the mark off until something changes again.

## 2. The tools

Each is a button with its model and all its settings behind a fold (D269). Nothing starts by itself.

| Tool | Where | What it does |
| --- | --- | --- |
| **Pick a thing** | tools of an open picture | a click finds the outline of what is there (SAM 3), another click adds to it or takes away. Any other way of selecting leads to the same place: lasso, smart select, brush, quick mask |
| **What to do with it** | a small bar at the foot of the picture, and the right-click menu | *Add to the cast… · This is … · Make this one … · Change it · Take it out · Onto its own layer* |
| **Add to the cast…** | there, and in the Cast | a new member, a new version of one, or one more basis picture. Cut out on a plain ground, or left in its surroundings; the ground's colour and the margin can be set |
| **This is …** | there, and in *Side by side* | says who somebody in the picture is. No picture is made |
| **Make this one …** | there | the person inside the outline becomes that member, from their basis |
| **@Mara** in the words | the making bar | brings her basis along; the bar shows which pictures go and what they cost in time, and each can be taken out |
| **Side by side** | the Cast | the member, cut out of every keyframe they are in |
| **Find them** | *Side by side* | looks for the member's outline in the keyframes that were made with the name but have none yet |
| **Redo in the picked keyframes** | *Side by side* | one job for each keyframe. The new picture lands among the keyframe's sketches and beside the old one; *Use it* puts it on the board |
| **The way of making** | the making bar | words and basis · the coloured clay as a guide (C) · the coloured clay refined (D). The clay comes from a scene and camera of today's Clay until wave 3 brings arrangements into the room |
| **The look** | the Cast's second list | one style for the board: words, a picture, LoRA files, a grade. A keyframe can be left out of it |

**Redo does not put its result on the board by itself.** The trial redid the people in eight keyframes, and in two of them the new woman was drawn beside the old one ([10 §5](10-the-trial.md#5-how-far-to-trust-it)). So the author looks first; *Use all the new ones* is one click when they are good.

## 3. In which order

Each step can be used by itself, and is tested before the next. **2a to 2d are built** (2026-12-29).

| Step | What | Checked by |
| --- | --- | --- |
| **2a** | the records: basis, who is in a picture, the marks | offline tests |
| **2b** | the Cast as the third view: the list, one member, *Side by side*, the basis, the versions, the sheet of words | browser tests, pictures |
| **2c** | picking a thing in a picture, and what to do with it | browser tests; SAM 3 on the card |
| **2d** | `@Mara` in the making bar, with the basis pictures that go along | browser tests |
| **2e** | *Redo in the picked keyframes*, *Make this one …* | on the card: one coat changed in six keyframes, with FLUX.2 dev and with Klein |
| **2f** | the coloured clay in the making bar, C and D; the member's clay shown beside the basis, and a basis picture taken from it | on the card, the same keyframes as the trial's |
| **2g** | the look | browser tests, pictures |

### What 2b has

- *Cast* beside *Sketches* and *Board*, and a **Cast** menu. Somebody new comes in by name, or from any picture: right-click, *Add to the cast*.
- *Side by side* shows a member in every keyframe they are in, in the order of the board. Somebody who was only *said* to be in a picture shows as the whole picture until an outline is given (2c).
- The basis takes pictures from the Sketches, the board, the Bin or the disk, by click or by dragging. Their order counts: a model that takes only a few gets the first ones. *Save* on an opened basis picture puts the new one in its place, with *Undo*.
- A keyframe says *who is in it* and can ask for another version of them; the picture then says *should be: soaked*.
- *Make a picture with Mara* puts her name into the words of the making bar, in the version on the screen. Her basis goes along (2d).
- A character's height is left to wave 3, with the clay body it belongs to. A prop's is there.

### What 2c has

- **Pick a thing** is the click tool of an open picture. A click finds the outline, another adds to it, *click leaves it out* (or Alt) takes away. *At every click* can be switched off: then click first and look
  afterwards. Words work too, and every setting of the looking is behind *settings* in the same row.
- **The bar is at the foot of the picture**, where the mask's bar is, not at the selection as planned: there it covered what had been picked. It comes for any selection, from the lasso or the quick mask as well.
  *This is … · Add to the cast… · Change it… · Take it out… · Onto its own layer*, and the same in the right-click menu and the *Select* menu.
- **Add to the cast…** opens its form in the right column, so the picture stays free: somebody new, a new version or one more basis picture; cut out on a plain ground or with what is around it; the ground's colour; the margin.
- **The Cast is beside the layers** of an open picture: who is in it, *This is Mara*, and her basis pictures to drag in. *This is …* keeps the outline, so *Side by side* shows her cut out.
- *Change it…* and *Take it out…* only open their settings. *Make this one …* comes with 2e, and until then nothing on the screen promises it.

**Measured on the card** (SAM 3, the eight pictures of the trial, 17 people and pumps, `scripts/pick_rig.py`). *Whole* means the outline and a box drawn by eye agree for 70 % or more, set before the first run.

| | with two passes, as before | with one pass, now |
| --- | --- | --- |
| one click in the middle | 1 of 17 | 10 of 17 |
| three clicks: head, middle, foot | 3 of 17 | 14 of 17 |
| a box dragged around it | 4 of 17 | **17 of 17** |

- **Two passes were the engine's own starting value, and wrong for clicks.** The second pass sees only the first one's outline, not the click: it left specks all over the picture and lost parts. (The specks also stretch the measured box, so the left column is harsher than the eye would be.) loom2 starts with one now, in today's version too;
  the setting stays (0 to 5). Looking by words gives the same outline at none, one or two.
- **One click can mean a part.** On the old man it found only the jumper in six of eight pictures, which is a fair answer to that click. A box around him is the sure way, and the ? beside the tool says so.
- *person* finds one person; *person:3* found everyone in all eight pictures, and in two of them a small spot that is nobody.
- An outline takes 0.8 s, the first after a start 15 to 32 s.
- A speck that is left does not stretch a cut-out any more: a separate piece under half a percent of the outline does not count for its box.

### What 2d has

- **`@` in the words** opens the list of the cast above the words: letters narrow it, the arrow keys and *Enter* or a click take a name. The small **@** beside the model does the same by the mouse, and so does the *Make* menu.
  A name typed in full counts as well. The words are the only place that says who is in the picture: take the name out, and their pictures go with it.
- **Under the words, a row for each one named**: their version, and the basis pictures. A framed one goes along; a click leaves it out of this picture (crossed through), another takes it back. One that does not go says why: it is a basis
  picture of the bar already, or the model takes no more.
- **The name's own menu**: which version they are in this picture, all their pictures again, only the name without them, and the way to the Cast. Over an open keyframe that asks for a version, that version is taken.
- **What it costs.** The time reads in minutes when it is long, and says how much of it is for the basis pictures. FLUX.2 dev holds about six or seven at 1024 px beside itself; with eight, one picture is reckoned at 17 minutes instead of 3.
  The bar then says *too many for the card* and offers *read them at 768 px*. That is the size under *Basis pictures* in the settings, and counts as changed.
- *More like this* brings the people back in the version, and without the pictures, the first one was made with.

## 4. What wave 2 leaves for later

- Making the clay bodies, models and sets in this room, and arranging them: wave 3. Until then those offers lead to today's World and Clay, and say so.
- Telling by itself who somebody in a picture is. loom2 has a face score, which works from the front only; the author says it with one click.
- The note about somebody standing there twice ([10 §3](10-the-trial.md#3-what-this-means-for-the-plan)) is tried in 2e, where the outlines are looked for anyway. It stays a note.
