# 04 · The decisions in force

Checked against the [decision log](../proto01/13-decision-log-and-open-questions.md) at D280, 2026-12-27. The log has the full text and the
reasons; this page has what still holds. If the two disagree, the higher number in the log wins.

## The rules above the others

| | |
| --- | --- |
| **Every setting in reach** (D269, after D197, D221, D233) | nothing is baked in, and no chain of models hides under one button |
| **Tools, not solutions** (D269, D221) | no templates, no one-click scenes; a model's fault gets a tool to correct it, not words tuned to one case |
| **More than one way to a result** (D259, D260, D287) | a shot may start from words, a picture, a clip, an imported film, a drawing, keys or a 3D scene |
| **Mouse first** (D19, D32) | every action can be clicked; keys are shortcuts, and can be changed (D72) |
| **One job on the graphics card at a time** (D97) | no exceptions without a decision |
| **Local only** | the cloud study was shelved |
| **Small drafts first** (D18) | 16:9, 24 frames a second, the draft size unless asked |
| **Help behind a ?** (D116) | no blocks of explanation on the screen |

## The shape of the app

| What holds | Decision | Replaced |
| --- | --- | --- |
| Eight tabs in the order of the work: World, Story, Clay, Post, Frames, Episode, Bin, Edit | D261, D265 | D12, D90, D95, D125, D157, D181, D197 |
| *Start…* is a sheet, not a tab | D262 | |
| World has Make, Edit and Clay | D197 | D161 |
| Clay has Scene and Draft; the old Process mode is gone | D263, D267 | D95, D121, D197 |
| One right column, Properties, with the Bin at its end | D217, D268 | inspectors in each place |
| Clay's tools on the left, their settings on the right | D272 | |
| The Bin is the one store; *Library* means reusable graphs and animations | D159, D266 | the Catalogue, D34 |
| Post is its own place and never changes the scene | D204 | D203's *Final* |
| Frames is its own place | D222 | |
| No marks for keep, reject or stars | D122 | |

## Shots and clips

| What holds | Decision | Replaced |
| --- | --- | --- |
| A shot is one scene and one draft graph; it has no versions | D197, D205 | versioned shots |
| Clay is the main road, not the only one | D259 | D197's clay-only rule |
| Draft makes every clip; adding a way never removes another | D260, D263 | |
| Draft and Post are node graphs that keep every take and know what is out of date | D210, D211 | D96 |
| A shot is out of date only when something it reads has changed | D178 | |
| Shot keys sit on their own lane, each drawn by its own job, all with one seed, each with a strength | D246, D248, D252 | |
| Clips from keys: LTX-2.3, LTX-2.5 or H3, each with its full settings; what the model leaves alone is folded away, what runs is said | D241, D249, D278 | "Not with H3: beats" in D193 |
| A clip from pictures of who and what it shows is a node of its own, *Clip from references*; the words count its pictures | D278 | — |
| Several shots in one pass: chained, cut apart again, framing named in the words | D251, D253, D256, D258 | |
| *Layered*: each figure performed in its own window, matted, put together | D163, D216, D267 | |
| 16 frames a second made into 24, or 24 from the start, for each shot | D102 | |

## Characters, props, places

