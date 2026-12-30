"""proto05 wave 2 (D295): the cast's routes — everyone in it with their basis, who is in which keyframe, cutting somebody out of a picture into
the cast, and saying who somebody is. The records are `cast.py`'s and `story.py`'s; a change is announced as `story.changed` with the kind
`cast` (a picture's) or `profile`."""
from __future__ import annotations

import asyncio
import io
from typing import Annotated, Any, Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .. import redo
from ..body import Body
from ..cast import CastStore, InPicture, PeopleRead, basis_ids, box_of, cut_out, older, tile, words_of
from ..catalogue import AssetRecord
from ..models import registry
from ..recipes import parse_recipe
from ..redo import CastFind, CastRedo
from ..schemas import Estimate, JobsSubmitted
from ..origin import JobOrigin
from ..storyboard import BoardStore, format_aspect
from ..story import BasisPicture, Profile, ProfileClass, SheetColour, StaleProfile, StoryStore, VersionLocked
from .deps import Svc

router = APIRouter(tags=["cast"])


class BasisView(BasisPicture):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    w: int | None = None
    h: int | None = None
    state: Literal["here", "trashed", "gone"] = "here"
    copy_of_basis: bool = False                    # it was itself made from this member's basis: copies of copies are how a face drifts


class VersionView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    label: str
    group: str                                     # its page in the Bin (a mention in the making panel names it)
    final: bool
    chosen: bool                                   # False: nobody chose a basis; these are its reference pictures
    basis: list[BasisView]
    words: str                                     # its sheet as the models get it
    appearance: str = ""                           # … and as it is written, field by field
    outfit: str = ""
    colours: list[SheetColour] = Field(default_factory=list)
    marks: str = ""
    height_m: float | None = None                  # a prop's
    clay: str | None = None                        # its clay body or model (a mesh asset)
    body: Body | None = None                       # a character's own proportions: how large they are in a picture says how far away
    has_set: bool = False                          # a place with a set, or one of pieces (all round, sky)


class MemberView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str
    cls: ProfileClass
    current: str
    revision: int
    picture: str | None = None                     # the one that stands for it: its first basis picture, else one of its clay
    voice_id: str | None = None
    versions: list[VersionView]


class WhoView(BaseModel):
    """One member in one picture, as the screens need it."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    member: str
    version: str
    how: Literal["said", "made", "redone"]
    box: list[float] | None = None                 # left, top, right, bottom as parts of the picture
    older: list[Literal["version", "basis", "words"]] = Field(default_factory=list)
    left: bool = False                             # older, and left as it is


class RedoneView(BaseModel):
    """A picture somebody was made again in, offered beside the one the keyframe shows."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    picture: str
    who: str                                       # them, in that picture
    version: str
    revision: int                                  # the picture's record


