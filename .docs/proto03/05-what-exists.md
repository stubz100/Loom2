<!-- markdownlint-disable MD013 -->
# 05 · From today to there: every part mapped

Written 2026-11-29 at `a685edc`, read-only. **Keep** = used as it is. **Reshape** = the same code, shown or called differently. **Retire** = replaced
by a general part, its behaviour kept where it is general. **New** = does not exist. Paths: `be/` = `orchestrator/loom2/`, `fe/` = `frontend/src/`.

## 1. The engine and the records: mostly kept

| Part | Where | Verdict | Note |
| --- | --- | --- | --- |
| The queue, one GPU job, costs, VRAM estimates | `be/queue.py`, `graphs.estimate_*` | **keep** | the graph compiles to it (03 §4) |
| The engine, the pin, the sidecars | `engine/`, `be/engine/supervisor.py`, EffectCraft, FilmCraft, VST3 host | **keep** | rule 2 unchanged |
| Model specs (D65) | `be/models/specs/*.toml` | **keep, extend** | a spec declares which **node** it can run and each parameter's declaration (03 §9) |
| Records, fsio, lineage | `be/fsio.py`, every store | **keep** | they are the blocks (03 §2) |
| What uses what | `be/usedby.py` (for album groups) | **reshape** | made general: every block's users, computed on request, nothing stored, as today |
| Stamps and staleness | `be/shot_recipe.py` (RC0), `be/shot_graph.py` (RC1), D178 | **reshape** | the node cache's fingerprints (03 §4). RC0's stamps already work this way |
| Recipes | `be/recipes.py` (21 kinds) | **reshape** | each kind becomes the input schema of one or more nodes. `stage_shot`'s methods split into nodes |
| Graph builders | `be/engine/graphs.py` (≈ 70 functions) | **reshape** | the nodes' implementations. Task-shaped builders (`build_stage_shot`, `build_take_pose`) split along node lines |
| Finishers | `be/engine/finishers.py` | **reshape** | per node, not per task |
| A final's frozen copy of renders | `be/finals.py`, `be/compositions.py` | **retire** | Post reads Draft's outputs by reference (03 §5). The `.ecproj` stays EffectCraft's working file, written from the stack |
| Crowd, walkers | `be/place_sets.py`, D173, D174 | **retire** | the Scatter object + a group in the library (04 §6.1). Existing crowd clips stay as clips |
| Built street generator | `be/place_sets.py`, D143, D209 | **reshape** | a set of blocks. The generator becomes a starter scene (04 §1) |
| Sequences / the cut | `be/timelines.py`, `be/cuts.py`, FilmCraft | **keep, extend** | **movie strips** from picked shots, a copy that remembers its source (03 §11, Q5) |
| Capabilities | `be/capabilities.py` | **reshape** | serves the node catalogue and the property declarations |
| Exposure audit, settings audit | `scripts/exposure_audit.py`, `settings_audit.py` | **reshape** | one check: every recipe field has a declaration |

## 2. The interface: mostly re-arranged

| Part | Where | Verdict | Note |
| --- | --- | --- | --- |
| The frame, the top rail | `fe/ui2/Shell.tsx`, `fe/ui2/layers.ts` | **reshape** | the rail lists workspaces. A workspace is a saved arrangement of areas |
| Commands (≈ 660 ids, D32) | `fe/frame/commands.ts` | **keep, reshape** | operators on the context. The command search in the top bar. *Adjust last* panel |
| The shot rail (D197) | `fe/ui2/clay/ShotRail.tsx` | **keep** | becomes the global **shot bar**, shared by Clay, Draft, Post |
| Clay's scene editor (three.js) | `fe/suites/stage/`, `fe/ui2/clay/` | **keep** | the Viewport, Outliner and Timeline editors |
| World Make | `fe/ui2/world/WorldMake.tsx`, `fe/suites/generate/` | **reshape** | the Entity tab and the *Picture from words* node's form, drawn from declarations |
| World Edit | `fe/suites/edit/` (PhotoCraft) | **keep** | the Picture editor |
| World › Clay (figure, shell, rig, poses) | `RigPanel`, `SkeletonBench`, `CastBody` | **keep** | the Bench editor |
| Clay › Process (methods) | `fe/suites/stage/StageParts.tsx`, `FinalPanel.tsx` | **retire** | Draft's stack. The methods become starter graphs |
| Post | `fe/ui2/post/`, EffectCraft via MCP | **reshape** | the Stack editor over the draft. Effects and passes become items |
| The recipe graph view (RC1) | `fe/suites/story/` on `@xyflow/react` | **reshape** | the Graph editor, now editable |
| Run forms, ModelCards (D186) | many | **reshape** | the Node tab, drawn from declarations. ModelCards are the node's model tiles |
| Inspector, shot settings | `fe/ui2/clay/shotSettings.ts`, Inspectors | **reshape** | the Properties editor's tabs (03 §8) |
| Shots: Flow, storyboard, ledger | `fe/ui2/shots/`, `fe/suites/story/` | **keep** | the Story editor and workspace |
| Episode | `fe/ui2/episode/`, `fe/suites/animate/` lane | **keep, extend** | the episode bench (FilmCraft) with movie strips from picked shots |
| The Bin | `fe/ui2/bin/` | **reshape** | the Library editor. The kinds (C6) are the block kinds |
| The animation workshop (D182) | `fe/ui2/clay/AnimationsGrid.tsx` | **keep** | Actions in the Library, edited on the Bench / Timeline |
| Tracks (C2) | Clay's tracks | **keep, extend** | the Timeline. Keys reachable from any property (03 §10) |

## 3. New

| Part | Size | Why |
| --- | --- | --- |
| **The graph record and its compiler**: nodes, sockets, takes, fingerprints → queued jobs | L | the core of 03 §3–§4 |
| **Property declarations** and the form drawn from them | M | G2 by construction (03 §9) |
| **Areas and editors**: any area shows any editor, a workspace saves the arrangement | M | 03 §6–§7; last, optional (K11, Q12) |
| **One node editor on every level**: Story ▸ Shot ▸ Draft / Post ▸ Group, typed *Add* menus, the breadcrumb | M–L | 10 §1 (Q3) |
| **The sketch layer** in Clay's viewport and its pass | M | Q11 (K5) |
| **Stack editor** with folders, eyes, takes, *Group*, *Graph* | M | the everyday face (03 §5) |
| **Properties editor** with context tabs | M | 03 §8 |
| **Scatter** object | M | the one general 3D piece the tasks lacked (04 §6.1) |
| **Movie strips** from picked shots, with *update to the newer output* | S–M | the episode bench (03 §11, Q5) |
| **Key on any property** (right-click), Curves editor | M | 03 §10 |
| **Library copy** of groups and scenes, remembering the source | S | 03 §13 (Q4: copy only) |
| **View layers** in a scene | S | today's Layered split as a setting |

Sizes as proto02's: S ≈ a day, M ≈ several days, L ≈ a wave of a week or more.

## 4. What it leaves behind

The decisions about models, licences, sizes and costs all stay (D17–D31, D65, D88, D153, D192–D202, D206–D208). So do the rig decisions
(D187–D196), the scene's rules (D181–D184) and the frame's rules (D32, D116). **What it supersedes**, if adopted: D197's Process methods as
code paths; D203's frozen final; D173 / D174 as place features; D143's built street as a generator; the hand-written run forms. Their behaviour
lives on as starter graphs, the Scatter object, a starter scene and the declarations.
