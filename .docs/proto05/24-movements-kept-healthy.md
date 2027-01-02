# 24 · Movements kept healthy

Begun 2027-01-02 10:47, after the author's click through S4 (D319). In three parts: the known faults mended (§1), safeguards over the finished movement (§2 on, a study first), and physics and AI models as sources of movement. Wave 5 waits for it.

## 1. The known faults

**No key works after a tick in a checkbox.** loom2 leaves every key to whatever field has the focus, as if somebody typed into it. A checkbox, a slider or a list keeps the focus after a click, and nobody types there. From now on a field keeps only the keys it has a use for:

| Field | Keeps | Everything else |
| --- | --- | --- |
| text, numbers, anything one writes in | every key | nothing, as before |
| a tick, a button, a colour, a file | Space and Enter | goes to loom2 |
| a choice of several (radio), a slider | the arrows, Home, End, Page up and down, Space and Enter | goes to loom2 |
| a list that opens | every key without Ctrl | Ctrl+Z and the like go to loom2 |
| anything in a window that lies over the rest | every key | nothing, as before |

One rule in one place (`frame/fieldKeys.ts`) for all rooms and both versions, instead of ten copies of it.

**A thigh and a shin turned over.** Which way a knee faces is taken from where the foot points. When the shin swings back, the foot points down along the thigh, the direction is lost and comes out behind: hip and knee turn about themselves by up to 180° for some four pictures of a step, in 23 of 87 free motions. The leg lies right, the skin on it is wrung. The foot's **sideways** axis never falls together with the leg, and it says the same: a knee bends about the line across the foot. So where the foot points within 30° along the thigh or shin, the sideways axis takes over, between 30° and 10° more and more; everywhere else not a digit changes.

### The marks, set before the first run

| | Mark |
| --- | --- |
| Keys | after a click on a tick, a slider or a list: Undo by Ctrl+Z works, in the clay, the storyboard and the editor; Space still ticks, arrows still move a slider; in a text or a number no key gets out; no scenario changed for it |
| Turned over | no hip or knee of the 87 free motions turns more than 90° from one picture to the next, unless the recording's own thigh or shin does |
| The leg stays | knees and ankles of every picture within 0.1 mm of where they were |
| Only the faulty ones | every picture in which the foot points more than 30° away from thigh and shin is the same to the last digit, in the 90 old scenes too |
| The foot stays | foot and toes point where they did, within 1° in every picture |
| A knee is a hinge | while a knee is bent by 20° or more, its turn sideways and about itself is no larger than before, in the middle and at most |

### Results (2027-01-02, the marks not changed)

| | Result | |
| --- | --- | --- |
| Keys | one scenario over the clay, the board and the picture editor; no other scenario changed for it | passed |
| Turned over | 95 such turns in 23 motions before, one now: the first picture of *NinjaJump_Start*, 98° in the recording itself | passed |
| The leg stays | at most 0.18 mm. Turns are kept to a hundredth of a degree, and that is what it comes from | **missed** by 0.08 mm |
| Only the faulty ones | none of 4642 clear legs differs, and none of the 4978 pictures of the 90 old scenes | passed |
| The foot stays | six of 6636 feet are further off: *Shield_Dash_RM* in four pictures by up to 25°, *Fixing_Kneeling* in two by 5°. There the foot lies along the shin, and heel over toe is no longer told apart | **missed** in six pictures |
| A knee is a hinge | in the legs that were faulty 12.5° sideways in the middle where it was 76, at most 91 where it was 180; in all others the same | passed |

**Two older faults found on the way, and mended with it**, in both versions:

- **Somebody jumped back.** A motion that begins while another still plays took its way in from where that other one *began*, not from where it had got to: up to two metres back for the length of the way in. Since 2026-10-29. Now it comes out of what is there.
- **A knee went round by the back.** A knee bent past 90° comes out of a recording written the other way round, (83, 180, 180) for 97, and between two keys or two motions the three numbers went their ways one by one: 95° in one picture where a walk goes over into a run. Of the two writings the nearer one counts now. The fastest turn of any other joint in the free motions beside their own keys was 168° in a picture and is 60 now; the 90 old scenes do not differ.

