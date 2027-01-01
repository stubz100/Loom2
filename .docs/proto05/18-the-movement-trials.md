# 18 · The three trials on movement (S0)

*Marks written on 2027-01-01, before the first run (D315). The question of each trial and where it leads stand in [17 §7](17-moving-a-skeleton.md). The results are added below each trial, the marks are not changed afterwards.*

One job at a time on the graphics card (D97), copies only, and the first fault of the card ends a trial.

## (a) Kimodo: does a model make a better way from one pose to another?

**The question.** Two poses 3 seconds apart. loom2 today goes straight from the one to the other. Does Kimodo make a movement a person would make: a step, a weight shift, feet that stand?

**How.** Kimodo-SOMA-RP-v1.2, **without words** (so without its word part, SQ5), on the processor if it is fast enough there. Ten pairs: six out of the 87 free movements (standing to sitting, to crouching, to reaching for the floor, walking to standing two metres on, turning round, sitting to standing),
four out of storyboard pictures, read with SAM 3D Body. Each pair three times: loom2's straight way, Kimodo as it comes, and Kimodo with its own correction of the ends and the feet.

| Mark | Passes when |
| --- | --- |
| It reaches the two poses | the joints at both ends within 5 cm of what was given, in the middle of all joints, in 9 of 10 |
| The feet stand | a foot on the floor slides at most half as fast as with the straight way, in the middle of the ten |
| It looks like a person moving | side by side, without saying which is which: better than the straight way in at least 7 of 10, clearly worse in at most 1. Claude looks first, the author has the last word |
| It runs here | under a minute for 3 seconds of movement, no fault |

**All four, or S6 is built without it.**

**The results** (2027-01-01, ten pairs, on the processor; the last four, out of pictures, 14:13 to 14:15):

| Pair | From | Feet on the floor slide, cm in a second: straight / Kimodo / with its correction | How far the straight way sinks the feet into the floor | By eye against the straight way |
| --- | --- | --- | --- | --- |
| standing, sitting down | movement | 10.0 / 3.2 / 2.2 | 11 cm | better |
| sitting, getting up | movement | 10.0 / 7.7 / 9.5 | 11 cm | better |
| standing, crouching | movement | 8.1 / 6.6 / 11.5 | 10 cm | better |
| standing, reaching for the floor | movement | 8.6 / 7.7 / 7.5 | 12 cm | better |
| walking, standing two metres on | movement | 73.8 / 8.9 / 9.8 | 1 cm | better: it walks, the straight way glides |
| turning round | movement | 33.1 / 13.7 / 19.6 | 0 | better: it steps, the straight way spins |
| pushing, a hand on the hip | pictures | 1.8 / 2.3 / 2.8 | 0 | the same: nothing but the arms moves |
| pointing, turned to touch | pictures | 27.9 / 15.5 / 17.5 | 1 cm | better: it steps round |
| off the chair, standing | pictures | 9.3 / 5.5 / 5.9 | 13 cm | better: the body leans over the feet first |
| standing, squatting | pictures | 16.6 / 11.8 / 14.5 | 14 cm | better, by way of a hand on the floor |

| Mark | Result |
| --- | --- |
| It reaches the two poses | **yes, 10 of 10** (1.2 to 2.2 cm in the middle of the joints; exactly with its correction) |
| The feet stand | **no**: in the middle 0.65 of the straight way's sliding, 0.76 with its correction; at most 0.5 was allowed |
| It looks like a person moving | **yes, by Claude's eye: better in 9 of 10, worse in none.** For the last four Claude already knew which was which. The author has the last word |
| It runs here | **yes**: 44 to 48 seconds for 3 seconds of movement with six threads, without the graphics card; 61 to 66 when two ran side by side with seven threads each |

**So it does not pass all four, and as the rule stands S6 is built without it.** What belongs beside that:

- **The mark for the feet was set wrongly.** Measured the same way, a person's own recorded sitting down slides 6.9 and getting up 8.0, which is 0.69 and 0.80 of the straight way. A recorded movement would have failed it too. The mark stands as it was written; whether the rule does is for the author to say, after looking at the films.
- **Its own correction of the feet makes it worse** in eight of ten and is not worth having. What it does well, putting both ends exactly where they were given, loom2 can do by itself.
- **It decides the timing.** *Pushing* holds its first pose for two seconds and then drops the arms in one. In between, one key more would say when.
- It knew nothing but the two poses: no words went in (SQ5).

