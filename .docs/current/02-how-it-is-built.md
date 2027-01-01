# 02 · How it is built

Checked against the code at `e7121de0`, 2026-12-27. Version 0.1.0.

## The processes

```
Tauri 2 shell (a window)
  └─ frontend: React 19 + TypeScript, Vite              frontend/
       │  HTTP + WebSocket on 127.0.0.1, a new token at every start
       └─ orchestrator: Python 3.13, FastAPI            orchestrator/loom2/
            ├─ engine: ComfyUI v0.39.0, no interface    engine/comfyui/   its own Python, started by the first job
            ├─ voices, trainer, lip-sync                voices/, trainers/, tools/lipsync/   each its own Python
            └─ EffectCraft, FilmCraft, the VST3 host    pinned command-line programs
```

- **The orchestrator uses no graphics card.** All model work happens in the engine or in a tool's own process.
- **ComfyUI is for running models only** (D2, D15). loom2 builds each graph, checks it against the engine's own list of nodes, and sends it.
- **One job on the graphics card at a time** (D97). The queue is the only door to it.
- **EffectCraft** is behind Post, **FilmCraft** behind Episode. Their checkouts beside this repository are separate projects;
  loom2 uses a pinned build of each.
- **Pictures never go through the shell's message channel** (D4): files over local HTTP.

## The orchestrator

| Part | What it owns |
| --- | --- |
| `routes/` | the HTTP routes, one file a subject |
| `queue.py`, `recipes.py`, `params.py` | the durable queue; what a job is; one declaration per setting (D210) |
| `engine/` | starting ComfyUI, building graphs, following a job, filing what it made |
| `models/specs/*.toml`, `roster.py` | everything known about each model; every weight file with its licence |
| `nodegraph/` | the Draft and Post graphs: nodes, wires, kept takes, what is out of date |
| `story.py`, `stages.py`, `place_sets.py`, `surface_paint.py` | entities, shots and lines; the 3D scenes; places' sets; painted faces |
| `body.py`, `shell_rig.py`, `motion.py` | skeletons, shells, animations |
| `model_joints.py`, `tools/model_views.py` | the joints read from a 3D body: loom2 draws it from many sides without the card, SDPose reads them in one job, a joint is where the sides agree (D316) |
| `finals.py`, `compositions.py`, `post_graph.py`, `frames_bench.py` | the layered shot, Post, Frames |
| `storyboard.py` | the new version's board: keyframes, their order, chapters and framing (D288) |
| `board_shots.py`, `board_ways.py`, `board_clay.py` | the new version's shots: keyframes with their moments, the ways to a clip as nodes of the shot's graph, and the shot's own clay, whose keys go along with the moments (D304). A step of a graph that is not finished waits by itself, and the rest can be made (`sound` in `nodegraph/compile.py`) |
| `cuts.py`, `multishot.py`, `voices.py`, `vsthost.py` | the cut, several shots in one pass, voices, sound effects |
| `documents.py`, `compose.py`, `heal.py`, `take_apart.py` | the image editor's files and exact compositing; a picture taken apart into layers (D306) |
| `catalogue.py`, `fsio.py` | the index of everything made; safe writing |

The full map is in [orchestrator/AGENTS.md](../../orchestrator/AGENTS.md).

## The interface

| Part | What it is |
| --- | --- |
| `frontend/src/ui2/` | the shell and the eight places |
| `frontend/src/studio/` | the new version's window and its rooms (D288); it shows the same working parts |
| `frontend/src/suites/` | the working parts the places show: the 3D scene (`stage`), the timeline and Post (`animate`), the image editor (`edit`), Story and Episode (`story`) |
| `frontend/src/frame/` | what every place shares: commands, menus, keys, drags, Properties, run forms, the queue |
| `frontend/src/api/` | types generated from the orchestrator, never written by hand (D38) |

**Clay's 3D scene has two engines** (`suites/stage/engine.ts`, D284): the view's, which the author turns and edits, and a hidden one (`headless.ts`) that draws every
still, guide, final, plate and animatic, so the view is never taken for a render. They share the loaded 3D models (`glbCache.ts`); the hidden one ends after a
minute without work.

Some old names live on in the code: the `generate` suite is World's *Make*, `stage` is Clay's *Scene*, `shots` is Story, `final` is Post,
`catalogue` is the Bin.

Four rules shape it:

1. **Every action is a command with a place to click** (D32). A test fails on one that has only a key.
2. **Every setting comes from one declaration on the server** and shows in a run form or a rack (D210, D233, D269). An audit fails on a
   setting nobody can reach.
3. **What the interface shows is what runs.** Model names, limits and defaults come from the server.
4. **Explanations sit behind a ?** (D116), and nothing uses the browser's own dialogs.

## On disk

The author's folders: projects in `F:/loom2-projects`, models in `F:/loom2-models`, the app's own state in `.loom2_state` in the repository.

A project is a folder. Its files are the truth; the index `catalogue.sqlite` can be rebuilt from them.

| In a project | Holds |
| --- | --- |
| `project.json`, `bins.json` | the project's facts; the Bin's homes |
| `assets/`, `thumbs/` | every picture, clip, sound and model, each with a record of how it was made |
| `story/` | entities, shots, lines, the flow |
| `board.json`, `keyframes/` | the new version's storyboard: the order, chapters and sizes; a file for each keyframe (D288) |
| `stages/` | the 3D scenes and poses |
| `clips/`, `finals/`, `timelines/` | clips, layered shots and Post, cuts |
| `documents/`, `masks/`, `groups/` | the editor's layered files, masks, albums |
| `jobs/` | the queue |

Everything is written to a temporary file first and then swapped in, so a crash leaves the old or the new version, never half of one. After a
crash the queue comes back paused.

## Running it

| | |
| --- | --- |
| Set up | `scripts/setup.ps1` (add `-SkipEngine` on a machine without the graphics card) |
| Start | `scripts/dev.ps1`, or `scripts/dev.ps1 -Browser` for a browser window. Both open the new version; `-Today` opens today's |
| Fetch models | ☰ › Models & engine, or `scripts/fetch_weights.py` |

The installers hold only the window; the rest comes from a prepared checkout (D144).

## Tests

| When | Command (Python is `orchestrator/.venv/Scripts/python.exe`) | Time |
| --- | --- | --- |
| while working | `scripts/tests_fast.py everyday` | about 30 s |
| before a commit | `scripts/tests_fast.py server` (1579 tests) | about 1 min |
| before a commit | `npm run build:e2e`, then `scripts/tests_fast.py browser` (222 scenarios, the whole app against a stand-in engine) | about 5 min |
| before a commit | `scripts/tests_fast.py unit` (1536 tests); `npm run lint`, `npm run build`, in `frontend/` | under a minute |
| before a release | `npm run test:e2e`: the same scenarios one after another, on the graphics card | about 14 min |

None of these runs a model. A model path is done only after a **rig run** on the real card, written in the journal. Rig runs use a copy of a
project, one job at a time, and stop at the first fault. The checks on settings, model names, versions and the agents' notes are listed in
[CLAUDE.md](../../CLAUDE.md); GitHub runs them on every push.
