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

Each step can be used by itself, and is tested before the next. **2a to 2g are built** (2026-12-30). 2f missed two of its marks on the card; that was put to the author, who said to go on, so it is taken as it is. 2g met its marks after a look's pictures were no longer shown to the models by themselves (D297).

| Step | What | Checked by |
| --- | --- | --- |
| **2a** | the records: basis, who is in a picture, the marks | offline tests |
| **2b** | the Cast as the third view: the list, one member, *Side by side*, the basis, the versions, the sheet of words | browser tests, pictures |
| **2c** | picking a thing in a picture, and what to do with it | browser tests; SAM 3 on the card |
| **2d** | `@Mara` in the making bar, with the basis pictures that go along | browser tests |
| **2e** | *Redo in the picked keyframes*, *Make this one …* | on the card: one coat changed in six keyframes. Klein 5 of 6, FLUX.2 dev 2 of 6 |
| **2f** | the coloured clay in the making bar, C and D; the member's clay shown beside the basis, and a basis picture taken from it | on the card, the same keyframes as the trial's. A guide 7 of 8, painted over 6 of 8 (the mark is 7) |
| **2g** | the look | browser tests; on the card, 4 new pictures and 6 made again: the look in all ten, the place kept in all six |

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

### How 2e is built (planned 2026-12-29, before the code)

- **One set of settings for both tools.** *Redo in the picked keyframes…* and *Make this one …* paint inside an outline from the member's basis pictures. They share one form: the model, the sentence the model is told, which basis pictures go, how many, and
  everything the painting takes. The form opens at the right; only its button starts a run.
- **The sentence is the author's.** It starts with a proposal, with the name, the look and the pictures' numbers put in for *{who}*, *{looks}* and *{pictures}*. The form shows it as it will be sent.
- **Redo works on a copy.** Each keyframe's picture becomes a working picture of its own, with the outline as its selection. What comes back is a new picture among the keyframe's sketches. It notes the version, the basis, the words and which picture
  it was made from. Everything outside the outline (and what it was grown by) stays as it was, and everybody else in it keeps their outline.
- **The version** is the one the keyframe asks for, else the one the picture shows; the form can say another for all of them. *Use it* then also makes the keyframe ask for that one, where it asked for something else.
- ***Make this one …*** runs on the open picture. The result is a layer like any other change there, and *Save* notes who it is, for the layer that is left visible.
- ***@Mara* in the words of *Change it…*** brings her basis along as well, as in the making bar.
- ***Find them…*** looks by words in the keyframes where they have no outline yet, and inside the outline where there is one, which is also how the outline of a redone one is made to fit a longer coat. Words and settings are in its form. A wrong one goes with *That is
  not them*, and the picture stays.

**The test on the card, set before the first run.** Six keyframes of the trial with the woman in them, all made by way C: 1, 2, 3 (from behind), 4 (from above), 6 (over his shoulder) and 8 (she crouches). Her outline is found with *Find them*. Her raincoat is black there;
her new version *red raincoat* gets basis pictures of her in a red one. Then the redo with Klein, and with FLUX.2 dev, one seed, on a copy of the trial's project. A keyframe passes when all four hold:

1. the raincoat is red, and nothing of the black one is left;
2. she is there once;
3. it is still her, in the pose and at the size she had (by eye);
4. outside the grown outline no pixel differs.

**The mark for a model: at least 5 of 6.** The author's eye decides on 1 to 3 in the end; the count is a first reading by the agent, and says so.

### What 2e has

- **Redo in the picked keyframes…** in *Side by side*: pick the tiles, open the form, look at what each keyframe will be given, start it. One new picture for each keyframe, or up to four. The new one stands beside the old one with *Use it* and a cross
  that stops offering it. Both ways it stays among the keyframe's sketches. *Use all the new ones* takes them together, and *Undo* brings the old ones back.
- **Find them…** in the same place. *Side by side* says in how many keyframes it is not known where somebody is. After a redo the new outline is looked for by itself, unless that is switched off in the form.
- **Make this one ▸** in the bar of a picked thing, in the right-click menu and in the *Select* menu. The same form, with the result as a layer.
- **`@` in the words of *Change it…*** with the same list and the same row of basis pictures as the making bar.
- **The form** keeps the author's settings between uses and marks what differs from the start. *As the model gets it* shows the sentence with the name, the look and the pictures' numbers put in. A keyframe that cannot be done says why, and the others go ahead.
- **Somebody known to be in a picture, nobody knew where**: when a place in it is made into her, that is where she is. She is not noted a second time.

