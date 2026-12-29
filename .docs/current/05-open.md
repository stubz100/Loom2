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

**Coming back to a picture with an adjustment layer crashes the editor**, in today's version and in the new one: *Edit could not be shown*. Open such a picture, go to another place, come back. Found by T4 on
2026-12-29, seen again in a test of its own. `adjustFilters.ts` keeps each adjustment's filter for good, but the filter is destroyed with the canvas that drew it, and the next canvas uses the dead one. Mending it is
small: forget the filter when it is destroyed, with a browser scenario that leaves and comes back. It waits for the author's word.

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
