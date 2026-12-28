"""D287: an imported film as a clip of the project — the frames between two times at a rate and a size, a PNG master of their own (what a
shot, Frames, Post and an episode's cut read), the film's sound with them. A processor's job: no model, no engine.

The film stays what it is; the clip is a new thing made from it. What it is used for is the origin's: the open shot's clip (a for-shot
origin), a new shot of its own (`payload.use == "new"`), or only a clip in the Bin beside the film."""
from __future__ import annotations

import asyncio
import shutil
import time
from collections.abc import Callable, Iterator
from concurrent.futures import Future, ThreadPoolExecutor
from pathlib import Path, PureWindowsPath
from typing import TYPE_CHECKING, Any

import numpy as np
from PIL import Image

from .clips import HD_LINES, ClipStore
from .recipes import FilmClip

if TYPE_CHECKING:
    from .queue import JobQueue, JobRecord

MOST_FRAMES = 2400                                  # 100 s at 24: a clip of a shot, not a feature (a 1080p frame is about 3 MB on the disk)
WRITERS = 4                                         # frames written side by side


def film_name(rec: Any) -> str:
    """What the author calls the film: the file it was imported from."""
    src = (getattr(rec, "params", None) or {}).get("imported_from")
    return PureWindowsPath(str(src)).name if src else (getattr(rec, "prompt_text", None) or rec.id)


def film_seconds(rec: Any) -> float | None:
    """Its length as the import read it (a container that does not say is read until it ends)."""
    if rec.duration_s:
        return float(rec.duration_s)
    return rec.frames / rec.fps if rec.frames and rec.fps else None


def frame_count(recipe: FilmClip, seconds: float | None) -> int | None:
    end = min(x for x in (recipe.end_s or None, seconds) if x) if (recipe.end_s or seconds) else None
    return None if end is None else max(0, round((end - recipe.start_s) * recipe.fps))


def too_long(n: int) -> str:
    return f"that is {n} frames — a clip holds up to {MOST_FRAMES}: a shorter stretch of the film, or a lower rate"


def validate_film_clip(q: JobQueue, recipe: FilmClip) -> None:
    """At submit: a film of the project with no frames of loom2's own yet, and a stretch that lies in it."""
    rec = q.catalogue.get(recipe.asset_id)
    if rec is None or rec.trashed_at is not None:
        raise ValueError(f"{recipe.asset_id} is not in the project")
    if rec.kind != "video":
        raise ValueError(f"{film_name(rec)} is not a film")
    if (rec.params or {}).get("clip_id"):
        raise ValueError(f"{film_name(rec)} is a clip already — it can go to a shot as it is")
    seconds = film_seconds(rec)
    if seconds is not None and recipe.start_s >= seconds:
        raise ValueError(f"the film ends at {seconds:.2f} s — it cannot start at {recipe.start_s:g} s")
    n = frame_count(recipe, seconds)
    if n is not None and n > MOST_FRAMES:
        raise ValueError(too_long(n))


# ---- reading a film -------------------------------------------------------------------------------------------------------------------
def _matrix(frame: Any) -> str:
    """The colour matrix the film's picture is read with: the one it names, else BT.709 for HD and BT.601 below it, as players take it."""
    named = {1: "ITU709", 5: "ITU601", 6: "ITU601"}.get(int(getattr(frame, "colorspace", 2) or 2))
    return named or ("ITU709" if frame.height >= HD_LINES else "ITU601")


def _aspect(frame: Any) -> float:
    """How wide its pixels are for their height (1: square)."""
    sar = getattr(frame, "sample_aspect_ratio", None)
    return float(sar) if sar else 1.0


def _picture(frame: Any, aspect: float) -> Image.Image:
    """A decoded frame as it is seen: its colours by its own matrix, upright (a telephone's film carries a turn), its pixels square."""
    cs = int(getattr(frame, "colorspace", 2) or 2)
    arr = frame.to_ndarray(format="rgb24") if cs in (9, 10) else frame.to_ndarray(format="rgb24", src_colorspace=_matrix(frame))   # BT.2020: named in the file
    im = Image.fromarray(arr)
    if abs(aspect - 1.0) > 0.01:
        im = im.resize((max(2, round(im.width * aspect)), im.height), Image.LANCZOS)
    turn = round((getattr(frame, "rotation", 0) or 0) / 90) % 4            # anticlockwise quarters
    return im.transpose({1: Image.Transpose.ROTATE_90, 2: Image.Transpose.ROTATE_180, 3: Image.Transpose.ROTATE_270}[turn]) if turn else im


