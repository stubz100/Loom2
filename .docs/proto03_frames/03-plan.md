<!-- markdownlint-disable MD013 -->
# 03 · The plan — waves FB0–FB6 and spike E82

Each wave ends usable, with its checks, e2e, screenshots and journal entry. A wave that runs a model also gets a rig, one GPU job at a time.
Nothing here starts before the author answers [04](04-questions.md). The answers may move the order, and a changed direction becomes a
D-number first.

## 1. The waves

| Wave | What it adds | Built on | Size |
| --- | --- | --- | --- |
| **FB0 · the bench** ✓ 2026-12-08 15:57 | *Frames* on the top rail (D222), opened from a Post layer or the stack at a point; the big frame, the strip (every frame), a range picked and looped with its sound, onion skin, compare; the edit list (empty) and the step it writes back to Post (a pass-through, nothing changed yet) | the shell's top rail (D157), Post's viewer and steps (PO2), `render_below`, `/clips/…/frames` thumbnails | ≈ 3–4 days |
| **FB1 · paint and clone** ✓ 2026-12-09 07:32 | Brush, Clone Stamp, Eraser on a frame or a range; clone from another frame (time shift) or from the stack below | EffectCraft Paint (`paint.stroke`, `paint.options`) in the pinned 0.12.0 (f36b2b3e has it) — the first loom2 use of it | ≈ 3 days |
| **FB2 · frames** ✓ 2026-12-09 08:03 | Hold, replace a range, drop and fill (blend; Timewarp); slip | EffectCraft Time Remapping / Timewarp, or files | ≈ 2 days |
| **FB3 · Edit and back** ✓ 2026-12-09 08:33 | Open a frame in Edit (neighbours as reference layers, the region as the selection); *Put back* at its frame; one frame after another over a range | Edit documents (`/documents`), its AI tab | ≈ 2–3 days |
| **FB4 · make again here** ✓ 2026-12-09 09:13 | A region (keyed box, or roto carried by `roto.propagate`) over a range, through Repair, Head, Mouth or the per-frame inpaint; the result feathered into the region only | the face chain and Repair over a range (`LayerPass` gains a frame range and a region), Roto Brush | ≈ 4–5 days + rig |
| **E82 · spike** | What the lip-sync lane needs, measured (§2) | — | ≈ 1–2 days, GPU |
| **FB5 · lip-sync frame by frame** | The words on the frames, the mouth lane, the character's mouth chart (World), the three ways from the lane to the picture, slip | FB1–FB4, E82's answers | ≈ 5 days + rig |
| **FB6 · the other sources** | The bench opened from a Post-graph node, a Clay take and a Bin clip, each writing back where 02 §5 says | FB0's source table | ≈ 2–3 days |

The order puts the tools that need no model first (FB1–FB3). They fix by hand what the PO5c runs got wrong, and they cost no GPU.

## 2. Spike E82 — what the lip-sync lane needs

Run on a copy of E76's *Followed*, shot 2, Nora's line from PO5c-3, one GPU job at a time.

1. **Words on the frames.** Find out whether an installed or open model places the line's words on the sound well enough to start from
   (forced alignment). The licences are read against EU terms and the variants (D17 / D26); the weights are fetched only with the
   author's approval, losers deleted (rule 1).
2. **The mouth chart.** Make Nora's mouth shapes with Edit's AI inpaint on her hero picture, one per shape, and judge each by eye.
3. **The three ways from the lane to the picture**, on the line's frames, with a sheet and a close-up video with the sound for the author:
   (a) the 2D paste; (b) Wan Animate following a face video made of the chart's shapes; (c) LatentSync. Times, VRAM, and what each looks
   like.

## 3. What each wave is checked by

- **Offline tests**, every wave:
  - the edit list (schema, replay, stale);
  - the step it writes;
  - the protocol calls (with the fake EffectCraft, as AE1–AE4 are tested);
  - a range pass's recipe and its region.
- **Vitest**: the strip, the range, the lane's frames (pure helpers).
- **e2e**: a bench scenario per wave, on the fake engine and fake EffectCraft.
- **Rig** (FB4, FB5): Followed shot 2, the PO5c-3 runs as the test case:
  - the hand at 150–160 cloned away;
  - the mouth closed at 0–47;
  - *street* moved a frame.
  
  0 levels outside the region; a sheet and a close-up with the sound.

