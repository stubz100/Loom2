# proto01_rig 02 · From the Hands and Feet views to a Shell bench

Status: **review and proposal, 2026-12-12 09:49; R4–R6 answered → D230 (2026-12-12 10:09).** Built: SB1–SB5 (D230, D231, §7–§10), D232 run forms and the bench's posing and region painting (§11), D233 the fit's rack (§12), D234 the other racks (§13). The author's look owed.

## 1. The request

The author, 2026-12-12:

> Do we need the hands/feet&legs bench? With the accurate mapping this part has become irrelevant — or is it not?
> The clay shell character's upper arms got stuck to the body, so when moving the arms, the body stretches also. Perhaps we should replace
> the hands/feet bench with a mesh fuse/diffuse/manipulate bench — perhaps we can get some insights from Blender here.

## 2. What the Hands and Feet & legs views still do

| Part | Today | After D227–D229 |
| --- | --- | --- |
| **Hand picture** (pick or make a close-up, read it) | the hand's *shape*: finger lengths, widths, count (D187) | **mostly redundant.** *Read the hands closer* reads the A-pose's own hands as well as a close-up does (E83); the hand's shape can be fitted from that read |
| **Hand numbers** (Inspector: count, lengths, widths, claws) | a ghoul's long fingers, a goblin's four | **still needed**, for hands a picture can't show plainly; they belong beside the body's numbers |
| **Clay hand on the shell's arm**, wrist dragged (FD3) | where the hand joins the arm | **still needed**: about the shell |
| **Feet picture** (a side view, read) | the foot's shape: heel, ball, toe | **partly**: front-on the foot's length can't be read (E83); the A-pose side view can be |
| **Shoe on the shell** (heel, ball, toe dragged onto the shoe; bends tried) | rigs the shoe | **still needed**: about the shell |

So the *pictures* are mostly redundant. What still matters is how the **shell** is bound to the skeleton.

## 3. What makes the arms stick: the weights

![upper-arm weight](img/weights-upper-arm.jpg)

The shell is bound by bone heat (`proxy.ts heatWeights`, E36, D138). Each vertex is warmed by its *nearest* bone segment by straight
distance, then the heat spreads over the surface. The upper arms' weight is shown in red on char01's shell:

- **At rest:** it runs across the whole chest down to the waist. 72 % of the torso's vertices, between the hips and the armpits, carry
  more than 0.2 upper-arm weight.
- **Arms raised:** the coat's whole front is dragged up with them into a sail.

The reasons:

- **No visibility test.** Pinocchio's bone heat, and Blender's *With Automatic Weights* after it, lets a bone warm only the vertices it
  can "see". Ours has no such test, so the upper arm warms a chest it lies beside.
- **One continuous surface.** A coat's sleeve and its body are one surface (Pixal3D makes one mesh), so the heat runs straight across.

## 4. What Blender offers

| Blender | What it is | For loom2 |
| --- | --- | --- |
| *With Automatic Weights* (bone heat + visibility) | a bone warms only what it can see | the cheap fix: our heat with a visibility test |
| **Weight Paint mode** | pick a bone; its weight as a heat map; brushes *Add*, *Subtract*, *Blur*, *Gradient*; *Auto Normalize*; X-mirror | the hand tool: paint where a bone may pull, with the mouse |
| *Normalize*, *Clean*, *Limit Total* (4), *Smooth* | weight tidying | buttons on the bench |
| **Robust Weight Transfer** (Abdrashitov et al., SIGGRAPH Asia 2023; a Blender add-on) and the *Data Transfer* modifier | a body with good weights lends them to a garment; vertices close to it and facing the same way copy its weights, the rest are inpainted smoothly | **the strongest automatic fix.** loom2 already holds such a body: the Detailed mannequin, fitted to the same skeleton in the same stance |
| **Corrective Smooth** (Delta Mush) | smooths a deformation's stretch relative to the rest shape | softens what weights leave; costly per frame on a 150k-vertex shell, so for the final renders more than the viewport |
| *Separate*, *Rip* | cut a mesh along an edge | cut the sleeve from the coat's side, so the heat stops at the cut |

## 5. Proposal: the Shell bench (SB)

The Skeleton part's tabs become **Body · Shell**. *Hands* and *Feet & legs* fold into them:

- **Body** keeps the picture, the zoom, *Read the hands closer*, the guide and the Inspector's numbers. The hand and foot numbers (count,
  lengths, widths, claws, the stiff sole) join the Inspector.
- **Shell** is new: the shell as scenes bind it, and what it is bound by.

Its waves:

