<!-- markdownlint-disable MD013 MD024 -->
# 03 · The target: loom2 on Blender's structure

Written 2026-11-29 at `a685edc`. It keeps the author's four steps and the house rules, and changes what the steps are built from. **Adopted as
D210 the same day and amended to the author's answers** ([09](09-answers.md)):

- **Q4:** copy only, no link (§13).
- **Q5:** the episode is a FilmCraft bench of movie strips from picked shots (§11).
- **Q12:** the workspaces are fixed layouts until K11 (§7).
- **Q3:** one node editor on every level, set out in [10](10-nodes-on-every-level.md) §1 (§5).
- **Q6:** the stack-and-graph arrangement is still open ([10](10-nodes-on-every-level.md) §2).

## 1. The idea in one line

**Pictures make the world, clay makes the motion, and the AI is the render engine: a graph of model nodes that turns the clay's render into
footage. Every task is a combination of a few kinds of data, a few editors and a few nodes. None of them is a feature of its own.**

The first half is proto02's line, kept. The second half is new: today *Layered*, *One pass*, *From a still*, *the crowd*, *the walkers* and
*Extend* are code paths. In the target they are **graphs and scenes the author can open, change, save and reuse.**

## 2. The data: a few kinds, each kept once

Every thing in a project is a **block** of one kind, stored as today's records (rule 4: files are truth, schema versions, lineage). A block has a
name and its **users**: the blocks that refer to it. A block is shown by an editor, never copied into another step.

| Kind | What it is | Today's record | Used by |
| --- | --- | --- | --- |
| **Picture** | one image (generated, painted, imported, captured) | the Bin's items, `documents.py` | entities, nodes, strips |
| **Clip** | a sequence of frames, with sound or not | takes, renders, `clips.py` | nodes, strips |
| **Sound** | voice lines, music, effects | `voices.py`, audio assets | lines, strips |
| **Words** | a prompt, a sheet, a line's text, structured or free | prompt trees, sheets, lines | nodes, entities, lines |
| **Model** | a 3D mesh: a shell, a prop's model, a set's box | `body.py`, `place_sets.py` | objects |
| **Rig** | a skeleton fitted to a shell, with hands and feet | the version's skeleton (D187–D196) | objects |
| **Action** | keyed motion: a walk, a turn, a gesture; a pose is a one-frame action | the animation workshop (D182), poses (AP1b) | objects (as action strips) |
| **Entity** | a character, prop or place: its pictures by role, its words, its model, its rig. Blender's *collection* | the Cast profile version | objects in scenes |
| **Scene** | **one shot**: objects (entities placed, lights, cameras, blocks, image planes), the timeline, the render settings | `stages/<id>.json` + the Flow node | the sequence, the Story |
| **Graph** | a node tree: a shot's draft, its post, or a **group** saved to the library | today: recipe templates, methods, the final's composition | scenes, other graphs |
| **Sequence** | the episode's edit: strips on tracks | the cut (`cuts.py`, FilmCraft `.fcproj`) | the project |
| **Look** | the project's style: words, reference pictures, LoRAs | Look, styles | nodes that read it |

