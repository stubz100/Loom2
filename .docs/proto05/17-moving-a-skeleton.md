# 17 · Moving a skeleton: a study

*Written on 2027-01-01, at the author's word: "I think we should have separate research how we are going to control skeletal movements before starting any new developments - perhaps this is something we can learn from blender also - but I'm also interested in AI model movement and skeletons also." When it was written nothing of it was built and no model had run. The author took all eight recommendations of §8 the same day (D315, "Go per your suggestions"); §7 is the order of work.*

*The same day the author said what was meant by movement for the models: **openpose**. "So 3d skeleton for clay and openpose for the AI models - I wonder if it is possible to unify these - so we create a clay draft animation and then convert it to openpose, so we can test it with an AI model also". The answer is §6.1; the steps and the questions follow it.*

## 1. In short

- **The author's direction holds together, and most of it already has a name in Blender:** joints in a tree, curves on a timeline, movements laid over one another. §3 takes it apart.
- **loom2 has more of it than it shows.** The timeline, the curves, stepping by frames, 87 free movements and a reader of poses are there. Four things stand in the way, and they are all in how a pose is kept, not in the screens (§2).
- **The main one: a key holds the whole body.** That is why an arm cannot be raised over a walk as a movement of its own, or a fist be closed on top of it. Once a key holds a single joint, everything else the author asks for follows from it.
- **AI fits in as a source, not as a player.** A model makes a movement from words, from poses or from a film. What it makes lands on the timeline as ordinary curves and is worked on like any other. One new model is worth a trial for that; it takes poses at moments and fills in the movement between them (§6).
- **Clay and openpose can be one thing (§6.1).** The openpose picture is the clay's own joints, drawn through its camera; loom2 draws it today, and a clip can follow it. Missing are seeing it while working, the models that follow it best, and the way back: openpose into clay.
- **Recommended:** first the skeleton and its keys, then movements laid over one another, then the place for joints, and the models last (§7).

## 2. What loom2 has, and what stands in the way

Read in the code on 2027-01-01.

