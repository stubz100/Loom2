<!-- markdownlint-disable MD013 -->
# 10 · Nodes on every level (Q3), and the stack and the graph explained (Q6)

Written 2026-11-29 after the author's answers ([09](09-answers.md)). §1 answers Q3's proposal, §2 explains Q6, and §3 asks the follow-up questions.
**Answered the same day** ([09](09-answers.md), second round → D211): the Houdini approach with the **episode at the top** (Q3a), renames as
the waves go (Q3b), both at once (Q6). Q13 and Q14 stay open until K8.

## 1. Q3: one node editor, on every level

> *"…so story wouldn't be only just hosting a web of shots, but all nodes on all levels. This seems a bit like how comfyui is built — what do you
> think about this approach?"*

### 1.1 The short answer

**Yes, it's a good direction, and it fits the structure of proto03.** It is less like ComfyUI and more like **Houdini**, the other big
node-based 3D tool. In Houdini every level is a network, and a node at one level opens into the network of the level below (the scene holds
objects, an object holds its geometry network, and so on). Blender does a smaller version of this: *Tab* on a node group opens it, and the
breadcrumb shows where you are.

For loom2, it means **one node editor** with a breadcrumb. Double-click a node and you go one level down. The breadcrumb takes you back up:

```
Project ▸ 2 The glance ▸ Draft ▸ Crowd over plate
```

| Level | Its nodes | Its wires mean | Today |
| --- | --- | --- | --- |
| **Story** (the project) | shots, choices, conditions, sequences (as frames around shots) | *what happens next* | the Flow (`@xyflow/react`) |
| **Shot** (a shot node, opened) | Scene (the clay) · Draft · Post · Lines (voices) · Output | *what is made from what* | the shot's recipe graph, read-only (RC1, `be/shot_graph.py`) |
| **Draft / Post** (opened) | the AI nodes, the compositing nodes ([03](03-target.md) §4) | *what is made from what* | Clay › Process, Post's stack |
| **Group** (opened) | the nodes packed in it, with its inputs and outputs | as the level it sits in | none |
| **Entity** (later, optional) | Words → Picture from words → roles → Model → Rig | *what is made from what* | World's Make and Clay modes |