| What holds | Decision | Replaced |
| --- | --- | --- |
| A character in a scene is its own shell on its own skeleton | D183, D190, D231 | the grey dummy |
| A character's sizes are read from an A-pose picture; its skeleton from the 3D body itself, fingers and feet too, and corrected by hand; shell weights can be corrected by hand | D140, D187–D191, D227–D234, D316 | the flat picture's joints as the only ones |
| A 3D model and its skeleton are two things, joined by a tick where the model is made. Only humans have the general skeleton, props none; skeletons of one's own come later | D317 | |
| The clay keeps a model's own hands and feet; with joints read from the model they bend. The fitted ones are two settings that are off | D296, D316 | the fitted hands and feet as the default (D136, D187, D188) |
| Poses and clips fit a character by contacts, without a model | D141 | |
| Pictures are made in a band at the foot: a selector (*Picture, Place, Character, Prop*), and three columns of one height when open | D298 | the making bar with one fold for all settings (wave 1), the look's own form at the right (2g) |
| A picture can be looked at large from its corner, over the room or in a window of its own | D299 | |
| A picture is edited from the pencil in its corner; the tools of an open picture are icons that all show and fit its height; its changes choose basis pictures from the small Bin | D301 | numbered empty boxes in the new version, *More tools* there |
| Every press of *Make* is kept as a small picture beside the selector and brings its fields back; a place's name is not told to the model unless chosen, and colours go as words; the people are counted from the menus only | D302 | the *n settings changed* line and the counting in the band (D298, D295) |
| How a picture or a 3D model was made stands in the tab *info* wherever one is picked, read from its record, with the values that ran; the words of somebody of the cast stay one click away beside their clay | D303 | the short facts of the large look (D299) and of a picked sketch |
| A picture cast on a place is kept with the place's version, for every keyframe; each one can be taken off again | D300 | casts that belonged to one scene, in the new version |
| A keyframe can have an arrangement of its own, made only when asked for; it is worked on in the Storyboard room, agrees with the picture through the framing, and is copied, never shared | D300 | clay behind a picture only from a scene of today's Clay (2f) |
| A look is given to the models by its words and LoRA files; its pictures only where the author switches it on, because the place in them comes along | D297 | a look's pictures always shown (D295) |
| Every prop is a 3D model, and stays its own thing in a hand | D109, D128, D129 | props as cut-outs |
| A prop can be built from pictures of its four sides: each picked by hand, framed by one tool, built by another; one picture stays the default | D282 | — |
| A place is background only | D271 | D108–D110 in part |
| A place's set is made of blocks; a place may be several pieces | D215, D275 | D143's fixed sets |
| A place all round is five tools, each its own button and form; its surface is a piece of the place | D279 | — |
| A place has one sky, a piece of it: a dome or a band, from a picture made for it or any other | D281 | — |
| A place's set and a prop's model show in 3D in World; the Bench is gone | D270 | D142 |
| Faces take a colour, a picture, a cast picture or painted words; a ground and a 3D model take a cast too | D273, D283 | |
| Every still, guide, final and animatic is drawn by a hidden engine apart from Clay's view; the 3D models are read once for both | D284 | |
| Ground, paths, sky and scattered things belong to the scene and use no graphics card; their points are dragged in the view; a figure's clip goes with the ground under its feet | D276, D285, D286 | D173, D174 (the old crowds) |
| Blocks are part of the background when a shot is split into layers | D226 | |
| References go to a model at their own shape | D194 | |

## Finishing and the cut

| What holds | Decision |
| --- | --- |
| Post's steps are layers over the draft; hiding one takes it back | D203, D206–D208, D218, D224 |
| EffectCraft does Post's compositing; it stays off the graphics card while a job runs | D112–D114 |
| Lip-sync in Frames can be built three ways, chosen for each stretch | D223 |
| The cut is a FilmCraft project file, edited inside loom2 | D126 |
| Sound tracks: gain, effects, width, volume, pan; one loudness target | D127 |

## The machine room

| What holds | Decision |
| --- | --- |
| ComfyUI runs the models, without its interface; its version is pinned | D2, D15, D150, D219 |
| Files are the truth, indexes can be rebuilt; how a thing was made is written when it is made | D10 |
| Every route needs the session's token | D67 |
| One declaration for each setting; the interface's types are generated | D38, D210 |
| Model knowledge is data | D65 |
| The editor matches Photoshop's blending, checked against real files | D31, D39, D40 |
| "Done" means measured: a model or a method is tried on the card before anything is built on it | D14, D74 |
| A failed test gets a cause; its evidence is kept and it is never tried again by itself | D280 |
| A read that Windows refuses is asked again; a command never | D280 |

## Reading the log

- **D31 is two decisions**: Klein's text reader, and the editor's blending.
- Some built decisions still say *proposed* or *accepted* in their status: D263, D267 and D269–D276 are all built. The journal is right.
- Tried and not taken: D131 (chained stills for a large camera move; D133 and D135 hold), D150 and D219 (newer engines), D220 (tuned lip-sync).
- D134 (another picture-to-3D model for `open`) was never built, since the author uses `full`.
