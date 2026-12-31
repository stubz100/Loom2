# 05 · What is open

As of 2026-12-31, after wave 4 of the new version. When something here is done, it leaves this page and its result goes into 01–04.

## Next: the new version

**Storyboard first** (D288–D304): the plan, its seven waves and its trials are in [proto05](../proto05/06-how-to-build-it.md). Today's version gets repairs only.

**Wave 2, the cast**, is built (2026-12-30, [11](../proto05/11-the-cast.md)): the records, the Cast view, picking a thing in a picture, names in the words, *Redo in the picked keyframes*, the clay behind a picture and the look.
Two things came out of its tests on the card. Painted over a clay picture, somebody stood there twice in 2 of 8 keyframes, and a woman whose clay is seen from the side faced the camera (2f, taken as it is; the count finds such doubles).
And a look's picture brings its place along with its light, so the look's words do the work (D297).

**The author's first own project in it** (2026-12-30) changed how pictures are made: the bar at the foot is a band with a selector and three columns (D298), and a picture can be looked at large (D299).
Their second look at it, the same evening: the way into editing, the tool column and the empty boxes are mended (D301). Every run is kept as a small picture beside the selector, a place's name is no longer painted as a sign, *with its picture's seed* keeps a
place as it is, and the count of people is in the menus only (D302, [13](../proto05/13-runs-and-names.md)).

**Wave 3, the clay**, is built (2026-12-31, D300, [12](../proto05/12-the-clay.md)): a keyframe's own arrangement, *Read from the picture*, the basis pictures that fit the side somebody is seen from, the clay of the cast made in the Cast, a picture cast on its place, and the whole way once on the card.

**Info** (2026-12-31, D303), from the author's first look at the Cast: a tab at the right says how the picked picture or 3D model was made, everywhere in the Storyboard room and in the large look, and the words of somebody no longer go away when their clay is opened.
Clips have the same tab since wave 4.

**Wave 4, the Shot room, moving**, is built (2026-12-31; D304, [14](../proto05/14-the-shot.md)) and tried on the card: the shot out of keyframes with its timeline; the ways to a clip without clay; the clay that moves, and clips that follow it; pictures from lines drawn by hand; *Open as a graph*.
T5 gave one answer to know when working: with the clay **and** both keyframes held fully, somebody was doubled or two rooms lay over each other for about half a second; with the second keyframe held by half, or only the first held, never. The author's look at the clips is wanted. Next wave 5, finishing, at their word.
The author's own six keyframes are still wanted beside it, no rush: what they find while making them in the Storyboard room can change the plan.

**The Qwen picture models** (the author, 2026-12-31; D305, [15](../proto05/15-the-qwen-family.md)): Qwen-Image-2.1 is among the picture models, holds a picture to the clay and turns somebody to any side; Qwen-Image-Layered takes a picture apart. Built, and mostly tried on the card (T6, T7). Still owed, in this order: each new way once through loom2 itself on the card; the last trial pictures (a softer hold, *Refine* with another seed), with
pictures for the author beside FLUX.2 dev's; a word where a new picture would go on from one made with the same seed, which burns with 2.1; whether Qwen-Image-Edit 2509 can go. Then the small things below, then wave 5 (the author, 2026-12-31).

The trial on consistency is judged (2026-12-29, D293): FLUX.2 dev shown the clay in its own colours keeps who people are and where they stand, so clay assets become part of the cast in wave 2 (step 2f) ([10](../proto05/10-the-trial.md)). With the
place as a clay set as well, a shop stayed the same from behind and from above in 6 of 6 (3f, [12 §5](../proto05/12-the-clay.md)). The author has not judged that sheet yet.

T4 passed on 2026-12-29: the picture editor and the 3D view can both be live in one window ([06 §3](../proto05/06-how-to-build-it.md)).

**For the alpha:** licence ticks ask again, and whether an `open` build is wanted (D290).

## Small things owed

