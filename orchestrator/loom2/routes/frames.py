"""FB0 (D221, D222; .docs/proto03_frames): the Frames bench — sessions opened from Post, their frames and sound, the edit list (FB1–FB4), written back."""
from __future__ import annotations

import asyncio
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from PIL import Image
from pydantic import BaseModel, Field

from ..compositions import CompositionStore
from ..finals import FinalStore
from ..effectcraft import EffectCraftError
from ..frames_bench import (REMAKE, FrameEdit, FrameSession, FrameStore, add_frame_op, add_stroke, change_edit, MOUTH, add_mouth, bench_node_id, chart_of, open_other, place_bench_node, write_clip, check_remake, covered, fail_remake, finish_remake, laid_lines, laid_speakers, move_word, propose_shapes, set_shapes,
                            slip_shapes, words_available,
                            open_in_edit, open_session, put_back, remake_recipe, render_frames, sound, write_back)
from ..fsio import StateError, new_id
from ..origin import JobOrigin
from ..schemas import Deleted
from .deps import Svc

router = APIRouter(tags=["frames"])
NO_STORE = {"Cache-Control": "no-store"}                    # a session's frames change when it is written again or reopened


class FramesOpenBody(BaseModel):
    source: Literal["post", "graph_node", "bin_clip"] = Field("post", description="Post (a layer of its composition); FB6: a Post-graph node's "
                                                              "frames, or a clip of the Bin (a shot's take opens as that take).")
    final_id: str | None = None
    layer_id: str | None = None
    scope: Literal["below", "layer"] = Field("below", description="Everything from the layer down as Post shows it (a step's input), or "
                                             "the layer's own frames (written back as a take of it, under its matte).")
    graph_id: str | None = Field(None, pattern=r"^grf_[A-Za-z0-9_]{1,40}$")
    node_id: str | None = Field(None, pattern=r"^[A-Za-z0-9_]{1,40}$")
    asset_id: str | None = Field(None, pattern=r"^ast_[A-Za-z0-9_]+$")


class CloneSource(BaseModel):
    mode: Literal["shift", "frame"] = Field("shift", description="Where the clone reads: frames earlier or later than each frame it paints "
                                            "(shift), or one frame for all of them (frame).")
    value: int = Field(-1, description="The shift in frames (−2: two frames earlier), or the frame read.")


class StrokeBody(BaseModel):
    """FB1: one Paint stroke on a frame or a range, as the author drew it (the frame's pixels)."""
    kind: Literal["brush", "clone", "eraser"]
    frames: list[int] = Field(min_length=2, max_length=2, description="The first and last frame the stroke lasts (the same for one frame).")
    points: list[list[float]] = Field(min_length=1, max_length=4000)
    diameter: float = Field(24.0, ge=1.0, le=2000.0)
    hardness: float = Field(80.0, ge=0.0, le=100.0)
    opacity: float = Field(100.0, ge=1.0, le=100.0)
    color: list[float] | None = Field(None, min_length=3, max_length=4, description="Brush: RGB(A), 0–1.")
    source: CloneSource | None = None
    offset: list[float] | None = Field(None, min_length=2, max_length=2, description="Clone: where it reads, from where it paints (source − "
                                       "destination, pixels).")


class FrameOpBody(BaseModel):
    """FB2: an operation on the frames of a range (before any paint)."""
    kind: Literal["hold", "replace", "drop"]
    frames: list[int] = Field(min_length=2, max_length=2, description="The first and last frame the operation acts on.")
    source: int | None = Field(None, ge=0, description="Hold: the frame shown over the range.")
    from_: int | None = Field(None, ge=0, alias="from", description="Replace: the first frame read — the range shows the frames from there on "
                              "(the range's own first frame minus some frames: the range slipped later by as many).")


class EditFrameBody(BaseModel):
    frame: int = Field(ge=0)


class EditFrameOpened(BaseModel):
    document_id: str
    session: FrameSession


class PutBackBody(BaseModel):
    document_id: str


