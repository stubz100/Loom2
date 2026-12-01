<!-- markdownlint-disable MD013 -->
# 13 · K3: Draft — the node editor and the stack

Written 2026-11-30 at `5a33afd`, after K2. **K3a done the same day** (journal 15:11), **K3b done** (§3), **K3c done** (§4), **K3d done** (§5), **K3e done** (§6) and **K3e-2 done** (§7): a Layered draft composes the assembly's shot. **K3f done** (§8, 2026-12-01): K3 is closed. The wave of [07](07-plan.md): *the node editor at the Draft level (typed sockets, the filtered
Add menu, groups, open a group and back) and the stack panel beside the viewer (Q6: both at once); One pass, From a still, Layered as starter
graphs; existing shots migrated to the starter matching their method and settings. Done when Followed's shots render the same drafts through
the new editor as through Process (rig, journal); Process hidden, kept one wave as a fallback.* With K2's move, it also carries the starters'
recipe parity.

## 1. What Process is today

Clay › Process (`fe/ui2/clay/ClayLayer.tsx` mounts `fe/suites/animate/AnimateSuite.tsx` `ProcessColumn`): Source → Still → Generate → Takes,
the kind picked per shot version (`v.method`):

| Kind | Built by | Its jobs (recorded on Followed, `engine/spikes/out/e76/proj`) |
| --- | --- | --- |
| *One pass* | the client (`StageClipCard`, `stageStore`) | `stage_shot` (surface `shot`: Clay's still from the clay pass, every pass named, the references and mentions) → `i2v` (surface `clip`: LTX-2.3 from that still on the scene's depth sequence) |
| *From a still* | the client (the clip panel, `animateStore`) | `i2v` (surface `for_shot`: from the shot's still — e.g. Wan 2.2 Fun-Camera with its move) |
| *Layered* | the server (`finals.py`, `routes/finals.py`, the finishers) | the plate (`stage_shot` `final_plate` + `i2v` `final_plate_path`, K0's E77), each figure (`i2v` `final_layer` on its pose in its window, in chained batches), the mattes, the assembly |
| *Speaking*, *Extend* | the client | experimental (D88) |

## 2. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K3a · the starters' nodes** ✓ | `picture_to_clip` (From a still: i2v from a picture, its settings the I2V recipe's own declarations — one definition); an `asset` node (a Bin picture or clip as an input); `clip_from_depth` taking a guide that is already a sequence asset (One pass: the client's depth sequence); `redraw` taking the scene's other passes; the kinds' catalogue served (`GET /graphs/kinds`: sockets, GPU, the props declared) | offline: each node's recipe equals the recorded product job's (normalised as the queue parses it, the job's own seed named): the `for_shot` Fun-Camera clip, the `clip` depth clip, the `shot` still |
| **K3b · Draft, reading** ✓ | Clay's *Process* becomes **Draft** (Q3b): the viewer, the **stack** beside it (Q6: the graph as a list, bottom to top, each item's state, its takes, its cost) and the **node editor** in the bottom area (switchable with the timeline) on the shot's draft graph; *Render the stale ▶* with the plan's minutes, Stop; a node picked in one is picked in the other | Vitest; e2e: a shot with a draft graph shows its nodes, their states and the run's cost; a run from the stack lands takes |
| **K3c · Draft, editing** ✓ | the Inspector draws the picked node's properties from their declarations; the *Add* menu filtered to what a dropped wire's type takes; wires drawn and removed; a node deleted; a take picked (a node's output is its picked take); a selection packed into a group, a group opened and left (the breadcrumb) | e2e: a node added, wired, set and run; a group made and opened |
| **K3d · the shot's draft** ✓ | each shot version names its draft graph; *New draft* from a starter (One pass, From a still — the scene's passes, the shot's still and words filled in); existing shots migrated (their method and settings → the starter's graph, their takes kept as takes); *Process* hidden behind a setting for one wave | Followed opens in Draft with its shots' drafts; Process reachable from Settings only |
| **K3e · Layered's figures** ✓ (+ K3e-2: matte, shade, over — the assembly's pixels) | `animate_figure` (a figure performed on its pose in its window, the batches chained in one node), the matte on a figure, `over_by_depth`, the shadows' ratio; the *Layered* starter; parity with the recorded `final_layer` jobs | offline parity as K3a; Layered offered as a starter |
| **K3f · the rig** ✓ | Followed's shots rendered through Draft against their Process drafts, one GPU job at a time | the same prompts, the same pixels (or the difference said and measured), journal and screenshots |

