<!-- markdownlint-disable MD013 -->
# 02 · The bench proposed — work on an animation frame by frame

D221: *we should not create solutions to specific problems, but only the tools to help fixing them … a bench where we can work with
animations using a frame-by-frame method — including lip-sync correction frame-by-frame.*

## 1. What holds it

- **A tool, not a fix.** Nothing is corrected by itself. The author picks the frames and the region, chooses the tool and sees its settings
  (G2). The bench runs what was asked and keeps the record of it.
- **Nothing is overwritten.** What the bench makes is a new layer over what it opened: a step in Post (D203, hideable, its earlier
  attempts kept as PO2a keeps them), or a take of a Post-graph node. Turning it off shows what was there.
- **Recreatable (G1).** Every change is an entry in the bench's edit list (§5), with its frames, region, tool and settings. The frames it
  makes are a render of that list, never a hidden state.
- **House rules.**
  - Mouse first: every tool is a command with a button or menu entry; keys are accelerators.
  - Help sits behind a ?.
  - One GPU job at a time: a model run on a range goes through the queue like any job.

## 2. What it opens

A **sequence of frames**, from any of:

| Source | How it is read |
| --- | --- |
| Post: the stack at a layer (as a step reads it) | the stack below rendered once (`render_below`), as Face and Repair read it |
| Post: one layer's frames (a figure, the plate, a take) | the layer's own frames |
| Post › Graph: a node's output | the held take's frames |
| Clay › Process: a take | the clip's master frames |

## 3. The screen

```
┌ the frame (big) ───────────────────────────────┐┌ Properties: the tool and its settings ┐
│  onion skin: the frames before / after, faint  ││  the edit list (§5): each entry,      │
│  the region drawn here (box, roto, mask)       ││  its frames, on / off, again, remove  │
└────────────────────────────────────────────────┘└───────────────────────────────────────┘
┌ the strip: every frame, edited ones marked; a range picked by drag; loop ▶ ┐
├ the sound: the lines' waveform, their words on the frames                   ┤
├ the mouth lane: a mouth shape per frame (lip-sync, §4.5)                    ┤
└─────────────────────────────────────────────────────────────────────────────┘
```

- **The strip** shows every frame, not one in k. Drag to pick a range, click to pick one frame, and loop the range with its sound.
- **Compare** (Post already has it): before / after this bench, wipe, side by side, difference.
- **Onion skin**: the previous and next frames at a set opacity, to see what moves.

## 4. The tools

### 4.1 Paint, clone, erase — on one frame or a range

EffectCraft's Paint (`paint.stroke`): Brush, **Clone Stamp**, Eraser. A stroke can last the frame it is drawn on, or the range picked.

- **The clone source** can be another frame (*Clone Time Shift*: "the face from frame 148") or another layer at the same frame ("the
  scarf from the stack below").
- **What it fixes by hand:** the hand over the face at 150–160, the box edge on the scarf, a flicker on one frame.
- **No model, no GPU.** Rendered by EffectCraft as the rest of the composition.

### 4.2 Frames themselves

On a range:
- **hold** a frame (repeat it);
- **replace** the range with another range of the same sequence;
- **drop and fill** (the neighbours blended, or EffectCraft's Timewarp, which interpolates);
- **slip** a region's frames against the rest (used by §4.5).

### 4.3 Open in Edit and put back

A frame opens as an Edit document. Its neighbours come along as hidden reference layers, and the region, if one is drawn, as the
selection. Every Edit tool works on it, including AI inpaint with references (D152). **Put back** writes the flattened result at its
frame. A range can go to Edit one frame after another: the next frame opens with the last one's result beside it.

### 4.4 Make again here — a model over a region and a range

Draw a region (a box keyed over the range, as D165's head box, or a roto matte carried by `roto.propagate`). Pick frames *a…b*, then
pick a model run, with its settings shown:

| Run | What it re-makes | Model |
| --- | --- | --- |
| Repair (D207) | the region's content, the rest kept | Wan 2.2 Fun VACE |
| Head (D208) | the head in the box, following the pose read | Wan Animate |
| Mouth | the mouth from a sound (a line, or silence to close it) | LatentSync 1.5 (`full`) |
| Picture, frame by frame | each frame's region | Edit's inpaint model |

The result lands **only inside the region, only on those frames**, feathered into what is there. It is a model run the author asked for on
frames the author chose. The chain behind it is the one Post already has (Repair, the face chain, the mouth step), run over a range instead
of the whole shot.

### 4.5 Lip-sync frame by frame

The line's sound under the strip, and a **mouth lane**: one mouth shape per frame.

1. **The words on the frames.** The line's waveform is drawn under the strip, with its words placed on it. The author drags a word's
   start to its frame. An automatic first placement from the sound (forced alignment) is possible; it needs a model and a spike (03 §2).
2. **The mouth shapes.** A small set of shapes (closed, rest, A, E, O, U, M-B-P, F-V, L…), each a picture of **this character's mouth**:
   a mouth chart kept with the character in World. It is made once from their picture, with Edit's AI inpaint on the mouth (each shape a
   prompt), or by picking good frames of a talking head.
3. **A shape per frame.** The author sets a shape on a frame or a range, or takes the shapes proposed from the words (word → shapes,
   a table the author can edit), and adjusts frame by frame.
4. **From the lane to the picture**, three ways, the author's choice per range:
   - **(a) 2D**: the shape pasted onto the head at the head box, warped to its size and angle and feathered. CPU, exact, flat.
   - **(b) the head made again** over the range with the lane as its face video. Wan Animate follows the shapes the author set, where
     today it follows a talking head S2V made.
   - **(c) LatentSync** over the range with the sound (§4.4's Mouth).
5. **Slip**: move the mouth frames against the sound by whole frames, to see where *street* lands.
6. Any frame's mouth is then open to §4.1–§4.4 like any other pixel.

## 5. Where the work lives

**D222 (FQ1):** the bench is its own place on the top rail, *Frames*. What it makes goes back to where the sequence came from:

| Opened from | What the bench writes |
| --- | --- |
| Post: the stack at a layer, or a layer | a step of that Post (D203, hideable) |
| Post › Graph: a node's output | a take of a node after it, in the same graph |
| Clay › Process: a take | a new take of the shot, beside the one opened (the original kept) |
| The Bin: a clip | a new clip in the Bin, its lineage the clip opened |

- **The edit list** (`frames/<id>.json` beside the step or node, fsio, `schema_version`):
  - what was opened (the source and its signature);
  - each edit: kind, frames, region (box keys or roto), tool settings, source frames for clones and holds, the job ids of model runs;
  - its state (on / off).
  
  The bench reads it back as it left it.
- **The frames it makes** go where the table above says.
- **EffectCraft's paint strokes** live in the step's own composition effect (non-destructive, animatable). A model run's frames are files
  under the step's folder, composited by the list.
- **Stale** as a step is stale (Post's rule): when the stack below changes, the bench's step says so. Running it again is the list
  replayed. A model run is not re-run by itself (it is a GPU job the author asks for).

## 6. What it is not

- **No automatic correction.** No chain rule chooses calm or speaking, and no words are tuned for a failure (D220, not taken).
- **No change to the passes.** Face, Lip-sync, Repair and Detail stay whole-shot passes as they are. The bench is where their results are
  worked on afterwards, and where a region and range can be run again.
- **No new compositor.** The frames are composited by EffectCraft (paint, clone, timewarp, the step) and by the paste loom2 already has
  (the head paste, Repair's feathered box).