class KeyframeCast(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    keyframe: str
    picture: str
    revision: int                                  # the picture's record
    who: list[WhoView]
    asked: dict[str, str]                          # a member → the version the keyframe asks for
    redone: dict[str, list[RedoneView]]            # a member → its sketches in which they were made again, the newest first


class CastView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    members: list[MemberView]
    keyframes: list[KeyframeCast]


class CountView(BaseModel):
    """The people counted in a picture beside how many characters it is known to show."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    n: int
    words: str
    named: int
    right: bool                                    # the author said that is right
    more: bool                                     # more than are named, and nobody said it is right


class PictureCastView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    picture: str
    revision: int
    who: list[WhoView]
    counted: CountView | None = None
    read: PeopleRead | None = None                 # D300 (3b): its people as bodies, when somebody asked for it


class CountsView(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    counts: dict[str, CountView]                   # a picture → its count


class CountedPatch(BaseModel):
    right: bool


class BasisBody(BaseModel):
    basis: list[BasisPicture] | None = None
    revision: int | None = None


class NewMember(BaseModel):
    kind: Literal["new"] = "new"
    name: str = Field(..., min_length=1, max_length=120)
    cls: ProfileClass = "character"


class NewVersion(BaseModel):
    kind: Literal["version"] = "version"
    member: str
    label: str = Field("", max_length=40)
    keep: list[str] = Field(default_factory=list)  # the pictures of the version it follows that stay true (the face)


class OldMember(BaseModel):
    kind: Literal["member"] = "member"
    member: str
    version: str | None = None                     # None: its current one


class CutBody(BaseModel):
    """What to cut and whom it shows. The outline is the open picture's selection (`document_id`), or the one kept for `who`."""
    picture: str
    document_id: str | None = None
    who: str | None = None
    to: Annotated[NewMember | NewVersion | OldMember, Field(discriminator="kind")]
    shows: str = Field("", max_length=120)
    surroundings: bool = False
    ground: str | None = Field("#c8c8c8", pattern=r"^#[0-9a-fA-F]{6}$")   # None: on nothing
    margin_pct: int = Field(6, ge=0, le=200)
    say: bool = True                               # also: this is who it is, in that picture


class CutReply(BaseModel):
    asset: AssetRecord
    profile: Profile
    who: str | None = None


class SayBody(BaseModel):
    member: str
    version: str | None = None
    document_id: str | None = None                 # its selection is the outline; None: only that they are in it


class WhoPatch(BaseModel):
    version: str | None = None
    leave: bool | None = None                      # True: leave it as it is; False: mark it again
    outline: Literal[False] | None = None          # False: *That is not them* — they are in it, but not there
    offer: Literal[False] | None = None            # False: a redone one is no longer offered beside the old; it stays a sketch


class RedoBody(BaseModel):
    """Somebody painted again: in these keyframes, or (`document_id`) in the open picture, inside its selection."""
    member: str
    version: str | None = None                     # None: the one a keyframe asks for, else the one its picture shows
    keyframes: list[str] = Field(default_factory=list, max_length=200)
    document_id: str | None = None
    picture: str | None = None                     # the open picture (with `document_id`)
    without: list[str] = Field(default_factory=list)   # basis pictures left out this time
    group_id: str | None = None                    # the page the new pictures go to (the Sketches, or an open pile)
    settings: CastRedo = Field(default_factory=CastRedo)
    find: CastFind = Field(default_factory=CastFind)   # how the new outline is looked for afterwards (`settings.look_after`)


class RedoOne(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    keyframe: str | None
    picture: str
    version: str
    why: str | None = None                         # why it cannot be made again now
    basis: list[str] = Field(default_factory=list)
    no_room: list[str] = Field(default_factory=list)
    words: str = ""                                # what the model is told


class RedoPlan(BaseModel):
    """What a run would do, before it is started: the same as it will."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str
    max_refs: int
    items: list[RedoOne]
    estimate: Estimate | None = None               # of one picture


class RedoStarted(JobsSubmitted):
    left_out: list[RedoOne] = Field(default_factory=list)


class FindBody(BaseModel):
    """Somebody's outline looked for in these keyframes: by words where there is none, else inside the one there is."""
    member: str
    keyframes: list[str] = Field(..., min_length=1, max_length=200)
    settings: CastFind = Field(default_factory=CastFind)


def _store(svc) -> tuple[Any, Any, Any, CastStore, StoryStore]:
    ws, cat, _ = svc.require_project()
    return ws, cat, svc.require_groups(), CastStore(ws), StoryStore(ws)


async def _do(fn, *a, **kw):
    try:
        return await asyncio.to_thread(fn, *a, **kw)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0])) from e
    except StaleProfile as e:
        raise HTTPException(409, str(e)) from e
    except VersionLocked as e:
        raise HTTPException(423, str(e)) from e
    except ValueError as e:
        raise HTTPException(422, str(e)) from e


def _picture(cat, aid: str) -> AssetRecord:
    r = cat.get(aid)
    if r is None or r.kind != "image" or not r.w or not r.h:
        raise KeyError(f"no picture {aid}")
    return r


def _member(store: StoryStore, pid: str, vid: str | None) -> tuple[Profile, Any]:
    p = store.profile(pid)
    if p is None:
        raise KeyError(f"nobody {pid} in the cast")
    try:
        return p, p.version(vid)
    except KeyError as e:
        raise KeyError(f"{p.name} has no version {vid}") from e


def _made_from(rec: AssetRecord) -> set[str]:
    """The pictures one was made from: its recipe's references, else what it was cut or saved from does not count."""
    r = (rec.params or {}).get("recipe")
    if not isinstance(r, dict):
        return set()
    return {x["asset_id"] for x in r.get("refs") or [] if isinstance(x, dict) and x.get("asset_id")} | {a for m in r.get("mentions") or [] if isinstance(m, dict) for a in m.get("asset_ids") or []}


