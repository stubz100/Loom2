"""proto05 wave 1 (D288, D289): the storyboard's routes — the wall of pictures, the board, its keyframes, and the board on paper. The
records are `storyboard.py`'s; a change is announced as `story.changed` with the kind `board` or `keyframe`."""
from __future__ import annotations

import asyncio
import io
import zipfile
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .. import arrangement, board_ways, look
from ..catalogue import AssetQuery, AssetRecord
from ..board_clay import ShotScene
from ..board_shots import BoardShot, BoardShots
from ..story import ShotTime, StaleShot, StoryStore
from ..runs import Kind as RunKind, Run, RunChanges, RunMade, RunMark, RunStore
from ..storyboard import Board, BoardPrint, BoardSize, BoardStore, Chapter, Keyframe, StaleBoard, format_aspect, pdf_bytes, print_pages
from .deps import Svc, attachment

router = APIRouter(tags=["board"])

PICTURE_KINDS = ("image", "document-render")


class BoardPicture(BaseModel):
    """What a keyframe's picture is, without asking for the asset: its size, whether it is in the trash or gone."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    w: int | None = None
    h: int | None = None
    has_document: bool = False
    state: Literal["here", "trashed", "gone"] = "here"


class BoardView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    board: Board
    keyframes: list[Keyframe]
    pictures: dict[str, BoardPicture]              # every keyframe's picture, by its id
    aspect: float                                  # the project's format, width over height


class KeepBody(BaseModel):
    ids: list[str] = Field(..., min_length=1, max_length=500)
    after: str | None = None                       # the keyframe they follow; None: the end
    first: bool = False                            # before every other
    again: bool = False                            # one more keyframe of a picture that has been on the board


class PutBackBody(BaseModel):
    after: str | None = None
    first: bool = False


class IdsBody(BaseModel):
    ids: list[str] = Field(..., min_length=1)


class KeyframePatch(BaseModel):
    changes: dict[str, Any]
    revision: int | None = None


class BeginClayBody(BaseModel):
    start: arrangement.Start


class ClayBegun(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    view: BoardView
    arrangement: str
    begun: arrangement.Begun


class ArrangeBody(BaseModel):
    order: list[str] | None = None
    chapters: list[Chapter] | None = None
    sizes: dict[str, BoardSize] | None = None
    revision: int | None = None


class WallItem(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    asset: AssetRecord
    numbers: list[int]                             # its numbers on the board; empty: a sketch


class WallPage(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    items: list[WallItem]
    next_cursor: str | None = None
    total: int | None = None


class KeyframeList(BaseModel):
    items: list[Keyframe]


class RunList(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    runs: list[Run]
    total: int                                     # how many there are; `runs` holds the first of them
    off: int                                       # how many of this kind are taken off the row
    thrown: int                                    # how many are not listed because all their pictures lie in the Trash


class ShotsView(BaseModel):
    """D304: the shots made from keyframes, in the order of the board. `off`: keyframes that stand in one and were taken off the board,
    with their pictures."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    shots: list[BoardShot]
    off: list[Keyframe]
    pictures: dict[str, BoardPicture]
    clays: dict[str, int] = Field(default_factory=dict)      # 4d: where the clay of the keyframes stands (its revision), for the shots that have clay of their own