## 4. FB0 as built (2026-12-08)

- ***Frames* on the top rail** (D222): a place of its own, keyed Ctrl+7, its tab after Post (World · Clay · Post · Frames · Story ·
  Episode · Bin; the first six keep Ctrl+1–6). Suite and scope `frames`.
- **The way in** is Post's layer menu, *Open in Frames ›*:
  - *everything from here down* (`anim.final.frames.below`);
  - *this layer only* (`anim.final.frames.layer`).
  
  Either one opens the session and switches to the bench.
- **A session** (`orchestrator/loom2/frames_bench.py`, `frames/<id>/`: `session.json` with fsio and `schema_version`, `in/` as opened,
  `out/` as the edit list makes it):
  - **the stack at a layer** is rendered by a queued CPU job, `frames_open`. It uses the same render Post's steps read
    (`pipeline.render_stack`, split out of `render_below`), one job at a time, and the session shows *opening* until it lands;
  - **a layer** is linked at once.
- **The bench** (`frontend/src/ui2/frames/`):
  - the sessions on the left;
  - the frame, big;
  - the onion skin: off, then 1–3 frames each side, the frames before reddish and after greenish;
  - the transport;
  - a strip of every frame: a click shows one, a drag picks a range;
  - Play loops the range with the shot's lines (`/frames/<id>/sound.wav`, the composition's audio mixed), or at the sequence's rate
    when no line plays;
  - Properties' new *Session* tab: where it came from, the edit list (empty until FB1), *Write back ▶*, *Drop the session…*.
  - Every verb is a command with a button; keys are Home, ←, Space, →, End, Esc, O and Ctrl+Enter.
- **Write back** (D222, FQ2): the stack becomes a step over the layer (*Processed · Frames*); a layer becomes a take of it, shown as its
  source. Written again, the same step or take takes the new frames (the step's footage is replaced in place). The route syncs the
  composition, and the bench reloads Post's when that final is open there.
- **The routes** (`routes/frames.py`):
  - `GET/POST /frames`, `GET/DELETE /frames/{sid}`;
  - `GET /frames/{sid}/frame/{n}` (PNG, or WebP with `size`) and `GET /frames/{sid}/sound.wav`, both on the media key;
  - `POST /frames/{sid}/write`.

## 5. FB1 as built (2026-12-08)

- **The tools** (Properties › *Session* › *Tool*): Look, Brush, Clone, Eraser (V, B, S, E).
  - A stroke drawn on the frame lasts the range picked on the strip when the frame shown is inside it, else the frame alone (*lasts* says which).
  - Settings: size, hardness, opacity; the brush's colour.
  - Clone *from*: frames earlier or later (−2: two frames back, each frame reading its own), or one frame held (every frame reading it).
  - Clone *place*: the same place, or a source picked on the frame (*Pick the source*; the next stroke takes the offset from its start, the
    strokes after keep it).
  - The eraser takes back the bench's own paint only (EffectCraft's *Paint Only*): the frame as opened shows again.
- **Each stroke is an entry of the edit list** (`FrameEdit`: kind, frames, points, settings), shown under the tool. An entry can be switched
  on or off, removed, or clicked to go to its first frame.
- **EffectCraft does the painting** (`frames_bench.py`): the session's own project `bench.ecproj` (the frames opened as one layer).
  - A stroke is `paint.stroke` with every option named (`stroke_params`: *Single Frame* or *Custom* N frames; Clone Time Shift, or
    Lock Source Time with the frame held; Clone Position for the place).
  - A switch or a removal makes the project again from the list (G1).
  - The frames an edit touches are rendered by the session into `out/` (an atomic replace; `in/` is never written). A frame no edit
    touches stays the frame opened, byte for byte.
  - Writing back renders the edited frames once more first.
- **Checked against the real EffectCraft 0.12.0** on a scratch sequence:
  - a clone held on frame 1 over frame 3's red square → the square equals frame 1 (0 levels), outside the stroke 0 levels;
  - the brush paints its colour;
  - the eraser brings frame 4 back exactly;
  - switched off, frame 3 is the frame opened again.
