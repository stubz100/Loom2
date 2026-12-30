# loom2 — the current documentation

Written 2026-12-27 from the code at `e7121de0`. **Read this folder for what is true now.** The older folders stay as they were written: they
hold the reasoning, the measurements and the screenshots behind it.

| File | Answers |
| --- | --- |
| [01 What loom2 does](01-what-loom2-does.md) | the places, what each makes, and the ways to each result |
| [02 How it is built](02-how-it-is-built.md) | the processes, the code, the files on disk, the tests |
| [03 The models](03-models.md) | which model does what, its licence and build, what is on disk but unused |
| [04 The decisions in force](04-decisions-in-force.md) | the rules that hold today, by topic, and what replaced what |
| [05 What is open](05-open.md) | the plan in order, small things owed, checks that wait on the author |

Two files carry on as before and win over this folder when they are newer:

- the [decision log](../proto01/13-decision-log-and-open-questions.md): every change of direction, numbered, written before the work;
- the [journal](../proto01/90-journal.md): what was built and measured, with times. Entries are added, never rewritten.

## Keeping it current

A piece of work that changes what a file here says changes that file in the same commit. A new study still gets its own folder; when it is
built, its result comes here in a few lines. Each file names the commit it was last checked against.

## The older folders

**Holds** = still describes the app. **Partly** = the subject is alive, parts have changed. **History** = why things are as they are; do not
build from it.

| Folder | What it is | Today |
| --- | --- | --- |
| [proto01](../proto01/00-README.md) | the first specification (October), the decision log and the journal | log and journal: **holds**. 06 architecture, 10 the editor: **partly**. 07–09, 11, 12, 14–17 describe an interface that is gone: **history** |
| [proto01_design](../proto01_design/01-catalogue-inventory.md) | the Catalogue's design | **history** (the Bin replaced it, D159) |
| [proto01_leonardo](../proto01_leonardo/00-README.md) | a study of a cloud service, with a copy of its documentation | **shelved** 2026-10-10 |
| [artcraft](../artcraft/00-README.md) | a study of ArtCraft and the proposals taken from it | **history**: all built by 2026-10-13 |
| [photocraft](../photocraft/00-README.md) | the study behind the image editor | **holds** as the editor's background; all built |
| [creative_image](../creative_image/00-README.md) | the search for more inventive picture models | **history**: built as D89 |
| [proto01_UI](../proto01_UI/02-ui-plan.md) | the first reorganisation of the interface (D90) | **history** |
| [proto01_animate](../proto01_animate/00-README.md) | the way from clay to a finished shot; its spikes | **partly**: the methods and measurements hold, the screens do not |
| [proto01_UIcomp](../proto01_UIcomp/00-README.md) | how a story gets made, click by click (D125) | **history** |
| [proto01_UIcast](../proto01_UIcast/00-README.md) | characters, props and places from pictures (D136–D143) | **partly**: the methods hold, the Bench is gone (D270) |
| [proto01_UI2](../proto01_UI2/00-README.md) | today's shell and the Bin (D157–D180) | **partly**: tabs reordered since (D261) |
| [propo02](../propo02/00-README.md) | one scene made from nothing, and its findings | **history**: led to Clay's own tab (D181) |
| [proto01_rig](../proto01_rig/02-shell-bench.md) | skeletons, hands, feet and the shell bench | **holds** |
| [proto02](../proto02/00-README.md) | the four steps, one scene a shot, Post (D197–D208) | **partly**: Clay's Process and Final modes are gone |
| [video_models](../video_models/00-README.md) | which video model does what, measured | **holds**, with [03](03-models.md) for what changed since |
| [proto03](../proto03/00-README.md) | Blender's structure: node graphs, takes, Properties (D210–D217) | **holds** |
| [proto03_rev](../proto03_rev/00-README.md) | the review after proto03 | **history**: all 37 findings fixed |
| [proto03_frames](../proto03_frames/00-README.md) | the frame-by-frame bench (D221–D223) | **holds** |
| [racks](../racks/00-racks.md) | opening up the values behind one-click tools (D233–D238) | **holds** |
| [proto04_keys](../proto04_keys/00-README.md) | shot keys, clips from keys, several shots in one pass (D241–D258) | **holds**; its next steps are in [05](05-open.md) |
| [proto04_UI](../proto04_UI/00-README.md) | the workflow review (D259–D267) | **partly**: the findings are all worked through, so 01 and 02 describe the app *before* them |
| [proto04_world](../proto04_world/00-README.md) | places, props and assembling scenes (D269–D277) | **holds**; its next steps are in [05](05-open.md) |
| [proto05](../proto05/00-README.md) | a new version, storyboard first (D288–D299) | **the plan**: answered by the author 2026-12-28; wave 1, the Storyboard room, and wave 2, the cast, built; next is wave 3, the clay, on the author's word |

Notes for whoever works in the code stay beside it: [CLAUDE.md](../../CLAUDE.md), [the orchestrator](../../orchestrator/AGENTS.md),
[the engine](../../orchestrator/loom2/engine/AGENTS.md), [the interface's frame](../../frontend/src/frame/AGENTS.md),
[the image editor](../../frontend/src/suites/edit/AGENTS.md).