def frame_size(own: tuple[int, int], recipe: FilmClip) -> tuple[int, int]:
    """The clip's frame: even sizes (the proxy's format needs them)."""
    w, h = own if recipe.size == "own" else (recipe.w, recipe.h)
    return max(2, w - w % 2), max(2, h - h % 2)


def fitted(im: Image.Image, recipe: FilmClip) -> Image.Image:
    """The film's picture in the clip's frame: its own size, cut to fill it, or whole with black bars."""
    w, h = frame_size(im.size, recipe)
    if recipe.size == "own":
        return im if im.size == (w, h) else im.crop((0, 0, w, h))
    pick = max if recipe.size == "fill" else min
    k = pick(w / im.width, h / im.height)
    sized = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS)
    x, y = (w - sized.width) // 2, (h - sized.height) // 2
    if recipe.size == "fill":
        return sized.crop((-x, -y, -x + w, -y + h))
    out = Image.new("RGB", (w, h))
    out.paste(sized, (x, y))
    return out


def _open_at(path: Path, start_s: float) -> tuple[Any, float]:
    """The film opened just before `start_s` (its nearest key frame), and the time its clock starts at."""
    import av

    c = av.open(str(path))
    t0 = (c.start_time or 0) / av.time_base
    if start_s > 1.0:
        try:
            c.seek(int((t0 + start_s) * av.time_base), backward=True)
        except Exception:                                                  # noqa: BLE001 — a film with no index is read from its start
            c.close()
            c = av.open(str(path))
    return c, t0


def timed_frames(path: Path, start_s: float) -> Iterator[tuple[float, Any, float]]:
    """(seconds from the film's start, its frame, how long the film shows it) from just before `start_s` on."""
    c, t0 = _open_at(path, start_s)
    with c:
        if not c.streams.video:
            raise ValueError("the file has no picture")
        s = c.streams.video[0]
        s.thread_type = "AUTO"
        each = 1.0 / float(s.average_rate or 24)
        last = start_s - each
        for f in c.decode(s):
            last = f.time - t0 if f.time is not None else last + each
            yield last, f, each


def picture_at(path: Path, seconds: float) -> Image.Image:
    """The picture the film shows then (its last one when it is shorter)."""
    last = None
    for t, f, _each in timed_frames(path, seconds):
        if last is not None and t > seconds + 1e-3:
            break
        last = f
    if last is None:
        raise ValueError("the film has no picture")
    return _picture(last, _aspect(last))


def read_frames(path: Path, out: Path, recipe: FilmClip, *, progress: Callable[[int], None] = lambda n: None,
                cancelled: Callable[[], bool] = lambda: False) -> list[Path]:
    """The clip's frames as PNGs: at each of its own moments the picture the film shows then, so its speed stays whatever the rates. Stops
    early when cancelled (what it wrote so far is returned)."""
    out.mkdir(parents=True, exist_ok=True)
    end = recipe.end_s or float("inf")
    paths: list[Path] = []
    waiting: list[Future] = []

    def due(i: int) -> float:
        return recipe.start_s + i / recipe.fps

    with ThreadPoolExecutor(WRITERS) as pool:
        def write(frame: Any, aspect: float, until: float) -> None:
            """The clip's moments before `until` show `frame`: drawn once, written for each."""
            n = 0
            while due(len(paths) + n) < min(until, end) - 1e-3:
                n += 1
            if not n:
                return
            if len(paths) + n > MOST_FRAMES:
                raise ValueError(too_long(len(paths) + n))
            mine = [out / f"{len(paths) + k:06d}.png" for k in range(n)]
            paths.extend(mine)

            def save() -> None:
                fitted(_picture(frame, aspect), recipe).save(mine[0], compress_level=3)
                for p in mine[1:]:
                    shutil.copyfile(mine[0], p)
            waiting.append(pool.submit(save))
            if len(waiting) >= WRITERS * 2:                               # a few frames in memory, not the film
                waiting.pop(0).result()
            progress(len(paths))

        held: tuple[Any, float, float] | None = None
        for t, f, each in timed_frames(path, recipe.start_s):
            if cancelled():
                break
            if held is not None:
                write(held[0], held[1], t)
            if t >= end:
                held = None
                break
            held = (f, _aspect(f), t + each)
        if held is not None and not cancelled():
            write(*held)
        for w in waiting:
            w.result()
    return paths


