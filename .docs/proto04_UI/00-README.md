<!-- markdownlint-disable MD013 -->
# loom2 · proto04_UI — how someone makes things in loom2: a workflow review

Written 2026-12-18, at abce660 (D258). **Status: review and proposal; nothing built, nothing decided.** A change in direction it proposes
becomes a D-number in [proto01 13](../proto01/13-decision-log-and-open-questions.md) once the author answers [05](05-questions.md).

## The request

The author, 2026-12-18:

> I'm getting close to finishing my application - loom2. I'm fairly happy with the functionality, but the UI is still not coherent. Can you run a
> thorough review on the application and document your findings in .docs/proto04_UI/ folder?
> I'd like you to focus on workflow - how would someone use the application. Please note that the more ways someone can create an end result the
> better - so please promote workflow diversity

## The documents

| # | Document | What it holds |
| --- | --- | --- |
| 01 | [The app as it stands](01-the-app-today.md) | the seven places, what each one makes, how they link; the results someone can make; the size of the verb set (829 commands) |
| 02 | [The workflows](02-workflows.md) | every way to each result that exists in the code today, walked from where a person would start, with what breaks on the way; the ways-in matrix |
| 03 | [The register](03-register.md) | **WF1–WF26**, the findings: where, what goes wrong, why it matters for workflows, the fix |
| 04 | [The proposal](04-proposal.md) | seven principles ("many doors, one room"), the changes that make the hidden routes visible and add the missing ones, and the plan in waves **WD0–WD6** |
| 05 | [Questions](05-questions.md) | **UQ1–UQ8**: the choices only the author can make (two revisit D197 and D205) |

Screenshots are in [img/](img/): `00-empty-*` an empty project, `10–23` World, `30–39` Clay, `40–45` Post and Frames, `50–58` Story and the routes from it,
`60–61` Episode, `70–71` the Bin, `80–87` the frame's services.

## What was found

