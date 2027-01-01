# 16 · Moving by hand, and fingers

*Proposed on 2027-01-01, after the author's decision that both are wanted (D309). Nothing of it is built.*

**Answered the same day (D313): moving by mouse while the clay plays (§4) is not built.** The author wants curves on a timeline, and precision. Fingers (§3) stay wanted, as part of the whole skeleton: [17](17-moving-a-skeleton.md).

## 1. What it is

**Moving by hand:** the clay plays, and somebody, a hand, a head or the camera follows the mouse. What the mouse did stands on the timeline afterwards and can be changed there.
It suits what is hard to make with keys: a hesitating hand, a glance, a camera that is held and not on rails. Walking stays the work of the motions from the library.

**Fingers:** a hand of the clay can grip, point, or lie flat, with the hand the model was made with. The fitted hands do not come back (D296).

## 2. What loom2 has for it already

| There | What it gives |
| --- | --- |
| A hand or a foot can be pulled in the clay, and the arm or the leg follows | the reach is solved; moving by hand only has to do it at every frame |
| A head can look at a point | the same for a glance |
| *Move the camera with the mouse* (D300) | the ways a mouse moves a camera |
| Motions and keys on the timeline, one over the other (D157, D304) | a walk from the library can lie under what is moved by hand |
| Thinning a motion to the few keys that give the same movement | what is recorded does not fill the timeline with a key on every frame |
| Six hand shapes: open, relaxed, fist, point, grip, pinch, and every finger joint turned by hand (D136, D240) | they drive the fitted hands today; they can drive the model's own |

The clay as a film (*the recorded clay*) stays what it is. To keep the two apart, this one is called a *motion by hand*, never a recording.

## 3. Fingers on the model's own hand

**Tried on 2027-01-01**, on the processor alone, with both 3D models at hand (Walter and char01, four hands; `engine/spikes/out/fingers`).

- **The bones are found from the shape of the hand.** The five fingertips are the far ends of its surface. They were found on 4 of 4 hands. No picture has to be read and no model runs; it takes about a second.
- **Fingers that touch come out too short** when each is measured alone, as Walter's do. With the proportions a hand has (a middle finger is about half the hand, and so on) all four came right. On char01's left hand the roots of the ring finger and the little finger still lie too close together.
- **Flat and pointing look right on 4 of 4, the grip on 4 of 4 with small creases.** A full fist goes into the palm: from close by it looks crumpled, from the distance of a shot it is a fist.
- **The hand stays in its own skin,** and nothing is cut or replaced.

**How it would work**

1. When a 3D model of somebody is bound, its hands get their bones. In the *Cast*, on their clay, the bones show on the hand and every joint can be dragged, for a hand that is read wrongly. A model whose fingers are grown together, or that wears mittens, says so and keeps the stiff hand.
2. Everywhere a pose is made, a hand has its six shapes, *how far* between open and that shape, and each finger's joints to turn by hand. A shape of one's own can be kept under a name.
3. A hand stands in keyframes' clay too, not only in shots. A picture drawn over the clay then shows a hand that grips instead of one that hangs.
4. The wrist bends as well.
5. The film a clip follows shows the same hands: today it carries the hands of the mannequin at rest.

## 4. Moving by hand

**How one does it**

1. Pick who or what moves, and in *By hand* what of it: all of it, a hand, a foot, the head, the hips. For a camera: all of it, or only where it looks.
2. Press the mouse button on it in the view. **The clay plays as long as the button is held**, and it follows the mouse. Let go and it stops.
3. Look at it. *Again* takes it back to where it began; what was made before stays as a second one until it is thrown away.

**What the mouse does.** A mouse has two directions, a hand has three. So one chooses what the mouse moves along: *as the view shows it* (left, right, up, down), *over the floor*, or *only up and down*. The wheel is the third: nearer and farther, or how far the hand closes.
With the wheel on the fingers, a hand reaches for a cup and closes round it in one go.

**Slower than life.** A mouse trails behind when a scene plays at full speed. It can play at a half or a quarter while one moves, and plays at full speed afterwards.

**What comes of it: a bar on the timeline**, on a track of its own under the person. It lies over whatever is there: a walk from the library goes on while the arm waves. The bar can be moved, cut, copied, switched off and made weaker. Several lie over one another: first the body, then the right hand, then the head.
*Make it keys* turns it into ordinary keys, for those who want to go on by hand and curve.

**Its settings**, in a fold beside it, all of them to be changed later as well, because the mouse's own way is kept: how smooth, how many keys, how strong, instead of or on top of what is there, how many frames it takes to come in and to go out, whether the feet stay on the floor, at what speed it was played, and whether it counts to three first.

**Where:** the *Shot* room, in the clay. A button beside *Play*, an entry in the *Clay* menu and one in the right-click menu; no key is needed (D32).

## 5. What the author decides

| | Question | Recommended |
| --- | --- | --- |
| **MQ1** | How does it begin? (a) The clay plays while the button is held on the thing. (b) A button, a count to three, then the thing follows the mouse until the end | **both, with (a) first**: nothing has to be timed, and a piece in the middle is done again by grabbing it there |
| **MQ2** | At what speed does it play meanwhile? | **a half**, with full and a quarter beside it |
| **MQ3** | What comes of it? (a) A bar that lies over the rest and can be changed as a whole. (b) Keys at once | **(a)**, with *Make it keys* |
| **MQ4** | What does the wheel do for a hand? (a) How far it closes. (b) Nearer and farther | **(a)**, with (b) as the other choice; nearer and farther is then done in a second go, from the side |
| **MQ5** | What first? | **fingers**, then moving by hand: poses and keyframes gain from them at once, and a hand moved by mouse is worth more when it can grip |

## 6. The steps

| Step | What | Seen by |
| --- | --- | --- |
| M1 | Bones in the model's own hands, looked at and mended in the *Cast*; the six shapes and the joints turned by hand on them; the wrist | four hands in six shapes, side by side |
| M2 | Hands in keyframes' clay and in shots, on the timeline as every pose; the same hands in what a clip follows | one keyframe drawn over the clay, one clip, on the card |
| M3 | Moving by hand: people, things and cameras as a whole; the bar with its settings | a short shot with a held camera |
| M4 | A hand, a foot, the head, the hips; the wheel on the fingers | somebody reaches for a cup and takes it |

It is work on the clay, so it comes before or beside wave 5; when is the author's to say.

## 7. What it will not do

- **Not a whole body at once.** A mouse moves one part at a time. A walk, a fall, a dance come from the library, or from a film a clip follows.
- **Not every finger for itself while it plays.** The hand goes between two shapes. Single fingers are set with keys.
- **No feeling of touch:** a hand goes through a cup unless it is held on it (*holds*, on the timeline, do that already).
- **Fingers read from a picture** are not part of it. SDPose finds finger points in a picture, so *Read from the picture* could set them later; not tried.
