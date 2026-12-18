<!-- markdownlint-disable MD013 MD033 -->
# 04 · The proposal: many doors, one room

The layers stay (D157, D197, D204, D222), and so do Properties, the Bin and the commands. What changes is the doors: which exist, what they
are called, what each offers. Nothing here names a task (G7, D210): every new verb converts one kind of thing into another (a picture into a
shot's still, a clip into a shot's take), whatever the content.

## 1. Seven principles

1. **Many doors, one room.** Each thing — a picture, an entity, a shot, a shot's draft, its Post, a cut — has one room where it is made and
   changed. Any number of doors lead there, and every door says the room's name (*Open in Clay › Draft*, never *Open in Performance*).
2. **A thing carries its verbs.** One menu per kind of thing (picture, clip, 3D model, entity, shot, take), the same in the Bin, an entity's
   bin, Sketches, the Dock, the storyboard, the rail and Properties. A place only puts its likely verb first.
3. **Every result shows its ways in.** The empty state of a shot's draft, a finished shot, a cut, an entity and a picture lists the ways to make
   it as tiles, each with what it needs (✓ / ✗ and why, one line) and its cost — so the second, third and seventh way are seen, not stumbled on.
4. **Any material, at any level.** A picture can be a shot's still, one of its keys or a new shot; a clip can be a shot's take or a new shot;
   several pictures can be several shots. Each conversion is a verb on the material and lands in the room (Clay › Draft, Story).
