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
| **E82 · spike** ✓ 2026-12-09 16:27 | What the lip-sync lane needs, measured (§2) | — | ≈ 1–2 days, GPU |
| **FB5 · lip-sync frame by frame** ✓ 2026-12-10 09:30 | The words on the frames, the mouth lane, the character's mouth chart (World), the three ways from the lane to the picture, slip | FB1–FB4, E82's answers | ≈ 5 days + rig |
| **FB6 · the other sources** ✓ 2026-12-10 | The bench opened from a Post-graph node, a Clay take and a Bin clip, each writing back where 02 §5 says | FB0's source table | ≈ 2–3 days |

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

## 9. E82 as measured (2026-12-09)

Run on *Followed* shot 2 and Nora's line, one GPU job at a time. Scripts: `engine/spikes/e82_words.py`, `e82_chart.py`, `e82_ways.py`;
outputs in `engine/spikes/out/e82/`.

**1. Words on the frames: a model is already on disk, and it holds up.**
- S2V's audio encoder, `audio_encoders/wav2vec2_large_english_fp16.safetensors`, kept its CTC head. It is Comfy-Org's repack of
  jonatasgrosman/wav2vec2-large-xlsr-53-english, Apache-2.0, so both variants can use it.
- Only its 33-letter vocabulary (`vocab.json`, the same repo and licence) was fetched, into `F:/loom2-models/_spikes/e82/`. No weights
  were fetched and none are to delete.
- It runs in transformers' `Wav2Vec2ForCTC` (the engine's venv) on the CPU: 4.6 s to load, about 2.4 s for a 3 s line. Forced
  alignment of the known words over its letter probabilities gives each word's start and end.
- **Measured** against eight Kokoro lines (65 words, five voices), whose pipeline reports each word's timing:
  - every word came out late by about the same amount (CTC heads fire after a sound begins): 65 ms;
  - with that offset taken out (fitted on the other lines each time), the error is mean 18 ms, p90 40 ms, max 59 ms;
  - **60 of 60 words land within one frame at 16 fps, 55 of 60 at 24 fps.**
- The greedy transcript reads the lines almost word for word (*the* for *this*, *rein* for *rain*).
- English only: a German line needs another model, for later.

**2. The mouth chart: World's way works, with retries.**
- Her hero picture is full length, the head about 70 px tall: too small to paint a mouth on. A close-up comes first: the head cropped
  to 128 px and run through Edit's *Upscale* (Real-ESRGAN ×4, detailed refine with Klein base 9B): 512 px, sharp, 71 s.
- Nine shapes painted with Edit's AI Fill (Klein 9B with LanPaint), one selection on the mouth, one seed each: about 49 s a shape
  (81 s for the first).
- By eye:
  - usable: rest, M-B-P (both closed, hard to tell apart), U-W (strongly puckered), F-V, C-D-G;
  - A-I and E came out alike, open with the teeth showing;
  - O came out barely open;
  - L-Th stuck the tongue out instead of touching the teeth.
- About six of nine from one seed. A chart is made once per character, so another seed or other words per shape is the author's tool
  (D221). `img/e82-1-mouth-chart.jpg`.

**3. From a lane to the picture,** frames 40–79, the line laid at 3.0 s (`img/e82-2-three-ways.jpg`, and a close-up video with the sound,
`engine/spikes/out/e82/ways/e82_ways_closeup.mp4`).
- The lane came from part 1's words, each word's letters spread over its frames and mapped to shapes. It's crude on purpose: the author
  sets the shapes.

| Way | How | Time | By eye |
| --- | --- | --- | --- |
| (a) 2D paste | the chart's mouth per frame pasted on the frames opened: scaled by the head box, centred on her lips (found by colour), colour-matched, feathered | 4 s, CPU | follows the lane exactly; flat and stuck-on at this size; the open shapes sit a little low |
| (b) the head follows the lane | the bench's Lip-sync, its talking head's frames replaced by her head with the lane's mouths (queue paused after S2V), Wan Animate following them | 434 s (S2V 199 s spent for nothing) | Animate does not follow the shapes frame by frame: an open, surprised mouth through the line, even on *rest*; no hand |
| (c) LatentSync | the bench's Lip-sync with the lip-sync model's mouth (a calm head, then LatentSync 1.5) | 350 s | the most natural: the mouth moves with the words and closes between them; no hand |

