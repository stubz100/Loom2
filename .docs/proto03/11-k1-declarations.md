<!-- markdownlint-disable MD013 -->
# 11 · K1: one declaration per parameter

Written 2026-11-29 at `b7e5220`, after K0's GO. **K1a and K1b done the same day** (journal 2026-11-29 19:45): the declaration layer, the route,
the audit's ratchet (4 of 136 settings declared; ratchet 132), and the mesh form drawn from `ImageToMesh`'s declarations. **K1c done
2026-11-30** (journal 08:35): the settings records — the plate's run, a layer's performance and its take's seed, the matte, the set's run, the
turn test — declared in full and their forms drawn from them. **K1d done 2026-11-30** (journal 08:53): Post's pass request and the render settings declared, their forms drawn from them;
the voices need nothing (below). **K1e done 2026-11-30** (journal 09:20): the exposure audit's owed list is empty. **K1f-1 done 2026-11-30** (journal 09:36): Edit's recipes, the mirrors, the movie and enhance
words declared (73 of 132; ratchet 59). **K1f-2 done 2026-11-30** (journal 09:49): Make and Clay's still declared (112 of 132; ratchet 20).
**K1f-3 done 2026-11-30 — K1 closed**: the clip panel declared, every setting of every recipe declared (132 of 132), nothing owed, the
ratchet 0. **Next: K2** ([07](07-plan.md)). The wave of [07](07-plan.md): *every recipe field declared once (type, range, default, help,
which models); the run forms drawn from them; the exposure audit's owed list empty by construction.* It is the first half of 03 §9.

## 1. Where it stands

| Fact | Where |
| --- | --- |
| 20 recipe kinds, **168 setting fields** (the rest are structural: what a job acts on) | `be/recipes.py` (`AnyRecipe`) |
| of those, **12 carry help text**, **44 a range**, **19 a fixed set of choices** in the model itself | measured 2026-11-29 |
| the labels and the help live in the forms, written by hand per surface | e.g. `fe/suites/story/MeshRunForm.tsx`'s `FIELDS` |
| ranges and defaults are repeated by hand in `/capabilities` | e.g. `be/capabilities.py` `_mesh`: `faces_min`, `faces_max`, `resolutions`, `faces` — copies of `ImageToMesh`'s `Field`s |
| *None = the model's* fields (steps, cfg, shift …) are resolved for display by per-kind functions | `graphs.effective_params` (T2I), the I2V panel's own maths |
| a generic run form exists | `fe/frame/RunForm.tsx` (`RunField`: key, label, help, choice / number / text, options, range, fixed); used by 7 surfaces |
| the audit counts 120 shown, 78 structural, 32 allowed, **16 owed** | `scripts/exposure_audit.py` |

## 2. The declaration

A **parameter** is declared once, on the recipe's field in `recipes.py`:

```python
faces: int = Field(50000, ge=2000, le=700000, description="How many triangles the mesh is reduced to …",
                   json_schema_extra=p(label="faces", step=1000))
```

- **type, default, range, choices** come from the field itself (`int`, `Field(50000, ge=…, le=…)`, `Literal[1024, 1536]`). They are never
  repeated.
- **label, help, unit, step, choice hints, "more"** (behind the form's *more*, rule 11), **keyable** (a model can vary it in time, 03 §10;
  none yet) are the field's `description` and `json_schema_extra`.
- **structural** fields (what the job acts on: `asset_id`, `clip_id` …) and **allowed** fields (not the author's to set, with the reason)
  are declared in one place, `be/params.py`. The audit reads them from there instead of keeping its own lists.
- **None = the model's** (steps, cfg …): the declaration names a resolver per kind, which gives the value that runs for a model. The served
  default is that value, marked as the model's (T8: the screen shows what the worker runs).

`be/params.py` turns a recipe kind (and optionally a model) into a list of parameters shaped like `RunField`. It is served at
`GET /params/{kind}?model_id=`. The frontend's `paramFields()` maps them onto `RunForm`. A form then only says **which** parameters it
shows and in what order, never what they are.

## 3. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K1a** ✓ | `be/params.py`, the route, the API types; structural / allowed moved from the audit into it; the audit gains a ratchet: *setting fields without a label and help* (only shrinks) | tests; the audit green; the route answers for all 20 kinds |
| **K1b** ✓ | the pilot: `ImageToMesh` declared in full; `MeshRunForm` drawn from `/params`; `_mesh`'s copied ranges and defaults removed | the form shows the same rows, values and help as before (Vitest, a screenshot); `rs2.test.tsx` green |
| **K1c** ✓ | the other `RunForm` surfaces: the set's jobs (`SetRun`: the fit, the paint, the loop), the matte (`MatteSettings`), the turn test (`AnimTestSettings`), the plate's run (`PlateRun`), a layer's performance (`PerformSettings` + the take's seed) — settings records, declared like recipes (`params.settings_models`); a form hands in only run-time facts (a model's presets, a placeholder with a name, a note); `none_as` and `scale` for a value shown otherwise than stored | each surface's hand-written `FIELDS` gone |
| **K1d** ✓ | Post's passes — the pass request (`PassBody`: the tiles with their hints and each pass's own strength as what its choice *sets*, the scope, the mouth, the words, the seed, Repair's area, Face's person and picture), the render (`RenderSettings`, its lists and ticks kept, their labels, choices and help declared); voices (`TTS`): nothing to draw — the recipe's fields are the voice's and the line's (allowed with their reasons), the voice form makes a record, not a run | the passes' and the render's labels, hints, strengths and help no longer in the frontend |
| **K1e** ✓ | Edit's AI tab (`I2I`, `Inpaint`, `Upscale`, `Segment`, `Instruct`): its 12 owed fields declared and shown in the operations' Advanced folds through `DeclField` (steps blank as the model's, the encoder's device as fixed choices on a text field, the engine sizes in MP, Make's LoRA slots as a shared view); the 4 `Keypoints` fields allowed (a measurement) | the audit's owed list empty ✓ (0 owed; ratchet 116) |
| **K1f-1** ✓ | the rest of Edit's recipes (`I2I`, `Inpaint`, `Upscale`, `Segment`, `Instruct`), the mirrors by `same_as` (`LayerPass` ← the pass request, `MatteSequence` ← the matte, `ImageToSet` ← the set's run), the movie (`Render`), `EnhanceWords`; Edit's one-to-one rows drawn by `DeclField` (`plain`, toggles); T8 fault found by the e2e and fixed: the encoder's device is offered only where the encoder in use can move (a GGUF loads on the default device) | 73 of 132 declared; the ratchet 59 |
| **K1f-2** ✓ | Make (`T2I`, `Reangle`) and Clay's still (`StageShot`) declared — the fields shared with Refine by `same_as`; the forms keep their model-aware controls and take their labels and ? from the declarations (`DeclLabel`, `DeclHelp`); *None = the model's* is resolved by `/recipes/preview`'s effective parameters (D64), which these forms already show — no new route | their settings declared (112 of 132; ratchet 20) |
| **K1f-3** ✓ | the clip panel (`I2V`) declared, its ? texts (the split, Lightning, the camera) moved word for word, the low expert's Lightning `same_as` the high one's within the recipe; the panel's labels and ? from the declarations | every setting field declared ✓ (132 of 132); the ratchet at zero ✓ |

Each wave moves the help text that is in the form today into the declaration, word for word, unless it is wrong. Nothing the author sees
changes except where a form lacked a field (the owed list). Screenshots of each touched surface go to the author.