## 2. Safeguards over the finished movement

**The idea.** Inverse kinematics is part of the answer: it is what brings a foot back to where it stood. But it only solves one leg for one moment. What keeps a whole movement healthy is a last step over the finished movement, after all rows, keys and curves, that knows four things about a body. The movement itself is not changed; the step can be switched off and everything is as it was.

Tried outside the app on all 87 free motions and on what one lays together oneself. (No marks were written before these; they were measured to have something to decide on.)

| | How movements are today | What holding it does | So |
| --- | --- | --- | --- |
| **Elbows and knees only bend** | while bent, 10.6° sideways in the middle, 32.6 in nine of ten, 118 at most | 0.0° sideways in every picture, and no point of the body moves (0.0 mm): the upper arm turns about itself instead, and the wrist takes back the rest | **hold it**, it costs nothing |
| **How far a joint goes** | 2480 of 3318 recorded pictures have a joint more than 10° beyond what a human usually does, most of it the sideways elbows and knees; without these 1575, and more than half of that is wrists | held, hands and feet move by 0.7 cm in the middle, by 14.6 in nine of ten, by 63 at most: a recorded sword stroke is no longer the same | **show it**; hold it in one's own keys |
| **How fast it turns** | 99 of 100 recorded turns are under 37° in a picture, the fastest 82 | holding 45° changes 21 of 87 motions and takes up to 31 cm from a stroke | **show it**; hold it only where two motions go over into one another |
| **Feet that stand, stand** | a walk alone 0.0 cm; a walk into standing 43.9; legs of one's own over a walk 52.5; over a crouch 28.8; own keys with steps 81.7 | three ways, below | **hold it** |

**Feet, three ways:**

| | a walk into standing | a walk into a run | a crouch over a walk | steps of one's own over a walk |
| --- | --- | --- | --- | --- |
| as it is: slides | 43.9 cm | 23.4 | 28.8 | 52.5 |
| **the legs give**, somebody stays on their way | 0.0 | 0.1 | 5.8 | 17.5: the legs are not long enough |
| **the spot gives**, somebody goes where their feet carry them | 0.0, ends 44 cm elsewhere | 0.0, 36 cm | 0.0, 27 cm | 0.0, 120 cm |
| **the legs first, the spot for the rest** | 0.0 | 0.0 | 0.0, 6 cm | **0.0, 15 cm** |

The third is the one to begin with. None of them makes a step: somebody who is pulled sideways by 40 cm in one pose still slides, or stays where they were if the spot gives, for there is nothing in it to lift a foot with. That is for §4.

**Two things the crouch showed.** Feet are put on the floor by the ankle alone, so somebody on the balls of their feet has the toes up to 8 cm deep in the floor: 271 of 3318 pictures more than 2 cm, in six motions more than 5. The safeguard counts heel and ball. And hands have pins for a moment (*Hold here* in a key) but none for a while.

### How it would look

- In the timeline, under somebody's name and below their rows: **one row, *Healthy***. It shows small marks where something is beyond its line, and where something was held. A click on a mark goes to the picture and says what: *left knee, 14° sideways*.
- In the same row **the feet as bars**: from when to when each one stands. loom2 finds them; they can be pulled, cut, taken away and added like any bar. **Hands the same**, only set by hand: *the right hand stays on the table from here to there*, on the floor, a thing, or somebody else.
- In somebody's fields a fold *Healthy* with the four, each **Off · Show · Hold**, and every number of it beneath: from which bend on, how far beyond the line, how soft before it, which way the feet take, over how many pictures a foot is led, which joints.
- **For scenes that are there: everything off**, not a picture changes. For somebody new: elbows and knees *Hold*, feet *Hold*, the other two *Show*.
- ***Make it keys*** writes what the step did into the movement, for whoever wants to go on by hand.
- All of it takes some 50 ms for 7 seconds of somebody, once when something changes and not for every picture.