- **Where the hand comes from:** (b) ran the same chain as FB4's Lip-sync with only S2V's frames swapped, and no hand appeared. S2V's
  talking head draws the hand over the mouth. (c) has no S2V and no hand.
- (b) and (c) remake the whole head from the hero picture, so her face drifts from the opened one (lighter, a different nose).
  (a) keeps the frame and changes only the mouth.
- **For FQ6** (04): (c) as the model way over a range, (a) as the hand way frame by frame, and (b) not built.

## 10. FB5 as built (2026-12-10)

Built in four parts on D222 (FQ4, FQ5) and D223 (all three ways).

**FB5-1 · the words on the frames.**
- *Properties › Lip-sync* lists the lines laid on the shot's lanes over the session (`GET /frames/{sid}/lines`).
- *Place the words ▶* queues a CPU job, `frames_words`. It runs `voices/align.py` in the voices venv: E82's aligner, S2V's own
  wav2vec2 with its CTC head and the vocabulary beside it (`voices/align_vocab.json`, Apache-2.0).
- E82's 65 ms are taken out, and the words are moved to where the line plays.
- Under the strip, when a line is laid, the sound's waveform and the words show.
  - Dragging a word's first frame moves its start; dragging any other of its frames moves the word.
  - The words either side give way (they never overlap and are never covered).
  - A word moved by hand stays when the words are placed again.

**FB5-2 · the mouth chart in World** (FQ5, World first):
- A character version gets a `mouth` chart: its close-up and nine shapes (rest, M B P, A I, E, O, U W, F V, L Th, C D G…).
- Each slot is a picture of the version's Bin, picked from its right-click (*Use in the mouth chart ›*). The Bin's roles are
  `mouth_<key>`; a picture that leaves its home lets go of its slot; the chart is carried to a new version.
- World's Make has a *Mouth chart* section. An empty shape's *Make in Edit* opens the close-up in World's Edit with the AI tab on Fill
  and the shape's words.
- Nothing new makes the pictures: the close-up is Edit's crop and Upscale; the shapes are Edit's AI Fill.

**FB5-3 · the mouth lane and the paste** (D223 a):
- A shape per frame. *Propose ▶* reads the line's words letter by letter as shapes; the palette (the chart's pictures on its buttons)
  sets a shape on the range or the frame; *Slip* moves the lane a frame against the sound.
