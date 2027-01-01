<!-- markdownlint-disable MD013 -->
# 20 · The skeleton in the model (step S3)

*Written on 2027-01-01, after the author looked at the openpose over the clay: "the open pose skeleton doesn't fit the clay shell exactly (fingers and hand is not even overlapping) … We need a place where this could be fully aligned manually - unless there's a way to make the mapping more accurate (like using the openpose cmu library...)". The order of the steps stands in [17 §7](17-moving-a-skeleton.md); this page says what S3 is.*

## 1. Why it does not fit

| What | Where it comes from today | What that does |
| --- | --- | --- |
| **The body's joints** | Read from **one flat picture** of somebody, as proportions of the grey figure: how long the arms are against the torso, and so on | An arm that reaches towards the camera looks short there, and everything lies in one plane. Walter's own wrists are 21 and 22 cm in front of his skeleton's, char01's 7 cm |
| **The fingers** | Not read at all: the grey figure's hand at rest, hung on the skeleton's wrist | The blue points lie beside the real hand. Since D296 the clay shows the model's own hands, so one sees it |
| **The feet** | The grey figure's foot under the ankle, with the height of the shoe | near, but not the model's |

The clay itself is bound where the model has its arms (D296), so it moves rightly. It is the skeleton, and with it the openpose, that lies beside it. For a model that follows openpose this matters: the drawing says shorter arms than the first picture shows.

## 2. Would OpenPose from CMU help?

**No, and it is not needed.** It finds points in a flat picture, as loom2's own reader does (SDPose: the same points for body, hands and feet), and it may be used for research that is not commercial only. What goes wrong is not the reader. It is that one picture cannot say how far in front something is.

**The model can be turned.** loom2 can draw it from sixteen sides, read the points in each, and work out the one place in space that fits them all. Nobody knows the cameras better than the one who set them. For the fingers there is a second way that needs no model: their tips and joints follow from the shape of the hand (tried on 2027-01-01, right on 4 of 4 hands).

## 3. The trial (S3a)

**The question.** Do points read from many sides give the joints in the model itself, well enough that the hand only corrects?

**How.** The two models the rigs' copy has, Walter and char01, as they were made. Each is drawn from 16 sides, whole and with the upper half closer, and each hand from 12 sides, without the card. SDPose reads every picture, one job at a time. A joint's place is the one nearest to what all sides say; sides that say something quite different count for nothing.

| Mark, set before the first run | Passes when |
| --- | --- |
| The joints of the body | shoulders, elbows, wrists, hips, knees and ankles of both, 24 in all: at most 3 cm from where Claude puts them by eye in enlarged drawings from the front and the side, in 21 of 24. Hips and knees under the coat are marked as not to be seen and left out |
| The fingertips | at most 1.5 cm from the tips found from the shape, in 16 of 20 |
| It is steady | worked out from every other side and from the rest, the joints of the body differ by at most 1.5 cm in 9 of 10 |
| It is better than today | the wrists and elbows, 8 in all: nearer than today's in every case |
| It runs here | under 3 minutes for somebody, no fault |

*Marked by eye at 14:59, before a result was looked at:* 22 joints, for char01's hips are under the coat. So 20 of 22 is what passes. By eye means give or take 2 cm where cloth hangs, 3 at Walter's hips.

**What is to come of it.** If the body passes, *Read from the model* becomes the way a skeleton begins, and the hand corrects it. If only the fingers fail, they come from the shape. If the body fails, one sets the joints by hand, and the flat picture's stay as the beginning.

### What came of it (2027-01-01, 14:57 to 15:04)

56 pictures for each of the two, 61 and 54 s on the card with the starting of the engine left out, no fault; somebody found in all 112.

| Mark | Result |
| --- | --- |
| The joints of the body | **no**: 12 of 22 within 3 cm, 6 more within 5, the worst 7.3 |
| The fingertips | **yes**: 20 of 20, in the middle 0.6 cm off, the worst 1.3 |
| It is steady | **yes, just**: 20 of 22. Only Walter's hips differ by more, 1.9 and 3.5 cm |
| It is better than today | **yes**: 8 of 8. Walter's wrists 21 and 21 cm off today, 4.3 and 2.8 read from the model; the elbows 4 to 5 cm, then 1.3 to 2.7 |
| It runs here | **yes** |