class ShotMade(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    view: ShotsView
    shot: BoardShot                                # the one that was made, changed or taken apart


class MakeShotBody(BaseModel):
    keyframes: list[str] = Field(default_factory=list, max_length=64)
    name: str = Field("", max_length=200)
    fps: int | None = Field(None, ge=8, le=60)     # None: the project's
    time: ShotTime | None = None                   # the moments as they were (Undo); None: from the seconds each keyframe holds
    graph: str | None = Field(None, pattern=r"^grf_[A-Za-z0-9_]{1,40}$")   # its ways to a clip and the clip it showed, as they were (Undo)
    clip: str | None = None


class ShotChanges(BaseModel):
    name: str | None = Field(None, max_length=200)
    time: ShotTime | None = None
    revision: int | None = None


class PrintBody(BoardPrint):
    ids: list[str] | None = None                   # only these keyframes; None: the whole board
    as_pages: bool = False                         # PNG pages in a ZIP instead of one PDF


def _store(svc) -> BoardStore:
    ws, _, _ = svc.require_project()
    return BoardStore(ws)


def _view(svc) -> BoardView:
    ws, cat, _ = svc.require_project()
    st = BoardStore(ws)
    b = st.board()
    kfs = [st.keyframe(k) for k in b.order]
    return BoardView(board=b, keyframes=kfs, pictures=_shown(cat, kfs), aspect=format_aspect(ws))


def _shown(cat, kfs: list[Keyframe]) -> dict[str, BoardPicture]:
    recs = {r.id: r for r in cat.get_many(list({k.picture for k in kfs}))}
    pics = {}
    for k in kfs:
        r = recs.get(k.picture)
        pics[k.picture] = BoardPicture(w=r.w, h=r.h, has_document=r.has_document, state="trashed" if r.trashed_at else "here") if r else BoardPicture(state="gone")
    return pics


def _shots(svc) -> BoardShots:
    ws, _, _ = svc.require_project()
    return BoardShots(ws)


def _shots_view(svc) -> ShotsView:
    _, cat, _ = svc.require_project()
    st = _shots(svc)
    items, on, off, clays = st.list(), set(st.board.board().order), [], {}
    for kid in (m.keyframe for b in items for m in b.time.moments if m.keyframe not in on):
        try:
            off.append(st.board.keyframe(kid))
        except KeyError:
            continue                                                       # its file is gone: the shot shows an empty place there
    here = {k.id: k for k in (*st.board.keyframes(), *off)}
    for kid in {m.keyframe for b in items if b.scene for m in b.time.moments} & set(here):
        if (a := here[kid].arrangement) and (r := st.stages.revision(a)) is not None:
            clays[a] = r
    return ShotsView(shots=items, off=off, pictures=_shown(cat, off), clays=clays)


def _changed(svc, kind: str, rid: str, revision: int) -> None:
    svc.hub.broadcast("story.changed", {"kind": kind, "id": rid, "revision": revision})


async def _do(fn, *a, **kw):
    try:
        return await asyncio.to_thread(fn, *a, **kw)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0])) from e
    except (StaleBoard, StaleShot) as e:
        raise HTTPException(409, str(e)) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


def _pictures(svc, ids: list[str]) -> list[AssetRecord]:
    """The pictures named, in that order; anything else is refused by name."""
    _, cat, _ = svc.require_project()
    recs = {r.id: r for r in cat.get_many(ids)}
    for i in ids:
        r = recs.get(i)
        if r is None:
            raise KeyError(f"no picture {i!r}")
        if r.kind not in PICTURE_KINDS:
            raise ValueError(f"{i} is not a picture ({r.kind})")
        if r.trashed_at:
            raise ValueError(f"{i} is in the trash")
    return [recs[i] for i in ids]


@router.get("/board", response_model=BoardView)
async def board_get(svc: Svc):
    svc.require_project()
    return await _do(_view, svc)


@router.get("/board/off", response_model=KeyframeList)
async def board_off(svc: Svc):
    """The keyframes taken off the board, the last one first."""
    return {"items": await _do(_store(svc).keyframes, True)}


@router.get("/board/wall", response_model=WallPage)
async def board_wall(svc: Svc, cursor: str | None = None, limit: int = 120, page: str | None = None, search: str | None = None, tag: str | None = None,
                     sketches_only: bool = False):
    """Every finished picture of the project, newest first, with its numbers on the board. `page`: one pile (an album page of the Bin).
    `sketches_only` leaves out the kept ones."""
    _, cat, _ = svc.require_project()

    def read() -> WallPage:
        numbers = _store(svc).numbers()
        q = AssetQuery(kinds=list(PICTURE_KINDS), pictures_only=True, group_id=page, search=search or None, tags_any=[tag] if tag else [], limit=max(1, min(limit, 500)), cursor=cursor,
                       without=sorted(numbers) if sketches_only else [])
        r = cat.list(q)
        return WallPage(items=[WallItem(asset=a, numbers=numbers.get(a.id, [])) for a in r.items], next_cursor=r.next_cursor, total=r.total)
    return await _do(read)