def read_sound(path: Path, out: Path, start_s: float, seconds: float) -> Path | None:
    """The film's sound under the clip (up to stereo, 48 kHz at most), as long as the clip: quiet where the film has none. None: no sound."""
    import av
    import soundfile as sf

    c, t0 = _open_at(path, start_s)
    with c:
        if not c.streams.audio:
            return None
        s = c.streams.audio[0]
        rate = min(int(s.codec_context.sample_rate or 48000), 48000)
        ch = 1 if s.codec_context.channels == 1 else 2
        total = round(seconds * rate)
        data = np.zeros((total, ch), np.float32)
        to = av.AudioResampler(format="fltp", layout="mono" if ch == 1 else "stereo", rate=rate)
        at: int | None = None
        heard = False

        def lay(frames: list[Any]) -> None:
            nonlocal at, heard
            for x in frames:
                a = x.to_ndarray().T
                i0, i1 = max(0, at), min(total, at + len(a))              # type: ignore[arg-type, type-var]
                if i1 > i0:
                    data[i0:i1] = a[i0 - at:i1 - at]                      # type: ignore[operator]
                    heard = True
                at += len(a)                                              # type: ignore[operator]

        for f in c.decode(s):
            if at is None:                                                # the first piece's own time places it; the rest follow on
                at = round(((f.time or 0.0) - t0 - start_s) * rate)
            if at >= total:
                break
            lay(to.resample(f))
        if at is not None and at < total:
            lay(to.resample(None))
    if not heard:
        return None
    sf.write(str(out), data, rate, format="FLAC", subtype="PCM_16")
    return out


# ---- the job ---------------------------------------------------------------------------------------------------------------------------
def _hand_over(q: JobQueue, job: JobRecord, film: Any, clip_id: str, asset_id: str) -> str | None:
    """What the clip was made for: the shot's clip, a new shot, or a home beside the film. A shot finished or deleted meanwhile keeps the
    clip in the Bin — why is returned, never the job's failure."""
    from .bins import home_of, shot_home
    from .material import MaterialItem, shots_from
    from .story import FOR_SHOT, StoryStore, for_shot_target
    o = job.origin
    payload = (o.payload or {}) if o else {}
    store, home, why = StoryStore(q.ws), None, None
    try:
        if o and o.surface == FOR_SHOT:
            t = for_shot_target(payload)
            if t is None:
                raise ValueError("the origin names no shot")
            s = store.add_take(t[0], t[1], "clip", clip_id, use=True, source="bin")
            q.hub.broadcast("story.changed", {"kind": "shot", "id": s.id, "revision": s.revision})
            home = shot_home(q.groups, s, t[1]) if q.groups is not None else None
        elif payload.get("use") == "new":
            after = payload.get("after")
            after = after if isinstance(after, str) and store.flow_node(after) is not None else None   # the shot before went meanwhile: at the route's end
            n = shots_from(q.ws, [MaterialItem(kind="clip", id=clip_id)], after)[0]
            job.result["shot_id"] = n.shot_id
            q.hub.broadcast("story.changed", {"kind": "shot", "id": n.shot_id, "revision": 0})
            q.hub.broadcast("story.changed", {"kind": "flow", "id": n.id, "revision": 0})
            s = store.shot(n.shot_id) if n.shot_id else None
            home = shot_home(q.groups, s) if s is not None and q.groups is not None else None
    except Exception as e:                                                # noqa: BLE001 — the clip is made: it stays in the Bin
        why = str(e.args[0] if e.args else e)
    if q.groups is not None:
        home = home or home_of(q.groups, q.groups.parent.get(("asset", film.id)))
        if home is not None:
            q.groups.move([("asset", asset_id)], home.id)
            q.hub.broadcast("group.changed", {"ids": [home.id]})
    return why


