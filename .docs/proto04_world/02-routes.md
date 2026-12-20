# 02 · Routes to a scene, and four scenes walked

## 1. Every way to a scene today

| Route | How | Good for | Limits |
| --- | --- | --- | --- |
| **R1 · A picture as the scene** | a shot from a picture (D259: *For a shot ▸ A new shot from it*), Draft's *From a still* | a moment, a mood, a still camera | no 3D: the camera cannot move far, nothing can be blocked |
| **R2 · A relief from a picture** | Clay › Scene › Sets › *From an image…* (MoGe, D120), its things picked one by one into 3D models (D123) | one view of a place, small camera moves (pan ±5°, truck ±0.25 m) | tears where the camera goes behind things; one picture's view |
| **R3 · A built set from a set picture** | World › place › Make a set picture (framing *set picture*: the place empty, from eye level) → Clay › Set › *Build the set ▶* → *Fill ▶* → a shot lays it (Sets ＋, or D-WF19's *Lay ‹place›'s set*) | rooms, corridors, streets, open ground the camera walks through | four kinds only; flat floors; one picture fits it (D143: no second by default); furnished only by hand per shot |
| **R4 · A starter laid, painted by words** | World › place › Clay › Set › *Lay a starter ▾* → name each face's material → *Fill ▶* | a place with no picture yet | the same four kinds; the faces' words are the only design tool |
| **R5 · Blocks by hand** | Clay › Scene › Blocks ＋, sized in Properties | layout: walls, counters, steps, a car's bulk | grey boxes, one shape, arranged by gizmo, no material |
| **R6 · Props and meshes** | a picture → *Make a 3D prop…* or a World prop's *Make the 3D model…* (Pixal3D, ≈ 4 min) or an imported GLB → Props/Meshes ＋ | furniture, objects held, hero objects | each one a GPU job; its texture fixed |
| **R7 · Image planes** | a Bin picture dropped on the viewport | backgrounds, far things, signs | flat, turns to face the camera |
| **R8 · A template** | Clay › Templates — a saved arrangement | the same dressing again | saved per stage arrangement; not a place's |

A scene that is "3D enough" is R3 or R5 plus R6, and the look comes later from the still and the plate (01 §5).

## 2. Four scenes walked

Each walk is what an author would do today, the clicks counted from the shot's Clay › Scene unless said, and what is missing.

### 2.1 A bookshop (narrow, tall shelves, a ladder, warm lamps)

1. World › Places › ＋ *Bookshop*; Make with the framing *set picture* (≈ 3 min); pick the best as the set picture (right-click › *Use as
   the set picture*). **6 clicks.**
2. Clay › Set › *Build the set ▶* — a room fitted (≈ 1 min); check it: the only 3D view is **Bench** (WP2). *Fill ▶* for the walls the
   picture never saw. **4 clicks + two tab switches.**
3. The shot: Sets ＋ › Bookshop. **3 clicks.**
4. The shelves: the set picture's shelves are painted on the walls — fine for a static camera; for a camera that walks the aisle, the
   shelves must stand in the room. Today: Blocks ＋ (a grey box) per shelf unit, sized and moved one by one, no wood, no books (WP9, WP10);
   or each shelf a World prop made by Pixal3D from a picture (≈ 4 min each, WP12). **≈ 12 clicks a shelf unit; 6 units: 70+.**
5. The ladder and the lamps: World props (a picture each, *Make the 3D model…*), then Props ＋ in the shot.
6. The next shot in the bookshop: steps 3–5 again — the shelves were the first shot's, not the place's (WP7); a template (R8) can carry them
   if the author thought to save one.

**Missing:** a place's own 3D view; shelves as a kit (a unit of N shelves, its width and depth, its books as a material); a material on
blocks; a place that keeps its furniture.

### 2.2 A desert (dunes, a far ridge, a road)

1. World › Places › ＋ *Desert*; a set picture (*empty, eye level*). Clay › Set: the kind *Open ground* — a flat floor and the far picture
   (WP15). *Build ▶*.
2. The dunes are painted on a flat ground: the camera low or moving shows the floor flat, the figures' feet on a plane (WP15).
3. The road: a block (grey), or a face material *asphalt road* only if the road is the whole floor.
4. The sky: whatever the set picture had, at the set's back (no sky of its own, WP16).

**Missing:** ground with shape (a heightfield from the picture's depth, or dunes by a slider), a sky, a scatter of rocks or bushes (WP14).

### 2.3 A parking lot (lines, a few cars, lamp posts)

1. A place *Parking lot*; a set picture; *Street* or *Open ground*; Build, Fill.
2. The cars: each a World prop from a picture (Pixal3D, 4 min each), or blocks shaped by hand; six cars placed one by one, each moved with
   the gizmo and stood on the floor by right-click › *Stand it here* (WP5, WP6).
3. The lamp posts: blocks (a thin box), five times; no way to repeat along a line (WP8).
4. The painted lines: only in the set picture or a face's material words.

**Missing:** kits (a car, a lamp post), repeat along a line or a grid, drop onto the floor where the mouse is, a scatter of props.

### 2.4 A park bench (a path, trees, a bench, a lamp)

1. A place *Park*; Open ground; a set picture.
2. The bench: a World prop from a picture (Pixal3D), or two blocks.
3. The trees: props (Pixal3D on a tree picture is slow and heavy) or image planes (flat, turning to the camera); a dozen of them by hand.
4. The path: a face material, or a block.

**Missing:** trees as cards or a scatter of a prop, a path drawn on the ground, the bench and the lamp as kits.

## 3. What the four walks share

- The place is built in one tab without a 3D view and checked in another that is a whole scene editor (WP1, WP2).
- The furniture is per shot, not the place's (WP7).
- The layout tools exist but arrangement is slow: one generic block, no material, things land at the centre, *Stand it here* and
  *Duplicate* in menus, no repeat, no align (WP5–WP10).
- Natural places (desert, park) lack ground shape, sky and scattered things (WP14–WP16).
- Every real-looking object is a 4-minute GPU job from a picture (WP12); a picture cannot simply be put *on* a box (WP11).
