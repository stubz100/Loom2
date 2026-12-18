<!-- markdownlint-disable MD013 MD033 -->
# 01 · The app as it stands

At abce660 (2026-12-18). What a person sees, place by place, and what each place makes. The structure is D157 (UI2) as reshaped by D197
(proto02: World = Make · Edit · Clay, Clay the shot bench), D204 (Post), D210/D211 (graphs, levels), D217 (Properties) and D222 (Frames).

## 1. The frame

Top bar: **☰** (Models & engine, New document…, Settings, Commands and keys, Search, dock, theme, density, Quit) · **Project ▾** (New, Open,
Notes…, Close, Recent) · the seven tabs · the command search · four chips (engine, jobs, disk, weights). Under the layers, the **Dock**: *Queue*
and *Bin* (the Bin's drawer, with the "verbs of where you are"). The right column of every place is **Properties** (context tabs, then Project).

## 2. The seven places

| Tab (key) | Left | Centre | Right (Properties) | What it makes |
| --- | --- | --- | --- | --- |
| **World** (Ctrl+1) | rail: Characters · Props · Places │ Look · Sketches; the entity header (name ▾, version ▾, readiness line); Make · Edit · Clay | the version's bin (filters: hero, references, A-pose, set, model, candidates) | Entity (the sheet, Make's form, the mouth chart, ▶ *Give ‹name› a look*), Asset | entities and their pictures; with Clay: the body, skeleton, shell, poses (character), the set (place), the model (prop); Look: styles; Sketches: free pictures and motion tests; Edit: the image editor |
| **Clay** (Ctrl+2) | shot rail on top; rail: Shot · Animations; the shot header (shot ▾, Scene · Process · Draft, *Post ▸*); Scene's long column (Figures, Sets, Props, Blocks, Meshes, Lights, Scatters, Image planes, Cameras, View layers, Templates, Motion, Poses…) | the 3D viewport over the timeline (keys, lanes, curves) — or Draft's stack, viewer and node editor | Object · Shot · Render | the shot's scene (blocking, keys, animatic, passes, a still); the shot's **draft** (a graph: one pass, from a still, from a sketch, from keys, from keys with depth, layered, empty); the animation library |
| **Post** (Ctrl+3) | shot rail; shot ▾, *◂ Clay*; Composition · Graph; Draft, Colour, Voice and lip-sync, Snapshots; *Render the finished shot ▶*, *Mark the shot final ✓* | the viewer over the layer timeline — or the Post graph | Layer · Output | the finished shot: steps as layers (Detail, Repair, Widen, Face, Lip-sync, Clean up, Colour…), the render |
| **Frames** (Ctrl+7) | Sessions | the frame bench | Session | frame-by-frame fixes: paint, clone, frame ops, make again here, the mouth; written back where the clip came from |
| **Story** (Ctrl+4) | storyboard strip on top (cards, *＋ New shot ▾*, *Play*); the shot header (description, lines, scene, cast, performance, final, animatic); Variables; Shot templates | the Flow (Canvas · List): Start, Shot, Choice, Condition, Action, Hub, Jump, Note; a shot's double-click opens its level (Scene · Lines · Draft · Post · Output) | Story | the story's graph, shots and their order, lines and voices, sequences, templates |
| **Episode** (Ctrl+5) | Finals (ticks, *Make in one pass…*), Cuts, Shots, Sound, Clips; *Assemble from the Flow…* | the cut (FilmCraft: tracks, tools, transitions, captions, markers) | Strip · Output | the cut, the movie (MP4), EDL / FCPXML / SRT, Resolve |
| **Bin** (Ctrl+6) | search; the homes' tree (World › Characters · Props · Places · Sketches; Shots › each shot; Imports; trash) | the home's grid (all · pictures · clips · audio · models) | Asset | nothing of its own — it stores, finds, moves, and starts things elsewhere |

Places by URL: `#world/<class>/<id>/<v>[/clay[/skeleton|poses|bench]]`, `#clay/library`, `#clay/shot/<id>[/process|/draft]`, `#post/<id>`,
`#frames`, `#shots` (Story), `#episode`, `#bin`.

## 3. The results someone can make

| | Result | Where it is made | Where it ends up |
| --- | --- | --- | --- |
| R1 | a picture | World › Sketches (words), World › Make (an entity's look), World › Edit (inpaint, outpaint, instruct, refine, upscale, by hand), Bin (*New angle…*, *Variations*, *Re-run*), Clay › Render › Still, Frames (*Open the frame in Edit*) | the Bin home of what it belongs to |
| R2 | an entity ready for Clay | World (sheet, hero, references, A-pose, voice, mouth chart; Clay: body, shell, skeleton, poses / set / model) | `bin/world/<class>/<name>/<v>` |
| R3 | a shot | Story (storyboard, Flow), Clay (shot rail ＋, header) | the Flow and the storyboard |
| R4 | a shot's clip (its draft) | Clay › Draft (seven starters), Clay › Process (when shown), Episode (*Make in one pass…*) | `bin/shots/<shot>` |
| R5 | the finished shot | Post (composition or graph), Frames | the shot's output |
| R6 | the episode | Episode (cut, assemble, multishot) | the movie, the exports |
| R7 | an animation | Clay › Animations (the bench) | the project's / my library |
| R8 | a motion test, a free clip | World › Sketches › Motion test | `bin/world/sketches` |

## 4. How the places link

```
 World ──(entity used in shots: a link)──────────────────────▶ Story
 World › Make ◀──(Frame the … in Make ▸, readiness chips)── World › Clay
 Story ──(Open in Clay ▸, double-click: the shot's level)──▶ Clay ──(Post ▸)──▶ Post ──(◂ Clay)──▶ Clay
 Story ──(Make frame in Image)──▶ World (whatever World last showed)        Story ──(Make clip in Animate)──▶ Clay › Process
 Clay › Draft node · Post layer · Bin clip ──(Open in Frames)──▶ Frames ──(Write back)──▶ where it came from
 Episode › Finals ──(click a shot)──▶ Post      Episode ◀──(a Bin clip dragged on a lane)── Bin
 Bin ──(Open where it belongs ▸)──▶ World / Clay / Post      Dock › Queue ──(Go to origin)──▶ the job's place
```

Every place but Frames can be opened with nothing picked and says so; Frames cannot start a session itself (WF10).

## 5. What holds

- **Every action is a command with a mouse home** (D32): 829 commands registered; placements — 583 in right-click menus, 275 in panels, 274 in
  Properties, 147 on toolbars; 196 carry a key. The search and the help read the same list.
- **One right column**, Properties, in every place (D217), with the Project tab last and *Nothing selected.* when the place has nothing of its own.
- **The Bin is the one store**: every thing has a home named after what it belongs to (`bin/world/character/Mara/v1`, `bin/shots/<shot>`), with
  *Open where it belongs ▸* from any tile and *Go to origin* from any job.
- **Readiness is visible**: World's readiness line (✓ hero · ○ A-pose front · – voice … *3 to go*), each owed item a button to where it is made.
- **Runs show their cost** before they run (*Give Mara a look ▶ ≈ 4 min*, *Render the stale ▶ · 8 nodes · ≈ 2 min on the GPU*), and the forms
  show every parameter (G2).
- **The shot rail** is the same strip in Clay and Post, so moving between a shot's scene, draft and Post keeps the shot.
- **Drops say what they will do** on the ghost (D71) — the Bin's tiles onto Clay's stage, Edit's canvas, Process's slots, Episode's lanes.

The proposal keeps all of this. Its changes are about which doors exist, what they are called, and what each door offers.