def _of_its_clay(v) -> str | None:
    """What a member without a basis is known by in a list: the picture its clay stands on (a character's or prop's front, a place's set, its picture all round, its sky)."""
    set_of, side, pano = (v.place_set.sources if v.place_set else []), v.sides.front if v.sides else None, v.pano
    return v.anim_ref_asset_id or (side.asset_id if side else None) or (set_of[0].asset_id if set_of else None) or ((pano.picture_asset_id or pano.sky_asset_id) if pano else None)


class _Reader:
    """One pass over the project for a view: each version's basis is resolved once."""

    def __init__(self, svc) -> None:
        self.ws, self.cat, self.groups, self.cast, self.story = _store(svc)
        self.profiles = {p.id: p for p in self.story.profiles()}
        self._basis: dict[str, list[str]] = {}

    def basis(self, v) -> list[str]:
        if v.group_id not in self._basis:
            self._basis[v.group_id] = basis_ids(v, self.groups, self.cat)
        return self._basis[v.group_id]

    def who(self, rec: AssetRecord, asked: dict[str, str]) -> tuple[int, list[WhoView]]:
        c, out = self.cast.of(rec), []
        for e in c.people:
            p = self.profiles.get(e.member)
            if p is None:                                                      # deleted from the cast since
                continue
            why, key = older(e, p, asked.get(e.member), self.basis)
            out.append(WhoView(id=e.id, member=e.member, version=e.version, how=e.how, older=why, left=key is not None and not why,
                               box=[e.box[0] / c.w, e.box[1] / c.h, e.box[2] / c.w, e.box[3] / c.h] if e.box and c.w and c.h else None))
        return c.revision, out

    def counted(self, rec: AssetRecord) -> CountView | None:
        c = self.cast.of(rec)
        if c.counted is None:
            return None
        named = len({e.member for e in c.people if (p := self.profiles.get(e.member)) is not None and p.cls == "character"})
        return CountView(n=c.counted.n, words=c.counted.words, named=named, right=c.counted.right, more=0 < named < c.counted.n and not c.counted.right)

    def member(self, p: Profile) -> MemberView:
        versions = []
        for v in p.versions:
            chosen = v.basis is not None
            pics = v.basis if chosen else [BasisPicture(asset_id=a) for a in self.basis(v)]
            recs = {r.id: r for r in self.cat.get_many([b.asset_id for b in pics])}
            ids = {b.asset_id for b in pics}
            views = []
            for b in pics:
                r = recs.get(b.asset_id)
                views.append(BasisView(**b.model_dump(), **({"w": r.w, "h": r.h, "state": "trashed" if r.trashed_at else "here", "copy_of_basis": bool(_made_from(r) & (ids - {r.id}))} if r else {"state": "gone"})))
            versions.append(VersionView(id=v.id, label=v.label or v.id, group=v.group_id, final=v.state != "open", chosen=chosen, basis=views, words=words_of(p, v),
                                        appearance=v.appearance, outfit=v.outfit, colours=v.colours, marks=v.marks, height_m=v.height_m,
                                        clay=v.shell_asset_id or v.model_asset_id, body=v.body if p.cls == "character" else None, has_set=v.place_set is not None or bool(v.pieces)))
        now = next(x for x in versions if x.id == p.current)
        return MemberView(id=p.id, name=p.name, cls=p.cls, current=p.current, revision=p.revision, versions=versions, voice_id=p.voice_id,
                          picture=next((b.asset_id for b in now.basis if b.state == "here"), None) or p.version().hero_asset_id or _of_its_clay(p.version()))


def _view(svc) -> CastView:
    r = _Reader(svc)
    board = BoardStore(r.ws)
    keyframes, kept = board.keyframes(), r.cast.kept()
    recs = {a.id: a for a in r.cat.get_many(list({k.picture for k in keyframes} | {s for k in keyframes for s in k.sketches if s in kept}))}
    out = []
    for k in keyframes:
        rec = recs.get(k.picture)
        rev, who = r.who(rec, k.cast) if rec else (0, [])
        redone: dict[str, list[RedoneView]] = {}
        for s in k.sketches:
            if s in kept and (sr := recs.get(s)) is not None and sr.trashed_at is None:
                c = r.cast.of(sr)
                for e in c.people:
                    if e.redone_from == k.picture and e.member in r.profiles:
                        redone.setdefault(e.member, []).append(RedoneView(picture=s, who=e.id, version=e.version, revision=c.revision))
        out.append(KeyframeCast(keyframe=k.id, picture=k.picture, revision=rev, who=who, asked=k.cast, redone=redone))
    return CastView(members=sorted((r.member(p) for p in r.profiles.values()), key=lambda m: m.name.casefold()), keyframes=out)