## 3. Physics: falling, slumping, being pushed

*Marks written 2027-01-02 11:11, before the first run.*

**The question.** Nobody wants to key a fall. Can a physics engine, in loom2's own page and on the processor, make one out of any moment of a movement, and can somebody who walks be pushed and go on walking?

**How.** Jolt 1.1.2 (MIT), in a folder of its own outside the app; nothing is added to loom2. The figure as a body of capsules from its own measures, weights as usual for a human, elbows and knees as hinges, the other joints within loom2's usual limits (`calm.ts`). Ten falls, each from the pose **and the speed** of a moment in a free movement: standing,
walking, running, crouching, sitting, in the air, punching, and three with a push (from the front while walking, from the side and from behind while standing). Then three movements followed with strength in the joints, the hips led by the movement (standing, walking, talking), with a push of 0.2 s against the chest at one second.

| Mark | Passes when |
| --- | --- |
| It comes to rest | every part slower than 5 cm in a second within 4 seconds, in 9 of 10 falls |
| It stays a body | no elbow or knee more than 5° sideways or backwards, no other joint more than 15° beyond its usual reach, in 99 of 100 pictures; no part more than 2 cm in the floor |
| It looks like somebody falling | by eye in 7 of 10. Claude looks first, the author has the last word |
| It follows and gives | without a push the joints stay within 3° of the movement in nine of ten; with the push the chest gives by 5 cm or more and is back within 5° a second later |
| The same every time | two runs are the same to the last digit |
| It runs here | 4 seconds of falling in under a second |

### Results (2027-01-02 11:14 to 11:16)

| Mark | Result | |
| --- | --- | --- |
| It comes to rest | 10 of 10, after 0.7 to 2.3 seconds | passed |
| It stays a body | 98 of 970 pictures are over the line. 97 of them are the one who sits: his wrist is 39° beyond its reach in the recording already, and the trial lets a joint stay as far as it is. Without him one picture of 873. In the floor: 2 to 15 cm at the start, where the recording itself has the toes (§2), 0.2 to 2.0 cm once at rest | **missed** as written, by what the recordings bring along |
| It looks like somebody falling | by Claude's eye 8 of 10 look like a body that goes limp: the knees give, it tips, it lies. Nobody puts out a hand or turns their face away. The author has the last word | passed for now |
| It follows and gives | first run: no, a walk was 12° off, for the trial's stiff feet caught on the floor. Second run with the legs free of the floor and quicker muscles: at half strength standing 0.6°, talking 2.2, walking 3.5 in nine of ten; pushed, the chest gives by 8, 6 and 20 cm and is back within 4.7, 4.0 and 4.5° a second later | two of three passed, **walking missed** by 0.5° |
| The same every time | yes, to the last digit | passed |
| It runs here | 0.07 to 0.12 seconds for 4 seconds | passed, eight times over |

**What it is good for:** going limp, being hit, being shoved, sinking down, and things that fall, which were not tried. **What it is not:** a way to keep a movement healthy. It knows weight and not intention; left to it, somebody who walks falls over.

## 4. An AI model: from one movement into another

*Marks written 2027-01-02 11:11, before the first run.*

**The question.** Where one movement goes into another, loom2 mixes the two poses while the feet slide; a person would take a step. The first trial, a day earlier ([18](18-the-movement-trials.md)), had Kimodo go from one still pose to another. Can it join two movements that are under way?

**How.** Kimodo-SOMA-RP-v1.2, without words, on the processor, as then. Ten joins of free movements with one second between them. It is given the last five pictures of the first and the first five of the second, and the second begins as far ahead as somebody gets in that second at the mean of both speeds. Against loom2's own way over the same second, from the same pictures to the same pictures.

