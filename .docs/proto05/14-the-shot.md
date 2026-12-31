<!-- markdownlint-disable MD013 -->
# 14 · Wave 4: the shot, moving, how it is built

Written 2026-12-31, before the building, from what the author asked for (BQ1–BQ10, D269), the rooms ([03 §3](03-the-rooms.md)), the road from cheap to exact ([02 §3](02-the-new-workflow.md)) and what loom2 already has.
**The wave is done when the author has made a first shot from two keyframes** ([06 §4](06-how-to-build-it.md)).

## 1. What is kept, and where (D304)

**A shot is one or more keyframes with time.** It is made from picked keyframes that stand side by side on the board. Each stands at a moment: the first at 0, the next when the one before it has held for its seconds. The shot is as long as all of them together.

**It is the record today's version uses for a shot**, with a list of keyframes and their moments. So the clips, their takes, the graph, the Bin and the Episode know it already, and today's version shows the same shot.

- **The board and the shot do not change each other by themselves.** Moving a keyframe in time in the shot leaves its seconds on the board alone. Another picture for a keyframe shows in the shot at once, and a clip made from the old one is marked as made before it. Nothing is made again by itself.
- **A keyframe stands in one shot.** For another one it is copied on the board, as today.
- **Taking a shot apart** leaves its keyframes on the board and its clips in the Bin.
- **What a model is given is the framing**, cut from the picture in the project's shape and at the picture's own pixels when the clip is made; the engine brings it to the clip's size. The picture itself is never cut. A look's grade is not in it: the grade goes over the clip in wave 5, as it goes over the board now.
- **No clay until it is asked for.** A shot made from keyframes has no scene.

**A way to a clip is a node of the shot's graph**, as in today's Draft. Its settings, its takes and what is out of date live there. That is why *Open as a graph* can show the very same thing.

What building 4b settled:

- **One press makes one clip.** Pressed again with nothing changed, *Make a clip* takes another seed; with something changed it keeps the seed that shows, so that only the change is seen. Presses wait in the queue, and the form stays open to changes meanwhile.
- **A clip is as long as its shot**, made up to the next length the model has, so it is never shorter. A model with a rate of its own keeps that rate, and the moments follow it. Where the shot is longer than a model can make, the form says so and says how long it may be.
- **The shot shows the newest clip until one is picked by hand**; then that one, until it is let go.
- **A clip says when it was made before a change** of the keyframes, their framing, their moments, how strongly they are held, or the length. Other words or another model do not make a clip an older one.
- **The words for the time after a keyframe begin as *What happens*** in that keyframe on the board. They are the author's to change, and the board's stay as they are.

What building 4c settled:

- **A way says what sets it apart** from another one of its kind: *from 1*, *1 to 2*, the model, how many clips it made.
- **What a model cannot do is said before the press**: that it does not end on a picture, or takes no camera move. Only models that can are offered.
- **Pictures of the cast** are picked from the cast or from the small Bin, each with what it shows, and can be brought into the words with a click.
- **A film of one's own** gives the shot as much as it is long, from where the author lets it begin; no model runs. It can be an .mp4 or a .webm.

How the clay moves (4d, written before the building):

- **The clay of a shot is one scene of its own**, made when it is asked for. It is as long as the shot and has its rate. It begins out of the clay of the shot's keyframes, or as an empty floor with a camera. The keyframes' own arrangements stay what they are; nothing done in the shot changes them.
- **What each keyframe's clay gives stands at its moment as keys:** where the camera is, where everybody stands and in what pose. Somebody who is in several keyframes is one figure throughout. What is the same in all of them gets no key.
- **They have to stand in one room.** Two arrangements read from two pictures each have their own floor. They are laid over each other by the place, when both have it; else by the people who are in both; else they stay as they are. A copied arrangement stands right already. The author can choose one of these, and sees which was used.
- **Somebody who is not in every keyframe** shows from the keyframe that has them until one that does not. The other choice is that they are there throughout. A place, the ground, the sky and the lights are always there.
- **Between two keyframes** everything moves smoothly by default; eased, straight and held are the other choices, for each key too.
- **A keyframe's clay changed later is said, not taken.** *Take its clay again* puts the new one at its moment. The keyframes list says for each: in it, changed since, not in it, or no clay yet.
- **Time moves the keys along.** Drag a keyframe and its keys go with it; what lies between two keyframes keeps its share of the way. A shot made longer or shorter at its end leaves everything where it is.
- **The tracks are today's**, on the same timeline under the keyframes: the camera, everybody with their keys, motions, holds and looks. There is one playhead. Undo takes back what was changed last, in the clay or in the times.
- **A picture from any moment.** The clay at the playhead can stand behind a new picture, as a keyframe's own clay can.
- **The recorded clay** is the clay as a film, in the Bin: what the Episode shows until the shot has a clip.