1. **loom2 already has much more workflow diversity than its UI shows.** A shot's clip can be made seven ways in Draft, a picture-first and a
   clip-first route exist, an imported clip can go straight to the cut, and a sketch, keys or a 3D scene can each lead a shot. But several of
   those routes are reachable only through a right-click entry named after a place that no longer exists ("Make frame in Image", "Make clip in
   Animate", "Open in Performance"), or land in a mode that is hidden by default (Process), or land on the wrong screen ([02](02-workflows.md) §3).
2. **The same thing has different verbs depending on where it is clicked.** One picture has 16 entries in the Bin, 11 in an entity's bin, 4 in
   Sketches and 22 in the Dock's drawer inside Clay — so what someone can do with a picture depends on which door they came through (WF4).
3. **Nothing says where to begin.** An empty project opens on seven places that each say "Pick…" or "No … yet". The first things a person would
   try — make a picture from words, bring pictures in, write the story, start a shot — are in four places, two of them behind unlabelled rail
   icons (WF1).
4. **The tab order is not the order of the work.** World · Clay · Post · Frames · **Story** · Episode · Bin, keys 1 2 3 7 4 5 6: Story, where shots
   are made, ordered and voiced, sits fifth, after Post (WF7).
5. **A shot is clay-first by rule (D197 §4).** A shot's still and keys come only from its own clay, and a motion test from Sketches is "no shot's
   take". That rule is the main limit on workflow diversity left in the design; the code already bends it in three places ([05](05-questions.md) UQ2).
6. **Vocabulary drift**: 20 commands still name Image, Animate, Performance, the LoRA or a "profile"; a shot's finished state is called draft,
   final, composition, Post graph and output in different places; "Another angle" and "New angle…" are different things (WF6, WF9, WF14).
7. **What holds is substantial** ([01](01-the-app-today.md) §5): every action is a command with a mouse home (583 of the 829 are in right-click
   menus), one Properties column everywhere, the Bin as the one store with a home per thing, *Open where it belongs ▸*, jobs that go back to
   their origin, run forms with their cost. The proposal builds on these; it does not move the layers again.

## The proposal in one picture

```
             ┌──────────── Start (an empty project, Project ▾ › Start) ────────────┐
             │ a picture from words · bring pictures or clips in · a character ·   │
             │ write the story · a shot from a picture / a clip / a 3D scene / keys │
             └──────────────────────────────────────────────────────────────────────┘
   Story ─▶ World ─▶ Clay (Scene · Draft) ─▶ Post ─▶ Frames ─▶ Episode        Bin (every thing, one menu per kind)
     ▲         ▲            ▲  ▲  ▲                                 ▲
     └─ any picture: "For a shot ▸" (its still · a key · a new shot)  │
                            any clip: "For a shot ▸" (its take · a new shot) · "To the cut"
   every result's empty state lists its ways in, each with what it needs (✓ / ✗ why)
```

## Method

- **Read:** the shell and every layer (`frontend/src/ui2/*`), the command registry and the menus built from it, the Bin's verbs
  (`ui2/bin/verbs.ts`, `binMenus.ts`), the routes that move between places (`navigate`, `makeFor.ts`), the decisions D157–D258 and the last
  two reviews ([proto03_rev](../proto03_rev/00-README.md), [proto01_UI2 12](../proto01_UI2/12-walkthrough-2.md)).
- **Driven:** two throwaway Playwright specs on the e2e build (fake engine, the synthetic 200-picture project), deleted afterwards: an empty
  project through all seven places; then a seeded one — characters *Mara* and *Joe*, a place *The quay*, a prop *Lantern*, three shots *Quay at
  dusk* · *Mara waits* (two lines) · *The ferry horn* — through every workspace, the right-click menus of every kind of thing, the routes from
  Story's shot menus, the Dock, the command search, and a dump of all 829 registered commands. 1600×1000, dark theme. No GPU job ran; the
  e2e state shows Process (`show_process` on), the author's default hides it — both are described.
- **Not done:** timings of a full film (the last walkthrough, [proto01_UI2 12](../proto01_UI2/12-walkthrough-2.md), has them); WebGPU views; the
  editor's own tools (World › Edit timed out headless and is covered by `scripts/edit_headed_check.py`).

## How this folder is kept

- The register's numbers stay: a fix names its WF number in the commit and the journal.
- A wave's line in [04](04-proposal.md) §4 gets ✓ and its journal time when it closes; this README's status follows.
- Answers to [05](05-questions.md) are written under each question; a changed direction is a D-number first.

## Status

**2026-12-18, after UQ2 and UQ3 were answered (D259, D260):** WD0's broken doors and names and the first part of WD2 are built; nothing is
committed yet. Tests: offline 1211, Vitest 1012, e2e 146/146 (journal 2026-12-18 21:51). Screenshots:
[90](img/90-clay-no-shot.png) Clay with no shot · [91](img/91-bin-for-a-shot.png) *For a shot ▸* · [92](img/92-draft-starter-tiles.png)
the starter tiles · [93](img/93-draft-add-a-way.png) *＋ Add a way ▾* · [94](img/94-story-still-from-bin.png) the ledger's still row ·
[95](img/95-storyboard-from-pictures.png) three pictures → three shots on the storyboard.

| WF | What changed |
| --- | --- |
| WF2 | The Dock drawer's *Set as the start frame (Clay › Process)* / *Use as the end frame* / *Play in Clay › Process* show only while Settings shows Process; otherwise a picture's verb is *The still of ‹open shot›*, a clip's *The clip of ‹open shot›*. Story's *Make clip* opens Clay › Draft; Process's stage clip, layered shot and *Open its clip* show only with Process. Story's Draft/Post levels open Draft and Post. *Animate from an image* is now *A shot from a picture…*: a pick in the Dock's Bin that makes a new shot and opens it in Draft. |
| WF3 | *Make frame in Image* is *Make the still from words* and lands on World › Sketches' make column with the shot's For chip. |
| WF5 | **For a shot ▸** on a picture or clip in the Bin, an entity's bin, Sketches and the Dock: *The still of ‹shot›*, *A picture of a key of ‹shot› ▸*, *The clip of ‹shot›*, *A new shot from it*; several selected: *N shots from these, in order* (after the open shot, else at the route's end). A key's right-click has *A picture from the Bin…*. What comes from the Bin is marked (`source: "bin"`, key picture kind `bin`) and Story's ledger has a *still* row that says *from the Bin — not of its clay*. |
| WF6 | The 20 commands renamed; Episode's, Post's and Sketches' texts say Draft; a Vitest in the command audit fails on a retired place name in a label or hint. |
| WF11 | **＋ Add a way ▾** at the foot of a draft that has nodes: a starter's nodes land under the existing ones, renamed where an id is taken, the output left as it was. *From keys* adds instead of replacing. |
| WF12 | The starters are tiles: what each makes, GPU, its needs as ✓ / ✗ with the button that gets a missing one (*New scene*, *A still from the Bin…*, *take them in Scene*). |
| WF13, WF14 | *Make a character / prop / place from it…* in Sketches, *Make an entity from it…* / *Make a place from it…* in Clay; *A shot from another camera*, *The picture from another angle…*. |
| WF16 | Clay with no shot lists the shots to open and *＋ New shot…* / *A shot from a picture…*; the stray Properties strip is gone. |
| WF20, WF25 | The LoRA leftovers named for what they do (*Use its LoRA in World › Sketches*, *Delete its trained LoRA*), *Delete the entity…*; render toasts say *at the draft size*. |

