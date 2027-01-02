<!-- markdownlint-disable MD013 -->
# 23 · Motions over one another (step S4)

*Written on 2027-01-01, before the work. The author: "We should be able to add these movements to the models individually, but they should be in a relation to each other (like when a fist clenched and an arm is raised - the fist is child to the arm...)". What that means is taken apart in [17 §3](17-moving-a-skeleton.md); that the upper row wins is the author's word of 2027-01-01 (D315, SQ3). This page says how it is built and when it has passed.*

## 1. What can be done afterwards that cannot be done today

Somebody walks. From second 2 they raise an arm. At second 3 the hand closes. Those are **three motions on three rows**, each with a beginning and an end of its own, and each can be moved, changed or taken away without touching the others.

| | Today | After S4 |
| --- | --- | --- |
| What a motion moves | the whole body | the whole body, or only parts of it: head, body, right arm, right hand … and the spot somebody stands on |
| Two at the same time | the one that began later hides the other; the timeline does not show which | they lie on rows, and **the upper row wins** on the joints it moves |
| How strongly | fully | 0 to 100 %, and *instead of* what is below or *on top of* it |
| How it begins and ends | a way in | a way in and a way out |
| The hands in the free motions | left out | there, when asked for |
| A motion of one's own | keys, for the whole stretch of the shot | **a bar with keys inside**, on a part of the body, which can be moved as one thing |
| A joint turned while a motion runs | a correction that fades after a quarter of a second | inside one's own bar a key like any other; in a recorded one a correction, as today |

The fist goes up with the arm by itself, because a finger hangs on its hand and the hand on its arm.

## 2. What a bar on the timeline says

A motion on the timeline gets a few settings more. Every one of them has the value that plays as today, and a scene that has none of them is played by the reckoning there was.

| Setting | Values | Without it |
| --- | --- | --- |
| **What it moves** | everything, or any of: the spot, body, head, right arm, left arm, right hand, left hand, right leg, left leg | everything |
| **Row** | the lowest is 0; a higher one wins | the lowest |
| **How it lies** | *instead*: its joints replace what is below. *On top*: only how far it goes from its own first picture is added to what is below, so a nod can go over any walk | instead |
| **Strength** | 0 to 100 %; *on top* up to 200 % | 100 % |
| **Way in, way out** | pictures | as today; 0 |
| **With its hands** | wrists and fingers of the recorded motion | off |

- **A joint a motion says nothing of is left as it is below.** A walk without its hands leaves a fist closed.
- **What hangs together goes together,** as with keys: how far somebody is let down onto their feet belongs to the legs, a hand held to something belongs to its arm. While an arm is moved by a motion above, it is not held.
- **The spot** is a part of its own. A motion on the arm never moves somebody from their place, and never turns them.

## 3. A bar of one's own

*A motion here* on a part of the body puts an empty bar on the timeline, on a row above what is there. While the playhead stands in it, turning a joint it moves writes a key **into the bar**. Its keys are shown on the bar's row and in the curves, with the same ways in between, handles and limits as any other. The bar is moved as one thing.

- **Where a turned joint is kept is always what one sees:** in the uppermost bar at the playhead that moves this joint; in a recorded one as a correction; otherwise in the figure's own keys. Nothing is turned without being seen.
- **A recorded motion can be opened:** *Into keys of its own* makes the same bar with keys inside.
- **Keys that are there can become a bar:** the keys of one part, or all of them, from the row's menu.
- **Used again:** a bar can be saved as a motion, as today, now with only its parts; laid on somebody else; mirrored, from the right hand to the left.

This is the author's rule, tools and no premade solutions: there is no *fist motion* to click. There is a bar on the right hand, the shapes of a hand that are there, and two keys.

## 4. Where it is reached

- **The timeline**: a row for each row of motions, the winning one on top, named after what it moves (*right hand*, *right arm*, *motions*). A motion is dragged onto a row, or above all of them for a new one. Right-click a bar for its settings.
- ***Motions* at the right**: what a motion moves, how it lies, strength, ways in and out, and its hands, before it is put on somebody. The same fields show and change **the bar that is picked**, every setting with its number; today its speed has six fixed steps in a menu.
- **The menu bar**, *Motion*: a motion here, a row up, a row down, into keys.
- Today's version plays all of it rightly and shows the rows. It gets no new screens.

## 5. The marks, before the work