class RegionKey(BaseModel):
    frame: int = Field(ge=0)
    box: list[float] = Field(min_length=4, max_length=4, description="[x, y, w, h] in the frame's pixels.")


class RemakeBody(BaseModel):
    """FB4: make a region of a range again with a model — the frames under the paint, the region's boxes eased between their keys."""
    preset: Literal["repair", "cleanup", "face", "lipsync"]
    frames: list[int] = Field(min_length=2, max_length=2, description="The first and last frame made again.")
    keys: list[RegionKey] = Field(min_length=1, max_length=200, description="The region at some frames; between two keys it moves "
                                  "evenly, before the first and after the last it stays.")
    feather: float = Field(12.0, ge=0.0, le=200.0, description="How far in from the region's edge the new frames fade in (pixels); "
                           "outside the region the frames are exactly as they were.")
    strength: float = Field(0.10, ge=0.02, le=0.9)
    words: str | None = Field(None, max_length=1000)
    seed: int = 0
    ref_asset: str | None = Field(None, description="Face / Lip-sync: the face made from this Bin picture (none: the person's own).")
    speaker: str | None = Field(None, max_length=80, description="Lip-sync: whose lines move the mouth (blank: the only speaker).")
    mouth: Literal["head", "model"] = "head"
    lane: bool = Field(False, description="Lip-sync: the head follows the mouth lane (the chart's pictures of the speaker named in `profile`), "
                       "not a talking head.")
    profile: str | None = Field(None, description="The character whose mouth chart the lane's shapes are (with `lane`).")
    version: str | None = None


class Speaker(BaseModel):
    id: str
    name: str
    lines: int


class SpeakerList(BaseModel):
    items: list[Speaker]


class LaidLine(BaseModel):
    """FB5: a line laid on the shot's lanes over the session — its frames, and its words once placed."""
    layer: int
    asset_id: str | None = None
    speaker: str | None = None
    name: str = ""
    text: str = ""
    f0: int
    f1: int
    placed: bool
    chart: dict[str, Any] | None = Field(None, description="The speaker's mouth chart: profile, version, name, closeup, shapes {key: asset} "
                                           "(none: no close-up yet).")


class LaidLineList(BaseModel):
    items: list[LaidLine]
    aligner: str | None = Field(None, description="Why the words cannot be placed by the model here (none: they can).")


class ShapeSet(BaseModel):
    frames: list[int] = Field(min_length=2, max_length=2, description="The first and last frame the shape is set on.")
    shape: Literal["rest", "MBP", "AI", "E", "O", "UW", "FV", "LTh", "CDG"] | None = None


class SlipBody(BaseModel):
    by: int = Field(ge=-120, le=120, description="Frames the mouth lane moves against the sound (later when positive).")


class MouthPaste(BaseModel):
    """FB5 (D223 a): the mouth lane's shapes pasted from the speaker's chart onto a range, inside the head's region."""
    frames: list[int] = Field(min_length=2, max_length=2)
    keys: list[RegionKey] = Field(min_length=1, max_length=200, description="The head's box at some frames (the region tool's), cut as the close-up was.")
    profile: str = Field(description="The character whose mouth chart is pasted.")
    version: str | None = Field(None, description="Its version (none: the current one).")
    scale: float = Field(1.0, ge=0.3, le=3.0, description="The mouth's size against the region's cut (1: as the close-up was cut).")
    offset: list[float] = Field(default_factory=lambda: [0.0, 0.0], min_length=2, max_length=2, description="The mouth moved by this much "
                                "(pixels: right, down) from where her lips were found.")


class WordsBody(BaseModel):
    layer: int = Field(ge=0, description="The line: its audio layer on the composition's lanes.")
    bias_ms: float = Field(65.0, ge=-500.0, le=500.0, description="The words placed this much earlier than the aligner says (D238: its rack; 65 ms, E82).")


class WordsQueued(BaseModel):
    job_id: str