What building 4d settled:

- **The lanes stand on the timeline only while the clay shows.** Beside the keyframes or the clip there is one row, *Clay*, with a mark wherever something is keyed; a click on it opens the clay.
- **Undo is one thing.** The times and the clay have one history. A step pressed while the one before it is still on its way waits for it.
- **Walls seen from behind are left out** when the clay of keyframes is taken in. Laid into one place, the camera of a keyframe can come to stand outside its room and saw nothing but the grey outside of a wall: so it was with keyframe 3 of the bookshop, whose clay has no place. It is one of the settings of *How it is taken in*, and one of every place in a clay, also a keyframe's. There the walls are still drawn until the author leaves them out.
- **A motion goes on after the last one somebody has**, or from the playhead: two buttons, as each is wanted.
- **A keyframe's clay is saved before the shot asks whether it was changed**, also a change made a moment before the room was entered.

What building 4e settled:

- **What a clip follows is drawn before it is made, by a click.** The form says whether that film is as the clay moves now or older. A clip waits for it and never draws it by itself: the view is busy meanwhile (6 and 9 s for the two shots of T5), and what a clip follows should be seen first.
- **It follows the clay's depth or its poses**, and how closely is a setting. Only the models that can follow one are offered: LTX-2.3 today.
- **The keyframes and the clay go together.** *Each at its moment* holds the pictures as well, each as strongly as wanted; *Only the first* leaves the movement to the clay. T5 (§4) shows why both are there.
- **A sketch in the clay goes through a picture.** What is drawn over the clay by hand can stand behind a new picture, alone or together with the clay, at any moment of the shot; that picture is kept as a keyframe, and a clip is made from it. A way of its own from lines to a clip would
  have been the same two steps with the one in between hidden.
- **Poses read from a picture say which of the people there is meant**, by where they stand in it.

What building 4f settled:

- **The graph is a fourth thing the middle shows**, beside the keyframes, the clay and the clip, once the shot has a way. The ways stay at the left and the form at the right; the timeline gives way.
- **What today calls a node is a step here**, and it says what goes in and comes out: *begins with*, *follows*, *a clip*. A card shows the pictures it holds or made. A way is the same step seen as a form, so a change in one is there in the other.
- **One step at a time.** *Make this step* runs one, never what stands before it. When something before it is not made or is older, it says which.
- **A step that is not finished waits by itself.** Before, one line that led nowhere stopped the whole graph, the ways at the left too.
- **Steps made in the graph that give a clip stand at the left**, under *In the graph*. Such a clip is a clip of the shot like any other. The clip of a step inside a group goes to the Bin only, because a group is meant to be used again elsewhere.
- **A way does not go into a group**: at the left it would be gone.
- **Not offered here**: what belongs to finishing and to *Layered* (both wave 5), and what reads a scene of today's Clay, because a shot has its own. The list with a reason for each is `NOT_YET` in `studio/steps.ts`; a test holds it against every kind there is.

Not there, though the study said so: **moving somebody by hand while it plays** ("recording by mouse", [04 §5](04-features-kept.md)). loom2 never had it. Today's *Record* films the clay. It would be a new tool, and is the author's to decide.

## 2. The screen