def _changed(svc, aid: str, revision: int) -> None:
    svc.hub.broadcast("story.changed", {"kind": "cast", "id": aid, "revision": revision})


def _profile_changed(svc, p: Profile) -> None:
    svc.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})


def _selection(svc, doc_id: str, w: int, h: int) -> tuple[np.ndarray, Any]:
    """The open picture's selection, in the picture's own size."""
    od = svc.require_documents().get(doc_id)
    if od.selection is None:
        raise ValueError("nothing is selected")
    if (od.doc.w, od.doc.h) != (w, h):
        raise ValueError(f"the open picture is {od.doc.w} × {od.doc.h} now, the saved one {w} × {h}: save it first")
    return od.selection.copy(), od


@router.get("/cast", response_model=CastView)
async def cast_get(svc: Svc):
    """Everyone in the cast with every version's basis, and who is in each keyframe of the board."""
    return await _do(_view, svc)


@router.put("/cast/{pid}/versions/{vid}/basis", response_model=Profile)
async def basis_put(svc: Svc, pid: str, vid: str, body: BasisBody):
    _, cat, _, _, store = _store(svc)
    p = await _do(store.set_basis, pid, vid, body.basis, body.revision, cat)
    if p is None:
        raise HTTPException(404, "nobody of that name in the cast")
    _profile_changed(svc, p)
    return p.model_dump()


@router.post("/cast/cut", response_model=CutReply)
async def cast_cut(svc: Svc, body: CutBody):
    """Somebody or something cut out of a picture: a new member of the cast, a new version of one, or one more basis picture."""
    ws, cat, groups, casts, store = _store(svc)

    def work() -> tuple[AssetRecord, Profile, tuple[int, InPicture] | None]:
        rec = _picture(cat, body.picture)
        if body.document_id:
            mask, od = _selection(svc, body.document_id, rec.w, rec.h)
            rgba = od.flatten()
        elif body.who:
            mask = casts.outline(rec.id, casts.of(rec).who(body.who).id)
            if mask is None:
                raise ValueError("there is no outline of them in this picture yet")
            with Image.open(cat.abs_path(rec)) as im:
                rgba = np.asarray(im.convert("RGBA"))
        else:
            raise ValueError("a cut needs the open picture's selection, or somebody who has an outline")
        box_of(mask)
        to = body.to
        if isinstance(to, NewMember):
            if not to.name.strip():
                raise ValueError("a member of the cast needs a name")
        else:                                                                  # refused before a picture is made
            p, v = _member(store, to.member, to.version if isinstance(to, OldMember) else None)
            if isinstance(to, OldMember) and v.state != "open":
                raise VersionLocked(f"{p.name} {v.label or v.id} is final — its look is fixed; make a new version")
        img = cut_out(rgba, mask, surroundings=body.surroundings, ground=body.ground, margin_pct=body.margin_pct)
        tmp = ws.temp_dir / "cast" / f"{rec.id}-cut.png"
        tmp.parent.mkdir(parents=True, exist_ok=True)
        img.save(tmp, "PNG")
        cut = cat.make_thumbs(cat.ingest_file(tmp, kind="image", move=True, suite="story", parents=[rec.id], lineage_kind="cast-cut",
                                              params={"cut": body.model_dump(include={"shows", "surroundings", "ground", "margin_pct"}) | {"from": rec.id}}))
        new = BasisPicture(asset_id=cut.id, shows=body.shows, cut_from=rec.id)
        if isinstance(to, NewMember):
            p = store.create_profile(to.name, to.cls, groups, cut.id)
            vid, basis = p.current, [new]
        elif isinstance(to, NewVersion):
            old = {b.asset_id: b for b in v.basis or [BasisPicture(asset_id=a) for a in basis_ids(v, groups, cat)]}
            p = store.new_version(p.id, groups)
            vid = p.current
            store.add_assets(p.id, vid, [cut.id], "hero", groups, cat)
            if to.label.strip():
                store.patch_profile(p.id, {"versions": [{"id": vid, "label": to.label.strip()}]})
            basis = [new, *(old[k] for k in to.keep if k in old)]
        else:
            vid = v.id
            before = v.basis if v.basis is not None else [BasisPicture(asset_id=a) for a in basis_ids(v, groups, cat)]
            store.add_assets(p.id, vid, [cut.id], "reference", groups, cat)
            basis = [*before, new]
        p = store.set_basis(p.id, vid, basis, None, cat)
        said = None
        if body.say:
            c, e = casts.say(rec, p.id, vid, mask if body.document_id else None)
            said = (c.revision, e)
        return cat.get(cut.id), p, said
    asset, p, said = await _do(work)
    svc.hub.broadcast("asset.created", asset.model_dump())
    g = p.version(next(v.id for v in p.versions if v.basis and any(b.asset_id == asset.id for b in v.basis))).group_id
    svc.group_changed([g, groups.parent.get(("group", g), "root")])
    if isinstance(body.to, NewVersion):                                        # its reference pictures were copied with it
        for a in await asyncio.to_thread(groups._asset_ids, g):
            if a != asset.id and (r := await asyncio.to_thread(cat.get, a)) is not None:
                svc.hub.broadcast("asset.created", r.model_dump())
    _profile_changed(svc, p)
    if said:
        _changed(svc, body.picture, said[0])
    return {"asset": asset.model_dump(), "profile": p.model_dump(), "who": said[1].id if said else None}