class WordMove(BaseModel):
    layer: int = Field(ge=0)
    index: int = Field(ge=0, description="The word's place in the line.")
    f0: int = Field(ge=0, description="Its first frame.")
    f1: int = Field(ge=1, description="The frame after its last.")


class EditBody(BaseModel):
    on: bool


class FrameSessionList(BaseModel):
    items: list[FrameSession]


class FramesWritten(BaseModel):
    kind: Literal["step", "take", "clip", "node"]
    id: str
    session: FrameSession


def _get(ws, sid: str) -> FrameSession:
    s = FrameStore(ws).get(sid)
    if s is None:
        raise HTTPException(404, f"no Frames session {sid}")
    return s


@router.get("/frames", response_model=FrameSessionList)
async def frames_list(svc: Svc, final_id: str | None = None):
    """The bench's sessions, newest first (those of one final when named)."""
    ws, _, _ = svc.require_project()
    return {"items": [s.model_dump() for s in await asyncio.to_thread(FrameStore(ws).list, final_id)]}


@router.post("/frames", response_model=FrameSession)
async def frames_open(svc: Svc, body: FramesOpenBody):
    """A session opened from Post: a layer's own frames at once; the stack from a layer down by a queued render (`frames_open`). FB6: a
    Post-graph node's frames or a Bin clip, at once."""
    ws, _, _ = svc.require_project()
    if body.source != "post":
        if (body.source == "graph_node" and not (body.graph_id and body.node_id)) or (body.source == "bin_clip" and not body.asset_id):
            raise HTTPException(422, "name what to open: the graph and its node, or the clip")
        try:
            s = await asyncio.to_thread(open_other, ws, body.source, graph_id=body.graph_id, node_id=body.node_id, asset_id=body.asset_id)
        except (ValueError, OSError) as e:
            raise HTTPException(422, str(e))
        svc.hub.broadcast("frames.updated", {"id": s.id, "state": s.state})
        return s.model_dump()
    if not body.final_id or not body.layer_id:
        raise HTTPException(422, "name the final and its layer")
    f = await asyncio.to_thread(FinalStore(ws).get, body.final_id)
    if f is None:
        raise HTTPException(404, "final not found")
    c = await asyncio.to_thread(CompositionStore(ws).get, f)
    point = next((cl for cl in c.layers if cl.id == body.layer_id), None) if c else None
    if point is None:
        raise HTTPException(422, "open the shot's Post first: the bench opens a layer of its composition")
    name = f"{point.name} down" if body.scope == "below" else point.name
    try:
        s = await asyncio.to_thread(open_session, ws, f, "post_below" if body.scope == "below" else "post_layer", body.layer_id, name)
    except ValueError as e:
        raise HTTPException(422, str(e))
    if body.scope == "below":
        if svc.queue is None:
            raise HTTPException(503, "the queue is not running")
        job = svc.queue.submit({"kind": "frames_open", "session_id": s.id}, origin=JobOrigin(suite="stage", surface="frames_open", ref=s.id))[0]
        s.job_id = job.id
        s = await asyncio.to_thread(FrameStore(ws).save, s)
    svc.hub.broadcast("frames.updated", {"id": s.id, "state": s.state})
    return s.model_dump()


@router.get("/frames/{sid}", response_model=FrameSession)
async def frames_get(svc: Svc, sid: str):
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    if svc.queue is not None:
        resume_remakes(svc, s)                                         # FB4
    return s.model_dump()


@router.delete("/frames/{sid}", response_model=Deleted)
async def frames_delete(svc: Svc, sid: str):
    """The session's folder goes; what it wrote back (a step, a take) stays in Post."""
    ws, _, _ = svc.require_project()
    await asyncio.to_thread(_get, ws, sid)
    await asyncio.to_thread(FrameStore(ws).delete, sid)
    svc.hub.broadcast("frames.updated", {"id": sid, "state": "deleted"})
    return {"deleted": sid}