def _runs(svc) -> RunStore:
    ws, cat, _ = svc.require_project()
    return RunStore(ws, cat)


@router.get("/board/runs", response_model=RunList)
async def board_runs(svc: Svc, kind: RunKind, thrown: bool = False, off: bool = False, limit: int = 200):
    """D302: every press of *Make* for one kind, those in front first, then the newest. `thrown`: also those whose pictures all lie in the
    Trash; `off`: the ones taken off the row instead."""
    st = _runs(svc)

    def read() -> RunList:
        every = st.list(kind, thrown=True)
        rows = st.list(kind, off=True) if off else every if thrown else [r for r in every if r.pictures or r.name or r.front]
        return RunList(runs=rows[:max(1, min(limit, 5000))], total=len(rows), off=len(rows) if off else len(st.list(kind, off=True)), thrown=0 if thrown else len(every) - len([r for r in every if r.pictures or r.name or r.front]))
    return await _do(read)


@router.get("/board/runs/{rid}", response_model=RunMade)
async def board_run(svc: Svc, rid: str):
    """What stood in the fields when it was made."""
    return await _do(_runs(svc).made, rid)


@router.patch("/board/runs/{rid}", response_model=RunMark)
async def board_run_change(svc: Svc, rid: str, body: RunChanges):
    """Its name, whether it stands in front, whether it is taken off the row. Its pictures stay as they are."""
    new = await _do(_runs(svc).change, rid, body)
    _changed(svc, "runs", rid, new.revision)
    return new.marks.get(rid) or RunMark()


@router.post("/board/keep", response_model=BoardView)
async def board_keep(svc: Svc, body: KeepBody):
    st = _store(svc)

    def run() -> Board:
        recs = _pictures(svc, body.ids)
        return st.keep([(r.id, r.w, r.h) for r in recs], body.after, body.first, body.again)[0]
    b = await _do(run)
    _changed(svc, "board", "board", b.revision)
    return await _do(_view, svc)


@router.post("/board/take-off", response_model=BoardView)
async def board_take_off(svc: Svc, body: IdsBody):
    b = await _do(_store(svc).take_off, body.ids)
    _changed(svc, "board", "board", b.revision)
    return await _do(_view, svc)


@router.put("/board", response_model=BoardView)
async def board_arrange(svc: Svc, body: ArrangeBody):
    b = await _do(_store(svc).arrange, body.order, body.chapters, body.sizes, body.revision)
    _changed(svc, "board", "board", b.revision)
    return await _do(_view, svc)


@router.post("/board/print")
async def board_print(svc: Svc, body: PrintBody):
    """The board on paper: one PDF, or its pages as PNG files in a ZIP."""
    ws, cat, _ = svc.require_project()

    def run() -> tuple[bytes, str, str]:
        st = BoardStore(ws)
        b, kfs = st.board(), st.keyframes()
        if body.ids is not None:
            want = set(body.ids)
            kfs = [k for k in kfs if k.id in want]
        if not kfs:
            raise ValueError("nothing on the board to print")

        world = StoryStore(ws).world() if body.grade else None

        def picture(k: Keyframe) -> Image.Image | None:
            r = cat.get(k.picture)
            try:
                img = Image.open(cat.abs_path(r)) if r else None
                style = look.of_keyframe(k, world) if world is not None else None
                return look.graded(img, style.grade) if img is not None and style is not None and k.picture not in k.graded else img
            except OSError:
                return None                                                # an unreadable file: its place stays grey, the rest prints
        name = ws.load().name
        pages = print_pages(name, b, kfs, picture, format_aspect(ws), body)
        if not body.as_pages:
            return pdf_bytes(pages, body.dpi), "application/pdf", f"{name} · board.pdf"
        out = io.BytesIO()
        with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
            for i, p in enumerate(pages):
                png = io.BytesIO()
                p.save(png, "PNG", dpi=(body.dpi, body.dpi))
                z.writestr(f"board {i + 1:02d}.png", png.getvalue())
        return out.getvalue(), "application/zip", f"{name} · board pages.zip"
    data, media, filename = await _do(run)
    return Response(data, media_type=media, headers=attachment(filename))


