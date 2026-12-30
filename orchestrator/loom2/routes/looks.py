"""proto05 wave 2, step 2g (D295): the looks' routes — every look with what is in it, what each keyframe's picture was made with, a picture with
the grade over it, and picked keyframes made again in their look. The records are the world's styles (`story.py`); a change is announced as
`story.changed` with the kind `world`."""
from __future__ import annotations

import asyncio
import io
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .. import look, look_redo
from ..look_redo import LookRedo
from ..loras import MAX_SLOTS
from ..models import registry
from ..recipes import LookLora, LoraRef
from ..schemas import Estimate, JobsSubmitted
from ..story import GradeStep, StoryStore, StoryStyle, World
from ..storyboard import BoardStore
from .deps import Svc

router = APIRouter(tags=["looks"])


class LookPicture(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    asset_id: str
    w: int | None = None
    h: int | None = None
    state: Literal["here", "trashed", "gone"] = "here"


class LookView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str
    words: str
    sentence: str                                  # what the models are told about its pictures
    own_sentence: bool                             # False: loom2's proposal
    pictures: list[LookPicture]
    shown: bool                                    # D297: the models are shown them
    loras: list[LoraRef]
    grade: list[GradeStep]
    grade_key: str                                 # names this very grade in the address of a graded picture; "": there is none


class LookRedone(BaseModel):
    """A new picture of a keyframe, and the look it was made again in."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    picture: str
    look: str | None


class KeyframeLook(BaseModel):
    """A keyframe's look and what its picture was made with."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    keyframe: str
    picture: str
    asked: str | None                              # what was picked for it: a look's id, "none", or nothing (the board's)
    look: str | None                               # the one it has
    made: look.State
    made_name: str | None = None                   # the one its picture was made with, as it was called then
    redone: list[LookRedone]                       # new pictures of it in its look, offered beside it


class LooksView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    looks: list[LookView]
    board: str | None                              # the board's look: the style with the star
    keyframes: list[KeyframeLook]


class NewLook(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    copy_of: str | None = None                     # everything that is in this one


class LookPatch(BaseModel):
    """One change to one look; what is not sent stays."""
    name: str | None = Field(None, min_length=1, max_length=120)
    words: str | None = Field(None, max_length=4000)
    sentence: str | None = Field(None, max_length=2000)
    propose_sentence: bool = False                 # back to loom2's own
    pictures: list[str] | None = Field(None, max_length=20)
    shown: bool | None = None
    loras: list[LoraRef] | None = Field(None, max_length=MAX_SLOTS)
    grade: list[GradeStep] | None = Field(None, max_length=20)


class BoardLook(BaseModel):
    look: str | None


class LookRedoBody(BaseModel):
    """Keyframes made again in their look, or all in `look`."""
    keyframes: list[str] = Field(..., min_length=1, max_length=200)
    look: str | None = None
    group_id: str | None = None                    # the page the new pictures go to
    settings: LookRedo = Field(default_factory=LookRedo)


class LookRedoOne(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    keyframe: str
    picture: str
    look: str | None
    why: str | None = None                         # why it cannot be made again
    told: str = ""                                 # all the model is told
    w: int = 0
    h: int = 0
    pictures: list[str] = Field(default_factory=list)      # the look's, that go
    no_room: list[str] = Field(default_factory=list)
    loras: list[LoraRef] = Field(default_factory=list)
    loras_out: list[LookLora] = Field(default_factory=list)


class LookRedoPlan(BaseModel):
    """What a run would do, before it is started: the same as it will."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str
    max_refs: int
    items: list[LookRedoOne]
    estimate: Estimate | None = None               # of one picture


class LookRedoStarted(JobsSubmitted):
    left_out: list[LookRedoOne] = Field(default_factory=list)


async def _do(fn, *a, **kw):
    try:
        return await asyncio.to_thread(fn, *a, **kw)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0])) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


def _style(w: World, sid: str) -> StoryStyle:
    s = next((x for x in w.styles if x.id == sid), None)
    if s is None:
        raise KeyError(f"no look {sid}")
    return s


def _view(svc) -> LooksView:
    ws, cat, _ = svc.require_project()
    w = StoryStore(ws).world()
    kfs = BoardStore(ws).keyframes()
    recs = {r.id: r for r in cat.get_many(list({a for s in w.styles for a in s.pictures} | {k.picture for k in kfs} | {x for k in kfs for x in k.sketches}))}
    pics = lambda s: [LookPicture(asset_id=a, w=r.w, h=r.h, state="trashed" if r.trashed_at else "here") if (r := recs.get(a)) else LookPicture(asset_id=a, state="gone") for a in s.pictures]  # noqa: E731
    looks = [LookView(id=s.id, name=s.name, words=s.fragment, sentence=s.told(), own_sentence=s.sentence is not None, pictures=pics(s), shown=s.shown, loras=s.loras, grade=s.grade,
                      grade_key=look.grade_key(s.grade)) for s in w.styles]
    live = {s.id: look.live_pictures(s, cat) for s in w.styles}
    get = lambda a: recs.get(a) or cat.get(a)  # noqa: E731
    out = []
    for k in kfs:
        mine = look.of_keyframe(k, w)
        made = look.made_in(recs.get(k.picture), get)
        now = look.state(made, mine, live.get(mine.id, []) if mine else [])
        name = (made.get("look") or {}).get("name") or next((s.name for s in w.styles if s.id == made.get("style_id")), None) if made and made.get("style_id") else None
        news = [r for x in k.sketches if (r := recs.get(x)) is not None]
        out.append(KeyframeLook(keyframe=k.id, picture=k.picture, asked=k.look, look=mine.id if mine else None, made=now, made_name=name,
                                redone=[LookRedone(picture=r.id, look=(r.origin.payload or {}).get("look")) for r in look_redo.offered(k, news)]))
    return LooksView(looks=looks, board=w.default_style, keyframes=out)


def _changed(svc, w: World) -> None:
    svc.hub.broadcast("story.changed", {"kind": "world", "revision": w.revision})


def _change(svc, fn) -> World:
    ws, _, _ = svc.require_project()
    return StoryStore(ws).change_looks(fn)


@router.get("/looks", response_model=LooksView)
async def looks_get(svc: Svc):
    """Every look, which one is the board's, and what each keyframe's picture was made with."""
    return await _do(_view, svc)


@router.post("/looks", response_model=LooksView)
async def look_new(svc: Svc, body: NewLook):
    """A new look, empty or a copy of another. The first one is the board's."""
    def add(w: World) -> None:
        old = _style(w, body.copy_of) if body.copy_of else None
        s = old.model_copy(deep=True, update={"id": StoryStyle(name="x").id, "name": body.name.strip(), "group_id": None}) if old else StoryStyle(name=body.name.strip())
        w.styles.append(s)
        if len(w.styles) == 1:
            w.default_style = s.id
    _changed(svc, await _do(_change, svc, add))
    return await _do(_view, svc)


@router.patch("/looks/{sid}", response_model=LooksView)
async def look_patch(svc: Svc, sid: str, body: LookPatch):
    _, cat, _ = svc.require_project()

    def change(w: World) -> None:
        s = _style(w, sid)
        if body.name is not None:
            s.name = body.name.strip()
        if body.words is not None:
            s.fragment = body.words
        if body.sentence is not None or body.propose_sentence:
            s.sentence = None if body.propose_sentence else body.sentence
        if body.pictures is not None:
            was, want = set(s.pictures), list(dict.fromkeys(body.pictures))
            here = {r.id for r in cat.get_many(want) if r.kind == "image" and r.trashed_at is None}
            if bad := [a for a in want if a not in here and a not in was]:
                raise ValueError(f"not a picture of this project: {', '.join(bad)}")
            s.pictures = want
        if body.shown is not None:
            s.shown = body.shown
        if body.loras is not None:
            if len({x.model_id for x in body.loras}) != len(body.loras):
                raise ValueError("a LoRA file is in it twice")
            s.loras = body.loras
        if body.grade is not None:
            s.grade = body.grade
    _changed(svc, await _do(_change, svc, change))
    return await _do(_view, svc)


@router.delete("/looks/{sid}", response_model=LooksView)
async def look_delete(svc: Svc, sid: str):
    """The look goes; its pictures, its LoRA files and the pictures made with it stay. Keyframes that had it have the board's again."""
    def change(w: World) -> None:
        w.styles.remove(_style(w, sid))
        if w.default_style == sid:
            w.default_style = None
    _changed(svc, await _do(_change, svc, change))
    return await _do(_view, svc)


@router.put("/looks/board", response_model=LooksView)
async def look_board(svc: Svc, body: BoardLook):
    """Which look is the board's, or none."""
    def change(w: World) -> None:
        w.default_style = _style(w, body.look).id if body.look else None
    _changed(svc, await _do(_change, svc, change))
    return await _do(_view, svc)


@router.get("/looks/{sid}/graded/{aid}/{size}")
async def look_graded(svc: Svc, sid: str, aid: str, size: int, v: str = ""):
    """A picture with this look's grade over it: at a thumbnail's size, or 0 for the whole picture. `v` is the grade's own key, so a changed
    grade has another address and the browser may keep what it has. Drawn from the whole picture and sent without loss: over a thumbnail the
    grade would show the thumbnail's own blocks (2 to 3 of 255 off, measured; 0.4 this way)."""
    ws, cat, _ = svc.require_project()
    if size and size not in cat.thumb_sizes:
        raise HTTPException(404, f"thumbnails are {', '.join(map(str, cat.thumb_sizes))} px")

    def work() -> tuple[bytes, str]:
        s = _style(StoryStore(ws).world(), sid)
        rec = cat.get(aid)
        if rec is None or rec.kind not in ("image", "document-render"):
            raise KeyError(f"no picture {aid}")
        out = io.BytesIO()
        with Image.open(cat.abs_path(rec)) as im:
            img = im.convert("RGBA" if im.mode in ("RGBA", "LA") or "transparency" in im.info else "RGB")
        if size:
            img.thumbnail((size, size), Image.Resampling.LANCZOS)
            look.graded(img, s.grade).save(out, "WEBP", lossless=True, quality=20, method=0)
        else:
            look.graded(img, s.grade).save(out, "PNG", compress_level=1)
        return out.getvalue(), "image/webp" if size else "image/png"
    data, media = await _do(work)
    return Response(data, media_type=media, headers={"Cache-Control": "private, max-age=31536000, immutable" if v else "no-store"})


# ---- keyframes made again in their look -----------------------------------------------------------------------------------------------------------

def _asked(svc, body: LookRedoBody, seeds: list[int]) -> list[look_redo.Asked]:
    ws, cat, q = svc.require_project()
    w, board, out = StoryStore(ws).world(), BoardStore(ws), []
    get = lambda a: cat.get(a)  # noqa: E731
    for kid in body.keyframes:
        k = board.keyframe(kid)
        rec = cat.get(k.picture)
        if rec is None or not rec.w or not rec.h:
            out.append(look_redo.Asked(keyframe=kid, picture=k.picture, look=None, why="its picture is gone"))
            continue
        style = _style(w, body.look) if body.look else look.of_keyframe(k, w)
        made = look.made_in(rec, get)
        out.append(look_redo.ask(q, kid, rec, style, body.settings, str((made or {}).get("prompt_text") or k.happens), seeds))
    return out


def _one(a: look_redo.Asked) -> LookRedoOne:
    r = a.recipe
    more = {"w": r.width, "h": r.height, **({"pictures": r.look.pictures, "no_room": r.look.no_room, "loras": r.look.loras, "loras_out": r.look.loras_out} if r.look else {})} if r else {}
    return LookRedoOne(keyframe=a.keyframe, picture=a.picture, look=a.look, why=a.why, told=a.told, **more)


@router.post("/looks/redo/plan", response_model=LookRedoPlan)
async def look_redo_plan(svc: Svc, body: LookRedoBody):
    """What making them again would do: for each keyframe its look, what of it goes, all the model is told, and how long one takes."""
    def work() -> LookRedoPlan:
        q = svc.require_project()[2]
        asked = _asked(svc, body, [1])
        spec = registry.get(model := look_redo.model_of(body.settings, svc.app.settings.variant))
        first = next((a.recipe for a in asked if a.why is None), None) or next((a.recipe for a in asked if a.recipe), None)
        return LookRedoPlan(model_id=model, max_refs=spec.inputs.refs_max if spec else 0, items=[_one(a) for a in asked], estimate=q.estimate(first) if first else None)
    return await _do(work)


@router.post("/looks/redo", response_model=LookRedoStarted)
async def look_redo_run(svc: Svc, body: LookRedoBody):
    """The picked keyframes made again, one job for each new picture. Nothing replaces a keyframe by itself."""
    q = svc.require_project()[2]
    asked = await _do(_asked, svc, body, look_redo.seeds_of(body.settings))
    left, go = [_one(a) for a in asked if a.why], [a for a in asked if a.why is None and a.recipe is not None]
    if not go:
        raise HTTPException(422, "; ".join(dict.fromkeys(x.why or "" for x in left)) or "pick keyframes first")
    jobs: list[Any] = []
    try:
        for a in go:
            jobs += q.submit(a.recipe.model_dump(), origin=look_redo.origin_of(a, body.group_id))
    except (ValueError, FileNotFoundError) as e:
        for j in jobs:
            await q.cancel(j.id)
        raise HTTPException(422, str(e)) from e
    out = {"jobs": [j.model_dump() for j in jobs], "left_out": [x.model_dump() for x in left]}
    await q.flush()
    return out
