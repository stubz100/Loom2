# 05 · What is open

As of 2026-12-29, after wave 1 of the new version. When something here is done, it leaves this page and its result goes into 01–04.

## Next: the new version

**Storyboard first** (D288–D293): the plan, its seven waves and its trials are in [proto05](../proto05/06-how-to-build-it.md). Today's version gets repairs only.

**The author makes six keyframes of their own** in the Storyboard room (*New version* in the top bar). Wave 1 is built; nothing of wave 2 is begun before this, because the answer can change the plan.

The trial on consistency is judged (2026-12-29, D293): FLUX.2 dev shown the clay in its own colours keeps who people are and where they stand, so clay assets become part of the cast in wave 2 ([10](../proto05/10-the-trial.md)). Not tried
yet, and worth a small trial before one way is made the default: the same with the place as a clay set.

T4 passed on 2026-12-29: the picture editor and the 3D view can both be live in one window ([06 §3](../proto05/06-how-to-build-it.md)).

**For the alpha:** licence ticks ask again, and whether an `open` build is wanted (D290).

## A fault to mend

**With the WebGL2 renderer, adjustment and filter layers are not drawn.** The picture on the screen looks as if they were not there; the saved picture is right, because the server makes it. loom2 uses WebGPU where it can, as Edge does on
the author's machine, and WebGL2 only when WebGPU draws nothing or when it is picked with the badge in the strip. The shader counts in whole numbers for its noise, and Pixi compiles it for an older shader language that has none
(`'uint' : syntax error`). Found and seen on the author's card on 2026-12-29, while the crash below was mended. A first step is small, saying in `adjustFilters.ts` which shader language it is. Whether that is all is not known: an
older note counts 38 comparisons that differ with WebGL2 (`frontend/src/suites/edit/AGENTS.md`, 17). Once it draws, the browser scenarios can look at the colours too. The author said go on 2026-12-29; it is next.

Mended on 2026-12-29: the crash when a picture with an adjustment layer was left and come back to.

## Small things owed

What draws on a model ends with a run on the graphics card, one job at a time, and pictures or clips for the author.

- Pixal3D 4 sides spends about 11 of its 12 minutes reading the pictures, in one step of the engine's. Whether that can be made faster was not looked at.
- On Windows a file that is being read cannot be deleted. The Frames bench waits for the reader since 2026-12-29; about 35 other places delete a file directly (`finishers.py`, `cuts.py`, `queue.py` and others).
  None has failed so far; each wants a look, whether a page can be reading its file (`fsio.unlink` waits).
- A picture made by another node of the draft as one of *Clip from references*' pictures: not built for today's version, the new version's basis pictures answer it.

## To decide

| | When |
| --- | --- |
| Kits: ready sets of things for a place. Put off by the author until the World waves were done (D273) | after the list above |
| MoGe-2 in the `open` build, after its licence changed ([03](03-models.md)) | only if `open` comes back (D290) |
| Blender exchange, and workspaces the author can arrange (proto03's K10 and K11) | optional |

## Waiting on the author

- **A walk through the app by hand** since the workflow review. Best after the World tools, so it is done once.
- **A look at** the shell bench and its racks, and at a scene's groups and fingers (D230–D240); at the clips of H3 from keys and from references (KY6, KY7).

## Known, not explained

- Windows now and then refuses a connection (`ERR_NO_BUFFER_SPACE`) with most ports free; about nine times since October. loom2 asks again and
  says so if the read stays lost (D280). Why Windows does it is not known: [the tests reviewed](../proto04_tests/00-review.md).
- Once, on 2026-12-27, a server test hung while its server closed. It has not come back in ten runs under load.
- Wan Animate gives a different result each time, even with the same seed; LTX gives one of two pictures depending on the engine's session.
  Compare several runs, and LTX only within one session.