@router.get("/frames/{sid}/frame/{n}")
async def frames_frame(svc: Svc, sid: str, n: int, size: int = 0, which: Literal["in", "out"] = "out"):
    """A frame of the session as PNG — `out` (what the edit list makes) or `in` (as opened); with `size` a WebP thumbnail for the strip."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    if not 0 <= n < s.frames:
        raise HTTPException(404, "frame not found")
    st = FrameStore(ws)
    p = st.frame_path(s, n, which)
    if not p.is_file():
        raise HTTPException(404, "frame not found")
    if size:
        size = max(32, min(512, int(size)))
        thumb = st.dir(sid) / "strip" / f"{which}_{n:04d}_{size}_{p.stat().st_mtime_ns}.webp"

        def make() -> None:
            thumb.parent.mkdir(parents=True, exist_ok=True)
            with Image.open(p) as im:
                im = im.convert("RGB")
                im.thumbnail((size, size), Image.LANCZOS)
                im.save(thumb, "WEBP", quality=80, method=4)
        if not thumb.is_file():
            await asyncio.to_thread(make)
        return FileResponse(thumb, media_type="image/webp", headers=NO_STORE)
    return FileResponse(p, media_type="image/png", headers=NO_STORE)


@router.get("/frames/{sid}/sound.wav")
async def frames_sound(svc: Svc, sid: str):
    """The shot's lines mixed over the session's length (404 when no line plays)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    p = await asyncio.to_thread(sound, ws, s)
    if p is None or not p.is_file():
        raise HTTPException(404, "no line plays in this shot")
    return FileResponse(p, media_type="audio/wav", headers=NO_STORE)


def _ec(svc):
    if svc.effectcraft is None:
        raise HTTPException(503, "EffectCraft is not available")
    return svc.effectcraft


@router.post("/frames/{sid}/strokes", response_model=FrameSession)
async def frames_stroke(svc: Svc, sid: str, body: StrokeBody):
    """FB1: a Paint stroke — Brush, Clone Stamp (from another frame, or another place) or Eraser (the bench's own paint) — on a frame or a
    range: an entry of the session's edit list, drawn into its project, its frames rendered (D113's on-demand render, no job)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    data = {"points": [[float(v) for v in q[:3]] for q in body.points], "diameter": body.diameter, "hardness": body.hardness, "opacity": body.opacity}
    if body.kind == "brush":
        data["color"] = [*(body.color or [1.0, 1.0, 1.0]), 1.0][:4]
    if body.kind == "clone":
        data |= {"source": (body.source or CloneSource()).model_dump(), "offset": list(body.offset or [0.0, 0.0])}
    e = FrameEdit(id=new_id("edt"), kind=body.kind, frames=list(body.frames), data=data)
    try:
        s = await asyncio.to_thread(add_stroke, ws, _ec(svc), s, e)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except ValueError as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.post("/frames/{sid}/frame-ops", response_model=FrameSession)
async def frames_frame_op(svc: Svc, sid: str, body: FrameOpBody):
    """FB2: hold a frame over a range, replace a range by other frames (or slip it), drop a range and fill it from its neighbours — an
    entry of the edit list, acting before any paint."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    data = {"source": body.source} if body.kind == "hold" else {"from": body.from_} if body.kind == "replace" else {"fill": "blend"}
    e = FrameEdit(id=new_id("edt"), kind=body.kind, frames=list(body.frames), data=data)
    try:
        s = await asyncio.to_thread(add_frame_op, ws, svc.effectcraft, s, e)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except (ValueError, TypeError) as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.post("/frames/{sid}/edit-frame", response_model=EditFrameOpened)
