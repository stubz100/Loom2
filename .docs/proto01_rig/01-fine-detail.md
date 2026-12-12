# proto01_rig 01 · The skeleton panel's fine detail: hands and feet

Status: **review and proposal, 2026-12-11 20:31; R1 and R2 answered → D227 (FD1, FD2, FD5 first, the plain wheel); FD1, FD2, FD5 built (§7); FD3 and FD4 → D228, FD3 built (§8); E83 measured and *Read the hands closer ▶* built (§9).** Nothing of FD1–FD5 is left.

## 1. The request

The author, 2026-12-11:

> Look into char/clay/skeleton panel and review it from a UI perspective. It's meant to guide the skeleton for the clay shell, but it's
> notoriously bad at estimating detail. Since none of the images can zoom, the finer detail cannot be adjusted properly and hands and feet
> are notoriously bad — which results in deformed hands and feet for the clay shell. Is there a way to make this panel more useful to
> adjust the fine details of the skeleton?

Reviewed on a copy of `stubz001` (char01, v1: shell made, no hand or feet picture, no hand or foot of its own), in the app at 1600 × 1000.

## 2. What the panel shows today

![Body](img/fd-body-today.jpg)

**Body.** The A-pose is cropped to the whole figure in a 507 × 678 pane. Each hand's 21 SDPose points are drawn there, and so are the
feet's six.

| Character | the figure in its picture | one hand in its picture | one hand on screen |
| --- | --- | --- | --- |
| char01 (stubz001) | 788 px | 60 × 77 px | **40 × 52 px, rings 6.8 px wide** |
| Nora (Followed) | 556 px | 47 × 33 px | — |
| Woman with shopping (Followed) | 542 px | 21 × 30 px | — |

21 rings in 40 × 52 screen pixels overlap each other and the wrist's ring, all white. Which ring is which finger can't be told, and a
drag picks whichever ring is on top. The picture panes can't be zoomed or panned. Only the 3D panes zoom: the *side* view, the clay hand
and the shoe, through the mouse wheel.

![Hands](img/fd-hands-today.jpg) ![Feet](img/fd-feet-today.jpg)

**Hands / Feet & legs.** Without a hand or feet picture, the left pane is empty, and its empty-state line overlaps the pane's label (§5,
B1). The clay-hand pane shows the mannequin's hand alone, floating, not on the shell's arm. The shoe pane says *no foot of its own — the
shoe rides on the shin*, which on char01 is why its feet bend wrongly. Its Inspector has *Start from a plain foot*, and nothing on the
bench points there.

## 3. What zoom shows: the read is off, not only small

![the hand zoomed](img/fd-hand-zoomed.jpg)

The same points drawn at 7× from char01's A-pose (1024 × 1024), in the Hands view's finger colours:

- **Fingertips:** on both hands, every finger's chain stops about one segment short of its tip.
- **Knuckles:** the knuckle points sit high in the palm.
- **Thumbs:** they are about right.

At the panel's size this can't be seen. These points matter twice for the shell:

- **The fold.** The shell's own hands are folded into the wrist wherever these points' outline reaches, grown by 3 cm around the wrist
  and 7 cm toward the fingers (`proxy.ts` `handRegion`, `collapseHands`). Short chains leave fingertips unfolded, which then stretch
  with the forearm.
- **The hand rig.** The palm's size and the rest pose are fitted from them when the character has no hand picture of its own (D187).

## 4. A display gap (T8)

A scene binds the shell with its hands folded, the clay hand drawn and the character's own feet rigged (`engine.ts:1040`: `hands: true`,
`feet`). The bench's Body views bind it with neither (`SkeletonBench.tsx:84`, `:414`). So the author tunes the skeleton over a shell that
no scene shows: mitten hands and shoes on the shins. Only the Feet view's shoe pane binds as scenes do. Seeing the result in motion
today takes *Test in motion ▶*, a GPU job.

## 5. Proposal

Five changes, smallest first. FD1–FD3 are UI only (no GPU, no new model). FD4 is a short spike first.

**FD1 · Zoom and frame every picture pane** (Body, Hands, Feet).

- **Zoom and pan.** The wheel zooms about the pointer, a drag on the picture (not on a point) pans, and *Fit* returns. It reuses the
  Bin loupe's `useZoomPan`.
- **One-click framing.** Buttons above the picture, also in its right-click menu: *Whole · Head · Left hand · Right hand · Left foot ·
  Right foot*.
- **Rings at screen size.** Rings and lines stay a fixed size on screen, so zooming spreads them apart rather than enlarging them.
- **Colours and names.** The Body view uses the Hands view's finger colours. The point under the pointer is named in the pane's foot
  line (*left · index 2*).
- **Point groups.** Three toggles show or hide *body · hands · feet* points, so the hands' 42 rings no longer cover the wrists.

**FD2 · A loupe under the drag.** While a point is dragged, a circle beside the pointer shows the picture under it at 4×, with the
point's cross. Placement is then exact at any zoom, including *Fit*.

**FD3 · The shell as scenes bind it, and its hands and feet tried.**