5. **One name per thing and per place.** A word sheet ([§3](#3-the-word-sheet)); a check in CI fails on a retired place name in a label or a
   visible string.
6. **The tabs follow the work** (UQ1), and the search reaches every place: a command of another place is listed as *in Clay › Draft* and goes
   there before it runs.
7. **Every way in is walked by a test.** Each route of [02](02-workflows.md) §3 gets an e2e scenario driven with the mouse from its door to its
   room, so a route cannot quietly land on the wrong screen again (WF3).

## 2. The changes

### 2.1 Start (WF1, WF21)

A sheet like *Models & engine*, opened by an empty project and by *Project ▾ › Start…*. Tiles with an icon and a few words; each tile's ?
carries the explanation (rule 11).

```
┌ Start ─────────────────────────────────────────────────────────────────────────┐
│  MAKE                                   BRING IN                                │
│  [✎ a picture from words]  [☺ a character] [⌂ a place] [▣ a prop]               │
│                                         [⇪ pictures or clips…]                  │
│  SHOTS                                                                          │
│  [≡ write the shots]  [▦ shots from pictures…]  [▶ a shot from a clip…]          │
│  [◳ a shot in a 3D scene]  [◆ a shot from keys]                                 │
│  CONTINUE   last: 2 · Mara waits (Clay › Draft) · owed: Mara's A-pose back, voice │
└─────────────────────────────────────────────────────────────────────────────────┘
```

*Write the shots* opens Story with the beats list (*Notes…* gains the beats and *Make the Flow from the beats ▶*, WF21). *Continue* is the last
room and the readiness lines' owed items — the way back into a project after a break.

### 2.2 One menu per kind (WF4, WF8, WF13, WF22)

A module of menu builders (`frame/thingMenus.ts`): `pictureMenu(asset, here)`, `clipMenu`, `modelMenu`, `entityMenu`, `shotMenu`, `takeMenu`.
Every place that shows the thing calls the builder; `here` puts the place's likely verb first (as `verbsHere` does today for the drawer) and
nothing else changes. The picture menu, for example:

| Group | Entries |
| --- | --- |
| here first | e.g. in Clay: *Add to the stage (image plane / a set from it)*; in Edit: *Add as a layer*; in an entity's bin: *Make it the hero* |
| open | *Open where it belongs ▸*, *See it large*, *Open in Edit*, *Open in Frames* (a clip) |
| make from it | *New angle…* (renamed *From another angle…*), *Variations*, *Re-run*, *Upscale…*, *Select subject…*, *Make a 3D prop…*, *Motion test…* |
| **for a shot ▸** (new) | *the still of ‹open shot›*, *a key of ‹open shot› at the playhead*, *a new shot from it*, *the start / end of ‹open shot›'s clip* |
| for World ▸ | *Make a character / place / prop from it…*, *Add to ‹entity› ▸* (hero, reference, candidate, A-pose, set picture, mouth) |
| keep | *Move to*, *Tag…*, *Duplicate*, *Pin for compare*, *Reveal in folder*, *Trash* |

The clip menu has *for a shot ▸ the take of ‹open shot› · a new shot from it · the start of a shot's extension*, *To the cut (at the playhead)*,
*Open in Frames*, *Into Post as a layer*. The shot menu is one list for the storyboard card, the Flow node, the Clay rail chip and the headers.
One shot header component serves Clay, Post and Story's inside view (WF8).

### 2.3 Material into shots (WF5, WF19) — after UQ2

- **A picture into a shot**: the verbs above; a key's *Its pictures ▸* gains *From the Bin…* (a pick, as *Add image plane…* picks today); the shot's
  still accepts any picture (the frame slot of D125). The picture keeps its home and lineage; the shot records it as a still from outside its clay
  (a stamp, so the Draft's starters can say *the still is not of the clay*).
- **Shots from pictures…** (Bin, several selected; Story's *＋ New shot ▾*): one shot per picture in the selection's order, each a new scene with
  the picture as its still (or its first key), after the open shot. The storyboard then plays them (C4) — an animatic from drawings in one step.
- **A clip into a shot**: *the take of ‹shot›* and *a new shot from it* outside Process (the server route `anim.toShot` uses exists); the clip
  becomes the shot's output for Post and Episode.
- **The shot's place**: an empty stage offers *Lay ‹place›'s set* (or *Build it in World ▸* while the place has no set).

### 2.4 Starter tiles (WF11, WF12)

Clay › Draft's empty state, and *＋ Add a way ▾* on a draft that has nodes (UQ3): the starter's nodes land beside the existing branches, which
are left as they are, and *Use as the graph's output* picks the branch Post reads:

```
 ┌ One pass ────────┐ ┌ From a still ─────┐ ┌ From a sketch ───┐ ┌ From keys ───────┐
 │ scene ✓          │ │ still ✗ — Make it │ │ sketch layer ✗   │ │ keys ✗ — Shot key│
 │ passes → Redraw  │ │   in Render ▸     │ │   — New sketch…  │ │   on the timeline│
 │ → clip from depth│ │ picture → clip    │ │ strokes → clip   │ │ keys held → clip │
 │ ≈ 2 min ▶        │ │ ≈ 1 min ▶         │ │ ≈ 2 min ▶        │ │ ≈ 2 min ▶        │
 └──────────────────┘ └───────────────────┘ └──────────────────┘ └──────────────────┘
   … with the clay's depth · Layered · From a clip (new: a Bin clip as the take) · Empty
```

A ✗ is a button to what is missing. The same tiles, with their own needs, are the empty states of Post (*From the draft*, *From a Bin clip*),
Episode (*Assemble from the Flow*, *Make in one pass*, *An empty cut*) and an entity (*From words*, *From a picture*, *From a sketch*).

### 2.5 Reach (WF10, WF15, WF26)

- The search lists matches in two groups: *here*, and *in other places* (*New shot — in Story*); choosing one navigates, then runs.
- Frames gets *Open a clip…*: a picker of the shots' drafts and outputs and the Bin's clips.
- A queue row reads what it makes and for whom (*Mara · a look · Klein 9B*), with the result's thumbnail when done.

### 2.6 Names and broken doors (WF2, WF3, WF6, WF9, WF14, WF16–WF18, WF20, WF24, WF25)

Re-point every route into Process at Draft (*Set as the still of ‹shot›* → Draft's *From a still* with that picture; *Play* → the Bin's loupe);
*Make frame in Image* → *Make the shot's still from words* in a make column scoped to the shot; *Animate from an image* → the Start tile *a shot
from a picture…* (a pick, then the shot). The rest are renames and layout fixes listed in [03](03-register.md).

## 3. The word sheet

| Word | Means | Not |
| --- | --- | --- |
| entity | a character, prop or place in World; its **versions** | profile, cast |
| picture | any still; a **sketch** is a picture in World › Sketches | frame (except a clip's frame), image (as a place) |
| shot | one camera's piece of the story; it has one **scene** | performance |
| key | a shot key (a picture or the clay at a frame) | |
| still | the shot's one picture that a clip can start from | frame |
| **draft** | the shot's clip as Clay › Draft makes it (a graph) | process, performance, take (a take is one run of a node) |
| **Post** | the finishing of the draft (composition and its graph) | final (as a place), composition (as a noun on screen) |
| **output** | what the shot gives Episode (Post's render, else the draft) | final, finals |
| final | only the mark *the shot is final* | |
| cut | Episode's edit; the **movie** is its render | |

## 4. The plan

| Wave | What | Fixes | Needs | Done when |
| --- | --- | --- | --- | --- |
| **WD0** | names and broken doors: re-point Process routes, *Make frame in Image*, *Animate from an image*; the 20 commands and visible strings; Post's and Episode's empty states; Clay with no shot; Story's ledger; status marks; leftovers; toasts; a retired-name check in CI | WF2, WF3, WF6, WF9, WF13, WF14, WF16–WF18, WF20, WF24, WF25 | nothing | the check passes; e2e: each re-pointed route walked by the mouse |
| **WD1** | one menu per kind; one shot header; Sketches on Properties | WF4, WF8, WF22 | nothing | the same entries for a picture in Bin, entity bin, Sketches, Dock (a Vitest per builder; an e2e per place) |
| **WD2** | material into shots, starter tiles, the shot's place in Clay, alternatives per UQ3 | WF5, WF11, WF12, WF19 | UQ2, UQ3 | e2e: six pictures → six shots → the storyboard plays; a clip → a shot → Post; a draft started from each tile |
| **WD3** | Start, the tab order, the beats | WF1, WF7, WF21 | UQ1, UQ4, UQ6 | an empty project shows Start; every Start tile walked by e2e |
| **WD4** | reach: search across places, Frames' *Open a clip…*, queue rows | WF10, WF15, WF26 | nothing | e2e |
| **WD5** | the walk again: a click-through for the author (as [proto01_UI2 10](../proto01_UI2/10-trying-the-new-ui.md)) over four routes — clay-first, picture-first, clip-first, keys-first — with clicks counted against [02](02-workflows.md) §2 | — | WD0–WD4 | the author's click-through |
| WD6 | optional, after UQ5 / UQ7: Process retired (its Speaking and Extend as Draft nodes), Edit's own door | WF2 (end), WF23 | UQ5, UQ7 | — |

**2026-12-18:** WD0's doors and names (WF2, WF3, WF6, WF13, WF14, WF16, WF20, WF25) and WD2's material into shots and starters (WF5, WF11,
WF12) built after UQ2 → D259 and UQ3 → D260; the rest of each wave open — [00](00-README.md) § Status.

WD0, WD1 and WD4 need no decision and touch no GPU path; WD2 adds two server verbs (a key's picture from the Bin, a still from outside the
clay) and one route test per tile. No wave runs a GPU job except the rig check of WD2's starters (rule 10: one at a time).

## 5. Risks

- **Menus grow.** One menu per kind means the Sketches tile goes from 4 entries to ~20. Groups and submenus (*for a shot ▸*, *for World ▸*) keep
  the top level near today's Bin menu (16).
- **A still from outside the clay** breaks D197 §4's promise that every shot's clip descends from its clay (G1: nothing the tool cannot
  recreate). The stamp in §2.3 keeps it visible; UQ2 decides.
- **Renaming keys** (UQ1) costs the author's muscle memory; the old chords could stay as alternates for a while (D72's `alt`).
