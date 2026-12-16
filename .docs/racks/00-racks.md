# Racks · every value a one-click utility calculates with, open to the author

Status: **D233–D238 built (2026-12-13 → 15).** The author, 2026-12-13: *"fit the body…" and "fit again" is an algorithmic calculation
where all settings got templated and hard coded into the application. We need to open up the settings of all these "one-click"
utilities!* — and after the skeleton's: *move on to creating other racks*.

## 1. What a rack is

- **One component** (`frontend/src/frame/Rack.tsx`): a fold under a utility's run form, its values in named groups, each row a run-form
  row drawn from the server's declaration (label, range, the reason behind the ?). The fold says how many values differ from the
  defaults; *defaults* puts them all back.
- **The values are fields of the settings record the utility already keeps** (FitSettings, GuideSettings, the shell rig, SetRun),
  declared once (`params.p`), kept on the thing at once (no save step, D191), read by the job and by the page.
- **Every default is the constant it replaces** (T8), and a test says so: a thing whose rack is never opened runs as before.
- **What stays fixed**: encodings between the page and the server (the coverage's green × 8), schema numbers, file formats.

| Rack | Where | Decision |
| --- | --- | --- |
| the calculation (Fit the body, Fit again) | Clay › Skeleton, under the fit's form | D233 |
| reading the hands closer | Clay › Skeleton, under the fit's rack | D234 |
| the lens and the hands' fit (the guide) | Clay › Skeleton, *The guide* | D234 |
| the automatic weights (the shell) | Clay › Skeleton › Shell, the Inspector | D234 |
| the set's calculation | World › a place › its set, under the paint form | D235 |
| the figure in scenes | Clay › Skeleton, the Body's Inspector | D236 |
| the shell's calculation (grows D234's weights: placing the shell, the shoe) | Clay › Skeleton › Shell, the Inspector | D236 |
| the stance (a group of the fit's rack) | Clay › Skeleton, under the fit's form | D236 |
| the heal's calculation | Edit › the Heal tool's options | D237 |
| the paste-back's calculation | Edit › AI › Inpaint's Advanced | D237 |
| the plate's calculation | Clay › Final › the plate's settings | D238 |
| the figure's window | Clay › Final › a layer's performance form | D238 |
| the matte's check | Clay › Final › a layer's matte fields | D238 |
| the head's calculation | Post › Passes, Face and Lip-sync | D238 |
| the aligner's calculation | Frames › Lip-sync | D238 |

The skeleton's racks are written up in proto01_rig 02 §12–§13.

## 2. D235: the set's calculation

| Group | Values (default) | Where it runs |
| --- | --- | --- |
| fitting the set | a wall's least share of the standing points (3 %), its farthest (25 m), its lowest top (1.8 m); the floor's least drop under the camera (0.5 m) and steepest (25°); the square snap (15°); a street from (5 m), a corridor up to (3.2 m) | `set_fit.fit_set`, `relief.floor_fit` |
| sizes not seen | a room's, a corridor's, a street's height (3, 2.6, 9 m); a street's length (30 m) and pavement (2 m) | `set_fit.fit_set` |
| the bake | the texel of a room, a corridor, a street, open ground (1, 2, 4, 4 cm) when the form's texel is 0 | `place_sets.texel_of`; the page's `setBake.texelOf` |
| what the Fill takes | unseen under (0.05), a facade's (0.7), the ground's outside a room (0.35), too coarse over (2 texels), worth a Fill from (0.2 %), the seam's band (12 px) and the share filled it matches (2–98 %) | `place_sets.unseen_cos`, `fill_mask`, `fill_order`, `prepare_fill`, `seam_match`; `place_things.keep_fill`; the page's `coverageShares` |
| the picture's letterbox | a bar from / to (3 %, 20 % of the height), its edge's step (8) and share of columns (90 %) | `place_sets.letterbox` (the set picture's route) |
| the things | the clean mask's growth (14 px), a clean painted back under (8 of 255), a thin part's step and reach (25, 0.4), far away at (40 m), the shadows' ratio, side, reach, colour and search width (0.72, 1.5, 0.9, 0.12, 640 px) | `place_things` (keep, stand, restand, clean), `set_things` (a stage picture set bound to a place) |

The page's bake and the server's Fill read the same values (the bake's *bad* share decides which faces the Fill takes).

## 3. D236: a stage figure's calculation

| Rack | Values (default) | Where it runs |
| --- | --- | --- |
| the figure in scenes (`Body.motion` — every stage figure bound to the version carries it) | the feet on the floor: a clip's stance heights eased over (2 frames), a foot under the floor bent onto it from (3 mm); the gaze: sideways, up and down (80°, 35°, 45°); the arms cleared of a broad body in steps of (3°) up to (45°; 0 never) by (2 cm) | `motion/contact.ts` footContact, poseContact, aimHead, clearArms |
| the shell's calculation: placing the shell, the shoe (the shell rig) | the picture's nose and hand points' sureness (0.3); the hand past the wrist (18 cm); the fold's depth (30 cm; 40 at the picture's hand); a shoe may miss its foot by (6 cm); a foot per leg (0.3) | `proxy.ts` pictureFrame, handRegion, collapseHands, the feet's rig |
| the stance (FitSettings) | how sure a point must be (0.3), the legs out at most (25°) | `proxy.stanceOf` — the version's points carry the values (`withFit`, the store's shell registry) wherever the figure stands in the reference's stance |

![the figure in scenes](img/d236-motion-rack.jpg)

## 4. D237: Edit's retouch calculation

Edit keeps no record per document for its tools and the heal is a stateless route, so these are the app's settings
(`Settings.edit_calc`, kept like the others; the rack saves quietly, without the settings' toast and models rescan).

| Group | Values (default) | Where it runs |
| --- | --- | --- |
| the heal | the stroke grown for the patch synthesis (2 px) and for the blend back (1 px) | `heal.spot_heal` (the `/heal` route) |
| the Poisson solve | tolerance (2·10⁻⁵), sweeps and over-relaxation above the coarsest level (30, 1.7) and at it (2000, 1.85) | `poisson.solve_membrane`, shared by the heal and Seamless |
| the paste-back | the seam smoothed over (σ 2 px) before the solve, the colour ring past the feather (4 px) | `edit_ai.harmonise` (Quick Remove and the AI modes' Seamless / Match colour) |

![the paste-back's calculation](img/d237-paste-rack.jpg)

## 5. D238: the final's and Post's calculation

| Rack | Values (default) | Kept on · where it runs |
| --- | --- | --- |
| the plate's calculation | an anchor every (5 s); the projected plate: next keyframe past (8 % bad), a keyframe Filled from (0.2 %), heal until (0.5 %), not seen under (cos 0.05), grazing under (0.34) and magnified past (2×), keyframes per frame (3) | PlateRun · `finals.plate_beats_wanted`, the keyframe route, the page's `fillPlate` |
| the figure's window | smoothed over (9 frames), room above (10 %), below (5 %), all round (×1.15) | PerformSettings (with the performance) · `finals.figure_windows` |
| the matte's check | strays under (50 % of the silhouette) or over (2.5×) | MatteSettings (with the matte) · `finals.matte_check` |
| the head's calculation | the head box smoothed over (9 frames), its points' sureness (0.3), the smallest head (48 px); the paste grown (6 %), feathered (4 %), the crop's edge (12 %); over everything below, pulled in (−3 %) and feathered (1.2 %) | PassBody → LayerPass.head (every step of the chain) · `heads.py`, the face finishers |
| the aligner's calculation | the words earlier by (65 ms) | FramesWords.bias_ms (the session's) · `frames_bench.words_on_frames` |

Fixed: Wan Animate's window (480 × 848) and its face crop (512 px) — the model's own sizes.

![the plate's calculation](img/d238-plate-rack.jpg)

## 6. Next

Every area surveyed on 2026-12-13 has its rack. Values that remain fixed in code are encodings between the page and the server, model
working sizes, schema numbers and safety caps (a route's largest region, a timeout).