- **SB1 · See the weights.** Pick a joint (click it, or from a list) and the shell shows its weight as a heat map, as above. The try row
  (*A-pose · fist · wave · step · arms up*) bends the shell in place. A count line shows the share of the torso the arms pull.
- **SB2 · Better weights by themselves.**
  - **Weights from the mannequin.** A vertex near the fitted mannequin's surface and facing its way takes the mannequin's weights; the
    rest are inpainted by our heat solve.
  - **Visibility in the heat.**

  A spike (E84) measures both against today's on char01 and Followed's shells: the torso's pulled share, and E36's stretched triangles
  in a walk, a sit, a crouch and arms up. Whichever wins becomes the default.
- **SB3 · Paint by hand.** Mouse brushes on the shell: *Add*, *Subtract*, *Smooth* for the picked joint, with a radius and a strength.
  They normalise as they paint and can mirror left to right. *Undo*. The weights are kept beside the shell (a weights file per version)
  and read by every scene's bind.
- **SB4 · Tidy and cut.** *Clean* (drop the small weights) and *Smooth all*. A *cut* drawn across the shell, such as along an armpit,
  stops the heat there.
- **SB5 · The hand and the shoe.** The clay hand on the shell's arm and its wrist, and the shoe's heel, ball and toe on the shell, move
  here from the Hands and Feet views. The hand picture, the feet picture and *Make candidates* retire.

Corrective Smooth (Delta Mush) for the final renders is a possible later step, not part of SB.

## 6. Questions for the author

- **R4.** Fold Hands and Feet & legs into **Body · Shell** as above? The pictures and *Make candidates* would retire; the numbers move
  to the Inspector; the hand and shoe placements move to Shell.
- **R5.** For the automatic fix, run spike E84 first (weights from the mannequin against visibility in the heat, measured on four shells),
  or go straight to the mannequin transfer?
- **R6.** Hand painting (SB3): wanted now, or only if E84's automatic weights still leave stretches?

## 7. The author's answers → D230 (2026-12-12 10:09) and the waves

- R4: Body · Shell as proposed.
- R5: *both* automatic fixes tested and built, and the manual bench kept as the third way, "to make sure all details can be taken care of".
- R6: painting now.

The waves, in order:

1. **E84 + SB2.** Visibility in the heat, and the transfer from the mannequin, written as pure functions beside the heat
   (`shellWeights.ts`). Both are measured against today's on char01 and Followed's three shells: the torso's pulled share, the
   stretched triangles in a walk, a sit, a crouch and arms up, and the time.
2. **SB1.** The Shell tab: the weight heat map of a picked joint, the try row with *arms up*, the method picked per version (*heat ·
   heat with visibility · from the mannequin*), used by every scene's bind.
3. **SB3.** Painting: *Add · Subtract · Smooth* with radius, strength, mirror and undo. The weights are kept per version beside the shell
   and read by the bind.
4. **SB4 + SB5.** *Clean*, *Smooth all* and the cut. The hand and the shoe move to Shell, the hand and foot numbers to the Inspector,
   and the pictures retire.

## 8. E84 measured

![E84 on char01](img/e84-char01.jpg)

Four ways of weighting the shell, in `shellWeights.ts`, all available to `bindProxy`:

- **heat:** today's, still the default.
- **heat + visibility:** Blender's test.
- **from the mannequin:** Robust Weight Transfer.
- **heat, arms held:** a hybrid of the two. The heat, with each arm allowed to pull a vertex no more than the transfer gives it.

The share of the torso the upper arms pull, and the triangles stretched past 2× in walk, sit, crouch and arms up:

| | char01 pulled | char01 stretched | Followed pulled (Nora, man, woman) | Followed stretched |
| --- | --- | --- | --- | --- |
| heat | 0.72 | 0.3 / 1.0 / 1.5 / 4.6 % | 0.43 / 0.20 / 0.30 | the baseline |
| heat + visibility | 0.82 | 0.8 / 2.5 / 3.0 / 3.0 % | 0.77 / 0.30 / 0.40 | worse in every pose |
| from the mannequin | 0.37 | 2.5 / 5.1 / 6.8 / 5.2 % | 0 / 0 / 0.03 | 2–6× heat's in walk, sit and crouch |
| heat, arms held | 0.30 | 0.7 / 2.8 / 3.5 / 4.6 % | 0.002 / 0.003 / 0.045 | walk as heat's, sit and crouch about 1.5×, arms up as heat's or better |

- **Visibility fails.** A Pixal3D shell is one closed surface, so from inside it the arm is "seen" from the chest.
- **The transfer keeps the body still but tears.** The sleeves shred, and a sitting lap tears.
- **The hybrid keeps the body still.** It leaves moderate webs at the armpits, the seam where a sleeve is sewn to the coat; those are for
  the painting bench (SB3).

