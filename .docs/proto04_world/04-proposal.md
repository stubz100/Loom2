# 04 · The proposal: places you can see and furnish, assembly in sight

## 1. Principles

1. **A place is made in its own 3D view.** The thing being built is in the centre, its forms beside it — as a character's Figure tab and the
   skeleton bench are.
2. **The bench is a look, not a scene.** Orbit, a person for scale, a light — assembly is Clay's (and a place's furniture, §2.4).
3. **The tools of assembly are on screen.** A strip over the viewport, not right-click menus; the menus keep them too (D32: one command,
   several placements).
4. **Layout first, look second.** A scene is laid out with cheap geometry (blocks, kits) that costs no GPU; the look comes from a material,
   a picture, words painted by Fill, or the still and the plate later (01 §5). Every real-looking object need not be a 4-minute model.
5. **Anything recreatable** (D197 G1): kits are parameters, not baked templates; a material says where its picture or words came from.

## 2. The changes

### 2.1 A place's and a prop's own 3D view (WP1, WP2, WP13, WP17, WP18)

World › place › Clay › **Set**: the centre is the set in 3D (Clay's engine, a light view mode: orbit, frame, the set picture's camera as a
toggle — *look through the picture*, the picture over the set at 50 % to check the fit), a 1.75 m figure for scale, the floor grid. The
right column keeps the builder's forms. A prop's **Model** tab the same: the model in the centre, turning.

**The bench goes** as a tab: the 3D view *is* the look. Its one other use — trying the thing in a scene — becomes *Try it in a shot ▸*
(Clay on the open shot with the thing added) and the line-up stays where it is (CW5).

The place's **Make** speaks of places (WP13): the framings first (*set picture · wide · a detail*), its primary *Make set pictures ▶*, the
person's fields (*this picture: soaked, hood up*, *marks*) out of a place's form; *Lay a starter* a plain button beside *Build the set ▶*.

### 2.2 The Assemble strip (WP3–WP6, WP8)

Over Clay's viewport (and the place's view, §2.4), always visible:

```
┌ Assemble ──────────────────────────────────────────────────────────────────────────────────────────────┐
│ [World ▾ Kits ▾ Blocks ▾ Bin ▾ Lights ▾]   ⇱ select ✥ move ⟳ rotate ⤢ scale │ ⊥ floor  ⊞ snap ▾  ≡ align ▾  ⫴ repeat ▾  ⧉ duplicate  ⊡ group │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
```

- **The library** (left part): one menu button per source opens a tile shelf under the strip — World (characters, props, places), Kits
  (§2.3), Blocks (shapes), Bin (pictures as planes or materials, meshes), Lights. A tile is dragged into the view or clicked (the centre).
- **Drop onto what is under the mouse** — the floor, a table top, a shelf, a wall (a picture or a plane on a wall faces out of it): a ray from
  the mouse finds the surface, the thing stands on it (its bottom on the surface, upright), *Stand it here* becomes how every drop works.
- **Arrange**: *⊥ to the floor* (drop the selection onto what is below), *Snap ▾* (grid · to surfaces · to edges · off), *Align ▾* (left ·
  centre · right · front · back · on the floor · to the active one), *Distribute* (evenly between the first and the last), **Repeat ▾** (a row
  · a grid · along a path — count and spacing in Properties, kept live like a scatter), *Duplicate*, *Group* (D239), *Lock*, *Hide*.
- The left column's Scene section becomes **the outliner only** (the scene's things, by kind, with their eyes and locks); the eleven ＋
  panels go — their tiles are the library's.

All of them commands with keys as accelerators (D32); the viewport's right-click keeps its menu.

### 2.3 Kits (WP9, WP12)

