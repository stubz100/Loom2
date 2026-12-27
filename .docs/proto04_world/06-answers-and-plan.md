# 06 · The author's answers and the plan they leave

The author, 2026-12-20: *"I like your proposal, we should implement this"*, with two rules and the answers to PQ1–PQ8.

## The two rules (D269)

1. **No baked settings and no model inference under one button.** Whatever is built is fully customisable, and every one of its settings is
   reachable from a collapsible stack (a run form, a rack, a fold in Properties).
2. **Tools only, no premade solutions.** loom2 is a tool for a wide variety of projects, not a way to make one thing with one click.

They strike from 04: kits (§2.3), the one-click *Make a place from these…* (§2.8), and any verb that chains model runs without showing each
run's settings.

## The answers

| Q | Answer | Decision |
| --- | --- | --- |
| PQ1 | (a) the 3D view in Set and Model; the Bench tab goes | D270 (changes D142) |
| PQ2 | a place is background only; what stands in it is a prop (inanimate: a bench, a car, a signpost) or a character (animate) | D271 — 04 §2.7 (a place's dressing) dropped |
| PQ3 | (b) the tools on the left, Properties on the right | D272 |
| PQ4 | no kits until PW0–PW6 are done | D273 |
| PQ5 | the recommended order (colour → picture tiled → projected → words by Fill), rules 1 and 2 applying | D273 |
| PQ6 | spike every candidate model, one GPU run at a time | D274 |
| PQ7 | ground with shape, paths and a sky in scope | D273 |
| PQ8 | a place's own Make; its pictures edited and adjusted in Edit before they are modelled; a whole place may be several 3D pieces assembled as one | D273 |

## The plan

| Wave | What | Settings (rule 1) |
| --- | --- | --- |
| **PW0** | a place's Set and a prop's Model draw the thing in 3D in their centre (orbit, frame, a figure for scale, look through the set picture's camera, the picture over it); the Bench tab goes; a place's Make in a place's words; *Lay a starter* a plain button; Sets ＋ lists only places with a set; a place's picture opens in Edit from its tile (edited before it is built) | the view's own: the figure on/off and its height, the overlay's opacity |
| **PW1** | Clay's left column: the tools — a library of things to add (World, blocks, the Bin, lights) beside the outliner, and the arranging tools: drop onto the surface under the mouse, to the floor, snap, align, distribute, repeat (a row, a grid, along a path — live), duplicate, group | snap's step and angle, repeat's count, spacing, axis and jitter, align's reference — in Properties |
| **PW2** | materials on any face: colour → a Bin picture tiled → projected from a camera (the set builder's bake) → words painted by Fill | the tile's scale, offset and rotation; the projection's camera, blend and the faces it reaches; Fill's model, words and every run setting (its run form) |
| **PW3** | a place of several pieces: a place version holds more than one piece (built sets, reliefs, meshes) placed relative to each other, laid into a shot as one background | each piece's transform and its own build settings |
| **PW4** | ground with shape (a heightfield from the picture's depth, or shaped by hand with its parameters), paths drawn on the ground, a sky dome from a picture, scatter of props (not only characters) | the heightfield's source, strength, resolution, seed; a path's width and material; the sky's picture, rotation, haze; the scatter's every setting |
| **PW5** | spikes E-W1 (a place from a picture or a panorama) and E-W2 (a model's texture from several pictures) — every candidate, one GPU run at a time, licences first | each candidate's settings recorded in the journal |
| D277 (1), the place all round | **built 2026-12-27** as five tools (D279), measured on the rig; the author accepted the alley's ground at 5.3 cm | the rig: `scripts/d279_rig.py` |
| D277 (2), its skies | **built 2026-12-27** as the part *Sky* of a place's Clay (D281), measured on the rig; the author's look owed | the rig: `scripts/d281_rig.py` |
| D277 (3), a prop from its four sides | **built 2026-12-27** as the part *Four sides* of a prop's Clay (D282), measured on the rig; the author's look owed | the rig: `scripts/d282_rig.py` |
| next (the author's order, 2026-12-27) | D278: H3 through keys and from references (proto04_keys 04, KY6 and KY7) | D278 is measured on the rig |
| later | kits (PQ4), once PW0–PW5 are done | |

Each wave closes with its offline tests, Vitest, the e2e and the screenshots for the author; a wave with a GPU path closes with its rig
(rule 1 of CLAUDE.md, one job at a time).

## Status

**2026-12-20 17:58:** PW0 built (journal 2026-12-20 17:58) — screenshots [50](img/50-pw0-place-set-3d.png), [51](img/51-pw0-prop-model-3d.png),
[52](img/52-pw0-character-figure-3d.png) (taken before the look's edit toolbar was hidden). Next: PW1, the tools on Clay's left.

**2026-12-21 18:21:** PW1 built (journal 2026-12-21 18:21) — Assemble on Clay's left (the library, Arrange), drops onto any surface, several
picked with Align and Distribute, live Repeat (a row, a grid), Snap's steps as settings; all their settings in Properties — screenshots
[53](img/53-pw1-arrange.png), [54](img/54-pw1-repeat.png). Owed: Repeat along a drawn path. Next: PW2, materials on any face.

**2026-12-26 12:54:** PW2a and PW2b built (journal 2026-12-26 12:54) — a colour, a tiled picture or a picture cast from a camera on a block's faces, a colour
or a tiled picture on a set's — screenshots [55](img/55-pw2a-block-surfaces.png), [56](img/56-pw2a-set-surfaces.png),
[57](img/57-pw2b-cast.png). Owed: PW2c, words painted by Fill (with its rig); a cast onto a 3D model.

**2026-12-26 13:39:** PW2c built and on the rig (journal 2026-12-26 13:39) — faces painted from words, every setting in Properties' *Paint*:
[58](img/58-pw2c-paint-form.png), [59](img/59-pw2c-rig-scene.png), [60](img/60-pw2c-rig-faces.jpg), [61](img/61-pw2c-rig-lot-again.jpg). PW2 done but
a cast onto a 3D model (owed). Next: PW3, a place of several pieces (D275).

**2026-12-26 14:20:** PW3 built (journal 2026-12-26 14:20, D275) — a place of several pieces, put together in Clay and listed in World › Set:
[62](img/62-pw3-place-of-pieces.png), [63](img/63-pw3-world-pieces.png). Next: PW4, the ground's shape, paths, a sky, scatter of props.

**2026-12-26 15:12:** PW4 built (journal 2026-12-26 15:12, D276) — ground, paths, sky, things scattered: [64](img/64-pw4-desert-road.png),
[65](img/65-pw4-ground-sky-scatter.png), [66](img/66-pw4-clay-and-depth.png). Owed: a cast onto a 3D model or a ground; a path's points dragged.
Next: PW5, the spikes — licences and sizes first, the list to the author before any download.

**2026-12-27 20:43:** skies built (D281, journal 2026-12-27 20:43): [73](img/73-d281-ends.jpg) the ends of a dome as made, painted again narrow and wide,
[74](img/74-d281-dome-clay.png) in Clay, [75](img/75-d281-sky-tab.png) World's *Sky*. Next: a prop from four views.

**2026-12-27, late:** a prop from its four sides built (D282, the journal's last entry of the day): [76](img/76-d282-pump.jpg) a pump made, turned and built,
[77](img/77-d282-chest.jpg) a chest from four right pictures, [78](img/78-d282-four-sides.jpg) World's *Four sides*. Next: H3 through keys (D278).
