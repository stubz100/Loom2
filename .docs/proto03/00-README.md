<!-- markdownlint-disable MD013 -->
# loom2 · proto03 — loom2 with Blender's structure as the target

Started 2026-11-29 at `a685edc`. **Status:**

- **The direction is adopted.** The author answered Q1–Q12 the same day ([09](09-answers.md)): Blender's structure inside loom2, G7 from today,
  K0 first. It is recorded as **D210** in [proto01 13](../proto01/13-decision-log-and-open-questions.md), and the documents were amended to the
  answers.
- **Q3 came back as a proposal.** One node editor on every level is answered in [10](10-nodes-on-every-level.md), which also explains Q6.
- **Second round answered** ([09](09-answers.md)), recorded as **D211**: the Houdini approach with the episode at the top, renames as the waves
  go, the stack and the graph both at once.
- **Open:** none — Q13, Q14 answered 2026-12-02 (D214), Q15 2026-12-03 (D215), Q16–Q18 2026-12-03 (D217, [19](19-k9-properties.md) §6).
- **K0 done 2026-11-29: GO.** E77's crowd was rebuilt as a 13-node graph with no crowd code, and it gave the same prompts and identical
  pixels as the product's run ([journal](../proto01/90-journal.md) 2026-11-29 19:10, branch `k0-node-graph`). K1 (property declarations,
  [11](11-k1-declarations.md)) under way: K1a–K1b done 2026-11-29, K1c–K1f 2026-11-30 — **K1 closed**: every setting of every recipe declared once (132 of 132), nothing owed. **K2 done 2026-11-30** (groups, the graphs in the
  product, the plan's costs — [12](12-k2-graphs.md)). **K3 closed 2026-12-01** (Draft — reading, editing, the starters and the migration,
  Layered's figures and assembly as nodes, the rig: [13](13-k3-draft.md)). K4 (Post, [14](14-k4-post.md)) under way: K4a (one graph reads
  another), K4b (the shot's Post graph, Post's Graph view), K4c (Detail, Repair, Clean up, Creative, Face as a node) and K4d (the
  composition written from the graph: a layer per step, nothing copied, the edits kept across a rewrite) and K4e (existing finals open as
  they are; *Make it a graph* converts one in place — Followed's shot 2 pixel-identical) done 2026-12-01; K4f (the rig: Followed's Post steps
  as nodes, the same prompts, Repair and Detail bit-identical warm) — **K4 closed 2026-12-01**. K5 (the sketch layer, [15](15-k5-sketch.md))
  under way: K5a (E81 → D212: Klein 9B reads a mouse sketch) and K5b (the sketch in the scene: layers, keys and strokes, Draw / Erase in
  Clay's viewport) and K5c (keyed on the timeline: the Sketch lanes, Key the drawing here, Blank key here) and K5d (the sketch pass, black on
  white; Redraw reads it as E81's Klein job; the starter *From a sketch*) and K5e (the rig: a board drawn with the mouse → Klein 9B's still in
  39–55 s at 7.3 GB → Wan's clip) done 2026-12-01 — **K5 closed 2026-12-01**; the author's look 2026-12-02: D212 held. K6 (nodes on every level,
  [16](16-k6-levels.md)) under way: K6a (the Shot level — a shot node opens as Scene · Lines · Draft · Post · Output) and K6b (Draft and Post inside
  Story, one breadcrumb from the episode) and K6c (the Flow on the levels' bar, RC1's recipe graph retired into the shot's level, the tab
  named Story) done 2026-12-02 — **K6 closed 2026-12-02**. K7 (view layers, Scatter, keys — [17](17-k7-layers-scatter-keys.md)) under way:
  K7a (view layers: a part of the scene rendered alone as a layer of the final) and K7b (Scatter: World's characters placed by count and
  seed, walking — ordinary figures), K7c (keys on any declared property, Curves) and K7d (keys on a node's settings; the crowd made on a
  second place with Scatter + the K0 group on the rig; D213 — D173's crowd clip and D174's walkers removed) done 2026-12-02 — **K7 closed
  2026-12-02**. K8 (the episode bench and the library — [18](18-k8-episode-library.md)) under way: D214 (the author, Q13 / Q14: a strip is
  a fixed copy that offers the shot's newer output; any state can be a strip); K8a (movie strips) and K8b (the Library's groups as copies)
  done 2026-12-03; D215 (the author, Q15: every built set becomes blocks) and K8c (built sets laid and drawn as blocks, every face as it
  was), K8d-1 (a set's blocks edited in World's set builder), K8d-2 (a starter laid from a kind, baked blank, painted by Fill) and K8e
  (D216: a figure performed from its first frame in view, its window judged from there — rig on E76c's passers-by) done 2026-12-03 —
  **K8 closed 2026-12-03**. **Next: K9** (Properties, command search, adjust last — [19](19-k9-properties.md); D217: World's and Process's forms into Properties, a pick switches the tab);
  K9a (the Properties frame: every right column, the Project tab), K9b (Shot and Render: the header's settings, the passes, the Still and
  Process's forms), K9c (Entity: World's Make form and Clay's builder), K9d (Output: Post's and Episode's), K9e (the command search in
  the top bar) and K9f (adjust last at Properties' foot) done 2026-12-03 — **K9 closed 2026-12-03**. K10 (Blender exchange) and K11 (free
  workspaces) are optional (07): the author's call.
- **Code:** `orchestrator/loom2/params.py` (K1), `orchestrator/loom2/nodegraph/` (K0–K4), Clay's Draft (`frontend/src/ui2/clay/Draft*`).

## 1. The request

The author, 2026-11-29:

> I'm working on loom2 a storyboard application with image and video generation capabilities. The structure of the application is meant to be:
> 1) prototyping assets and characters using images
> 2) drafting a shot using the asset prototypes from 1) using clay and draft
> 3) finalize the shot details and make sure everything is refined in the final shot
> 4) getting a full episode together
>
> I cannot seem to clear up the workflow, every time we try to work out the UI and capabilities we end up making the application for a specific
> task (like making a crowd, or walking, etc...)
> I recently read an article about blender3d and how it could be used for very much the same thing as what I wanted to do:
> <https://www.xda-developers.com/this-open-source-tool-combines-photoshop-premiere-pro-and-after-effects-and-it-replaced-all-three-for-me/>
>
> Would it be possible to build out loom2 to be similar to what the article is describing — but with the loom2 AI generation capabilities added to
> it? Can you outline how loom2 could look with blender's structure as a target?

