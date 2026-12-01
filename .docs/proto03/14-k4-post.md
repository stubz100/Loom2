<!-- markdownlint-disable MD013 -->
# 14 · K4: Post, the second graph

Written 2026-12-01 at `f79a794`, after K3 closed. **K4a, K4b, K4c-1 and K4c-2 done the same day** (§3–§6). **Next: K4d** (the composition from the graph). The wave of [07](07-plan.md): *Post as its
own graph reading Draft's output (Q10, D204's one-way flow): Detail, Repair, Face, Lip-sync, Clean up, Creative, the effects as nodes / stack
items; the `.ecproj` written from it. Done when a new final has no frozen copy; a change in Clay marks Post's nodes stale; existing finals open
as they are.*

## 1. What Post is today (PO0–PO5, D203–D208)

| Part | Where | What it holds |
| --- | --- | --- |
| **The Final record** | `finals.py`, `finals/<id>/final.json` | the draft as layers: a take's *footage* layer (its frames **copied** into the final, PO1a replaces them in place), or the Layered build (plate, figures over mattes, shadows, props); each layer's *takes* (a pass on its own frames: Face, Clean up …); `processing` — the steps over everything below; `draft_rev` |
| **The composition** | `compositions.py`, the EffectCraft `.ecproj` beside the final | the compositor's edits: layers, transforms, masks, effects, keys, added layers (adjustment, solid, clip), the voice; snapshots before every rebuild |
| **A step over everything below** | `routes/finals.py` `final_layer_pass` (scope `below`), recipe `layer_pass` | the composition rendered from a layer down (EffectCraft), the pass (Detail · Repair · Face · Clean up · Creative) over that picture, the result a processing layer above it; stale by a signature of the layers below and `draft_rev` |
| **A Clay change** | *Bring the new take / build in ▶* (PO1a–b) | the bottom layers re-pointed in place, the steps above kept and read stale |

The steps are bound to the Final: the engine renders "everything below" from the composition and writes the result into the final's folder.
That is why a step cannot simply become a node: a node reads values and writes takes; the composition is the Final's.

## 2. The target and the waves

Post becomes a graph of its own beside the shot's Draft (Q10: two stacks). Its bottom is **From another graph** reading the Draft's last node
(no copy, the fingerprint the Draft node's, K4a); its steps are nodes over frames; the composition is written from it.

| Wave | What | Done when |
| --- | --- | --- |
| **K4a · one graph reads another** ✓ | `graph_output`: a node of another graph read where it is — its held take, or the one made from it as it stands; a sockets per type (a clip is also its frames); its fingerprint the other node's now, so a change in Clay marks the reader and all it feeds stale at once; a ring of graphs reading each other named (the plan's problem) | offline: no copy, stale at once, the new take after the Draft renders, a held take read, a ring named |
| **K4b · the shot's Post graph** ✓ | `ShotVersion.post_graph_id`; the Post starter: From another graph on the Draft's last node (the shot's Layered composite, or its clip); Post opens on it (the stack, the viewer, the node editor — Draft's views, Q6); a new Post never copies the draft | a new shot's Post shows the Draft's output; a Clay change shows Post stale |
| **K4c · the steps as nodes** ✓ (K4c-1: Detail, Repair, Clean up, Creative; K4c-2: Face — Lip-sync waits for Post's own, PO5c) | Detail, Repair, Face, Lip-sync, Clean up, Creative as GPU kinds over frames (the engine's recipes gain a frames source beside the final's layer — the job code reads a sequence, not a Final); their settings declared once (`pass.*` K1) | offline parity: each step's recipe and ComfyUI prompt equal Post's recorded jobs on Followed shot 2 (Detail, Repair, Face) given the same frames |
| **K4d · the composition from the graph** | the `.ecproj` written from Post's graph: the bottom the Draft's frames (paths, not copies), each step a layer, the compositor's edits (transforms, masks, effects, keys, added layers) kept by node id across a rewrite | a Post edited in the compositor, the Draft changed and rendered: the edits kept, the steps stale, nothing copied |
| **K4e · existing finals** | a Final made before K4 opens as it is (its composition, its steps, its copied footage); *Make it a graph* offered, not forced | Followed's shot 2 Post opens unchanged; a converted copy equals it |
| **K4f · the rig** | Followed's Post steps run as nodes against the recorded ones, one GPU job at a time; in one engine session (LTX's two encode paths, K3f) | the same prompts, the same pixels (or the difference measured) |

Each wave leaves the app working; Post as it is stays until K4e decides the old finals.

## 3. K4a as built (2026-12-01)

- **From another graph** (`graph_output`, CPU): `graph_id`, `node` (a flat id), `out`. The value is the other node's take — the one it
  holds (K3c), else the one made from it as it stands — its files where they are. Sockets for every type (`picture`, `clip`, `frames`,
  `mask`), each filled when the value can feed it (a clip also as frames).
