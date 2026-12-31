<!-- markdownlint-disable MD013 -->
# 04 · Features kept, and what is new

Everything loom2 can do today and the new version takes over. Checked against the interface's command list and
[what loom2 does](../current/01-what-loom2-does.md).

**How** says what happens to it: **as is** (same working part, new surroundings) · **merged** (one of several becomes one) · **changed** (works differently).
Words as in the [dictionary](08-dictionary.md). What has no row here is in [05](05-features-left-out.md). **W** is the wave in [06](06-how-to-build-it.md) that brings it.

## 1. Making and changing pictures → Storyboard, sketches and an open picture

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Pictures from words; several at once; seeds | World › Sketches, World › Make | merged into the making bar | 1 |
| Prompt written as text, as a tree or as JSON; words of one's own kept for reuse | the same | as is, behind *settings ▸*; plain text first | 1 |
| Up to ten reference pictures, at their own shape (D194) | the same | changed: the *basis* of the cast named in the words; others dropped in by hand | 1–2 |
| *Enhance words* | clips' forms | as is | 4 |
| Choice of picture model, its settings, its time | everywhere (D186) | as is | 1 |
| LoRA files with strengths | make forms | as is; also part of the look | 1 |
| Fill, take out, quick take-out without a model | Edit › AI | as is, on the selection | 1 |
| Extend the picture; change by words; refine; enlarge | Edit › AI | as is | 1 |
| Another angle; turn left / right; from above; closer; wider | its own sheet | as is, in *Make* | 1 |
| Variations, make again with the same seed | Bin | as is, on sketches | 1 |
| Select by words, a click, a box; the subject; smart select; wand, lasso, marquee | Edit | as is | 1 |
| Refine an edge, grow, smooth, feather, quick mask | Edit | as is | 1 |
| Layers, groups, blend modes, masks, clipping, locks | Edit | as is | 1 |
| Adjustment layers (levels, curves, hue and others) and filters | Edit | as is | 1 |
| Brush with presets, eraser, fill and gradient, text, eyedropper, heal, crop, transform with perspective | Edit | as is | 1 |
| Clone brush | only in Frames | changed: in the picture's editor too | 1 |
| Copy and paste, also from other programs | Edit | as is | 1 |
| PNG and PSD export; Photoshop's blending | Edit | as is | 1 |
| Compare two pictures; before and after | Bin, Edit | merged | 1 |
| Free pictures | World › Sketches | changed: the Sketches wall, where work begins; piles by hand | 1 |
| Pictures in any width and height | make forms | as is; the film's 16:9 is a *framing* laid over them (N1) | 1 |

## 2. The story → Storyboard, the board

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Shots in order; play the storyboard | Story | changed: keyframes, large | 1 |
| Several pictures become several shots | Bin | as is: brought in as sketches or as keyframes | 1 |
| Description and lines of a shot; who speaks | Story | as is, on the keyframe | 1 |
| Sequences (groups of shots) | Story | as is: chapters of the board | 3 |
| Copy a shot's things to others | Story | as is | 3 |
| Voices: Kokoro, a cloned voice (Qwen3-TTS), voice all lines | World, Story | as is: the voice on the character, the button on the line | 5 |
| Notes on the project | Project ▾ | as is | 1 |

## 3. Characters, props, places and the look → Cast

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Characters, props, places with versions | World | changed: they begin as a cut-out of a picture; can also be made from words or a file | 2 |
| Hero, references, candidates, roles | World | merged: the *basis*, chosen by hand | 2 |
| Sheet of words, colours, marks | World | as is, folded | 2 |
| The look: styles with samples, default style | World › Look | as is, plus a grade over the board | 2 |
| *Used in shots* | World | changed: *Side by side* | 2 |
| Standing-pose pictures (front, back, side) | World › Make | as is, offered when a 3D body is wanted | 3 |
| LoRA training from a character's pictures | the server only (its door went with D157) | put off: T2 shows it is not needed now (BQ9, D293) | – |
| Body fitted from the picture; 3D shell; skeleton, hands and feet corrected; weights, cut, clean, smooth | World › Clay | as is: *3D body* of a character | 3 |
| Pose library, poses saved for a character | Clay, World | as is | 3 |
| Mouth shapes | World | as is | 5 |
| A prop's 3D model from one picture or four sides; a model file | World, Bin | as is | 3 |
| A place's set fitted to a picture; blocks; faces filled, painted, cast on; a place of several pieces | World, Clay | as is: *Set* of a place | 3 |
| A place all round (360°), its depth as a surface; skies | World | as is | 3 |

## 4. Arranging in 3D → a keyframe's clay, and Shot

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Figures, props, sets, simple shapes, image planes, lights, meshes | Clay › Scene | as is | 3 |
| Cameras with lens, guides, looking through | the same | changed: a keyframe has one, a shot keys it | 3 |
| Move, turn, scale, snap, onto the surface, align, spread, repeat, group, parent, lock | the same | as is | 3 |
| Posing: joints, fingers, pins, look at, mirror | the same | as is | 3 |
| Things held in a hand | the same | as is | 3 |
| Ground with a shape, paths, sky, scattering | the same | as is | 3 |
| Colours, tiled pictures, painted and cast surfaces | the same | as is | 3 |
| Drawing over the scene | the same | merged: a layer of the picture | 3 |
| Still of the clay, and its depth | Clay › Render | as is | 3 |
| A picture drawn over the clay | Clay › Still, shot keys | as is: *Draw over the clay*, now also with the clay in its own colours (N9) | 3 |
| View layers of a scene | Clay | as is; *Layered* needs them (BQ4) | 5 |

