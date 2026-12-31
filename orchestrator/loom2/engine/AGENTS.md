# orchestrator/loom2/engine — notes for coding agents

Verified at e66a779 on 2026-10-27. Specs: `.docs/proto01/06-architecture.md` §3 (ComfyUI as the engine), `.docs/proto01/04-model-strategy.md`
(model choices, measured timings), decisions D1, D2, D15, D16, D30, D31, D33 in `.docs/proto01/13-decision-log-and-open-questions.md`.

## Files

| File | Owns |
| --- | --- |
| `supervisor.py` | `EngineSupervisor`: starts `engine/comfyui/main.py` from `engine/.venv` (lazily on the first job), health via `/system_stats`, Job Object + `taskkill` backstop, adopts an engine already on the port (read-only: it cannot be restarted, V19), restart policy, logs under `<state>/logs/engine-*.log`. V45: the model mounts the engine gets are written from Settings (`models_root`, `mounted_model_trees`) into `<state>/extra_model_paths.yaml` at every launch, with the folder map of `engine/extra_model_paths.yaml` as the template. V44: `python -m loom2.engine.supervisor --argv [--state DIR]` prints the launch (argv, cwd, env) — `scripts/engine-start.ps1` runs exactly that, so a hand-started engine writes under `<state>/engine_out` where the finishers read. V15: `ensure_running` probes the engine before each job and restarts a process that lives but does not answer (counted in `restarts`); V20: a crashed engine's log handle is closed before the next opens, the `taskkill` backstop runs off the loop |
| `client.py` | `ComfyClient`: REST (`/prompt`, `/history`, `/interrupt`, `/free`, `/upload/image`, `/view`, `/object_info`) and the `/ws` event stream (binary preview frames) |
| `graphs.py` | the builders (they read `models/registry.py` specs — D65: no model constants or id comparisons here) `build_t2i`, `build_i2i`, `build_inpaint`, `build_instruct` (D151), `build_upscale` (ESRGAN or, by the spec's graph, SeedVR2's core nodes — D153), `build_i2v` (Wan 2.2 with the camera nodes when `I2V.camera` is set on a `recipes.camera` spec — D156; the finisher matches the clip's tone to the start image, `tone.py`; D193: MiniMax H3 on the core's `MiniMaxH3ImageToVideo`, the turbo LoRA by the preset, no negative, `VAEDecodeAudio` → `SaveAudio` beside the frames; D278: each later key a chained `MiniMaxH3AddGuide`, the end picture among them when there are keys), `build_segment`, `build_i2v`, `build_keypoints` (CA1b: SDPose on RT-DETR boxes, a text result), `build_reangle` (angles), `build_stage_shot` (a Stage camera's shot), `build_mesh` (image → 3D), `build_set_from_image` (CW6: MoGe-2), `build_matte_sequence`, `build_layer_pass` and `build_face_pass` (D111 / AE4: a final's layers); `compile_recipe` dispatches and runs the contract check — a kind with no builder is `NotImplementedError` (the queue fails the job; `preview_problems` answers `[]`, V14) |
| `image_families.py` | D89: the per-`graph` node shapes of T2I / I2I (CLIPLoader type, empty latent, FluxGuidance or not, shift node, T5 options, checkpoint loader) for the FLUX.2 family and the creative families (krea2, zimage, chroma, sd3; D91: lumina2 — a checkpoint with ModelSamplingAuraFlow, its system prompt the spec's `sampling.prompt_prefix` on the positive only) |
| `contract.py` | `resolve_names` (basename → engine enum value) and `check_graph` (unknown class, missing input, enum value, link type) against `/object_info` |
| `pipeline.py` | D64: `plan()` (pure: effective params, needs, weights, warm group, VRAM, ETA — `/recipes/preview` for every kind), `preview_problems()` (compile on placeholder inputs), `finalize()` (references, document region, i2v frames uploaded; compile + contract), `prepare_document` / `prepare_i2v` / `fit_reference`, `JobCancelled` |
| `finishers.py` | D64: `finisher_for(recipe)` → `AssetFinisher` · `DocumentFinisher` (paste-back, upscale; `add_result_layer`) · `SelectionFinisher` · `ClipFinisher` (+ the identity side task; D193: a sound file among the outputs becomes the clip's `sound.flac`, carried by the proxy) · `KeypointsFinisher` (CA1b: the people on the job's result; `body_fit` fits the Cast version's body; `follow.outputs(text=True)` only for this kind) · `MeshFinisher` · `SetFinisher` (CW6) · `MatteFinisher` · `LayerPassFinisher` (D111 / AE4: a final's layers, the batches chained — the record's reads and the stitch on a thread, the submits on the loop, V33); the landings of the Story chains (`ideas.start_next`, `place_sets.fill_next`); `run_cpu` (no engine: Quick Remove, the final's assembly, the composition and movie renders, `train_lora`, `tts`, lip-sync) — RIFE runs under `conform_24`'s watchdog (V35) |
| `follow.py` | D64: `EngineFollower` — the `/ws` event pump, `follow()` (progress, node times, history fallback, stall watchdog → engine restart + queue pause; the job's error says what the restart did, an adopted engine is never restarted), `outputs()`, `free_cache(force)` (V13: on the pinned ComfyUI `free(unload_models=False, free_memory=True)` unloads every model — the drop costs the next Klein job ≈ 9.5 s of 47 from the page cache (the rig, 2026-10-27) — so it happens only when the engine's free VRAM is under `engine.free_after_jobs_gb`, or when the finisher insists: `Finisher.free_force`, the refcontrol shot) |

Recipes are pydantic models in `orchestrator/loom2/recipes.py`; weights in `orchestrator/loom2/roster.py`.

## Rules

1. **Recipes carry roster ids, never paths.** The builder resolves ids through `Roster.require` / `Roster.resolve` to the
   `folder/filename` pair loader nodes take.
2. **Every graph is contract-checked** against the pinned engine's `/object_info` before submission; `compile_recipe` returns
   `Compiled.problems`, and the queue fails the job on any problem. Offline tests use `orchestrator/tests/fixtures/object_info.json`.
3. **Core nodes first.** The engine carries two custom nodes (`engine/nodes.lock`: ComfyUI-GGUF, LanPaint) and one patch
   (`engine/patches/`). Adding a custom node needs a decision in 13 (D33 kept segmentation core-only on purpose).
4. **Output naming:** `SaveImage` / video savers use `filename_prefix = loom2/<job_id>` so the queue finds and moves the outputs.
5. **Provenance:** `Compiled.graph_hash` (sha256 of the graph) goes into every manifest; `serialized_prompt` is the exact string the model saw.
6. **Display == reality:** whatever `/capabilities` and `/recipes/preview` show comes from the same specs the builders read (D65).

## Add a model (D65: specs are data)

1. **Roster entry** — the weight file, its ComfyUI folder, family, role, HF repo/file, **licence read against EU terms (D17)**, `variants`
   (`open` only for Apache/MIT, D26), `approx_gb`: in `orchestrator/loom2/roster.py`, or as a `weight = { … }` table inside the spec (the
   registry adds it to the roster at load). Fetch it into the models root (`scripts/fetch_weights.py`, sha256 into `roster.index.json`).
2. **Spec** — a `[[model]]` in `orchestrator/loom2/models/specs/<family>.toml` (or a file in a folder named by `LOOM2_MODEL_SPECS`):
   `graph` (the builder), roles (encoder + alternates, VAE, extras), sampling, recipes it runs (`t2i`, `i2i`, inpaint modes, `inpaint_hero`,
   `icm_default`, upscale factor, segment modes, i2v / flf / beats, `default_for`, D91 `sample` — a style-sample / swatch model, sized by `geometry.sample_px`), inputs, geometry (size multiple, tiers, video rules),
   estimates (VRAM, seconds), video presets. `registry.load()` validates it against the roster at import. Nothing else names the id:
   `scripts/model_literals_check.py` (CI) fails on a quoted roster id in the orchestrator's or the frontend's code.
3. **Builder** — only for a new `graph` (a new family's node layout). Builders read the spec; they never compare model ids. A new *image*
   family that only needs T2I / I2I is a row in `image_families.py` plus the `Graph` literal and `registry.IMAGE_GRAPHS` (D89); tiled
   refine, Stage and references stay on `registry.FLUX_GRAPHS` (`_flux2_loaders` refuses anything else); basis pictures and a fast LoRA are
   `registry.BASIS_GRAPHS` (D305), and a spec's `recipes.control` opens Inpaint, Outpaint and the clay as a hold.
4. **Fixture** — if the graph uses node classes the fixture lacks, capture `/object_info` from the running engine and rerun
   `scripts/make_object_info_fixture.py`.
5. **Tests** — `test_registry_d65.py::test_sweep_every_spec_compiles` compiles every spec × tier / mode / preset against the fixture with
   zero problems and checks the estimates grow with pixels and frames; add the variant to `scripts/pin_review.py` `recipes()` and rerun
   `test_graph_parity_d64.py --parity-update` only for an intended graph change.
6. **Frontend** — nothing: the panels list `caps.models` / `caps.i2v.models` / `caps.tools` by `order`, gate controls on `recipes` / `inputs`,
   and start from `caps.defaults` (variant-aware).
7. **Rig** — run the model through the app, record time and VRAM in the journal (then put the measured numbers into the spec's
   `estimates`). Delete weights that lose (D30).

## Bump the ComfyUI pin

1. `git -C engine/comfyui worktree add .loom2_state/comfy-<tag> <tag>` and start it on the CPU on port 8189 (see the docstring of
   `scripts/pin_review.py`).
2. `scripts/pin_review.py --url http://127.0.0.1:8189 --tag <tag>`: diffs node signatures for the classes loom2 uses and compiles every
   recipe variant; any new problem blocks the bump.
3. Move the submodule, recapture the fixture, re-check the custom nodes and patches in `engine/nodes.lock`, run a rig smoke, journal it,
   amend D15.

## Footguns

- A node that works for minutes without a progress event looks like a hung GPU to the 420 s watchdog. Name it in `pipeline.quiet_nodes` with the time it was
  measured at and what the job says meanwhile (D282: Pixal3D reads four pictures in one node, about 11 min). A spike run by hand has no watchdog: it will not show this.
- ComfyUI-GGUF rebuilds the tekken tokenizer for the Mistral encoder; core 0.38+ needed the special-token patch in
  `engine/patches/comfyui-gguf-pr479-tekken-special-tokens.patch`.
- DynamicVRAM streams a model's first job when the transformer and text encoder together exceed 16 GB (Klein 9B with the fp8 encoder:
  1157 s cold vs 279 s with the Q4_K_M GGUF encoder, D31). Measure cold and warm.
- The engine runs with `--reserve-vram` (`Settings.engine.reserve_vram_gb`, 1.5) so the editor's WebGPU canvas keeps headroom.
- **`--vram-headroom` is per model (D98, D100).** `Settings.engine.vram_headroom_gb` (5.0) applies unless a spec sets
  `engine.vram_headroom_gb` (none does since E30a lifted Wan Animate's exemption, 2026-10-18).
  - ComfyUI reads the value once, at launch, so the queue asks `ensure_running(model_headroom(recipe))` and the supervisor restarts the
    engine when the value changes. The job's log says so.
  - Judge a headroom by several runs per arm, alternating: Wan Animate is not deterministic at a fixed seed (PCK 0.6–1.0 across 14
    runs), so one or two runs prove nothing (E30a).
- SAM 3 box prompts read output 1 and need `editor_state {}` (review C32).
- Models without `recipes.i2i` (the distilled ones) reject I2I and tiled refine. A spec's Turbo LoRA (`sampling.turbo`) is optional in
  t2i (the recipe's `turbo`) but always chained in the Edit graphs (`_flux2_loaders`), and `recipe_weights` lists it accordingly.
- D89: `IMAGE_GRAPHS` (Generate and Refine) is wider than `FLUX_GRAPHS` (every Edit graph). The FLUX.2 graphs keep their node ids (`"1"`–`"11"`);
  the creative families add `"21"` (T5 options) and `"22"` (the shift node), and SD 3.5's one checkpoint is `"1"` with outputs 0 / 1 / 2.
  A real-CFG family encodes its negative even when it is empty (the Comfy templates'); guidance is `None` where there is no FluxGuidance.
- D305 (Qwen-Image-2.1, `qwen21`): its text node takes the basis pictures and its words call them `<image1>` (`name_pictures`), sides are multiples
  of 32 (`edit_ai.in_steps`), the VAE writes RGBA (`SplitImageWithAlpha`). Reading the pictures costs more than painting; `ref_read_seconds` is
  for one picture of 512 × 512, once for the same words. A picture that goes on from one made with the same seed burns: give each its own.
- D305: `refine_params` is the one place that says what a refine runs at (steps, guidance, negative, sampler, scheduler, fast LoRA), for every model.
- D193: a video spec's `geometry.frame_base` offsets the frame grid (H3: 17n + 5), `fps_fixed` overrides the panel's rate, `max_px` refuses a
  larger size (422), `estimates.work_exponent` bends the estimate; a weight whose roster entry has `confirm` (a Settings flag: H3's licence) is
  hidden from `/capabilities` and refused by the queue until the flag is set (`registry.unconfirmed`).
- D278: `recipes.beat_strength = false` says a model holds a picture in full (H3); `geometry.long_note` is what a clip longer than `frames` was
  measured to do. *Picture to clip*'s plan says both, with the size, frames and rate that run (`kinds.clip_told`), and a clip whose length would
  snap down past its last key takes the next length up (`kinds.clip_frames`).
- D278 (KY7): `recipes.references = 9` makes a spec a reference model (`registry.reference_specs()`): it is in no *Picture to clip* list, runs `I2V`
  with `references` and no `start_asset`, and compiles to `MiniMaxH3ReferenceToVideo` with the pictures whole (no crop). The words count them
  (`<Picture 1>` …); `kinds.reference_words` tells the named ones the words do not call. A clip is handed on at the rate and size it was made
  (`kinds._clip_made`), not as asked.
- A size or frame count off the grid is snapped **down** by default (D65 `size_policy`, D18): 950 × 540 runs at 944 × 528; `snap_up` or
  `error` (a 422 naming the field and the two values allowed) on request.