### What the card said about 2e (2026-12-29)

Her black raincoat was changed for a red one, with three basis pictures of her in it (face, front, from behind). The count is a first reading by the agent; the author's eye decides.

| Keyframe | Klein 9B | FLUX.2 dev |
| --- | --- | --- |
| 1, facing each other | passes | fails: her head turns to the camera |
| 2, sides crossed | passes (she looks into the camera now) | fails: her arms are not crossed any more |
| 3, from behind | fails: she faces the camera, and is smaller | fails: the same |
| 4, from above | passes (a faint red glow on the floor) | passes |
| 6, over his shoulder | passes | passes |
| 8, she crouches | passes | fails: she stands, and is smaller |
| **of 6, the mark is 5** | **5** | **2** |
| each picture | 98 to 113 s | 644 to 753 s |

- **Klein is the model to start with, and it is the one the form starts with.** It keeps the pose, FLUX.2 dev makes a new one. In a new picture it is the other way round: there FLUX.2 dev holds people best ([10](10-the-trial.md)).
- **Outside the outline nothing changed**, not by one pixel, in all twelve.
- **Somebody seen from behind needs only the view from behind.** Keyframe 3 was made again with the two pictures of her face left out: Klein got it right (73 s), FLUX.2 dev turned her round again (448 s). This was a second try and does not count towards the mark.
- ***Find them*** found her in all six with *woman in a black raincoat*, in 13 s together.
- **Somebody there twice** can be seen by counting. SAM 3, asked for *person*, up to eight of them, at least a fifth as tall as the tallest, found all 11 doubles the author had named in the trial's 48 pictures and named no other, in 13 s together.
  It has to know how many people there should be; in loom2 that is who is named in the words. The note itself is not built yet.
- **The time** was announced as 28 s, because basis pictures were not counted for a change. They are now, and after two runs of the same kind loom2 goes by what those took.

### How 2f is built (planned 2026-12-29, before the code)