async def frames_edit_frame(svc: Svc, sid: str, body: EditFrameBody):
    """FB3: the frame as the list makes it now under the paint, opened as an Edit document — its neighbours beside it, hidden, for reference."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        doc_id = await asyncio.to_thread(open_in_edit, ws, svc.require_documents(), s, body.frame)
    except ValueError as x:
        raise HTTPException(422, str(x))
    return {"document_id": doc_id, "session": (await asyncio.to_thread(_get, ws, sid)).model_dump()}


@router.post("/frames/{sid}/put-back", response_model=FrameSession)
async def frames_put_back(svc: Svc, sid: str, body: PutBackBody):
    """FB3: the Edit document put back at its frame — a `picture` entry of the list (the same entry when put back again)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = await asyncio.to_thread(put_back, ws, svc.effectcraft, svc.require_documents(), s, body.document_id)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except StateError as x:                                              # no such document
        raise HTTPException(404, str(x))
    except (ValueError, KeyError) as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


_FOLLOWED: set[str] = set()                                    # FB4: the remakes a follower watches (one each)
DONE, FAILED = ("done",), ("failed", "cancelled")


def follow_remake(svc, sid: str, eid: str, job_id: str, poll_s: float = 0.5) -> None:
    """FB4: the remake's job chain followed on the loop — each step's `next_job_id` in turn (the face's heads, the lip-sync's voices); the
    last one's frames composited into the session when it is done, the remake failed with the reason otherwise."""
    if eid in _FOLLOWED:
        return
    _FOLLOWED.add(eid)

    async def run() -> None:
        jid = job_id
        try:
            ws = svc.ws
            while True:
                j = svc.queue.get(jid) if svc.queue is not None else None
                if j is None:
                    raise ValueError(f"the job {jid} is gone")
                if j.status in FAILED:
                    raise ValueError(f"{j.status}: {j.error or 'no reason given'}")
                if j.status in DONE:
                    nxt = (j.result or {}).get("next_job_id")
                    if not nxt:
                        break
                    jid = nxt
                    await _mark(ws, sid, eid, {"job_id": jid})
                    continue
                if j.status == "running":
                    await _mark(ws, sid, eid, {"status": "running"})
                await asyncio.sleep(poll_s)
            s = FrameStore(ws).get(sid)
            if s is None:
                return
            s = await asyncio.to_thread(finish_remake, ws, svc.effectcraft, s, eid, list(j.result.get("frames") or []))
            svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
        except Exception as x:                                          # the reason kept on the edit, shown in the list
            s = FrameStore(svc.ws).get(sid) if svc.ws is not None else None
            if s is not None:
                await asyncio.to_thread(fail_remake, svc.ws, s, eid, str(x))
                svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
        finally:
            _FOLLOWED.discard(eid)
    asyncio.get_running_loop().create_task(run())


async def _mark(ws, sid: str, eid: str, data: dict) -> None:
    s = FrameStore(ws).get(sid)
    e = next((x for x in s.edits if x.id == eid), None) if s else None
    if e is None or all(e.data.get(k) == v for k, v in data.items()):
        return
    e.data |= data
    await asyncio.to_thread(FrameStore(ws).save, s)


def resume_remakes(svc, s: FrameSession) -> None:
    """A remake queued or running that no follower watches (the orchestrator restarted) followed again from its last job."""
    for e in s.edits:
        if e.kind == REMAKE and e.data.get("status") in ("queued", "running") and e.data.get("job_id") and e.id not in _FOLLOWED:
            follow_remake(svc, s.id, e.id, e.data["job_id"])


