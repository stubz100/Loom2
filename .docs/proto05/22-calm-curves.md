<!-- markdownlint-disable MD013 -->
# 22 · Calm curves (step S3c)

*Written on 2027-01-01, before the work. The author: "yes - build the curves", and before that: "I'm still in favour of the motion curves on a timeline - they should move clay depending on which frame the playhead is". Why the curves are not calm today, and the five movements worked out, stand in [19 §8](19-one-skeleton.md); the decision is D318. This page says how it is built and when it has passed.*

## 1. What changes for whoever moves somebody

| | Today | After S3c |
| --- | --- | --- |
| An arm raised forwards over the head | the curves jump by 180° in one picture, the arm does not | three calm curves, and the arm goes where they go |
| What the curves of a shoulder are called | x, y, z | *up and down*, *forward and back*, *twist* |
| What moves the joint between two keys | the shortest turn, whatever the curves show | the curves |
| A curve pulled at a key | may turn the arm about an axis nobody expects | does what its name says |
| How far a joint goes | nobody says | two lines in the curve's row, a handle stops there; both can be pulled or switched off |

Nothing else changes: a pose, the joints in the clay, the openpose and the clips are what they were.

## 2. The keys stay as they are

A key goes on keeping a joint's turn the way it does now. Only **the way from one key to the next** is counted differently: the two turns are told in the three new values, the values go along their curves, and the result is told as a turn again. So nothing that reads or writes a pose has to know about it, a scene can go back and forth without loss, and both versions play it alike.

**A figure says which way it goes** (one setting on the figure, *Calm curves*):

- Every figure there is today: off. It plays as it did, to the last digit, for the new reckoning does not run for it.
- A figure that gets its first key in the new version, and everybody in a shot's clay made from its keyframes: on. Nothing of it moved before, so nothing changes.
- Switched by a click, both ways, with *Undo*. At its keys the figure stands exactly the same; between them it may move a little differently.

## 3. How each joint is counted

The direction of the bone is told by how far it has gone from the **middle** of what the joint can reach, in two directions, and the bone's turn about itself is the third value. Shown is the distance from the joint at rest: an arm that hangs down reads 0, 0, 0.

| Joints | Middle | First | Second | Third |
| --- | --- | --- | --- | --- |
| Shoulders | held out to the side and a third of the way forward, in the plane of the shoulder blade | up and down | forward and back | twist |
| Hips | the thigh half raised forwards, a little out | forward and back | out and in | twist |
| Elbows, knees | half bent | bend | sideways | twist |
| Wrists | straight | bend | sideways | twist |
| Fingers | half bent | bend | spread | roll |
| Ankles, toes | straight | up and down | tilt | turn |
| Hips of the body, back, neck, head | upright | forward and back | to the side | turn |
| Collarbones | as they rest | up and down | forward and back | twist |

- **All fifty-two, not only the few that were planned.** [19 §8](19-one-skeleton.md) left elbows, knees and fingers as they were, because they bend one way. But an elbow goes past a right angle, and there today's three angles have the same place at which two of them say the same. One way of counting for all is also less to explain.
- **Left and right read alike.** *Up*, *forward*, *out* and *twist inwards* are plus on both sides.
- **The one place where this breaks** is opposite the middle: inside the chest for an arm, behind the back and up for a leg. No joint goes there. Only the hips of the body can, when somebody stands on their head; then the curve jumps as it does today, and a key in between helps.

## 4. Between two keys

- *Straight*, *eased*, *smooth* and *held*, and the handles of a smooth key, work on the three values as they do on a place or on a camera.
- **No shortest way behind one's back.** A twist from −100 to 100 goes through 0, and not round the back. Who wants another way pulls the curve or sets a key.
- A movement out of the library keeps its own keys; only how it goes over into what is before and after it follows the same rule.

## 5. How far a joint may go

Usual limits for a human stand in the row of each curve as two thin lines (a limit beyond what the row shows as a short mark with an arrow at its edge), and a handle stops there. They are a help, not a rule:

