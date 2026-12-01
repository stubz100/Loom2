# orchestrator — notes for coding agents

Verified at e66a779 on 2026-10-27. Specs: `.docs/proto01/06-architecture.md` (processes, storage, data model, API, flows).

Python 3.13 package `loom2`, managed by uv (`orchestrator/pyproject.toml`, `orchestrator/uv.lock`). Torch-free: the GPU lives in the
engine process (`engine/`). Run as `python -m loom2.main --port N [--state DIR] [--project DIR]`; it prints a `LOOM2_READY {json}`
line that the Tauri shell (`frontend/src-tauri/src/lib.rs`) parses for the port and the per-launch token.

## Module map (`orchestrator/loom2/`)

| Module | Owns |
| --- | --- |
| `api.py` | `create_app()`: lifespan, CORS, the token gate, error → status mapping, includes `routes.ROUTERS` (D37) |
| `services.py` | `Services`: app state, event hub, roster, engine supervisor and the open project's stores; `require_project/groups/documents` |
| `routes/` | one `APIRouter` per domain, included in this order (`routes/__init__.py ROUTERS`): `meta`, `settings`, `projects`, `assets`, `groups`, `documents`, `clips`, `timelines`, `stages`, `finals`, `ideas`, `story`, `motion`, `jobs`, `models`, `engine`, `blobs`, `retouch`, `preset_icons`, `audio`, `events_ws`; request models live with their routes; `deps.py` gives handlers `svc: Svc` |
| `capabilities.py` / `build_info.py` | the `/capabilities` document (07 §3d) and the `/version` facts (D36) |
| `schemas.py` | response models (D38): `Out` (strict, every field present) and `Open` (composite dicts: extra fields pass, defaulted fields optional); the WebSocket event frames (`EVENT_FRAMES`) |
| `queue.py` | `JobQueue` / `JobRecord`: durable queue (written off the loop: `persist()` → one writer, `await flush()`), admission (`check()` is what `submit` would refuse — the models, the mentions, the disk guard — so a batch leaves no job behind, V3; VRAM), `job_live`, the origin hook on every terminal transition that is not *done* (`_origin_stopped`: a record waiting on the job lets go, V21; the job's temp folders go, V37), `_outputs_after_success` (the `/history` read, a few times, V18), warm-group scheduling, the run loop `_run_one` (plan → finalize → submit → follow → finish → `_complete`, D64) |
| `engine/` | ComfyUI client, supervisor, recipe → graph builders, contract checks; the job pipeline (`pipeline.py`, `follow.py`, `finishers.py`, D64) — see `orchestrator/loom2/engine/AGENTS.md` |
| `recipes.py` | pydantic recipes `T2I`, `I2I`, `Inpaint`, `Upscale`, `Segment`, `I2V` (discriminated on `kind`), sampler enums, `warm_group` |
| `roster.py` | `ROSTER` (every weight file: repo, folder, licence, variants, retired), scan / resolve / sha256 ledger |
| `catalogue.py` | `AssetRecord` sidecar manifests + the SQLite index (`catalogue.sqlite`, FTS5), ingest, thumbnails, lineage, trash, rebuild |
| `groups.py` | D34 album: one JSON per group under `groups/`, one placement per item, revision → 409 |
| `mentions.py` | D73: `@`mentions → references (cover first, then page order by position; mentions take turns within the model's remaining `refs_max`), stamped `{group_id, name, revision, asset_ids}`; run by `JobQueue.resolve_mentions` before `plan()` in submit and preview; D93: then each mention's images sit together (subject order) and the set's images left out are stamped as `skipped` — `graphs.subject_bindings` / `serialize_prompt` bind a linked subject to its range per family (`inputs.bind_refs`); D93 (B4): a linked subject's description is composed here from the mention's version's sheet (`story.compose_sheet` — appearance, outfit, bound colours, marks) and the card's `Mention.shot`, stamped as `composed` (a stamped recipe is never composed again); D93 (C6): a place linked to the scene (`Mention.scene`) composes `prompt_json.scene`, a prop held by a card (`Mention.held_by`) its `holding` (a place or a prop wears no outfit); (C8) `resolve_figures` gives a StageShot's bound figures (`Mention.figure`, left to right) their references within the method's room — the queue runs it for preview and submit |
| `documents.py` / `compose.py` / `edit_ai.py` | layered documents (ORA), the exact numpy compositor, AI region maths |
| `maskops.py` / `matting.py` | bounded exact EDT, round expand / contract (D44); Refine Edge — guided filter, smart radius, post steps (D45) |
| `clips.py` | clip masters (PNG sequence) + GOP-6 proxies |
| `workspace.py` / `config.py` | project tree, `ProjectFormat`; app state `app.json`, `Settings`, the token |
| `preset_icons.py` | D90 (02 §6.3): the preset swatch pack in app state (`<state>/preset_icons/`, index + `<key>.webp`, key = sha1(field + "
" + value)[:16]); `routes/preset_icons.py` makes one staged t2i per item on the sample model — D91: `Settings.samples.model_id` when it names a spec with `recipes.sample` this variant offers (`registry.sample_model`), else the spec with `default_for = ["swatch"]` — at its `geometry.sample_px.swatch`; `/capabilities.sample_models` lists the choices (the default first); `AssetFinisher` stores the result on `origin.surface == "swatch"` |
| `library.py` | D92: the project's World library (`story/library.json`: entries `{id, field, name, text}`, revision → 409; seeded on the first read from `library_seed.json` — the one built-in vocabulary, the frontend's glyph test reads it — and the app-wide `snippets.json`, once) and Generate's saved panels (`generate/presets.json` as a record with `thumb_asset_id`, set by the finisher for a job whose origin payload names `saved_panel`) |
| `usedby.py` | D92 §4.2: what uses an album group (a Cast version's references / candidates, a style, a Flow board, a Stage page, a library entry) — computed from the records on request (`GET /groups/used-by`, `deep` adds the groups inside), nothing stored |
| `relief.py` / `set_things.py` | SC3 (D120): what a MoGe relief GLB says (the lens, the floor, the depth) and its vertex / UV reader; D123 (SC3c): a picture set's things — its own document (SAM 3 finds a thing there: `/stages/{id}/sets/{set}/things/find`), the kept masks, *Make*: the Fill under them (`set_clean` → `clean_plate`), then from its finisher the relief's rebuild (`set_rebuild`) and a Pixal3D model per cut-out (`set_thing_model` → `model_landed` → `stand`: E30's footprint on the relief it was picked on, `carried` to the set's relief now by its pixel (projected with the old lens, cast with the new onto the new floor — SC3f), each thing's `placed` transform kept and `restand_things` standing again after a rebuild every prop not moved by hand; `model_bounds` from the vertices through the GLB's node transforms); SC3d: `floor_fit` (a seeded RANSAC over near-level planes, then least squares in a narrowed band — the one floor the levelling and the footprints share), `levelling` / `level_of_glb` (the set turned — about z, then x: `turn` is three's Euler XYZ — and raised so that floor is the stage floor, the picture camera pitched and rolled to match, `camera_roll`; D124: `shadows_of`; the store applies it in `add_image_set` / `replace_image_set` when given the relief), `to_stage`; SC3e: `subject_distance` / `frame_of_glb` (the picture camera's target where Stage's depth pass holds the picture's depths); a final on such a stage has a `picture` plate (`finals.picture_plate`), rendered by the client |
| `events.py` | `EventHub`: WebSocket fan-out with seq numbers, a 200-frame history replayed to a reconnecting client from the seq it names (`replay`; V65: a gap → the client reloads), binary previews |
| `main.py` / `parent.py` | the entry point: `ReadyServer` prints `LOOM2_READY` once uvicorn has run the lifespan *and* bound the socket (V53); `--parent-pid` ends the process when that parent is gone (`process_alive`, `watch_parent`, V54 — the e2e runner has no job object) |
| `origin.py` | D66: `JobOrigin {suite, surface, ref, payload}` — where a job came from, echoed on the job, its events and the assets it makes; the finishers route results back by it |
| `stages.py` / `set_fit.py` / `place_sets.py` / `sizes.py` / `body.py` / `motion.py` | the 3D blocking documents `stages/<id>.json` (objects, cameras, keyframes, passes; `StaleStage` → 409; the pose library `stages/poses.json` with its revision, V28); CW6: a place's set fitted to its picture (MoGe-2 → `set_fit`), baked, filled face by face (`place_sets`: `prepare_fill` → `start_fill` on the loop, `fill_landed`, `NothingToFill` says why; the mask's cosine per face and set kind, `unseen_cos` — a facade's 0.7 (D170), the ground's 0.35 outside a room (D172) — is twinned by `frontend/src/suites/stage/setBake.ts` `unseenCos` and `placeSet.ts` `isGround`, change both; D173: a face's crowd — `queue_crowd` (a Klein refine on a document, `set_crowd_start`) → `crowd_start_landed` → `queue_crowd_loop` (the default I2V spec, first = last frame, `set_crowd`) → the video finisher's `lock_loop` (`loom2/engine/tone.py`) → `crowd_landed`; `VERTICAL_PARTS` is twinned by `placeSet.ts` `VERTICAL_PARTS` and `storyCommands.ts`, and the client plays the clip in `stage/crowd.ts` + the engine; D174 (experimental): a face's walkers ride the same chain by `layer` (`_put_layer`, `_current`) — the start painted into `walker_places` by a Fill, then the loop, `queue_walkers_matte` (`MatteSequence.clip_id`, "person:20"), `walkers_matte_landed` (`walker_masks`, `edge_fade`, the clip and its mask packed side by side)); CW4: a prop's height from its words; CA0: a character's body on its Cast version and the bound figure; CA1: the motion library's files |
| `story.py` / `ideas.py` / `shot_recipe.py` / `shot_graph.py` | Story (17, D85): the world, profiles with versions (`StoryStore`, `StaleProfile` → 409; CW6 `set_place_set` / `set_baked_faces` / `update_face`), shots with takes, the Flow, the Episode; `cast_uses` (Cast's readiness); CW1–CW2: ideas on their own album pages (`IdeaStore`, the clay steps `start_step` / `start_next`); RC0 / RC1: a shot version's recipe as a plan with its history and as a graph built on request |
| `loras.py` / `trainer.py` / `voices.py` / `lipsync.py` / `heads.py` | LT1 / LT2: the LoRA slots, `publish` (the project's trained LoRAs onto the roster — after every scan, `Services.publish_trained`, V2) and the `train_lora` job (ai-toolkit in `trainers/.venv`); CN2: voices (Kokoro / cloning in `voices/.venv`); AE4c / AE4d: the head as its own layer and the lip-sync tool (LatentSync in `tools/lipsync/.venv`, `full` only) |
| `finals.py` / `final_assembly.py` / `compositions.py` / `effectcraft.py` | D111 (PS5): the final shot — `finals/<id>/final.json` with one layer per entity, its passes, takes, keyframes (`FinalStore`, under one lock, `add_job` appends to a layer's jobs as they are now, V34); PS5e: the assembly on the CPU (`mix_audio`, `conform_24` under a watchdog, V35); AE1 (D114): the composition, an EffectCraft project beside the final (`CompositionStore`), and the EffectCraft session (`effectcraft-cli mcp`; `release` lets go of a project before its folder goes, V43); D163: a character layer performed in its own window (`layer.window`, `figure_windows`, `draw_pose` — passes.ts `drawPose`'s twin, keep them alike; D166: `head_facing` / `drawn_points`, the twins of `headFacing` / `drawnPoints`, read a head by its ears before its eyes), its take and matte under `<layer>/window/` until the matte finisher pastes them back into `frames/` and `matte/`, which everything else reads |
| `owed.py` | D164 (E45): what a final still owes, with its costs — the plate, the performances, each character layer's face work (the face pass for a head in `FACE_BAND`, facing the camera and inside the frame; lip-sync when its character speaks in the shot); `face_recipe` is the face pass's first step for the route and the follow-up alike; `follow_up` runs from the matte finisher (`then_owed`), after its one retry by the other matte model; a re-take retires the takes (`stale`) |
| `boxes.py` | D165: a character layer's window and head box as keyframed boxes (`window_keys` / `head_keys` on the layer: None automatic, [] removed by hand) — the automatic track simplified into keys, the keys interpolated back (the client's twin is `frontend/src/suites/animate/boxKeys.ts`, keep them alike), the misses, the signatures a performance (`window_sig`) and a face take (`head_sig`) are stamped with; everything that performs or crops reads `layer_windows` / `layer_heads`, never the trackers directly |
| `timelines.py` / `cuts.py` / `filmcraft.py` / `vsthost.py` | P17 / D83: the single-lane sequence documents; CE1–CE5 (D126): the cut as a FilmCraft project (`Cuts`: the tracks, edits, prints, the mix by revision and loudness `mix_name`, captions, exports through `_export` — a timeout is a `CutError`, V40) and the FilmCraft session; D127 (AU3): loom2's own VST3 host as a sidecar (`VstHost.render` refuses a gain that is not a number, V56) |
| `enhance.py` | D201: Enhance words — the `enhance_words` job (LTX's prompt enhancer, Gemma-4 E2B, the words rewritten from the start picture, `result.text`) on its own short-lived ComfyUI on the plain eager path (`EnhancerEngine`: loom2's launch on port + 1 with `--disable-dynamic-vram --disable-comfy-compiler --disable-cuda-graphs --disable-async-offload --highvram`, its own folders, refused if DynamicVRAM comes up); never inside loom2's engine (its per-token DynamicVRAM cast faulted the GPU, journal 2026-11-17 15:39) — the queue stops that engine (`plan().gpu`); a fault, a death or a hang raises `GpuFault` and halts the queue |
| `mcp_session.py` | the sidecar sessions' base (`McpSession`: one `<engine>-cli mcp` process, JSON-RPC over stdio, a lock, the project it holds reopened after a restart); an EOF under a request marks the error `ended`, and `call` / `tool` with `replay` send an idempotent request once more after the restart (V97) |
| `poisson.py` / `tone.py` | Edit's AI paste-back: gradient-domain blending (D47) and Reinhard colour matching (D48) |
| `fsio.py` | `atomic_write_json/bytes/text`, `atomic_copy/move`, `replace` / `unlink` (with retries, D42), `read_json`, `new_id` |
| `tools/` | `facesim.py` (advisory identity), `fetch.py` (weights), `pngmeta.py` (import metadata), `outline.py` (a mask's outline as a polygon, D116), `upright.py` (a model's turn from its reference view undone, D109) |
| `models/` | D65: `spec.py` (`ModelSpec`, what loom2 knows about a model, as data) and `registry.py` (the specs loaded from `specs/*.toml`, validated against the roster; `default_model`, `image_specs`, `video_specs`, `offered`) |
| `native.py`, `heal.py` | D62: the optional PhotoCraft extension (content-aware fill, PatchMatch) and Spot Healing on top of it |
| `params.py` | K1 (D210): one declaration per parameter — `declare(kind)` for a recipe kind or a settings record (`settings_models`), `p(...)`, `STRUCTURAL` / `ALLOW`, `/capabilities.params` (rule 9) |
| `nodegraph/` | K0 / K2 (D210, D211; proto03 12): the node graph — `model.py` (the record: nodes with typed wires and kept takes, a `group` holding a graph), `kinds.py` (the capabilities: a GPU kind makes one recipe of today's kinds, `dry` / `placeholders` for the plan's costs), `compile.py` (`flatten` — a group's nodes as `group/inner`, sharing their takes —, `validate`, fingerprints, `plan` with costs), `run.py` (the runner: kept or made, one job at a time, stop between nodes), `store.py` (`graphs/<id>.json`, revision → 409), `backend.py` (the in-process backend: a job on the project's queue awaited on the loop from the runner's thread); routes in `routes/graphs.py` (a run is a background task; `graph.updated` events, typed as `GraphUpdatedEvent`); K3b: a shot version names its draft (`ShotVersion.draft_graph_id`, `POST /story/shots/{sid}/versions/{vid}/draft`), Clay's Draft reads it (`frontend/src/ui2/clay/DraftView.tsx`); K3c: `edit.py` (`pack`: a selection into a group, `POST /graphs/{gid}/pack`), `Node.picked` (a held take) and `Node.at` (the editor's place); every other edit is the client's whole-graph PUT; K3d: `starters.py` (a version's draft from One pass / From a still, filled from its recorded runs, else the stage's renders, else its kept forms — the draft route's `starter`); K3e: `animate_figure` (a performance's chained batches in one node — `NodeKind.perform`, the plan sums `recipe`'s list) and the Layered starter from the version's final; K3e-2: `matte_performance`, `depth_difference`, `mask_union`, `shade`, `over`'s grow/edge/contact — the starter composes the assembly's shot (equal pixels); K4: `graph_output` (another graph read, no copy), `Graph.output`, the Post graph (`post_graph_id`), `video_pass` (Post's passes over frames: `layer_pass` with `frames` / `into`; Face through `pipeline.FramesPlace`); K4d: `chain.py` (the Post graph's chain, bottom first) → `Final.from_graph` + `step` layers (`frames_from`, never copied), `CompositionStore.regraph` (layers re-pointed by node id, edits kept), `POST /story/shots/{sid}/versions/{vid}/post/compose`; K4e: `post_graph.py` (*Make it a graph*: a pre-K4 final converted in place — its steps nodes holding their frames, `Final.draft_kept`, `POST /finals/{fid}/graph`; the compose route's `rebase`); K5b: `Stage.sketch` (layers, keys, strokes — `stages.py`; drawn in `frontend/src/suites/stage/sketch.ts` + the engine) |

## Native extension (D62)

`loom2/native.py` wraps the optional `loom2_pcalgo` wheel (PhotoCraft's content-aware fill and PatchMatch, committed in `vendor/`, pinned and
checksummed; `uv sync --extra native`). Everything that uses it — Quick Remove (`Inpaint.mode == "quick_remove"`, run on the CPU in
`queue._run_quick_remove` without starting the engine), the Remove pre-fill (`Inpaint.prefill`), Spot Healing (`heal.py`, `POST /heal`) —
must answer cleanly when it is absent; `/capabilities.content_aware.available` tells the UI.

## Rules

1. **Files are truth.** Asset sidecars, `groups/*.json`, documents, `jobs/queue.json` and `project.json` are authoritative; `catalogue.sqlite`
   is an index that `Catalogue.rebuild()` regenerates. Every write goes through `fsio` (temp → fsync → replace); every record has a
   `schema_version`; a corrupt state file is quarantined, not trusted (`catalogue.sqlite`, `queue.json`, the preset icons' index, `app.json`
   since V5, a group file that is not JSON since V6 — moved aside as `<name>.corrupt-<stamp>`; a *transient* read failure of a group file
   stops the load instead of restructuring the album).
2. **Durability.** After an unclean shutdown the queue loads paused with running jobs re-queued (`retry_count += 1`); non-resumable jobs
   fail. Never mark a job done before its outputs are moved into the project and the manifest is written.
3. **Async discipline (D37).** FastAPI handlers run on the event loop; SQLite and file work belongs in `await asyncio.to_thread(...)`.
   The catalogue (one connection behind an `RLock`, `check_same_thread=False`), the group store, `StoryStore` and `FinalStore` (V34: every
   read-modify-write of a final under one lock, `add_job` appends a job as the layer is now) lock themselves; **`JobQueue` is not
   thread-safe** — call it on the loop (a finisher's chain submits on the loop and stages the job until its record names it, V22);
   `DocumentStore` has no lock — only its `get` / `save` / `flatten` and pure encodes go to threads.
4. **Routes:** a new endpoint goes into the domain module under `routes/` (or a new module added to `routes.ROUTERS`). Register literal
   paths before parameterised ones (`/assets/counts` before `/assets/{asset_id}`); `tests/test_routes_d37.py` checks the order and the
   route table against `tests/fixtures/routes_d37.json` — update the snapshot in the same commit when you add or remove a route.
   **Every JSON route declares `response_model=`** (D38; `tests/test_contract_d38.py` enforces it) — a record model, or a model in
   `schemas.py`. A record returned in replies sets `json_schema_serialization_defaults_required=True`. After any API change run
   `scripts/export_openapi.py` and `npm run api:types` (in `frontend/`) and commit `openapi.json` + `schema.d.ts`; CI fails otherwise.
5. **Token (D67).** Every route but `/health` requires `X-Loom-Token` (`token_gate` in `api.py`); the token is per launch and never
   persisted. Media GETs (`MEDIA_PATH`) also accept the read-only `?k=` media key (`AppState.media_key`, `GET /session`); a new media
   route goes into `MEDIA_PATH` and the matrix in `tests/test_auth_d67.py`. The WebSocket authenticates with its first message. Tests get
   an authenticated `TestClient` by default (`conftest.py`); pass `headers={}` to test the gate.
6. **Lineage at write time.** Parents, `lineage_kind`, model, seed, prompt, `compiled_graph_hash` and the variant are stamped when an asset
   is ingested; nothing reconstructs them later.
7. **IDs** are prefixed (`ast_`, `job_`, `doc_`, `clp_`, `grp_`, `bat_`) via `fsio.new_id`.
8. **Pixels** never travel as base64 or through Tauri IPC: files over loopback HTTP with `Range` / `ETag`
   (`FileResponse.chunk_size` is set to 4 MiB in `api.py`; 64 KiB caps loopback at ~400 MiB/s — E2), raw RGBA for layers.
9. **One declaration per parameter (K1, D210).** A new recipe field — or a field of a settings record a run form keeps (`params.settings_models`),
   or a node kind's setting (`params.declare("node.<kind>")`, K3a) — is declared where it is defined: its type, default and range in the `Field`, its help in `description`, its label and the rest in
   `json_schema_extra=p("label", step=…, choices=…, more=…)` (`params.py`); a field that mirrors another says `p(same_as="kind.key")`. What a job
   acts on goes in `params.STRUCTURAL`, what is not the author's to set in `params.ALLOW` with the reason. `scripts/exposure_audit.py`
   fails on an undeclared setting (its ratchet is 0). The forms read the declarations from `/capabilities.params` (`frontend/src/frame/params.ts`,
   `DeclLabel.tsx`); a form never writes a field's label, help or range of its own.

## Tests (`orchestrator/tests/`)

- Run: `orchestrator/.venv/Scripts/python.exe -m pytest orchestrator -q`. `pyproject.toml` sets `asyncio_mode=auto`, `timeout=120` and
  `-m 'not rig'`, so GPU tests (`@pytest.mark.rig`) never run by default.
- Fixtures: `conftest.py` (`object_info` from `tests/fixtures/object_info.json`, a fake `models_tree`); `test_lifecycle.Rig` builds a
  real supervisor + queue against `tests/fake_comfy.py` (`FakeComfy` modes `success`, `silent` for the stall watchdog, `error`).
- Test files are named by milestone (`test_*_m2` … `test_durability_m7`), review register (`test_review_c.py`, `test_review_v.py` — the
  2026-10-27 register, one test per fixed finding, `_project(tmp_path)` opens a project once) or decision (`test_groups_d34.py`,
  `test_te_gguf.py`). A bug fix adds a regression test named after its register id. Route paths come from `app.url_path_for(name)`;
  D65's `model_literals_check.py` reads the tests too, so a test names made-up model ids.
- Rig scripts in `scripts/` (`m1_acceptance.py` …) drive a live orchestrator and engine; their results go to the journal.

## Footguns

- Starlette's `FileResponse.chunk_size` is a class attribute, not a constructor argument.
- `roster.scan()` walks two model roots; keep it off the event loop.
- A job's engine outputs land in `<state>/engine_out/loom2/<job_id>`; they are moved into the project or deleted when the job ends, and
  leftovers are reconciled when a project opens.
- The engine keeps answering HTTP with a dead GPU after a driver TDR; the stall watchdog (`engine.stall_timeout_s`) is what notices.
- `fsio.replace` retries with `time.sleep` (up to ~0.63 s) while antivirus or the indexer holds the target. `JobQueue.persist()` calls it
  on the event loop (the queue is loop-only), so a held `queue.json` stalls the loop that long; anything new that writes from an async
  handler goes through `asyncio.to_thread` (as `blob_put` does since review R8).
- `.gitattributes` wants LF for the source (`*.ps1` CRLF): a script that rewrites a file passes `newline="\n"` to `write_text`, or the
  working copy turns CRLF (2026-10-27). Never convert line endings across the tree.
- The engine's `free(unload_models=False, free_memory=True)` unloads every model on the pinned ComfyUI (`follow.free_cache`, V13): the
  next Klein job reloads them (≈ 9.5 s from the page cache, 47 s more from disk — the rig, 2026-10-27), so the cache is dropped only
  under `Settings.engine.free_after_jobs_gb` of free VRAM, or when a finisher insists (`free_force`, the refcontrol shot).
