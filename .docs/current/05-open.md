# 05 · What is open

As of 2027-01-01, after wave 4 of the new version and the small things that had gathered (D308–D314). When something here is done, it leaves this page and its result goes into 01–04.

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
T5 gave one answer to know when working: with the clay **and** both keyframes held fully, somebody was doubled or two rooms lay over each other for about half a second; with the second keyframe held by half, or only the first held, never. The author's look at the clips is wanted. Before wave 5, finishing, comes how a skeleton is moved (D315): its trials have run, and its steps S1, S2, S3, S3b, S3c, the calm curves ([22](../proto05/22-calm-curves.md)), and S4, motions over one another ([23](../proto05/23-motions-over-one-another.md)), are built ([17 §7](../proto05/17-moving-a-skeleton.md)); next wave 5, finishing.
The author's own six keyframes are still wanted beside it, no rush: what they find while making them in the Storyboard room can change the plan.

**The Qwen picture models** (the author, 2026-12-31; D305, [15](../proto05/15-the-qwen-family.md)): built, tried on the card (T6, T7) and each way made once through loom2 itself. Qwen-Image-2.1 is among the picture models, holds a picture to the clay and turns somebody to any side; Qwen-Image-Layered takes a picture apart;
the older Qwen-Image-Edit 2509 stays, for it is three times as fast at changes by words and turns to the side asked for. Not looked at: the 8-bit files, pictures with a clear ground made by 2.1, words from pictures with Qwen3-VL, a control model for Layered (another 41 GB). The small things that loom2 could do without the card are done (2027-01-01, D308, D311 and twelve repairs); next how a skeleton is moved (D313, D315: steps S0 to S4 of [17](../proto05/17-moving-a-skeleton.md)), then wave 5.

The trial on consistency is judged (2026-12-29, D293): FLUX.2 dev shown the clay in its own colours keeps who people are and where they stand, so clay assets become part of the cast in wave 2 (step 2f) ([10](../proto05/10-the-trial.md)). With the
place as a clay set as well, a shop stayed the same from behind and from above in 6 of 6 (3f, [12 §5](../proto05/12-the-clay.md)). The author has not judged that sheet yet.

T4 passed on 2026-12-29: the picture editor and the 3D view can both be live in one window ([06 §3](../proto05/06-how-to-build-it.md)).

**For the alpha:** licence ticks ask again, and whether an `open` build is wanted (D290).

## Small things owed

What draws on a model ends with a run on the graphics card, one job at a time, and pictures or clips for the author.

