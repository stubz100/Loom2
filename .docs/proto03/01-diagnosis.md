<!-- markdownlint-disable MD013 -->
# 01 · The diagnosis: why the workflow keeps turning into tasks

Written 2026-11-29 at `a685edc`, read-only. The author: *"every time we try to work out the UI and capabilities we end up making the application for
a specific task (like making a crowd, or walking, etc...)"*. This document says why, with the evidence.

## 1. The symptom, in the record

**The structure was reorganised four times in three weeks**, and each time the four steps were moved, not the parts beneath them:

| When | Decision | What moved |
| --- | --- | --- |
| 2026-10-28 | D157 (proto01_UI2) | World · Shots · Episode + Bin; Performance and Final as Shots levels |
| 2026-11-03 | D181 (propo02) | Clay on the top rail with a Library; shots as ledger cards |
| 2026-11-10 | D197 (proto02) | World = Make · Edit · Clay; Clay = Scene · Process · Final; Shots the overview |
| 2026-11-18 | D203 / D204 | Final leaves Clay: Post a suite of its own; shots not versioned (D205) |

**Between and after those moves, work goes into tasks.** One day, 2026-11-20, from the journal:

| Entry | The task |
| --- | --- |
| E74, E75, E75b/c | a long row of shop fronts, its joins smeared |
| E76 | the street assembled from shop-front rows → a product fault: *no kerb face is drawn* |
| D209 | the kerb drawn with the pavement's texture folded over its edge |
| E76b, E76c | the street through Post; the passers-by entering late fail → *a product fault, fix proposed* |
| E77 | the crowd made apart on grey, matted, laid over the street |
| E78 | the crowd as two cards walking on the spot; *extra people smear away in the first second* |

Every entry ends in a product change for streets or crowds. Each change is sound on its own. Together they make loom2 a street-and-crowd
tool, and the shot after *Followed* will need a different set.

## 2. The evidence in the code

| Where | What it shows |
| --- | --- |
| `be/recipes.py` | **21 recipe kinds**, some general (`t2i`, `i2v`, `inpaint`), many a task's (`stage_shot`, `assemble_final`, `layer_pass`, `matte_sequence`, `comp_render`, `image_to_set`) |
| `be/engine/graphs.py` (162 KB, 70 functions) | a builder per task: `build_stage_shot`, `build_take_pose`, `build_face_pass`, `build_repair`, `build_detail`, `build_layer_pass` … — each builds its graph from scratch with its own size rules, references and cost |
| `be/engine/finishers.py` (153 KB) | what happens after each job is written per task |
| `be/place_sets.py` | **140 mentions of the crowd and the walkers**: a place owns a crowd clip (D173) and a walkers layer (D174), made by paths no figure uses |
| proto02 05 | **47 generations** (A1–A47) and **45 templates** (B1–B45) inventoried, so G1 / G2 could be checked one by one |
| `scripts/exposure_audit.py` | an *owed list*: G2 has to be audited because every run form is written by hand |
| Clay › Process | the methods **Layered · One pass · From a still · Speaking · Extend**: five pipelines, not five combinations of parts |
| `be/finals.py` | a final **copies** the scene's renders into `finals/<id>/` and stamps fingerprints, so a change in Clay needs its own refresh logic (D204) |

## 3. The three causes

### 3.1 Verbs are welded to nouns

A loom2 button is *a task on a thing*: *Make the crowd ▶* on a place, *Extend to the lines* on a shot, *the walkers* on a place. The task's
whole chain sits behind it, from form to record. Two tasks rarely share parts, so a new need cannot be met by combining what exists.
It needs a new chain.

In Blender, **a crowd is not a feature.** It is objects (people) linked to the same data, scattered by a modifier or a node tree, playing an action
(a walk), rendered by the scene's render engine like everything else. Nothing in Blender's code knows the word *crowd*. When the user needs a crowd,
they make a file. In loom2 the same need adds code.

### 3.2 Every parameter is written by hand

Blender defines a property once (its type, range, default and help). The interface, the keyframes, the undo, the scripting and the search all come
from that single definition. loom2 writes every run form by hand. That is why G2 needs an inventory (proto02 05) and an audit with an owed list,
and why T8 (*display == reality*) keeps being re-checked. `/capabilities` already describes the parameters. The forms do not grow from it.

### 3.3 The steps copy instead of reading

Blender's compositor reads the render's passes. Its sequencer's scene strip reads the scene. Nothing is copied, and a change upstream simply shows
downstream next time it is evaluated. loom2 copies (the final's frozen renders, the take's footage layer) and then writes logic to notice and
refresh the copy (stamps, *stale since*, D178, D204's in-place refresh). Every new step adds its own copy and its own refresh.

## 4. A fourth cause: how experiments end

This one is about the process. It is partly the agent's doing, and it is written down here so it can be changed. An experiment (an E-number)
asks *can the models do X?* When the answer is yes, the next step has been *wire it*: a D-number, a button, a recipe kind, a finisher. The finding
becomes a feature, and the feature carries the experiment's shape (*crowd on grey*, *two cards*, *the kerb*).

In the target, an experiment that works ends as a **node group in the library**: the author's own reusable recipe, made of general nodes, opened
and changed like any other. It becomes code only when it needs a **general** node that does not exist yet (for example *paste a region back under
a feathered matte*), and that node then serves every later need, not just the one that asked for it.

## 5. What is *not* wrong

The parts are good and most of them are general already:

- the **records** (files are truth, schema versions, lineage stamped at write) are what Blender calls data-blocks;
- the **command registry** (`fe/frame/commands.ts`, ≈ 660 command ids, each with a mouse placement) is what Blender calls operators;
- **Clay's engine** (three.js 0.186 scenes, cameras, lights, shells, skeletons, actions, render passes) is a 3D viewport with a workbench renderer;
- **EffectCraft** (layers, masks, effects, keys) is a compositor, and **FilmCraft** with the VST3 host is a sequencer;
- the **engine** (a queue, one GPU job at a time, measured costs, specs per model) is a render farm of one;
- the **Bin** (every creation in its home, by kind) is an asset browser.

The problem is how they are arranged, not what they are. [03](03-target.md) rearranges them.