| Mark | Passes when |
| --- | --- |
| No seam | the given pictures are met within 3 cm in the middle of all joints, and at either seam no joint goes more than 1.5 times as far in a picture as the fastest in the ten given ones, in 9 of 10 |
| The feet stand | they slide less than in loom2's way in 8 of 10, and in the middle of the ten at most 1.5 times as much as in the two recordings themselves, measured the same way |
| It looks like a person moving | side by side: better than loom2's way in at least 7 of 10, clearly worse in at most 1. Claude looks first, the author has the last word |
| It runs here | under 30 seconds for a join |

### Results (2027-01-02, 11:17 to 11:21, ten joins, on the processor)

| Join | Feet slide, cm in a second: recorded / loom2's way / the model | The given pictures met, in the middle | By eye |
| --- | --- | --- | --- |
| walking, standing | 15 / 20 / 19 | 1.7 cm | the same |
| standing, walking | 12 / 52 / 43 | 1.6 | better: it waits, then steps off |
| walking, running | 125 / 255 / 38 | 4.6 | much better: three steps, where loom2 glides in one pose |
| running, standing | 110 / 150 / 72 | 8.3 | better: two steps to slow down |
| walking, creeping | 28 / 36 / 32 | 2.2 | the same |
| crouching, walking | 13 / 37 / 25 | 3.2 | better |
| walking, walking off to the side | 27 / 69 / 41 | 2.5 | better: it crosses the legs and steps round |
| punching, walking | 15 / 56 / 25 | 1.9 | better: the arms come down first |
| getting up, walking | 20 / 50 / 48 | 2.0 | better: it lifts a foot |
| talking, running the other way | 110 / 291 / 45 | 14.3 | better: it leans, turns and pushes off |

| Mark | Result | |
| --- | --- | --- |
| No seam | 5 of 10. It meets the given pictures too loosely when somebody runs (at 5 m a second) and at a crouch, and once starts too quickly out of them | **missed** |
| The feet stand | less than loom2's way in 10 of 10; in the middle 1.41 times the recordings, loom2's way 2.55 | passed |
| It looks like a person moving | better in 8 of 10, the same in 2, worse in none; Claude judged before looking which was which. The author has the last word | passed for now |
| It runs here | 42 seconds for a join while two ran side by side; one alone 24 seconds, measured afterwards | passed when alone |

**What belongs beside it:**

- loom2's own way never leaps at the seam, but it **stops dead** there and sets off again, for it eases out of the one and into the other. The mark for the seam did not ask for that.
- The seam can be closed by loom2 itself, by leading the last pictures over to the exact ones, as [18](18-the-movement-trials.md) says of a single pose. That was not tried here.
- As in the first trial no words went in, and its word part (Llama 3) is not needed for this.

