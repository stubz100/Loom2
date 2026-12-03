<!-- markdownlint-disable MD013 -->
# 19 · K9: Properties, command search, adjust last

Written 2026-12-03 at `eca92f7`, after K8 closed. The wave of [07](07-plan.md): *the Properties editor's context tabs (03 §8), the top bar's
command search, the adjust last panel. Done when Clay's Inspector, the shot settings and the run forms all live in Properties.* The target is
[03](03-target.md) §8 (Properties), §7 (the workspaces' areas) and §12 (operators and *adjust last*).

**Q16–Q18 answered 2026-12-03 → D217** (§6): World's forms move into the Entity tab, Process's forms into the Render tab, a pick switches the
tab. **K9a–K9f done 2026-12-03** (§7–§12) — **K9 closed 2026-12-03.**

## 1. What exists

Every workspace already ends in a right-hand column of about 300 px, `aside.w-insp` (*the Inspector*), but each shows one thing, and
the settings of a shot, an entity and a run are spread over the left column, the shot header and the Settings modal.

| Place | Where | What it shows today | 03 §8's tab |
| --- | --- | --- | --- |
| Clay › Scene, the right column | `SelectionInspector` (`suites/stage/StageParts.tsx`) | the picked object, camera, line or the scene (Stage); nothing picked: the scene's facts and its length | **Object** (and the scene's length → **Shot**) |
| Clay, the shot header | `ShotBenchHeader` (`ui2/clay/ClayLayer.tsx`) | the shot picker, *final*, the length in seconds, the size · rate menu, the description, the modes, *Post ▸* | **Shot** (length, description), **Render** (size · rate) |
| Clay › Process, the left column | `ShotWords`, Performance's column (`PerfColumn`, `FinalPanel`'s `RunForm`) — only with *Settings › Clay › Show Process* (K3d) | the shot's words; the still, the clip, the layers' performances | **Shot** (words), **Render** (the forms; Q17 → D217) |
| Clay › Scene, the left foot | `ClayFoot` | *Record ▶ · ≈ n s* | **Render** |
| Draft and Post, the right column | `DraftInspector` (`ui2/clay/DraftView.tsx`, K3c) | the picked node: model tiles, every declared parameter with its ?, keys (K7d), takes, cost | **Node** |
| Post, the right column | `LayerInspector` (`suites/animate/FinalSuite.tsx`) | the picked layer: blend, matte, parent, its passes | **Node** (a layer of the composition) |
| Story, the right column | `StoryParts.Inspector`, `ShotLevelInspector` (K6a) | the picked Flow node; inside a shot, the picked level part | **Shot** |
| Episode, the right column | `StoryParts.Inspector` | the picked strip, the cut's facts | **Strip** |
| World, the left column | `WorldMake` (Make), the Clay mode's column (`SetRunForms`, `MeshRunForm`, `AnimTestForm`) | the words, model tiles, framings and ▶; the set builder, the shell, the turn test | **Entity** (Q16 → D217) |
| World, the right column | `Inspector` / `EntityFacts` (`ui2/world/WorldLayer.tsx`), `WorldClayInspector`, Edit's | the picked creation (roles, prompt, verbs), else the entity's facts; Clay's selection; Edit's layer panel | **Entity** (Edit's stays the Picture editor's own) |
| The Bin, the right column | `BinLayer.Inspector` | the picked thing: preview, home, roles, lineage, what uses it | **Asset** (not in 03 §8: a Library item) |
| ☰ › Settings | `SettingsModal` | the app's: weights, engine, samples, motion, audio, keyboard, Clay, licences | stays the app's; nothing of the project's is there |
| The project | `project.json` (`ProjectRecord`): name, format (set when made), size cap, the new scene's length (C3, edited in Clay's scene facts) | — | **Project** |
| Commands | `frame/commands.ts`: ≈ 660 commands, each with a mouse place (D32); `CommandPalette` (Ctrl+K, a modal, reached from ☰) | — | the command search (§3) |
| Run forms | `frame/RunForm.tsx` (RS2, D197 G2), drawn from K1's declarations (`params.ts`), the values kept on the thing they make (proto02 Q16) | — | **Node**, **Entity**; *adjust last* (§4) |

## 2. Properties

