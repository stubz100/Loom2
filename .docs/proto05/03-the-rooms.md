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
| **6** | **Making is never on its own page.** One bar under the picture: the words, the model, how many, *settings ▸*, the time it costs, *Make* | B2, B3 |
| **7** | One word for one thing: the [dictionary](08-dictionary.md) is the list, and a test refuses the retired words in labels | B8 |

The author's two rules (D269) hold unchanged. *settings ▸* opens the whole list of the model's settings in place, folded in groups, and what
was changed from the default is marked. No button starts two models in a row.

## 2. Storyboard

Three views of one room: *Sketches · Board · Cast*. Double-click a picture in any of them and it opens in the editor.

### Sketches, the wall for prototyping

![The sketches](img/new-sketches.png)

Where work begins. Every picture made or brought in for the project that is not on the board, large, in its own shape, newest first. The making bar is below. An empty project opens **here**,
with the cursor in the words. That is the whole start sheet.

- **Keep** puts a picture on the board; a kept one stays visible here with its number.
- *More like this*, *Change by words*, *Another angle* add sketches beside the one they came from.
- Sketches can be piled together by hand, tagged, and thrown away many at once.

### The board

![The board](img/new-board.png)

The keyframes in the order of the story, large, dragged into order, and drawn larger or smaller like in a comic. Each shows its framing, cropped where the page needs it; hovering shows the whole picture. On the right the picked
keyframe: what happens, its line, how long it holds, who is in it.

### A picture, opened

![A keyframe](img/new-keyframe.png)

PhotoCraft's arrangement around loom2's own editor. The picture has its own shape; the bright part is the framing. What it adds to PhotoCraft:

- **the making bar**, for the whole picture or for the selection. It lists the basis pictures that go along and the time they add;
- **a click on something in the picture** offers what one can do with it: *Add to the cast*, *Make this one Joe*, *Change it*, *Take it out*, *Onto its own layer*;
- **Picture · Clay · Both**, over the same frame;
- the **Cast** beside the layers, to drag from;
- **Sketches** made for this keyframe, beside *Layers* and *History*. A click puts one in.

### The same keyframe, its clay

![A keyframe's clay](img/new-clay.png)

Only for the keyframes that want one. The tools on the left change to those of the clay; everything else stays where it was. *Both* lays the picture over the clay, so one sees whether they agree. The bar
draws a new picture over it, led by the grey clay or by the clay in its own colours ([09 §4](09-consistency.md)). No timeline here.

The first arrangement can be copied from another keyframe, set by hand over the picture, or read from the picture where that proves to work (T1).

### The cast

![One member of the cast](img/new-cast.png)

One member: every keyframe they are in, side by side; their **basis** pictures, chosen by hand; their clay, turned to any side to take a basis picture from; and what can be made **when it is needed**: more
pictures, another angle, a standing pose, a 3D body, a skeleton, mouth shapes. Today these are eight marks reading "5 to go". Here they are offers. A place offers its set, its
sides, a sky and a picture all round; a prop its 3D model from one picture or four.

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