- *Make the mouth ▶* with *paste the chart's mouths* is an entry of the list (`mouth`), done at once on the CPU and standing for its
  frames under the paint:
  - each frame's shape is scaled so the close-up fills the head's region (drawn with FB4's Region tool, cut as the close-up was);
  - it's centred on the frame's own lips (found close to where the close-up puts them);
  - its light is matched (the frame's mouth against the close-up's);
  - it's laid under the mouth's soft mask, where the shapes differ from the close-up near the lips.
- *fit* sets a size and a nudge by hand. Made again over the same frames, the paste is replaced.

**FB5-4 · the other two ways** (D223 b, c), both FB4's Lip-sync over the range:
- *the head made again following the lane*: `LayerPass.face_lane` carries the chart's picture for each frame, with the chart's close-up
  as the face's picture. The chain's read cuts them where it cut the reference's head (`plan.ref_box`), writes them as the face
  video's windows (`lane_faces`), and queues the head batches. No talking head.
- *LatentSync from the sound*: the lip-sync model's mouth, as FB4 had it.

**Rig** (`engine/spikes/fb5_rig.py`, a copy of FB4's project, Followed shot 2, frames 40–79):
- The real aligner placed *Wait. I know this street.* in 12.4 s: *Wait.* 52–55, *I* 59, *know* 60–61, *this* 62–63, *street.* 65–69.
- E82's chart was picked into Nora's version and the lane proposed.
- The paste over 40–79 took 3.6 s.
- **Then way (b)'s head batch (Wan Animate) faulted the GPU:** `Hip error: 'unspecified launch failure'(719)` in hipBLASLt, 18:20.
  The queue halted itself. Per the house rule, no GPU job ran after it: (b) and (c) on the real frames are owed, and need the
  author's word before the card is used again.
- **The paste, by eye** (`img/fb5-1-paste.jpg`), first wrong, then fixed on the CPU:
  - the close-up's lips had been found on its nose (40 px high), so every mouth landed on her chin;
  - the colour match had been taken against the shape, so dark mouths came out lit up.
  - Fixed: the lips are looked for inside the mouth's change, and the light is the frame against the close-up.
  - At 75 % size the shapes sit on her lips and read (the pucker, the open *ah*, rest, the tongue, *ee*): flat, as E82 found.
- **Resumed 2026-12-10** after the author's answer (a driver update had gone in under the running job). The same project; (b) then (c),
  one at a time, **no fault**:
  - (b) the head following the lane: read 83 s, Animate head 172 s, 260 s in all;
  - (c) LatentSync: read 54 s, head 143 s, mouth 92 s, 294 s in all.
  - By eye (`img/fb5-4-three-ways.jpg`, the close-up video with the sound in `engine/spikes/out/fb5/`):
    - (a) her own face with the lane's mouths, flat;
    - (b) follows the lane this time, unlike E82's run: closed through the rests, open on the *ah* frames. Now that the chart's pictures
      are cut where the reference's head was cut, the face video is the head's own framing. The head is redrawn from the close-up,
      though: a different-looking woman;
    - (c) the mouth moves gently with the sound; the calm head under it is soft and drifts from her face.
  - No hand in any of the three.
- Screenshots: `img/fb5-2-lip-sync.jpg` (the bench: the waveform, the words, the mouth lane, the Lip-sync section),
  `img/fb5-3-mouth-chart.jpg` (World's Mouth chart).

## 11. FB6 as built (2026-12-10)

The bench opens from the other places 02 §5 names, and writes back to each.

| Opened from | How | Written back as |
| --- | --- | --- |
| a node of a Post graph (Clay's Draft) | the node's right-click › *Open in Frames* (a node with a take of frames): its picked take's frames, or a Bin sequence's clip | a ***Frames bench*** node after it, in the same graph: input that node's frames, setting the session, take the session's frames; made by running the graph on the CPU; its fingerprint sees each write, so writing again makes a new take |
| a clip that is a shot's take | Clay › Process › Takes, the row's right-click › *Open in Frames*; or the Bin's right-click on it | a new take of that shot version, beside the one in use, landing in the shot's Bin (shelf *takes*) |
| any other clip of the Bin | the same right-click | a clip beside it in the same home, its parent the clip opened (`lineage_kind: frames-bench`, shelf *clips*) |

- One per session (FQ2): written again, the same node gets a new take, and the same clip takes the new frames (its master and proxy made
  again, its Bin video kept).
- A clip's session plays the clip's own sound when it has one. It has no lanes, so *Lip-sync* lists no line and *LatentSync from the
  sound* is refused with the reason.
- The *Frames bench* node kind isn't offered in the graph's *Add* menu (`NodeKind.offered`); only Write back places it.
- Under the `open` variant, *LatentSync from the sound* isn't offered on the bench (its weights are OpenRAIL++); the way's list shows
  what this build runs (T8).
- Fixed here as well:
  - D65: FB5's aligner had named its model id in code; it now reads S2V's spec (`roles.extra.audio_encoder`);
  - FB5's toast text had broken FB0–FB2's scenarios.
- Screenshots: `img/fb6-1-open-from-bin.jpg` (the clip's right-click), `img/fb6-2-written-as-take.jpg` (the session, written as a new take).