The proto03 record is already nested (a shot's graph, groups inside graphs), so Q3 asks for **one editor that walks the levels** rather than a
new kind of data. The editor exists twice already, built on the same library: the Flow and RC1's recipe graph.

### 1.2 Three conditions, so it does not turn into ComfyUI

ComfyUI is the warning as much as the model. Its graph is flat, its nodes are low-level operations (a loader, a sampler, a VAE decode), it has no
idea of time, 3D or story, and a real workflow becomes a wall of wires. loom2 already uses ComfyUI underneath and on purpose never shows its UI (D2,
rule 2). Three conditions keep loom2's editor on the other side of that line:

1. **Nodes show how things are made, not where or when they are.** The scene (*where*) stays a 3D viewport, the timeline (*when*) stays a
   timeline, a picture is painted in the picture editor, and the episode is cut on the FilmCraft bench (Q5). On the shot level, the *Scene* node
   is a window into the clay: a thumbnail of the shot, and a double-click opens Clay. Houdini's lesson is the same: the scene layout done in
   nodes is the part people find hardest.
2. **Each level offers only its own nodes.** The *Add* menu at the Story level offers shots and choices. At the Draft level it offers the AI nodes.
   A Klein node cannot be dropped into the story. Sockets have types and colours (picture, clip, mask, words, pass), and a wire only connects where the
   types match. Dropping a wire on empty canvas opens the *Add* menu filtered to the nodes that take it. All of it is mouse-first (D32).
3. **A loom2 node is a capability, never a ComfyUI operation.** *Animate figure* is one node with a model tile and its parameters. Underneath it
   is about forty ComfyUI nodes the author never sees. The graph builders stay the implementation ([05](05-what-exists.md)).

| | ComfyUI | loom2's node editor |
| --- | --- | --- |
| levels | one flat graph (subgraphs added later) | Story ▸ Shot ▸ Draft / Post ▸ Group, typed |
| a node is | one operation (load, sample, decode) | one capability with model tiles (redraw, animate figure, detail) |
| time, 3D, story | none | the timeline, the viewport, the Story level |
| a run | the whole prompt, queued | only the stale nodes, with the cost shown first; takes kept per node |
| what it shows the author | everything | the node's declared parameters (G2), help behind a ? (rule 11) |

### 1.3 The cost and the risks

- **Effort.** The record is nested anyway (K2). The editor already exists on `@xyflow/react`. The new work is the navigation (open, back,
  breadcrumb), the typed *Add* menus, and moving the Flow into the same editor as its top level. That is one wave (**K6** in [07](07-plan.md)),
  after Draft and Post have the editor at their level (K3, K4).
- **Wires everywhere.** Groups, frames, auto-layout, and the stack panel (§2) for the everyday clicks. The levels themselves keep each canvas
  small: a shot's Draft is ten nodes, not two hundred.
- **The Story level gets heavier.** The Flow's choices, conditions and variables stay as they are. The shots gain a way *in*, not more on their
  face.

## 2. Q6, explained: the stack and the graph

### 2.1 What the question is

A shot's Draft (and its Post) is a **graph**: steps, each reading other steps. The question is **how to look at that graph every day**, as a list
of layers (a *stack*, like Photoshop's layers or Blender's modifiers) or as boxes and wires (the *graph*). Both show the same record. Neither can
do something the other cannot store.

### 2.2 One Draft, both ways

The shot: a street plate, Nora animated on it, and a crowd composited by depth. The plate's depth feeds both the plate clip **and** the crowd's
depth order.

**As a stack** (read bottom to top; each item reads what is below it):

```
👁 ▾ Crowd                         ✓
👁     Over the plate, by depth     ✓   uses: Plate › depth ↗
👁     Matte (BiRefNet)             ✓
👁     Clip from depth (LTX)        ✓ take 2
👁     Redraw on grey (Klein)       ✓
👁 ▾ Nora                          stale ▶
👁     Animate figure (Wan)         stale ▶
👁 ▾ Plate                         ✓
👁     Clip from depth (LTX)        ✓
👁     Redraw still (Klein)         ✓
```

**As a graph:**

```
[Scene: plate depth]──┬──▶[Redraw still]──▶[Clip from depth]──────────────┐
                      │                                                  ▼
                      └──────────────────────────────────────────▶[Over, by depth]──▶[Over]──▶ ▣
[Scene: crowd pose]──▶[Redraw on grey]──▶[Clip from depth]──▶[Matte]──▲            ▲
[Scene: Nora pose]──▶[Animate figure]────────────────────────────────────────────────┘
```

### 2.3 What each is good at

| Everyday action | Stack | Graph |
| --- | --- | --- |
| hide a step to see what is below (the revert, D203) | **one click on the eye** | possible, less direct |
| pick a take, see what is stale, ▶ the stale ones | **a column of states, beside the viewer** | spread over the canvas |
| add a step on top (Detail, Face, Grade) | **＋ at the top** | drop a node and wire it in |
| fits beside the viewer | **yes, a narrow column** | needs a wide area |
| one output used in two places (the plate's depth above) | a *uses: ↗* line, readable but indirect | **a wire, obvious** |
| see what feeds what, follow a fault upstream | by reading | **by looking** |
| build a new recipe, try a branch for A/B | awkward | **natural** |
| make a group (*Crowd over plate*) | select items → *Group* | select nodes → *Group* |

The limit, in one line: **a stack shows a tree well and shared inputs poorly, and a graph shows everything but needs room.**

### 2.4 Three ways to arrange them

| | Arrangement | For | Against |
| --- | --- | --- | --- |
| **a** | the stack is the face, the graph behind one icon (08's recommendation) | closest to D203's layers; least to learn | the author likes nodes; building a recipe means switching views |
| **b** | the graph is the face, the stack a list on request | the node editor first, as Q3 wants | the everyday eye, take and ▶ clicks are further away; the viewer gets less room |
| **c** | **both at once**: the stack as a narrow panel left of the viewer, the node editor in the bottom area (switchable with the timeline); selecting in one selects in the other | the everyday clicks in the stack, building and fixing in the graph; the same editor as every other level (§1) | one more area on screen; the bottom area is shared with the timeline |

**Recommendation: c.** With Q3's editor on every level, the graph is the truth and the place where recipes are built. The stack is that graph's
compact remote control for the things done twenty times a day. This needs no free workspaces (Q12). It is one fixed layout for Draft and Post.

## 3. The follow-up questions

| # | Question | Recommendation | Waits |
| --- | --- | --- | --- |
| **Q3a** | One node editor with levels **Story ▸ Shot ▸ Draft / Post ▸ Group**, on §1.2's three conditions, the Flow moved into it as its top level (K6)? The Entity level later, if wanted? | **yes**; the Entity level after K8, only if World's forms feel like a graph | K3, K6 |
| **Q3b** | The rail's names (08's Q3, still open): rename only when a wave touches the place: Clay's *Process* → **Draft** in K3, *Shots* → **Story** in K6, *Bin* → **Library** in K8? Or keep today's names throughout? | **rename as the waves go**: the new names say what is made there | K3 |
| **Q6** | Stack and graph: **a**, **b** or **c** (§2.4)? | **c** | K3 |
| **Q13** | (from Q5) a movie strip, once on the bench: a **fixed copy** of the shot's output that knows its source and offers *Update to the shot's newer output ▸* when there is one, or a strip that **follows** the shot by itself? | **a fixed copy that offers the update**: the same rule as Q4, and nothing changes on the bench without the author — **answered as proposed 2026-12-02 (D214)** | K8 |
| **Q14** | (from Q5) which outputs can become a strip: only a shot's **final**, or any state (animatic, draft, final), marked by its state, so a rough cut can be made early? | **any state, marked**, so the episode can be cut from the animatics on — **answered as proposed 2026-12-02 (D214)** | K8 |