- **Bound as scenes bind it.** The Body views' *Shell* look binds the shell as `engine.ts` does: hands folded, the clay hand at the
  wrist, the character's own feet rigged.
- **The fold outlined.** The fold's outline is drawn over the picture's hands (the hull and its 3 / 7 cm margins), so it shows exactly
  what is replaced. A point dragged moves the outline as it moves.
- **A *try* row.** *fist · wave · step*, in the bench's own view (as the shoe pane already bends its shoe): the hands and shoes
  bent in place, no queued job.
- **The hand on the shell's arm.** The Hands view's 3D pane shows the clay hand on the shell's forearm and cuff, not floating. The
  wrist can be dragged there, as the ankle already is in the shoe pane.

**FD4 · Read the hands and feet closer (spike E83, GPU, then a command).** SDPose is run again on a crop around each hand and each
foot of the A-pose, sized up to the model's input, and the points are mapped back. The spike measures char01, Nora and Woman with shopping:
today's read against the close read, fingertip and knuckle error in picture pixels against points placed by hand at zoom. If it holds,
*Read the hands and feet closer ▶* is a command in the Body view and its right-click menu (one short GPU job, one at a time). Its
points come in for correction at zoom (FD1).

**FD5 · Small fixes found on the way.**

- B1: the Hands and Feet panes' empty-state line overlaps the pane's label.
- B2: *none made yet* wraps beside the thumbnail.
- B3: with no foot of its own, the shoe pane's line should carry *Start from a plain foot* as a button.

## 6. Questions for the author

- **R1.** Which of FD1–FD5 to build, and in what order? (Recommended: FD1 + FD2 + FD5 first, one wave, UI only; then FD3; FD4's spike
  when the GPU is free.)
- **R2.** Wheel: zoom with the plain wheel on these panes (nothing scrolls there), or Ctrl+wheel as in the Bin's loupe?
- **R3.** FD4 uses the GPU (SDPose, a few seconds a crop). May E83 run, one job at a time?

## 7. FD1, FD2, FD5 built (D227)

The author, 2026-12-11: *build FD1, FD2 and FD5 first, plain wheel.*

- **Zoom (FD1).** `pictureView.ts` holds the arithmetic and the zoom hook; `pictureZoom.tsx` holds the zoom line and the loupe.
  - Every picture pane (Body, Hands, Feet & legs) zooms with the plain wheel about the pointer, up to 16× the pane's framing, and a
    drag on the picture pans. *Fit* returns, and the zoom line shows how far in (×N), with a ? for the wheel.
  - The Body view adds *Head · L hand · R hand · L foot · R foot*, which are in its right-click menu too, and the *body · hands ·
    feet* toggles.
  - Rings and lines keep their size on screen; the hands' and feet's rings grow to full size from ×3. The hands get the Hands view's
    colours.
  - The point under the pointer is named over the picture's foot. An early build named it in the zoom line, and the line wrapped
    and shrank the picture under the wheel.
- **The hands' sides.** SDPose's `hand_left` sits at the character's **right** wrist on every A-pose read (char01 and Followed's
  three). The bench takes each hand list for the hand at its nearer wrist (`skeleton.ts` `handSide`). The server never assumes a side.
- **The loupe (FD2).** A dragged point shows the picture under it at 4× in a circle beside the pointer, on the side away from the
  pane's edge. It goes no further than 10 screen pixels to a picture pixel, and shows nothing once the pane is zoomed that far itself.
- **FD5.**
  - B1: the Hands and Feet panes' empty line sits below the label.
  - B2: *none made yet* spans the row.
  - B3: the shoe pane offers *Start from a plain foot*.

On char01, *L hand* frames the hand at ×4.8, at 229 × 289 screen px instead of 44 × 56. At that size SDPose's short finger chains are
plain to see. Images: `img/fd-zoom-*.jpg`.

## 8. FD3 built (D228)

The author, 2026-12-12: *continue with FD3, then FD4.*

- **The shell as scenes bind it.** The Body view's *Shell* look binds the shell with the same options as `engine.ts`
  (`proxy.ts` `sceneBind`): its hands folded into the wrists, its own feet rigged. The hand rig's hands are drawn where scenes draw
  them (`benchHands.ts`). This holds for both the picture's overlay and the side view.
- **The fold.** It is tinted over the picture's hands with `handRegion` itself, through the shell's picture frame
  (`shellPictureFrame`, `foldMask.ts`), so what is tinted is what is folded. It follows a hand point while it is dragged.
- **Try it.** The side view has *A-pose · fist · wave · step*: the shell bent in place as a shot bends it, with no job. Joints are
  hidden and can't be dragged while a try is shown, since a placement is measured in the A-pose. The wave raises the left arm, the side
  this view looks at.