@router.get("/cast/pictures/{aid}", response_model=PictureCastView)
async def picture_cast(svc: Svc, aid: str):
    """Who is in one picture."""
    def read() -> PictureCastView:
        r = _Reader(svc)
        rec = _picture(r.cat, aid)
        rev, who = r.who(rec, {})
        return PictureCastView(picture=aid, revision=rev, who=who, counted=r.counted(rec), read=r.cast.of(rec).read)
    return await _do(read)


@router.get("/cast/counts", response_model=CountsView)
async def cast_counts(svc: Svc):
    """Every picture whose people were counted."""
    def read() -> CountsView:
        r = _Reader(svc)
        recs = r.cat.get_many(list(r.cast.kept()))
        return CountsView(counts={rec.id: c for rec in recs if rec.trashed_at is None and (c := r.counted(rec)) is not None})
    return await _do(read)


@router.patch("/cast/pictures/{aid}/counted", response_model=PictureCastView)
async def picture_counted_patch(svc: Svc, aid: str, body: CountedPatch):
    """*That is right*: the count stays with the picture and is no longer said on it."""
    _, cat, _, casts, _ = _store(svc)
    _changed(svc, aid, (await _do(lambda: casts.count_is_right(_picture(cat, aid), body.right))).revision)
    return await picture_cast(svc, aid)


@router.post("/cast/pictures/{aid}/who", response_model=PictureCastView)
async def picture_say(svc: Svc, aid: str, body: SayBody):
    """This is Mara: with the open picture's selection as her outline, or only that she is in it."""
    _, cat, _, casts, store = _store(svc)

    def work() -> int:
        rec = _picture(cat, aid)
        p, v = _member(store, body.member, body.version)
        mask = _selection(svc, body.document_id, rec.w, rec.h)[0] if body.document_id else None
        return casts.say(rec, p.id, v.id, mask)[0].revision
    _changed(svc, aid, await _do(work))
    return await picture_cast(svc, aid)


@router.patch("/cast/pictures/{aid}/who/{eid}", response_model=PictureCastView)
async def picture_who_patch(svc: Svc, aid: str, eid: str, body: WhoPatch, keyframe: str | None = None):
    """Another version, or *Leave it as it is* (in `keyframe`, which may ask for a version of its own)."""
    def work() -> int:
        r = _Reader(svc)
        rec = _picture(r.cat, aid)
        e = r.cast.of(rec).who(eid)
        p, _ = _member(r.story, e.member, None)
        if body.version is not None:
            _member(r.story, e.member, body.version)
            return r.cast.say(rec, e.member, body.version, r.cast.outline(aid, eid))[0].revision
        if body.leave is not None:
            asked = BoardStore(r.ws).keyframe(keyframe).cast.get(e.member) if keyframe else None
            return r.cast.change(rec, eid, {"left": older(e, p, asked, r.basis)[1] if body.leave else None}).revision
        if body.outline is False:
            return r.cast.set_outline(rec, eid, None).revision
        if body.offer is False:
            return r.cast.change(rec, eid, {"redone_from": None}).revision
        return r.cast.of(rec).revision
    _changed(svc, aid, await _do(work))
    return await picture_cast(svc, aid)


