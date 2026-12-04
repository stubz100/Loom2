<!-- markdownlint-disable MD013 -->
# 01 · The code review: J1–J25

Review of 2026-12-03 ([journal](../proto01/90-journal.md) 18:50). Line numbers are at 9ec674f.

## 1. Scope and method

- **Range:** 79ebcfc..9ec674f. The code-review skill ran at *xhigh* over 79ebcfc..00b65ae (117 commits). K9c–K9f (00b65ae..9ec674f, 3 commits,
  ≈ 670 lines) landed during the review and were reviewed separately at *high*.
- **Verified by hand:** J1 and J2 were re-read against the code. J1: `finish_frames_pass` resolves `ws / (recipe.into or "")`, checks only
  `is_relative_to(project)`, then `rmtree`; `LayerPass.into`'s pattern `^[A-Za-z0-9_./-]+$` (recipes.py:706) admits `.` and `assets`. J2: the
  routes take `gid: str` and `GraphStore.path` / `GroupLibrary.path` join it unchecked; `fsio.plain_name` (fsio.py:34) exists for exactly this.
  That check missed U0's URL guard (`api.plain_path`, which refuses `..\` in any path segment before a route runs): J2's URL example is
  refused with 400, and its real reach was ids in request bodies (corrected 2026-12-04 in JF1, see the table).
  Before writing the plan the anchors of J3–J7 and J10 were checked again (2026-12-04): all still where stated. J5 was reproduced by the reviewer
  (`validate()` on a group fed by its own output → RecursionError).
- **Not run:** no GPU job, no rig. J8 and J9 need a rig check after their fix ([03](03-plan.md) JF3).

## 2. High

