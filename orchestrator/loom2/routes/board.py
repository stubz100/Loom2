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

from .. import arrangement, look
from ..catalogue import AssetQuery, AssetRecord
from ..story import StoryStore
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
    recs = {r.id: r for r in cat.get_many(list({k.picture for k in kfs}))}
    pics = {}
    for k in kfs:
        r = recs.get(k.picture)
        pics[k.picture] = BoardPicture(w=r.w, h=r.h, has_document=r.has_document, state="trashed" if r.trashed_at else "here") if r else BoardPicture(state="gone")
    return BoardView(board=b, keyframes=kfs, pictures=pics, aspect=format_aspect(ws))


def _changed(svc, kind: str, rid: str, revision: int) -> None:
    svc.hub.broadcast("story.changed", {"kind": kind, "id": rid, "revision": revision})


async def _do(fn, *a, **kw):
    try:
        return await asyncio.to_thread(fn, *a, **kw)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0])) from e
    except StaleBoard as e:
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