- **Pull a line** to change it for this figure and this joint, or type the two numbers (right-click the row, *How far it goes…*). *As far as usual* brings them back.
- ***Stop at the limits*** is a switch of the figure.
- **A limit never changes a key that is there**, and never the clay: only a handle that is being pulled stops. A key beyond its line is drawn where it is.
- Turning a joint in the clay itself is not stopped. That stays free, for a pose may be wanted that no human does.

## 6. Where it is reached

Right-click somebody in the clay (*More*), right-click a row of the curves, and *Clay ▸ Curves* in the menu bar; in the curves also two ticks at their head, with their words in the tooltip. The three values stand as named fields in *Picked* as well.

## 7. The marks, before the work

| Mark | Passes when |
| --- | --- |
| **The curves are calm** | the five movements of [19 §8](19-one-skeleton.md), on the real joints: no curve runs more than twice as fast as the arm. Today the first is 360 times |
| **The joint follows its curve** | halfway between two straight keys every one of the three values is the middle of the two, within 0.01° |
| **At its keys a figure stands the same** | *Calm curves* clicked for every figure of the 90 scenes of S2's check: every joint at every key within 0.01° |
| **Old scenes as before** | nobody clicked: the same 90 scenes, every joint in every picture without a difference, as in S2 |
| **No way through the body** | between any two turns within the limits, 10 000 pairs for each shoulder and hip: the bone never comes within 20° of the place opposite the middle |
| How differently old movements go | measured and told: the widest difference between two keys in those 90 scenes, and a look at the widest three |
| Limits never touch a key | a key beyond its line keeps its value when limits are changed, switched, or another value of it is pulled |
| By eye | an arm raised forwards over the head, before and after, as one film for the author |

No model runs for this step; the film is drawn on the processor.

## 8. What is not in it

- Movements on parts of the body over one another: S4, which builds on this.
- The turn of the whole figure on the floor goes the shortest way, as before. Its curve shows what it does.
- Limits that depend on one another (an arm behind the back cannot go as high): one pair of numbers for each value is enough to help.

## 9. Built, and what came out (2027-01-01)

| Mark | Came out |
| --- | --- |
| The curves are calm | **passed**: an arm raised forwards over the head 1.19 times as fast as the arm (336 times before, counted the same way), the other four and three more joints 1.0 to 1.55 |
| The joint follows its curve | **passed**, half way is the middle of each value |
| At its keys a figure stands the same | **passed**: 884 joints at keys, the widest difference 10⁻¹⁵ degrees |
| Old scenes as before | **passed**: 90 scenes, 126 figures, 4978 pictures, no joint differs |
| No way through the body | **passed**, after the usual limits were made a little smaller: in the corner of the shoulder's first limits the arm came to 17.4°. The limits were changed, not the mark |
| How differently old movements go | 42 796 joints between two keys: 105 differ by more than 5°, none by more than 15. The widest three: the right shoulder of char01 in two trial scenes (*she rises* and *she looks and points*), 14.5°, the arm goes that much further out to the side on its way; the same shoulder in *she walks and waves*, 8.5° |
| Limits never touch a key | **passed** |
| By eye | the film is with the author: `engine/spikes/out/s2same/calm_curves_arm.mp4` |

**What is different and has to be known: a long way in one go is a way of its own.** An arm with only two keys, over the head and hanging, now goes out to the side and a third of the way forward, where the shortest turn went by the front. It follows from the curves: *forward and back* is nearly the same at both keys, so it stays there. Who wants the front sets a key half way (*One between two*) or pulls *forward and back*.

Changed while building:

- The shoulder's middle lies a third of the way forward, not a little: with the first one the same raise went straight out to the side.
- The usual limit of an arm's twist goes to −130, not to −90: an arm straight up with the palm inwards reads −84 to −129, and a handle would have stopped at a pose everybody can do.
- A limit that lies beyond what a row shows is no line at the row's edge, for there it would be in the wrong place, but a short mark with an arrow and its number.
- The two ticks at the head of the curves let go of the keyboard when they are clicked. Otherwise *Undo* by key does nothing until one clicks elsewhere; that holds for every tick in loom2 and is noted in [what is open](../current/05-open.md).