| J | Where | What goes wrong | Fix |
| --- | --- | --- | --- |
| **J1** | `engine/finishers.py:1332` `finish_frames_pass` | A layer pass whose `into` is `.`, `assets`, `graphs` or missing deletes that folder or the **whole project** (`rmtree` after an inside-the-project check only). Reachable from POST /jobs or a client fault. Found in JF1: its `frames` and `depth` were read unchecked too (an absolute path replaces the project root when joined). | `LayerPass.into` must start with `graphs/<gid>/<node>/`; the finisher refuses the project root and any top-level folder before deleting; `frames` and `depth` inside the project. |
| **J2** | `nodegraph/store.py:26`, `nodegraph/library.py:44`, `nodegraph/run.py:17` | The graph stores join an id into a path unchecked. **Corrected in JF1:** the review's example, `DELETE /graphs/..%5Cproject`, is already refused with 400 by U0's guard on every URL (`api.plain_path`), so a URL never reached them. Ids in a **body** did: `LibrarySave.item` (the item replaced — its file is written) and `LibrarySave.graph_id` were bare strings. Defence in depth rather than a high. | `plain_name()` in the three path builders, as groups.py and loras.py do; `LibrarySave`'s ids take their `grf_` / `lib_` shape. |
| **J3** | `routes/graphs.py:289` `graphs_run` | `_running()` is checked before awaits; the run enters `_RUNS` only after `create_task`. A double-click on ▶ runs the graph twice: **duplicate GPU jobs (rule 10)**, run B's save drops run A's take, Stop and the edit lock see only B. | Put a placeholder `_Run` in `_RUNS` before the first await (or a per-graph `asyncio.Lock`); refuse the second with 409. |
| **J4** | `nodegraph/kinds.py:1017` `_READING` | The ring check for one graph reading another is a module-level list shared by every `to_thread` worker: two plans reading the draft at once (Post's refresh and the shot level's reload after `graph.updated`) report a false "graphs read each other in a ring"; `pop()` can remove the other thread's entry. | A `ContextVar` (or carry the stack in `Ctx`). |
| **J5** | `nodegraph/compile.py:66` `flatten` | A group wired into its own input (or two groups feeding each other) recurses without end. RecursionError escapes `validate()` (it catches ValueError): plan, run and pack answer 500, and `strips.graph_output_clip` breaks the episode bench and *Assemble from the Flow* for every shot. | Mark the group open before resolving its inputs (or find group cycles in `_structure`) and raise ValueError naming the ring. |
| **J6** | `story.py:605` `copy_scene` | Copies objects, cameras, keys, tracks, range, length, ambient — not `sketch` (K5b) or `view_layers` (K7a). With a view layer the copy's objects name a layer it lacks → ValueError and an orphan empty stage (New Shot from this Shot, Another angle, a template, Make its stage independent). Without one the sketch is lost silently. | Copy both; create the stage only after the put body validates (or delete it on failure). |
| **J7** | `nodegraph/starters.py:149–151` | The Layered starter uses final layer ids as node ids. Scatter instances are `obj_x~3` (`scatter.ts:12`), refused by `Node.id`'s `^[A-Za-z0-9_]{1,40}$` (model.py:68) → 422: the shot never gets a draft, also on the quiet migration. | Map layer ids to safe node ids (`~` → `_`, deduplicated, ≤ 40); keep the layer id in the node's props. |
| **J8** | `nodegraph/kinds.py:572` (Matte a performance) | Stitches the batch mattes to `len(fig.paths)`, which counts D216's blank frames before a late entrant: the stitch raises ("the batches made 73 frames, the final needs 81") or the masks land `start` frames early. | Stitch to n − start and prepend `start` empty masks, as the finisher does for the frames. |
| **J9** | `nodegraph/kinds.py:468` (Animate figure) | D216's start is read only when the guide is frame files. The Layered starter wires a `sequence_asset` (a video, no paths) → start 0: re-running a late entrant's node performs it from frame 0 on black pose frames — the fault K8e fixed in the product path. | Carry the layer's `start` into the node (a prop set by the starter; the node reads it before deriving one from the guide). |
| **J10** | `frontend ui2/clay/draftStore.ts:142` | The quiet migration on open calls `renderScene()`, which renders whatever `useStage.current` is — in Story's InsideBench not necessarily this shot's scene — and starts a **WebGPU render unasked (rule 10)**; the draft is then built from a stage entry that may have no passes. | No render in the quiet migration; the starter is built from what exists and the draft shows its passes as owed (the author's ▶ renders them). |
| **J11** | `frontend frame/CommandSearch.tsx:53` + `frame/useKeyboardMap.ts:33` (K9e) | The list closes only on a document mousedown, Escape or a run; the key map ignores every global key while `open`. Tab out, or a click on a surface whose pointerdown calls `preventDefault` (Edit's canvas, the cut stage, Story's parts), leaves it open: Ctrl+S, Ctrl+1–4, ? and the Escape that closes dialogs do nothing. | Close on the input's blur unless focus moves into the list, or on a capture-phase pointerdown; the key map checks the input's focus, not `open`. |
| **J12** | `frontend suites/story/SetRunForms.tsx:53`, `ui2/world/WorldClay.tsx:77`, `AnimTestForm.tsx:42` (K9f) | Adjust last's ▶ buttons skip their commands' checks and are never disabled: *Fill again* while `setBusy()` queues a second GPU fill of the same faces; a shell blocked by `arms_close` can be queued; the turn test runs without an anim ref. | Make them commands (with J23): a `CommandButton` honours the command's `when` and shows its `why`; `fillSet` / `makeShell` also check a target. |
| **J13** | `frontend frame/RunForm.tsx:63` (K9f) | `onClickCapture` remembers a run on **any** enabled button in the run foot, before its handler: *Make every owed shell (3)* is remembered as *Make the shell ▶ · Mara* (its ▶ makes a shell never asked for); the turn test is remembered before `askConfirm`, a cancel still leaves *Last: the turn test ▶*. | Remember from the run itself, after the confirm and the POST succeed; MakeShells out of the run foot. |
| **J14** | `frontend suites/story/SetRunForms.tsx:58` (K9f) | The Fill redo refills every face marked `filled`, or the whole set when none is yet: one *Fill this face ▶* redone becomes all eight; a Fill not yet landed becomes a second full Fill (GPU). | Keep the faces the run was given in the `LastRun`; redo exactly those. |
| **J15** | `frontend ui2/world/WorldLayer.tsx:202` (K9c) | In World › Clay the pick passed to Properties is always null (`it` undefined when `clay`): once Entity is clicked, bench and skeleton picks never bring Object forward (D217: a pick shows its tab). | Pass a pick of the Object tab keyed by the bench / skeleton selection id. |
| **J16** | `frontend suites/story/StoryParts.tsx:1300` (K9d) | Episode's Properties jumps to Output on every mount once any export happened (the effect fires on mount with the old `lastExport`; `showTab` overrides the strip pick). | Call `showTab` only when `lastExport` changes after mount (a ref of the previous value). |

## 3. Low

| J | Where | What | Fix |
| --- | --- | --- | --- |
| **J17** | `finals.py:1022` `rebuild` | Resets every figure's window with `layer_window()` (keys ignored), then copies `window_keys`: the Windows view shows the automatic boxes until the next run. | `layer_windows(x, keypoints, frames, size)` after copying the keys. |
| **J18** | `shot_level.py:86` `_take_thumb` | Looks the output up in the unflattened graph: an output inside a group shows no picture on the shot level. | Look it up in `flatten(graph)`, catching its errors. |
| **J19** | `place_sets.py:155` `set_words` | Falls back only on ValueError / IndexError; `{what.colour}` (AttributeError) or `{what[x]}` (TypeError) in an author's template → Fill answers 500. | Catch `Exception` around `format_map`. |
| **J20** | `routes/story.py:1634` `_range_inside_scene` | Raises unconditionally once a range patch is present; the body after it is dead and reads as if a range inside the scene were accepted. | Delete the body; say RS3's refusal in the docstring. |
| **J21** | `frontend frame/Properties.tsx:75` | `useAdjustLast.last` survives a project change: project B offers *Last: Fill ▶ · Street's set*. | `forgetRun()` when the project path changes. |
| **J22** | `frontend frame/railTabs.tsx:17` | `FINAL_RAIL` still lists `output` (K9d moved it into Properties): a remembered `output` scrolls Properties' pane; rail and column disagree. | Drop it; update `modes.test.ts`. |
| **J23** | `SetRunForms.tsx:53`, `WorldClay.tsx:77`, `AnimTestForm.tsx:42`, `Properties.tsx` (fold, ✕) | Rule 3: adjust last's actions are plain buttons, not commands — not in the command search, the help overlay or the dev audit. | Register them (an `inspector` placement); see RQ6. |
| **J24** | `frontend ui2/Shell.tsx:82` | A whitespace-only JSX line left where `<CommandPalette />` was. | Delete it. |
| **J25** | `frontend ui2/bin/BinLoupe.tsx:109` | The loupe's `1:1` button has no title — the one glyph-only button in the app without a name. | `title="Actual size (1:1)"` (and the accelerator, if it has one). |

## 4. Patterns behind them

- **Ids from a request reaching a path** (J2) and **a folder from a recipe reaching `rmtree`** (J1): the K register's U0 closed this class for the
  stores of its day; the graph stores came later. JF1 sweeps every `self.dir / f"{…}` and every `rmtree` on a recipe-given path, not just these two.
- **Check, await, then register** (J3): the same shape as K20's open / close race. A run route registers before its first await.
- **Module state in code run on worker threads** (J4).
- **A new field missed by an older copy** (J6, J8, J9, J17): K5b, K7a and D216 added fields; `copy_scene`, the graph's Animate / Matte nodes and
  `rebuild` predate them. JF3 adds a test that copies a scene with every field set and compares.
- **Adjust last remembering the click, not the run** (J12–J14, J21, J23): one design fix in JF4 — the foot holds commands, remembered from the run.