| The author asks for | There today | Missing |
| --- | --- | --- |
| Curves on a timeline that move the clay with the playhead | Yes. Scrubbing moves the clay; *Curves* shows the place, the turn and the three angles of **one** picked joint, with keys to drag and handles | Several joints at once; fingers, wrists, feet; handles for one curve alone (today a key's handles are shared by everything in it) |
| Play, backwards too, at full, half and quarter speed; stepping | Play and stop, again from the beginning, to the beginning and the end, a frame back and on, a key back and on, all beside the timeline | **Backwards, half, quarter** |
| Fingers and feet | Fingers can be turned on the mannequin's hands. On somebody's own 3D model the hands and feet are stiff (D296) | Bones in the model's own hands and feet. Tried on the processor: the fingertips were found on 4 of 4 hands |
| A place for putting joints on the clay or on a picture | The *Skeleton* part of somebody's clay: joints over their standing picture and in the 3D body | Hands and feet in it; clavicles and the middle of the spine |
| Basic movements: walking, crouching, jumping | 87 movements, free to use (CC0): walk, jog, sprint, crouch, jump, sit, pick up, climb, throw, lie down and more | They replace the whole body, one at a time. **Their fingers are thrown away** when they are carried over to a figure: in 49 of the 87 the fingers move, in the others the hand holds a shape |
| Movements added one by one, in relation to each other | A key inside a movement can correct single joints for a moment (six frames either side) | Two movements at the same time on different parts of the body |

**The four obstacles**

1. **Twelve joints.** The skeleton is hips, one spine, neck, head, shoulders, elbows, hips and knees. Wrists, fingers and feet live beside it as extras. Clavicles are missing, so the shoulder does not rise with the arm.
2. **A key holds the whole body** and the place of the figure, with one way of arriving for all of it.
3. **One movement at a time.** Where two overlap, the one that began later takes the whole body.
4. **Somebody's own hands and feet have no bones.**

## 3. The author's picture, taken apart

*"They should be in a relation to each other (like when a fist clenched and an arm is raised - the fist is child to the arm...)"*

There are three different relations in that, and Blender keeps them apart for a good reason:

| Relation | What it means | Example | How it is done |
| --- | --- | --- | --- |
| **In space** | a part goes along with the part it hangs on | the fist goes up with the arm | The tree of joints. A finger's angle is kept against its hand, the hand's against the forearm. **It comes by itself** once the fingers are in the tree |
| **In time** | two movements run together, each on its own joints | he walks, and from second 2 he raises his arm, and at second 3 the fist closes | Movements lie over one another, each on its part of the body |
| **To the world** | a part stays with something that is not its parent | the hand stays on the cup, the foot on the floor, the eyes on the door | Held to something (*pins* and *look at* are there today) |

So a movement is never "the fist of this arm raise". It is a fist, on the right hand. Put it over any arm movement and it goes along. That is what makes it usable again with somebody else.

## 4. What Blender does, and what of it fits

Read in Blender's manual (sources at the end).

| In Blender | What it is | For loom2 |
| --- | --- | --- |
| **Armature** | A tree of bones. A child takes over its parent's place, turn and size; each of these can be switched off for one bone | **Take it.** The switch matters for the head: on a leaning body it can stay upright |
| **Curves per property** | Every angle of every bone has its own curve and its own keys | **Take it, by joint:** a joint is keyed as one, its angles are drawn as curves with handles of their own |
| **Keying sets** | What a press of *key* writes: the whole character, or what is picked | **Take it:** *what I moved* (usual), *this part of the body*, *everything* |
| **Inverse kinematics** | Pull the hand and the arm follows | There for arms and legs. **Add:** how long the chain is (only the arm, or with the chest), and for fingers, from the tip |
| **Actions and the NLA** | A movement is a thing of its own; movements lie in tracks over each other. A higher one replaces the lower, or adds to it, with a strength that can be a curve | **Take it.** This is the author's fifth point. Blender lets a movement hold only the joints it moves, which is all that is needed for a fist over a walk |
| **Bone collections** | Groups of bones to show, hide, or show alone | **Take it** as the parts of the body: with fifty joints, one sees the right hand only |
| **Pose library** | A pose with a name and a picture; it can be put on a few bones only, and only in part | Poses can be saved for a character. **Add:** hand shapes among them, and *how much* |
| **In-between tools** | At a frame between two keys: nearer to the one before, nearer to the next, more exaggerated, calmer | **Take it.** Four sliders, and the best help there is for precise work |
| **Motion paths** | The way a joint takes through space is drawn, a dot a frame | **Take it.** One sees at once where a hand stutters |
| **Rigify, drivers, a hundred controls** | Ready-made control panels for professionals | **Leave it.** It is why Blender takes months to learn |

Blender's own newer system (actions with layers inside) goes the same way, but its layers are not in its interface yet. Nothing there has to be waited for.

## 5. How it would work in loom2

**One skeleton, 52 joints.** Hips, three for the spine, neck, head; on each side clavicle, shoulder, elbow, wrist, three for each finger, hip, knee, ankle, ball of the foot. Beside them, the place of the whole figure. It is joint for joint the tree the free movements were made on, and what the body reader and the movement model give can be carried over to it. The twelve of today are among them, so what is in a project now can keep playing as it does.

**A place for the joints: *Skeleton*, in the Cast.** The picture at the left, the 3D body in the middle, the parts of the body at the right. Joints are dragged in either. The hands get their bones from their own shape, the feet too, and every one can be corrected. *Try it* bends one part at a time, so that one sees whether the clay follows well. This is where joints are put; nothing is animated here.

**A place for movement: the timeline in the *Shot* room**, and the same one in the Cast for making a movement with nobody else in the way. One editor, not two.

- **Rows by parts of the body:** the whole, upper body, head, left arm, left hand, right arm, right hand, legs, feet. Closed they are one row with all the keys.
- **Keys and curves:** pick joints, turn or pull them, and what was moved is keyed at the playhead. *Curves* shows all picked joints at once.
- **Movements as bars on those rows.** A walk lies on the whole body, a raised arm on the right arm, a fist on the right hand. Each bar has a strength, a way in and out, a speed, and *instead* or *on top*. Every bar can be opened and is keys and curves inside.
- **Any stretch of keys can become a movement** with a name, to be used again, mirrored, or put on somebody else.
- **Play:** forwards and backwards, at full, half and quarter, and the stepping that is there, all beside the timeline. As the author says, no other player anywhere.

**The basic movements are beginnings, not results.** The 87 free ones come with their fingers, can be cut down to a part of the body (*only the arms of this one*), and lie open as curves. That keeps them inside the author's rule: tools, no premade solutions.

**Moving by mouse while the clay plays** ([16](16-moving-by-hand.md)) is not built. The author decided for curves and precision.

## 6. Movement and skeletons from AI models

### 6.1 One skeleton, seen as clay and as openpose

**Openpose is a drawing, not a skeleton of its own:** 18 points of the body in agreed colours, 21 for each hand, 3 for each foot, flat, as one camera sees them. All of these points come from the 52 joints of §5: the face's from the head, the fingertips and toes from the ends of the last ones. So there is one movement, kept once, and three ways to look at it: the clay, its depth, its openpose. Change a curve and all three change.

| Direction | Today | Missing |
| --- | --- | --- |
| **Clay → openpose** | Drawn by loom2 itself, exactly, for every image, hands and feet too. *From the clay's movement* in the *Shot* room has *its poses*; a keyframe made with Qwen can be held to them | It is drawn by a click (6 and 9 s for the two shots of T5, drawn as depth) and cannot be seen while one works. The hands in it are the mannequin's until S3 |
| **Openpose → a clip** | LTX-2.3 in the *Shot* room. In the new version this has run on the card only with the depth, not with the poses | The models that follow poses best: see below |
| **Openpose → clay** | Nothing. Poses are read from photographs and painted pictures | Reading an openpose file or picture, and giving it depth |
| **A film → openpose or clay** | In today's version the points of people in a picture are read with SDPose | Films (§6.2, SAM 3D Body) |

**How well the models follow it,** measured here in October and November, the share of joints that land where the openpose has them:

| Model | Measured | Where it is today |
| --- | --- | --- |
| LTX-2.3 | on poses 3 of 5 clips followed, on depth 4 of 5; 147 s. Followed with one person in 2027, just short of it with two ([18 (c)](18-the-movement-trials.md)) | both versions |
| Wan 2.2 Animate | 0.81 to 1.0 on the first four shots, 0.99 and better since; the hands three times as good when they are drawn in the guide. **One person at a time**: with two it failed in E19. Two people from a first picture in the drawing's pose: followed, 0.85 to 1.0 ([18 (c)](18-the-movement-trials.md), 2027-01-01) | today's version only |
| Wan 2.2 Fun Control | 1.0 on one person, in 118 s where Animate took 264 to 297. Two people followed, 0.86 to 1.0, in 113 s ([18 (c)](18-the-movement-trials.md), 2027-01-01) | on the disk, in neither version |
| SCAIL-2 (2026) | not tried. Its makers: several people, told apart by colour; weights MIT, code Apache 2.0. Its skeleton is drawn **with depth**, as rods, and the engine has its nodes | not fetched; its size was not stated on the pages read |

**What openpose cannot say:** which arm is in front, how large a body is, where the walls and the cup are. That is why depth did better with LTX. A person alone is best led by openpose, a room with things by depth. Both are drawn from the same clay, so it is a switch and never more work.

**From a storyboard picture, no library is needed.** The author's wish of the same day: a picture, its poses read, and the clay has the skeleton at once. That is *Read from the picture*, one of the ways to begin a keyframe's clay (D300): everybody in the picture is read as a body in 3D, in seconds, and stands in the clay in that pose; *Pose from the picture* gives one pose to somebody who stands there already. Its trial passed 9 of 12 pictures. What is missing is to **see** it: the openpose over the keyframe's picture, which comes with S1.

**From openpose to clay, two ways.** A flat drawing leaves open, for each arm and leg, whether it comes towards the camera or goes away from it.
1. **By calculation:** the lengths of the bones are known from the body, so a limb drawn short is one that points at the camera or away. loom2 puts the joints there, takes what a body can do, and offers *towards me / away from me* for each limb. No model, at once.
2. **By a picture:** a picture is painted to the openpose, and the pose is read from that in 3D, as loom2 does today. Slower, and it finds the depth by itself.

**The two links the author gave**
- **OpenPose itself** (CMU) is a program that reads poses from pictures and films. It has no collection of movements, and its licence is for non-commercial research only. loom2 needs none of it: it draws the form itself and reads poses with SDPose, whose licences are free (D104).
- **The pose pack on Civitai** says *free to use for any and all projects, commercial or otherwise*: 46 single poses in its first version, with files of their points (JSON) in the second. Single poses, no movements. The pack was not opened here; whether hands are in it is not known. It would be a good first test for reading openpose.

So free openpose collections give **poses**; **movements** come from the 87 free ones, from films, and from Kimodo. All of them end as curves on the same skeleton, and from there as openpose.

### 6.2 Models that make or read movement

Licences read at the source, against EU terms (D17) and for the data behind them (D185).

| Model | What it does | Licence | Fits this machine? | For loom2 |
| --- | --- | --- | --- | --- |
| **Kimodo** (NVIDIA, March 2026) | Makes up to 10 s of movement from words, **from poses at moments, from hands and feet that must be somewhere, from a path on the floor**, or any of these together | Code Apache 2.0, model *NVIDIA Open Model License*: commercial use allowed, results are the user's. Trained on 700 hours of recordings that may be used commercially, not on the blocked data | Under 3 GB with its word part on the processor, they say. Written for NVIDIA cards; tried here on the processor, without words: 44 to 48 s for 3 s of movement | **Tried** ([18 (a)](18-the-movement-trials.md)): better to look at than loom2's straight in-betweens in 9 of 10, and it reaches both poses, but the feet slide more than the mark allowed. Whether it comes in S6 is the author's to say |
| **ARDY** (the same people, July 2026) | The same while one steers, in real time | as above | tuned for NVIDIA | Later, if at all: it is a player, and precision is what is wanted |
| **SAM 3D Body** (Meta) | The pose of everybody in a picture **or in a film**, hands and fingers included | SAM licence, worldwide, no military use | **In loom2 already** for single pictures: 2 GB, about 1 s a picture. Its nodes for films and smoothing are in the engine loom2 runs on | **Tried on films** ([18 (b)](18-the-movement-trials.md)): right and steady for one person who can be seen and does not run; people who cover each other, and the hands, not |
| **SkinTokens** (2026, follows UniRig) | Puts a skeleton and its binding into any 3D model | MIT | Wants 14 GB and NVIDIA's own software | Not now. loom2's own way was right on 4 of 4 hands in a second. To be looked at again for creatures |
| **HY-Motion** (Tencent) | Movement from words | **Its licence does not apply in the European Union** | – | **Out**, as Hunyuan3D is |
| CMDM and others measured in November (E60) | Movement from words | trained on data loom2 may not use | – | Out (D185) |

**What to know about Kimodo before trusting it**
- **It knows no fingers.** It works on 30 joints; the hands come back at rest. Fingers stay with the curves and the hand shapes. The two go well together: the model makes the body's movement, a fist lies over it.
- **Its word part needs Llama 3 from Meta**, which is given out only to somebody who signs in and accepts its terms. That would be the author's to do. **Without words it is not needed:** the code sets empty words to nothing, so poses, hands, feet and paths should work alone. Seen in the code, not tried.
- It is best with fewer than 20 keyed moments, one or two actions at a time, and everyday movement: walking, gestures, handling things, fighting, dancing, moods. Sport is not (their own example: baseball).
- It does not hit the given poses exactly by itself; a second step corrects that, and the sliding feet.

**The way that could suit loom2 best** joins what is there: two keyframes of the storyboard → their poses read from the pictures (there today) → Kimodo makes the movement between them → it lies on the timeline as curves → the author corrects it, and lays the hands over it → the clay carries the clip, as in wave 4. Every step is a tool of its own and can be left out.

## 7. In which order

Each step is useful by itself. S1 to S4 come before wave 5 (D315).

| Step | What | Seen by |
| --- | --- | --- |
| **S0** | **Three trials, no building.** (a) Kimodo with poses only: two keyframes' poses, 3 s between them, ten pairs, against loom2's own in-between. (b) SAM 3D Body on three short films: how steady, how good the hands. (c) One movement of the clay as openpose into LTX, Wan Animate and Wan Fun Control, one person, then two | films side by side for the author; marks set before the runs. **Run on 2027-01-01** ([18](18-the-movement-trials.md)): (c) passed, (a) and (b) each missed a mark |
| **S1**, built | Play backwards, half, quarter; **openpose as a look of the clay**, alone, over it or over the keyframe's picture, live under the playhead. In a keyframe's own clay too | at once; both depend on nothing |
| **S2**, built ([19](19-one-skeleton.md)) | The 52 joints, keys by joint, old scenes playing as before | every scene of the tests and of a copy of a real project, frame by frame the same |
| **S3**, built ([20](20-the-skeleton-in-the-model.md), D316, D317) | The skeleton read from the 3D model and corrected by hand. Bones in the models' own hands and feet; *Skeleton* in the Cast with them in it | four hands in six shapes, two feet rolling, side by side |
| **S3b**, built ([21](21-from-the-clay-to-a-clip.md)) | The pose models that passed S0 (c) in *From the clay's movement*, with all their settings: **draft in clay, one click to openpose, a clip to test it** | the same four seconds as clay, openpose and clip, side by side |
| **S3c** ([19 §8](19-one-skeleton.md), D318) | Calm curves: a joint's turn counted from the middle of its reach, and the joint following its curves | an arm raised forwards over the head without a jump in any curve; every old scene as before. **Built 2027-01-01, both passed** ([22](22-calm-curves.md)) |
| **S4** | Movements on parts of the body, over one another; the free ones with their fingers | he walks, raises an arm, closes the fist: three bars. **Built 2027-01-01** ([23](23-motions-over-one-another.md)) |
| **S5** | The precise tools: several joints in *Curves*, in-between sliders, paths through space, parts of the body alone | a hand that reaches for a cup and takes it, by keys alone |
| **S6** | The models that passed S0 (a) and (b), as sources of movements, with all their settings; **openpose files and pictures read into clay** | from two keyframes to a clip; a pose of the pack on somebody's clay |

**The risk sits in S2.** It changes how every pose is kept, and poses are in scenes, kept poses, saved movements, keyframes' clay and what the clips follow. It is done with both forms readable and today's films compared before and after, or not at all.

**One open point for S2:** three angles of a shoulder can be drawn as curves, but a shoulder that turns far can flip over between two keys. Elbows, knees and fingers have one or two angles and no such trouble. For shoulders and hips loom2 turns the short way round, as a whole, and the curves show what comes of it. Blender has the same difficulty and gives the choice; here it is worked out when S2 is built.

## 8. What the author decided

Every recommendation was taken on 2027-01-01 (D315). Trials (a) and (b) have run since and missed a mark each ([18](18-the-movement-trials.md)), so as the rule stands S6 would hold only the reading of openpose. The author sees the films and says whether it stays so; SQ5 belongs to that question.

| | Question | Recommended |
| --- | --- | --- |
| **SQ1** | The full skeleton (52 joints), or today's twelve with only hands and feet added? | **The full one.** Clavicles and a spine in three parts carry a raised arm and a bend, and the free movements have exactly these joints |
| **SQ2** | What does a key hold? Only the joints that were moved, or the whole body as today? | **Only what was moved**, with *this part* and *everything* beside it |
| **SQ3** | When two movements want the same joint, which one wins? | **The upper row**, with *on top* and a strength as the other way. Today it is the one that began later, which cannot be seen on the timeline |
| **SQ4** | May trials (a) and (b) of S0 run? Kimodo is a download of 1.1 GB, without its word part; SAM 3D Body is here | **Yes to both.** They decide whether S6 exists, and change nothing in S1 to S5 |
| **SQ5** | Kimodo's words: would the author accept Meta's terms for Llama 3 with their own account, if the trial without words is good? | **Decide after the trial** |
| **SQ6** | Where in the plan? Before wave 5 (finishing), or after it? | **S1 to S4 before it.** Wave 5 has a way to a clip where each figure performs alone, and that gains most from hands and parts of the body |
| **SQ7** | Openpose: may trial (c) of S0 run? All three models are on the disk | **Yes.** It decides which model the clay is tested with, and whether two people at once work |
| **SQ8** | Reading openpose into clay: early, or last with the other sources? | **Last (S6).** Movements are worth more than single poses, and those are in the library and can be read from pictures already |

## 9. What was not looked at

- Faces. A skeleton does not move them, and lip-sync is there.
- Creatures with other limbs than two arms and two legs (tails, wings). Put off by the author before (D189).
- How two people touch (a handshake). Holding a hand to somebody else's joint is there; more is not planned.
- Cloth and hair that swing along.

## Sources

Blender's manual: [timeline](https://docs.blender.org/manual/en/latest/editors/timeline.html), [curves](https://docs.blender.org/manual/en/latest/editors/graph_editor/fcurves/introduction.html), [blending of movements](https://docs.blender.org/manual/en/latest/editors/nla/sidebar.html), [inverse kinematics](https://docs.blender.org/manual/en/latest/animation/armatures/posing/bone_constraints/inverse_kinematics/introduction.html), [bones and their parents](https://docs.blender.org/manual/en/latest/animation/armatures/bones/properties/relations.html), [bone collections](https://docs.blender.org/manual/en/latest/animation/armatures/properties/bone_collections.html), [pose library](https://docs.blender.org/manual/en/latest/animation/armatures/posing/editing/pose_library.html), [in-betweens](https://docs.blender.org/manual/en/dev/animation/in_betweens.html), [keying sets](https://docs.blender.org/manual/en/latest/animation/keyframes/keying_sets.html), [motion paths](https://docs.blender.org/manual/en/latest/animation/motion_paths.html); [actions with layers](https://developer.blender.org/docs/features/animation/animation_system/layered/).

Models: [Kimodo](https://github.com/nv-tlabs/kimodo), its [limits](https://research.nvidia.com/labs/sil/projects/kimodo/docs/key_concepts/limitations.html), [constraints](https://research.nvidia.com/labs/sil/projects/kimodo/docs/key_concepts/constraints.html), [skeletons](https://research.nvidia.com/labs/sil/projects/kimodo/docs/key_concepts/skeleton.html) and [licence](https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/); [ARDY](https://github.com/nv-tlabs/ardy); [SAM 3D Body](https://github.com/facebookresearch/sam-3d-body) and [its film workflow](https://docs.comfy.org/tutorials/utility/sam3d-body); [SkinTokens](https://github.com/VAST-AI-Research/SkinTokens); [HY-Motion's licence](https://github.com/Tencent-Hunyuan/HY-Motion-1.0/blob/master/License.txt); [OpenPose](https://github.com/cmu-perceptual-computing-lab/openpose) and [its licence](https://github.com/CMU-Perceptual-Computing-Lab/openpose/blob/master/LICENSE); [the pose pack](https://civitai.com/models/22214/openposes-collection), read through the site's [public data](https://civitai.com/api/v1/models/22214); SCAIL-2: [code](https://github.com/zai-org/SCAIL-2), [weights](https://huggingface.co/zai-org/SCAIL-2), [its skeleton](https://github.com/zai-org/SCAIL-Pose).

In loom2: `frontend/src/suites/stage/anim.ts` (keys and movements), `figureChannels.ts` and `FigureCurves.tsx` (curves), `motion/retarget.ts` (carrying a movement over), `builders.ts` (the twelve joints); `passes.ts` (the openpose drawing); journal 2026-10-12 16:59 (E11), 2026-10-19 (E25, D101), 2026-11-04 08:15 (E60), 2026-11-17 10:10 (E68c) and 2026-12-30 (T1).