- **Its fingerprint is the other node's fingerprint now** (the kind's salt), so a change in Clay marks the reader and everything below it in
  Post stale at once, before the Draft is rendered again; run then, the reader says the other side is not made as it stands; rendered, Post
  takes the new take.
- **A ring** (two graphs reading each other) is named; the plan route reports it, and anything another graph says (a graph gone), as the
  plan's problem instead of failing.
- Tests: `test_k4a_graph_output.py` 3.

## 4. K4b as built (2026-12-01)

- **A graph names its output** (`Graph.output`, a flat id — Blender's Group Output): the starters name theirs (Layered's composed shot, else
  the clip, else the last thing made — `starters.output_of`); *Use as the graph's output* on a node's right-click and in the Inspector; the
  stack marks it. From another graph with no node reads the other graph's output — a draft from before K4b, naming none, read by the
  starters' rule.
- **The shot's Post graph** (`ShotVersion.post_graph_id`, `POST /story/shots/{sid}/versions/{vid}/post`): made with From another graph on
  the draft's output at its bottom, named its output; the draft first (422 says so).
- **Post's Graph view.** Post's header: *Composition | Graph* (commands `post.view.*`). Graph shows Draft's own views on Post's store — the
  stack and its foot, the viewer, the node editor, the Inspector (the store a factory: `useDraft`, `usePost`; the views take theirs from
  `GraphStoreCtx`, the commands act on the one on screen). *Make the Post graph* when there is none. Composition stays the compositor as built
  by PO0–PO5.
- **Following the draft.** Post's store refreshes on its own graph's `graph.updated` and on those of the graphs it reads: a change in the
  draft shows Post's reader stale at once.
- Tests: `test_k4b_post.py` 3, Vitest +1, e2e *Post's graph* (made from Post's Graph view; rendered — its take the draft's file, not a copy;
  a change in the draft shows it stale; the composition still there). Screenshot `k4b-post-graph.png`.

## 5. K4c-1 as built (2026-12-01)

- **The engine takes frames.** `layer_pass` names either a final's layer (as Post does) or a node's frames: `frames` (project-relative),
  their `rate`, Creative's `depth`, and `into`, the node's folder its result goes to (the job's own work folder is swept after it; a path
  outside the project refused). `pipeline.prepare_frames_pass` reads them — Detail and Repair as over the stack below, Clean up and Creative
  as over a layer — and `finishers.finish_frames_pass` writes the result there, Repair's area composited back over the frames it read; no
  Final is made or touched. Face and Lip-sync over frames say they come with K4c-2.
- **A pass over frames** (`video_pass`, GPU): Clean up · Creative · Detail · Repair, their settings Passes' own (`same_as pass.*` —
  preset, strength, area, words; the preset's options narrowed to these four by the field's type, so Face and Lip-sync are not offered, T8);
  the model the route's for the preset (`pass_model`), Detail's strength its IC-LoRA's; Detail first brings the frames to the detail size
  (covering it, centred — as Post grows its composition); Creative locked to its `depth` input.
- **Parity** (`test_k4c_passes.py`, `fixtures/k4c_post_passes.json` — three jobs recorded on Followed: Creative on the plate's frames,
  Detail over everything below at 1216×704, Repair of an area at 832×480 in three pieces): the node's recipe compiles to the very ComfyUI
  graph each recorded job ran, given the same uploads. The engine runs a pass over a node's frames on the fake engine and the node takes it.
- **Owed:** the rig run (K4f).

## 6. K4c-2 as built (2026-12-01)

- **Face over a node's frames.** The face chain (D208: the read by SDPose, the person followed from the click, the head batches on Wan
  Animate, each queued by the one before, the heads pasted back under a feathered head mask) runs over frames: `pipeline.FramesPlace` gives
  the chain what the Final gave it — the frames, their size, rate and count, the node's folder (`work/` beside the result). The read uploads
  the frames as they are; the paste writes into the node's `into` and names them in `result.frames`; no processing layer, no Final, the node's
  own folder never dropped on a failure (only its `work/`).
- **The node follows the chain.** A pass over frames gains Face (its pick and its picture, Passes' own declarations; Lip-sync still refused —
  Post has no Lip-sync over everything below yet, PO5c). The node sends the read and then awaits each step its finisher queued
  (`result.next_job_id`, `InProcessBackend.wait_job`), one at a time, taking the last one's frames; the plan's cost counts the read and the
  head batches.
- **Parity** (`test_k4c2_face.py`, `fixtures/k4c2_face.json` — Face over everything below on Nora, recorded on Followed): the node's read
  compiles to the read graph that ran (with the character's picture), and the head batch it queues to the first head graph that ran. On the
  fake engine the whole chain runs over a node's frames to the paste.