What draws on a model ends with a run on the graphics card, one job at a time, and pictures or clips for the author.

- Pixal3D 4 sides spends about 11 of its 12 minutes reading the pictures, in one step of the engine's. Whether that can be made faster was not looked at.
- On Windows a file that is being read cannot be deleted. The Frames bench waits for the reader since 2026-12-29; about 35 other places delete a file directly (`finishers.py`, `cuts.py`, `queue.py` and others).
  None has failed so far; each wants a look, whether a page can be reading its file (`fsio.unlink` waits).
- The editor's *Pick colour* divides by the transparency once more than it should with WebGPU, so a colour picked from a half-transparent spot with nothing behind it would come out too bright. Read in the code on 2026-12-29, not tried.
- **The picture area is black for one frame** when a tool makes the option bar higher or lower (from the brush to *Pick a thing*, say): the canvas takes its new size at once and is drawn in the frame after. In both versions; seen in a recording on 2026-12-30, not mended.
- **Three clicks with Ctrl held in the Bin.** Edge's own *magnify image* opened over a picture when Ctrl was pressed twice above it, and the page took no more clicks. Mended for the tiles of the Storyboard room on 2026-12-29 (the
  browser no longer sees a picture there, only the tile). The Bin's tiles are built the same way and were left as they are; whether loom2's own window does it too was not looked at.
- **Words find one thing.** SAM 3 gives back only the best match for a few words unless a number follows them (*chair:8*), so *look for it* with "chair" picks one chair. A *how many* beside the words would say so.
- **The clay's own hands and feet do not bend** (D296): the models keep them as they were made, so fingers, ankles and the ball of the foot stand still in an animation. The fitted ones are two settings, switched off. A way to have both,
  the model's own hand on finger bones fitted into it, is not built. A guide video's pose still carries the mannequin's resting hand, so its hands and the clay's can differ.
- **The words about somebody cannot be left out of one picture**, only their basis pictures can. On the card (2026-12-29) *a sneaky look … piercing eyes* turned a woman's face to the camera in a picture that shows her from behind, and a long list of a pump's parts pulled it into a panel of its own; shorter words mended both, though they brought her twice into another picture.
  A click beside *Leave them out* could do the same for the words. Proposed, not built.
