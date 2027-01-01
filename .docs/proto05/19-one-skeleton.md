<!-- markdownlint-disable MD013 -->
# 19 · One skeleton, and keys that hold only what was moved (step S2)

*Written on 2027-01-01, before any of it is built. Why it is wanted stands in [17](17-moving-a-skeleton.md) (§2, §5), the decision is D315. This page says what changes in what is kept, what an old scene is promised, and in which order it is built.*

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

**Going back:** a scene with keys that hold only a part cannot be opened by an older loom2. The scene's version number goes up with the first such key, not before.

## 5. In which order

| Step | What | Seen by |
| --- | --- | --- |
| **2a** | The names, what a key holds, and working out a moment joint by joint; the server takes both forms | §4, 1 and 3 |
| **2b** | The tree with its new joints in the clay, its openpose and depth; fingers and feet by their new names | §4, 2; a fist, a raised shoulder and a bent back in openpose |
| **2c** | Keys that hold what was moved, the choice beside the button, taking a part away | an arm raised over a walk that was keyed, the legs untouched |
| **2d** | Rows by parts of the body; fingers, wrists and feet in the curves | the same, by the mouse alone |

## 6. What this step leaves alone

Movements lying over one another (S4): a movement still has the whole body, and a key inside it is a correction, as now. Bones in the models' own hands (S3): on somebody's own 3D body the fingers turn in the openpose, and not yet in its clay. Today's version shows the twelve joints as it does; it reads the new keys and is given no new screens.
