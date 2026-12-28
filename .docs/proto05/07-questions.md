<!-- markdownlint-disable MD013 -->
# 07 · Questions

**Answered by the author on 2026-12-28.** The questions stand as they were asked (they still say *panel*; it is a *keyframe* now), the answers and what follows from them are below.

| # | Question | Recommended | Otherwise |
| --- | --- | --- | --- |
| **BQ1** | **Three rooms, *Storyboard · Shot · Episode*, and the panel as the one thing that goes through them?** Everything else hangs on this ([02](02-the-new-workflow.md), [03](03-the-rooms.md)) | yes | say what is missing or wrongly placed |
| **BQ2** | **Does a story branch?** The Flow has choices, conditions and variables, as for a game | no: one order, the Flow is left out | keep a branch as a second board that starts from a panel |
| **BQ3** | **Node graphs:** keep them as something to edit? | not at first: the steps show as a list in *Properties*, the graph works underneath | an *Open as a graph* window over the Shot room, from wave 4 |
| **BQ4** | **Each figure performed on its own (*Layered*):** needed? | put off; ask again after wave 5, with clips to compare | build it into wave 5 as one more way to a clip |
| **BQ5** | **The shape of panels.** A comic's panels differ in shape, a film's frames do not | every picture has the project's format, 16:9 by default. The page may show it larger, smaller or cropped, and the film uses the whole | free shapes; the film then crops or widens them |
| **BQ6** | **Built beside today's version, in this repository, on the same server?** ([06 §1](06-how-to-build-it.md)) | yes | a repository of its own, with a copy of the server |
| **BQ7** | **The `open` build:** keep it working in the new version? | drop it until someone wants it. The rules on licences for `full` stay | keep it; every feature then needs an open model |
| **BQ8** | **A shorter list of models** in the choosers, the rest behind a tick ([05 §4](05-features-left-out.md)) | yes | show all |
| **BQ9** | **Training a LoRA from a member of the cast:** bring its door back? | yes, but after T2 shows whether it is needed | leave it out |
| **BQ10** | **What first?** | wave 1, then stop and try it. T1, the reading of figures, in between, because wave 3 hangs on it | T1 first, before anything is built |

Two smaller ones, only if the author has an opinion:

- **Names.** *Panel, try, cast, clay, shot, episode, scraps.* The words are cheap to change now and dear later.
- **The clay for every image.** The study offers it on every panel and never asks for it ([02 §7](02-the-new-workflow.md)). If it should be made by default when a
  panel's picture is settled, that is possible as a tick in the project's settings, with its cost shown.

## The answers

| # | The author | What follows |
| --- | --- | --- |
| **BQ1** | "I would also keep the Bin - just to see everything in one place for a project - but generally agree to this layout." | three rooms and the Bin beside them ([03 §5](03-the-rooms.md)) |
| **BQ2** | "no branching, variables and flow for now" | the Flow is left out |
| **BQ3** | "Open as a graph over the Shot room" | the node editors stay, from wave 4 |
| **BQ4** | "build it into wave 5 as one more way to a clip" | *Layered* and the view layers it needs, wave 5 |
| **BQ5** | "free shapes could enable better resolution for small detail - I'd keep free shapes, then keyframes should crop or scale to the project's 16:9 format" | pictures of any shape, and a *framing* on every keyframe ([02 §2](02-the-new-workflow.md)) |
| **BQ6** | "yes, per your recommendation" | beside today's version, same repository, same server |
| **BQ7** | "drop it … all models that are licence locked should be accepted by default while building and testing the application. this will be changed when the application is in alpha state" | no `open` for new work; [06 §8](06-how-to-build-it.md), with what must be undone at the alpha |
| **BQ8** | "show all (including size and location on disk)" | [05 §4](05-features-left-out.md) |
| **BQ9** | "yes, but only after T2 shows whether it is needed" | LoRA training waits for T2 |
| **BQ10** | "per your recommendation" | wave 1, then stop and try it. The trial beside it is now T2, not T1: see below |
| **Names** | "we could establish a jargon dictionary what we mean by these" | [08](08-dictionary.md) |
| **Clay for every image** | "no - … the storyboarding starts with prototyping, where a lot of images created, but only a few will be kept as "keyframes" … these may be converted to clay, if the multi-image animations won't yield useful shots. … create clay assets from some, then use those clay assets to create new "keyframes". I would rethink how we could incorporate consistency into storyboarding using clay, and also, flux.2-dev has proven very consistent in the past just by adding accurate images as basis." | the panel became **sketches and keyframes** ([02](02-the-new-workflow.md)); clay is made on demand; consistency rethought ([09](09-consistency.md)) |

## What Claude changed because of them, for the author to check

1. **The trial beside wave 1 is T2 (consistency), not T1 (reading figures).** T1 was early because every picture was to get a clay. That is gone, and consistency now carries the storyboard.
2. ***Keyframe* is a picture of the story, *key* a mark on a track.** Other programs mix the two.
3. **The Sketches wall is where a project opens**, not the board.
