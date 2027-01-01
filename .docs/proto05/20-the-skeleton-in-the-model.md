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