@router.delete("/cast/pictures/{aid}/who/{eid}", response_model=PictureCastView)
async def picture_who_delete(svc: Svc, aid: str, eid: str):
    """Not in this picture after all."""
    _, cat, _, casts, _ = _store(svc)
    _changed(svc, aid, (await _do(lambda: casts.not_there(_picture(cat, aid), eid))).revision)
    return await picture_cast(svc, aid)


@router.get("/cast/pictures/{aid}/who/{eid}/tile")
async def picture_who_tile(svc: Svc, aid: str, eid: str, h: int = Query(360, ge=64, le=1080), aspect: float = Query(0.8, ge=0.2, le=5.0), margin: int = Query(12, ge=0, le=100)):
    """The member in their picture, cut to one shape for *Side by side*; without an outline the whole picture."""
    ws, cat, _, casts, _ = _store(svc)

    def work() -> bytes:
        rec = _picture(cat, aid)
        e = casts.of(rec).who(eid)
        with Image.open(cat.abs_path(rec)) as im:
            out = tile(im, e.box or [0, 0, rec.w, rec.h], aspect if e.box else format_aspect(ws), h, margin if e.box else 0)
        buf = io.BytesIO()
        out.save(buf, "JPEG", quality=88)
        return buf.getvalue()
    return Response(content=await _do(work), media_type="image/jpeg", headers={"Cache-Control": "private, max-age=31536000"})


@router.get("/cast/pictures/{aid}/who/{eid}/outline")
async def picture_who_outline(svc: Svc, aid: str, eid: str):
    """Their outline as grey bytes in the picture's size, for the editor's selection."""
    _, cat, _, casts, _ = _store(svc)

    def work() -> np.ndarray:
        m = casts.outline(aid, casts.of(_picture(cat, aid)).who(eid).id)
        if m is None:
            raise KeyError("there is no outline of them in this picture yet")
        return m
    m = await _do(work)
    return Response(content=m.tobytes(), media_type="application/octet-stream",
                    headers={"X-Loom-Width": str(m.shape[1]), "X-Loom-Height": str(m.shape[0]), "X-Loom-Channels": "1", "Cache-Control": "no-store"})


# ---- 2e: painted again, and their outline looked for ------------------------------------------------------------------------------------------

def _asked(svc, body: RedoBody, planning: bool = False) -> tuple[Any, list[tuple[redo.Asked, Any, Any, np.ndarray | None]]]:
    """Every picture somebody is to be painted again in: what it gets, its version, its record and the outline."""
    ws, cat, _, casts, store = _store(svc)
    q, out = svc.require_project()[2], []
    p, _ = _member(store, body.member, body.version)
    if body.document_id:
        rec = _picture(cat, body.picture or "")
        od = svc.require_documents().get(body.document_id)
        who = next((e for e in casts.of(rec).people if e.member == p.id), None)
        v = _member(store, p.id, body.version)[1]
        has = planning or (od.selection is not None and bool(od.selection.any()))   # a plan is asked while the author still draws: the editor knows what is picked
        return p, [(redo.ask(q, p, v, rec, None, body.settings, body.without, has, who), v, rec, None)]
    if not body.keyframes:
        raise ValueError("pick keyframes first")
    board = BoardStore(ws)
    for kid in body.keyframes:
        k = board.keyframe(kid)
        rec = _picture(cat, k.picture)
        mine = [e for e in casts.of(rec).people if e.member == p.id]
        who = next((e for e in mine if e.box is not None), mine[0] if mine else None)
        vid = body.version or k.cast.get(p.id) or (who.version if who else p.current)
        v = next((x for x in p.versions if x.id == vid), None) or p.version()
        mask = casts.outline(rec.id, who.id) if who is not None and who.box is not None else None
        a = redo.ask(q, p, v, rec, kid, body.settings, body.without, mask is not None, who)
        if who is None:
            a.why = f"{p.name} is not in it"
        out.append((a, v, rec, mask))
    return p, out


def _one(a: redo.Asked) -> RedoOne:
    return RedoOne(keyframe=a.keyframe, picture=a.picture, version=a.version, why=a.why, basis=a.basis, no_room=a.no_room, words=a.words)