- **On real footage** (PO5c-3's `po5c4` Lip-sync step, the hand over Nora's face in 150–160): one Clone stroke held on frame 149 over her
  head, lasting 150–160 (`img/fb1-2-hand-cloned-away.jpg`).
  - The hand is gone in all eleven frames, and every other frame is untouched.
  - Her face holds still for those frames, and where the street moved behind her head since 149, the stroke shows the street of 149 —
    a smaller brush, or a few strokes, are the author's to choose.
- **Fixed on the way:** a session's `updated_at` is stamped to the microsecond (`utc_now_fine`). The frame URLs change with it, and two
  strokes in one second showed the earlier render; the e2e now checks it.

## 6. FB2 as built (2026-12-09)

- **The frames themselves** (Properties › *Session* › *Frames*, and the strip's right-click). Each acts on the range picked, else on the
  frame shown:
  - **Hold** shows one frame over the range.
  - **Replace** shows the frames from the one named on.
  - **Slip** moves the range's frames later (+) or earlier (−): a replace from the range's first frame minus the slip; it says which frames
    it reads, and is off past the ends.
  - **Drop and fill** makes the range from the frames either side, blended linearly with the nearer one weighing more. It keeps the first
    and last frame.
  - Each is an entry of the edit list (*Hold · 3–5 (frame 1)*, *Replace · 6–7 (from 4)*, *Drop · frame 1 (filled)*), and the strip marks
    every frame an entry that is on acts on.
- **Before any paint** (`frames_bench.py`):
  - The operations that are on map each frame, in the list's order, to the opened frames it is made of (`frame_map`; a later operation
    reads what an earlier one left).
  - `base/` holds them: a link for one frame, an 8-bit blend for two.
  - The session's EffectCraft project imports `base/`, so FB1's strokes paint on the retimed frames.
  - EffectCraft is asked only when a frame is painted; a frame operation alone is files.
  - Whenever an operation changes, every frame whose map moved is made again — a replace reading a held frame too. The offline test found that
    case: frame 6, outside the hold's own range.
- **Slip of a region** (the mouth against the sound) needs FB4's region, so it comes with FB5. A whole range's slip is here.
- **Checked against the real EffectCraft 0.12.0:** a brush stroke on frame 4, then frame 1 held over 3–5 under it. Frame 4 shows frame 1's
  pixels outside the stroke and the red stroke inside it. Switched off, it shows the frame opened again; dropped and filled, it shows the
  blend (120 between 90 and 150) under the stroke. No stale footage when `base/` changes at the same path.
- Screenshot: `img/fb2-1-bench-frames.jpg`.

## 7. FB3 as built (2026-12-09)

- **Open the frame in Edit** (the bench's *Frames* section, *Open frame N in Edit*, and the strip's right-click): the frame as the list makes
  it now becomes an Edit document (`frames_bench.open_in_edit`).
  - Its layers: the frame, editable; above it the frames before and after, hidden, locked, at 50 %, named as references.
  - The document names its session and frame (`meta.frames`).
  - It opens in World's Edit as a free edit (the way `editAnywhere` opens a picture that is no entity's). Every Edit tool works on it,
    AI inpaint too.
  - A frame put back before opens its document again, so the work goes on.
- **Put back into Frames (frame N) ▶** replaces *Save beside it* in World's Edit foot for such a document (`edit.frames.putBack`).
  - The document is synced, then flattened with its references left out, even when shown.
  - A hole in it shows the frame opened (composited over it, never black).
  - The result is a **Picture** entry of the list (`picture`, kept in `pictures/`), one per document, replaced when put back again.
  - The bench comes back on that frame.
- **A picture stands for its frame over everything else:** it was made from the frame as finished. Switched off, the frame is the list's
  again. Written back, the take or step carries it.
- **Left for FB4:** a region opened as Edit's selection — the bench has no regions yet. A range in Edit is one frame after another: open,
  put back, the next.
- Screenshots: `img/fb3-1-frame-in-edit.jpg` (World's Edit, the references hidden, *Put back into Frames*), `img/fb3-2-put-back.jpg` (the
  bench on frame 2, the Picture entry).

## 8. FB4 as built (2026-12-09)

- **The region** is the Region tool's box, drawn on the frame (the toolbar, *R*, or *Draw* in the section). A box at another frame makes
  the region move evenly between the two; it holds still before the first box and after the last (`region_box`, `regionAt` in the
  frontend). The strip marks the frames with a box; *Clear the region* removes them all. Roto (`roto.propagate`) is left for later: a
  box per key covered every case the rig needed.