@router.get("/frames/{sid}/lines", response_model=LaidLineList)
async def frames_lines(svc: Svc, sid: str):
    """FB5: the lines laid on the shot's lanes that play over the session, with where they play in frames and whether their words are placed."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    rows = await asyncio.to_thread(laid_lines, ws, s)
    placed = {x.layer for x in s.lip.lines if x.words}
    _, why = words_available(svc.app.settings, svc.roster) if svc.roster is not None else (None, "the models are not scanned yet")
    return {"items": [{"layer": r["layer"], "asset_id": r["asset_id"], "speaker": r["speaker"], "name": r["name"], "text": r["text"],
                       "f0": max(0, int(round(r["in"] * s.rate))), "f1": min(s.frames, int(round(r["out"] * s.rate))), "placed": r["layer"] in placed,
                       "chart": await asyncio.to_thread(chart_of, ws, r["speaker"])} for r in rows],
            "aligner": why}


@router.post("/frames/{sid}/words", response_model=WordsQueued)
async def frames_words(svc: Svc, sid: str, body: WordsBody):
    """FB5 (FQ4): a line's words placed on its sound by the aligner (a queued CPU job in the voices venv); the bench reads the session again
    when it lands. A word placed by hand stays."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    if s.state != "ready":
        raise HTTPException(422, "the frames are not opened yet")
    if not any(r["layer"] == body.layer for r in await asyncio.to_thread(laid_lines, ws, s)):
        raise HTTPException(422, "that line is not laid over the session's frames")
    if svc.queue is None:
        raise HTTPException(503, "the queue is not running")
    try:
        job = svc.queue.submit({"kind": "frames_words", "session_id": sid, "layer": body.layer, "bias_ms": body.bias_ms}, origin=JobOrigin(suite="stage", surface="frames_words", ref=sid))[0]
    except ValueError as x:
        raise HTTPException(422, str(x))
    return {"job_id": job.id}


@router.patch("/frames/{sid}/words", response_model=FrameSession)
async def frames_word_move(svc: Svc, sid: str, body: WordMove):
    """FB5: a word moved by hand on the frames (its start dragged, or the whole word) — marked as the author's."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = move_word(s, body.layer, body.index, body.f0, body.f1)
    except KeyError as x:
        raise HTTPException(404, str(x.args[0]))
    except ValueError as x:
        raise HTTPException(422, str(x))
    s = await asyncio.to_thread(FrameStore(ws).save, s)
    return s.model_dump()


async def _lane(svc, sid: str, fn) -> dict:
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = fn(s)
    except ValueError as x:
        raise HTTPException(422, str(x))
    return (await asyncio.to_thread(FrameStore(ws).save, s)).model_dump()


@router.patch("/frames/{sid}/mouth", response_model=FrameSession)
async def frames_mouth_set(svc: Svc, sid: str, body: ShapeSet):
    """FB5: a mouth shape set on a frame or a range of the mouth lane by hand (none: no shape there)."""
    return await _lane(svc, sid, lambda s: set_shapes(s, list(body.frames), body.shape))


@router.post("/frames/{sid}/mouth/propose", response_model=FrameSession)
async def frames_mouth_propose(svc: Svc, sid: str, body: WordsBody):
    """FB5: the mouth lane over a line's frames proposed from its placed words (each word's letters read as shapes)."""
    return await _lane(svc, sid, lambda s: propose_shapes(s, body.layer))


@router.post("/frames/{sid}/mouth/slip", response_model=FrameSession)
async def frames_mouth_slip(svc: Svc, sid: str, body: SlipBody):
    """FB5: the mouth lane moved against the sound by whole frames."""
    return await _lane(svc, sid, lambda s: slip_shapes(s, body.by))


@router.post("/frames/{sid}/mouths", response_model=FrameSession)
async def frames_mouth_paste(svc: Svc, sid: str, body: MouthPaste):
    """FB5 (D223 a): the mouth lane's shapes over a range pasted from the speaker's chart (the CPU, at once) — an entry of the list
    standing for its frames under the paint; pasted again over the same frames (another size or nudge), it replaces that entry."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    eid = new_id("edt")
    e = FrameEdit(id=eid, kind=MOUTH, frames=list(body.frames), data={"way": "2d", "profile": body.profile, "version": body.version, "dir": f"runs/{eid}",
                                                                      "scale": body.scale, "offset": list(body.offset),
                                                                      "region": {"keys": sorted([k.model_dump() for k in body.keys], key=lambda k: k["frame"])}, "status": "queued"})
    try:
        s = await asyncio.to_thread(add_mouth, ws, svc.effectcraft, s, e)
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except ValueError as x:
        raise HTTPException(422, str(x))
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.get("/frames/{sid}/speakers", response_model=SpeakerList)
async def frames_speakers(svc: Svc, sid: str):
    """FB4: whose lines are laid on the shot's lanes — Lip-sync's choice of speaker."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    return {"items": await asyncio.to_thread(laid_speakers, ws, s)}


@router.post("/frames/{sid}/remakes", response_model=FrameSession)
async def frames_remake(svc: Svc, sid: str, body: RemakeBody):
    """FB4: make again here — a region of a range through Repair, Clean up, Face or Lip-sync (the Post graph's pass over frames, one job
    on the GPU at a time through the queue); the result composited inside the region and standing for those frames under the paint."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    if s.state != "ready":
        raise HTTPException(422, "the frames are not opened yet")
    if svc.queue is None:
        raise HTTPException(503, "the queue is not running")
    eid = new_id("edt")
    region = {"keys": sorted([k.model_dump() for k in body.keys], key=lambda k: k["frame"])}
    data = {"preset": body.preset, "region": region, "feather": body.feather, "strength": body.strength, "words": body.words, "seed": body.seed,
            "ref_asset": body.ref_asset, "speaker": body.speaker, "mouth": body.mouth, "dir": f"runs/{eid}", "status": "queued", "job_id": None, "error": None,
            **({"lane": True, "profile": body.profile, "version": body.version} if body.lane else {})}
    e = FrameEdit(id=eid, kind=REMAKE, frames=list(body.frames), data=data)
    try:
        check_remake(s, e)
        if body.lane and body.preset != "lipsync":
            raise ValueError("following the mouth lane is Lip-sync's")
        if body.preset == "lipsync":
            from ..lipsync import lipsync_available
            why = lipsync_available(svc.app.settings) if body.mouth == "model" and not body.lane else None
            if why:
                raise ValueError(why)
        recipe = await asyncio.to_thread(remake_recipe, ws, s, e, svc.app.settings.variant)
    except ValueError as x:
        raise HTTPException(422, str(x))
    try:
        job = svc.queue.submit(recipe, origin=JobOrigin(suite="stage", surface="frames_remake", ref=sid))[0]
    except ValueError as x:
        raise HTTPException(422, str(x))
    e.data["job_id"] = job.id
    s.edits.append(e)
    s = await asyncio.to_thread(FrameStore(ws).save, s)
    follow_remake(svc, sid, eid, job.id)
    svc.hub.broadcast("frames.updated", {"id": sid, "state": s.state})
    return s.model_dump()