async def run_film_clip(job: JobRecord, recipe: FilmClip, q: JobQueue) -> bool:
    film = await asyncio.to_thread(q.catalogue.get, recipe.asset_id)
    if film is None:
        raise ValueError(f"{recipe.asset_id} is not in the project")
    src, name, clips = q.ws.path / film.path, film_name(film), ClipStore(q.ws)
    if not src.is_file():
        raise ValueError(f"{name}: its file is gone")
    total = frame_count(recipe, film_seconds(film))
    tmp = q.ws.temp_dir / f"film-{job.id}"
    t0 = time.time()

    def progress(n: int) -> None:
        job.progress = min(1.0, n / total) * 0.9 if total else 0.0
        job.progress_text = f"reading the film {n}{f'/{total}' if total else ''}"

    try:
        paths = await asyncio.to_thread(read_frames, src, tmp / "frames", recipe, progress=progress, cancelled=lambda: job.id in q._cancel_requested)
        q.check_cancel(job)
        if not paths:
            raise ValueError(f"{name} shows nothing from {recipe.start_s:g} s on")
        length = len(paths) / recipe.fps
        sound = await asyncio.to_thread(read_sound, src, tmp / "sound.flac", recipe.start_s, length) if recipe.sound else None
        q.check_cancel(job)
        await q.irreversible(job)                                         # the clip lands once
        q.progress(job, "writing the clip")
        rec = await asyncio.to_thread(clips.create, paths, job_id=job.id, batch_id=job.batch_id, model_id="film", preset="draft", prompt=name, seed=0,
                                      fps=recipe.fps, start_asset_id="", beats=[], params={"recipe": recipe.model_dump(), "film": {"asset_id": film.id, "name": name}},
                                      timings={"read_s": round(time.time() - t0, 1)})
        if sound is not None:
            clips.keep_sound(rec, sound)
        rec = await asyncio.to_thread(clips.encode_proxy, rec, audio=clips.sound_file(rec))
    finally:
        await asyncio.to_thread(shutil.rmtree, tmp, ignore_errors=True)
    asset = await asyncio.to_thread(q.catalogue.ingest_file, q.ws.path / rec.proxy_path, kind="video", in_place=True, job_id=job.id, batch_id=job.batch_id,
                                    suite="animate", model_id="film", prompt_text=name, params={"clip_id": rec.id, "recipe": recipe.model_dump(), "film": rec.params["film"]},
                                    timings={"wall_s": q.wall_s()}, parents=[film.id], frames=rec.frames, fps=float(rec.fps), w=rec.w, h=rec.h,
                                    variant=job.variant, origin=job.origin)
    asset = await asyncio.to_thread(q.catalogue.make_thumbs, asset, clips.frame_path(rec.id, 0))
    rec.asset_id = asset.id
    rec.timings["wall_s"] = q.wall_s()
    clips.save(rec)
    q.hub.broadcast("asset.created", asset.model_dump())
    job.result["asset_ids"], job.result["clip_id"] = [asset.id], rec.id
    job.log_tail.append(f"clip {rec.id} of {name}: {rec.frames} frames @ {rec.fps} fps, {rec.w}×{rec.h}, {'with' if sound else 'no'} sound, in {time.time() - t0:.1f} s (CPU)")
    why = await asyncio.to_thread(_hand_over, q, job, film, rec.id, asset.id)
    if why:
        job.result["left_in_bin"] = why
        job.log_tail.append(f"the clip stays in the Bin: {why}")
    q.hub.broadcast("clip.ready", {"clip_id": rec.id, "asset_id": asset.id, "job_id": job.id, "frames": rec.frames, "fps": rec.fps, "w": rec.w, "h": rec.h,
                                   "origin": {**job.origin.model_dump(), "payload": {**(job.origin.payload or {}), **({"shot_id": job.result["shot_id"]} if job.result.get("shot_id") else {}),
                                                                                    **({"left_in_bin": why} if why else {})}} if job.origin else None})
    return True
