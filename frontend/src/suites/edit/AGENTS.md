# frontend/src/suites/edit — notes for coding agents

Verified at e66a779 on 2026-10-27. Specs: `.docs/proto01/10-ui-suite-edit.md` (layout, tools, AI panel, acceptance),
`.docs/proto01/05-frontend-engine-evaluation.md` (why PixiJS v8). Decisions D3, D4, D5, D7, D22, D31 (compositing), D33, D39 (Photoshop compositing semantics), D40 (Photoshop oracle), D41 (PSD export), D43 (selection history), D44 (selection toolkit), D45 (Refine Edge), D46 (clipboard), D47–D49 (paste-back, match colour, colour to alpha), D50 / D51 (brush, smoothing), D52 (masks), D53 (partial uploads), D54 (mask mechanics from PhotoCraft), D55 (mouse-first kit), D56 (layers panel), D57 (properties, spline curves), D58 (free transform), D59 (Quick Selection, Magnetic Lasso), D62 (Spot Healing, Quick Remove).

## Files

| File | Owns |
| --- | --- |
| `EditorCanvas.tsx` | the PixiJS `Application`: WebGPU preferred, WebGL2 fallback, render on demand, render-texture passes, overlays, pointer input, drop target |
| `editorStore.ts` | document stack, tools, selection, history, persistence against `/documents/*` (stack revision, 409 merge; `mergeServerLayers` fetches aside and destroys what it fetched when another document is open by then, V96), AI runs and candidates, autosave (every two minutes, never while a gesture is under way — `interacting`, V95) |
| `tools.ts` / `labels.ts` / `parseNum.ts` / `planSize.ts` | leaf modules the frame may import without the editor (D69): the tool table, one spelling per name (review U6), what a `ValueField` accepts when typed, the engine size of an Edit AI job (the orchestrator's `edit_ai._engine_size`, checked by the unit suite) |
| `layerPixels.ts` | `LayerPixels`: a 2D canvas per raster layer or mask (the CPU truth), its Pixi texture, 256² tile snapshots for undo, raw RGBA transfer |
| `blendModes.ts` | 24 blend modes (W3C formula, Photoshop's Soft / Vivid Light, Hard Mix, Burn / Dodge edges) as `BlendModeFilter` subclasses (GLSL + WGSL) with alternate `-b` names; `w3c-opaque` for clip-run bases; `BLEND_GL` / `BLEND_WGSL` (`w3_blendBy`) for the adjustment filters |
| `adjustFilters.ts` | adjustment and filter layers previewed as per-layer filters |
| `straightAlpha.ts` | the merged picture read back from WebGL2: colours divided by their alpha |
| `brushEngine.ts` | D50 / D51: per-stroke coverage buffer recomposited from the undo snapshots (`LayerPixels.preStroke`), tip falloff, `PathWalker`, pulled-string `Smoother` |
| `maskMode.ts`, `MaskBar.tsx`, `QuickMaskIcon.tsx` | D294: what a mask in hand means (its first greys, the colour over the picture, the words), the bar on the picture that says it, and the quick mask's icon |
| `maskDerived.ts` | D52: a mask as it renders (feather = three-box Gaussian, then density), cached per mask canvas and re-derived around a stroke's damaged rect only |
| `widgets.tsx` | D55: `ValueField` (type, scrub, ▾ pop-up slider; one gesture = one `onStart` / `onCommit`), `BlendSelect` (wheel steps, hover previews through `blendPreview`), `LatchButton` |
| `curves.ts` | D57: PhotoCraft's natural-spline curve LUT (4096 entries, flat ends, clamped) — the same code as `compose.spline_lut`; the shader table and the Curves editor use it |
| `propsEditors.tsx` | D57: Properties sections, the histogram of the layers below, Levels / Curves / Colour balance editors |
| `smartselect/` | D59: `pcwasm.wasm` (PhotoCraft's quick select + magnetic lasso, committed with `pcwasm.pin.json`), `worker.ts` (the module in a Worker, C ABI), `client.ts` (requests, image cache by key), `source.ts` (active layer or composite), `magnetic.ts` (the lasso's fastening / closing rules) |
| `selectionOps.ts` | selection value (red × alpha), tile diffs for selection history, EDT, expand / contract / border / smooth / feather, combine by mode (D43, D44) |
| `transform.ts` | D58: PhotoCraft's free transform — `Homography` (rect → quad, inverse), `warpRaster` (nearest / bilinear / Catmull-Rom on premultiplied pixels, area prefilter below 50 %), `warpGray` (masks, the selection, flattened onto their default), split / composite for selection lifts, `hitTest` / `applyDrag` for the box |
| `textRaster.ts` / `textFonts.ts` / `fonts.css` | D154: a text layer's layout (`layoutText`, pure: a measure function in, lines out — wrapping, alignment, the pad) and its rasterisation (`rasterizeText`, canvas 2D at 1:1: outline then fill); the bundled OFL families (`BUNDLED_FONTS`, the @font-face rules), `fontString`, `psdFontName`, `ensureFont`. The store's `addTextLayer` / `setText` (a `start` / `move` / `end` gesture = one undo row with the old canvas in `swap`) / `endTextEdit` / `rasterizeTextLayer`; `EditSuite`'s `TextEditOverlay` (a textarea over the hidden layer), `TextToolOptions`, `TextSection`; `psdExport.psdTextData` |
| `aiPanelStore.ts` | AI panel UI state (op, mode, prompt, candidates, encoder `teId`) |
| `aiRecipes.ts` | D90: the AI tab's disabled reasons (`aiReason`), recipes (`aiRecipe`, `selectPlan`, `subjectPlan`) and models (`aiModels`) as pure functions — the tab and the `edit.ai.*` commands (`editCommands.ts aiCtx`) read the same ones, so a command is enabled exactly when its button is (`aiRecipes.test.ts`); D152: the reference deck rides the inpaint / outpaint / refine recipes (`refs`, `ref_max_px`) where the model takes them (`aiModels().refsMax`) |
| `flatten.ts` | D90 (UI6): Flatten image — when it runs, the layer's name, the stack after; the store's `flattenImage` syncs, takes the server's exact flatten (`POST /documents/{id}/export` format `raw`) as one raster layer, one undo step (the old layers' canvases stay in the maps for undo) |
| `psdExport.ts` | PSD export via ag-psd (lazy-loaded): adjustment layers, fill, clip, locks, pass-through (D41); `fixLevelsBlocks` repairs ag-psd's Levels block in place; checked by `edit_headed_check.py psd` with psd-tools |
| `editCommands.ts` / `EditSuite.tsx` | commands, tool table, panels, the AI tab |

## Invariants

1. **The preview is the truth the user paints against.** `orchestrator/loom2/compose.py` is the exact compositor; the GPU preview must match it
   (acceptance: p99 ≤ 3/255 on a stack of every mode, ≤ 1 per feature). `scripts/m4_acceptance.py` and the `/documents/{id}/compare`
   endpoint measure it; `scripts/m4_compositor_diag.py` and `edit_headed_check.py cmpdiag` debug it.
2. **Never use Pixi's built-in advanced blends, sprite masks or `cacheAsTexture` for layers.** A sprite mask plus an advanced blend gives
   the blend a transparent backdrop; `cacheAsTexture` applies alpha and blend per child. Masked layers and isolated groups render through
   their own RenderTextures; two adjacent layers with the same mode alternate between the `mode` and `mode-b` names so they never batch.
   A sprite mask is only ever applied inside a pass to a sprite without a blend filter (`withMask`, the clip run's alpha mask).
3. **Layers are 8-bit in the ORA** (Pillow writes no RGBA16); 16-bit is post-MVP.
4. **Pixels never cross Tauri IPC.** Layers move as raw RGBA over loopback HTTP (`PUT/GET /documents/{id}/layers/{lid}/pixels?kind=image|mask`,
   `X-Loom-Width/Height/Channels`), the selection as one byte per pixel (`PUT /documents/{id}/selection?w&h`).
5. **Stack writes carry the document revision.** A stale PUT returns 409; the store resyncs, merges server layers (AI results added while
   editing) and re-PUTs — never replace the server stack blindly (review C1 / C20).
6. **AI jobs read the open document (D70).** `runAi` awaits `sync()` (stack + dirty layers + a changed selection; the idle flush usually did
   it already — the .ora is written only by `save()`), then posts `/documents/{id}/ai`; results come back as
   `document.changed {added, group}` and land as candidate layers in a per-batch "AI" group (the strip: a click or `1–4` shows one, the others stay hidden in the group; nothing waits for a choice, D314). *Angle* is no document
   job: it saves the picture, then runs `reangle` on the saved one (`editCommands.ts makeAngle`).
7. **Destroy what you create.** Rebuilding the scene destroys sprites and passes but keeps `LayerPixels` textures (they live in the store);
   unmount destroys the app (`app.destroy(KEEP_SHARED, {children: true})`, review C21). Never `app.destroy(true)`: in Pixi 8 `true`
   releases the global resource pools, and the batch pool is shared by every renderer — a live one then draws destroyed batches
   ("Cannot read properties of null (reading 'geometry')"; `editorLifecycle.test.ts` guards it). Pixi's "textureSource destroyed while
   still bound" warnings on scene rebuilds are its batch bind-group cache noticing a destroyed texture — noise, not a fault. Leaving World's Edit unmounts it (B2, D159: the
   layers keep nothing hidden; D69's keep-alive went with the old frame), so cleanup must stay complete; a host that hides it says so
   through `useStageActive()` — while hidden the host is 0 × 0, never resize to it — nor fit to it (a fit asked while hidden waits for the
   return, `fitPending`, V91), nor restroke the ants (V92), nor hold Space (V93).
8. **Clipping groups are passes, not a shader variant (D39).** `buildClipRun`: the base's content (pixels × mask) renders into a pass,
   is drawn `w3c-opaque` into a second pass with the clipped layers over it, that pass is masked by the base's alpha
   (`setMask({channel: 'alpha'})`) in a third, and the unit blends with the base's mode and opacity × fill. A pass-through group below
   100 % or masked renders a copy of its target's earlier content (`prefixOf`) into a pass, its children over that, and draws the
   result at opacity × mask. Moving or transforming a layer must `markPassesDirty()`: it may sit inside a pass.
9. **Selection changes go through `editSelection` (D43).** It diffs the selection before / after by tile and records presence, so undo
   restores "no selection" too. An all-zero selection is no selection: `editSelection` drops it after the edit and `setView` on leaving
   the quick mask, as an undo step of its own (`quick`, D294; V90 — a subtract with nothing selected used to leave one that showed no ants while every verb did nothing until Esc). Tools build a document-sized shape and call `applySelectionShape(shape, mode, label, feather)`; read
   values with `selectionValues()` / `toRaw()` (red × alpha), never the red channel alone.
10. **`Ctrl+V` is not a registry key path (D46).** The key handler lets it through so the browser fires `paste` (which carries images
   from other apps without a permission prompt); `handleKeyFor` would `preventDefault` it. The Paste command keeps `Ctrl+V` as its
   displayed accelerator and its mouse path tries `navigator.clipboard.read()` before the editor's own clipboard.
11. **A mask renders through `derivedMask` (D52).** Anything that shows or bakes a mask (the scene's mask sprites, merge down, Apply mask)
   takes `derivedMask(raw, node.mask)`, never the raw canvas, so density and feather match `compose.derived_mask` (same box radii, same
   rounding). The tools paint the raw mask; `LayerPixels.version` / `takeDamage()` tell the cache what to re-derive, so every write to a
   mask must end in `refresh()` or `refreshRect()`. Outside its extent a mask reads `outsideValue(mask)` — `mask.default` through the
   density, as `compose.py` pads (D54, V89): `maskSprite` pads with a pass when the content reaches past the extent and the value is
   not zero, `maskAlphaCanvas` does the same for baking.
12. **Mask target and colours (D54).** `editingMask` is app-wide; a store subscription clears it when the active layer has no mask and
   swaps the colour pair in `brush` whenever the target (`pairKey`: `image`, `quick`, or one key per layer mask) changes; the others wait
   in `pairs` — so tools just read `brush`; mask strokes paint `lumaOf(colour)`, never a fixed white / black. Only the image pair is kept
   over a restart. What a mask in hand means lives in `maskMode.ts` (D294): the pair it starts with (the grey whose first stroke lays or
   lifts the colour), the matrix of the colour over the picture (`maskOver` lays it on with normal blending, never added), the words of the
   bar (`MaskBar.tsx`). In the quick mask `selection === null` is one just opened, not one left: `paintTarget` makes its canvas with the
   first step (`fresh`: that step's undo takes the canvas away), and the selection never fences strokes, fills or gradients on itself.
13. **Canvas gestures read `mods(e)`, not `e.shiftKey` (D55).** `mods` ORs the strip's latched ⇧ / Ctrl / Alt into the event; a new
   canvas modifier gesture must go through it so it stays reachable by mouse. The blend dropdown's hover preview is `blendPreview`
   (rendered, never recorded) — the scene renders `doc` with it applied.
14. **Layer commands act on `targetIds()` (D56).** The selection counts only while it holds the active layer; `targetIds()` returns it
   top-level only and in panel order (or just the active layer). Group, duplicate, merge, delete, visibility and lock use it; the panel's
   drag, eye sweep and footer drops call `moveNodesTo` / `deleteNodes` / `duplicateNodes` / `groupNodes`, one history step per gesture
   (stack-only entries with one coalesce key merge across layers). Layer rows must not select text (`user-select: none`): a text
   selection turns a row drag into a native drag and the pointer stream ends in `pointercancel`.
15. **A transform is a rect, a quad and a pivot (D58).** Never accumulate: drags compute from the quad at the drag's start, the
   preview is a `PerspectiveMesh` per moving raster over canvases captured at `beginTransform` (`transformPreview`), and apply
   (`bakeTransform`) resamples each target once from its current pixels — one history step with `swap` / `more` / `selSwap`.
16. **`smartselect/pcwasm.wasm` is a committed build artifact (D59).** Never edit or rebuild it casually: `scripts/build_pcwasm.py` rebuilds it
   from `frontend/wasm/pcwasm` against the PhotoCraft checkout beside this repository at the pinned commit and records the SHA-256 that CI checks. WebAssembly needs
   `'wasm-unsafe-eval'` in the Tauri CSP (`csp_check.py` probes the Worker under the production policy).
17. **Every `blendRequired` filter renders at `resolution: 'inherit'`, and the renderer has `useBackBuffer: true` (2026-10-18).**
    Pixi's `BlendModeFilter` passes no resolution (default 1), while the backdrop copy is at the target's resolution: at a view scale
    ≠ 1 (zoom × dpr) a blend mode drew a shifted ghost of the backdrop on screen (`compareWithExact` renders at document size and
    cannot see it — check on the stage, headed). On WebGL2 Pixi skips every `blendRequired` filter without a back buffer, so blend
    modes drew as Normal. **WebGL2 is the fallback and has to draw the same** (`cmpdiag`, `grid` and `adjback` with
    `EXTRA="&renderer=webgl"`, all clean since 2026-12-29). Two things it needs: our own GLSL says `#version 300 es`, or Pixi compiles it
    for the older language (no `uint`), draws nothing and leaves the picture stuck; and what it reads back is multiplied by alpha
    (`straightAlpha.ts` in the extractor), where WebGPU's is not. The browser scenarios draw with WebGL2, so their colours can be judged.
18. **What Pixi made belongs to one canvas (2026-12-29).** Leaving the editor, or switching its renderer, destroys the `Application` and every
    filter its blend-mode pipe made. A module that outlives the canvas keeps numbers and tables, never the filter: `adjustFilters.ts` holds the
    living ones in a set that each leaves in its own `destroy()`. Updating a destroyed one throws, and the editor could not be shown.

## Renderer selection

`EditorCanvas.tsx` initialises Pixi with `preference: 'webgpu'`; with the `auto` preference a post-init probe (`rendersPixels`) checks that
the WebGPU renderer actually draws, and swaps to WebGL2 when it does not (D3 amendment). The strip badge forces either; `?renderer=` and
`&probe=0` deep-link it for checks.

## Checking changes

- Headless Edge **cannot present WebGPU**: use `scripts/edit_headed_check.py` (visible Edge over CDP, Vite on 1420) — modes `render`, `paint`,
  `tour`, `cmpdiag`, `grid` (D40: every mode × plain / masked / clipped / isolated / pass-through 50 %), `brush` (PE4), `selection` (PE2), `psd`, `animate`, `perf`. `perf` budgets: 6×4K composite p95 ≤ 16.7 ms (measured 7.1 ms, M7).
- Rig acceptance for the AI verbs: `scripts/m5_acceptance.py`.
- `npm run build` must stay clean; `window.__loom2Editor` / `__loom2App` are exposed in dev builds for the checks.
