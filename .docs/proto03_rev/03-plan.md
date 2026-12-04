<!-- markdownlint-disable MD013 -->
# 03 · The plan: waves JF1–JF6

Written 2026-12-04. Six waves, ordered by harm: what deletes the author's files first, then what breaks rule 10, then what gives a wrong
picture, then what misleads in the UI. Each wave leaves the app working and every suite green, ends with a journal entry and one commit in
the house style (rule 9: the journal entry, the J numbers fixed, test counts, rig results), and is pushed once green. J numbers are in
[01](01-code.md) and [02](02-ui.md).

## 0. Before any wave

- **No new features** ride on these waves; a fix that needs a choice waits for its answer in [04](04-questions.md).
- **JF1–JF5 need no answer.** JF6 needs RQ1–RQ5; JF4 takes RQ6's recommended answer unless the author says otherwise before it starts.
- **Every fix gets a test that fails before it** (pytest, Vitest or an e2e scenario), named after its J number.

## 1. The waves

| Wave | Fixes | Size | Done when |
| --- | --- | --- | --- |
| **JF1 · nothing outside its folder** ✓ 2026-12-04 ([journal](../proto01/90-journal.md) 11:06) | J1, J2, and the sweep for their class | S | the attacks below are refused by tests; the sweep's list is in the journal entry |
| **JF2 · one job at a time** ✓ 2026-12-04 ([journal](../proto01/90-journal.md) 11:51) | J3, J10 | S | a second Run is refused while the first runs; opening an old Draft starts no render |
| **JF3 · the graph's pictures right** ✓ 2026-12-04 ([journal](../proto01/90-journal.md) 12:17; rig [img/jf3_sheet.jpg](img/jf3_sheet.jpg)) | J4–J9, J17–J20 | M | the offline tests below pass; the rig re-runs a late entrant's Draft nodes and matches K8e's product run |
| **JF4 · adjust last and the command search** ✓ 2026-12-04 ([journal](../proto01/90-journal.md) 12:59; [img/jf4_adjust_last.png](img/jf4_adjust_last.png)) | J11–J16, J21–J24 | M | the foot's actions are commands remembered from their runs; the search never holds the keys |
| **JF5 · tokens, the light theme and the words** ✓ 2026-12-04 ([journal](../proto01/90-journal.md) 13:17; [img/jf5-light-clay.png](img/jf5-light-clay.png)) | J25–J27, J29–J31, J36 | S–M | no `var()` names a missing token (checked in CI); the six screenshots retaken show the fixes |
| **JF6 · layout** ✓ 2026-12-04 ([journal](../proto01/90-journal.md) 18:15; [img/jf6-world.png](img/jf6-world.png)) | J28, J32–J35, J37 | S–M | per the answers to RQ1–RQ5; screenshots retaken at 1600 and 1366 |

## 2. The waves in detail

### JF1 · nothing outside its folder (J1, J2)

- **J1:** `LayerPass.into` gets a validator: project-relative, starts with `graphs/`, no `.` or `..` segment. `finish_frames_pass` also refuses
  the project root and any top-level folder before its `rmtree` (defence in depth: a recipe restored from an old queue.json skips the
  validator's new rule).
- **J2:** `GraphStore.path` and `GroupLibrary.path` call `fsio.plain_name()`; the routes answer 404 on a `StateError`.
- **As built:** `StateError` answers 400 app-wide (api.py), so a bad name is a 400, and the Library route's body ids are refused earlier with
  422 by their patterns; `run.graph_path` got `plain_name` too. The frames and depth a pass reads are held inside the project as well
  (`recipes.inside_project`) — they were read unchecked. J2's URL example was already refused by U0's guard ([01](01-code.md)).
- **The sweep:** every `self.dir / f"{…}` (and `root / f"{…}"`) in `orchestrator/loom2` whose name can come from a URL or a recipe, and every
  `rmtree` / `unlink` on a path built from one. Each either goes through `plain_name` / a pattern or is listed with why it is safe.
- **Tests (pytest):** `DELETE /graphs/..%5Cproject` and `DELETE /graphs/library/..%5C..%5Cproject` → 404 and `project.json` intact; a layer pass
  with `into` `.`, `assets`, `graphs`, `` or missing is refused at submit; the finisher refuses a root `into` given directly.

### JF2 · one job at a time (J3, J10)

- **J3:** `graphs_run` registers a placeholder `_Run` under the graph's key before its first await; a second request finds it and answers 409
  ("the graph is running"); the placeholder is removed if validation fails. The frontend's ▶ is disabled while its request is in flight.
- **J10:** the quiet migration (`newDraft('own', true)`) renders nothing. The draft is built from the version's stage entry as it is; a pass that
  was never rendered shows as owed on its node, and the author's ▶ renders it. The deliberate *New draft* keeps rendering, and only when
  `useStage.current.id === v.stage_id`.
- **Tests:** pytest — two concurrent POST /graphs/{gid}/run → one 200, one 409, one set of jobs queued. Vitest — the quiet migration calls
  neither `renderScene` nor `renderStill`; a deliberate one with another scene loaded refuses with a sentence.
- **As built:** a One pass version that never ran is **not migrated** quietly (rather than built with its passes owed — the starter leaves out
  passes that were never rendered, which would have baked a half-empty draft); the author's New draft ▸ One pass makes it. A Stop while a run
  is starting sets its stop, so it ends before its first node.

### JF3 · the graph's pictures right (J4–J9, J17–J20)

- **J4:** `_READING` becomes a `ContextVar[tuple[str, ...]]`; reading a graph sets it for the call (token reset in `finally`).
- **J5:** `flatten` marks a group as open before resolving its inputs; meeting it again raises ValueError naming the ring (`grp → grp`).
  `validate()` turns it into a problem on the node, as other structural faults.
- **J6:** `copy_scene` copies `sketch` and `view_layers`; the stage is created only after the copied body validates (or deleted on failure).
  A test sets **every** field of a Stage and checks the copy has them, so the next new field cannot be missed silently.
- **J7:** the Layered starter maps a layer id to a node id (`~` and other characters → `_`, a suffix when two collide, ≤ 40 characters) and keeps
  the layer id in the node's props, which the run reads instead of the node id.
- **J8 + J9 (D216 in the graph):** the starter sets the figure's `start` on its Animate node (a prop, shown read-only in the node's panel);
  the node uses it before deriving one from a frames guide; Matte stitches to n − start and prepends `start` empty masks.