## 9. D231: the hybrid by default, and the Shell bench (SB1, SB3, the face removal of SB4)

The author, after E84: *hybrid and heat are both ok, but none of them solves the issue. We can use hybrid as a default, but we will still
need a manual surface manipulation bench to remove the webbing.*

- **A version's shell rig.** `orchestrator/loom2/shell_rig.py`, `GET`/`PUT /story/profiles/{pid}/versions/{vid}/shell-rig`.
  - **What it holds:** the weighting (`sleeves`, the default, or `heat`, `visible`, `transfer`), the weights painted (per mesh and soup
    vertex of the shell as it came) and the faces removed. Cuts are reserved for later.
  - **Where it's kept:** `story/rigs/<pid>_<vid>.json`, against its shell. A rig made on another shell reads back as the default,
    marked stale. Writes go on the revision read, and a final version's rig can't change.
- **Every bind reads it.** `shellRig.ts` `shellRigBind` / `rigBind` feed every bind: a scene's shell (`engine.attachProxy`), the Body
  view's overlay and side view, the Hands view's arm, the shoe and the turn test. `bindProxy` removes the faces **before** the weights are
  computed, so a removed web carries no heat, then lays the painted weights over the computed ones. For the hybrid and the transfer, the
  fitted mannequin in the reference's stance is the source.
- **The Shell bench.** Clay › Skeleton's new *Shell* part (`ShellBench.tsx`).
  - **The view:** the shell as scenes bind it, orbited with the mouse, with the picked joint's weight as a heat map.
  - **The toolbar:** the weighting (*hybrid · heat · visibility · transfer*), the joint, and the tools *View · Add · Subtract · Smooth ·
    Remove faces*, with radius, strength, *mirror*, *undo* and *reset*.
  - **The try row:** *A-pose · arms up · wave · walk · sit · crouch*.
  - **The status line:** the share of the torso the arms pull, the vertices painted and the faces removed.
  - **Painting:** done in the A-pose on the bind's positions, kept as each stroke is let go. *Remove faces* binds again.

On char01 (a copy of stubz001):

- **The weighting switch:** the arms pull 30 % of the torso with the hybrid and 72 % with heat.
- **A subtract stroke** over the chest painted 1,542 vertices.
- **A *Remove faces* stroke** at the armpit, mirrored, took away 1,314 faces.
- **Arms up:** the web there is gone, leaving an opening under each arm. The shell is one closed surface, so a removed face is a hole,
  hidden under the arm in most poses.

![the Shell bench](img/sb-shell-bench.jpg) ![arms up with the faces removed](img/sb-arms-up-removed.jpg)

**Still to build** at the time: SB4's *Cut*, *Clean* and *Smooth all*, and SB5, the restructure (§10).

## 10. SB4 and SB5 built

The author, 2026-12-12: *Continue with SB4, then SB5.*

**SB4.**

