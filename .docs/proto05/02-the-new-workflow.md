<!-- markdownlint-disable MD013 -->
# 02 · The new workflow

Second version, after the author's answers of 2026-12-28 ([07](07-questions.md)). The words are explained in [08](08-dictionary.md).

## 1. One thing goes through: the keyframe

```
 Storyboard                                   Shot                                Episode
 sketches: many, free, any shape
    │ keep a few
    ▼
 ┌───────────┐ ┌───────────┐   time    ┌──────────────────────────────┐ order ┌──────────────────────────────┐
 │keyframe 1 │ │keyframe 2 │ ────────▶ │ keyframe 1 ───▶ keyframe 2   │ ────▶ │ shot 1 │ keyframe 3 │ shot 3 │
 └─────┬─────┘ └─────┬─────┘           │ clip · finishing · sound     │       │  (holds the place until its  │
       └── cast ─────┘                 └──────────────────────────────┘       │   shot is made)              │
            └── clay, when it helps ────────────┘                             └──────────────────────────────┘

 Bin: everything the project holds, in one place, beside the three rooms
```

Three rules follow:

1. **A picture owes nothing.** It is a sketch until the author keeps it. It becomes part of the cast only when the author picks something out of it.
2. **A keyframe is a shot of one until it is joined with a neighbour.** Nobody has to "make a shot".
3. **The order on the board is the order of the story.** There is no second place where order lives, and no branches (BQ2).

## 2. Step one: the storyboard

**Prototype.** Type and press *Make*; or draw, bring in a photo, change what is there. Pictures pile up on the *Sketches* wall, in any shape and size. Making is quick and
rough here, and nothing asks for a name.

**Keep a few.** *Keep* puts a sketch on the board as a keyframe. Now it has a place in the order, what happens in it, its lines and how long it holds.

**Frame it.** The picture keeps its own shape; the film sees its *framing*, always in the project's 16:9:

- the framing is moved and sized over the picture, or set to the whole width or height;
- when the picture is too narrow or too flat for it, it is extended, or gets bars. The author picks which;
- one large picture can give **several keyframes**: the wide view and a closer one from the same pixels, so they agree by themselves. A camera can also travel from one to the other;
- loom2 says how many pixels the framing holds, and when that is too few for the clip.

**Make them consistent.** Click the woman in the picture, *Add to the cast…*, name her. Her cut-out is her first *basis* picture. From now on `@Mara` in the words brings her basis along.
When pictures are not enough, she gets a clay body, which can be shown to the model from any side. How this works, what was measured and what is still to be tried: [09](09-consistency.md).

| Tool | What it does |
| --- | --- |
| **Side by side** | one member cut out of every keyframe they are in ([mock-up](img/new-cast.png)) |
| **Made with an older one** | change Mara's coat, and the keyframes made before that are marked |
| **Redo in the picked keyframes** | only that member is made again, inside the outline. The rest stays |
| **Make this one …** | a person already in a picture is turned into a member of the cast |
| **The look** | one style for the board. Can be switched off for a keyframe |
| **The clay** | the same bodies and the same place from another side |

Nothing here runs by itself. Every one is a button that shows its model, its settings and what it costs in time (D269, both rules).

## 3. Step two: movement

Open a shot and its keyframes lie on a timeline. The road goes from cheap to exact, and the author stops where the result is good:

| | Way | Needs clay |
| --- | --- | --- |
| **1** | **From the keyframes**: LTX or H3 hold the pictures at their moments and make what is between them (built: D241, D278) | no |
| **2** | from one keyframe, from basis pictures of the cast, or a film of one's own | no |
| **3** | **From the clay's movement**: when 1 does not give a useful clip. The arrangement of each keyframe becomes keys: the camera travels, the figures go from pose to pose or play a motion | yes |
| **4** | the keyframes and the clay together: pictures at their moments, the clay leading between them (built) | yes |
| **5** | **Each figure on its own** (*Layered*, kept by BQ4): performed one by one and put together | yes |

A keyframe gets its clay here, or while making the storyboard consistent, whichever comes first. The same arrangement serves both.

The clip lies on a track of the same timeline. Finishing goes on tracks above it (face, detail, lip-sync, repair, colour, layers), and so do
frame fixes. There is one playhead, one viewer that shows *Keyframes*, *Clay*, *Clip* or *Finished*, and one *Properties* for what is picked. *Open as a graph* shows the same
steps as nodes, over the room (BQ3).

Any frame of a clip can be **taken back to the board**: *Keep this frame*.

## 4. Step three: the episode

The board is the first track, as a guide. The cut is filled from it on the first day: every keyframe holds for its length, so the story can be watched with
its lines before any clip exists. When a shot is made it takes its keyframes' place. Trims, sound, captions and exports are what Episode has
today.

## 5. The same story, today and then

A board of six keyframes with the same two people and one place, then the first shot moving. Read from the code and the walk in [01](01-the-app-today.md);
the right column is the plan, not a measurement.

| | Today | New version |
| --- | --- | --- |
| Before the first picture of the story | choose what it is; or make characters and a place in World first | nothing |
| Trying twenty ideas | twenty results in World › Sketches, away from the story | the Sketches wall, one click from the board |
| Places visited for each keyframe | 3 (World › Sketches, Clay › Draft, Story) | 1 |
| Reuse a person in the next picture | make a character of the whole picture, set references, go back, name them | click them, *Add to the cast*, `@Mara` |
| See whether she looks the same in all six | open pictures one by one | *Side by side* |
| Change her coat afterwards | redo each picture by hand | change it once, redo the keyframes picked |
| First shot moving | Clay › Scene, take keys, draw them, Clay › Draft, *From keys*, render | open the shot, *From the keyframes*, render |
| Finish it | Post, then Frames, then write back to Post | tracks above the clip |
| Watch the story so far | *Play* in Story (pictures), or assemble a cut | the Episode, always filled |

## 6. More than one way still holds

The author asked for many ways to a result (D259). Fewer rooms do not mean fewer ways:

| Someone starts with | They begin by |
| --- | --- |
| an idea in words | typing on the Sketches wall |
| a script | one keyframe for each line, pictures later |
| drawings or photos | importing them as sketches or, in order, as keyframes |
| a 3D layout | the clay of an empty keyframe, then drawing over it |
| a film | dropping it on a shot; frames of it can be kept as keyframes |
| a finished character | adding them to the cast from a picture or a model file, then using them |

## 7. What the author might not like

- **Basis pictures do not guarantee the same face, or the right place.** Measured: FLUX.2 dev kept both faces and still put two people on the wrong side in 2 of 6. The tools make drift
  visible and quick to repair. They do not remove it.
- **The most faithful way is slow.** FLUX.2 dev with four basis pictures takes about 2½ minutes a picture. Prototyping is for the quick models; the keyframes that
  are kept are worth the wait.
- **A larger picture is not a sharper clip by itself.** The clip models' settings today go up to 1280 × 704 at most, H3's to 1024 × 576. Large pictures help close framings, not the clip as a whole.