- **A second press on *Add layer ▾* opens its menu again** instead of closing it (Post, today's version). *Attach a line…* beside it did the same and was repaired on 2026-12-30; this one was left as it is.
- **A drag round the place's picture is lost when a new picture lands under it** (World ▸ Place ▸ Clay ▸ All round, today's version): the strip is built anew for the new picture and forgets the drag that is under way. Found on 2026-12-30 by a browser scenario that dragged 40 ms after the picture came; one drags again and it works. Not mended.
- **A close-up with the clay as a guide** still showed the same man twice (keyframe 5; painted over it was right). The trial had already seen that a guide steps back from a close picture.
- **A lead on somebody standing there twice.** With all their basis pictures, two people seen from the side stood there a second time in 2 of 3 pictures, from behind, much as a basis picture shows them; with those pictures left out in none of 6 (3c, [12 §5](../proto05/12-the-clay.md)), and in none of the 21 of 3f, all with only what fits. The way with all of them was not run again.
- **A model's arms can be longer than its skeleton's** (Walter's are): the skeleton is read from a flat picture, and arms reaching forward look short in it. The clay is bound where the arms really are; the skeleton itself was left as it is.
- **Words from a look's pictures.** The words bring the look, and today the author writes them. loom2 has a small model that rewrites a prompt from a picture (*Enhance words*, D201); whether it can write down the light and the colours of a look's pictures was not looked at. Proposed, not built.
- **A look on other models.** Its pictures were tried with FLUX.2 dev only, and a LoRA file in a look was tested without the card.
- **The large look at a picture everywhere.** The small icon is on the pictures of the Storyboard room and its Cast. The Bin, today's World, Shots and Post do not have it yet; the author wants it there later (D299).
- **Saving a picture shows its file's number** (*a new version in the Bin (ast_…)*), in both versions. It says nothing to a person; left as it is.
- **What should not be in it does nothing with FLUX.2 dev**, in both versions. The field is open for it, but the model runs without that part at the guidance it is used with, so the words are dropped. *Info* says so on the finished picture since 2026-12-31 (D303); the field itself still says nothing before one presses *Make*. Found 2026-12-30. **Shelved by the author on 2026-12-31**: the model has no negative prompt, but it can take negative comments in its prompt. How the field could make use of that was not tried.
- **Change it with words could keep the rest where it was.** Made with the seed the picture itself was made with, everything the words do not speak of stays in its place (13 §3, 12 §5). Today that seed has to be typed in. Proposed: *with this picture's seed* beside the words, as a place has it now.
- **Remove paints somebody else** where a large person stood close to the camera (*Remove* with Klein, twice, with tight and with loose outlines). The way round it is the line above.
- **The grey of a place, picked in one click.** The form says how much of what the camera sees has no picture. Closing it is five steps by hand: take the view, open it, the wand, *Inpaint*, cast it. The view could open with its grey already picked. Proposed, not built.
- **The Cast says that the faces of a set laid out of blocks are blank** although pictures lie on them: the line comes from today's version and counts only pictures the set was built from. Not mended.
- **"nothing running" breaks into two lines** in the top bar when the window is about 1180 px wide.
- *Change…* in the Storyboard room is today's column of the picture editor and still says *references* and *candidate*, which the new version calls basis pictures and sketches.
- **Moving somebody by hand while it plays** ("recording by mouse"): the study for the new version named it as something loom2 has. It never had it. It would be a new tool, the author's to decide.
- **A film brought in has to be an .mp4 or a .webm.** A .mov, as a camera or a phone makes, is not taken.
- **From outside, a place in a keyframe's clay is a grey box** until *Walls seen from behind are left out* is switched on. A shot's clay begins with it on. Whether a keyframe's should too is the author's to say.
- **A layered shot of today's version does not say it is older after a change of posing keys or keyed settings alone** (somebody hidden from a frame on, say): what it compares holds neither. The clay's film in the new version sees every change. Read in the code on 2026-12-31; it belongs to *Layered* in wave 5.
- **A set taken out quickly complains.** When a place's set is taken out while its faces are still being laid on it, loom2 says "the set is gone, build it first", although nothing is wrong. In both versions; found on 2026-12-31 by a browser scenario while the graphics card was busy. It should simply stop. Not mended.
- **The bar of the drawing tool lies over the top left corner of the picture** one draws on, in both versions. Lines can be drawn under it, but not seen there.
- A picture made by another node of the draft as one of *Clip from references*' pictures: not built for today's version, the new version's basis pictures answer it.

## To decide

| | When |
| --- | --- |
| Kits: ready sets of things for a place. Put off by the author until the World waves were done (D273) | after the list above |
| MoGe-2 in the `open` build, after its licence changed ([03](03-models.md)) | only if `open` comes back (D290) |
| Blender exchange, and workspaces the author can arrange (proto03's K10 and K11) | optional |

## Waiting on the author

- **A walk through the app by hand** since the workflow review. Best after the World tools, so it is done once.
- **A look at** the shell bench and its racks, and at a scene's groups and fingers (D230–D240); at the clips of H3 from keys and from references (KY6, KY7).

## Known, not explained

- Windows now and then refuses a connection (`ERR_NO_BUFFER_SPACE`) with most ports free; about nine times since October. loom2 asks again and
  says so if the read stays lost (D280). Why Windows does it is not known: [the tests reviewed](../proto04_tests/00-review.md).
- Once, on 2026-12-27, a server test hung while its server closed. It has not come back in ten runs under load.
- Wan Animate gives a different result each time, even with the same seed; LTX gives one of two pictures depending on the engine's session.
  Compare several runs, and LTX only within one session.
