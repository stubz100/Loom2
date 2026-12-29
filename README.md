# loom2

A local AI image and video studio for storyboard pre-production on a single Windows machine with an AMD
Radeon RX 9070 XT (16 GB). Characters, props and places are made from words and pictures, shots are blocked in 3D, turned into
clips, finished in layers and cut into an episode. Nothing leaves the machine. Successor to the author's "loom" / Loreweave Studio.

**Status (2026-12-27):** the whole road from an idea to a rendered movie works. What comes next is in
[`.docs/current/05-open.md`](.docs/current/05-open.md).

- **What is true now:** [`.docs/current/`](.docs/current/00-README.md) — what loom2 does, how it is built, the models, the decisions in force
- Every decision, numbered: [the decision log](.docs/proto01/13-decision-log-and-open-questions.md)
- What was built and measured, with times: [the journal](.docs/proto01/90-journal.md)
- Benchmarks that gate every milestone: [`bench/`](bench/README.md)

## Layout

```
.docs/current/   the current documentation; the other .docs folders hold the studies behind it
.docs/proto01/   the first specification, decision log (13), journal (90)
bench/           t2i JSON prompts, inpaint tasks + masks (frozen source), i2v tasks + frames
engine/
  comfyui/       pinned Comfy-Org/ComfyUI submodule (v0.39.0 since 2026-10-07) — model and inference management only
  nodes.lock     pinned custom nodes (ComfyUI-GGUF, LanPaint) + local patches in engine/patches/
  constraints.txt / extra_model_paths.yaml / spikes/ (E0–E8 drivers and contact-sheet tools)
orchestrator/    Python package `loom2` (uv, 3.13): workspace, roster, ComfyUI client + supervisor, recipe
                 compiler + contract checks, durable queue, catalogue, FastAPI + WebSocket; tests/
frontend/        Vite 8 + React 19 + TS app (frame, suites, store, api) and the Tauri 2 shell in src-tauri/
scripts/         engine-setup/start/stop · fetch_weights · prune_weights · make_object_info_fixture ·
                 m1/m3/m4/m5_acceptance · m4_compositor_diag · make_synthetic_assets · csp_check ·
                 m6_acceptance · e9_fps_conform (RIFE conform spike) · edit_headed_check (editor / Animate player in a visible Edge window) · dev.ps1
```

## Quickstart (Windows 11, ROCm 10.0, Python 3.13 via uv, Node 22, Rust 1.90)

```powershell
git clone --recurse-submodules https://github.com/stubz100/Loom2
cd Loom2
.\scripts\setup.ps1              # both venvs, frontend, engine checkout + ROCm torch, FaceSim weights (-SkipEngine without the GPU)
engine\.venv\Scripts\python.exe scripts\fetch_weights.py    # weights into F:\loom2-models (ComfyUI layout, sha256 ledger)
.\scripts\dev.ps1                # Vite + shell + orchestrator (engine starts on the first job); the new version, -Today for the other one
```

Tests: `orchestrator\.venv\Scripts\python.exe scripts\tests_fast.py everyday` (about 30 s); before a commit `… server` and `… browser`.
All of them, with what each needs, are in [`.docs/current/02-how-it-is-built.md`](.docs/current/02-how-it-is-built.md) and [`CLAUDE.md`](CLAUDE.md).

**Installers (CI).** The `loom2-full-*` / `loom2-open-*` bundles contain the shell only — no orchestrator venv, no engine.
On a machine other than the one that built them, prepare a checkout with `scripts/setup.ps1`; the shell finds it through
`LOOM2_REPO` when set, else the path it was built from, else the nearest ancestor of its own executable that holds
`orchestrator/.venv` (so installing the shell inside the checkout tree needs no variable). `LOOM2_ORCH_CMD` replaces the
whole orchestrator command.

Weights are never in git. Model roots are mounted through `engine/extra_model_paths.yaml` (ComfyUI layout);
the roster lives in `orchestrator/loom2/roster.py` (D1), fp8 first (D30).