@router.patch("/frames/{sid}/edits/{eid}", response_model=FrameSession)
async def frames_edit_switch(svc: Svc, sid: str, eid: str, body: EditBody):
    """An edit switched on or off: the project made again from the list, its frames rendered again."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = await asyncio.to_thread(change_edit, ws, _ec(svc), s, eid, body.on)
    except KeyError as x:
        raise HTTPException(404, str(x.args[0]))
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except ValueError as x:                                              # FB4: a remake still running
        raise HTTPException(409, str(x))
    return s.model_dump()


@router.delete("/frames/{sid}/edits/{eid}", response_model=FrameSession)
async def frames_edit_remove(svc: Svc, sid: str, eid: str):
    """An edit removed from the list: the project made again without it, its frames rendered again."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        s = await asyncio.to_thread(change_edit, ws, _ec(svc), s, eid, None)
    except KeyError as x:
        raise HTTPException(404, str(x.args[0]))
    except EffectCraftError as x:
        raise HTTPException(502, f"EffectCraft: {x}")
    except ValueError as x:                                              # FB4: a remake still running
        raise HTTPException(409, str(x))
    return s.model_dump()


@router.post("/frames/{sid}/write", response_model=FramesWritten)
async def frames_write(svc: Svc, sid: str):
    """D222: the session's frames written back — the stack as a step of the Post over its layer, a layer as a take of it; again: the same
    one takes the new frames (FQ2)."""
    ws, _, _ = svc.require_project()
    s = await asyncio.to_thread(_get, ws, sid)
    try:
        if covered(s) and s.ec_layer is not None:                       # FB1: the edited frames as the project makes them now
            await asyncio.to_thread(render_frames, ws, _ec(svc), s, covered(s))
        if s.source.kind in ("clay_take", "bin_clip"):                   # FB6: a clip of its own (a take of the shot, or beside the clip)
            kind, out_id = await asyncio.to_thread(write_clip, ws, svc.require_project()[1], svc.groups, s)
            svc.hub.broadcast("frames.updated", {"id": sid, "state": "written"})
            if s.source.kind == "clay_take":
                svc.hub.broadcast("story.changed", {"kind": "shot", "id": s.source.shot_id, "revision": 0})
            return {"kind": kind, "id": out_id, "session": (await asyncio.to_thread(_get, ws, sid)).model_dump()}
        if s.source.kind == "graph_node":                               # FB6: a Frames bench node after the node, made on the CPU
            return await _write_node(svc, ws, s)
        kind, out_id = await asyncio.to_thread(write_back, ws, s)
    except EffectCraftError as e:
        raise HTTPException(502, f"EffectCraft: {e}")
    except ValueError as e:
        raise HTTPException(422, str(e))
    f = await asyncio.to_thread(FinalStore(ws).get, s.source.final_id)
    if f is not None:
        cs = CompositionStore(ws)
        if await asyncio.to_thread(cs.get, f) is not None:                 # the composition takes the step (or the layer's new source) now
            try:
                await asyncio.to_thread(cs.sync_sources, f, svc.effectcraft)
            except Exception as e:                                         # the write stands; Post syncs again when it opens the final
                svc.hub.broadcast("frames.updated", {"id": sid, "state": "written", "sync_error": str(e)[:200]})
        svc.hub.broadcast("final.updated", {"id": f.id, "revision": f.revision})
    return {"kind": kind, "id": out_id, "session": (await asyncio.to_thread(_get, ws, sid)).model_dump()}


