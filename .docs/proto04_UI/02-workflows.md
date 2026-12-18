<!-- markdownlint-disable MD013 MD033 -->
# 02 · The workflows: every way to a result, as it is today

Walked on the e2e build ([00](00-README.md) §Method). **State** marks each route: **works** — reachable with the mouse and does what it says;
**hidden** — works but only through a door a person would not find (a stale name, a hidden mode, a menu of another place); **broken** — the door
exists and leads nowhere or to the wrong screen; **missing** — the code has the pieces, no door joins them.

## 1. Where people start

A storyboard artist, a writer, a 3D blocker and a photographer start from different material. loom2 should take each of them to a finished shot.

| Starts from | Natural first step | Where loom2 takes it today |
| --- | --- | --- |
| words (an idea) | a picture from words | World › Sketches (the pen icon at the foot of World's rail) — **works**, hard to find (WF1) |
| a script / beats | the shots in order | Story › *＋ New shot* — **works**; the beats editor and *Make the Flow from the spine…* have no place on screen since D255 — **missing** (WF21) |
| a character idea | an entity | World › *New entity…* — **works**; from a picture: four names for one verb (WF13) |
| pictures they already have (drawings, photos, a storyboard) | shots from them | **missing**: a picture cannot become a shot's still or key except through Story's *Make frame in Image* (**broken**, §3.1) (WF5) |
| a clip (a motion test, stock, a phone video) | a shot from it, or straight into the cut | into the cut — **works** (drag onto an Episode lane); as a shot's take — **hidden** (Process only) (§3.2) |
| a 3D layout | a scene, then a clip | Clay — **works** (the main road, §2) |
| a drawing over the frame | a clip from the drawing | Clay › sketch layer → Draft *From a sketch* — **works** |
| a few key pictures | a clip that holds them | Clay › shot keys → Draft *From keys* — **works**; the keys' pictures only from the shot's own clay (WF5) |
| a voice line / sound | a speaking shot | Story › lines and voices → Post › Lip-sync, Frames › the mouth — **works** |

## 2. The main road: clay first

The route D197 designed and the e2e suite drives. A shot of *Mara waits* on *The quay*:

| # | Step | Where | Clicks (mouse) | Notes |
| --- | --- | --- | --- | --- |
| 1 | make Mara | World › Characters › *New entity…* → sheet → *Give Mara a look ▶* | 4 + typing | readiness line then shows what is owed: A-pose ×3, voice, body, shell |
| 2 | ready Mara for Clay | World › Mara › Make (A-pose section) → Clay › Figure / Skeleton / Shell | 6–12 + GPU runs | each readiness chip is a button to where it is made — good |
| 3 | make the quay | World › Places › *New entity…* → *Give The quay a look* → Clay › Set → *Build the set ▶* | 6 + GPU runs | the set's readiness *set built ○* sits in World; Clay does not offer it (WF19) |
| 4 | the shot | Story › *＋ New shot* (or Clay's rail ＋) → Properties › where: The quay → lines | 4 + typing | the shot's own scene is empty even when its place has a set (WF19) |
| 5 | block it | Clay › the shot › Scene › Figures ＋ Mara, camera, keys / Record | 5–20 | the Scene column is 30+ rows long ([32](img/32-clay-shot-scene.png)) |
| 6 | the draft | Clay › Draft → pick a starter (*One pass*, *From a still*, *From a sketch*, *From keys*, *…with the clay's depth*, *Layered*, *Empty*) → *Render the stale ▶* | 2–3 + GPU | starters are a sentence of buttons, needs and results only in tooltips (WF12); a second way into an existing draft is built by hand (WF11) |
| 7 | finish | *Post ▸* → steps (Detail, Repair, Face, Lip-sync, Colour …) → *Render the finished shot ▶* → *Mark the shot final ✓* | 3 + per step | Post calls the same thing draft, final, composition and graph (WF9) |
| 8 | fix frames | a Post layer / Draft node / Bin clip → *Open in Frames* → … → *Write back* | 3+ | Frames itself cannot open anything (WF10) |
| 9 | the episode | Episode › *Assemble from the Flow…* → cut → *Render the movie* / *Export for Resolve ▶* | 3 | the Finals list links each shot to Post, though its tooltip says Story (WF6) |

The road works end to end; its problems are length (steps 1–3 before any shot can be seen) and the order of the tabs, which does not follow it
(World 1 · Clay 2 · Post 3 · Frames 7 · Story 4 · Episode 5 · Bin 6; WF7).

## 3. The other roads

### 3.1 Picture first — a shot from a picture · **broken / missing**

The pieces exist: a shot version holds a frame (`frame_asset_id`), Draft's *From a still* animates the shot's still, and Story's shot menus
have *Make frame in Image* (`story.shot.makeFrame`, `story.flow.makeFrame`), which fills the make column with the shot's words, figures and
references and sends the results back as the shot's frame. But:

- *Make frame in Image* navigates to the `generate` suite, which is World — and World shows whatever it last showed. From a Clay shot it landed
  on **Mara's Clay bench** with the toast *Generate for Quay at dusk · v1 — the results come back as its takes* and no make column on screen
  ([55](img/55-story-make-frame-lands.png)). (WF3)
- A picture already in the Bin (a drawing, a photo, a sketch) has no verb that makes it a shot's still or one of its keys. A key's pictures are
  only those drawn from its own clay or edited from them (*Its pictures ▸ Its clay · 1 · draw …*, `StageParts.tsx:1328`). (WF5)
- No verb makes **shots from pictures**: selecting six storyboard drawings in the Bin and getting six shots in order, each starting from its
  drawing, is the storyboard artist's first move and has no door. (WF5)

### 3.2 Clip first — a shot from a clip · **hidden**

- World › Sketches › *Motion test* makes a clip from any picture; its help says it "is no shot's take" (D197 §4).
- Clay › Process has *Use as the shot's clip* and *Make a shot from this clip…* (`anim.toShot`): a Story shot with the clip as its clip. Process
  is hidden unless Settings › Clay › *show Process* is ticked (K3d; off by default, and in the author's settings), and nothing outside Process
  offers either verb.
- Episode's lanes accept any Bin clip by drag — so a clip can reach the cut without being a shot. That route **works**, but the clip is then
  nobody's shot: no Post, no Frames write-back to a shot, no place on the storyboard.

### 3.3 Image to video from a still · **hidden / broken**

- ☰ search → *Animate from an image* (`global.start.animate`): opens the Bin and toasts *Pick a still, then Set as the start frame in its
  right-click menu*. The Bin's own tile menu has no such entry ([71](img/71-bin-tile-menu.png)); it is in the **Dock's** drawer, and only
  inside Clay ([87](img/87-dock-bin-tile-menu.png)). From World the command did not even leave World ([57](img/57-animate-from-an-image-lands.png)). (WF2)
- Story's *Make clip in Animate* lands in Clay › Process › *From the still* ([56](img/56-story-make-clip-lands.png)) — with Process shown. With
  Process hidden, `shownMode` turns it into Draft and the start frame it set is not on screen. Process's own empty state is a block of text
  that points back to "*Set as the start frame in the Bin*". (WF2)
- Draft's *From a still* is the working form of this route — but it reads "the shot's still", which comes only from Clay › Render › Still or the
  broken *Make frame in Image* (§3.1).

### 3.4 Keys first · **works**

Clay › Scene › timeline *Shot key* at the playhead (or ◆ on the *Shot keys* lane) → each key *Draw it ▶* → Draft *From keys* (or *…with the
clay's depth*). Episode › Finals › tick shots → *Make in one pass…* makes consecutive shots in one LTX pass from their keys (D200, D251, D256).
Limits: the starters show only while the shot has no draft, and *From keys* is greyed without saying why until keys exist (WF12).

### 3.5 Sketch first · **works**

Clay › Scene › View layers › *New sketch layer* → Draw → Draft *From a sketch* (the sketch pass → Redraw → Picture to clip). World › Sketches
holds the free pictures; *a hand* / *feet & shoes* framings.

### 3.6 Set from a picture · **works**

Clay › Scene › Sets › *From an image…* or the viewport's *Set from an image…*, or a Bin tile dropped on the stage (*Add to the stage (a set
from this image)*). Also *Add image plane…*. The set made this way is the shot's; *Make it a World place…* lifts it to World.

### 3.7 An entity from a picture · **works, four names**

| Where | Verb |
| --- | --- |
| Bin tile | *Make an entity from it ▸ Make a character / place / prop…*, *Add to World ▸* |
| Sketches tile | *Prototype a character / a prop / a place* |
| Clay figure | *Prototype ▸ a draft entity* |
| Clay set | *Make it a World place…* |
| World's bin tile | *Use as the A-pose front …* (to this entity only) |

### 3.8 Footage in, finishing only · **works**

Bin › Import… (or a file dropped on the grid) → a clip: *Open in Frames* (frame fixes), drag into Post as a layer (*Bin still / clip*), drag onto
an Episode lane. A clip that is nobody's shot cannot be Post-processed as a shot (Post needs a shot).

### 3.9 Writer first · **missing since D255**

`story.world.addBeat`, *Make a Flow node from this beat* and *Make the Flow from the spine…* (a Start, then one Shot per beat, in order) are
registered but mounted nowhere: the beats editor was Story's world panel, which D255 took off the page. Project ▾ › *Notes…* keeps the synopsis
only. A writer can still type shots one by one in Story. (WF21)

## 4. The ways-in matrix

Rows: the results of [01](01-the-app-today.md) §3. Columns: the material a person starts from. ✓ works · ◐ hidden · ✗ broken · — missing.

| Result ↓ / from → | words | a picture | a drawing | a clip | a 3D scene | keys | lines / sound |
| --- | --- | --- | --- | --- | --- | --- | --- |
| R1 a picture | ✓ Sketches, Make | ✓ Edit, New angle, Variations | ✓ Sketches (Redraw in Edit) | ✓ Frames › *Open the frame in Edit*, Process *Extract frame* ◐ | ✓ Clay › Still | ✓ *Draw it ▶* | — |
| R2 an entity | ✓ New entity | ✓ four names | ✓ Prototype | — | ✓ Prototype (figure), Make it a World place (set) | — | ✓ voice |
| R3 a shot | ✓ New shot | — (WF5) | — | ◐ Process *Make a shot from this clip…* | ✓ | ✓ (a shot's keys) | ✓ lines on a node |
| R4 a shot's clip | ◐ *Make clip in Animate* (Process) | ✗ *Make frame in Image* → *From a still* | ✓ *From a sketch* | ◐ *Use as the shot's clip* (Process) | ✓ *One pass*, *Layered* | ✓ *From keys*, multishot | ✓ Lip-sync (Post), Speaking (Process, exp.) |
| R5 the finished shot | — | ✓ Post layer *Bin still* | — | ✓ Post layer *Bin clip* | ✓ via R4 | ✓ via R4 | ✓ Post › voice, Frames › mouth |
| R6 the episode | — | ✓ a still on a lane | — | ✓ a clip on a lane | ✓ via finals | ✓ *Make in one pass…* | ✓ Sound, captions from lines |

Read across a row: the more ✓, the more ways to that result. R3 (a shot) and R4 (a shot's clip) are where diversity is lost — exactly the
picture-first and clip-first columns, which the code already half-supports.

## 5. What the walk says, in short

1. The **main road works** and is long; nothing on screen shows the shorter roads beside it.
2. The **shorter roads exist in code** (§3.1–3.3) but sit behind names of retired places and the hidden Process mode, or land on the wrong
   screen. Making them visible is mostly renaming and re-pointing, not new engines ([04](04-proposal.md) WD0–WD2).
3. **Two doors are missing**: a picture into a shot (still, key, new shot; many pictures into many shots) and a clip into a shot outside Process.
   Both need the author's view on D197 §4 ([05](05-questions.md) UQ2).
4. **The verbs of a thing depend on where it is clicked**, so a road found in one place is not there in the next (WF4). One menu per kind of
   thing would carry every road to every place where the thing shows.