- Pixal3D 4 sides spends about 11 of its 12 minutes reading the pictures, in one step of the engine's. Whether that can be made faster was not looked at.
- **The free motions twist a thigh and a shin for a moment.** In 23 of 87, when a foot tips back in the air, hip and knee turn about themselves by up to 180° for some four pictures of a step: the knee's way of bending is taken from where the foot points, and that turns over. The leg itself lies right, so the openpose is right; the clay's skin on thigh and knee is wrung. So since 2026-10-19 (`motion/retarget.ts`). To mend it the knee's way of bending would be read from thigh and shin while the knee is bent. Old scenes would look different in those pictures. Found 2027-01-01 (S4). **The author, 2027-01-02:** rather a lasting way to keep all movements healthy than a mend for this one; the next point.
- **Movements kept healthy, in a controlled way** (the author's question, 2027-01-02: inverse kinematics, or another way?). Proposed, not decided: one last step over the finished movement, after all rows and keys, that keeps knees and elbows hinges whose way of bending never turns over, holds every joint within how far it goes, and holds planted feet and hands across rows; each with a switch and its numbers, and the places where it had to act marked on the timeline. The parts are there singly: hands and feet that pull the arm or leg, how far a joint goes (it stops a handle only), feet held within one motion. Needs a short study and a decision before it is built; old scenes stay as they are until it is switched on.
- **A motion on both legs over somebody who walks lets the feet slide**: they are held only within one motion ([23 §7](../proto05/23-motions-over-one-another.md)).
- **Joints read from a 3D body: the hips come out 4 to 7.5 cm too high, the shoulders 2 to 3** (two mannequins whose joints are known, [20 §6](../proto05/20-the-skeleton-in-the-model.md)). Said beside *Read them again*; not corrected by a number.
- **A raised arm in a wide sweater tears a little in the armpit** when the shoulder is twisted too. *Smooth all* at 10 under *Surface* mends most of it; the default was not changed for one shot.
- **3D bodies made before S3 have no joints of their own** and bend by the flat picture's until *Skeleton* › *Read them from the 3D body* is clicked. Nothing is read unasked.
- **Two sentences with today's words in the new version**: *Make an entity from it…* and *no characters yet — make one in World*, in what stands at the right for somebody picked in the clay. Also *from World*, *its shell* and *in a final* beside somebody who has a 3D body. The tests' look for old words does not reach there. Found 2027-01-01.
- **After a tick in a checkbox no key works**, *Undo* among them, until one clicks elsewhere: loom2 takes every kind of field for one that is being typed in (`frame/useKeyboardMap.ts`). The ticks of the curves let go by themselves; a general mend would be small. Found 2027-01-01. **To be mended** (the author, 2027-01-02).
- **Two pictures made within the same second** stand in an order of chance, older first as often as not: when a picture was made is kept to the second. It shows with the tests' pretended engine only, no model is that fast. Shots had the same and keep finer times since J37. Found 2027-01-01.
- **The row with play, speed and the keys breaks into two** at 1600 pixels' width while the column at the right is wide. Everything can be reached. Found 2027-01-01.
- **Another angle of one layer alone** (D314, proposed): a person on their own layer turned, and put back as a layer in the same place. Today *Angle* takes all that shows.
- **Two weights have no address to fetch them from** (`flux2-small-decoder`, `flux2-turbo-lora`): where they are missing, the list shows them without a *Fetch* button and does not say why.
- **A close-up with the clay as a guide** still showed the same man twice (keyframe 5; painted over it was right). The trial had already seen that a guide steps back from a close picture.
- **A lead on somebody standing there twice.** With all their basis pictures, two people seen from the side stood there a second time in 2 of 3 pictures, from behind, much as a basis picture shows them; with those pictures left out in none of 6 (3c, [12 §5](../proto05/12-the-clay.md)), and in none of the 21 of 3f, all with only what fits. The way with all of them was not run again.
- **A model's arms can be longer than its skeleton's** (Walter's are): the skeleton is read from a flat picture, and arms reaching forward look short in it. The clay is bound where the arms really are; the skeleton itself was left as it is. With joints read from the model itself (D316) it is gone; it holds for bodies without them.
- **Words from a look's pictures.** The words bring the look, and today the author writes them. loom2 has a small model that rewrites a prompt from a picture (*Enhance words*, D201); whether it can write down the light and the colours of a look's pictures was not looked at. Proposed, not built.
- **A look on other models.** Its pictures were tried with FLUX.2 dev only, and a LoRA file in a look was tested without the card.
- **The large look at a picture everywhere.** The small icon is on the pictures of the Storyboard room, its Cast and, in the new version, the Bin. Today's World, Shots and Post do not have it; the author wants it there later (D299).
- **What should not be in it does nothing with FLUX.2 dev**, in both versions. The field is open for it, but the model runs without that part at the guidance it is used with, so the words are dropped. *Info* says so on the finished picture since 2026-12-31 (D303); the field itself still says nothing before one presses *Make*. Found 2026-12-30. **Shelved by the author on 2026-12-31**: the model has no negative prompt, but it can take negative comments in its prompt. How the field could make use of that was not tried.
- **What to avoid does nothing with LTX-2.3 and LTX-2.5** in a clip from keyframes, in both versions: these models run without that part, so the words are dropped, yet the form shows the field. *From the clay's movement* does not show it for them. Found in the code on 2027-01-01; the same as with FLUX.2 dev above.
- **Remove paints somebody else** where a large person stood close to the camera (*Remove* with Klein, twice, with tight and with loose outlines). The way round it is the same picture made again *with image 1's seed* and words without them (D311).
- **A layered shot of today's version does not say it is older after a change of posing keys or keyed settings alone** (somebody hidden from a frame on, say): what it compares holds neither. The clay's film in the new version sees every change. Read in the code on 2026-12-31; it belongs to *Layered* in wave 5.
- **A document's own notes go back to an older state with the next change of its layers.** The editor sends the notes it opened the document with, and the server takes them: how often it was saved, the picture it was last saved as, which parts of a take are its layers. Found in the code and in one of the author's files on 2027-01-01; what of it can be noticed in use was not looked at.
- A picture made by another node of the draft as one of *Clip from references*' pictures: not built for today's version, the new version's basis pictures answer it.

## To decide

| | When |
| --- | --- |
| Kits: ready sets of things for a place. Put off by the author until the World waves were done (D273) | after the list above |
| **A model for the way between two poses** (Kimodo): looks better than loom2's straight way in 9 of 10, 46 s on the processor, but its feet slide more than the mark allowed ([18 (a)](../proto05/18-the-movement-trials.md)). Whether it becomes a source of movements all the same, and then whether its words, which need Meta's terms for Llama 3, are wanted (SQ5) | before S6 |
| **A film as a movement** (SAM 3D Body): right and steady for one person who can be seen; not for two who cover each other, for hands, or smoothed while running ([18 (b)](../proto05/18-the-movement-trials.md)). Whether films of one person are enough, and whether SAM 3.1 may be fetched and tried for two | before S6 |
| **Skeletons of one's own** (D317): for aliens and monsters, and for things that open, a chest's lid or a car's doors. One puts the joints in, says what hangs on what and how far each turns. Wanted by the author for later; humans come first ([20 §4](../proto05/20-the-skeleton-in-the-model.md)) | after S3, no step yet |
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