@router.get("/board/keyframes/{kid}", response_model=Keyframe)
async def keyframe_get(svc: Svc, kid: str):
    return await _do(_store(svc).keyframe, kid)


@router.patch("/board/keyframes/{kid}", response_model=BoardView)
async def keyframe_patch(svc: Svc, kid: str, body: KeyframePatch):
    _, cat, _ = svc.require_project()

    def size(aid: str) -> tuple[int | None, int | None]:
        r = cat.get(aid)
        return (r.w, r.h) if r else (None, None)

    def run() -> Keyframe:
        if isinstance(p := body.changes.get("picture"), str):
            _pictures(svc, [p])
        return _store(svc).patch(kid, body.changes, body.revision, size)
    k = await _do(run)
    _changed(svc, "keyframe", kid, k.revision)
    return await _do(_view, svc)


@router.post("/board/keyframes/{kid}/clay", response_model=ClayBegun)
async def keyframe_clay(svc: Svc, kid: str, body: BeginClayBody):
    """D300: the keyframe's first arrangement, made in the way asked for; one it had stays in the project (an Undo gives it back)."""
    ws, cat, _ = svc.require_project()
    k, begun = await _do(arrangement.begin, ws, cat, kid, body.start)
    svc.hub.broadcast("stage.updated", {"id": k.arrangement, "revision": 0})
    _changed(svc, "keyframe", kid, k.revision)
    return ClayBegun(view=await _do(_view, svc), arrangement=k.arrangement or "", begun=begun)


@router.post("/board/keyframes/{kid}/put-back", response_model=BoardView)
async def keyframe_put_back(svc: Svc, kid: str, body: PutBackBody):
    b, _ = await _do(_store(svc).put_back, kid, body.after, body.first)
    _changed(svc, "board", "board", b.revision)
    return await _do(_view, svc)


# ---- D304: shots made from keyframes ----------------------------------------------------------------------------------------------------

async def _shot_done(svc, fn, *a, deleted: bool = False, flow: bool = False, **kw) -> ShotMade:
    b = await _do(fn, *a, **kw)
    svc.hub.broadcast("story.changed", {"kind": "shot", "id": b.id, "revision": 0 if deleted else b.revision, **({"deleted": True} if deleted else {})})
    if b.scene and not deleted:
        svc.hub.broadcast("stage.updated", {"id": b.scene, "revision": b.scene_revision or 0})
    if flow:                                                               # its node came or went
        _changed(svc, "flow", "flow", 0)
    return ShotMade(view=await _do(_shots_view, svc), shot=b)


@router.get("/board/shots", response_model=ShotsView)
async def shots_get(svc: Svc):
    svc.require_project()
    return await _do(_shots_view, svc)


@router.post("/board/shots", response_model=ShotMade)
async def shot_make(svc: Svc, body: MakeShotBody):
    """A shot out of keyframes that stand side by side; each stands where the ones before it have held for their seconds."""
    if not body.keyframes and body.time is None:
        raise HTTPException(422, "pick the keyframes it is made from")
    return await _shot_done(svc, _shots(svc).make, body.keyframes, body.name, body.fps, body.time, body.graph, body.clip, flow=True)


@router.patch("/board/shots/{sid}", response_model=ShotMade)
async def shot_change(svc: Svc, sid: str, body: ShotChanges):
    """Its name; its keyframes with their moments, its length and rate."""
    return await _shot_done(svc, _shots(svc).change, sid, name=body.name, time=body.time, revision=body.revision, flow=body.name is not None)


@router.post("/board/shots/{sid}/add", response_model=ShotMade)
async def shot_add_keyframes(svc: Svc, sid: str, body: IdsBody):
    return await _shot_done(svc, _shots(svc).add, sid, body.ids)


@router.post("/board/shots/{sid}/remove", response_model=ShotMade)
async def shot_remove_keyframes(svc: Svc, sid: str, body: IdsBody):
    return await _shot_done(svc, _shots(svc).remove, sid, body.ids)