## 5. Movement and clips → Shot

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Timeline with keys, curves, easing, holds, lanes | Clay | merged: the shot's one timeline | 4 |
| Motion library, own files, walking along a path, feet on the ground (*recording by mouse* stood here too, by mistake: loom2 never had it, [14 §1](14-the-shot.md)) | Clay | as is | 4 |
| Editing a motion | Clay › Animations | changed: opened from its block on the timeline | 4 |
| Animatic (the clay, recorded) | Clay | as is | 4 |
| Clip from keys, on LTX-2.3, LTX-2.5 or H3; also with the clay's depth | Draft | as is: *From the keyframes* | 4 |
| Clip on the clay's depth (*One pass*) | Draft | as is: *From the clay's movement* | 4 |
| From a still; first and last frame; camera moves | Draft | as is | 4 |
| From references (H3) | Draft | as is; the cast's basis fills it in. This also answers the owed *picture of another node* | 4 |
| From a sketch | Draft | through a picture: *A picture from what is drawn*, which becomes a keyframe ([14 §1](14-the-shot.md)) | 4 |
| A film as the shot's clip (D287); a frame of a clip as a picture | Bin, Frames | as is | 4 |
| Several takes kept, one picked; what is out of date | Draft | as is | 4 |
| Words for the gaps between keys; strengths | Draft | as is | 4 |
| Several shots in one pass | Episode | as is: pick neighbouring shots on the strip | 5 |
| *Layered*: each figure performed on its own, a plate, mattes, put together | Draft | as is, as one more way to a clip (BQ4) | 5 |
| The node editors of Draft and Post | Clay › Draft, Post | *Open as a graph*, in the Shot room (BQ3): the steps of its clips, one made at a time; finishing's in wave 5 | 4–5 |
| 16 to 24 frames a second | shot settings | as is | 4 |

## 6. Finishing → Shot, tracks above the clip

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Face, detail, repair, widen, clean up, creative | Post | as is, as tracks | 5 |
| Lip-sync, the mouth's lane | Post, Frames | merged into one track | 5 |
| Layers, masks (drawn, by object, followed), keyed position and opacity, grade | Post | as is | 5 |
| Paint, clone, erase on frames; onion skin | Frames | changed: strokes on the clip | 5 |
| Hold, replace, slip, drop frames; make a stretch again | Frames | as is, on a range of the timeline | 5 |
| Finished render, compare | Post | as is | 5 |

## 7. The cut → Episode

| Feature today | Today in | How | W |
| --- | --- | --- | --- |
| Tracks, trims, slip, slide, roll, razor, transitions, speed, freeze | Episode | as is | 6 |
| Captions, markers, colour | Episode | as is | 6 |
| Sound: gain, fades, ducking, loudness target, effects (VST3) | Episode | as is, effects folded | 6 |
| Movie, EDL, FCPXML, subtitles, Resolve package | Episode | as is | 6 |
| Assemble from the story; newer versions of a shot | Episode | changed: *Fill from the board*, *Newer takes* | 6 |

## 8. Around all of it

| Feature today | How | W |
| --- | --- | --- |
| Queue: one job on the card at a time, pause, cancel, progress, going back to where a job came from | as is | 1 |
| Time a job will take, before it runs | as is | 1 |
| Every setting reachable, declared once | as is | 1 |
| Choosing a model | changed: **every** model is listed, with its size and where it lies on the disk (BQ8) | 1 |
| Models & engine, fetching weights | as is | 1 |
| Licence questions | changed: taken as accepted and not asked while loom2 is being built; the question comes back at the alpha (BQ7, [06 §8](06-how-to-build-it.md)) | 1 |
| Command search, remapped keys, right-click menus | as is, plus the menu bar | 1 |
| The Bin: tree, search, tags, trash, reveal in folder, import | **as is**, beside the three rooms, and as a drawer in each (BQ1) | 1 |
| Undo everywhere, autosave, recovery after a crash | as is | 1 |
| Themes, density | as is | 1 |

## 9. New: what loom2 cannot do today

| # | Feature | Stands on | W |
| --- | --- | --- | --- |
| N1 | Keyframes with a framing over a picture of any shape; several keyframes from one picture | the store, the editor's crop | 1 |
| N2 | The Sketches wall; *Keep* and *Take off* | the store and its records | 1 |
| N3 | One making bar for the whole picture and for the selection | the forms and recipes there are | 1 |
| N4 | The board, large, sizes like a comic | – | 1 |
| N5 | A menu bar holding every command | the command list | 1 |
| N6 | The board as PDF or picture pages; speech balloons | the text tool | 1–2 |
| N7 | Click something in the picture and pick what to do with it; *Add to the cast* from it; *Make this one Joe* | SAM 3, smart select, cut-out tools, the character records | 2 |
| N8 | Which member, in which version, from which basis pictures, where in the picture: kept for every keyframe. On it: *Side by side*, *Made with an older one*, *Redo in the picked keyframes* | records written at making (lineage), fill with references | 2 |
| N9 | The clay in its own colours as a guide and as a source of basis pictures ([09 §4](09-consistency.md)) | made for the trial T2 (2026-12-28): each body's own picture on it, lit as the clay is. In the making bar with the cast (D293) | 2, 3 |
| N10 | The clay on the keyframe's own frame, laid over the picture | the 3D engine beside the editor's canvas | 3 |
| N11 | The arrangements of two keyframes become keys of the movement | shot keys, the other way round | 4 |
| N12 | One timeline from keyframes to frame fixes | three timelines there are | 4–5 |
| N13 | The board as the cut's guide track, keyframes standing in for clips | the cut's tracks | 6 |
| N14 | *Read the camera* and *Read the figures* from a picture: a help for the first arrangement, no longer something the plan leans on | SAM 3D Body: it reads both, the people and the camera (T1 passed, 2026-12-30) | wave 3, step 3b: built |