| Where | What |
| --- | --- |
| in the row above | the shot's name, its length and rate; what the viewer shows, *Keyframes · Clay · Clip*, each once there is one; *Add a clip*; *Open as a graph* |
| at the left | the ways to a clip, each saying what it needs; the clay's tools and the motions while the clay shows |
| in the middle | one viewer |
| at the right | tabs: *shot* or what is picked on the timeline · *clip*, the way's words, model and every setting, with the time it takes and *Make* · *takes* · *info* (D303) |
| underneath | the timeline: keyframes, then what there is of the clay, the clip and the lines. A track that holds nothing is not drawn |
| at the foot | the board. A line over the keyframes shows which belong to one shot; a click on one opens its shot, or offers to make one |

There is no list of shots and no menu of shots (rule 5). Making a clip starts one model, and never by itself (D269).

## 3. In which order

Each step can be used by itself and is tested before the next.

| Step | What | Checked by |
| --- | --- | --- |
| **4a** | the record; *Make a shot* on the board; the room with its viewer, its timeline and the board at its foot; keyframes moved in time, the length, the rate; played with each keyframe held for its time. No model | offline and browser tests, pictures |
| **4b** | *From the keyframes* on LTX-2.3, LTX-2.5 or H3: words, words for each gap, how strongly each keyframe is held, every setting; takes; the clip on its track | browser tests, §4 on the card |
| **4c** | the other ways without clay: from one keyframe, with an end picture or a camera move; from the basis of the cast (H3); a film of one's own; *Keep this frame* | browser tests, one clip each on the card |
| **4d** | the clay moves: the arrangements of the keyframes become keys of one scene; the tracks of today's Clay on the same timeline, with motions, recording, walking along a path and the recorded clay | browser tests, pictures with real members |
| **T5**, then **4e** | *From the clay's movement*, and the keyframes and the clay together; from a sketch in the clay | T5 on the card, §4 |
| **4f** | *Open as a graph*, over the room | browser tests |
| **4g** | the whole way once: a shot from two keyframes, without clay and with it | on the card, §4 |

## 4. On the card

One job at a time, on a copy, each with its mark written before the run.

| When | What | Passes when |
| --- | --- | --- |
| **4b** | two neighbouring keyframes of the trial's bookshop, about 5 s, on each of the three models, one seed | on at least two of the three: both keyframes are reached at their moments, the people stay the same people, and there is no cut between them. Seconds and memory are noted |
| **4c** | one clip for each new way, on the same shot: *From one keyframe* on Wan, open and ending on the second keyframe; the same on the Camera model with a move to the left; *From pictures of the cast* on H3. With them the three clips of 4b on another seed, to measure the memory | it begins with its keyframe, and what the words say happens; the end picture is reached on the last image; the camera's move is seen all through; both people of the cast are known from their pictures; no cut in any of them |
| **T5** | the same two keyframes with their clay, 5 s, on the clay's depth, with and without the pictures held | both keyframes reached, one body throughout ([06 §3](06-how-to-build-it.md)) |
| **4g** | one shot, *From the keyframes* and *From the clay's movement* side by side | the author's eye |

A model that does not pass stays on the list with what was seen. No words or settings are tuned to one clip to make it pass (D221).

**4b passed on all three models** (2026-12-31, two seeds each, no fault). The second keyframe stood at 3.5 s. Both keyframes are reached, the people stay the same people, and there is no cut.

| Model | Clip | Seconds (first seed, second seed) | Memory | Seen |
| --- | --- | --- | --- | --- |
| LTX-2.3 | 1024×576, 121 pictures at 24 | 176 (the model loaded first), 162 | 9.6 GB | the calmest of the three |
| LTX-2.5 | 1024×576, 121 at 24 | 218, 297 | 10.3 GB | her hood hides her face for a second, with the first seed |
| H3 | 864×480, 124 at 24 | 183, 180 | 9.4 GB | with the second seed he points after one second already and waits; she looks into the camera before she looks up, with the first |

**4c passed**, with one flaw. Wan and the Camera model make 832×480, 81 pictures at 16.