- **The clay is one more thing the making bar can be given.** A picture of an arrangement in its own colours goes with the words. The bar shows it as the first tile of its row. A small button and *Make ▸ Clay behind it…* open its form at the right; only *Make* starts a run.
- **Two ways, the author picks** (D293). *As a guide*: the model is shown the clay picture first, then the basis pictures, and paints a new picture (the trial's C, the one the form starts with). *Painted over*: the model starts from the clay picture itself and changes it
  by an amount the author sets (the trial's D). The form offers only what the picked model can do, and says why where it cannot.
- **The sentence is the author's**, as in 2e: it starts with a proposal, *{who}* stands for the names from left to right as the camera sees them, and the form shows it as it will be sent.
- **Which clay.** Any arrangement of today's *Clay*, with its camera and its frame, or one member's clay alone (below). The picture is drawn when it is needed, in the shape the bar is set to; the ground's colour and whether the arrangement's own background shows are
  settings. *More like this* brings the clay picture back as it was, and offers to draw it again.
- **Who is in the clay but not in the words** is said, with a click that puts the name in. Nothing is added unasked. Somebody turned away from the camera is said too, with a click that leaves their face pictures out (what 2e found).
- **A member's clay beside their basis**, in the *Cast*: it turns by dragging and by buttons. *Into the basis* takes the view as a basis picture. *Behind a picture…* takes it into the bar as the clay.
- **The note about somebody standing there twice.** SAM 3 counts whole figures in a picture, and the number is held against how many characters its words name. More than that is said as a small note on the picture, with *That is right* to take the note away. *Count the people…* does it
  for picked pictures, a switch in the settings of the making does it after each new one. The words, the least height and the threshold are settings. It stays a note: nothing is mended or thrown away.

**The test on the card, set before the first run.** On a copy of the trial's project, through the bar's own path, one job at a time, FLUX.2 dev with the trial's seed and basis pictures:

1. *The same as the trial:* the request the bar makes for way C equals the trial's, node by node, for each of its 8 keyframes, and the same for D (offline, no card). The coloured clay the bar draws matches the trial's pictures of the same arrangements (mean difference below 2 of 255).
2. *C and D, the same 8 keyframes:* the right people in the right places in **at least 7 of 8** for each way (the trial had 8 of 8 for both), nobody lost, and at least 6 of 8 the same person in the same clothes, by eye.
3. *Seen from behind:* keyframe 3 once more with the face pictures left out by the form's click: she is seen from behind.
4. *A member's clay alone:* her clay from behind and from the side as the guide, 2 pictures: turned as the clay is, 2 of 2.
5. *The count* on all pictures of this test and the trial's 48: every double by eye is found, at most 1 in 20 of the others is noted wrongly.

The count by eye is a first reading by the agent; the author's eye decides.

### What 2f has

- **Clay behind it…**: a small button beside `@` in the making bar, and the same in the *Make* menu. Its form stands at the right in every view. *Which clay* lists the arrangements of today's *Clay* and, under them, everybody in the cast who has clay of their own.
  The clay is the first tile of the bar's row; its cross takes it away again.
- **The form** shows the clay as the model will be shown it, with the camera and, for an arrangement in which something moves, the frame. Under it stands who is in it from left to right and who is seen from the side or from behind.
  *Name Walter* puts a name into the words that is not there yet. *Leave Mara's face pictures out* is offered when she is seen from behind.
- **A guide or painted over**, with the sentence, how much is painted over, the ground's colour and the arrangement's own background as settings. They stay for the next clay. What the picked model cannot do is grey and says why.
- **The clay picture** is drawn when *Make* is pressed, at the size of the new picture, from the arrangement as it is saved. It is kept with the project but is not one more sketch. *More like this* brings back the very same one, and *Draw it again* takes the arrangement as it is now.
- **Clay in the *Cast***, under the basis: *Show* opens it. It turns by dragging, the wheel goes closer, and buttons turn it to the front, the side, from behind and from above. *This side into the basis* and *Behind a new picture…* take it as it is turned.
- **Count the people…** in the *Image* menu and in a picture's right-click menu, for one picture or many. *count them in every new picture* stands in the same form and among the settings of the making. A picture with more people than its words name says so in its corner
  (*3 people, 2 named*); a click offers *That is right*, *Count them again* and *How they are counted…*. A picture whose words name nobody gets no note: there is nothing to hold the number against.
- **How somebody looks is said once**, in the words, right after their name: *On the left Mara, a wiry courier in a grey coat, reads*. The basis pictures only say whose they are and what they show. Since 2d the whole look was repeated with every basis picture, and that drew people twice (below).
  Somebody whose name is not in the words, and a change to a picture, keep the look beside the pictures as before.
- **Say what each basis picture shows** is a setting in the form. It starts switched on for a guide and off for painted over, because the test below came out that way.

### What the card said about the wording (2026-12-29, before the real test)

The first four pictures of the test did not hold up: in keyframe 1 she stood there twice as a guide, and painted over, the bookshop was gone. The run was stopped there; its pictures are kept beside the new ones. The requests held the same as the trial's, except that
loom2 said the whole look with every basis picture. So the ways of saying it were tried on keyframe 1, at 960 × 544, with the rule set before each round.

| Where the look is said | As a guide: somebody there twice | Painted over |
| --- | --- | --- |
| with every basis picture (since 2d) | 1 of 3 | 1 of 1 fell into panels |
| with the first one only | 1 of 3 | 1 of 1 fell into panels |
| **once, in the words** | **0 of 3** | 1 of 3 fell into panels |
| once in the words, and nothing about the pictures | not tried | **3 of 3 whole**, both in their places |

These are small numbers: as a guide only one seed of three told the ways apart. But both winners are also how the trial's own requests were made. In one of the three whole pictures she stands much closer to the camera than in the clay.

**Named twice is drawn twice.** That was not all. In the next round Walter stood there twice in keyframe 5, she did in keyframe 6 painted over, and in 7 she had three hands. The proposed sentence about the clay ended with the names from left to right (*From left to right in image 1: Walter*),
which the trial never said, and the author's words name everybody already. Without it, and with nothing else changed, 5 and 6 painted over were whole again; 5 as a guide was not. The names are out of the proposal. *{who}* can still be written there, and the ? beside the sentence says when not to.
What the bar really sends is now held against the trial's request for each of the 16 pictures.

**The words about somebody can weigh as much as the clay.** Two more pictures failed: in keyframe 3, seen from behind, she turned her face to us, and keyframe 7 painted over fell into panels, with a third arm on her. Two things were left that the trial had otherwise, and each was tried alone on the same seed:

| Changed | 3 as a guide | 5 as a guide | 7 painted over |
| --- | --- | --- | --- |
| nothing | her face turned to us | Walter twice | panels, a third arm |
| the pictures in the trial's order (the people, the place, their faces) | the same | the same | worse: she is there twice |
| **her and the pump described in the trial's words** | **seen from behind** | not tried, he has the trial's words | **whole, two arms** |

In this project her page says *a sneaky look … piercing eyes*, and the pump's lists every part of it. In these two pictures the words made the difference; keyframe 7 had come out the same wrong way three times before. It is not a cure for everything: the same change brought her twice into keyframe 6 painted over, which had been right (below).
The test copy now describes them as the trial did, because the test is about the clay; the order of the pictures stayed as it is. For work on real keyframes this is worth knowing: a basis picture can be left out of one picture with a click, the words about somebody cannot (`05-open`).

### What the card said about 2f (2026-12-30)

19 pictures through the bar's own path, FLUX.2 dev, the trial's seed and basis pictures, the clay with the models' own hands, her and the pump described as in the trial. One job at a time, no fault.

| Mark, set before the first run | Wanted | Came out | |
| --- | --- | --- | --- |
| 1 · the bar's request against the trial's | the same | 14 of 16, beside the names and the order of the pictures; in 2 one comma more | nearly |
| 1 · the clay picture against the trial's | below 2 of 255 | up to 5.4 (0.0 with the old hands) | missed, on purpose (D296) |
| 2 · a guide: the right people in the right places | 7 of 8 | **7 of 8**; in 5 Walter stands there twice | met |
| 2 · painted over: the same | 7 of 8 | **6 of 8**; in 2 and 6 she stands there twice | **missed** |
| 2 · the same person in the same clothes | 6 of 8 each | 8 of 8 each | met |
| 3 · keyframe 3 without her face pictures | seen from behind | seen from behind; this time with all her pictures too | met |
| 4 · her clay alone, turned as the clay is | 2 of 2 | **1 of 2**; from behind yes, from the side she faces the camera | **missed** |
| 5 · the count: doubles found | all | **14 of 14** | met |
| 5 · the count: others noted wrongly | at most 1 in 20 | 0 of 53 | met |

The reading by eye is the agent's; the author's decides.

- **Nobody was lost, and nobody looks like somebody else.** What goes wrong is one kind of thing: somebody stands there twice.
- **Which picture it happens to changes with every small change of the request.** Keyframe 6 painted over was wrong, then right with the names said once, then wrong again with the trial's words; keyframe 2 painted over had been right twice before. So one seed per keyframe is too few to tell 8 of 8 (the trial) from 6 of 8 (now),
  and wording is not the thing to turn any further. How often it really happens painted over needs several seeds of each keyframe: 24 pictures, about an hour and a quarter.
- **loom2 finds it.** The count found every double in these 19 pictures and the trial's 48, and noted nobody wrongly. 67 pictures took 28 s, about 0.4 s each. So a double can be seen at a glance and made again; counting after each new picture is a switch, off for now.
- **From the side** the form says so but offers nothing. *Leave Mara's face pictures out* is only offered for somebody seen from behind. The same click for somebody seen from the side is the first thing to try; not built, not tried. (Built and tried in wave 3, step 3c: [12 §5](12-the-clay.md#5-how-the-steps-came-out).)
- 95 to 548 s a picture, most of them 2 to 4 minutes.

### The clay's hands and feet (D296, 2026-12-29)

While the pictures were being made the author saw it: the clay's hands were torn at the wrist, and some of the new pictures showed it too. The cause was not the models. Their own hands are whole, with separate fingers. loom2 folded each of them into the skeleton's wrist
and put the mannequin's hand on instead; and because the skeleton is read from a flat picture, that wrist lay up to 22 cm behind the model's real one, which pulled the sleeve into fans.

- **The model keeps its own hands and feet as they were made.** The hands go with the forearm, the feet with the shin, and the arms are bound where the model really has them.
- **The price:** fingers, the ankle and the ball of the foot do not bend. For a picture from the clay that hardly matters; for an animation it can.
- **The fitted ones are still there as two settings**, switched off: *the model's own hands* and *the model's own feet* in the racks of today's *Skeleton* bench. Switched to the fitted ones, the model's hand is now cut off flat inside the sleeve and no longer folded.
- The whole test was made again with these hands. What had been made before is kept beside it (`old_hands`).

### How 2g is built (planned 2026-12-30, before the code)

- **A look is a style of today's World ▸ Look** with more in it. It had a name and words; it gets pictures, LoRA files with their strengths, a grade, and the sentence the models are told about its pictures. The styles there are stay, and today's version goes on showing their name and words.
  The style with the star is **the board's look**; none is possible too.
- **The Cast gets a second list, *Looks*.** A look's page shows its pictures in order (from the Sketches, the board, the Bin or the disk), the words, the sentence, the LoRA files, the grade, and in the middle the board's keyframes with what each was made with: this look, an older state of it, or without it.
- **In the making bar a look is a tile of its own.** A click opens its parts: words, pictures, LoRA files; each can be left out of this picture, and its cross leaves the whole look out. What the picked model cannot take says why: a LoRA file made for another model, pictures where the model takes none.
- **The look's pictures go last** among the pictures the model is shown, and their places are kept free: basis pictures that no longer fit say so, as they do with the clay. What the model is told about them is the author's sentence; the proposal says that only light, colours and texture count, and nothing that is in them.
- **The grade lies over the board, not in the pictures.** It is a stack of the picture editor's own adjustments with their own controls. The board, the strip, the look's page and the printed board show it; a button at the board switches it off and on. The pictures stay as they are.
  *Put the grade into the picture* adds the same adjustments as layers to the open picture.
- **A keyframe can be left out, or have another look.** In its panel: the board's, none, or one of the others.
- ***Redo in this look…*** makes the picked keyframes again as whole pictures. The keyframe's picture is image 1, the look's pictures follow, and the sentence is the author's. Its form is built like 2e's, with the model and every setting, and only its button starts it. A new picture stands beside the old one with *Use it*; nothing replaces a keyframe by itself.
- **Nothing is built in:** no looks come with loom2 (D269).

**The marks, set before the first run.** On a scratch copy of the trial's project, one job at a time:

1. *Without a look nothing changes:* the request for a picture without a look is what it was, node by node (offline, no card).
2. *Making in a look:* a look of words and one picture, on 4 keyframes of the trial with the clay as a guide, FLUX.2 dev: the look is seen in **4 of 4**; nothing that is in the look's picture turns up in **any**; the right people in the right places in **at least 3 of 4**.
3. *Redo in this look* on 6 keyframes, with the model the form starts with: the look is seen in **6 of 6**; people, place and framing are kept in **at least 5 of 6**.
4. *The grade* is the same everywhere: the board's picture, the printed page and the open picture with the layers put in differ by less than 1 of 255 on average (offline).

The first reading by eye is the agent's; the author's eye decides.

### What 2g has

- **Looks in the *Cast***, under the people, props and places. A new one starts empty and has a name. The first look made becomes **the board's**, marked with a star; the star can be given to another, or taken away.
  The styles of today's *World ▸ Look* are the same records: they stand in this list too, and today's version goes on showing their name and words.
- **A look's own page.** On top are the board's keyframes, with a note on each that was not made with this look as it is now: made without a look, with another one, or with an older state of this one. Under them are its pictures in order; they come from the Sketches, the board, the Bin or the disk, or are dropped there.
  At the right are its name, its words, whether the models are shown its pictures and what they are told about them, four LoRA slots and the grade.
- **Its pictures are for the author first** (D297). The models get the look's words and LoRA files. *Show its pictures to the models* is a tick of each look, off at the start, because a model takes the place in a picture along with its light (what the card said, below).
- **Any picture into a look:** right-click, *Add to the cast*, and the look's name under *One more picture of the look*.
- **In the making bar** the look is a tile of its own, to the right of the basis pictures. A click opens *The look of the picture*: which look, and its words, pictures and LoRA files, each of which can be left out of this one picture. What the picked model cannot take says why.
  Under it stands the sentence as the model gets it. The tile's cross makes the picture without any look; a tile with a dashed edge goes with a part left out.
- **The places among the pictures.** Where the look's pictures go along, they go last and keep their places; when there are more pictures than the model takes, a basis picture stays behind and says so.
- **The grade** is a list of the picture editor's own adjustments with their own controls, each with *how much*. It lies over the board, the look's page and the printed board; the button with the two rings above the board switches it off and on. The picture itself is not changed, and a new picture is not made with it.
  *Layer ▸ Put the grade into the picture* adds the same adjustments as layers to the open picture; from then on the board shows that picture without a second grade.
- **One keyframe's own look** is set in its panel or its right-click menu: the board's, none, or one of the others.
- ***Redo in this look…*** opens a form at the right for the picked keyframes: which parts of the look go, the sentence, the model, how many, the seed, the largest size and every setting of the making. The new pictures stand beside the old ones, on the look's page and in the keyframe's panel.
  *Use the new picture* takes one, *Use all the new ones* takes them together; both can be undone.
- ***More like this*** brings the look back with the parts that were left out, as the picture was made with it.
- **Two things the browser tests turned up.** The server refused the graded pictures to the page, because their address was missing from the list of pictures it may show; that is mended and now tested. And the message *Panel loaded from asset …*, which belongs to today's *Make*, no longer shows up in the new version.

### What the card said about 2g (2026-12-30)

FLUX.2 dev, on a copy of the trial's project, one job at a time, no fault. The look was *Harbour night*: the words *cold blue-green night light, orange sodium lamps, deep shadows, wet reflections, heavy film grain*, and one picture of a harbour at night with nobody in it, far from the bookshop on purpose.

**The first run missed marks 2 and 3.** The harbour came along as a place: it stood in or behind the bookshop in new pictures 1, 5 and 8, Walter in 5 was half see-through before it, and in 4 of 6 keyframes made again it had replaced the shop. The sentence *take nothing else from there* did not hold it back.

**So four ways to show less of the picture were tried** on keyframes 4 and 6, *Redo in this look*, the same seed. The rule was set before: nothing of the harbour in either, people, place and framing kept in both, and more of the look than the words alone bring.

| The look's picture | with the look's words | without them, only the picture |
| --- | --- | --- |
| whole | the light, and the harbour instead of the shop | not tried |
| left out | the shop is kept, the look is there | – |
| blurred | the shop is kept, no more of the look than the words bring | a floor painted green in 4, nothing in 6 |
| cut into 144 mixed tiles | the same | the same |
| 256 px wide | the same | the same |

A picture brings its place along or it brings nothing; **the words bring the look**. That is why its pictures now stay on the look's page unless the author switches them on (D297).

**The second run**, the same ten pictures with the same seeds, the look as it is at the start:

| Mark, set before the first run | Wanted | Its picture shown | Its words only | |
| --- | --- | --- | --- | --- |
| 1 · without a look nothing changes | the same request | the same | the same | met |
| 2 · new pictures: the look is seen | 4 of 4 | 4 of 4 | 4 of 4 | met |
| 2 · something of the look's picture in them | none | 3 of 4 | none | met |
| 2 · the right people in the right places | 3 of 4 | 3 of 4 | 3 of 4; in 5 Walter stands there twice, as without the look | met |
| 3 · made again: the look is seen | 6 of 6 | 6 of 6 | 6 of 6 | met |
| 3 · people, place and framing kept | 5 of 6 | 2 of 6 | **6 of 6** | met |
| 4 · the grade is the same everywhere | below 1 of 255 | 0.4 | 0.4 | met |

The reading by eye is the agent's; the author's decides. The marks were written for a look *with* its picture, and that look missed them; what meets them is the look as it now starts.

- **Words about things are drawn as things.** *Wet reflections* put puddles on the shop's floor, and in keyframe 1 the back of the shop opens onto a wet street. Words about light and colour alone do not do that.
- **The light changes the colour of clothes**, as light does: under the green light Walter's yellow jumper leans towards green in 1, 2 and 6. The outline of who is in it goes along, so *Redo in the picked keyframes* can bring it back.
- **A keyframe's faults are kept too.** Keyframe 5 had Walter twice, and has him twice in the new light.
- Making again takes 105 s a picture, new ones with the clay and all basis pictures 2 to 6 minutes. With the look's picture along it was 137 s.
- Not tried: another model than FLUX.2 dev, a picture that shows the same kind of place, and a LoRA file in a look on the card.

## 4. What wave 2 leaves for later

- Making the clay bodies, models and sets in this room, and arranging them: wave 3. Until then those offers lead to today's World and Clay, and say so.
- Telling by itself who somebody in a picture is. loom2 has a face score, which works from the front only; the author says it with one click.