- **What misses the first mark:** all four shoulders, 4 to 6.5 cm further forward than Claude put them by eye, Walter's hips under the belly and his knees, 3 to 5 cm, and one wrist of each, 4.3 and 3.2 cm. In the drawings from the side the shoulders read lie in the middle of the body, so the eye may be as wrong as the reader there. Nobody can settle that by looking at somebody who stands still; an arm raised in S3 will show it, for a shoulder in the wrong place tears the sleeve.
- **As the rule above is written,** the body did not pass, so one sets the joints by hand and the flat picture's stay as the beginning. But where both can be compared, the flat picture's are further off in every case. **Suggested instead:** *Read from the model* is offered beside *From a picture* and *By hand*, and a new skeleton begins with it. **The author said yes to that** (2027-01-01, D317): "new skeleton created then corrected manually".
- **The fingers come from the reading.** The shape of the hand is not needed for finding them; it may still help to divide the hand among them.
- **A mistake on the way:** the first count said 0 of 20 fingertips, each about 90 cm off. The engine's reader calls the right hand left and the left hand right (103 of 103 readings), and the script had believed it. loom2 itself knows that since the skeleton bench (`handSide`). The pictures were not read again, only put together rightly. The same mistake stood in the count of the hands in trial (c), [18](18-the-movement-trials.md).

## 4. The clay and its skeleton are two things (D317)

The author, 2027-01-01: "skeleton alignment (including details, like fingers) should be an option of the clay shell creation, although I'm not sure if this should be tied together, or kept separate - so clay shell could be created without skeleton, then skeleton could be mapped to it. I think characters would always need a skeleton. However, only humanoids should have the generic one […] Props could work in a way where the clay shell have no skeleton, although custom skeletons could help here also - like opening a chest, or car doors, etc... I would concentrate on humanoid skeletons for now and add the custom skeleton as a future dev requirement."

**Decided: kept separate, and joined by one tick** (Claude's suggestion, the author's yes, 2027-01-01).

| | |
| --- | --- |
| **The 3D model** | is made without a skeleton, for anybody and anything |
| **The skeleton** | is a thing of its own beside it in the Cast, with its own settings: read from the model, from a picture, or set by hand. It can be made again, or corrected, without the model being made again |
| **The tick** | in *Make the 3D model*: *find the skeleton when it is done*. On for a character, off for a prop, and the skeleton's settings open beneath it |
| **A new model** | keeps the old skeleton, and says that it belongs to the model before. It is read again or kept, whichever one clicks; joints set by hand are never written over unasked |
| **Which kind** | stands with it: **a human's** (the 52 joints of [19](19-one-skeleton.md)) or **none**. A third, **its own**, is for later |
| **Somebody who is not built like a human** | can have *none* for now: placed, turned, made larger and moved as a whole, like a prop. Openpose leaves them out and says so |

**For later, as the author wants it:** skeletons of one's own, for aliens and monsters, and for things that open: a chest's lid, a car's doors. One puts joints into the model, says what hangs on what and how far each may turn, and the same timeline, keys and curves move them. Nothing in S3 may stand in its way: what is kept names its joints and their tree instead of taking the 52 for granted.

## 5. How it is built (design, 2027-01-01, before the code)

**What is kept.** The joints stand with the somebody's body, by name, in the model's own frame: as shares of its height, the floor at 0, the middle at 0. The body is what every scene already carries a copy of, so the clay, the openpose, the posing and the films get the joints without being told. Somebody without them is drawn exactly as before, and so is every old scene. Beside them stand what the reading found, how far the sides were apart at each joint, and which joints a hand has set.

**The figure.** The tree of 52 joints of [19](19-one-skeleton.md) is built from the kept joints: each limb hangs straight down at rest at its real length, left and right each at its own; the back keeps the lean the model has; the fingers hang from the wrist. A finger's angles count from a flat hand (0 is straight, + bends it to the palm), so *fist* is a fist on anybody. Fingers nothing is said about stay as the model holds them. Nobody changes size: the nose stays at the height it had.

**The binding.** The skeleton is laid into the model exactly as it was read, so nothing needs to be guessed from the flat picture any more. The skin is divided as today, and then the hand's part is dealt on to the palm and the fingers, and the foot's to the foot and the toes. The model's own hands and feet, nothing put on.

**The openpose** is drawn from the same joints, the hands and the feet too.

**The reading.** Two jobs, one after the other *(built as one: §6)*. *The body*: pictures from all round and of the upper half, drawn by loom2 without the card, read in one go. *The hands*: close pictures aimed at the wrists, so they can also be read again alone after a wrist was set by hand. Every number is a setting: how many sides, how large, how sure, how far a side may be off before it loses its say.

**The place**, *Skeleton* in the Cast: the model from the front and from another side, every joint a dot one can pull in either; whole, a hand, the feet, the head; *Read from the model*, *From the picture*, *Mirror*, *Back to as read*; *Try it* bends a part so that one sees whether the joint is right. What a hand has set is never written over unasked.

**A note on the first mark.** Against the skin of the two models, the shoulders read lie in the middle of the shoulder (within 2 cm), and the places Claude had put by eye lie 4 to 6 cm behind it. The mark stays missed as it was written; the reading is used without a correction.