@router.post("/cast/redo/plan", response_model=RedoPlan)
async def redo_plan(svc: Svc, body: RedoBody):
    """What a redo would do: for each keyframe the version, the basis pictures that go and the words, and how long one takes."""
    def work() -> RedoPlan:
        q = svc.require_project()[2]
        p, asked = _asked(svc, body, planning=True)
        model = redo.model_of(body.settings, svc.app.settings.variant)
        spec = registry.get(model)
        first = next((x for x in asked if x[0].why is None), None) or (asked[0] if asked else None)
        est = q.estimate(parse_recipe(redo.recipe_of(q, first[0], p, first[1], body.settings, "doc_plan", [1]))) if first else None
        return RedoPlan(model_id=model, max_refs=spec.inputs.refs_max if spec else 0, items=[_one(x[0]) for x in asked], estimate=est)
    return await _do(work)


@router.post("/cast/redo", response_model=RedoStarted)
async def redo_run(svc: Svc, body: RedoBody):
    """Somebody painted again, one job for each new picture. In a keyframe the result is one of its sketches; on the open picture a layer."""
    q = svc.require_project()[2]
    p, asked = await _do(_asked, svc, body)
    left = [_one(x[0]) for x in asked if x[0].why]
    go = [x for x in asked if x[0].why is None]
    if not go:
        raise HTTPException(422, "; ".join(dict.fromkeys(x.why or "" for x in left)) or "pick keyframes first")
    jobs: list[Any] = []
    await asyncio.to_thread(redo.sweep, q)
    look = body.find if body.settings.look_after else None
    try:
        for a, v, rec, mask in go:
            seeds = redo.seeds_of(body.settings)
            if a.keyframe is None:
                jobs += q.submit(redo.recipe_of(q, a, p, v, body.settings, str(body.document_id), seeds), origin=JobOrigin(suite="edit", surface="ai", ref=body.document_id))
                continue
            for seed in seeds:                                                 # each on a working copy of its own: they are pictures, not layers
                od = await asyncio.to_thread(redo.working_copy, q, rec, f"{p.name} · redo", mask)
                try:
                    jobs += q.submit(redo.recipe_of(q, a, p, v, body.settings, od.doc.id, [seed]), origin=redo.redo_origin(a, p, body.group_id, look))
                except Exception:
                    await asyncio.to_thread(q.documents.delete, od.doc.id)
                    raise
    except ValueError as e:                                                    # refused as it is started (a model that is not here): nothing half begun stays
        for j in jobs:
            await q.cancel(j.id)
        await asyncio.to_thread(redo.sweep, q)
        raise HTTPException(422, str(e)) from e
    out = {"jobs": [j.model_dump() for j in jobs], "left_out": [x.model_dump() for x in left]}
    await q.flush()
    return out


@router.post("/cast/find", response_model=RedoStarted)
async def find_run(svc: Svc, body: FindBody):
    """Somebody's outline looked for in these keyframes, one job each; what is found is kept with the picture, what is not changes nothing."""
    q = svc.require_project()[2]
    plan = RedoBody(member=body.member, keyframes=body.keyframes)
    p, asked = await _do(_asked, svc, plan)
    _, _, _, casts, _ = _store(svc)
    left, jobs = [], []
    await asyncio.to_thread(redo.sweep, q)
    try:
        for a, _v, rec, mask in asked:
            if a.who is None:
                left.append(_one(a))
                continue
            od = await asyncio.to_thread(redo.working_copy, q, rec, f"{p.name} · find", None)
            box = box_of(mask) if mask is not None else None
            try:
                jobs += q.submit(redo.find_recipe(od.doc.id, p, body.settings, box, od.doc.w, od.doc.h), origin=redo.find_origin(rec.id, a.who.id))
            except Exception:
                await asyncio.to_thread(q.documents.delete, od.doc.id)
                raise
    except ValueError as e:
        for j in jobs:
            await q.cancel(j.id)
        await asyncio.to_thread(redo.sweep, q)
        raise HTTPException(422, str(e)) from e
    if not jobs:
        raise HTTPException(422, f"{p.name} is in none of them")
    out = {"jobs": [j.model_dump() for j in jobs], "left_out": [x.model_dump() for x in left]}
    await q.flush()
    return out
