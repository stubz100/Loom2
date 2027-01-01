<!-- markdownlint-disable MD013 -->
# 19 · One skeleton, and keys that hold only what was moved (step S2)

*Written on 2027-01-01, before any of it was built; built the same day, and what came of it is in §7. Why it is wanted stands in [17](17-moving-a-skeleton.md) (§2, §5), the decision is D315. This page says what changes in what is kept, what an old scene is promised, and in which order it is built.*

## 1. What is kept today

- A pose has **twelve joints** (`joints`), each with three angles, and beside them `extra`: wrists and fingers under the names of the bones of the grey figure's hands, ankles and balls of the feet under loom2's own.
- A key has the figure's place and **the whole pose**, with one way of arriving for all of it. What a key does not name takes the angle of its preset.
- Somebody's own 3D body is bound to the twelve; its hands and feet are stiff (D296). That is S3, not this step.

## 2. The skeleton

Fifty-two joints, one tree. The twelve of today keep their names, so nothing that is stored has to be renamed.

| Part | Joints | New |
| --- | --- | --- |
| **Body** | `root` (the hips) · `spine` · `waist` · `chest` · `neck` · `head` | `waist`, `chest` |
| **Arm**, each side | `collar` · `shoulder` · `elbow` · `wrist` | `collar`, `wrist` |
| **Hand**, each side | `thumb` · `index` · `middle` · `ring` · `pinky`, each 1 to 3 from the knuckle out | all fifteen |
| **Leg**, each side | `hip` · `knee` · `ankle` · `ball` | `ankle` and `ball` move out of `extra` |

- **At rest the new ones change nothing.** `waist` and `chest` sit on the line of today's one spine, the collars where the shoulders hang today. With no turn in them every other joint stands exactly where it stands now. This is what the promise in §4 rests on.
- **A finger's angle is kept in the hand's own axes,** not in those of one model's bones: bending, spreading and rolling mean the same on the grey figure's hand, on a model's own hand (S3) and on a recorded movement (S4).
- **What is stored under the old names is read for good.** It is turned into the new names when the figure is changed, never by opening a scene.

## 3. The keys

- **A key says what it holds.** A key without that says: everything, as all keys do today. A key with it holds the joints it names, the figure's place, or both, and nothing else.
- **Each joint goes its own way through the keys that hold it.** Between two of them it moves as the later one says: smooth, eased, straight or held, with its handles. A whole-body key is a key for all of them.
- **What hangs together goes together:** how far the figure is let down so that it stands on its feet belongs to the legs; a hand or foot held to something belongs to that arm or leg; where somebody looks belongs to the head.

What a press of *Key*, or moving something while keys are on, writes is a choice beside the button, and it stays as it was set:

| Choice | What the key holds |
| --- | --- |
| **What I moved** (to begin with) | the joints that were turned, or the place if the figure was moved |
| **This part** | the part of the body the picked joint is in |
| **Everything** | as today |

Taking a key away takes away what is picked: one joint, one part, or all of it at that moment.

**On the timeline** a figure's row opens into the parts of its body that have keys: body, head, arms, hands, legs. Closed, it is one row with all its keys, as today. A part's keys are dragged, copied and taken away by themselves.

**In the curves** every joint can be picked, fingers and feet too. Several at once, and handles for one curve alone, are S5.

## 4. What an old scene is promised

**It plays as it did, picture by picture.** Shown in three ways before the step counts as done:

1. The old way of working out a moment stays in the tests, beside the new one. Every scene of the tests, every free movement on three bodies, and every scene in the rigs' copy of the author's project are worked out in both, at every picture. They may not differ by more than a millionth of a metre or of a degree.
2. Openpose, depth and clay of four scenes are drawn before and after, and the pictures compared dot by dot.
3. A scene opened and closed without a change is the same file, byte for byte.

**Going back:** an older loom2 would take a key that holds only a part for one that holds everything, and show another pose. The scene's version number goes up with the first such key, not before, and down again with the last.

## 5. In which order

| Step | What | Seen by |
| --- | --- | --- |
| **2a** | The names, what a key holds, and working out a moment joint by joint; the server takes both forms | §4, 1 and 3 |
| **2b** | The tree with its new joints in the clay, its openpose and depth; fingers and feet by their new names | §4, 2; a fist, a raised shoulder and a bent back in openpose |
| **2c** | Keys that hold what was moved, the choice beside the button, taking a part away | an arm raised over a walk that was keyed, the legs untouched |
| **2d** | Rows by parts of the body; fingers, wrists and feet in the curves | the same, by the mouse alone |

## 6. What this step leaves alone

Movements lying over one another (S4): a movement still has the whole body, and a key inside it is a correction, as now. Bones in the models' own hands (S3): on somebody's own 3D body the fingers turn in the openpose, and not yet in its clay. Today's version shows the twelve joints as it does; it reads the new keys and is given no new screens.

## 7. As it was built