async def _write_node(svc, ws, s) -> dict:
    """FB6: the session written (its frames as the list makes them), the Frames bench node placed after the node opened, and the graph run
    on the CPU — that node's take made from the session; a GPU node owed upstream is left (the bench node then waits, said)."""
    from ..frames_bench import render_out
    from ..nodegraph.backend import InProcessBackend
    from ..nodegraph.kinds import Ctx
    from ..nodegraph.run import run
    from ..nodegraph.store import GraphStore, RevisionConflict
    from .graphs import _running
    ws_, cat, q = svc.require_project()
    if _running(ws, str(s.source.graph_id)):
        raise HTTPException(409, "the graph is running: write back when it has stopped")
    await asyncio.to_thread(render_out, ws, s)
    s.writes += 1
    from ..fsio import utc_now
    s.written_at = utc_now()
    await asyncio.to_thread(FrameStore(ws).save, s)
    try:
        nid = await asyncio.to_thread(place_bench_node, ws, s)
    except RevisionConflict:
        raise HTTPException(409, "the graph changed meanwhile: write back again")
    store = GraphStore(ws.path)
    g = await asyncio.to_thread(store.get, str(s.source.graph_id))
    ctx = Ctx(root=ws.path, backend=InProcessBackend(ws, cat, q, asyncio.get_running_loop(), g.id), variant=svc.app.settings.variant)
    report = await asyncio.to_thread(run, g, ctx, store.save_run, gpu=False, log=lambda _m: None)
    state = next((r["state"] for r in report if r["node"] == nid), "waits")
    s.written_to = nid
    s = await asyncio.to_thread(FrameStore(ws).save, s)
    svc.hub.broadcast("graph.updated", {"id": g.id, "event": "run.ended", "error": None if state in ("made", "kept") else f"the Frames bench node {state}", "made": 1})
    if state not in ("made", "kept"):
        raise HTTPException(422, f"the Frames bench node was placed, but {state}: the node it reads is not made as it stands — run the graph")
    return {"kind": "node", "id": nid, "session": s.model_dump()}