**Other models, read about and not fetched:** *MotionBricks* (NVIDIA, 2026) is made for exactly this: four poses behind, one to four ahead, 0.6 to 1.9 seconds between, no words, the same skeleton as Kimodo; code Apache 2.0, model under NVIDIA's open licence with commercial use; made for NVIDIA cards, but it can be written out as ONNX, which runs on the processor. *ARDY* (NVIDIA, 2026)
grows a movement on and on from words and poses, for live use; it names sliding feet as its own weakness. Policies that keep a simulated body on its feet (mjlab and its like) have to be trained on an NVIDIA card, per movement.
Sources: [MotionBricks](https://github.com/NVlabs/motionbricks), [ARDY](https://github.com/nv-tlabs/ardy), [Kimodo](https://github.com/nv-tlabs/kimodo), [Jolt](https://github.com/jrouwe/JoltPhysics.js), and for feet that stand [Kovar et al. 2002](https://research.cs.wisc.edu/graphics/Gallery/kovar.vol/Cleanup).

## 5. What I propose, and the questions

*Nothing of this is built. The order is: you answer, a decision is recorded, then it is built step by step, each with its marks.*

| Step | What | What you can do afterwards |
| --- | --- | --- |
| **H1** | The last step over the finished movement; elbows and knees; how far and how fast, shown; the row *Healthy* with its marks; *Make it keys* | see at a glance where a movement does something no body does, click there, and mend it or let it be held |
| **H2** | Feet and hands that stay, as bars; heel and ball on the floor | a walk goes over into standing without sliding; a hand stays on the table while the body moves |
| **H3** | *Let go*: from the playhead on, somebody or a thing goes by weight, with a push where wanted | he is shoved and falls; the cup drops off the table |
| **H4** | *Join*: what lies between two movements or two keys, made by a model | she gets up and walks off, with a first step instead of a glide |

H3 and H4 are **sources**: each puts a movement of its own on the timeline, like one from the library, that can be pulled, cut, weakened, turned into keys and made again with other settings. Every value is in a fold beside it, as everywhere. Then wave 5.

| | Question | I recommend |
| --- | --- | --- |
| **HQ1** | *Off · Show · Hold* for each of the four safeguards, per person | **yes** |
| **HQ2** | What is on for somebody new? | elbows and knees *Hold*, feet *Hold* (the legs first, then the spot), how far and how fast *Show*. In scenes that are there: all off |
| **HQ3** | Feet and hands as bars in the timeline that loom2 finds and you can pull | **yes**: then one sees why a foot stays, and can say otherwise |
| **HQ4** | May the physics engine Jolt become part of loom2? MIT licence, 2 to 3 MB, runs in the page on the processor, no graphics card | **yes**, for H3 only, not as a safeguard |
| **HQ5** | In H3 first people, or people and things? | **both**: a thing is the easier of the two |
| **HQ6** | May *MotionBricks* be fetched and tried on the same ten joins, before H4 is built? The better of the two goes in | **yes**; and whichever it is, loom2 leads its ends over to the exact pictures, and if the seam still misses its mark in 9 of 10, H4 is not built |
| **HQ7** | The order | **H1, H2, H4, H3**: a join is wanted more often than a fall, and both gain from feet that stand |

What is not in it: somebody catching themselves while falling, cloth and hair, balance as a rule (somebody may lean further than a body could), and skeletons other than a human's.

## 6. The answers, and what "going by weight" means

*2027-01-02 13:22, D320.* HQ1, HQ2, HQ3, HQ5 and HQ7 as recommended. HQ4: yes, but the words "falls and shoves" say too little. HQ6: first whether the model runs on this rig at all, for it is NVIDIA's and may need CUDA.

**Going by weight, written out.** Everything else on the timeline is *shown* to somebody: a key, a recording, a curve. Here nobody shows anything. One says what weighs on a body and how much it resists, and the engine works out what follows. What that could be in a storyboard:

| | What happens | What one says | Tried |
| --- | --- | --- | --- |
| **Falling** | somebody faints, is shot, slips, is thrown: from the playhead on the body drops and comes to lie | from when, how limp, how long | yes, ten times |
| **A shove** | somebody is pushed, hit, grabbed by the shoulder, and goes on with what they were doing, or falls | where, which way, how hard, how strong they are | yes, three times |
| **Sinking down** | somebody slides down a wall, drops into a chair, goes to their knees | as falling, with more resistance | only as the one whose chair was gone |
| **Landing on something** | the same on stairs, a table, a slope, another body | which things of the place count as solid | no |
| **Things that fall** | a cup off a table, books, a chair that tips, a door that is kicked open | how heavy, a push | no |
| **Something carried or hanging** | a bag on a shoulder, a lamp on its cord, a body that is carried | what hangs on what | no |

Not among these: cloth and hair, water, somebody who catches themselves, somebody who gets up again. Which rows H3 holds is asked again, with a film of each, before it is built.
