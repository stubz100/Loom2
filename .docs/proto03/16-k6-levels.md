<!-- markdownlint-disable MD013 -->
# 16 · K6: nodes on every level

Written 2026-12-02 at `2684b6e`, after K5 closed (the author's look 2026-12-02: *"D212 held, let's carry on"*). The wave of [07](07-plan.md):
*the Episode level (the top) in the same node editor: the Flow moved in (shots, choices, conditions, sequences as frames); a shot node opens
into its Shot level (Scene · Draft · Post · Lines · Output); the breadcrumb; RC1's read-only graph retired into it. Done when every level is
reached by double-click and the breadcrumb, and the Flow's e2e scenarios pass on the new editor.* The decision is D211 (Q3a: the Houdini
approach, the episode at the top) on [10](10-nodes-on-every-level.md) §1.2's three conditions; the rename is Q3b's (*Shots → Story* in K6).

**K6a, K6b and K6c done 2026-12-02** (§4–§6) — **K6 closed 2026-12-02**: every level reached by double-click and the breadcrumb, the Flow's scenarios passing on the new editor.

## 1. What exists

| Level | Where today | Its editor | Its record |
| --- | --- | --- | --- |
| **Episode** (the project) | Shots › Flow (`ui2/shots/ShotsFlow.tsx`, `suites/story/flow/FlowCanvas.tsx`): the Canvas or its List view, Play, the strip of Add buttons, the Inspector on the right | its own `@xyflow/react` canvas: story nodes (start, shot, choice, condition, action, hub, jump, comment) with ports, scene frames, a minimap; a double-click on a shot node opens the shot in Clay | `story/flow/` (node files + the index), `StoryStore` |
| **Shot** | none as nodes. RC1's read-only recipe graph (`shot_graph.py`, `GET /story/shots/{sid}/graph`) is an overlay over Clay's Process and Post's viewer (the *Graph* pill, `AnimateGraph.tsx`), and Story's *Open its recipe* shows it in place of the Flow (`StoryRecipe.tsx`). It lists characters, animation references, the stage, motion, camera, RC0's steps, the plate, layers, composition, finish and take | `RecipeGraph.tsx` (a laid-out read-only `@xyflow/react`) | the records (built on request, nothing stored) |
| **Draft / Post** | Clay › Draft (K3), Post › Graph (K4): the stack, the viewer, the node editor below, the Inspector | `DraftView.tsx`: typed sockets, Add menus by level, groups opened by double-click with a breadcrumb (`d-crumbs`, the graph's name first), *◂ Up* | `graphs/<id>.json` (`ShotVersion.draft_graph_id`, `post_graph_id`) |
| **Group** | inside Draft / Post | the same editor, a level down | the group node's own `graph` |

So three editors exist, and two of them already open into a level below (the Flow opens Clay; Draft opens a group). The missing piece is the **Shot
level** between them, and **one path** that runs from the episode to the innermost group.

## 2. The design

### 2.1 One path, one breadcrumb

The node editor shows one level at a time. Where it is, is a **path**:

```
‹the episode› ▸ ‹n · the shot› ▸ Draft ▸ ‹a group› ▸ …
```

- The path is the place's hash: `#story` (the episode), `#story/<shot>` (its Shot level), `#story/<shot>/draft` or `/post`, then the groups
  (`#story/<shot>/draft/<group>/<group>`). The old `#shots/…` links keep working: they are read as the matching `#story/…` place.
- A **double-click** on a node with a level below opens it: a shot node → its Shot level; *Draft* / *Post* → that graph; a group → its inside.
  Every crumb is a button back to its level. *◂ Up* goes one level up, and so do its accelerator (Backspace in the editor) and the bar's button.
- The episode's crumb is the project's name, since a project is one episode (proto02 Q11, D211).

### 2.2 The levels' nodes (condition 2: each level offers only its own)

| Level | Nodes | Wires | Add ▾ offers | A double-click |
| --- | --- | --- | --- | --- |
| **Episode** | the Flow's nodes as today (shots, choices, conditions, actions, hubs, jumps, comments; scenes as frames) | *what happens next* | the Flow's node types and templates | a shot node → its Shot level |
| **Shot** | five fixed nodes: **Scene** (the clay through the shot's camera) · **Lines** (the voices) · **Draft** · **Post** · **Output** | Scene → Draft → Post → Output, Lines → Post. They are fixed: the Shot level is the shot's structure, not a recipe to wire | nothing (the level's nodes are the shot's parts) | *Scene* → Clay's Scene (condition 1: the scene stays a 3D viewport); *Lines* → the shot node's lines in the Inspector; *Draft* / *Post* → that graph (made from a starter first when there is none, asked); *Output* → the take in the viewer |
| **Draft / Post** | the AI and compositing nodes (K3, K4) | *what is made from what* | the kinds (`/graphs/kinds`), typed | a group → its inside |
| **Group** | its nodes, its inputs and outputs | as the level it sits in | as Draft / Post | a group → its inside |

**The Shot level's nodes** say what the shot's parts are now, each with a state and a short line. They are built on the server from the
records (`GET /story/shots/{sid}/versions/{vid}/level`), as RC1's graph was:

| Node | Its line | Its state | Its picture |
| --- | --- | --- | --- |
| Scene | its objects and camera (*2 figures · 1 set · Camera 1 35 mm*), a sketch's strokes | none without a stage, else done | the clay pass, else the animatic's frame |
| Lines | *3 lines · 2 voiced* | none without lines, owed while a line has no voice, stale when its words changed since voiced (RC1's `line_stale`) | — |
| Draft | the plan's counts (*5 nodes · 2 stale*) and its output | none without a draft; owed / stale / done from its plan | its output's take |
| Post | the same for the Post graph | none without one; from its plan | its output's take |
| Output | what the episode reads of the shot: the version's take (clip or frame) and its state (draft / final) | owed without a take | the take |

RC1's facts that are not parts at this level (characters, animation references, motion, camera keys, the plate and layers of a pre-graph final) are
inside the levels below: the Scene node's line names the figures, Clay shows the rest, and Draft / Post show the steps. **RC1's overlay is
retired**: the *Graph* pill over Clay and Post, *Open its recipe* in Story and the shot page's Recipe section become *Open the shot's level*
(the Shot level in Story). `shot_graph.py` stays on the server for what still reads it (the Flow cards' stale counts, `clay_rows`).

### 2.3 Where it is on screen

The rail's **Shots** becomes **Story** (Q3b). The storyboard strip stays on top. Story's centre is the node editor at its level:

- **Episode:** the Flow's canvas, its strip (the two views, Add ▾, the problems, Validate, Play) and its Inspector on the right, as today.
- **Shot:** the five nodes in the editor with the bar's breadcrumb. The Inspector shows the picked node's facts and its verbs (*Open in Clay*, *Make
  the draft…*, *Render the stale ▶* for Draft / Post).
- **Draft / Post and their groups:** the same three-way layout as Clay's Draft (Q6 c): the stack in the left column, the viewer above, the editor
  below, the Inspector on the right. These are the same components on the same store (`useDraft` / `usePost`), so a node picked here is picked in
  Clay's Draft and Post's Graph too.

Clay's Draft and Post's Graph keep their places (the author works there), and their breadcrumb now starts at the episode. A crumb above *Draft*
goes to Story at that level.

### 2.4 One editor (condition 3, and what "the same editor" means)

The levels share **the editor's shell** (`ui2/levels/`). It gives the bar (the breadcrumb, the level's *Add ▾*, *Group…*, *◂ Up*), the
canvas conventions (React Flow, the minimap, fit, the right-click menus, a wire dropped on empty canvas opening *Add* filtered by type), the
socket colours by type, and the path. Each level brings its own node cards and record. The Episode keeps its story nodes and their ports, a
loom2 node stays a capability (the Draft kinds), and nothing of ComfyUI is shown (rule 2).

## 3. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K6a · the Shot level** ✓ | the path model (`#story/<shot>…`, the old `#shots/…` read); `GET /story/shots/{sid}/versions/{vid}/level` (the five nodes from the records, their states, lines and pictures); the Shot level in the editor's shell (the bar, the breadcrumb, *◂ Up*); a shot node's double-click opens its Shot level (Clay from *Scene* and the node's right-click *Open in Clay*); the Inspector's facts and verbs | offline: the level of a shot with nothing, with a stage and lines, with a draft and a Post graph (states from their plans); e2e: a double-click on a shot node → the five nodes → the breadcrumb back to the episode; *Scene* opens Clay |
| **K6b · Draft and Post inside** ✓ | *Draft* / *Post* open their graph in Story (the stack, viewer, editor and Inspector on the shared store), the groups continue the path; *Make the draft…* when there is none (the starters, asked); Clay's Draft and Post's Graph breadcrumbs start at the episode | e2e: episode → shot → Draft → a group → back up by the crumbs; a node picked in Story is picked in Clay's Draft |
| **K6c · the Episode in the shell; RC1 retired; Shots → Story** ✓ | the Flow's canvas inside the shell (the bar and its breadcrumb, *Add ▾* typed to the level); the rail's *Shots* named *Story*; RC1's overlay, *Open its recipe* and the shot page's Recipe section → *Open the shot's level*; the two RC1 e2e scenarios rewritten to the Shot level | every Flow scenario passes on the new editor; no read-only recipe graph left on screen |

K6 needs no GPU and no rig. Its results are the e2e runs and screenshots of each level.

## 4. K6a as built (2026-12-02)

- **The record.** `orchestrator/loom2/shot_level.py` (pure) and `GET /story/shots/{sid}/versions/{vid}/level` (`routes/story.py`). The five
  parts come from the records, and the wires are fixed (`EDGES`):
  - **Scene:** the visible figures, sets and props, a sketch's strokes, and the camera with its lens. Its picture is the clay pass, else the
    animatic.
  - **Lines:** none, owed while a line has no voice, stale when its words changed since (`line_stale`).
  - **Draft / Post:** their graphs' plans through the graphs route's own `graphs_plan`, so they show the states Draft shows. The worst node
    state is the part's, *waits* when the plan has a problem, and the line counts them (*5 nodes · 2 stale*). The picture is the output
    node's shown take.
  - **Output:** the version's clip, else its still, else its animatic (what Episode cuts), *final* said; owed without any.
- **The place.** `ui2/levels/levelStore.ts`:
  - The open shot and version, the level, the picked part.
  - The hash `#shots/<shot>/level` (written only while Shots shows it). Shots' own hash writer says `/level` while the level is open, and
    `placeOfHash` reads it back.
  - The level reloads on `graph.updated` for its graphs and on `story.changed` for its shot or node, and follows the shot picked elsewhere
    (the storyboard, a new shot).
- **The view.** `ui2/levels/ShotLevelView.tsx`:
  - The shared bar: `LevelBar`, the breadcrumb with the project's name first.
  - The five parts on fixed places in React Flow (not draggable, not connectable), each with a state badge, its picture and its line. The
    nodes keep their measured sizes, so a pick does not hide them and swallow a double-click's second click (FlowCanvas's U4 lesson).
  - The Inspector: the picked part's picture (a clip plays), its line, *Open ▸*, *Render the stale ▶*, and back to the episode.
- **Opening a part** (`levelCommands.ts` `openPart`):
  - Scene → Clay's Scene; Draft → Clay's Draft (its starters when there is none); Post → Post's Graph view.
  - Lines → the episode with the shot's node picked, so its lines show in the Flow's Inspector. Output → picked.
- **Commands** (rule 3):
  - `story.level.openShot` (*Open the shot's level*, on the shot node's right-click); `story.level.open` (*Open*); `story.level.render`
    (*Render the stale ▶* for Draft / Post); `story.level.up` (*Up*, Backspace).
  - Each sits on the part's right-click, the bar or the Inspector. A shot node's double-click now opens its level (`ShotsFlow`'s `onOpen`);
    Clay is one double-click further, on *Scene*, or on the node's *Open in Clay*.
- Tests:
  - offline 1047 passed (`test_k6a_shot_level.py` 2: the parts from the records — none, lines stale and owed, a final clip, a still; the route — a
    fresh shot, a draft and a Post graph owed then the draft made); the route snapshot;
  - Vitest 875 (`placeOfHash` reads `/level`; Draft's edit made again after a 409 — the K3c flake fixed);
  - e2e 105/105 alone (the second full run; the first 104/105 — K3c's 409, fixed). The new scenario *the shot's level*: the five parts and their states, four wires, the crumb, the Inspector's picture and Open,
    the hash over a reload, the crumb back, the right-click's way in, Up. *Shots in the new shell* now goes Flow → the shot's level → Scene →
    Clay. Screenshot `k6a-shot-level.png`.

## 5. K6b as built (2026-12-02)

- **Inside.** The Shot level's *Draft* and *Post* (their double-click, *Open*) open the graph **in Story** (`levelStore.openInside`, the
  `part`).
  - `ui2/levels/InsideBench.tsx`: Clay's Draft layout (Q6 c) inside Story's layer — the stack and its foot under the shot's header, the viewer
    over the node editor, the Inspector. The same components on the same stores (`useDraft`, `usePost` through `GraphStoreCtx`, the commands
    on `setActiveGraph`), so a node picked in Story is picked in Clay's Draft.
  - No draft yet: Clay's starters (*One pass*, *From a still*, *From a sketch*, *Layered*, *Empty*), each asked as there. No Post graph:
    *Make the Post graph*. A bar with the crumbs leads back.
  - Draft's editing commands answer while Story shows the draft (`drafting` in `clayCommands.ts`).
- **The path.** The hash is `#shots/<shot>/draft` or `/post`, then the opened groups (`levelHash`; `placeOfHash` reads them; the bench opens
  a link's groups once the graph is read and writes the groups as they are opened). *◂ Up* goes from a graph to the shot's level, then to the
  episode.
- **One breadcrumb.** Draft's editor bar starts at the episode wherever it is: *‹episode› ▸ ‹shot› ▸ Draft ▸ ‹group›*
  (`LevelCrumbs.AboveCrumbs`; the graph's crumb names its role, its record's name in the tooltip). In Clay's Draft and Post's Graph the
  episode and shot crumbs go to Story at that level (`goLevel`).
  - `goLevel` sets the level before it switches the layer: Shots' mount reads its place from the hash, and a stale `/draft` had sent the
    shot crumb back inside the draft.
- Tests: Vitest 875 (`placeOfHash` reads a graph and its groups, `levelHash`). e2e *Draft and Post inside the shot's level*:
  - Draft opens in Story with the stack and the crumbs (*episode ▸ shot ▸ Draft*); a group opened writes `#shots/<shot>/draft/<group>`; a
    reload opens it again; the graph's crumb goes to its top.
  - The node picked there is picked in Clay's Draft; Clay's shot crumb comes back to the shot's level.
  - Post offers *Make the Post graph*; ◂ Up and the episode's crumb go up.
  - Screenshot `k6b-draft-inside.png`.

## 6. K6c as built (2026-12-02)

- **The episode in the shell.** The Flow's strip is now the levels' bar (`LevelBar`, with a test id and controls before its spacer):
  - the episode's crumb, the two views and **Add ▾** (this level's node types and the shot templates, at the canvas's centre — the eight
    buttons it replaces), then the problems, *Voice all lines*, Validate, Play / Stop and Fit;
  - the same bar as the Shot level's and the same crumbs as Draft's editor;
  - the canvas stays the Flow's own (its story nodes, ports and scene frames), as 10 §1.2's condition 2 asks: each level brings its own
    nodes.
- **RC1 retired** (16 §2.2). The shot's level shows what a shot is made of:
  - gone from the client: Clay's *Graph* on the rail and its overlay over Process, the overlay over Post's viewer, Animate's `4`, the
    Flow's *Open its recipe* pane, the recipe under the List view's picked shot, *Open its graph* and the old shot page's Recipe section
    (`suites/story/recipe/` removed);
  - every one of those ways in is now *Open the shot's level* (the Flow node's menu and Inspector, a board row's menu, the shot page). It
    opens Story at the shot's level from any layer;
  - the server's `GET /story/shots/{sid}/graph` and `shot_graph.py` stay, since the Flow cards' stale counts and `clay_rows` read them.
- **Shots → Story** (Q3b). The tab, its *Ctrl+4* command, the rail and the help say *Story*, and the keyboard settings call its scope *Story
  · its levels*. Two things keep their names:
  - **The address stays `#shots/…`.** Renaming it would touch every link and the e2e's addresses, and it changes nothing the author sees,
    so it is no longer the `#story/…` of §2.1. The layer's id stays `shots` too.
  - **The Bin's *Shots* home keeps its name** (the Bin is renamed with K8).
- Tests:
  - Vitest 873 (the two RC1 graph tests went with their module).
  - e2e 106/106 alone (the second full run; the first 104/106 — a tab regex still saying Shots, fixed; the drawer's known flake, passed alone). The Flow scenario adds its nodes from *Add ▾*. *Shots* is *Story* in nine tab clicks. RC1b became *the shot's level in place
    of the recipe graph* (the server's record still there, no Graph on Clay's rail, the level saying *1 figure* and *the clip*, the take
    played, Scene into Clay). RC1c became *the ways into a shot's level* (the Flow Inspector's button, Up, the List row's right-click, no
    recipe pane or row entry left). Screenshot `k6c-episode.png`.