**Still open:** WF1 (Start), WF4 (one menu per kind: For a shot ▸ is shared, the rest not yet), WF7 (tabs, UQ1), WF8, WF9 (Post's names),
WF10, WF15, WF17–WF19, WF21–WF24, WF26; imported footage as a shot's clip (it has no clip record yet: the clip verbs show only on clips
loom2 made); UQ1 and UQ4–UQ8 unanswered.

**2026-12-18 22:28, the rest answered (D261–D266):** built the tab order (WF7), Start (WF1) and the beat commands retired (WF21). Owed: D263
(Process retired — *Speaking* and *Extend* as Draft nodes, rig-measured first, then the mode goes) and D265 (the editor by the Bin — its
shape to agree). D266 needs nothing built.

**2026-12-19 07:57:** D265 built (the Edit tab after the Bin, Ctrl+8). D263's first part built and rigged 9/9 — *Speaking* and *Extend*
as Draft nodes (journal 07:57); Process stays until Draft can make a Layered final shot itself (the layer split, the plate, the figures'
references and performances — a design question for the author).

**2026-12-19 18:43:** D267 (the final shot in Draft, `06-final-shot-in-draft.md`) built F1–F4, its rig 7/7 (journal 15:52); then D263's
last step — Process retired (journal 18:43): Clay is Scene · Draft, Process's Takes is Draft's Takes tab. D259–D267 all done.

**2026-12-19 19:33:** WD4 built (WF10 Frames' *Open a clip…*, WF15 the search's *in other places*, WF26 the queue rows), WF17, Draft's stack rows
right-clickable (journal 2026-12-19 19:33). Open: WD1 (one menu per kind, one shot header, Sketches on Properties), WF9 (one word sheet), WF18 (one set
of status marks), WF19 (the shot's place on its empty stage), and the author's click-through (WD5).

**2026-12-19 20:24:** WD1 built — one menu per kind (WF4), the shot's Scene · Draft · Post switch in Clay and Post (WF8), the Sketches on Properties
(WF22) (journal 2026-12-19 20:24). Open: WF9 (one word sheet), WF18 (one set of status marks), WF19 (the shot's place on its empty stage), the intermittent
*Shots in the new shell* (a candidate found), and the author's click-through (WD5).

**2026-12-19 20:58:** WF19 (the shot's place on its empty stage), WF9 (outputs; Post's door to Draft), WF18 (one set of marks), and the intermittent
Story re-pick closed (journal 2026-12-19 20:58). Every finding WF1–WF26 is now built or answered; what is left is the author's click-through (WD5).
