<!-- markdownlint-disable MD013 -->
# 06 · The final shot in Draft (D267)

The author's choice, 2026-12-19: *Move the final shot into Draft, your recommendation* — option (a): **Draft drives the existing final
record**. The record stays (Post's composition, old projects and the finishing code read it); what moves is who makes it and from where.

## Today

Process › Final shot: *Make the final shot* renders the scene's layers through the shot's camera (Clay, in the browser) and keeps them as a
final; the plate is made by one of four methods (`POST /finals/{fid}/plate`); each figure is run (`POST …/layers/{lid}/run`), which first
**prepares** it — its reference chosen and placed, its window found, its pose drawn as a video — and then queues Wan Animate's batches; the
matte, the face work and the assembly follow. Draft's *Layered* starter (K3e) rebuilds the composition as nodes, but only from a final whose
figures were performed in Process.

## The waves

| Wave | What | GPU | Done when |
| --- | --- | --- | --- |
| **F1** | `…/prepare` split out of the run (the run calls it); the Layered starter builds from a final whose plate is made, preparing its figures and adding *Animate figure* nodes not yet made; the Layered tile's needs: *the scene's layers* (fix: Clay renders them — in place when the shot has a final), *the plate* (fix: the plate's route), *each figure's character with an animation reference* | no | offline tests of prepare and the starter; Vitest of the needs; e2e: a Layered draft started from the tiles on the fake engine |
| **F2** | the plate's method and its settings (PlateRun) in a sheet from the tile and from the plate node's Properties | no | e2e |
| **F3** | the rig: one scene with a character — layers, plate, the Layered draft, *Render the stale* (performance, matte, composition) — beside the same shot made in Process | yes | the bars set in the journal first |
| **F4** | windows and head boxes by hand (D165) from the *Animate figure* node; the face work after the matte as a pass node | no | e2e |

After F1–F4, D263's last step: Clay's Process mode and Settings' *show Process* go, its 27 e2e scenarios are rewritten for Draft or
retired, and a shot's old Process records stay readable.

## Status

**2026-12-19 08:53:** F1, F2 and F4 built (journal 2026-12-19 08:53); F3's rig owed — it needs the app driven in Edge (the split is the browser's) against the rig's
orchestrator with the real engine.

**2026-12-19 15:52:** F3's rig 7/7 (journal 15:52): a Layered shot made in Draft end to end on the GPU.

**2026-12-19 18:43:** Process retired (journal 2026-12-19 18:43) — Clay is Scene · Draft; Process's Takes is Draft's Takes tab, its owed layers Draft's foot; an
old link to Process opens Draft. D263 and D267 done.