All four steps, 2a to 2d, on 2027-01-01.

**The promise of §4, checked:**

| Check | Result |
| --- | --- |
| **Worked out both ways** | 90 scenes of the rigs' copy, 126 figures, at every picture (4906): no difference. The 89 free movements on three bodies, with keys before, after and inside them (16 560 pictures): no difference; joints in space within 5 · 10⁻¹⁶ m |
| **Drawn before and after** | seven scenes instead of four, 13 moments, 78 pictures. Openpose: no joint moved by a dot. 51 pictures are the same in every dot; in the others fewer than 1 dot in 1000 differs, by one step of 255, and at most one dot in a picture by more than 8. The build before drawn twice is the same in all 78 |
| **Opened and closed** | the same file, byte for byte (a test of the server) |

The first check was to stay in the tests with the old code beside the new. It did not: the comparison of scenes and movements ran once, against the code of `d0856a4c`, for those scenes are not in the repository. What stays is a test of where every joint, bone and openpose point stood in the last version with twelve joints, in all presets and twelve drawn poses on four bodies, and the old reckoning itself, which still works out every figure whose keys hold everything.

What the pictures do not show: the people in those scenes have their own 3D bodies, whose hands are stiff until S3, so turned fingers were compared by reckoning and in the openpose of the tests, not in a drawn scene.

**What is different from what was planned, or was not said:**

- **The names change for a whole figure at once,** the first time its hands, feet or back are changed. Where an old scene had a finger in one key and not in the next, the finger jumped; after the change it goes there evenly. It is the one thing that looks different, and only in a figure somebody has worked on.
- **One way of arriving for each moment**, not for each joint: two keys at the same picture arrive alike. Handles for one curve alone are S5.
- **A key that holds everything stays one.** Turning an arm at such a moment changes that key, and does not split it.
- **A turn of more than a third of a circle, there and back, jumped to the wrong side** when it was reached smoothly: an arm raised over the head between two keys hung down half way and stood behind it at two thirds. That was so since December (D242), in today's version too; the first look at a real figure found it, no test had turned a joint so far. It is mended for joints and for the turning of figures. None of 162 scenes at hand holds such a turn, so none plays differently.
- **Between two keys a joint takes the shorter way round.** More than half a circle needs a key in between that says which way. And while an arm passes the horizontal, its three curves swing, though the arm does not: the same turn can be said in other angles there. What could be done about both stands in §8.
- **Somebody's own 3D body bends at waist and chest** as soon as one of them is turned. The weights of its one spine are shared out among the three then; while both are at rest nothing is touched.
- **Inside a movement** wrists and fingers can be keyed, for the free movements loom2 has hold none of their own yet; the feet stay the movement's.
- Today's version keeps writing keys that hold everything. It plays the others rightly and has no rows for them.

## 8. The way between two keys, and curves that stay calm (step S3c, decided in D318, built: [22](22-calm-curves.md))

The author asked on 2027-01-01 what would be best. The two things named at the end of §7 have one cause: a joint's turn is kept as three angles counted from the arm **hanging down**, in a fixed order. Counted like that, an arm held straight forward is a place where two of the three say the same thing, and the curves jump although the arm does not. And because the curves cannot be trusted there, what moves the joint between two keys is not the curves but the shortest turn.

**Count from the middle of what the joint can reach.** For a shoulder that is the arm held out to the side and a little forward. Three values say the rest: *up and down*, *forward and back*, *twist*. The only place where this way of counting breaks is opposite the middle, and that lies inside the chest, where no arm goes. Hips, wrists, ankles, head and back get a middle of their own; elbows, knees and fingers bend one way and are calm today.

Worked out for five movements of an arm, how fast the fastest curve runs against the arm itself (`engine/spikes/out/calm/calm.py`):

| | Today | Counted from the middle |
| --- | --- | --- |
| raised forwards, over the head | **360 times** (a jump of 180° in one picture) | 1.3 times |
| raised sideways, over the head | 1.0 | 1.0 |
| reaching forwards, from side to side | 1.0 | 1.0 |
| waving over the shoulder | 1.1 | 0.9 |
| swinging while walking | 1.0 | 1.5 |

**Then the joint can simply follow its curves.** What one sees in the timeline is what the arm does (D313, 1): no shortest way chosen behind one's back. Between two places an arm can reach, the straight way in these values passes only through places it can reach, so it never goes through the body. Who wants another way pulls the curve, or sets a key in between.

**How far a joint may go** comes as a help beside it: usual limits for a human, shown in the curve's row and to be changed for each joint; a handle stops there unless one says otherwise. Limits never change a key that exists.

**Old scenes** play as they did: a figure's keys say which way they are counted, and nothing is counted anew until one clicks *Calm curves* for that figure. At the keys it then stands the same; between them it may move a little differently, and the click says so.

**When:** after S3b and before S4, because movements laid over one another build on how a joint is counted.