- ***Make again here ▶*** (Properties' *Make again here* section, and the strip's right-click) covers the range picked, or else the frame
  shown. It runs one of four models:
  - **Repair** and **Clean up**, with their words and strength;
  - **Face**, the face made from a Bin picture dropped on *face from*, or else their own;
  - **Lip-sync**: whose lines (`GET /frames/{sid}/speakers`, the speakers laid on the shot's lanes), the mouth (the talking head or the
    lip-sync model);
  - all four take the feather and the seed.
  It is the Post graph's *A pass over frames* (`video_pass_recipe`), unchanged: one job, or Face's and Lip-sync's chain, in the Queue,
  one at a time on the GPU.
  - The frames it reads are the list's, **under the paint**, copied to the run's own folder (`frames/<id>/runs/<edit>/in/`); the model
    writes into `res/` (`recipes.node_folder` takes a bench run's folder now, as a graph node's).
  - Repair's area is the region's bounds over the range. Face and Lip-sync pick the person at the region's centre on its first frame.
  - Lip-sync's lines are the speaker's as laid on the composition's lanes, read from the range's first frame: a line that began
    earlier is read from where the range starts (`start` moves by as much).
  - The orchestrator follows the chain (`next_job_id`). Reading the session picks up a follow the orchestrator lost (a restart).
    While a remake runs it can't be switched off or removed (409), and the bench looks again every two seconds.
- **What comes back** (`finish_remake`): each frame laid over the frame it was made from, **inside the region only**, fading in over
  the feather from the box's edge inward. Outside the box the frame is exactly what it was. The result is a **Made again** entry of the
  list (`remake`: preset, region, status, the reason when it failed), kept in `runs/<edit>/out/`.
- **The stack, bottom up** (FB4 settles it): the frames opened → the frame operations (`frame_map`) → pictures from Edit and remakes, the
  last one on in the list for each frame (`overrides`), together `base/` → the paint (the project imports `base/`) → `out/`.
  - This changes FB3's rule: a picture no longer sits over the paint. *Open frame N in Edit* now opens the frame under the paint, and
    the picture goes back under it.
  - Every change rebuilds `base/` and then the project when paint sits on it (`restack`).
- **Rig** (`engine/spikes/fb4_rig.py`, on a copy of E76's *Followed* shot 2, 161 frames at 1216×704; the stack from Nora down opened in
  4.7 s; one GPU job at a time):

  | Remake | Frames | Jobs (wall, VRAM peak) | Total | Outside the region | Inside |
  | --- | --- | --- | --- | --- | --- |
  | Repair, the sandwich board | 10–17 | VACE 89 s, 8.9 GB | 91 s | 0 px changed | 8/8 frames changed (mean 33.9 levels) |
  | Face, Nora's head (two boxes), her hero picture | 40–79 | SDPose 57 s, 3.1 GB · Animate 152 s, 9.0 GB | 215 s | 0 px | 40/40 (9.9) |
  | Lip-sync, *Wait. I know this street.* laid at 3.0 s | 40–79 | SDPose 52 s, 4.5 GB · S2V 191 s, 9.4 GB · Animate 148 s, 8.2 GB | 397 s | 0 px | 40/40 (9.7) |

  - The 121 frames no remake touched came out byte for byte as opened.
  - A brush stroke on frame 45 rendered by the real EffectCraft over the lip-sync changed only the stroke's own pixels (576 px, inside
    its 60×10 box): the paint sits on top.
  - Written back as a step of the Post (`proc_…`).
  - **By eye** (`img/fb4-3-rig-sheet.jpg`):
    - Repair removed the board cleanly.
    - Face remade the face. The scarf shows a soft seam where the box's lower edge cuts it; a taller box avoids it.
    - Lip-sync drew a hand over her mouth, the PO5c fault again. The bench confined it to the region. Per D221 nothing was tuned: the
      entry can be switched off, run with another seed or a smaller region, or the hand cloned away (FB1).
- Screenshots: `img/fb4-1-region.jpg` (the region between its keys, the section), `img/fb4-2-made-again.jpg` (the entry done, the
  frames back inside the region), `img/fb4-3-rig-sheet.jpg` (the rig: before and after, three frames of each remake).