- **The hand on the shell's arm.** The Hands view's 3D pane shows the clay hand on the shell's forearm, which is see-through. The
  wrist is a ball you can drag; that places the wrist by hand (D183's `r_wrist` / `l_wrist` offset), and right-click resets it.
  Without the mannequin's starter set, the shell and its wrist still show.

On char01 the overlay shows the cause of the deformed hands at a glance. The clay hand a scene draws is smaller than the picture's
hand and curled the other way, and it sits at the skeleton's wrist. The fold reaches past the fingers and up into the cuff.

![the fold](img/fd3-fold-left-hand.jpg)

## 9. FD4: E83 measured, *Read the hands closer ▶* built (D228)

**E83** (`engine/spikes/e83_rig.py`; journal 2026-12-12 08:12):

- **What it did.** Each hand and foot of four A-poses was cropped, sized up to 768 px and read again by SDPose without person boxes,
  once at its size and once shrunk to 30 %, then mapped back.
- **Cost.** 32 short GPU jobs, one at a time: 1.5 s each once the engine is warm.

| Part | Today's read | The close read |
| --- | --- | --- |
| char01's hands (the worst) | fingertips 5–30 px short, or off the hand | within 0.5–3 px of every fingertip |
| the man's and Nora's hands | mostly within a few px | as good or tidier |
| a hand closed on a bag (the woman) | a tangle | a tangle (at its size most points dropped; at 30 % all 21) |
| feet, front-on | the toe points at the camera: its length can't be read | no better by eye |

![char01](img/e83-char01.jpg)

**The command.** *Read the hands closer ▶* is in the Body view's foot row and its right-click menu.

- **The server side.** The `keypoints` recipe has a `crop` (x, y, w, h in the picture's pixels). `prepare_keypoints` cuts that part out,
  filling anything off the picture with its ground, and sizes it to 768 px. The finisher maps the points back into the whole picture's
  pixels (`hands.uncrop`).
- **The bench side.** `benchState.readHandsCloser` reads each hand on a square round its points and wrist. It reads at the hand's size
  first and again at 30 % when fewer than 15 points come back. A hand list is replaced when 10 or more points are seen, then the body is
  fitted and kept as a drag does.
- **Undo.** *Back to SDPose's points* returns to the first, whole-picture read.
- **Feet.** Not built: the feet's own picture from the side stays their source (D188).

**On the rig (char01).** Run on the real engine, the command took 15 s including the engine's cold start: two crops, each hand read at
its size. Two fixes came from it:

- A hand's side is now taken from the middle of its seen points, because the closer read leaves its own wrist point unsure under the
  cuff.
- A point the closer read can't see keeps the first read's, so the palm is measured.

The chains then run from the wrist to the fingertips, and the hand size goes from 17.3 to 20.0 cm.

![before](img/fd4-before.jpg) ![after](img/fd4-after.jpg)

## 10. The guide in the reference's stance (D229)

The author, 2026-12-12: *it's the same thing with the Wan Animate guide, the skeleton is not fitting the image, the hands are rotated
and not mapping to the fingers.*

**Measured on char01.** The guide's A-pose frame was compared with SDPose's read through the onion skin's own fit (the nose and the
ankles).

- **The body.** The shoulders sat at 18 % of nose-to-ankle, against the picture's 11 %, up to 55 px off. The bench rendered a portrait
  frame through a 35 mm lens: a 75° vertical view from 1.5 m. The shell's face points in front of the skeleton made it worse: 0.181 with
  the shell, 0.139 without, and 0.121 on a 200 mm lens.
- **The hands.** The stance set the arms' angles but never the forearm's turn or the fingers. The guide drew the rest hands (*relaxed*)
  edge-on, with the knuckles 0.22 palm lengths wide against 0.58 and the thumb on the inner side, over palms that face the camera, open.
  The fingertips were 38–128 px off.

![the guide against the picture](img/guide-vs-picture.jpg)

The author's answers: the fitted hands apply **only in the reference's stance**, and **both** the bench's guide and Test in motion use
**a long lens**.

**What was built.**

- **Long lens.** `turnTest.GUIDE_LENS_MM = 200` for the bench's guide and Test in motion's turn.
- **A free hand pose.** `detailed.ts` `handPose`: the wrist bone turned about the hand's own axes, each finger curled by its share of the
  fist, the spread and the thumb.
- **The fit.** `stanceHands.ts` fits those ten numbers per hand to the picture's 21 points, as seen from the front. It compares the hand's
  own shape, laid on its wrist and scaled by its palm, by coordinate descent from four wrist turns. It runs in the page in under half a
  second and is cached per body and read.
- **Where it applies.** The fit becomes the pose's `extra` for the guide's A-pose frame and for Test in motion's turn. The Body view's
  shell overlay and its side view in the A-pose use it too. Shots keep *Hands at rest*.

On char01 the fitted wrist turns are +89° and −97°, and the shape error drops from 0.52 / 0.37 to 0.006 / 0.007. Measured against the
picture:

| | Before | After |
| --- | --- | --- |
| body, worst point | 55 px off | 9 px |
| fingertips | 38–128 px off | 2–8 px |
| thumbs | on the inner side | on the outer side, as in the picture |
| knuckle width | 0.22 palm lengths | 0.60 (picture 0.58 / 0.63) |

![the bench](img/d229-lhand.jpg)