- ***Cut*** (Blender's *Rip*). Under the brush, each triangle goes wholly to the picked joint's limb (an arm, a leg, or neck and head;
  the trunk for the root and the spine) or to the body.
  - **How the side is chosen:** by the bones its middle is nearer. The first build used the triangle's own weight, and the seam came out
    ragged.
  - **Why it parts:** the shell is a soup of separate triangles, so corners that touch keep different weights where the sides meet. When
    posed they part instead of stretching a web, with no opening at rest.
  - **How it's kept:** as painted weights.
  - **On char01's armpit:** the web parts. The edge stays ragged, as a rip without remeshing does, and the sleeve's flaps go with the arm.
- ***Clean*** and ***Smooth all*** are kept on the rig (`clean`, `smooth`) and applied over the whole shell at every bind
  (`shellWeights.tidyWeights`), before the painted weights.

![a cut down the armpit](img/sb4-cut.jpg)

**SB5.**

- **The parts.** The Skeleton part is **Body · Shell**. The Shell part's strip switches between *shell · hand · shoe*: the clay hand
  on the shell's arm (its wrist placed) and the shoe on the shell (heel, ball and toe placed, the ankle dragged) live there now.
- **The numbers.** The hand's (count, claws, fingers) and the foot's (the sole, its numbers) join the Body's Inspector, and the Hand
  and Shoe views show them beside them.
- **Retired.**
  - In the Skeleton panel: the hand and feet pictures, their picking and *Make candidates*.
  - In World: their slots, the *Use as the hand / feet picture* verbs, the readiness chips and the Make framings *hand* and *feet &
    shoes*.
  - The commands that served only them (`cast.rig.hands`, `cast.rig.feet`, `cast.rig.make`, the reads, clears and makes of the two
    pictures, `story.cast.sideAsFeet`, `world.creation.hand/feetPicture`).
- **Kept.** The server's routes and fields, and any picture already kept.

![the Body's Inspector](img/sb5-body.jpg) ![Shell › shoe](img/sb5-shoe.jpg)

## 11. D232: run forms for the shell and the fit; the Shell bench poses and paints by hand

The author, 2026-12-12: *Make the shell* is a Pixal3D inference with everything baked into the graph, and *Fit the body* has no
settings either — *minor adjustments can go a long way*. And the Shell bench was *creating preset options instead of tools*: the
skeleton set up in Body should be on the shell and each joint moved by hand, not the try row's moves; the heat paint should be a brush
that paints regions by hand or adjusts the regions found.

**The shell's run form** (the skeleton panel's *The shell*, and every image → 3D form: World's, the Bin's *Make a 3D prop*):

| Setting | Default (the template's) | Node |
| --- | --- | --- |
| texture | on | off: the mesh saved after the smoothing, before the unwrap; the texture stages, their VAE and bakes not run |
| structure steps · guidance | 12 · 7.5 | 3, the 32³ volume |
| shape steps · guidance | 20 · 7.5 | 18 |
| detail steps · guidance | 12 · 7.5 | 23, the shape at the resolution |
| texture steps · guidance | 12 · 1 | 12 |
| remesh | 768 | 241, the grid the surface is rebuilt on |
| padding | 1.1 | 312, the room round the figure in the crop |
| depth refine | 3 | 56, MoGe's refine steps |

Everything but the texture switch sits behind the form's *more ▾*. With the defaults the compiled graph is the template's byte for byte
(the parity snapshot's hash is unchanged). A re-frozen template whose node ids moved fails the compile, not silently.

**The fit's run form** (the panel's *The fit*): the model tile (SDPose), the person box, how sure a point must be to count (0.3), the
pull toward an adult's proportions (0.02) and the measures used (the head from the ears, the hands from the palm, the feet from the
toes). Kept on the version at once (`FitSettings`); the fit job is queued with them (the model and the box in its keypoints recipe, the
rest on the job), and every refit uses them. *Fit again ▶* refits the points kept with the settings as they are, on the CPU. The
last fit's measures fold open under the form: the reference's value against the fitted figure's, the worst share off on the fold.

**The Shell bench.** The try row is gone.

- **Pose.** Body's skeleton is drawn on the shell, through it: a dot per joint, a square per hand and foot. In *pose*, a dot clicked
  takes the rotate handle in its own frame (and becomes the picked joint, so its weight shows); a square takes the move handle and the
  arm or leg follows (the pose editor's two-bone IK). *Rest* puts the skeleton back in the reference's stance. A rebind (a face
  removed, an undo) keeps the pose.
- **Painting in any pose.** The hit is mapped back to the rest surface (the posed triangle's barycentre on its rest corners), so a
  web seen with the arm raised is painted where it is.
- **The brush** shows as a ring on the surface at its radius.
- **Pick** takes the joint whose region is under the brush. **Draw** paints the picked joint toward the weight set (1: the region is
  that joint's).
- **Regions** shows every joint's region in its own colour, the picked one brighter, beside *weight* (the one joint's heat).
- **Grow** and **Shrink** move the picked region's edge a ring over the surface (each vertex takes the most, or the least, of its own
  and its neighbours' weight for that joint), mirrored with the mirror on; kept as painted weights.

**Measured on the rig** (2026-12-13, char01's copy, `engine/spikes/d232_rig.py`; two Pixal3D jobs, one at a time, no fault). Both
shells were made from the picture the copy's shell before D232 was made from.

| Shell | Wall | Faces | From the shell before D232 (mean · p95) |
| --- | --- | --- | --- |
| before D232 | 246 s | 49 691 | — |
| the defaults | 282 s | 49 704 | 6.8 · 12.4 mm |
| texture off | 21 s (the picture's conditioning reused) | 49 279 | 7.6 · 13.9 mm |

- **The defaults** run the template's graph unchanged (the parity hash is the same); the shell differs from the one before by what a
  new seed gives (≈ 7 mm on a 0.89 m figure).
- **Texture off.** Per node, the texture stages cost 56 s of the default's 281 s (the occlusion bake 23 s, the colour bake 14 s,
  the normals 6 s, the sampler 4 s). So a shell made cold with the texture off takes about 225 s, and one made again from the same
  picture about 20 s: the conditioning (DINOv3 with MoGe's lens, 167 s) is the long part and is reused while the picture is the same.
  The shape is as good as the textured one's (the sheet).
- **Seed 0** is the queue's *a new seed each run* (each of the three shells has its own); the form's help said otherwise and now says so.

![the three shells](img/d232-shells.jpg)

![the shell's run form, its further settings open](img/d232-forms.jpg)
![every joint's region](img/d232-regions.jpg) ![the arms raised on the handle](img/d232-posed.jpg) ![Draw's ring on the posed chest](img/d232-draw.jpg)

## 12. D233: the fit's whole calculation in a rack

The author, 2026-12-13: *"fit the body…" and "fit again" is an algorithmic calculation where all settings got templated and hard coded
into the application. We need to open up the settings of all these "one-click" utilities* — a subrack for the body fitting where all
elements of the calculation are open and adjustable.

Under the fit's run form, *the calculation ▾* folds open a rack in groups, each row a FitSettings field with its label, its range and
its reason behind the ?. The fold says how many differ from the defaults; *defaults* puts them back. Kept on the version at once; *Fit
again ▶* refits with them on the CPU, *Fit the body* reads the picture again with them.

| Group | Values (default) | What it does |
| --- | --- | --- |
| the read | box threshold (0.4), people at most (6) | RT-DETR's person boxes in the keypoint job |
| the points | hand sureness (0.3), foot sureness (0.3) | beside the form's sureness for the body's points |
| how much each measure counts | head (ears), nose to neck, torso, shoulders, hips, legs, arms, palm, elbow's place, knee's place, toes (1 each) | each measure's weight in the least squares; 0 leaves it out and its part keeps the body's own (D232's three switches read as these) |
| the figure | palm per leg (0.147), toes per leg (0.058), ears per head (0.19) | what a measure means on the stage figure (CS1's calibration) |
| the pull's targets | elbow (29/56), knee (44/87) | where the pull draws them (the pull's weight is the form's) |
| a human's limits | head 0.5–2.5, arms 0.6–1.6, legs 0.5–1.6 | a human's range (a humanoid keeps the fields' wider ones) |
| the solver | largest step (0.2), iterations (300) | Levenberg–Marquardt in log factors |
| the checks | arms close at (0.10), T-pose from (70°), several from (0.5) | what refuses a fit (arms held close, several figures) or notes it (a T-pose); arms close 0 never refuses |
| the sole | shoe sole (on), sole at most (0.4) | D196's ankle over the shoes |

The defaults are body.py's constants (`FitCalc`, the test says so), so a version that never opens the rack fits as before; the
keypoint graph with the defaults is unchanged (the parity snapshot holds).

![the rack, a weight changed](img/d233-rack.jpg)

## 13. D234: the skeleton's other one-click utilities in racks

The author, after D233: *open up all these calculations to an adjustable rack.* One rack component (`frontend/src/frame/Rack.tsx`)
draws each: groups of declared rows, the count changed on the fold, *defaults*. Each default is the constant it replaces.

| Rack | Where | Values (default) |
| --- | --- | --- |
| reading the hands closer | the panel, under *The fit*'s rack (FitSettings' `closer_*`) | the crop: read at (768 px, Keypoints.crop_px), margin (×1.6), smallest crop (6 % of the height); the reads: first and second size (100 %, 30 %; 0: no second), points to try (5), enough points (15), points to take it (10) |
| the lens and the hands' fit | the panel's *The guide* (`GuideSettings` on the version, PUT …/guide-settings) | the guide: lens (200 mm), the reference's hands (on); the fit: points needed (10), passes (80), starting turns (4), starting curl (0.2); the wrist: turn ±180°/30, bend ±70°/15, sideways ±35°/10; the fingers: spread −10…35°/8, thumb −30…45°/10, curls 0–1/0.25 |
| the automatic weights | the Shell part's Inspector (the shell rig) | the heat: core (1 cm — the heat falls as 1/(d² + core²)), solve iterations (600); the transfer: reach (5 % of the shell's size), facing within (35°), leg nearer than (3 cm), smoothing (8); the hybrid: smoothing (24) |

The guide's values are used by the bench's guide, its overlay and figure panes, *Test in motion* (its lens and hands) and the Shell
view; the shell's weighting values by every bind (scenes too); the Shell bench binds again as they change. The hand and feet
pictures' reads (RG1's insets) are left: D230 retired those pictures and nothing in the app runs them.

![the guide's rack](img/d234-guide-rack.jpg) ![the automatic weights' rack](img/d234-shell-rack.jpg)