| Way | Seconds | Memory | Seen |
| --- | --- | --- | --- |
| *From one keyframe*, open | 142 | 9.3 GB | begins with its keyframe; he shows the books with an open hand, she stays as she is |
| the same, ending on the second keyframe | 101 | 8.9 GB | the end picture is reached on the last image; both move as the words say |
| the same, on the Camera model to the left | 115 | 9.0 GB | the move is seen all through; **in the last second he turns see-through**, at the edge of the picture |
| *From pictures of the cast*, H3 | 136 | 8.8 GB | both are known from their pictures; the room is the words' own, as nothing else was given |

**T5: the clay carries the movement; the pictures as well need a lighter hold** (2026-12-31, LTX-2.3, 1024×576, 121 pictures at 24, one seed, no fault). Two shots: *still*, the keyframes of 4b with the camera standing, and *above*, in which the camera rises until it looks down on both.
How far a clip is from a keyframe at its moment is the mean difference of the colours, out of 255.

| Shot | Keyframes held | Seconds | Memory | From keyframe 1, 2 | Seen |
| --- | --- | --- | --- | --- | --- |
| still | each, fully | 188 | 9.3 GB | 3.1, 3.1 | both reached, but **from 2.3 to 3.2 s he is doubled, half see-through** |
| still | only the first | 140 | 8.6 GB | –, 18.3 | one body throughout; the clay alone lifts his arm |
| still | the second by half | 172 | 9.5 GB | 3.0, 17.7 | **one body throughout**, the arm as in the clay; the second is approached, not reached |
| above | each, fully | 144 | 9.5 GB | 2.8, 3.6 | both reached, the camera rises as in the clay, but **two rooms lie over each other for half a second** at 0.5 s |
| above | only the first | 147 | 8.5 GB | –, 37.4 | the camera follows the clay, one body each; her hood is gone and she looks different |
| above | the second by half | 147 | 9.6 GB | 2.7, 30.9 | one body each, the room of the first stays; her hood is gone, the second is not reached |

Against the mark: both keyframes reached, yes; one body throughout, **not with both held fully**. The arrangement and the picture disagree a little, and between two moments the model shows both. No setting is chosen for the author because of it (D221): how strongly a keyframe is held is a slider beside it, and
the way to better clips is a second keyframe that fits its clay.

**A clip that begins with the last image of another** (4f, LTX-2.3, 1024×576, 81 images at 16, 134 s, 9.3 GB): made step by step in the graph. The seam is smaller than the usual step from one image to the next (1.9 against 2.4 of 255), the same two people go on, no cut. She walks past him, which the words did not say.

**A picture from what is drawn** (4e). A kitchen drawn with the mouse on an empty clay, only the lines shown to the model; and a cat drawn into the clay of the keyframe from above, shown together with it. Mark: what is drawn stands where its lines are, no line is left over, and with the clay the two people stand as in it.

| Picture | FLUX.2 dev | Klein 9B |
| --- | --- | --- |
| the kitchen, only the lines | passed, 110 s with loading: window, woman, table and lamp in their places | passed, 38 s |
| the cat, with the clay | **failed at first**, 181 s: everything in its place, but pencil lines scribbled round both people | passed, 33 s: the cat a little lower and smaller than drawn |

Chance, or the sentence that tells the model what the lines are? Three sentences, three seeds, two models. How many of the three pictures had lines in them:

| The sentence speaks of | FLUX.2 dev | Klein 9B |
| --- | --- | --- |
| *lines drawn over it by hand … draw no lines* | 3 | 0 (in one, a small person stands beside the cat) |
| *the outline of something more put into it by hand* | **0** | 3: the outline stays round the cat |
| the same, *and nothing of the outline itself is left* | not run | 2 |

So no sentence of these does for both. Each model's record says which it needs (`Inputs.clay_drawn`): *an outline* for FLUX.2 dev, *lines* for all the others. Models beside these two were not tried. The sentence is a field in the form, as before.

## 5. Left for later


Finishing, frame fixes, colour, voices and *Layered* are wave 5, so the viewer has no *Finished* and no *Compare* yet. The board's track in the Episode is wave 6. Shots made in today's version that hold no keyframes stay there; bringing an older project over is not part of this wave.
