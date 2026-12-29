# 05 · What is open

As of 2026-12-29, after wave 1 of the new version. When something here is done, it leaves this page and its result goes into 01–04.

## Next: the new version

**Storyboard first** (D288–D295): the plan, its seven waves and its trials are in [proto05](../proto05/06-how-to-build-it.md). Today's version gets repairs only.

**Wave 2, the cast**, is being built: the author asked for it on 2026-12-29, so it does not wait for their six keyframes. Of its seven steps ([11](../proto05/11-the-cast.md)) the records, the Cast view,
picking a thing in a picture, names in the words, and *Redo in the picked keyframes* with *Make this one …* and *Find them* are done; next is the clay in its own colours (2f). The six keyframes are still wanted, no rush: what the author finds while making them in the Storyboard room (*New version* in the top bar) can change the plan.

The trial on consistency is judged (2026-12-29, D293): FLUX.2 dev shown the clay in its own colours keeps who people are and where they stand, so clay assets become part of the cast in wave 2 (step 2f) ([10](../proto05/10-the-trial.md)). Not tried
yet, and worth a small trial before one way is made the default: the same with the place as a clay set.

T4 passed on 2026-12-29: the picture editor and the 3D view can both be live in one window ([06 §3](../proto05/06-how-to-build-it.md)).

**For the alpha:** licence ticks ask again, and whether an `open` build is wanted (D290).

## Small things owed

What draws on a model ends with a run on the graphics card, one job at a time, and pictures or clips for the author.

- Pixal3D 4 sides spends about 11 of its 12 minutes reading the pictures, in one step of the engine's. Whether that can be made faster was not looked at.
- On Windows a file that is being read cannot be deleted. The Frames bench waits for the reader since 2026-12-29; about 35 other places delete a file directly (`finishers.py`, `cuts.py`, `queue.py` and others).
  None has failed so far; each wants a look, whether a page can be reading its file (`fsio.unlink` waits).
- The editor's *Pick colour* divides by the transparency once more than it should with WebGPU, so a colour picked from a half-transparent spot with nothing behind it would come out too bright. Read in the code on 2026-12-29, not tried.
- **Three clicks with Ctrl held in the Bin.** Edge's own *magnify image* opened over a picture when Ctrl was pressed twice above it, and the page took no more clicks. Mended for the tiles of the Storyboard room on 2026-12-29 (the
  browser no longer sees a picture there, only the tile). The Bin's tiles are built the same way and were left as they are; whether loom2's own window does it too was not looked at.
- **Words find one thing.** SAM 3 gives back only the best match for a few words unless a number follows them (*chair:8*), so *look for it* with "chair" picks one chair. A *how many* beside the words would say so.
- **Somebody there twice** can be told by counting whole figures: 11 of 11 in the trial's pictures, nobody named wrongly (2026-12-29, [11](../proto05/11-the-cast.md)). The note beside a new picture is not built; it fits step 2f.
- *Change…* in the Storyboard room is today's column of the picture editor and still says *references* and *candidate*, which the new version calls basis pictures and sketches.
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