Parametric objects made of blocks (D215's block record), their parts named, each part a material (§2.4) — no GPU, recreatable from their
parameters:

| Interiors | Streets and open ground | Nature |
| --- | --- | --- |
| bookcase / shelf unit (width, height, shelves, books on/off) | car (sedan · van · hatch; length) | tree (a trunk and a crown, or a card) |
| table · desk · counter (with a front) | lamp post · street light | bush (a card or a blob) |
| chair · stool · bench · sofa | bench (park) · bin · bollard | rock (low-poly, seed) |
| door (frame, leaf, open angle) · window (frame, panes) | bus stop · kiosk · fence (length, posts) | dune · mound (a ground shape, §2.5) |
| stairs (steps, rise, run) · column · arch · railing | parking line · crossing (ground paint) | water (a flat with a material) |
| lamp (table · floor · hanging) · crate · barrel · box | wall segment · kerb (D209) | path (a strip on the ground) |

A kit's tile is in the library; its Properties are its parameters and its parts' materials. *Make an entity from it…* makes a kit a World
prop (its model the kit, its pictures made from its clay). The plate renders a kit as it renders blocks (D226).

### 2.4 Materials and pictures on any surface (WP10, WP11)

A **material** on an object, a kit's part or a face (blocks', kits', a set's):