- **One editor, one place.** The right column of every workspace becomes **Properties** (`frame/Properties.tsx`): a row of context tabs over
  the active tab's body. A tab is shown when its context exists in the workspace (no shot open: no *Shot*); each tab is a small registered
  part (`{ id, label, icon, has(), Body }`), so a workspace says which tabs it offers, in which order, and the bodies are today's components
  moved, not rewritten.
- **Tabs per workspace** (fixed layouts until K11):

  | Workspace | Tabs |
  | --- | --- |
  | World | **Entity** · Project |
  | Clay › Scene | **Object** · Shot · Render · Project |
  | Clay › Process | **Render** · Shot · Project |
  | Clay › Draft, Post | **Node** · Shot · Output (Post) · Project |
  | Story | **Shot** · Project |
  | Episode | **Strip** · Output · Project |
  | Bin | **Asset** · Project |

- **The active tab** (Q18 → D217): picking a thing shows its tab (an object → *Object*, a node → *Node*, a strip → *Strip*); a tab the author
  picks stays until the next pick. Nothing picked: the first tab with something to show.
- **Project**: the name, the format and size cap (shown; the format is the project's from its making), the length a new scene starts with
  (moved from Clay's scene facts), the Look in use (a link to World › Look). Nothing of the app's (Settings stays the app's).
- **Shot**: the shot's description, words (`ShotWords`), length (moved from the header and the scene facts), its lines and voices, its
  view layers (K7a). The shot header keeps the picker, *final*, the modes and *Post ▸*.
- **Render** (Clay): the scene's frame size and rate (the header's menu, moved) and *Record ▶* with its seconds (moved from the left foot);
  in Process, Process's forms — Source, the still, the clip, the takes, the layers' performances (`FinalPanel`) — moved from its left
  column (Q17 → D217), which keeps the shot header and Process's foot.
- **Output**: Post's Output part (the final's size, rate) and Episode's delivery (CE5) — the same settings shown where the workspace is.
- Every test id the e2e reads stays on the moved part (`clay-inspector`, `draft-inspector`, `post-inspector`, `world-inspector` …).

## 3. The command search

- A **search box in the top bar**, beside the workspace tabs (Blender's F3 as a field the mouse reaches): a click (or Ctrl+K) opens its list
  under it; typing filters every command the open workspace reaches and the global ones, as the palette does now.
- A row shows the command, its shortcut and **where it lives** (the menu or the button that holds it: *Draft › Add ▾*, *right-click a node*),
  so the search also teaches the mouse place (D32). A command that cannot run now is listed greyed with its reason on hover (K7d's menus).
- The modal palette goes; `global.palette` focuses the box.

## 4. Adjust last

- The run forms already keep their values on the thing they make (proto02 Q16) and the Node tab is the node's form, takes and ▶ — the
  graph's *adjust last* exists. What is missing is the redo of an operator whose form is no longer on screen: a Fill ▶ from a face's
  right-click, *Make ▶* after the author picked another entity, a layer performed from the Story.
- **The last run's form stays at the foot of Properties**: when a generating operator runs from a run form (`RunForm`), the form registers
  itself with the thing it ran on (`frame/adjustLast.ts`: its label, the thing, the form part); when that form is no longer shown, Properties'
  foot shows *Last: Fill ▶ · the street's front 2* folded, and unfolded the same form with the values it ran with. Changing one and ▶ runs the
  same command on the same thing — a new take, where that operator's takes go. Nothing new is declared: the form is the one the operator has.
- An operator with no run form (a CPU verb: *Bake again*, *Lay a starter*) has nothing to adjust and shows nothing.

## 5. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K9a · the Properties frame** ✓ (§7) | `Properties.tsx` and the tab registry; every workspace's right column becomes Properties with its Inspector as the first tab (Object, Node, Strip, Shot, Entity, Asset), unchanged inside; the Project tab (the new scene's length moved there) | every right column is Properties; e2e green with the test ids kept |
| **K9b · Shot and Render** ✓ (§8) | the shot header's length, size · rate and description, the shot's words, lines and view layers move to the Shot tab; *Record ▶* and the size · rate to Render; Process's forms to Render (D217) | the shot settings live in Properties (07's *done when*) |
| **K9c · Entity** (D217) ✓ (§9) | World's Make form and the Clay mode's run forms (the set builder's, the shell's, the turn test) move into the Entity tab | World's run forms live in Properties |
| **K9d · Output** ✓ (§10) | Post's Output and Episode's delivery as the Output tab | — |
| **K9e · the command search** ✓ (§11) | the box in the top bar, *where it lives*, greyed with why; the modal palette retired | a command found and run with the mouse alone (e2e) |
| **K9f · adjust last** ✓ (§12) | `adjustLast.ts`; the foot of Properties | a Fill ▶ re-run from the foot with one change makes a new take (e2e) |

## 6. Questions

| # | Question | Recommendation | Waits |
| --- | --- | --- | --- |
| **Q16** | World's forms — Make's words, model tiles, framings and ▶; the Clay mode's set builder, shell and turn-test forms — **move into Properties' Entity tab** on the right (03 §7's World: *Library · Picture or Bench · Properties*), the left column keeping the entity's header, the mode switch and Clay's tabs? Or stay in the left column, Properties showing only the entity's facts and the picked creation? | **move them** (the target): one place for every setting; the 300 px column takes the forms already drawn for it (W14) | K9c |
| **Q17** | Process (Clay's old Performance column, hidden unless *Settings › Clay › Show Process*, kept as K3's fallback): **leave it as it is** in K9 — its forms not moved — and retire it in a step of its own once Draft and Post cover what it does? Or move its forms into Properties too? | **leave it, retire it later**: it is hidden by default and moving forms that will be retired is wasted work; 07's *done when* then reads *the run forms on the shown paths* | K9b |
| **Q18** | Picking a thing **switches Properties to its tab** (Object, Node, Strip), a tab picked by hand staying until the next pick? Or the tab always stays where the author left it (Blender's way), its body following the pick? | **switch on a pick**: the picked thing's settings are what the author reaches for; Blender's way leaves a picked node's settings behind another tab | K9a |

**Answered 2026-12-03** (the author): Q16 *move them*; Q17 *move its forms too* (Process's forms go into the Render tab — not the
recommendation); Q18 *switch on a pick* → **D217**.

## 7. K9a as built (2026-12-03)

- `frame/Properties.tsx`: `<Properties place tabs pick>` — the tab row (an icon and a word each, the hint on hover) over the active tab's
  body, the **Project** tab last while a project is open; a single tab draws no row. `activeTab` is D217's rule: the tab picked by hand at
  this pick, else the pick's, else the first; a hand-picked tab is kept per place (`clay.scene`, `clay.draft`, `post.graph`, `post.layers`,
  `story`, `story.shot`, `episode`, `world`, `bin`, …) until the pick's key changes.
- `<Pane>`: an inspector's frame — a pane inside Properties, its own `aside.w-insp` outside — with its classes and test id kept, so every
  inspector moved unchanged inside. A part reading a lazily loaded store exports its own wrapper: `SceneProperties` (StageParts — the pick
  is the selected object, camera, line or stage), `DraftProperties` (the picked node), `LayerProperties` (the composition's picked layer),
  `EpisodeProperties` (the picked strip); Story's (the Flow node, or inside a shot the level part), World's (the picked creation) and the
  Bin's (the picked thing, or a selection of many) read their stores where they are.
- Tabs as built: Clay › Scene and the animations bench **Object**; Draft and Post's graph **Node**; Post's composition **Layer**; Story
  **Story** (inside a shot **Shot**); Episode **Strip**; World **Entity** (its facts, the picked creation, Clay's selection and skeleton
  parts); the Bin **Asset**; each with **Project**. World's Edit (the Picture editor's own layer panel), Look and Sketches keep their own
  columns.
- **Project**: the project's name, its format (fixed at its making, with the draft tier first), the length a new scene starts with (moved
  here from Clay's scene facts, where the scene's own length stays until K9b), the size cap with the disk's free space, the folder.
- Tests: Vitest 889 (`Properties.test.tsx`: the tab rule, the row and the Project tab, a pane inside and a column outside); e2e 115/115 alone —
  *Properties*: Clay's column is Properties, the Object tab with the scene's facts and then the picked camera's editor, the Project tab
  sets the new scene's length (the project record follows), a new pick shows Object again. Screenshot `k9a-properties.png`. No server
  change (the offline suite as at `eca92f7`, 1055).

## 8. K9b as built (2026-12-03): Shot and Render

- **The shot header** keeps the shot (▾ the route's shots, *Start the scene again*), *final*, *no scene yet*, the modes and *Post ▸*.
- **Shot** (Clay's Scene, Draft and Process): the shot's name, its description, its length (its scene's timeline, seconds and frames —
  moved from the header and from the scene's facts, which no longer repeat it), the lines' check with *Extend to the lines* (F39), its lines
  (speaker, text, seconds or *not voiced*) and the words its pictures are told (`ShotWords`, which only Process showed before).
- **Render** in Scene: the scene's size and rate (the header's menu), its passes (*Render passes ▶* and their state, moved from the left
  foot, which is gone) and its **Still** (D186's form with its model cards, moved from the column's Still section — the column is Scene ·
  Motion · Camera). A command that opens Clay at the still (*Make it in Clay ▸*, Image's *From a stage*) shows the Render tab
  (`showTab(place, tab)`, held until the next pick).
- **Render** in Process (D217, Q17): Process's forms — Source, Still, Generate, Takes (`ProcessColumn`) — moved from its left column, which
  keeps the header and the foot (*Perform the owed layers ▶*, *Post ▸*). Process opens on Render; Draft on Node with Shot beside it.
- View layers stay in the scene's column (they are the scene's, listed with its objects); lines are edited on the Lines track as before.
- `useOpenScene` starts from the open scene once the stage store has loaded (a tab mounted later no longer says *reading the scene…*).
- Tests: Vitest 889; e2e 115/115 alone — *Properties* extended (the header without the length; the Shot tab's length, description and words;
  the Render tab's size, passes and still), the scenarios reading the moved parts go through the tabs (`propsTab`; `section('still')` opens
  Render). Screenshots `k9b-shot.png`, `k9b-render.png`, `k9b-process.png`.

## 9. K9c as built (2026-12-03): Entity

- **World › Make**: Properties' **Entity** tab is the Make form (the Sheet, the A-pose slots and candidates, the prompt with its framings,
  references, the Look, the camera, the model, the size, the preview, and its foot *Give … a look ▶*) followed by the entity's facts (the
  bin's count, the shots that use it, its versions, its voice, *Delete…*); the left column keeps the header (the entity, its version, what
  it still owes) and Make · Edit · Clay. A creation picked in the bin shows the **Asset** tab (its picture, roles, words and verbs);
  *Back to …* lets it go and Entity shows again.
- A selection a form's own verb makes (*Front*, *Back*, *Side* on a candidate, its right-click) is the command's target, not a pick
  (`useWorld.select(id, 'form')` — `binPick`): the form stays where the author works. Only a pick in the bin switches the tab.
- **World › Clay › Build** (Figure / Model / Set): the builder — the body and its fit, the shell's run form, the turn test's; a prop's
  model and height; a place's set builder with its faces, blocks and starters — is the Entity tab, then the facts. Skeleton, Poses, Bench
  and the line-up keep their panels in the left column and show their selection in an **Object** tab beside Entity.
- Where the forms are on the right (Make, Build), World's columns give Properties the width (`w-props-wide`: the left 240–280 px, the right
  340–400 px). Edit (the Picture editor's own panel), Look and Sketches are unchanged.
- Tests: Vitest 889; e2e 116/116 alone — *World's forms in Properties*: the Make form and the facts in Entity, the width, a picked creation's
  Asset tab and *Back to …*, Clay's Build in Entity (screenshots `k9c-make.png`, `k9c-build.png`); *an animation reference picked by
  hand* (a candidate's *Front* keeps the form) as before.

## 10. K9d as built (2026-12-03): Output

- **Post** (the composition): Properties' **Output** tab beside Layer — what the final was made at, the Post's grown size (D206), its
  delivery (the shot's rate, RIFE from the final's; its size), the composition's revision, the render's state and its render settings and
  output modules (AE5's form), *Play ▶* — moved from the column's Output section (the column is Draft · Voice and lip-sync · Snapshots).
  Post's graph mode keeps Node.
- **Episode**: the **Output** tab beside Strip — the cut's export (*Export for Resolve*, *Render the movie*, the draft), the movie's
  format and captions (CE5's delivery), one file at a time (EDL, FCPXML, SRT …), the last export and the newest movie — moved from the
  sequence inspector, which keeps the cut's facts, its checklist, *Update … changed* and the picked strip. An export that lands shows the
  Output tab (its *last:* line).
- Tests: Vitest 892; e2e 117/117 alone — the scenarios that render the movie, export, set the render settings and read the delivery go through
  the Output tab. Screenshots `k9d-post-output.png`, `k9d-episode-output.png`.

## 11. K9e as built (2026-12-03): the command search

- `frame/CommandSearch.tsx`: a box in the top bar after the workspace tabs (*Search commands…*). A click (or Ctrl+K, `global.palette`,
  *Search commands* in ☰) opens its list under it: the commands the open workspace reaches and the global ones; words typed narrow it
  (every word in the label, the id or the key), the ones that can run first. A row shows the command, **where it lives** — its workspace
  and its mouse places from its `placement` (*Clay · the column, right-click*), so the search teaches the mouse place (D32) — and its key;
  one that cannot run now is greyed with its `why` on hover and does nothing on a click. A run closes the list; a click outside or Escape
  closes it.
- The modal palette (`CommandPalette.tsx`) is gone; the keyboard map, the help overlay and `frame/AGENTS.md` name the search instead.
- The top bar never widens the frame now: the box gives way (120–220 px) and the chips shorten; below 1700 px the workspace tabs drop their
  `Ctrl+n` badges (the keys stay in the tooltips, rule 3) — found by the scenario's screenshot (the bar had pushed Properties off the edge).
- Not done: *where it lives* is the command's declared placement, not the exact menu path (*Draft › Add ▾*) — the registry does not record
  which menu holds a command.
- Tests: Vitest 892 (`CommandSearch.test.tsx`: the matching and the order, *where it lives*, a greyed row with its reason that does not
  run, a click that runs and closes); e2e 117/117 alone — *the command search*: a click opens the list, *add camera* narrows it to Clay's *Add
  camera* with its places, a click adds a camera to the scene. Screenshot `k9e-search.png`.

## 12. K9f as built (2026-12-03): adjust last

- `frame/adjustLast.ts`: the last run — `{ key, label, thing, Form }` — and which run forms are on screen. `RunForm` takes `adjust`: a click
  on an enabled button in its foot remembers it (not from the foot's own copy: that run is the last already, and remembering it again
  remounted the foot under the click — found by the e2e); a form on screen with the same key keeps the foot empty.
- **Properties' foot** (every workspace): *▸ Last: Fill ▶ · the street's set* while that form is not on screen; unfolded, the same form
  for the same thing — its values are the thing's own (kept on it as they change) and its ▶ runs there, never on the open entity; ✕
  forgets it.
- Wired (each ▶ bound to its thing — `fillSet`, `makeShell` and `testAnimRef` take a target now):
  - **Fill** (a set's paint form): its ▶ fills that place's filled faces again — a new take of each, as *Fill this face ▶* — or the set
    when none is filled yet (*Fill what the picture never saw* fills only the unfilled);
  - **the shell** (a character's mesh form): *Make …'s shell ▶*;
  - **the turn test**: *Test … again ▶*;
  - **a layer's performance** (Process › Render): the form's own ▶ names its final and layer.
- Not wired: World's Make form (not a `RunForm`: its ▶ is the form's own foot and the form is the Entity tab), the set's fit (*Build the
  set ▶* reads the open place's picture and camera), the plate's run form and the matte (no ▶ of their own in the form), the Node tab
  (the node's form, takes and ▶ already are its adjust last).
- Tests: Vitest 894 (`adjustLast.test.tsx`: remembered on a run, the foot empty while the form is shown, folded, unfolded, forgotten; the
  foot's copy neither counts as shown nor remembers again); e2e 118/118 alone — *adjust last*: a starter street's Fill ▶; on another place the foot
  says *Last: Fill ▶ · …'s set*; unfolded, the Fills' expand changed (kept on the first place) and its ▶ fills the first place's six faces
  again (six new textures), the open place untouched. Screenshot `k9f-adjust.png`.