## (b) SAM 3D Body on films: does a film become a movement?

**The question.** In single pictures it reads poses well (T1, 9 of 12). Are 77 pictures in a row steady, and are the hands good enough to keep?

**How.** Four films loom2's models make or made, chosen because what the people in them do is known: *talking with the hands* and *working something with the hands* (made by Fun Control in trial (c); the movement comes from the free library, so every finger's place is known), *running* (E19), and two people (trial (c)'s pair that follows its drawing best).
Each once as it is read, and once with the engine's own smoothing (its usual window of 7 pictures). No films from a phone yet: the author's own would be the better test, and is welcome.

| Mark | Passes when |
| --- | --- |
| The body is right | the joints within 5 % of the figure's height of the known ones in 9 of 10 cases, on each of the three films with one person |
| It is steady | smoothed, a joint leaves its own smooth path by at most 1 cm in 19 of 20 pictures |
| Nobody is mixed up | left and right never change over, and with two people each keeps being the same one, in every picture |
| The hands | the fingertips within a fifth of the hand's size of the known ones in 7 of 10 cases, on the two films with hands |
| It runs here | under 2 minutes for 5 seconds, no fault |

**The first three decide whether a film becomes a movement at all.** If only the hands fail, films give the body, and hands stay with the curves and the hand shapes.

**The results** (2027-01-01 14:16 to 14:20, seven films of 5 seconds, one job at a time, no fault):

| Film | Joints within 5 % of the height | Unsteady: a joint beside its own smooth path, as read / smoothed (and the known movement itself) | In space, from the hips | Takes |
| --- | --- | --- | --- | --- |
| talking with the hands | 1.0 | 1.1 / **0.4** cm (0.7) | 7 cm off | 32 s, the models loaded |
| working something | 1.0 | 0.7 / **0.3** (0.0) | 7 cm | 23 s |
| running | 0.96, smoothed 0.94 | 8.9 / **4.8** (9.4) | 7 cm | 23 s |
| two people, talking: she / he | 1.0 / 0.83 | 1.1, 1.4 / **0.5, 0.4** (0.7, 0.0) | 6 and 9 cm | 34 s |
| two people, passing: she / he | 0.95 / 0.97 | 2.6, 17.8 / **1.1, 8.2** (0.8, 0.9) | 6 and 5 cm | 34 s |
| *walking* | 1.0 | 2.2 / 0.9 (0.8) | 5 cm | 23 s |
| *creeping in a crouch* | 0.91 | 1.5 / 0.5 (0.6) | 8 cm | 23 s |

| Mark | Result |
| --- | --- |
| The body is right | **yes**, on all three films with one person, and on the two added |
| It is steady | **no**: three films pass, *running* and *passing* do not |
| Nobody is mixed up | **with one person yes**, in every picture. **With two no**: in *passing*, for 2 of 81 pictures, while she covers him, both are read as her |
| The hands | **no**: 19 of 32 fingertips, 18 when smoothed; 9 of 10 in the calm film, 10 of 22 in the lively one |
| It runs here | **yes**: 23 to 34 seconds |

**So as the marks stand, a film does not become a movement yet.** What belongs beside that:

- **For *running* the mark was set wrongly.** A run is not smooth: the library's own run leaves such a path by 9.4 cm. What the mark should have asked is how unsteady the reading is beside the known movement: 0.4 to 1.3 cm for the calm films as they are read, 5.5 for the run. **Smoothing makes the run worse** (6.9): it takes the edge off every step. So smoothing has to be a setting, not a rule.
- **For *passing* the mark is right.** Where somebody is covered, the reader takes the one in front for both. Their place jumps, and smoothing spreads the jump. Before and after they are told apart without a fault.
- **What a body hides of itself is guessed.** He points with one arm; the other, behind his body, is read as pointing too, though in the drawing it hangs. That is where his 0.83 comes from. Left and right never change over.
- **Somebody cut off by the picture's edge is lost:** she is not found in the last two pictures, where she walks out.

**What that would allow, if the author wants it:** a film of **one** person whose body can be seen gives the clay a movement that lies within a few centimetres, in half a minute, with the hands left to the curves. Two people only as long as neither covers the other; the covered pictures would have to be left empty and the keys on both sides of them carry on.
The engine's own following, with SAM 3.1's file, also gives the reader each person's outline, and might tell covered people apart; that would be a fetch and a trial of its own.

**Two things changed before the run** (written 2027-01-01 12:53, before the reader saw any film; the marks are as they were):

- *Running* was to be E19's film. Looked at again, it shows a girl with her hands before her face, and nobody runs: nothing in it is known. In its place Fun Control makes one from the library's own run, on the spot, so every joint is known in 3D as well.
- The hands in *talking* and *working something* follow their drawing roughly, not finger for finger, so the drawing cannot say where a fingertip is. As in T1, they were marked by eye on enlarged cut-outs: 32 fingertips in 14 cut-outs, 22 of them in *talking*. Where the raised hand is a blur nothing was marked. The hand's size is 19 cm at the figure's scale, a fifth of it 7.5 pixels.

**And two more** (written 2027-01-01 14:11, still before the reader saw any film):

- *Running* is now the film of the third round of trial (c). The first one came out a mirror image in places: she runs exactly sideways, and which arm is the right one cannot be seen. The new one is turned a little to the camera, in a tracksuit, and follows its drawing in 0.98 of the joints.
- *Walking* and *creeping in a crouch*, out of the same round, are read as well. They count for no mark; they say whether the numbers hold for the movements a storyboard needs most.
- The engine's own following of people through a film does not run with the SAM 3 loom2 has; it wants the file of SAM 3.1. Nothing is fetched for it: everybody is found in every picture by itself, as loom2 does with a picture today, and who is who from one picture to the next is worked out by loom2's own code, by where somebody would be by now. Two people are smoothed after that, with the same window of 7 pictures. So the mark *nobody is mixed up* judges that code too.

## (c) Openpose: which model follows the clay best?

**The question.** The clay's movement drawn as openpose by loom2, given to three models. Which one follows, and which can do two people at once?

**How.** One person: the five movements of E11 (walking, turning, waving, running, crouching), where LTX-2.3 and Wan Animate have their numbers already; Wan Fun Control is run on the same five. Two people: two movements put together out of the free library, one pair talking and working with the hands, one pair walking past each other, drawn with body, hands and feet by the engine's own drawing code, each through all three models from the same first picture.
Each joint is read from the finished clip with SDPose, on every half second, and compared with the drawing; it counts when it lies within a tenth of the figure's size (PCK@0.1, as in E11 and E19). What is hidden behind somebody else is not counted.

| Mark | Passes when |
| --- | --- |
| One person follows | 0.9 of the joints where the drawing has them, in the middle of the five, and none of the five under 0.8 |
| Two people follow | 0.8 for **each** of them, in both movements |
| Nobody is doubled, merged or exchanged | in no clip |
| It is quick enough to test a movement | under 3 minutes for 5 seconds |

**A second round for one person** (written 2027-01-01 12:40, after the first five films of Fun Control and before the second round). Three of E11's first pictures do not show what the drawing shows: a crouching girl beside the wooden figure, a third runner, a walker a third taller than the drawn one. LTX-2.3's numbers of E11 come from the same pictures. Every model keeps to its first picture,
so the three are run again through Fun Control and LTX-2.3, each from a picture made in the drawing's first pose, as for the two people. The same marks count; the first round stands beside it as it came out. In loom2 the first picture is the keyframe, and its clay is laid after it, so the second round is the case that occurs there.

**A third round for one person** (written 2027-01-01 13:31, after the crouching films and the first running film of the second round, before any film of the third). The second round cannot be read either, for a reason the marks did not think of: E11's people wear **closed cloaks, at night**. Nobody can see
where an elbow or a knee is, not SDPose and not a person; laid side by side the two runners stand where the drawing has them, and measure 0.48 and 0.37. And the crouching girl's first picture came out with her back to the camera, for nothing said which way she looks. So the three movements are made once more, out of the free library:
walking towards the camera, running on the spot, creeping in a crouch, in a grey tracksuit before a plain wall, turned 25 to 35 degrees, so that the right arm can be told from the left. All three models, the same marks. Turning and waving, where the limbs could be seen, stay as they were measured.

**The first round, one person** (Fun Control, 2027-01-01 12:27 to 12:38, one job at a time, no fault; share of the joints where the drawing has them):

| | crouching | running (two people) | turning | walking | waving | middle |
| --- | --- | --- | --- | --- | --- | --- |
| Joints | 0.48 | 0.37 / 0.32 | 1.0 | 0.5 | 0.89 | 0.5 |
| Time | 133 s | 114 s | 112 s | 112 s | 116 s | |
| First picture | a girl crouches beside the wooden figure | a wooden runner too many | as drawn | the walker a third too tall | as drawn | |

So the first round **fails its mark**. Where the first picture stands as the drawing does, the clip follows; where it does not, the clip keeps to its picture. That is what the second round asks.

**Two people** (2027-01-01 12:38 to 12:59, one job at a time, no fault). All three models began with the same first picture, made by Qwen-Image 2.1 in the drawing's first pose:

| | Talking and working: she / he | Walking past each other: she / he | 5 seconds take | At most | Two people followed | Under 3 minutes |
| --- | --- | --- | --- | --- | --- | --- |
| **Wan Fun Control** | 1.0 / 0.87 | 0.86 / 0.89 | 113 and 112 s | 9.4 GB | **yes** | yes |
| **Wan Animate** | 1.0 / 0.85 | 0.88 / 0.88 | 130 and 123 s | 9.0 GB | **yes** | yes |
| **LTX-2.3** | 1.0 / 0.86 | 0.78 / 0.89 | 194 and 173 s | 10.4 GB | no, by two hundredths in one of four | no, in one of two |

- **Nobody is doubled, merged or exchanged in any of the six.** In the moment they pass she covers him, he comes out on the other side, and both keep clothes and face. LTX is softer there and leaves faint streaks on the background.
- **Wan Animate does two people.** Until now it counted as a model for one (E19, [17 §6.1](17-moving-a-skeleton.md)). There its first picture had not been made in the drawing's pose.
- **The hands are followed, the fingers in part.** The share of a hand's 21 joints within a fifth of the hand's size of where the drawing has them: one person talking with the hands, Fun Control, **0.88**; working something with the hands 0.48; two people talking, Fun Control 0.64, Wan Animate 0.57, LTX-2.3 0.47. They are clean to look at. At 832 or 1024 pixels wide, with people seen from head to foot, a hand is 35 to 50 pixels, so a single finger is a few pixels and cannot be promised.
  *(Corrected on 2027-01-01, 15:16. Here stood that the fingers are not followed, in at most an eighth of the cases. The engine's reader calls the right hand left and the left hand right, and the script held each hand against the other one. The same clips were read again; the joints of the body came out the same to the last figure. It was found while looking for the joints in the models themselves, before anything was built on it.)*

**The second round, one person** (2027-01-01 13:15 to 13:39, no fault; the share of the joints, the worst half second in brackets):

| | Crouching | Running (two people) | Walking |
| --- | --- | --- | --- |
| **Wan Fun Control** | 0.51 | 0.48 / 0.37 | 0.92 (0.83) |
| **LTX-2.3** | 0.52 | 0.61 / 0.49 | 0.77 (0.61) |

Crouching and running cannot be read, as said above: closed cloaks, and a first picture from behind. Walking, where the legs show, can: Fun Control follows, LTX-2.3 does not quite.

**The third round, one person** (2027-01-01 13:39 to 14:03, nine clips, no fault; every clip looked at beside its drawing at seven moments):

| | Walking | Running | Creeping in a crouch | Turning | Waving | Middle | Worst | 5 seconds take | At most |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **Wan Fun Control** | 1.0 | 0.98 | 0.92 | 1.0 | 0.89 | **0.98** | 0.89 | 108 to 118 s | 9.1 GB |
| **Wan Animate** | 1.0 | 0.97 | 0.91 | 0.81 * | 1.0 * | **0.97** | 0.81 | 118 to 132 s | 9.0 GB |
| **LTX-2.3** | 1.0 | 0.96 | 0.93 | 0.88 * | 0.94 * | **0.94** | 0.88 | 145 to 182 s | 10.4 GB |

(* measured in October, E19 and E11, with the same scorer.)

- **All three follow one person.** Right stays right and left stays left, nobody is doubled, and the figure grows as it comes nearer. At those moments no arm or leg stands other than it is drawn.
- Small things of their own: with Wan Animate the runner's hair curls and the studio's floor tilts a little; LTX-2.3 is softer in the quick parts.
- **LTX-2.3 is at the edge of the time mark**: 145 s, but 182 s for the first clip after another model, and 194 s in the same place with two people. The other two stay under 135 s even then.

**The verdict of (c), against its marks:**

| | One person follows | Two people follow | Nobody doubled, merged, exchanged | Under 3 minutes |
| --- | --- | --- | --- | --- |
| **Wan Fun Control** | yes | yes | yes | yes |
| **Wan Animate** | yes | yes | yes | yes |
| **LTX-2.3** | yes | no, by two hundredths in one of four | yes | no, by 2 and 14 seconds when it has to be loaded first |

- **All three go into *From the clay's movement* (S3b)**, each with all its settings. For two people Fun Control and Wan Animate are offered first; LTX-2.3 stays to be picked, and what it does less well with two is said beside it.
- **The author's question is answered: yes.** One skeleton can move the clay and be the openpose a model follows. A clay draft can be tried with a model in about two minutes.
- **What decides is the first picture.** It has to show what the clay shows at that moment: the same pose, the same size, the same number of people. That is the keyframe the clay was laid after. S3b says so when the two are far apart, and can have a picture made in that pose first.
- **Clothes that hide the limbs can be drawn, but not measured.** The cloaks followed as far as anybody can see.

**What was to come of it** (written before the runs). Whoever passes for one person goes into *From the clay's movement* in S3b. Who passes for two is offered first when two people are in the shot; if nobody does, two people stay with the depth, as today.

### A fourth model: LTX-2.5

*Written 2027-01-01 18:18, before its first clip. The author asked for it: "it is supposed to be a more capable model".*

There is no control file trained on LTX-2.5 for poses or depth. Lightricks' own guide uses the one trained on 2.3 with it ([Union Control](https://docs.ltx.io/open-source-model/feature-guides/structural-control/union-control), read today), and answers "You sure can" to the question whether it goes ([discussion](https://huggingface.co/Lightricks/LTX-2.5/discussions/5)). Everything needed is on the disk; nothing is fetched.

**How.** The five movements of the third round and of the two people, with the same drawings, first pictures, words, size (1024 × 576, 121 images at 24) and scorer. loom2's own graph of LTX-2.5, its 8 steps, the control file at full strength. One stage: the guide's second one, twice as large, is left out, so that it stands beside 2.3 as it ran. Script `engine/spikes/s0c_ltx25.py`.

**Marks:** those of (c) above, unchanged. One more, for *more capable*: the clips of 2.3 and 2.5 side by side, and the author says which is better.

**What is to come of it.** If one person is followed and nobody is doubled, it goes into *From the clay's movement*, to be picked. It will not be offered first, for it is expected to miss the mark of three minutes: from keyframes it took 325 to 389 s. If it does not follow, it stays out, with the reason here. Its depth is tried through loom2 itself, on the two shots of T5, if the poses pass.

**What came out** (2027-01-01, 18:19 to 18:36, one clip at a time, no fault of the card):

| Movement | LTX-2.5: joints | worst image | time | LTX-2.3: joints | time |
| --- | --- | --- | --- | --- | --- |
| walks | 1.00 | 1.00 | 257 s | 1.00 | 182 s |
| runs | 0.95 | 0.89 | 179 s | 0.96 | 145 s |
| walks crouched | 0.92 | 0.78 | 162 s | 0.93 | 145 s |
| two talk | 1.00 and 0.88 | 0.72 | 169 s | 1.00 and 0.86 | 194 s |
| two cross | 0.82 and 0.86 | 0.61 and 0.00 | 161 s | 0.78 and 0.89 | 173 s |

- **It follows: passed**, with one person and with two, as exactly as 2.3 does. Nobody is doubled, melted together or exchanged. The 0.00 is one image of the crossing in which she hides him but for his legs; the program that counts finds one person there, and he comes out on the other side as himself.
- **Three minutes: four of five.** The first clip after the engine's start took 257 s, the others 161 to 179 s. It was expected to miss the mark more often; that was wrong. 11.0 GB, 2.3 takes 10.4.
- **Two talk** shows a difference: the drawing has one arm of his pointing. 2.5 raises that one, 2.3 raises both. Her mouth opens in 2.5 and stays shut in 2.3.
- **Hands** are no better: 0.30 of the finger joints against 0.47 with 2.3, in the one clip where the hands are large enough to be read.
- Which looks better is the author's to say: the films `beside_*.mp4` have the drawing, 2.3 and 2.5 next to one another.

So it goes into *From the clay's movement*, to be picked, behind the others. Its depth is tried with S3b's own runs (page 21).