An **object** is a placement of a block in a scene: a character object *uses* the entity (its shell and rig) and has a transform and action strips.
Two shots that use Nora use **the same Nora**. Change her shell in World and both shots show the new one (G6). A shot that needs her different
(rain-soaked, a costume) makes a **local override** of the parts it changes, and the link to World stays (Blender's library override).

## 3. The render engines

Blender's **render engine** is picked per scene and decides how the scene becomes pictures. loom2 has two.

### 3.1 Clay: the workbench

The lit clay through the shot's camera, at once and on the GPU of the browser: today's viewport and animatic (Record). It writes the **passes** each
render can give:

| Pass | What | Today |
| --- | --- | --- |
| beauty | the lit clay | the animatic |
| depth | distance from the camera | the depth pass |
| pose | each figure's skeleton drawn (OpenPose / SDPose style) | the pose pass |
| ids | an exact matte per object (Blender's *cryptomatte*) | the masks, the figure windows (D163) |
| boxes | each object's screen box per frame | the windows, the head boxes (D165) |
| normals, shadow | as needed | the shadow pass (D181) |

**View layers**: a scene can be split into parts rendered apart (the street; Nora; the passers-by). Each part writes its own passes. This is
today's *Layered* split (D110, D111), as a setting of the scene and not a method.

### 3.2 Generative: the AI as the render engine

**The shot's draft is the output of a graph that reads the clay's passes.** The graph is the shot's *render settings*. It lives with the shot,
is shown in the Draft workspace (§7), and is queued with *Render the draft ▶* and its true cost.

```
 Clay passes                       the draft graph (the author's, or a starter from the library)                         draft
 ┌───────────┐   ┌───────────────────┐   ┌──────────────────────┐   ┌──────────────────────┐
 │ street    │──▶│ Redraw still       │──▶│ Clip from depth       │──▶│                      │
 │  depth    │   │  Klein 9B · words  │   │  LTX-2.3 IC · 5 s     │   │                      │
 └───────────┘   └───────────────────┘   └──────────────────────┘   │  Over (by depth)      │──▶ ▣
 ┌───────────┐                            ┌──────────────────────┐   │                      │
 │ Nora      │───────────────────────────▶│ Animate figure        │──▶│                      │
 │  pose·ids │                            │  Wan Animate · Nora   │   └──────────────────────┘
 └───────────┘                            └──────────────────────┘
```

The three methods of today's Process become **three starter graphs** in the library, made only of nodes the author can see and change (G1):

| Starter | Graph |
| --- | --- |
| *One pass* | scene depth (or pose) → Clip from passes (LTX-2.3 IC) |
| *From a still* | scene beauty frame → Redraw still → Picture to clip (Wan 2.2 / Fun-Camera / LTX / H3) |
| *Layered* | per view layer: set → plate; each figure → Animate figure in its window; → Over, by depth |

## 4. The AI nodes

A node is **one capability** with sockets in and out. The model is a **tile** on the node (every spec that offers that capability). The parameters
are the node's properties, **defined once** from the spec and the recipe (§9). The node catalogue replaces the 21 recipe kinds and the ~70 graph
builders as the things the author sees. The builders become the nodes' implementations.

| Group | Nodes (models as tiles) | Today |
| --- | --- | --- |
| **Inputs** | Scene pass · Picture · Clip · Words · Entity (its pictures by role, its words) · Line (text + voice) · Look | the recipe's references, mentions, the Look |
| **Pictures** | Picture from words (FLUX.2, Klein, Krea 2, Z-Image, Chroma) · Redraw (i2i / Klein edit) · Fill (inpaint / outpaint) · Instruct (Qwen-Image-Edit) · New angle · Upscale (SeedVR2) | `t2i`, `i2i`, `inpaint`, `instruct`, `reangle`, `upscale`, `stage_shot` |
| **Clips** | Picture to clip (Wan 2.2, Fun-Camera, LTX-2.3, H3) · Clip from passes (LTX IC depth / pose) · Animate figure (Wan Animate) · Clean up (Wan low-noise v2v) · Creative (LTX v2v) · Detail (LTX-2.5 DFR) · Repair (VACE) · Extend · Interpolate (RIFE) | `i2v`, `stage_shot` methods, `layer_pass`, D202, D206, D207, D88 |
| **People** | Face (Wan Animate on the head) · Lip-sync (S2V, LatentSync) · Speak (Kokoro, Qwen3-TTS) | D164, D208, `tts` |
| **Reading** | Matte (SAM 3, BiRefNet) · Depth (MoGe-2) · Pose (SDPose) · Track head · Enhance words (Gemma, D201) | `segment`, `matte_sequence`, `keypoints`, `enhance_words` |
| **3D** | Model from picture (Pixal3D) · Set from picture (MoGe-2) · Train LoRA | `image_to_mesh`, `image_to_set`, `train_lora` |
| **Compositing** (CPU, EffectCraft) | Over · Mask · Feather · Crop to object (follows a pass's box) · Paste back · Grade · the 21 effects · Time (trim, speed, hold) · Switch | the final's layers, effects, the windows (D163), PO5's paste-back |
| **Structure** | Group input / output · Frame · Reroute | none today |

**Each generating node keeps its takes.** Running it again adds a take. The node shows the takes as a strip, and the one picked is its output.
Nothing is overwritten, so going back to an earlier result is one click (D202's *revertable*, everywhere).

**Each node knows its cost** (`estimate_seconds`, `estimate_vram_gb` today) and the graph adds them up. *Render ▶* says the minutes before it runs.

**Each output is cached by a fingerprint** of its inputs, its properties, its model and its seed. When something upstream changes, every node
downstream shows **stale** (D178, made general) and keeps its last take. GPU nodes never re-run by themselves. The author presses ▶, and only the stale
nodes run. Cheap CPU nodes (Over, Grade, Crop) re-evaluate at once, as Blender's compositor does.

**The graph compiles to the queue.** Each GPU node becomes one queued job (one at a time, rule 10). Consecutive nodes on the same model may be fused
into one ComfyUI graph, as the builders do today. The engine (pinned ComfyUI, the sidecars) is unchanged (rule 2).

## 5. Stacks and graphs: the same data, two faces

The author likes layers (D203: *every post step is a new layer that can be made invisible*). The article's main caveat is that nodes are hard.
Blender's answer is the **modifier stack**: an ordered list in which each step reads the one below. A geometry-node tree can still sit in the list as
one step.

loom2 does the same:

- **The stack** is the everyday face of a graph: a list, bottom to top, each item *reads what is below* plus its own extra inputs (a mask, a
  reference). Each item has an eye (hide it and the stack below shows: D203's revert), a cost, a state and its takes. A **folder** in the
  stack is a branch: *Nora* is a folder holding her clip, her face and her matte, composited over what is below. This is how Photoshop's groups
  and After Effects' pre-comps read.
- **The graph** is the same data opened in the node editor, for when a branch feeds two places or the order is easier to see as wires.
  Every graph that is a tree can be shown as a stack, and only a graph with a node feeding two places has to be shown as a graph.
- **A node group** is any selection of items packed into one, with the inputs the author chooses. *Save to the library* makes it an asset that
  appears in the *Add* menu like a built-in node, in any shot.

Neither view does more than the other: they are two faces of one record. **How they are arranged is Q6**
([10](10-nodes-on-every-level.md) §2). The recommendation is both at once: the stack as a narrow panel beside the viewer, and the node editor in
the bottom area.

**The node editor is the same on every level** (Q3, D211, [10](10-nodes-on-every-level.md) §1): Episode ▸ Shot ▸ Draft / Post ▸ Group, entered with a
double-click and left with the breadcrumb. Each level offers only its own nodes, and a loom2 node is a capability, never a ComfyUI operation.

## 6. The editors

An **editor** is a view onto one kind of block. Any area of a workspace can show any editor, chosen from the area's header menu (mouse, D32).

| Editor | Shows | Built from today's |
| --- | --- | --- |
| **Viewport** | a scene in 3D: objects, cameras, lights; the gizmos; *Capture* | Clay's scene editor (three.js) |
| **Bench** | one entity in 3D: figure, shell, skeleton, poses, the turn test | World › Clay, `SkeletonBench`, the rig screen |
| **Picture** | any picture: paint, select, layers, the AI tab | World's Edit (PhotoCraft, D39–D62) |
| **Viewer** | any clip or node output: play, wipe A ⇄ B, scrub | the player, the clay ⇄ AI wipe, the loupe (D155) |
| **Stack** | a graph as a layer list | Post's layer stack |
| **Graph** | a graph as nodes | the shot's recipe graph (RC1) on `@xyflow/react` |
| **Timeline** | the shot's time: action strips, keys, lines, markers | Clay's tracks (C2) |
| **Curves** | one property's keys as curves | none today |
| **Sequencer** | the episode bench: movie strips from picked shots (Q5) | Episode's cut (FilmCraft, CE1–CE5) |
| **Story** | the Flow: shots, branches, sequences, the storyboard | Shots' Flow, storyboard, ledger |
| **Outliner** | the blocks in a scene, or the whole project | Clay's outliner, the Bin's tree |
| **Properties** | the active block's settings in context tabs (§8) | the Inspector, the shot settings, the run forms |
| **Library** | the assets: entities, actions, poses, graphs and groups, looks, pictures | the Bin, the animation workshop, the Look |
| **Queue** | the jobs, their costs, the engine | the dock |

**There is no *Open in X*:** a block has one home (G6). Several editors may *show* the same block at once, for example the viewport and the
timeline both showing the scene.

## 7. The workspaces: the four steps as tabs

The top rail holds **workspaces**: saved arrangements of editors, in the order of the work. Switching changes the view, never the data. **The
active shot is global**, like Blender's active scene: chosen once from the shot bar (D197's shot rail, kept) and shown by every workspace
that works on a shot.

```
☰ Project ▾ │ World · Clay · Draft · Post · Episode │ Story · Library            ◀ 2 The glance ▸  (the shot bar)         queue · engine
```

| Workspace | The author's step | Areas (default, rearrangeable) |
| --- | --- | --- |
| **World** | 1. prototype the assets | Library (entities) · Picture or Bench · Properties (Make: words, model tiles, framings) |
| **Clay** | 2. block the shot | Outliner · **Viewport** · Properties · Timeline |
| **Draft** | 2. the first video | Stack / Graph · **Viewer** (clay ⇄ draft wipe) · Properties (the active node) · Timeline |
| **Post** | 3. finalise | Stack (the steps over the draft) · **Viewer** · Properties · Timeline (keys) |
| **Episode** | 4. the episode | Library (shots, sounds) · **Sequencer** · Viewer · Properties (the strip) |
| **Story** | the overview, any time | Story (the Flow, the storyboard) · Viewer |
| **Library** | the assets, any time | Library · Viewer · Properties |

**Clay**:

```
┌ ☰ │ World · Clay · Draft · Post · Episode │ Story · Library ───────────── ◀ 2 The glance ▸ ───────────────── queue 0 · engine ┐
├ Outliner ──────┬ Viewport ───────────────────────────────────────────────────────────┬ Properties ─────────────────────────┤
│ ▾ The glance   │                                                                     │ [Shot][Object][Entity][Render][Out] │
│   ◉ Camera     │                 the clay, through the shot's camera                 │ Nora (object)                       │
│   ☺ Nora       │                                                                     │  uses: Nora v3 (World) · override ▾ │
│   ☺ Passer 1   │                                                                     │  position ◇ 1.2 0 3.4               │
│   ▦ The street │                                                                     │  actions: Walk 0–48 ▸ Turn 48–60    │
│   ☼ Sun        │                                                                     │  view layer: Figures ▾              │
├────────────────┴ Timeline ──────────────────────────────────────────────────────────┤                                     │
│ Camera  ◆────────◆        Nora [ Walk ────────── ][Turn ]   Lines ▮ "Wait…" ▮        │                                     │
└──────────────────────────────────────────────────────────────────────────────────────┴─────────────────────────────────────┘
```

**Draft**: the stack beside the viewer. *Nora* is a folder, the plate is the bottom item:

```
├ Stack: the draft ─────────────────────┬ Viewer ─────────────────────────────────────┬ Properties: Animate figure ───────────┤
│ 👁 ▾ Nora                    ✓ 4 min │                                             │ model  [Wan Animate ✓]                │
│ 👁    Face (Nora)            stale ▶ │        clay ⇄ draft  (wipe)                 │ figure  Nora ▾   window: from boxes   │
│ 👁    Animate figure (Nora)  ✓ take 2│                                             │ reference  Nora · hero ▾              │
│ 👁 ▾ Street                  ✓       │                                             │ steps 6 ? · cfg 1.0 ? · seed 41 🎲    │
│ 👁    Clip from depth (LTX)  ✓       │                                             │ takes  ▣1 ▣2✓ ▣3                      │
│ 👁    Redraw still (Klein)   ✓       │                                             │ cost ≈ 4 min · 9.3 GB                 │
│ ＋ Add ▾   ⧉ Group   ⋔ Graph         │                                             │                                       │
│ Render the stale ▶ ≈ 3 min           │                                             │                                       │
```

**Until K11 these are fixed layouts** (Q12): each workspace is one arrangement built in code, and only today's rail places are renamed, as the
waves touch them (Q3b). Rearranging areas and saving workspaces, as in Blender, is the last wave (K11), built only if the fixed layouts are missed.

## 8. Properties: the active thing's settings, in tabs

One **Properties** editor shows the settings of whatever is active, in context tabs (Blender's Properties editor). Every setting there comes from
one definition (§9).

| Tab | Holds | Today it is in |
| --- | --- | --- |
| **Project** | format, rate, the draft tier (D18), the Look, licences | Settings, the project menu |
| **Shot** | name, words, length (5 s default, 20 s cap), lines and voices, view layers | the shot header, shotSettings |
| **Object** | transform (keyable), the block it uses and its override, action strips, constraints, view layer | Clay's Inspector |
| **Entity** | pictures by role, words, model, rig, poses | World › Make, World › Clay |
| **Render** | engine (Clay or Generative), the passes, the draft size | the Process mode, Record |
| **Node** | the active node: model tiles, every parameter with its ? help, takes, cost | the run forms (G2) |
| **Output** | the final's size, rate (RIFE), deliverables | Post's Output, Episode's delivery |
| **Strip** | a strip in the sequencer: in/out, source shown, effects | Episode's inspector |

## 9. One definition per property

Every parameter loom2 shows is declared **once**: its type, range, default (the one the worker runs, T8), unit, help text, whether a model can
vary it in time, and which spec offers it. Today these facts are spread over the spec TOMLs, `recipes.py`, `/capabilities` and the hand-written
forms. In the target, the **Node** tab, the run's queue entry, the cost estimate, the *adjust last* panel and the key menu are all **drawn from
that declaration**. The exposure audit (G2) becomes a check that every recipe field has a declaration. With no hand-written forms, there is nothing
left to owe.

## 10. Keys on any property

A right-click on any property (mouse-first) offers **Key it here**, **Clear key** and **Show in Curves**. The keys live on the shot's one timeline.

- **In Clay**: transforms, the camera, lights, an action's weight. Today these are keyed in the tracks.
- **In Draft and Post**: an effect's value, a mask's shape, an item's opacity, **and an AI parameter where the model can vary it in time**: the
  depth guide's strength over the shot, a picture guide at a frame (D184's beats become keyed picture inputs), the face pass on for a range.
  Where a model cannot vary a parameter, *Key it here* is shown greyed and its ? says why (T8: the screen never promises what the worker will not
  do).

## 11. The episode: a bench of movie strips (Q5)

*Amended to Q5:* the author: *"selected shots create movie strips that would be arranged and processed in a filmcraft-like bench to render a full
episode"*. The Story does **not** set the cut.

- **Episode is a FilmCraft bench.** The author picks shots (on the Story, or from the bench's own list), and each becomes a **movie strip** on the
  bench's tracks. The strips are arranged, trimmed and processed there: cuts, transitions, sound, the VST3 strips, colour, captions, delivery
  (CE1–CE5, unchanged underneath). *Render the episode ▶* makes the movie.
- **A strip is a copy of the shot's output, remembering its source** (proposed for Q13, the same rule as Q4). When the shot gets a newer output,
  the strip shows a dot and offers *Update to the shot's newer output ▸*. Nothing on the bench changes without the author.
- **Any state can become a strip, marked by its state** (proposed for Q14): animatic, draft, final. That way the episode can be cut from the
  animatics on, and step 4 does not have to wait for every final.

The **Story** keeps the Flow (branches, sequences, variables), as the top level of the node editor ([10](10-nodes-on-every-level.md) §1).

## 12. Operators and *adjust last*

The ≈ 660 commands become **operators on the context**: *Add ▸ Character* adds the picked entity to the active scene, *Render the stale ▶* runs
the active graph, *Key it here* keys the property under the mouse. Each operator is in a menu and on right-click (D32). A **command search** box in the
top bar finds any of them by name, a mouse-friendly version of Blender's F3.

**Adjust last**: after a generating operator runs, its parameters stay in a small panel at the foot of the area. Change one and ▶ makes a new take
with that change. The run form and the redo are the same panel.

## 13. The library and reuse

The **Library** holds every asset: entities, actions, poses, graphs and **node groups**, looks, picture sets, sounds. Any of them can be dragged
into a scene, a graph or the sequencer.

- **A group or a graph goes into a shot as a copy** (Q4: *"copy only — no link"*; proto02 Q6's snapshot). The copy remembers its source.
  Changing the source later changes no shot, and copying it again replaces the copy.
- **Starter graphs** ship as library assets made only of nodes (§3.2). The author can open, change, save them as their own, or delete them (G1).

## 14. The rules

### 14.1 The author's guidelines, kept and made structural

| # | Rule | How the structure carries it |
| --- | --- | --- |
| **G1** | no template the tool cannot recreate | every shipped template is a graph or a scene made of the tool's own nodes and objects, opened like the author's own |
| **G2** | every generation shows its parameters | a generation is a node, and a node's properties are drawn from their one declaration (§9) |
| **G3** | templating not a priority | node groups are not a templating system. They are a graph packed into one node, and the author uses them only if they want |
| **G4** | a shot's clips start from its clay | the Draft graph's inputs are the scene's passes. A Picture input there must descend from this shot's capture. A free clip lives in World's sketches |
| **G5** | a scene and a shot are one | a shot *is* a Scene block |
| **G6** | one home per thing | blocks are kept once and linked. Editors show, they do not own |

### 14.2 A new rule: G7, no feature names a task

> **No button, recipe kind, record field or code path is named after a task** (a crowd, a walk, a street, a kerb, a glance). A task is done with
> blocks, editors, nodes and operators that work on any block of their kind. When a task cannot be done that way, the missing piece is a **general**
> node or operator, named for what it does to its input (*Crop to object*, *Paste back*, *Scatter*), and it is checked against at least one other
> use before it is built.

**The test, for the author and for agents:** *would this button make sense in a different story, on a different shot?* If not, it is content
(a scene, an action, a group in the library), not code.

**An experiment ends in the library.** An E-number that works produces a node group or a scene saved as an asset, written up in the journal. It
becomes a D-number and code only when it needs a general node.

### 14.3 The house rules: unchanged

CLAUDE.md 1–11 hold as written. Rule 3 (mouse-first) is why loom2 takes Blender's menus and right-click and leaves its key culture. Rule 11 (help
behind a ?) is why the Properties editor shows the active thing only. Rule 10 (one GPU job) is why the graph compiles to the queue instead of
evaluating live as Blender does.