- **J17:** `rebuild` computes the window with `layer_windows(…)` after copying `window_keys`. **J18:** `_take_thumb` looks in `flatten(graph)`.
  **J19:** `set_words` catches `Exception`. **J20:** the dead body goes.
- **Tests (pytest):** two threads planning the same graph never report a ring; a group fed by itself → ValueError, plan answers 422 not 500, and
  `graph_output_clip` returns none for that shot without breaking the others; Layered from a final with Scatter instances builds; a late
  entrant's starter node carries `start`, its matte stitches n − start; `rebuild` keeps keyed windows; a grouped output has a thumbnail;
  `{what.colour}` falls back to the default sentence.
- **Rig (one job at a time, rule 10):** E76c's passers-by as a Layered draft (engine/spikes/k8e_rig.py's scene): re-run the woman's and the man's
  Animate and Matte nodes; they start at frames 91 and 120 as in K8e and their mattes line up. Times, VRAM and images to the journal and the
  author.
- **As built:** `engine/spikes/jf3_rig.py` — met (grey before, performed from 91 and 120, mattes first on there, IoU 0.92 / 0.90 against K8e;
  four jobs, 332 s, at most 8.5 GB). A new fingerprint rule came with J9: `_Props.added_later` — a setting a kind gains later is left out of
  the fingerprint at its default, so drafts made before keep their takes. A late entrant in a draft built before JF3 still has no start on its
  node: set *starts at* in its panel, or make the draft again. The Matte node pads with empty masks (the product pads the frames with grey and
  its matte finds nobody there).

### JF4 · adjust last and the command search (J11–J16, J21–J24)