| Kind | What | Cost |
| --- | --- | --- |
| colour | a flat colour (the clay reads the shape; the author reads the space) | none |
| picture | a Bin picture tiled on the surface (its scale in metres, its rotation) — **a Bin tile dropped on a face** | none |
| words | *"worn oak"*, *"asphalt with white lines"* — painted by Fill (the set faces' Fill, D143) onto the face: *Paint it ▶* | a GPU job a face |
| projected | a picture projected from a camera onto the selected things' faces and baked (the set builder's `setBake`, generalised): **pick the picture, match its camera (the set picture's camera, or *look through* and line up), Project ▶** — the bookshop photo onto the shelf kits standing where its shelves are | none (CPU bake) |

A prop's or mesh's texture keeps the model's; *Project ▶* onto it works the same way (its faces baked over).

### 2.5 Ground and sky (WP15, WP16)

- **Ground with shape**: Open ground (and a street's verge) takes a heightfield — *from the set picture's depth* (MoGe has read it: the dunes
  of a desert picture become the ground's shape) or *dunes · hills · slope* with a strength and a seed — and **paths**: a strip drawn on the
  ground (click points, its width, its material: a road, a gravel path, parking lines).
- **Sky**: a Bin picture or a generated wide picture as a dome behind everything, a haze with a distance; the still and the plate read it.

### 2.6 Scatter of things (WP14)

A scatter takes props, kits, meshes and cards as well as characters: trees in a park, rocks on dunes, cars in a lot, chairs in a hall —
over an area or along a path, count, seed, scale and turn jitter, standing on the ground's shape. Things scattered stand still (only
characters walk, D213).

### 2.7 A place keeps its dressing (WP7, WP19, WP20)

A place version holds, beside its set, its **dressing**: the kits, blocks, props, meshes, planes and lights arranged in it — made in the
place's 3D view with the same Assemble strip. A shot lays the place *furnished* (bound, as the set is); the shot may move a thing for its
frame (the shot's own change, shown as such) or *Make a free copy* of the whole. A template becomes *Save as a place's dressing…*; a stage's
arrangement can become a place (*Make a place from it…* already exists for a set, D180).

### 2.8 A place from pictures in one go

On a selection of Bin pictures (the author's bookshop pictures): *Make a place from these…* — a dialog names the place, picks the set picture
among them (the widest, emptiest by default, the author's to change), the rest its references, then *Build the set ▶* and *Fill ▶* queued
(asked, with their minutes). One dialog in place of the six steps of 02 §2.1.

## 3. Spikes (GPU, downloads — the author's go, D97 one job at a time)

| Spike | Question | Candidates (licences to read against D17) |
| --- | --- | --- |
| **E-W1 · a surround place from a picture or a panorama** | can a place be a 360° relief — a panorama made by Klein (or a model), its depth read, a dome the camera turns inside — on 16 GB ROCm? Compared with R3's fitted room | NVIDIA Lyra 2.0 (Apache 2.0, single image → navigable world), Matrix-3D (MIT), WorldGen (Apache 2.0, but its text-to-panorama is a FLUX.1-dev LoRA — FLUX.1-dev's licence is non-commercial), DreamX-World (MIT); most output Gaussian splats, which the stage engine does not draw — a mesh or a depth dome is what loom2 can use |
| **E-W2 · a prop's texture from its pictures** | can a prop's model be re-textured from several pictures (multiview), sharper than Pixal3D's own, after §2.4's projection is built? | TRELLIS.2 (MIT) and Pixal3D's multiview files (MIT), as a small Apache-2.0 project combines them; Zero123++ (CC-BY-NC) excluded |

## 4. The plan

| Wave | What | Fixes | Needs | Done when |
| --- | --- | --- | --- | --- |
| **PW0** | the place's and the prop's 3D view; the bench as a look; a place's Make in a place's words; Lay a starter a button; Sets ＋ without set-less places | WP1, WP2, WP13, WP17, WP18 | PQ1, PQ8 | e2e: a place laid, built and seen in Set's view; no Bench tab |
| **PW1** | the Assemble strip: the library shelf, drop onto the surface under the mouse, floor · snap · align · distribute · repeat · duplicate · group; the Scene section an outliner | WP3–WP6, WP8 | PQ3 | e2e: a row of six blocks laid by Repeat, a box dropped on a table top |
| **PW2** | kits (the first dozen of §2.3) | WP9, WP12 | PQ4 | Vitest per kit's parameters; e2e: a bookcase sized, its shelves counted |
| **PW3** | materials: colour, a picture tiled, words → Paint it ▶, Project ▶ from a camera | WP10, WP11 | PQ5 | e2e: a Bin picture dropped on a face; a projection baked; Paint queued (fake engine) |
| **PW4** | a place's dressing; templates folded in; the place's verbs in one place | WP7, WP19, WP20 | PQ2 | e2e: a bookshop furnished in World, laid furnished in two shots |
| **PW5** | ground shape and paths, a sky, scatter of things | WP14–WP16 | PQ7 | e2e: dunes from depth, a scatter of rocks, a road path |
| **PW6** | spikes E-W1, E-W2 | — | PQ6 | measured in the journal, the losers deleted |

PW0, PW1 and PW2 touch no GPU path. PW3's *Paint it ▶* reuses Fill's job; PW5's *from the depth* reuses MoGe's.

## 5. The easiest way to a complex scene, once built

| Scene | Route |
| --- | --- |
| **Bookshop** | the bookshop pictures › *Make a place from these…* (§2.8) → the room built and filled → in its 3D view: bookcases from Kits along the walls (*Repeat ▾ a row*), the ladder (a prop from its picture), lamps (kits) → *Project ▶* the bookshop photo onto the bookcases → every shot in the bookshop lays it furnished |
| **Desert** | a place, Open ground, *shape from the picture's depth* → a sky from a picture → a road path (*asphalt*) → a scatter of rocks |
| **Parking lot** | Open ground (or Street) → parking lines as a ground path material → cars from Kits, *Repeat ▾ a grid* with a seed for their colours → lamp posts *Repeat ▾ along a path* |
| **Park bench** | Open ground → a gravel path → a bench and a lamp post from Kits → a scatter of tree cards and bushes → a sky |

## 6. Risks

- **Scope.** PW0–PW5 is a large wave set; PW0 and PW1 alone answer the author's two complaints (a place empty; assembly hidden).
- **The stage engine.** Drop-onto-surface and repeat are raycasts and instancing in the existing three.js stage; kits are blocks (D215's
  record), so the plate (D226) and the passes read them without a new render path.
- **Two looks.** A tiled picture or a projected one shows in the clay view; the still and the plate still paint the scene (D186), so a
  material is a guide for the author and the models, not the final look — said in its ?.
- **Licences and 16 GB** for the spikes: most world models are made for 24–80 GB NVIDIA cards and output splats; E-W1 may end in "a depth
  dome from a Klein panorama", made with what loom2 already runs.