## 6. What was built, and what it showed (2027-01-01)

**In use.** Under *Make it* of somebody's 3D body stands a tick, *find its skeleton when it is done*, on until it is taken off. *Skeleton* in the Cast then has three views: **Joints**, new; **Over the picture**, the sizes and the points of the flat picture, as it was; **Surface**, how the cloth follows.

- **Joints** shows the 3D body twice, from the front and from a side that turns. A joint pulled in one moves in the other, alone or with what hangs on it, and can be typed in centimetres. All of it, the head, a hand or the feet, each fills both views. The picture it was made from can lie behind.
- **Bend it** lays the 3D body on its joints and bends it: an arm up, sitting, on its toes, the hands in six shapes. Nothing of it is kept; it shows at once whether a joint is right.
- **The list** at the right has every joint by part of the body, with how far the sides were apart there; what wants a look is marked. *Back as it was read*, *The same on the other side*, undo and redo.
- **Read again** leaves alone what a hand has set, unless told otherwise. *The hands only* reads close pictures around the wrists as they stand. *Begin from the sizes* puts every joint where somebody of these sizes has it, for a model no reader understands.
- With joints of its own, the 3D body no longer follows the sliders of the sizes, only the height. Both places with sliders say so.

**Different from §5.** One job reads body and hands: close pictures of the hands moved no finger by more than 4 mm on two people, so they are a setting that is off. All fourteen numbers of the reading stand in *How they are read*.

### The marks

| Mark, set before | Result |
| --- | --- |
| Four hands in six shapes, two feet rolling ([17 §7](17-moving-a-skeleton.md)) | **yes, looked at by Claude**: on Walter's and char01's own hands and feet, nothing put on; the author's look is wanted |
| Read through loom2 itself in at most two minutes, nothing lost | **yes**: Walter 34 s, char01 19 s, 73 joints and points each |
| Nine joints of ten within 1 cm of where the trial of §3 had them | **no**: within 1.8 and 2.3 cm, the middle one 0.7 and 0.8. The hips are off most, 4.9 and 8.4 cm |
| Scenes of people without joints of their own look as they did | **yes**: 78 drawn pictures of seven scenes, every openpose joint on the same dot, 51 pictures the same in every dot, the rest apart in single dots |

**Why the hips moved.** The trial had cut each picture to the person; loom2 gives the whole square. The reader presses either into an upright one, so somebody looks a little thinner or a little wider to it. Which is right could not be said from Walter and char01, whose joints nobody knows. So it was measured on two mannequins whose joints are known (S3b, `engine/spikes/s3b_frame.py`): 32 sides each, four ways to frame them, 512 pictures, one job, 392 s, no fault. *Rule, set before: the smallest distance wins; within 0.3 cm the way that needs the least.*

| cm from the true joint, somebody 1.75 m tall | shoulder | elbow | wrist | hip | knee | ankle | all |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **The whole square, as loom2 does it** | 3.2 | 1.3 | 1.1 | 6.5 | 1.9 | 0.9 | 2.45 |
| An upright picture, nothing pressed | 3.0 | 1.2 | 0.9 | 5.6 | 1.9 | 1.0 | 2.26 |
| Cut to the person, as the trial did | 2.7 | 1.4 | 0.9 | 5.2 | 1.9 | 1.3 | 2.20 |
| Cut to the person, upright | 3.0 | 1.2 | 0.9 | 5.7 | 2.0 | 0.9 | 2.25 |

- **loom2's way stays.** The best is a quarter of a centimetre better, less than the rule asks.
- **Every way puts the hips 4 to 7.5 cm too high** and the shoulders 2 to 3, on both mannequins. Probably the reader learned it from people who marked hips in photographs. It is not corrected by a number: two mannequins are few, and Walter's belly moves it again. The question mark beside *Read them again* says to look at the hips and shoulders first.
- So the trial was nearer at the hips than loom2 is, by 1.3 cm on the mannequins. The rest of the difference on Walter and char01 comes from the coat and the belly.

### What the pictures showed

- **The openpose lies on the clay.** In a shot of two people, standing, with an arm out and with the arm raised, the points of the fingers lie in the fingers of the clay. Before, the hand's points lay a hand's length beside it.
- **A raised arm in a wide sweater** still tears a little in the armpit when the shoulder is twisted as well. Before, the same moment tore across the chest and the hand stayed behind. *Smooth all* at 10, under *Surface*, closes the long tear and halves the small one. The default was not changed for one shot.
- **Found by the browser scenario, not by looking:** a joint that was pulled in a view was never kept, for letting go of it failed. And from the right side one took hold of the left knee, for it was drawn over the right one. Both mended; the nearest joint lies on top now, from every side. The sheet of hands found a third: with a hand in view and somebody bent, the arm swung out of the view. It stays now.
