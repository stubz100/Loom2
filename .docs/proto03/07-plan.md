<!-- markdownlint-disable MD013 -->
# 07 · The plan: waves K0–K11

Written 2026-11-29. **Amended the same day to the author's answers** ([09](09-answers.md), D210): K0 first and decisive (Q8); a sketch layer
before the keys (Q11); one node editor on every level (Q3 → K6, pending Q3a); the episode as a FilmCraft bench of movie strips (Q5); copy only,
no link (Q4); free workspaces last (Q12). Each wave leaves the app working and its tests green. The old paths stay until the new one matches them on
the rig. Sizes as [05](05-what-exists.md) §3.

## 0. Before any wave

- **G7 holds** (Q2, D210): no new task feature while the waves run. New needs are met with what exists, or wait for the general piece.
- **Answered** (D211): Q3a (the episode at the top), Q3b (renames as the waves go), Q6 (the stack and the graph both at once). **Open before
  K8:** Q13 and Q14 — answered 2026-12-02 (D214); Q15 ([18](18-k8-episode-library.md) §4) — answered 2026-12-03 (D215).

## 1. The waves

| Wave | What | Size | Done when |
| --- | --- | --- | --- |
| **K0 · spike: the crowd as a graph** ✓ 2026-11-29, GO (identical pixels; journal 19:10) | a minimal graph record and compiler on a branch; five nodes wrapping today's builders (Scene pass, Redraw, Clip from depth, Matte, Over); E77's recipe built as a graph, with no crowd code | M | the graph's ComfyUI prompts are **the same** as E77's (same seeds → same pixels), run on the rig one job at a time, journal entry with times and VRAM. **Go / no-go for K1+** |
| **K1 · property declarations** ✓ 2026-11-30 (K1a–K1f-3; [11](11-k1-declarations.md)) | every recipe field declared once (type, range, default, help, keyable, which specs). The run forms and ModelCards drawn from them | M | the exposure audit's owed list is empty by construction; Vitest and e2e green; no form shows a value the worker does not run (T8) |
| **K2 · graphs, takes and the cache** ✓ 2026-11-30 ([12](12-k2-graphs.md); the starters' parity moved to K3) | the graph record, **nested from the start** (a node may hold a graph: groups, a shot's Draft and Post, Q3); schema-versioned, fsio; node takes; fingerprints; stale spreading (RC0's stamps, made general); the compiler to the queue; costs summed | L | offline tests: a graph compiles to the jobs today's builders make, byte for byte, for every starter; a changed input marks exactly the nodes downstream |
| **K3 · Draft: the node editor and the stack** ✓ 2026-12-01 (K3a–K3f; [13](13-k3-draft.md)) | the node editor at the Draft level (typed sockets, the filtered *Add* menu, groups, open a group and back) and the stack panel beside the viewer (Q6's arrangement); *One pass*, *From a still*, *Layered* as starter graphs; existing shots migrated to the starter matching their method and settings | L | *Followed*'s shots render the same drafts through the new editor as through Process (rig, journal); Process hidden, kept one wave as a fallback |
| **K4 · Post: the second graph** ✓ (closed 2026-12-01; waves in [14](14-k4-post.md)) | Post as its own graph reading Draft's output (Q10, D204's one-way flow): Detail, Repair, Face, Lip-sync, Clean up, Creative, the effects as nodes / stack items; the `.ecproj` written from it | L | a new final has no frozen copy; a change in Clay marks Post's nodes stale; existing finals open as they are |
| **K5 · the sketch layer** ✓ (Q11; closed 2026-12-01: K5a E81 → D212, K5b–K5d built, K5e the rig — a board drawn with the mouse read by Klein 9B, then its clip; waves in [15](15-k5-sketch.md)) | strokes drawn in Clay's viewport over the blocking, kept in the scene and keyed on its timeline (Grease Pencil-like), for boarding a shot before or during 3D; a Scene pass *sketch* a node can read as a scribble guide. A short study first (which models take a scribble well on 16 GB) | M | a shot boarded with strokes only, its sketch pass read by a picture node on the rig; mouse-first drawing (no pen, D19) |
| **K6 · nodes on every level** ✓ (Q3a, D211; closed 2026-12-02: K6a the Shot level, K6b Draft and Post inside, K6c the Episode in the shell, RC1 retired, Shots → Story; waves in [16](16-k6-levels.md)) | the Episode level (the top) in the same node editor: the Flow moved in (shots, choices, conditions, sequences as frames); a shot node opens into its Shot level (Scene · Draft · Post · Lines · Output); the breadcrumb; RC1's read-only graph retired into it | M–L | every level reached by double-click and the breadcrumb; the Flow's e2e scenarios pass on the new editor |
| **K7 · keys, view layers, Scatter** (**closed 2026-12-02**: K7a ✓ view layers; K7b ✓ Scatter; K7c ✓ keys in Clay; K7d ✓ keys in Draft and Post, the crowd rig, D213; waves in [17](17-k7-layers-scatter-keys.md)) | *Key it here* on any declared property; Curves; view layers as a scene setting; the Scatter object | M–L | the crowd of 04 §6.1 is made with Scatter + the K0 group, on a second place, with no new code |
| **K8 · the episode bench and the library** (Q5, Q4; under way: K8a ✓ 2026-12-03 — movie strips; K8b ✓ — the Library's groups as copies; K8c ✓ — built sets as blocks (D215); K8d-1 ✓ — a set's blocks edited; K8d-2 ✓ — a starter laid from a kind; K8e ✓ — the late entrant (D216); **closed 2026-12-03**; waves in [18](18-k8-episode-library.md)) | Episode as a FilmCraft bench: the author picks shots, each becomes a **movie strip** (Q13, Q14), arranged, trimmed and processed there (sound, colour, captions, delivery as CE1–CE5); the library's groups and scenes go in as **copies** that remember their source; the crowd, walkers and street generator retired into content (Q9) | M | an episode cut from picked shots renders on the bench; D173 / D174 / D143 paths removed with their tests moved to the general parts |
| **K9 · Properties, command search, adjust last** (**closed 2026-12-03**: K9a ✓ — the Properties frame; K9b ✓ — Shot and Render; K9c ✓ — Entity; K9d ✓ — Output; K9e ✓ — the command search; K9f ✓ — adjust last; D217; waves K9a–K9f in [19](19-k9-properties.md)) | the Properties editor's context tabs (03 §8), the top bar's command search, the *adjust last* panel | M | Clay's Inspector, the shot settings and the run forms all live in Properties |
| **K10 · Blender exchange** (optional) | glTF out of a shot's scene, glTF in of props / sets / actions | S–M | a scene round-trips; rule 10 respected |
| **K11 · free workspaces** (Q12, optional) | any area shows any editor; areas split and joined; workspaces saved and offered on the rail | M–L | done only if the fixed layouts are missed |

## 2. Order and why

**K0 first because it can fail cheaply.** If a crowd cannot be made from general nodes without special code, the structure needs rethinking before
anything is rebuilt. **K1 before K2** because declarations pay off on their own: G2 stops needing an audit, even if the rest stops. **K3 and K4**
are where the author sees the change, and they bring the node editor at the level where it is used most. **K5** comes next, as the author asked
(Q11). It needs the nodes (a sketch is read by one) but nothing after them. **K6** puts the editor on every level once it has proved itself on
one. **K7–K8** finish the shape. **K9** gathers the settings into one editor. **K10–K11** are optional.

**Until K11 the rail keeps fixed layouts** (Q12): today's World · Clay · Post · Shots · Episode · Bin, renamed as the waves touch them if Q3b says
so. Each workspace is one arrangement, built in code.

## 3. Tests and rig

- **Parity is the acceptance test.** For every starter graph, the compiled ComfyUI prompt must equal what today's builder sends, and the rig must
  give the same pixels at the same seed. This is a stronger check than *looks right*, and it is cheap once K2 exists.
- Offline: the compiler, the cache, staleness, the nesting, migrations (pytest). Frontend: the node editor, the stack, the Properties tabs, keys
  (Vitest), the levels and the bench (e2e, run alone, 1420 free).
- Rig: K0, K3, K4, K5, K7, one GPU job at a time (rule 10), every result in the journal with its time and VRAM, and screenshots to the author.

## 4. What is not in the plan

Templating and quick access (G3). Linked groups (Q4: copy only). New models. A new compositor: EffectCraft stays the engine under Post. A new
editor for the cut: FilmCraft stays under the episode bench. ComfyUI's own nodes in loom2's editor (10 §1.2).