Each wave leaves the app working; Process stays the way it is until K3d hides it.

## 3. K3b as built

- **The link.** `ShotVersion.draft_graph_id` names the version's draft (a graph of the project's, `graphs/<id>.json`); `POST /story/shots/{sid}/versions/{vid}/draft`
  names one or, with none given, makes "‹shot› · draft" empty. A final version keeps the draft it was made with (422). K3d's starters fill it; until then the
  nodes are added through `PUT /graphs/{gid}` (K3c brings the Add menu).
- **The mode.** Clay's shot modes are Scene · Process · **Draft** (`#clay/shot/<sid>/draft`); Draft needs no scene. Process stays until K3d hides it.
- **The three views, one pick (Q6).** The left column holds the **stack** (`DraftStack`: the plan's nodes bottom to top, a group's nodes under its name, each
  with its state, its takes and — a GPU node not made — the queue's estimate or why there is none) and the foot (*Render the stale ▶ · n nodes · ≈ m min on the
  GPU*, *Stop* while it runs). The centre holds the **viewer** (the picked node's latest take: a picture, a clip playing) over the **node editor** in the bottom area
  (`DraftEditor` on @xyflow/react: the top level in columns by depth, the kind's sockets coloured by type, a group's state the worst of its nodes'). A node picked
  in one is picked in the other.
- **Following a run.** `graph.updated` is a typed frame (`GraphUpdatedEvent`); the store fetches the graph and its plan again once per burst. A clip node's value
  carries its video asset (`asset_id`) for the viewer. The plan reads a Bin asset's record for its dry value, so a clip fed by a Bin picture is costed.
- **Checks.** `test_k3b_draft.py` (the route, the frame), `ui2/clay/draft.test.ts` (a node by its flat id, the run's work, the layout, the link), e2e *Draft on
  Clay's shot bench* (made from the bench, the nodes and their costs, one pick, a run landing a picture's and a clip's take — `k3b-draft-before.png`, `k3b-draft.png`).

## 4. K3c as built

- **The record.** A node can hold a take (`Node.picked`, its index): what it feeds reads that take whatever changes above it, the node shows
  *made*, and its fingerprint is the take's (`compile.held`); none picked, it follows its settings again (a take that is not there holds
  nothing). A node keeps where the editor shows it (`Node.at`, not fingerprinted); without one it is laid out by depth.
- **Packing** is the server's (`nodegraph/edit.py` `pack`, `POST /graphs/{gid}/pack` with the level's path and the revision): the chosen
  nodes move into a new group with their takes, each wire in becomes an input port `<node>_<input>` typed as the input it feeds, each wire out
  an output port `<node>_<output>` — every fingerprint stays, nothing turns stale (tests: E77's cut-out packed, and packed again inside).
  Every other edit is the client's, made on a copy and sent whole with its revision (409: read again).
- **The node editor** draws a wire where the type feeds the socket (a clip is also frames; a group's ports take any; the + socket of a
  group's own input or output makes a new port); a wire dropped on empty space opens the Add menu of the kinds it fits and wires the new
  node; nodes drag (their places kept), shift-click or a box chooses several; right-click a node (Open the group · Group… · Remove), a wire
  (Remove the wire) or the pane (Add a node… · Group… · Up). Double-click opens a group; the path above the editor (and ◂ Up) goes back.
- **The Inspector** (Draft has one now) draws the picked node's settings from the kinds' declarations (K1: label, ? help, range, choices,
  default — nothing written in the form; a value equal to its default is not written), names the node, lists what feeds it, its takes (click:
  hold it; *Follow the settings*), Remove. A list or an object (references, the camera, LoRA slots) is edited as JSON for now.
- **A graph with a fault** still lists its nodes (state *waits*, the fault above the stack) — the plan used to come back empty.
- **Faults found by the e2e and fixed:** a node added from a button landed on the one before (now laid out by depth); the editor did not
  refit when its nodes changed; a shift-click choice was lost when the layout was recomputed; a double-click on a group never arrived — the
  recomputed nodes had lost their measured size, so xyflow hid them for a frame and the second press fell through.
- **Not yet:** keyed inputs (pictures held at frames) are wired in the record only; the + port socket is not in the e2e; ungrouping.

## 5. K3d as built

- **Starters** (`nodegraph/starters.py`, `POST /story/shots/{sid}/versions/{vid}/draft` with `starter`: `one_pass` · `from_still` · `empty` ·
  `own`, the version's): *One pass* — the scene's passes → Redraw → Clip from depth on the depth sequence; *From a still* — the version's
  still → Picture to clip. Each is filled, in order, from what the version **ran** (its recipe's recorded runs: the nodes' settings are the
  latest run's, every run's outputs are kept as the node's takes — the latest as made from the node as built (K3a's parity), the earlier
  stale —, the take the version uses held), else what the **scene rendered** for its camera (the passes entry, the depth sequence), else the
  version's **kept forms**. A clip made from a picture that is none of the still's takes starts from a picture node of its own (its takes
  stay true); a version with both kinds of clip gets a From a still branch beside One pass. The nodes get tidy places.
- **The migration.** Draft opening a version that ran something and has no draft makes its draft (`own`) once — the starter of its
  method, or, for a Layered version, the one its runs say (stills and guided clips: One pass; clips from a picture: From a still). A final
  version gets its first draft this way, never another. Layered's own layers wait for K3e.
- **A fresh version** shows *No draft yet — make one: One pass · From a still · Empty*; One pass renders the still's passes and the depth
  sequence first when they are missing or stale.
- **Process** is shown only when Settings › Clay › *Show Process beside Draft* is ticked (`Settings.show_process`, off); otherwise the modes
  are Scene · Draft and an old link or a way into Process (Post's ◂ Clay, the Shots ledger) lands in Draft. The e2e setup ticks it for the
  scenarios that still drive Process.
- **Followed** (E76's copy, dry — `engine/spikes/k3d_followed.py`): the one version that ran something (Shot v2, Layered, 9 runs) migrates
  to One pass with a From a still branch — its 6 stills, 1 guided clip and 2 clips from a still as takes, the three GPU nodes *made*; its
  chosen still and clip were made elsewhere (the Layered final), so nothing is held; the three Layered versions with no runs wait for K3e.
  0 faults.

## 6. K3e as built — and K3e-2 owed

- **Animate figure** (`animate_figure`, GPU, several jobs — `NodeKind.perform`): the placed reference and the figure's pose sequence in; the
  frames in Wan Animate's batches (`finals.plan_batches`), each after the first continuing the clip before it (`chain`), one job at a time;
  the batches stitched (the carried frames dropped); a figure performed in its window (`window`, D163) laid back into the frame
  (`finals.paste_back`). Outputs `out` (the frame's) and `window` (as performed). Its settings: the words, the model, Perform's preset and pose
  strength (`same_as perform.*`), the seed, the frames, the windows. The plan sums its batches' estimates (`jobs`).
- **Parity** (`test_k3e_figures.py`, `fixtures/k3e_followed_figures.json` from Followed's fin_92d559c1): Nora in her window and the man with
  the newspaper at the frame — each of their three batches' recipes rebuilt equal the recorded `final_layer` jobs as the queue parsed them.
- **The Layered starter** (`starter: layered`, and `own` for a Layered version with a final): the version's final (the latest made for
  the shot and version with a figure performed) — the plate's frames (`scene_pass`), and per figure its reference, its pose sequence and
  Animate figure with the settings its batches ran with (the prompt from its first batch's job), the final's stitched frames kept as the take
  (made from the node as built). A Layered final wins over the version's One pass runs (they stay in Process's history). `own` with nothing
  made says so (422) — the migration on open asks it of every version and stays quiet then.
- **Followed** (dry, `engine/spikes/k3d_followed.py`): Shot v1 (final) → fin_92d559c1 — the plate and three figures made; Shot v2 →
  fin_3dfcdecf (one figure); the other Shot v1 → fin_f12cbf31 (one figure); Cobbled street has nothing made. 0 faults.
- **K3e-2, owed:** the matte on a figure (Layered's `matte_sequence` runs over the final's own layer folder; a node needs it over its
  frames), *over by depth* (a figure laid over the plate where it is nearer, as the assembly does) and the shadows' ratio — then the Layered
  starter wires each figure over the plate into one sequence. Until then a Layered draft shows the plate and each performed figure apart.

## 7. K3e-2 as built — the assembly as nodes

- **Matte a performance** (`matte_performance`, GPU, several jobs): the engine's `matte_sequence` over each of the performance's batch clips
  (Animate figure's `window` output names them, its windows and its frame), the masks stitched as the frames were, laid back into the
  frame (fill 0). Layered matted the stitched window frames in one job; per batch is the same frames (SAM 3's tracking runs per batch).
- **Where the depth differs** (`depth_difference`, CPU): a thing's silhouette — its depth pass against the bare place's (E23b's eps).
  **Union of masks** (`mask_union`). **Shade** (`shade`, CPU): a picture times lit over unlit (the shadows' clay over the bare set's, the
  floor 8/255), left as it is where the actors are (grown 2 px) — D106's ratio.
- **Over** gains the assembly's options, its defaults unchanged (K0's graphs keep their takes): `grow` (the region grown before it holds
  the matte: 36), `edge` (the softened matte kept within the hard one grown: 3), `contact` (D107: the top's feet set on the region's, one
  move over the shot — the meta says the move).
- **The Layered starter composes**: the plate's beauty, depth and clay and the shadows' lit clay as scene passes; per figure its depth,
  silhouette and matte (the final's matte its take); the actors' union; Shade; one Over per figure on its silhouette, far to near (each
  one's median depth on its silhouette at the first frame) — the last is *the shot*.
- **The assembly's pixels.** Offline (`test_k3e2_assembly.py`): a small final composed by the nodes and by `assemble_frames` agree within
  1 (Shade writes and Over reads: one rounding), the starter end to end too. **Followed** (`engine/spikes/k3e2_followed_pixels.py`, CPU only):
  Shot v1's draft (fin_92d559c1, 28 nodes, every GPU node made) run on the CPU in ≈ 65 s gives the assembly's 161 frames — max |Δ| 1, mean
  0.000; Nora's feet moved by (0, −21) as the assembly's; the same far-to-near order.
- **Not in the nodes yet**: a nearer *prop* hiding a figure (the assembly cuts her alpha where a prop is nearer; Followed has no props) and
  the composition's footage for Post (`comp_dir`). Both stay with the assembly until a wave needs them.

## 8. K3f — the rig (2026-12-01)

`engine/spikes/k3f_rig.py` on E76's copy of Followed, through a private orchestrator, one GPU job at a time (rule 10). Two drafts built by
the starters from what the versions made: Shot v2's One pass draft and the other shot's Layered draft (fin_f12cbf31). `plan` (no GPU):
each GPU node's recipe against its recorded job's.

**Two migration faults the plan found, fixed before any GPU job:**

- Shot v2's latest still was made from a clay pass whose Bin record names no scene (a picture from elsewhere; the run named the scene).
  Redraw refused it (G4). Redraw now takes an optional `stage_id` / `camera_id` — used only when its picture does not say, refused when it
  says another scene — and the starter names the run's scene there.
- The guided clip held two stills at frames 120 and 240 (D184's beats); the starter dropped them. Each beat is now a picture node on a
  `key:<frame>` input (Clip from depth, Picture to clip), the strength the run's.

After them, all five recipes equal the recorded jobs'. Then the GPU (5 jobs, 12 min, no fault), each against what Process made in November:

| Node | Model | Draft vs November | Process today vs November | Draft vs Process, same session |
| --- | --- | --- | --- | --- |
| the still | Klein (stage_shot) | identical, the ComfyUI prompt equal | — | — |
| the guided clip | LTX-2.3 + depth, 241 f | mean 12.75 | identical (one session), mean 12.75 (another) | **identical**, inputs byte-equal |
| the clip from a still | Wan 2.2 Fun-Camera, 81 f | mean 6.70 | mean 6.35 | — |
| the figure | Wan Animate, 65 f | mean 0.26 (0.016 laid in the frame) | mean 0.26 | — |
| its matte | SAM 3 by text | mean 0.023 | — | — |
| the composed shot | the K3e-2 nodes | vs the assembly mean 0.014 | — | — |

**What the differences are.** Draft's jobs are Process's jobs: the same recipe, the same drawn seed, the same ComfyUI prompt (only the
output prefix differs), the same input files (hashed). Klein is deterministic and comes back identical. LTX-2.3 falls into one of two
stable pictures per engine session — its Gemma text encode runs 2.9 s in one, 9.8 s in the other (DynamicVRAM's path) — and in one session
Draft's and Process's clips are bit-identical. Wan Fun-Camera and Wan Animate differ run to run by as much between two Process runs as
between Draft and Process. So nothing in Draft changes a picture; what differs is the engine's own nondeterminism, measured here.

Open, the engine's: why an LTX session takes one encode path or the other (not Draft's to settle; it would matter to any A/B on LTX — compare
inside one session).