- **One design fix for adjust last (J12, J13, J14, J21, J23):** each foot action becomes a registered command with an `inspector` placement
  (RQ6), so the foot is drawn with `CommandButton` and honours the command's `when` / `why` — busy sets, blocked shells and missing anim refs
  disable it with the reason as tooltip. A run is remembered by the command when it **has run** (after `askConfirm` and a successful POST), with
  the arguments it ran with (a Fill's faces), never from a click; *Make every owed shell* moves out of the run foot; the last run is forgotten
  when the project changes. The fold and ✕ become commands too.
- **J11:** the command search closes on the input's blur unless focus moves into its list, and on a capture-phase pointerdown outside; the key
  map checks `document.activeElement === input` instead of `open`.
- **J15:** World › Clay passes a pick of the Object tab keyed by the bench / skeleton selection. **J16:** Episode's `showTab('output')` only when
  `lastExport` changes after mount. **J22:** `output` leaves `FINAL_RAIL`. **J24:** the blank line goes.
- **Tests:** Vitest — the foot disabled while `setBusy()`; *Make every owed shell* not remembered; a cancelled turn test not remembered; a
  one-face Fill redone as one face; a project change clears the foot; the search closed by a blur and by a pointerdown that calls
  `preventDefault`, and Ctrl+S works after; a bench pick shows Object after Entity was clicked; Episode remounted after an export shows Strip.
  e2e (alone) — the command search's scenario extended: open, click Edit's canvas, Ctrl+1 switches workspace.
- **As built:** a form *offers* its redo while on screen and the run calls `ranOn` once it ran — so *Make every owed shell* stayed where it is
  (nothing remembers a click any more). The e2e presses Clay's viewport rather than Edit's canvas (the scenario's own scene). The fourth K9f
  run (a final layer's performance) was found and fixed the same way. Two faults of the change itself, seen on the screenshot and fixed: a
  doubled play mark on the redo, a centred fold line.

### JF5 · tokens, the light theme and the words (J25–J27, J29–J31, J36)

- **J26:** `--fg1` → `--fg` and `--bg` → `--bg0` in the 15 places; **a check** in `scripts/agents_check.py` (it already runs in CI) that every
  `var(--x)` without a fallback in `frontend/src` names a custom property defined in CSS or set from code.
- **J27:** two fixed tokens for overlays on media (`--on-media-fg`, `--on-media-fg2`, light on dark in both themes) used by the 3D viewport's
  hints and the viewers' empty states; the letterbox takes `--media-bg`.
- **J29:** every string in [02](02-ui.md) §3's table in today's names; a grep for `Shots' |Shots ›|in Shots|Cast ›|in Cast\b|in the Cast` in
  user-visible strings (not comments) comes back empty.
- **J30:** the three blocks become a few words and a ?. **J31:** one Play icon. **J36:** lucide icons. **J25:** the loupe's title.
- **Tests:** the new CSS check; Vitest snapshots of the changed empty states where they exist. **Screenshots:** the throwaway spec of
  2026-12-03 rerun (Story, Clay › Scene and Process, light-theme Clay, Episode, World's character), sent to the author.

### JF6 · layout (J28, J32–J35, J37) — after the answers

- **J28** per RQ2 (recommended: the action only in Process's foot; the Render row reads "Final shot · none yet" on one line; one *Post ▸*).
- **J32:** the Flow's fit leaves the minimap's corner clear; the minimap 30 % smaller with a fold button.
- **J33** per RQ3; one section-heading style across Properties (`.w-h`), the voice as a readiness pill, placeholders shortened to fit.
- **J34** per RQ4 (recommended: 11 px floor — the 9, 9.5, 10 and 10.5 px rules move to 11 px; badges keep 10 px only where they sit in a
  fixed-size tile).
- **J35** per RQ5 (recommended: `tabIndex={0}` on the ?, no visual change).
- **JF7 ✓ 2026-12-04** (the author: "Yes, let's clear up the old names"; journal) — done as below. **Was left by JF5 (J29), a vocabulary choice for the author:** "Cast" as a noun — "a Cast prop", "Cast's skeleton", "Cast's Ideas board" — in
  about 60 visible strings, from before D157 / D161 folded Cast into World. They no longer send the author anywhere wrong; whether the word
  goes is a naming decision (World's entities, the character's body) — asked, not done.
- **As built (JF6):** J32 without the fold (its corner kept clear, it covers nothing; a fold would be a command of its own), the padding
  in fractions (pixels left too little room at the least zoom on a long Flow — the e2e found it); J33's tiles are their own (`OwnTile`, no
  `data-id`); J37 needed a finer stamp on the server (`fsio.utc_now_fine` for shots and their Flow nodes — three made in one second tied)
  and one helper for the storyboard and Clay's rail (`board.madeOrder`).
- **Seen in JF4 — not a fault (JF6):** Properties' first section heading (World's THE SET) seemed half under the tab row; the screenshot had
  the pane scrolled to its foot, and scrolled content passes under the tabs as it should. Section heads now stick flush inside Properties.
- **J37** per RQ1: if unwired shots should keep the order they were made in, trace and fix the ordering; otherwise record the rule in the ?.
- **Tests:** Vitest for J37's order if changed; e2e (alone) for the Flow's fit; screenshots at 1600×1000 and 1366×768 sent to the author.

## 3. Order and why

**JF1 first** because it is the only thing that can delete the author's work, and it is small. **JF2 next** because rule 10 is the author's
hardware rule (a GPU was RMA'd). **JF3** fixes wrong pictures — costly to notice, since they cost a GPU run — and is the only wave that needs
the rig. **JF4** is the newest code (K9) and one design fix. **JF5** can move earlier if the author wants the UI first: it touches no code the
other waves touch. **JF6 last** because it waits on answers.

## 4. Tests and rig

- Offline: `orchestrator/.venv/Scripts/python.exe -m pytest orchestrator -q` after every server change (1055+ at K8e).
- Frontend: `npm run build`, `npm run lint`, `npm test` (Vitest 894 at K9f), run from the PowerShell tool.
- e2e: `npm run build:e2e; npm run test:e2e` **alone**, with 1420 free (118/118 at K9f).
- Audits: `agents_check.py`, `settings_audit.py`, `exposure_audit.py`, `model_literals_check.py`.
- Rig: JF3 only, one GPU job at a time.

## 5. What is not in the plan

The Help's design (D116) beyond RQ5; new tokens beyond J27's two; a type scale overhaul beyond RQ4's floor; the older suites' raw hex in
`color-mix()` (it follows the tokens it mixes); K10 and K11 (optional, the author's call in proto03 07).
