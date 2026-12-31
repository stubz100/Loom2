<!-- markdownlint-disable MD013 -->
# 03 · The rooms

The mock-ups are drawings of an idea ([mock/rooms.html](mock/rooms.html)). Names, places and proportions are for the author to change.

## 1. What is the same in every room

```
┌ menu bar · every command by name ────── Storyboard | Shot | Episode · Bin ─ search · queue · engine ┐
├ the options of the tool in hand ───────────────────────────────────────────────────────────────────┤
│ tools │                    the picture, as large as it can be                    │ Properties      │
│       │                                                                          │ then what it is │
│       │                                                                          │ made of         │
├───────┴── making (Storyboard) or the timeline (Shot, Episode) ────────────────────────────────────────┤
└ the board, always there: click a keyframe and you are on it ──────────────────────────────────────────┘
```

Seven rules, so that the rooms do not grow apart again:

| | Rule | Cures |
| --- | --- | --- |
| **1** | One thing in the middle: a picture, a shot or the episode. Never a list or a form. Node graphs open over the room when asked for | B1, B5 |
| **2** | **A menu bar with every command**, sorted by what it is about. A right-click menu holds a short choice of the same commands, at most about ten, and never the only door | B7 |
| **3** | What cannot be used on the thing picked is left out of a right-click menu. In the menu bar it is grey and says why | B7 |
| **4** | Tools on the left, their options above, what is picked on the right. Always | B5, B6 |
| **5** | The board's strip is under an open picture and in Shot. It is how one moves through the story. No shot rail, no shot menu, no tree | B5 |
| **6** | **Making is never on its own page.** One band under the picture, folded to a selector or open in three columns ([§2, the band](#the-band-making)): the words, the model and its settings, everything else, the time it costs, *Make* | B2, B3 |
| **7** | One word for one thing: the [dictionary](08-dictionary.md) is the list, and a test refuses the retired words in labels | B8 |

The author's two rules (D269) hold unchanged. The band shows every setting of the model in its second column, and says how many of them were changed
from the default. No button starts two models in a row.

**What stands at the right** (rule 4) is one column with tabs, and one of them is *info* wherever a picture can be picked (D303): how it was made. Its words as they were typed, the model, the seed, the size, the pictures it was made from with who
they show, its look, the clay behind it, and in one fold every other setting with the value that ran. From there one goes to a picture it was made from and back, copies the words or the seed, or takes *More like this*. For a 3D body or a 3D model it is the same.

## 2. Storyboard

Three views of one room: *Sketches · Board · Cast*. The pencil in a picture's corner, or a double click, opens it in the editor (D301).

### Sketches, the wall for prototyping

![The sketches](img/new-sketches.png)

Where work begins. Every picture made or brought in for the project that is not on the board, large, in its own shape, newest first. The band is below. An empty project opens **here**,
with the cursor in the words. That is the whole start sheet.

- **Keep** puts a picture on the board; a kept one stays visible here with its number.
- *More like this*, *Change by words*, *Another angle* add sketches beside the one they came from.
- Sketches can be piled together by hand, tagged, and thrown away many at once.

### The band: making

Since 2026-12-30 (D298, the author after their first own project with it). It stands at the foot of all three views and of an open picture.

- **Folded** it is a selector and nothing else: *Picture · Place · Character · Prop*. A click on one opens it, a second click folds it. Under the Sketches it starts open; the board, the Cast and an open picture need the room, there it starts folded.
- **Open** it has three columns of one fixed height, each scrolling by itself:

| 1 · the prompt, nothing else | 2 · the model | 3 · everything else, in parts that fold |
| --- | --- | --- |
| *Text*, *Tree* or *JSON*; `@` names somebody of the cast; the prompt as it is sent | which model, its sampling, LoRA files; shape, size, how many | *Basis pictures*: the chosen ones, only if there are any, above a small Bin to choose from · *Look* · *Clay behind it* |

- **Each of the four is its own form**: words, basis pictures, shape and settings are kept apart. A *place* is the background only, so nobody can be put into it (D271). A *character* and a *prop* are one alone; a row *shown* (portrait, full body, from the back …) writes how it is shown into fields one sees and can change.
- **Camera, light and style** are fields of the Tree and stand only there.
- *Make*, the time, and whether the basis pictures are too many for the card stand beside the selector, always in view.
- **The runs** of the picked kind stand there too, the newest first: one small picture for every press of *Make* with other fields (D302, [13](13-runs-and-names.md)). A click fills the fields exactly as they were.
- **What the model is told for a name** is chosen at the name over the basis pictures; a place begins as *the place in image 3*, because its name was painted as a sign. *With its picture's seed*, beside a place, keeps it as it is there.

### A picture, looked at large

A small icon in a picture's corner opens it over the room (D299): the wheel zooms, a drag moves it, *Fit* and *1:1*, the one before and after, and beside it its size, model, seed, words and what it was made from. A button puts it into a window
of its own. Nothing is changed there; *Edit* opens it in the editor (D301). It is on the Sketches, the board, the Cast, the looks and the band; the rest of loom2 can have it later.

### The board

![The board](img/new-board.png)

The keyframes in the order of the story, large, dragged into order, and drawn larger or smaller like in a comic. Each shows its framing, cropped where the page needs it; hovering shows the whole picture. On the right the picked
keyframe: what happens, its line, how long it holds, who is in it.

### A picture, opened

![A keyframe](img/new-keyframe.png)

PhotoCraft's arrangement around loom2's own editor. The picture has its own shape; the bright part is the framing. What it adds to PhotoCraft:

- **the band**, folded to its selector until it is wanted. What changes this very picture is the tab *change* at the right;
- **a click on something in the picture** offers what one can do with it: *Add to the cast*, *Make this one Joe*, *Change it*, *Take it out*, *Onto its own layer*;
- **Picture · Clay · Both**, over the same frame;
- the **Cast** beside the layers, to drag from;
- **Sketches** made for this keyframe, beside *Layers* and *History*. A click puts one in.

### The same keyframe, its clay

![A keyframe's clay](img/new-clay.png)

Only for the keyframes that want one. The tools on the left change to those of the clay; everything else stays where it was. *Both* lays the picture over the clay, so one sees whether they agree. The bar
draws a new picture over it, led by the grey clay or by the clay in its own colours ([09 §4](09-consistency.md)). No timeline here.

The first arrangement can be copied from another keyframe, set by hand over the picture, or read from the picture (T1 passed; built in 3b, [12](12-the-clay.md)).

**The picture onto its place** (3e): with the place picked, *Cast a picture on it* lays the keyframe's picture, without whoever stands in it, on the walls, the ground and the blocks. It stays with the place, for every keyframe and the Cast. From any
camera the place is then a basis picture of its own.

### The cast

![One member of the cast](img/new-cast.png)

One member: every keyframe they are in, side by side; their **basis** pictures, chosen by hand; their clay, turned to any side to take a basis picture from; and what can be made **when it is needed**: more
pictures, another angle, a standing pose, a 3D body, a skeleton, mouth shapes. Today these are eight marks reading "5 to go". Here they are offers. A place offers its set, its
sides, a sky and a picture all round; a prop its 3D model from one picture or four.

At the right are the tabs *words*, *parts* while the clay shows, and *info* (D303). The words of somebody were gone from the right as soon as their clay or a look was opened; now they are always one click away, and when nothing is written about somebody it says so.

## 3. Shot

![A shot](img/new-shot.png)

This one room takes in Clay's timeline, Draft, Post and Frames.

| Track | Comes from today's |
| --- | --- |
| Keyframes, held at their moments | shot keys (D246) |
| Camera, figures, props, lights: keys, motions, paths | Clay › Scene's timeline |
| Clip, with its takes | Draft's output |
| Face, lip-sync, detail, repair, widen, clean up, layers, masks | Post's layers |
| Frame fixes: painted, cloned, held, replaced, made again | Frames, written back to a clip today |
| Colour | Post's adjustment layers |
| Lines and sound | Story's lines, Episode's sounds |

- **The viewer shows one of four:** *Keyframes · Clay · Clip · Finished*, and can compare any two.
- **Tools follow what is shown:** posing and camera tools on the clay; brush, clone and masks on the clip. A stroke on a frame of the clip *is* a frame fix. There is nothing to open
  and nothing to write back.
- **Open as a graph** (BQ3) lays the shot's steps over the room as nodes, to look at and to edit: today's node editors. The tracks and the graph are the same thing, so a change in one shows in the other.
- **Folding:** a track opens to its keys and curves, as in EffectCraft. Tracks that hold nothing are not drawn.
- **When something above changes** (a keyframe, the clay), the clip below is marked as made before it, as today (D178, D204). Nothing is remade by itself.

## 4. Episode

![The episode](img/new-episode.png)

Today's Episode, which already follows FilmCraft, with two changes: the board is the guide track at the top, and the cut can be **filled from the board** at
any time. Keyframes without a clip are held for their length and drawn hatched. *Newer takes* says which shots have changed since.

## 5. The Bin

It stays (the author, BQ1): **everything the project holds, in one place.** It stands beside the three rooms, not in their line, because nothing has to pass through it.

- Left the tree with small pictures and numbers, as built for D268: *Sketches (48) · Board (8) · Cast (5) · Clips (12) · Sounds (6) · 3D models (4) · Trash*. Right the things, large, with
  search, tags and filters.
- The same tree opens as a drawer in every room, for dragging from.
- Each thing shows where it is used, and opens there.

The Sketches wall is the Bin's *Sketches*, shown larger and with the making bar. One store, two windows onto it.

## 6. The menu bar

The commands of today sorted into names one can guess. This is where each is **found**; most have a button or a tool as well.

| Menu | Holds |
| --- | --- |
| **File** | new, open, keep / take off the board, import pictures / clips / sound / 3D models, export (PNG, PSD, PDF of the board, movie, EDL, FCPXML, subtitles, Resolve), notes, models and engine, settings |
| **Edit** | undo, redo, cut, copy, paste, fill, transform, keys |
| **Image** | size, crop, rotate, adjustments, filters, enlarge |
| **Layer** | new, group, mask, merge, order, adjustment layers |
| **Select** | all, subject, by words, by a click, refine, grow, invert |
| **Make** | from words, vary, change by words, fill, extend, refine, another angle, over the clay |
| **Cast** | add from the selection, use here, basis, side by side, redo in keyframes, versions, body, model, set, voice |
| **Clay** | add, arrange, copy from another keyframe, ground and sky, surfaces, camera, poses, read from the picture |
| **Motion** | ways to a clip, takes, keys, paths, motions, finishing, frame fixes, render |
| **View** | zoom, guides, framing, compare, clay over picture, graph, Bin drawer, queue, parts of the window |
| **Help** | search, keys, what's new |
