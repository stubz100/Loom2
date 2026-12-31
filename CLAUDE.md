# loom2 — notes for coding agents

Verified at e7121de0 on 2026-12-27.

loom2 is a local AI image and video studio for storyboard pre-production, running on one Windows machine with an AMD RX 9070 XT
(16 GB, ROCm). It has a Tauri 2 shell, a React/TS frontend, a Python orchestrator (FastAPI) and a pinned ComfyUI used headless as
the engine. The author works mouse-first and is EU-based.

## Where the truth lives

- **What is true now:** `.docs/current/00-README.md` (six short pages: what loom2 does, how it is built, the models, the decisions in force,
  what is open). A change that makes a page wrong updates that page in the same commit.
- **Decisions:** `.docs/proto01/13-decision-log-and-open-questions.md`; a change in direction is a new D-number there, recorded *before* the work.
- **Journal:** `.docs/proto01/90-journal.md`, append-only, real timestamps (`date '+%Y-%m-%d %H:%M'`). Measurements and rig runs go
  there; never rewrite old entries.
- **The plan:** `.docs/current/05-open.md`, in order. The older `.docs` folders are the studies behind it: never moved or rewritten;
  `.docs/current/00-README.md` says which still hold.
- **Subsystem notes:** `orchestrator/AGENTS.md`, `orchestrator/loom2/engine/AGENTS.md`, `frontend/src/frame/AGENTS.md`,
  `frontend/src/suites/edit/AGENTS.md`.

## Commands