## 2. The short answer

**Yes, and most of the parts already exist.** The structure Blender has, and loom2 lacks, is not a feature list. It is a small set of
**general building blocks**, and every task is done by combining them:

- a few **kinds of data** (pictures, clips, models, rigs, actions, scenes, node trees, edits), each kept once and used by name;
- **editors**, which are general views onto one kind of data (a 3D view, a picture editor, a node editor, a timeline, a sequencer);
- **workspaces**, which are saved arrangements of editors (the article's *Compositing*, *Video Editing*, *Geometry Nodes* tabs);
- **operators** that act on whatever is selected, each reachable from a menu;
- **any property can be keyed**;
- **node trees and stacks** that keep every edit non-destructive, and **node groups**, which let the user turn their own work into a reusable tool.

loom2 is built the other way round. It is organised by **tasks**: *Make the crowd ▶*, *the walkers layer*, *Layered*, *One pass*, *Extend to the
lines*. Each task is a pipeline running end to end through the code (a form, a recipe kind, a graph builder, a finisher, a record), so each new
need ([01](01-diagnosis.md) §2: the street, the crowd, the kerb) adds another pipeline. That is why the four steps never settle: every attempt to
tidy the UI rearranges task buttons, and the next shot needs a new one.

The proposal ([03](03-target.md)): **loom2 keeps its four steps as workspaces, rebuilt on Blender's building blocks, with the AI as a *render
engine* whose settings are a node graph.** The models become nodes, and a node exposes all its parameters by being a node, so G2 holds
automatically. A crowd, a walk or a street becomes content: a scene, an action, a node group the author saved. None of them is code. A
node group is a template made from the tool's own commands, so it meets G1 by construction. The rule that keeps it that way
([03](03-target.md) §14.2, **G7**): *no feature names a task.*

Running loom2 *inside* Blender is weighed in [06](06-blender-itself.md) and not recommended. Using Blender as an exchange partner is
recommended.

## 3. The documents

| # | Document | What it holds |
| --- | --- | --- |
| 01 | [The diagnosis](01-diagnosis.md) | why the workflow keeps turning into task features, with the evidence from the code and the journal |
| 02 | [Blender's structure](02-blender-structure.md) | what the article describes, what lies beneath it (data-blocks, editors, workspaces, operators, keys, stacks, nodes, render engines, the sequencer), and what not to copy |
| 03 | [The target](03-target.md) | **loom2 on Blender's structure:** the data, the generative render engine, the AI nodes, stacks and graphs, editors, workspaces, the Properties tabs, keys, the sequencer as the episode from day one, the rules |
| 04 | [The four steps, walked](04-walkthrough.md) | the author's steps 1–4 in the new structure, and *the crowd*, *a walk* and *the street* done with no feature of their own |
| 05 | [From today to there](05-what-exists.md) | every part of loom2 today mapped to the target: kept, reshaped, retired |
| 06 | [Blender itself?](06-blender-itself.md) | the three ways to use Blender (host, partner, model), weighed against the rig and the house rules |
| 07 | [The plan](07-plan.md) | waves K0–K11, each leaving the app working, with a spike first that tests the idea on the crowd |
| 08 | [The questions](08-questions.md) | Q1–Q12 for the author, each with a recommendation |
| 09 | [The answers](09-answers.md) | the author's answers to Q1–Q12 → **D210**; the second round (Q3a, Q3b, Q6) → **D211** |
| 10 | [Nodes on every level](10-nodes-on-every-level.md) | Q3's proposal answered (one node editor, Story ▸ Shot ▸ Draft / Post ▸ Group, not ComfyUI), Q6 explained (the stack and the graph), the follow-ups Q3a, Q3b, Q6, Q13, Q14 |
| 11 | [K1: one declaration per parameter](11-k1-declarations.md) | where parameters live today, the declaration (`params.py`, `p(...)`), the waves K1a–K1f |
| 12 | [K2: graphs, takes and the cache](12-k2-graphs.md) | groups, the graphs in the product (store, routes, the in-process backend), the plan's costs; the starters' parity moved to K3 |
| 13 | [K3: Draft — the node editor and the stack](13-k3-draft.md) | what Process is today, the waves K3a–K3f: the starters' nodes, Draft reading and editing, the shot's draft and the migration, Layered's figures, the rig |
| 14 | [K4: Post, the second graph](14-k4-post.md) | what Post is today, the waves K4a–K4f: one graph reads another, the shot's Post graph, the steps as nodes, the composition from the graph, existing finals, the rig |
| 15 | [K5: the sketch layer](15-k5-sketch.md) | E81 → D212, strokes in Clay, Sketch lanes, the sketch pass read by Klein |
| 16 | [K6: nodes on every level](16-k6-levels.md) | the shot's level, Draft and Post inside Story, the Flow on the levels' bar |
| 17 | [K7: view layers, Scatter, keys](17-k7-layers-scatter-keys.md) | view layers, Scatter, keys on any declared property, Curves, node keys; D213 |
| 18 | [K8: the episode bench and the library](18-k8-episode-library.md) | movie strips (D214), the Library's groups as copies, every built set as blocks (D215), the late entrant (D216) |
| 19 | [K9: Properties, command search, adjust last](19-k9-properties.md) | where settings live today, Properties' tabs per workspace, the search box, the last run's form at Properties' foot; waves K9a–K9f; Q16–Q18 |

## 4. Conventions

As proto02: numbered documents are specs, amended the same day an answer changes them. The direction becomes a D-number before code. Measurements
go to the [journal](../proto01/90-journal.md) with real timestamps. `be/` = `orchestrator/loom2/`, `fe/` = `frontend/src/`.
