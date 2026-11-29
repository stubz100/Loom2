<!-- markdownlint-disable MD013 -->
# 06 · Blender itself? Host, partner or model

Written 2026-11-29. The author asked to build loom2 *like* Blender. The obvious follow-up question is whether to build it *in* Blender. There are
three ways to use Blender. They are weighed here against the rig and the house rules.

## 1. The three ways

| | **A. Blender as the host** | **B. Blender as a partner** | **C. Blender as the model** |
| --- | --- | --- | --- |
| What | loom2 becomes a Blender add-on: panels and nodes in Blender call the orchestrator, which runs ComfyUI | loom2 stays. Scenes, entities and the cut go to and from Blender by file | loom2 takes Blender's structure, as 03 describes |
| What loom2 gets | Blender's viewport, rigging, sequencer, compositor, Grease Pencil, keys, all at once | Blender's tools for what loom2 does not need to own (modelling, a hard rig, a Grease Pencil board) | a structure that stops the drift, keeping loom2's own UI |
| What it costs | the React UI, the shell and the rule-3 interface are thrown away; the author learns Blender | exporters and importers | the waves of 07 |

## 2. A, the host, weighed

**For:** the most capability for the least code. Blender is mature, keys anything, and its scene strips and compositor are what 03 copies.
Others have taken this path: add-ons that run generative models from Blender's sequencer or its nodes exist (for example *Pallaidium*
for the sequencer and ComfyUI node bridges). Their current state was not checked for this document.

**Against:**

- **Rule 10 and 16 GB.** Blender's viewport and Cycles / EEVEE hold GPU memory while ComfyUI needs nearly all 16 GB (Wan Animate 9.3 GB, Detail
  9.8 GB, Klein 9B ≈ 9.4 GB, measured). Two GPU programs on one card is the situation rule 10 forbids. It would need Blender's viewport parked on
  the CPU or closed during every job. On an RX 9070 XT under Windows, Blender's HIP support for this card was not checked for this
  document and would need measuring before anything else.
- **Rule 3, mouse-first.** Blender's menus are complete, but its working speed is in keys and its layout is dense. The author built loom2 to be
  clean and mouse-led (D32, D116). Blender's own UI cannot be made to follow rule 11.
- **Everything built since proto01.** The story Flow, the Bin, the rig screens, the run forms, the Post stack, EffectCraft, FilmCraft and the VST3
  host would be rebuilt as Blender panels in Python, under GPL-3 for the add-on (fine for a personal tool, binding if it is ever shared).
- **Files are truth.** A `.blend` is one binary file. loom2's records, lineage and atomic writes would sit beside it and have to be kept in step.

**Verdict:** not recommended. It trades a structure problem for a rebuild, a GPU-sharing problem on a 16 GB card, and the loss of the mouse-first
interface the author designed.

## 3. B, the partner, weighed

**For:** cheap, and useful alongside C. loom2 already exports EDL / FCPXML / SRT for Resolve (CE5). The same idea for 3D:

| Direction | What | Format |
| --- | --- | --- |
| loom2 → Blender | a shot's scene: shells, rigs, actions, cameras, lights, blocks | glTF 2.0 (three.js writes it). USD later if needed |
| Blender → loom2 | a prop or a set modelled by hand, an action keyed or retargeted there, a camera move | glTF import, already half there (*Import a mesh…*) |
| loom2 → Blender | the cut, for a finish in Blender's sequencer | EDL / FCPXML, as for Resolve |

Rule 10 still holds: Blender is opened when no job runs.

**Verdict:** recommended, as a small wave after the structure (K10 in 07). It is a pressure valve, not the plan.

## 4. C, the model: the recommendation

Take Blender's **structure** (blocks, editors, workspaces, operators, properties, stacks and graphs, render engines, the sequencer's scene strips)
and keep **loom2's own interface, engine, queue and records.** This is what [03](03-target.md) describes. It reuses most of what exists
([05](05-what-exists.md)), it keeps every house rule, and it fixes the cause the author named instead of the symptom.