| Mark | Passes when |
| --- | --- |
| **Old scenes as before** | the 90 scenes of the rigs' copy, and the 89 free motions on three bodies with keys before, in and after them: no joint differs in any picture, against the code of `d9654197` |
| **A motion touches only its own** | a walk with an arm raised and a fist over it: every other joint, the spot and the feet in every picture exactly as in the walk alone |
| **It does what it does alone** | between its way in and its way out, at full strength, its joints stand as in the motion by itself, within 0.01° |
| **Strength and on top** | at half strength half way, within 0.01°; a motion *on top* of somebody at rest is that motion's own way from its first picture |
| **The fingers are those of the recording** | all free motions, every tenth picture: each finger's bend between its bones within 5° of the recorded skeleton's, for nine fingers of ten; measured on the recorded bones themselves, not by the code that carries them over |
| **No jump** | over the ways in and out (6 pictures) no joint turns by more than 30° from one picture to the next, in ten pairs of free motions |
| **A key goes where one sees it** | each case of §3: the joint stands where it was put at that picture, and the bars and keys beneath are the same as before |
| **By the mouse alone** | one scenario: walk, arm, fist as three rows; moved, rows exchanged, a setting changed, each undone |
| By eye | the three motions as a film with the openpose over it, for the author |

No model runs for this step; the film is drawn on the processor.

### Results (2027-01-01, the marks not changed)

| Mark | Result | |
| --- | --- | --- |
| Old scenes as before | 90 scenes, 4978 pictures, and 87 free motions on three bodies, 31 320 pictures: no joint differs. (87, not 89: each of the two files has a pose at rest among them, which is no motion) | passed |
| A motion touches only its own | 2376 other joints, the spot and the feet over 72 pictures: none differs. The fist leaves the arm as it is too | passed |
| It does what it does alone | 0.0000° off | passed |
| Strength and on top | both 0.0000° off | passed |
| The fingers are those of the recording | 7740 bends of ten fingers, all within 5°, the farthest 0.2° | passed |
| No jump | nine pairs of ten: 27.8° at most. *Punch_Cross* over a walk: the elbow 64.0° in one picture, for the punch is that fast, 77.6° in that picture by itself. Hips and knees are left out of this and told below | **not as written**: one pair is over it, by its own motion |
| A key goes where one sees it | 150 edits at random over one to three motions of every kind: 143 stand exactly as asked. The other seven lie in or under a motion of less than full strength and were asked for something it cannot reach from there; they come as near as they can | passed at full strength, with that limit below it |
| By the mouse alone | one scenario: a walk twice, an arm, a fist; pulled, rows exchanged, half as strong, another part, copied, taken away, each undone | passed |
| By eye | the film lies with the author | open |

**Found with it, and older than it:** 23 of the 87 free motions turn a hip and a knee about themselves by up to 180° for some four pictures of a step, when the foot tips back in the air. The leg lies right and so does the openpose; the clay's skin on thigh and knee is wrung in those pictures. It has been so since 2026-10-19 and is not mended here, for old scenes would look different there. It stands in [what is open](../current/05-open.md).

**Settled on the way, and not written above before the work:**

- **A motion of one's own that lies *on top*** has the added turn itself in its keys: its first key is *nothing added*, whatever the joint did there.
- **Both legs moved bring the height of the hips with them**, so somebody crouching over a walk does not bob with it.
- **Calm curves start** with somebody's first motion of their own, also over a motion of a file, for that plays the same with them (five pairs, 0.000°). Not where two motions of files go over into one another: there the way between them would change, so it stays as it was until it is ticked.
- **Into somebody's own keys** is there only where it looks the same afterwards: not on top, not at less than full strength, not over a motion of everything, which would cover the keys. The button says which.
- **Choosing what the next motion moves** took eight clicks for one arm, every other part unticked. *Everything* unticked leaves nothing ticked now, and the arm is the second click.

## 6. In which order

| Step | What |
| --- | --- |
| **4a** | The settings of a bar, rows, and working out a moment from below upwards |
| **4b** | Wrists and fingers of the free motions |
| **4c** | Rows on the timeline, the fields under *Motions*, the picked bar, the menus |
| **4d** | Bars of one's own, keys into them, curves, keys made into a bar and back, parts saved as a motion |
| **4e** | The whole check, the film |

## 7. What is not in it

- The strength as a curve, sliders between keys, handles for one curve alone: S5, the precise tools.
- Collarbones and the three parts of the back out of the free motions: they stay folded into shoulder and back, as today.
- A motion on the legs alone over somebody who walks will let the feet slide; the feet stay locked only within one motion.
- Hands held to something inside a bar.

The menu bar has *Begin a motion of its own here*, a row up, a row down and *into keys of its own* under *Motion*.