@router.delete("/board/shots/{sid}", response_model=ShotMade)
async def shot_apart(svc: Svc, sid: str):
    """The shot goes; its keyframes stay on the board and its clips in the Bin. `shot` is what it was, so that an Undo can make it again."""
    return await _shot_done(svc, _shots(svc).apart, sid, deleted=True, flow=True)


# ---- D304, step 4d: its clay ----------------------------------------------------------------------------------------------------------------

class ShotClayBody(BaseModel):
    scene: ShotScene | None = None                                         # None: an empty floor with a camera


class GiveClayBody(BaseModel):
    scene: str | None = None                                               # None: without clay
    camera: str | None = None


@router.post("/board/shots/{sid}/clay", response_model=ShotMade)
async def shot_clay_begin(svc: Svc, sid: str, body: ShotClayBody):
    """The shot's own scene: out of what the keyframes' clay gave, or empty. One it had stays in the project."""
    return await _shot_done(svc, _shots(svc).begin_clay, sid, body.scene)


@router.put("/board/shots/{sid}/clay", response_model=ShotMade)
async def shot_clay_give(svc: Svc, sid: str, body: GiveClayBody):
    """The shot without clay, or with the scene it had again."""
    return await _shot_done(svc, _shots(svc).give_clay, sid, body.scene, body.camera)


# ---- D304, step 4b: the ways to a clip of a shot -----------------------------------------------------------------------------------------

class WayBody(BaseModel):
    way: board_ways.Way = "keyframes"
    like: str | None = Field(None, max_length=80)  # one more of this one, with its settings
    keyframe: str | None = Field(None, max_length=80)   # *From one keyframe*: which; None: the first
    film: str | None = Field(None, max_length=80)  # *A film of one's own*: the film in the Bin


class WayBegun(ShotMade):
    node: str                                      # the way's node in the shot's graph


class MakeClipBody(BaseModel):
    seed: int | None = Field(None, ge=0, lt=2**53)  # put on the way first; None: the one it has


class PickClipBody(BaseModel):
    node: str = Field(..., max_length=80)
    take: int | None = Field(None, ge=0)           # None: let go, the newest one is the shot's again


@router.post("/board/shots/{sid}/ways", response_model=WayBegun)
async def shot_way(svc: Svc, sid: str, body: WayBody):
    """A way to a clip, with settings to change. No model runs."""
    ws, cat, q = svc.require_project()
    pictures = await _do(board_ways.cast_pictures, ws, cat, q.groups, sid) if body.way == "cast" and body.like is None else None
    b, node = await _do(board_ways.begin, ws, sid, body.way, svc.app.settings.variant, body.like, body.keyframe, body.film, pictures)
    svc.hub.broadcast("graph.updated", {"id": b.graph, "event": "edited"})
    done = await _shot_done(svc, _shots(svc).get, sid)
    return WayBegun(view=done.view, shot=done.shot, node=node)


@router.post("/board/shots/{sid}/ways/{node:path}/make", response_model=ShotMade)
async def shot_way_make(svc: Svc, sid: str, node: str, body: MakeClipBody):
    """One clip, this way, with the settings it has now: a job in the queue. Asked for again before it is done, the next one waits."""
    from .graphs import make_one
    ws, _, _ = svc.require_project()
    g = await _do(board_ways.ready, ws, sid, node, body.seed)

    def landed(take) -> None:
        if b := board_ways.landed(ws, g.id, node, take):
            svc.hub.broadcast("story.changed", {"kind": "shot", "id": b.id, "revision": b.revision})
    make_one(svc, g, node, landed)
    return ShotMade(view=await _do(_shots_view, svc), shot=await _do(_shots(svc).get, sid))


@router.put("/board/shots/{sid}/clip", response_model=ShotMade)
async def shot_clip(svc: Svc, sid: str, body: PickClipBody):
    """Which of its clips the shot shows."""
    ws, _, _ = svc.require_project()
    done = await _shot_done(svc, board_ways.pick, ws, sid, body.node, body.take)
    svc.hub.broadcast("graph.updated", {"id": done.shot.graph, "event": "edited"})
    return done
