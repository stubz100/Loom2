<!-- markdownlint-disable MD013 -->
# 14 · K4: Post, the second graph

Written 2026-12-01 at `f79a794`, after K3 closed. **K4a–K4f done the same day** (§3–§9) — **K4 closed**. Next in [07](07-plan.md): K5 (the sketch layer). The wave of [07](07-plan.md): *Post as its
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
| **K4d · the composition from the graph** ✓ | the `.ecproj` written from Post's graph: the bottom the Draft's frames (paths, not copies), each step a layer, the compositor's edits (transforms, masks, effects, keys, added layers) kept by node id across a rewrite | a Post edited in the compositor, the Draft changed and rendered: the edits kept, the steps stale, nothing copied |
| **K4e · existing finals** ✓ | a Final made before K4 opens as it is (its composition, its steps, its copied footage); *Make it a graph* offered, not forced | Followed's shot 2 Post opens unchanged; a converted copy equals it |
| **K4f · the rig** ✓ | Followed's Post steps run as nodes against the recorded ones, one GPU job at a time; in one engine session (LTX's two encode paths, K3f) | the same prompts, the same pixels (or the difference measured) |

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
- The rig: K4f (§9).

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

## 7. K4d as built (2026-12-01)

- **The chain** (`nodegraph/chain.py`): from the Post graph's output down through each node's `frames` input to the bottom. Each node is a
  layer, the bottom first, with its frames where the graph keeps them (one numbered folder inside the project) and its size, rate and length.
  It also records the take it shows and whether that take is the node's as it stands (`done`) or an older one (`stale`). The bottom (From
  another graph) is read live: the draft's output as it is now, nothing to make and nothing copied. A node never made is refused by name.
- **A final written from a graph.** `Final.from_graph` names the Post graph. It has a `step` layer per node of the chain, and its
  `frames_from` is that folder (`FinalStore.frames_dir` honours it; `check` keeps it inside the project). Its size, rate and length are the
  draft's. `create_from_graph` makes it once per shot version; `set_graph` brings it up to the graph as it stands (`draft_rev` moves when the
  draft's frames changed). It owes nothing (its graph owes it).
- **The composition.** It has a layer per step over the draft, each scaled to cover the composition, which takes the size of the graph's
  output (Detail grows it). The footage paths are relative even outside the final's folder (`relativise(…, within=project)`:
  `../../graphs/…`, `../../clips/…`), and EffectCraft folds `..` against the project file's folder, so the project still moves as one.
  Nothing is copied under `finals/`.
- **Written again** (`CompositionStore.regraph`, after a snapshot):
  - Each step's layer is found by its node id and pointed at the node's frames now (`replaceFootage`: its transforms, masks, effects and keys
    kept) and scaled when its frames' size changed.
  - A step new to the chain is added right above the step below it (the bottom when there is none). A layer whose node left the chain is
    taken out.
  - Layers added by hand, processing layers and lines stay.
  - When the output's size changes, the composition is resized about its centre with everything in it.
- **What moved on.** `Composition.graph_behind` is computed on read. It lists the chain's nodes the composition does not show as they stand:
  a new take, the draft rendered again, a step added or gone, a step whose take is stale.
- **Route and UI.**
  - `POST /story/shots/{sid}/versions/{vid}/post/compose` makes the final and its composition the first time and rewrites them after that;
    `POST /finals/{fid}/draft` on a graph's final does the same.
  - Post's Graph view has *Write the composition ▶* (`post.graph.compose`), which opens the Composition view on it.
  - In the Composition view, the draft line reads *the Post graph · N steps*. When the graph moved on it shows *N changed — Write it again ▶*,
    and it counts the stale steps. A graph's `graph.updated` refreshes the open composition.
- Tests: `test_k4d_compose.py` 3 (written, edited, the draft changed and rendered → the same final, the draft's layer on the new frames, the
  mask kept, the step stale; Post run again → nothing behind, the same engine layers; a step added at twice the size → the composition grows
  and the steps below scale to cover it; a step gone → its layer out; the checks; relative paths). e2e *Post's composition from the graph*
  (written from the Graph view on a clip's draft, the draft rendered again → *1 changed*, *Write it again* → the same final on the new
  frames). Screenshot `k4d-composition.png`.

## 8. K4e as built (2026-12-01)

- **Opens as it is.** A final made before K4 is read and shown as before: no record is changed by opening it. Its draft line offers *Make it a
  graph…* (`post.makeGraph`) beside a short "made before the graphs"; nothing is forced.
