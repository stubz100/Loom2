# 01 · Today: World's places and props, Clay's scene tools

## 1. A place in World

A place is an entity like a character: a sheet (its appearance, colours, marks), its pictures in its bin, and the modes **Make · Edit ·
Clay** (D197). Its readiness chips say *set picture · set built · faces filled* ([10](img/10-place-make-empty.png)).

**Make** is a character's Make with a place's words: the prompt's framing chips (*wide · empty, eye level · a detail · set picture*), the
references deck, the *set picture candidates*, and the primary *Give ‹place› a look ▶* (the character's verb, worded for a person). An
empty place shows *Nothing made yet* in the centre and *no pictures picked yet* on the left.

**Edit** is greyed until the place has a picture.

**Clay** has two tabs, **Set** and **Bench** ([11](img/11-place-set-empty.png)):

- **Set** is the set builder (CW6, D143, D215): a room, a corridor, a street or open ground fitted to the *set picture* by MoGe (the lens
  read, the scale from the camera's height); the walls' feet dragged on the picture; the kind, the sizes, the parts (floor, ceiling, each
  wall); *Build the set ▶* (≈ 1 min); *Lay a starter ▾* when there is no picture ([12](img/12-place-starter-menu.png)); *Fill what the
  picture never saw ▶* (the faces painted from their named materials, Klein by default); the faces' rows with their material words; the
  set's **blocks** (D215: a built set is blocks, moved and sized here); its **things** (D180: parts of the set picture cut out and made 3D
  models or cards); *Bake again ▶*, *Bench ▶*, *Clear the set…*; the set's words; the set's rack (D235).
  **All of it is in the right column.** The centre stays *Nothing made yet* — also after a starter is laid ([13](img/13-place-starter-room.png))
  and after a set is built ([15](img/15-place-set-built.png), [16](img/16-place-set-rows.png)): the only picture of the set in Set is the
  set picture with the walls' lines over it, at the column's width.
- **Bench** (D142) is Clay's stage opened on the place ([14](img/14-place-bench.png), [17](img/17-place-bench-built.png)): the set, a
  1.75 m mannequin for scale, a camera — and every Scene group of a shot's scene (Figures, Sets, Props, Blocks, Meshes, Lights, Scatters,
  Image planes, Cameras, View layers, Templates), the Motion library, Poses, the timeline and Build · Record. It is a real scene, kept: what
  is added there stays on the bench and goes nowhere else (a shot lays the *place's set*, not the bench).

## 2. A prop in World

Make · Edit · Clay like a place; Clay is **Model · Bench** ([20](img/20-prop-make.png), [21](img/21-prop-model.png)): the 3D model made from
the hero by Pixal3D (≈ 4 min warm, its resolution, faces, seed, texture on/off and eleven more settings), *Import a 3D model (GLB)…*, the
height in metres. The model shows only on the Bench. A prop's texture is the generator's; it cannot be painted or swapped.

## 3. A shot's scene in Clay

Clay › Scene is the shot's scene: the **Scene** section in the left column lists eleven groups, each with a ＋ that opens a panel of tiles
([30](img/30-clay-scene-empty.png)–[34](img/34-clay-figures-plus.png)):

| Group | Its ＋ | Notes |
| --- | --- | --- |
| Figures | World's characters (and a mannequin) | a tile can be dragged onto the viewport |
| Sets | World's places that have a set; *From an image…* (a MoGe relief, D120) | a place without a set is listed with an empty tile ([31](img/31-clay-sets-plus.png)) |
| Props | World's props with a 3D model | |
| Blocks | one tile: *block* — a grey box ([33](img/33-clay-blocks-plus.png)) | its ? says "anything with a real look is a World prop or a place's set" |
| Meshes | 3D models of the Bin not bound to a prop | dragged onto the viewport |
| Lights | *Add light* | |
| Scatters | *Add scatter* — **World's characters only** | walking crowds (D213) |
| Image planes | *Add image plane…* — a picture facing the camera | or a Bin picture dropped on the viewport |
| Cameras · View layers · Templates | | a template is the stage's set, props, meshes, planes and lights saved under a name |

A thing added lands *on the floor in the camera's frame* (the viewport's centre) unless its tile is dragged onto the viewport. It is then
moved with the gizmo (W/G/R/S), snapped with *Snap (0.25 m · 15°)*, and edited in Properties' Object tab: position, rotation, size,
visible, parent, *in a final*, view layer ([39](img/39-clay-object-properties.png)) — **no colour, no material, no texture**. The verbs that
arrange — *Stand it here*, *Add ▸*, *Duplicate*, *Lock*, *Hide*, *Reset transform*, *Frame the selection*, *Make an entity from it…*, *Add
its things that move*, *Make a free copy* — are in the viewport's and the outliner's right-click menus ([37](img/37-clay-viewport-menu.png),
[38](img/38-clay-object-menu.png)), some also as small icons under the Object tab.

## 4. Pictures on 3D things today

| Thing | Its look |
| --- | --- |
| a built set's faces | the set picture projected from its camera and baked (`setBake.ts`), the unseen parts painted by Fill from the face's material words |
| a relief set (From an image) | the picture itself, on its depth (it tears where the camera goes behind things) |
| a prop / a mesh | the texture the image-to-3D model made (Pixal3D, TripoSR in `open`); an imported GLB's own |
| a block | grey (the data has no material) |
| an image plane | its picture, facing the camera |
| a figure | its shell, coloured by the character's pictures in the final (Wan Animate draws the person) |

So the answer to "how can you texture 3D objects with images" is: **only a place's set can be**, by projection from its set picture plus
Fill; nothing placed in a scene can be given a picture or a material.

## 5. The final shot reads it all

What the scene holds becomes the plate (D111, D226): the set and the blocks render into the plate, props are layers or plate (D128), a
figure is performed. The plate is a Klein still of the scene's clay (D186) or the built set itself, projected or generated along a camera
path (D130, PF1). So the *look* of a scene does not have to be modelled: the clay is the layout, the still and the plate paint it. Textures
matter where the camera moves far, where a thing must stay itself across shots, and for the author's own sense of the space while blocking.