| What | Command |
| --- | --- |
| Offline tests (1448, ≈ 6 min) | `orchestrator/.venv/Scripts/python.exe -m pytest orchestrator -q` |
| The same tests side by side | `orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py everyday` (the offline tests under a second, ≈ 30 s; says what it left out) · `… server` (all of them, ≈ 1 min) · `… browser` (every e2e scenario in four groups on the processor, ≈ 5 min; needs `npm run build:e2e` and 1420 free) · `… unit` (Vitest, an unhandled error fails it) · `… all` (server, unit, browser) · `… browser --shuffle 1 2 3` (random neighbours, before a release) · `… failures` (what failed before, and why). Each counts its tests and fails when one did not run. While working: `everyday`; before a commit: `all`, alone on the machine; the plain commands stay, and `npm run test:e2e` is the only run that draws on the graphics card (before a release) |
| Photoshop oracle (D40) | `python scripts/fetch_corpus.py` once, then `… -m pytest orchestrator -m corpus -s` (needs `--extra oracle`); floor in `bench/corpus/psd-tools.floor.json` |
| Frontend typecheck + build | `cd frontend; npm run build` (`tsc -b` + `vite build`) |
| Lint (frontend) | `cd frontend; npm run lint` (oxlint) |
| Frontend tests (D68) | `cd frontend; npm test` (Vitest, 1343 tests) · `npm run build:e2e; npm run test:e2e` (Playwright on Edge against the orchestrator + fake engine, 200 scenarios, ≈ 14 min; needs 1420 free — run it alone, it flakes under load) · `npm run perf` then `python scripts/perf_compare.py` |
| Token filter (rtk) | The project's .claude/settings.json hooks Bash through `rtk hook claude` (`git`, `ls`, `cat`, `grep`, `find`, `npm run build` … come back compacted; the PowerShell tool is untouched). Raw output: `rtk proxy <cmd>`; savings: `rtk gain`. `npm run lint` is excluded in `%APPDATA%\rtk\config.toml` (`rtk lint` reads ESLint JSON and hides oxlint's output) |
| Agent-doc path check | `orchestrator/.venv/Scripts/python.exe scripts/agents_check.py` |
| Settings audit (D60) | `orchestrator/.venv/Scripts/python.exe scripts/settings_audit.py` — every Settings field, recipe field and `/capabilities` parameter must reach the code that runs (allow-list with reasons) |
| Exposure audit (D197 G2) | `orchestrator/.venv/Scripts/python.exe scripts/exposure_audit.py [-v]` — every recipe field is shown in a run form, structural, allowed with a reason or owed to a proto02 wave (the owed list only shrinks) |
| Model specs (D65) | `orchestrator/loom2/models/specs/*.toml` hold every model's knowledge; `orchestrator/.venv/Scripts/python.exe scripts/model_literals_check.py` (CI) fails on a model id in code. Add a model: `orchestrator/loom2/engine/AGENTS.md` |
| API contract (D38) | `orchestrator/.venv/Scripts/python.exe scripts/export_openapi.py` then `cd frontend; npm run api:types` after any API change |
| Versions (D36) | `python scripts/bump_version.py --check` · `… patch\|minor\|major\|X.Y.Z` (rewrites every location from `VERSION`) |
| Whole app | `scripts/dev.ps1` (Vite + shell + orchestrator; the engine starts on the first job). It opens the new version; `-Today` opens today's, and so does `-Suite <name>` |
| Browser dev | `scripts/dev.ps1 -Browser` → `http://127.0.0.1:1420/?token=devtoken&port=8766` |
| Rig acceptance (GPU) | `scripts/m1_acceptance.py`, `m3_`, `m4_`, `m5_`, `m6_acceptance.py`, `m7_durability.py`, `lt_acceptance.py` (LoRA wave), `cn_acceptance.py --parts voice,animate,episode,extend,lipsync` (wave CN, D88), `cr_acceptance.py` (D89), `sm_acceptance.py` (sample models, D91); every later wave has its own (`st_`, `sy_`, `ca0_`–`ca5_`, `cs1_`, `cs3_`, `cw6_`, `cw7_`, `pf1_`, `ae5_`, `au_`, `ce1_`–`ce5_acceptance.py`); one GPU job at a time (rule 10) |
| Engine by hand | `scripts/engine-start.ps1` runs the orchestrator's own launch (`python -m loom2.engine.supervisor --argv`, V44) so a hand-started engine writes where the finishers read; `engine-stop.ps1` |
| Sidecar pins | `scripts/build_effectcraft.py --check`, `build_filmcraft.py --check`, `build_vsthost.py --check` (CI): the pin is well formed and matches the built CLI / host when it is present |
| Headed editor / player checks | `scripts/edit_headed_check.py render\|paint\|kit\|layers\|props\|transform\|smartsel\|heal\|masks\|aipanel\|adjscreen\|media\|aiclick\|keepalive\|tour\|cmpdiag\|grid\|brush\|selection\|psd\|animate\|perf\|pip\|adjback\|text` (visible Edge, needs Vite on 1420; `psd` needs `uv sync --project orchestrator --extra dev --extra oracle`) |
| CSP check of the production build | `scripts/csp_check.py` (headless Edge; incl. the smart-select Worker's WebAssembly) |
| Content-aware wheel (D62) | `python scripts/build_pcalgo.py --check` (CI); installed by `uv sync --project orchestrator --extra native`; rebuild only when the PhotoCraft pin moves: `python scripts/build_pcalgo.py` then `uv lock --project orchestrator`. Rig: `scripts/d62_remove_rig.py` |
| Smart-select WebAssembly (D59) | `python scripts/build_pcwasm.py --check` (CI); rebuild only when the PhotoCraft pin moves: `python scripts/build_pcwasm.py` (needs the PhotoCraft checkout beside this repository at the pin and `rustup target add wasm32-unknown-unknown`) |

CI (`.github/workflows/ci.yml`) runs the offline suite, the frontend build, lint, Vitest, the e2e, the CSP check and the API contract for
both variants (`full`, `open`) plus a `cargo check` of the shell on every push and pull request, and builds the two shell-only
installers (they need a checkout prepared by `scripts/setup.ps1` beside them, C22 / V46) for a tag's draft release.

## House rules

1. **16 GB first.** Every model path is measured on the rig before it is called done ("no milestone closes with rig owed"). fp8 streamed
   from RAM beats GGUF for large transformers on this card (D30); unneeded weights are deleted, not kept.
2. **ComfyUI is for inference only** (D2, D15): loom2 never uses ComfyUI's UI or queue. The engine is the pinned submodule `engine/comfyui`
   plus the custom nodes in `engine/nodes.lock`. Adding a custom node is a decision, not a convenience.
3. **Mouse-first (D32).** Every action is a command in `frontend/src/frame/commands.ts` with at least one mouse placement (button, toolbar or
   right-click menu). Keys are accelerators shown in tooltips. No key-only or gesture-only features.
4. **Files are truth, indexes are rebuildable.** Write through `orchestrator/loom2/fsio.py` (temp → fsync → replace), with a `schema_version` on
   every record and lineage stamped at write time.
5. **Display == reality (T8).** Defaults the UI shows must be exactly what the worker runs; parameters come from `/capabilities`.
6. **No native dialogs.** `window.confirm` / `window.prompt` crash in WebView2; use `askConfirm` / `askText` from `frontend/src/store/session.ts`.
7. **Licences are read against EU terms (D17).** Variants (D26): `open` = Apache/MIT weights only. Hunyuan3D is excluded (its licence
   excludes the EU).
8. **Small drafts by default (D18):** 16:9 project format, Draft tier first, FHD optional.
9. **Commits** follow the existing style: one long summary line naming the journal entry, what changed, test counts and rig results; then
   the attribution trailer. Commit only what belongs to the change.
10. **One job on the GPU at a time (D97).** The author's hardware rule: never run two GPU workloads side by side (generations, renders,
    training, spikes, rig checks, headed WebGPU checks). They take turns through the queue; exceptions are a decision.
11. **Help hides behind a ? (D116).** Explanatory text is never a block on the screen: it goes in a small question mark's hover
    (`frontend/src/frame/Help.tsx`) or a control's tooltip. Status lines stay short — a count, a state, an empty state in a few words.
12. **A failed test gets a cause (D280).** *Passes alone* is not one: read what `.tests/failures` kept, note the cause (`tests_fast.py failures --test … --cause …`),
    or write it down as open. No automatic retries. A browser scenario brings its own picture (`freePicture`), never the shared project's newest.

## Layout

```
.docs/current/      the current documentation
.docs/proto01/      the first specification, decision log 13, journal 90
bench/              frozen benchmark prompts and tasks (t2i / inpaint / i2v)
engine/             comfyui (submodule, v0.39.0), nodes.lock, patches/, extra_model_paths.yaml, constraints.txt, spikes/
orchestrator/       Python package loom2 (uv, Python 3.13) + tests/
frontend/           Vite 8 + React 19 + TS 6 app; src-tauri/ is the Tauri 2 shell
scripts/            setup, engine control, weights, acceptance runs, browser checks, pin review
```