- **Made a graph, in place** (`post_graph.make_graph`, `POST /finals/{fid}/graph`; asks first, a snapshot kept with the final's record
  beside it):
  - Each step over everything below becomes a node of the version's Post graph (A pass over frames). Its settings come from the job that
    made it (strength, area, words, seed; Face's pick and picture from the record), and Lip-sync is left a layer (Post's PO5c first).
  - The earlier attempts of a step (the same point, the same preset — the ones PO2a switched off) become the node's earlier takes; the one
    shown is its picked take. Nothing is run again and nothing copied: the takes are the frames where the final keeps them.
  - The nodes are chained in the composition's stack order over the draft. A step over everything below read its point down, not the steps
    beside it, so a node run again reads the step below it (K4d's meaning).
  - The composition stays the same file (its bytes unchanged); its record names each shown step's layer by its node, and the earlier
    attempts' layers become `kept`; the processing map is emptied, so a later sync leaves them alone.
  - The final names its graph and keeps its draft as the layers it had (`draft_kept`: plate, figures over their mattes, shadows, props, or a
    take's footage).
  - When the version has no draft graph, the starter of its own method makes one, else an empty one; then the Post graph is made on it.
- **A kept draft written again.** The chain starts above the draft (`chain(…, above_draft=True)`; when the draft graph cannot be read yet —
  it names no output — the bottom counts as opaque in the fingerprints, `fingerprints(…, opaque=…)`). The composition keeps its own size,
  and a new step with nothing below it goes right above the kept layers. *Make again* is refused until the draft is the graph's.
- **The draft graph's output in their place** — *Use the draft graph's output…* (`post.graph.useDraft`, asks first; the compose route's
  `rebase`). The kept layers (and a figure's matte) are taken out and the draft's frames go in at the bottom; the steps, the layers added by
  hand and the lines stay. From then on Clay's changes come in as in K4d.
- **The rig** (`engine/spikes/k4e_rig.py`, on a copy of E76's project, the real EffectCraft, one render at a time): Followed's shot 2 Post
  (`fin_3dfcdecf`: plate, Nora, shadows; Detail ×2, Repair, Face ×2, an adjustment layer by hand).
  - Made a graph, the composition file's bytes are unchanged.
  - The graph is the draft → Detail (2 takes, #2 picked) → Repair (its area and words from its job) → Face (2 takes, #2 picked; Nora's pick
    and picture).
  - Frames 0, 80 and 160 rendered before, after the conversion and after *Write it again*: max difference **0** everywhere.
- Tests: `test_k4e_make_graph.py` 2 (a take's final with two Detail attempts and a Repair, a mask and an adjustment layer: the same bytes,
  the nodes and their takes, nothing copied, a second conversion refused, a sync leaving the steps, *Make again* refused, written again with
  the edits kept, the draft graph's output in the footage's place with the steps kept; a step's settings from its job). e2e *Make it a graph*
  (offered on a take's Post, asked first; the composition's revision and layers unchanged; the Post graph made). Screenshot
  `k4e-made-a-graph.png`.

## 9. K4f — the rig (2026-12-01)

`engine/spikes/k4f_rig.py`, on a copy of E76's project (the pictures hard-linked), a private orchestrator and the engine on 8188, one GPU
job at a time; Followed's shot 2 Post (`fin_3dfcdecf`), the three steps it shows, each over everything from Nora down.

- **The input is November's.** The stack below rendered now (`below_copy` + `effectcraft-cli render`, as `pipeline.render_below` does) has
  the signature every recorded step was made with: engine layers `[75, 51, 27, 3]`, `d4409f36…`.
- **One session, each step twice — Post's way (the route, the recorded settings and seed), then as a node** (A pass over frames with the
  settings *Make it a graph* reads from the job, reading that stack through a node):

| Step | Jobs | Recipes and ComfyUI prompts | Node vs Post today | Post today vs November |
| --- | --- | --- | --- | --- |
| Detail (LTX-2.5 DFR) | 1 | equal | mean 0.77 (see below) → **identical 161/161** warm | mean 1.27 |
| Repair (Wan 2.2 Fun VACE) | 1 | equal | **identical 161/161** | mean 0.72 |
| Face (SDPose read + 3 Wan Animate head batches) | 4 | equal, every job | mean 0.005, max 101 (the head only) | mean 0.008 |

- **Detail, measured** (`k4f_rig.py detail`, the same session order: Post, node, Post again; the files each job uploaded kept): all three
  uploaded the very same `in.mp4` (`c69659bf…`, also the first run's), the node equals the second Post run on every frame (max 0), and the
  first Post run of the session differs from both by the same mean 0.75. It is the session's first LTX-2.5 Detail job drawing another
  picture from the same job (as K3f found for LTX-2.3: one of two pictures per session, and the first job is the cold one), not the node.
- Face differs inside the head boxes only (Wan Animate run to run, K3f); Post today against November differs as much as the node does.
- Times, Post's way / node: Detail 165 / 139 s (warm 144 / 139), Repair 418 / 387 s, Face 793 / 767 s. Nothing faulted.
- Done when *the same prompts, the same pixels (or the difference measured)*: met. Sheet `out/k4f/k4f_sheet.png`.
