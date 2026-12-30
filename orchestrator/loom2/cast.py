"""proto05 wave 2 (D295): the cast — what each member is drawn from, and who is in which picture.

A member of the cast is a profile (story.py), a version one state of it. A version's **basis** is a short list of pictures in the order the
models get them, each saying what it shows; without one the version's reference set is used, as before. **Who is in a picture** is kept with
the picture, not with the keyframe: the member and version, the basis pictures and words it was made with, the outline in the picture's own
pixels, and how loom2 knows. A picture made with a member's name needs no record: its recipe says so, and the record is written with the first
thing that is changed.

Files: `cast/<asset id>.json` and `cast/<asset id>.<entry id>.png` (the outline, grey), through fsio with a schema version and a revision."""
from __future__ import annotations

import hashlib
import io
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Literal

import numpy as np
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .edit_ai import mask_bbox
from .fsio import StateError, atomic_write_bytes, atomic_write_json, new_id, plain_name, read_json, unlink, utc_now
from .story import Profile, ProfileVersion, compose_sheet

if TYPE_CHECKING:
    from .catalogue import AssetRecord, Catalogue
    from .groups import GroupStore
    from .workspace import Workspace

CAST_SCHEMA_VERSION = 1
SEEN = 24                                          # a mask value from here on belongs to the outline's box (a soft edge's last trace does not)
SPECK = 0.005                                      # a separate piece under this part of the outline does not stretch its box
_LOCK = threading.RLock()
How = Literal["said", "made", "redone"]


class InPicture(BaseModel):
    """One member of the cast in one picture. `basis` and `words`: what they were made with (none: the author only said who it is)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("who"))
    member: str
    version: str
    how: How = "said"
    basis: list[str] = Field(default_factory=list)
    words: str | None = None
    box: list[int] | None = None                   # the outline's left, top, right, bottom in the picture's pixels; None: no outline yet
    left: str | None = None                        # *Leave it as it is*: the mark that was accepted (`mark_key`)
    redone_from: str | None = None                 # the picture they were made again in
    at: str = Field(default_factory=utc_now)


class Counted(BaseModel):
    """The people SAM 3 found in a picture (count.py): how many whole figures, and where, as parts of the picture."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    n: int
    words: str = "person"
    boxes: list[list[float]] = Field(default_factory=list)
    right: bool = False                            # *That is right*: the author looked, and it stays as it is
    at: str = Field(default_factory=utc_now)


class PersonRead(BaseModel):
    """One person of a picture as a body: where each bone is and how it is turned (x, y, z and a quaternion x, y, z, w), before the camera."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    box: list[float] | None = None                 # left, top, right, bottom as parts of the picture, by the bones
    now: dict[str, list[float]]


class PeopleRead(BaseModel):
    """D300 (3b): the people of a picture read as bodies (people.py): metres, x to the right, y up, z towards the camera, which stands at 0."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str
    lens_mm: float                                 # what the whole picture was taken to be shot with
    rest: dict[str, list[float]]                   # the same bones before anybody is posed
    people: list[PersonRead] = Field(default_factory=list)
    at: str = Field(default_factory=utc_now)


class PictureCast(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = CAST_SCHEMA_VERSION
    id: str                                        # the picture (an asset)
    w: int
    h: int
    people: list[InPicture] = Field(default_factory=list)
    counted: Counted | None = None
    read: PeopleRead | None = None
    revision: int = 0
    updated_at: str = Field(default_factory=utc_now)

    def who(self, eid: str) -> InPicture:
        e = next((x for x in self.people if x.id == eid), None)
        if e is None:
            raise KeyError(f"nobody {eid!r} in {self.id}")
        return e


# ---- what a member is drawn from ------------------------------------------------------------------------------------------------------------

def basis_ids(v: ProfileVersion, groups: "GroupStore", cat: "Catalogue") -> list[str]:
    """The pictures a version is drawn from, in order: its basis, else its reference set. Those in the trash are left out."""
    if v.basis is None:
        from .mentions import candidates
        return candidates(groups, cat, v.group_id) if v.group_id in groups.groups else []
    live = {r.id for r in cat.get_many([b.asset_id for b in v.basis]) if r.trashed_at is None and r.kind == "image"}
    return [b.asset_id for b in v.basis if b.asset_id in live]


def words_of(p: Profile, v: ProfileVersion) -> str:
    return compose_sheet(v, None, "", p.cls)


# ---- made with an older one -------------------------------------------------------------------------------------------------------------------

def older(e: InPicture, p: Profile, wanted: str | None, basis: Callable[[ProfileVersion], list[str]]) -> tuple[list[str], str | None]:
    """Why this picture shows an older one of the member — `version` (the keyframe asks for another), `basis` (a picture they were made from is
    no longer in it), `words` (they changed) — and the key of that mark. A picture added to the basis marks nothing. What the author has left
    as it is stays unmarked until something else changes."""
    why: list[str] = []
    known = {v.id: v for v in p.versions}
    gone: list[str] = []
    now = ""
    if wanted and wanted != e.version and wanted in known:
        why = ["version"]
    elif (v := known.get(e.version)) is not None:
        have = set(basis(v)) if e.basis else set()
        gone = sorted(b for b in e.basis if b not in have)
        now = words_of(p, v)
        why = (["basis"] if gone else []) + (["words"] if e.words is not None and e.words != now else [])
    if not why:
        return [], None
    key = hashlib.sha256("\n".join([*why, wanted or "", *gone, now if "words" in why else ""]).encode()).hexdigest()[:16]
    return ([] if e.left == key else why), key


# ---- the records ------------------------------------------------------------------------------------------------------------------------------

def made_with(rec: "AssetRecord") -> list[InPicture]:
    """Whom a picture was made with, from its recipe: each member named in the words or bound to a clay figure."""
    recipe = (rec.params or {}).get("recipe")
    out: list[InPicture] = []
    for m in (recipe.get("mentions") or []) if isinstance(recipe, dict) else []:
        if isinstance(m, dict) and m.get("profile_id") and m.get("version") and m.get("revision") is not None:
            out.append(InPicture(id=f"who_{len(out)}{str(m['profile_id'])[-8:]}", member=m["profile_id"], version=m["version"], how="made", basis=list(m.get("asset_ids") or []),
                                 words=m.get("sheet"), at=rec.created_at))
    return out


class CastStore:
    def __init__(self, ws: "Workspace") -> None:
        self.dir = ws.path / "cast"

    def _path(self, aid: str) -> Path:
        return self.dir / f"{plain_name(aid)}.json"

    def _mask(self, aid: str, eid: str) -> Path:
        return self.dir / f"{plain_name(aid)}.{plain_name(eid)}.png"

    def kept(self) -> set[str]:
        """The pictures that have a record."""
        return {p.stem for p in self.dir.glob("*.json")} if self.dir.is_dir() else set()

    def of(self, rec: "AssetRecord") -> PictureCast:
        """Who is in a picture: its record, else what its recipe says."""
        path = self._path(rec.id)
        if path.is_file():
            try:
                return PictureCast.model_validate(read_json(path))
            except ValueError as e:
                raise StateError(f"invalid cast record of {rec.id}: {e}") from e
        return PictureCast(id=rec.id, w=rec.w or 0, h=rec.h or 0, people=made_with(rec))

    def _write(self, c: PictureCast) -> PictureCast:
        c = c.model_copy(update={"revision": c.revision + 1, "updated_at": utc_now()})
        self.dir.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self._path(c.id), c.model_dump())
        return c

    def outline(self, aid: str, eid: str) -> np.ndarray | None:
        p = self._mask(aid, eid)
        if not p.is_file():
            return None
        with Image.open(p) as im:
            return np.asarray(im.convert("L"))

    def _keep_outline(self, aid: str, eid: str, mask: np.ndarray) -> list[int]:
        box = box_of(mask)
        buf = io.BytesIO()
        Image.fromarray(mask, "L").save(buf, "PNG")
        self.dir.mkdir(parents=True, exist_ok=True)
        atomic_write_bytes(self._mask(aid, eid), buf.getvalue())
        return box

    def say(self, rec: "AssetRecord", member: str, version: str, mask: np.ndarray | None = None) -> tuple[PictureCast, InPicture]:
        """This is Mara. With an outline it goes to the entry that has none yet, or takes the place of whoever has nearly the same outline."""
        with _LOCK:
            c = self.of(rec)
            if mask is not None and mask.shape != (c.h, c.w):
                raise ValueError(f"the outline is {mask.shape[1]} × {mask.shape[0]}, the picture {c.w} × {c.h}: save the picture first")
            people = list(c.people)
            same = next((e for e in people if e.member == member and e.box is None), None)
            if mask is not None:
                box_of(mask)                       # an empty one is refused before anything changes
                there = next((e for e in people if e.box is not None and _overlap(self.outline(rec.id, e.id), mask) > 0.5), None)
                e = there if there is not None and there.member == member else same
                if there is not None and there.member != member:
                    people.remove(there)
                    unlink(self._mask(rec.id, there.id), missing_ok=True)
            else:
                e = next((x for x in people if x.member == member), None)
            if e is None:
                e = InPicture(member=member, version=version)
                people.append(e)
            elif e.version != version:             # said to be another version: what it was made with is not this one's
                i = people.index(e)
                people[i] = e = e.model_copy(update={"version": version, "how": "said", "basis": [], "words": None, "left": None})
            if mask is not None:
                i = people.index(e)
                people[i] = e = e.model_copy(update={"box": self._keep_outline(rec.id, e.id, mask)})
            return self._write(c.model_copy(update={"people": people})), e

    def change(self, rec: "AssetRecord", eid: str, changes: dict[str, Any]) -> PictureCast:
        with _LOCK:
            c = self.of(rec)
            e = c.who(eid)
            new = InPicture.model_validate({**e.model_dump(), **changes})
            return self._write(c.model_copy(update={"people": [new if x.id == eid else x for x in c.people]}))

    def count(self, rec: "AssetRecord", counted: Counted) -> PictureCast:
        with _LOCK:
            return self._write(self.of(rec).model_copy(update={"counted": counted}))

    def keep_reading(self, rec: "AssetRecord", read: PeopleRead) -> PictureCast:
        with _LOCK:
            return self._write(self.of(rec).model_copy(update={"read": read}))

    def count_is_right(self, rec: "AssetRecord", right: bool) -> PictureCast:
        with _LOCK:
            c = self.of(rec)
            if c.counted is None:
                raise ValueError("nobody has counted the people in this picture yet")
            return self._write(c.model_copy(update={"counted": c.counted.model_copy(update={"right": right})}))

    def set_outline(self, rec: "AssetRecord", eid: str, mask: np.ndarray | None) -> PictureCast:
        """Where somebody in the picture is, in another outline; None: *That is not them*, they are in it and nobody knows where."""
        with _LOCK:
            c = self.of(rec)
            c.who(eid)
            if mask is not None and mask.shape != (c.h, c.w):
                raise ValueError(f"the outline is {mask.shape[1]} × {mask.shape[0]}, the picture {c.w} × {c.h}")
            box = self._keep_outline(rec.id, eid, mask) if mask is not None else None
            c = self._write(c.model_copy(update={"people": [x.model_copy(update={"box": box}) if x.id == eid else x for x in c.people]}))
            if mask is None:
                unlink(self._mask(rec.id, eid), missing_ok=True)
            return c

    def not_there(self, rec: "AssetRecord", eid: str) -> PictureCast:
        with _LOCK:
            c = self.of(rec)
            c.who(eid)
            c = self._write(c.model_copy(update={"people": [x for x in c.people if x.id != eid]}))
            unlink(self._mask(rec.id, eid), missing_ok=True)
            return c

    def carry(self, old: "AssetRecord", new: "AssetRecord", redone: list[tuple[InPicture, np.ndarray]] | None = None) -> PictureCast | None:
        """A later save of the same picture takes who is in it along, outlines too, when the size is the same. `redone`: members made again on
        the way; each takes the place of the entry with its id, of whoever has nearly the same outline, or else of their own entry that has none yet."""
        if (old.w, old.h) != (new.w, new.h) or not new.w or not new.h:
            return None
        with _LOCK:
            was = self.of(old)
            people: list[InPicture] = []
            masks = {e.id: self.outline(old.id, e.id) for e in was.people if e.box is not None}
            again = list(redone or [])
            gone: set[str] = set()
            for r, m in again:
                there = [e.id for e in was.people if e.id == r.id or _overlap(masks.get(e.id), m) > 0.5]
                gone.update(there or [e.id for e in was.people if e.member == r.member and e.box is None and e.id not in gone][:1])
            people += [e for e in was.people if e.id not in gone]
            for r, m in again:
                masks[r.id] = m
                people.append(r.model_copy(update={"redone_from": old.id, "box": box_of(m)}))
            if not people:
                return None
            for e in people:
                if (m := masks.get(e.id)) is not None:
                    self._keep_outline(new.id, e.id, m)
            return self._write(PictureCast(id=new.id, w=new.w, h=new.h, people=people))

    def forget(self, ids: list[str]) -> None:
        """Pictures deleted for good: their records go."""
        if not self.dir.is_dir():
            return
        with _LOCK:
            for aid in ids:
                for p in self.dir.glob(f"{plain_name(aid)}.*"):
                    unlink(p, missing_ok=True)


# ---- outlines and cut-outs --------------------------------------------------------------------------------------------------------------------

def box_of(mask: np.ndarray) -> list[int]:
    """The outline's box. A speck far from the rest (under half a percent of it, with nothing between) does not stretch the box."""
    seen = mask >= SEEN
    b = mask_bbox(seen.astype(np.uint8) * 255)
    if b is None:
        raise ValueError("nothing is selected")
    box, least = [int(x) for x in b], seen.sum() * SPECK
    while True:                                    # what falls away along one side can open a gap along the other
        l, t, r, b_ = box
        part = seen[t:b_, l:r]
        x0, x1 = _without_specks(part.sum(axis=0), least)
        y0, y1 = _without_specks(part.sum(axis=1), least)
        new = [l + x0, t + y0, l + x1, t + y1]
        if new == box:
            return box
        box = new


def _without_specks(line: np.ndarray, least: float) -> tuple[int, int]:
    """Where a row of counts begins and ends, once the small separate runs at either end are left out."""
    on = np.flatnonzero(np.diff(np.concatenate(([0], (line > 0).astype(np.int8), [0]))))
    runs = list(zip(on[::2].tolist(), on[1::2].tolist()))
    while len(runs) > 1 and line[runs[0][0]:runs[0][1]].sum() < least:
        runs.pop(0)
    while len(runs) > 1 and line[runs[-1][0]:runs[-1][1]].sum() < least:
        runs.pop()
    return runs[0][0], runs[-1][1]


def _overlap(a: np.ndarray | None, b: np.ndarray) -> float:
    """How much two outlines are the same: the part they share of all they cover."""
    if a is None or a.shape != b.shape:
        return 0.0
    x, y = a >= 128, b >= 128
    n = int(np.logical_or(x, y).sum())
    return float(np.logical_and(x, y).sum() / n) if n else 0.0


def cut_out(rgba: np.ndarray, mask: np.ndarray, *, surroundings: bool, ground: str | None, margin_pct: int) -> Image.Image:
    """What the outline holds, with a margin (a part of its longer side): alone on a plain ground (None: on nothing), where the margin may
    reach past the picture; or with its surroundings, where it ends at the picture's edge."""
    l, t, r, b = box_of(mask)
    m = round(max(r - l, b - t) * margin_pct / 100)
    l, t, r, b = l - m, t - m, r + m, b + m
    h, w = mask.shape
    if surroundings:
        l, t, r, b = max(0, l), max(0, t), min(w, r), min(h, b)
        return Image.fromarray(rgba[t:b, l:r], "RGBA").convert("RGB")
    alone = rgba.copy()
    alone[..., 3] = (rgba[..., 3].astype(np.uint16) * mask // 255).astype(np.uint8)
    out = Image.new("RGBA", (r - l, b - t), (0, 0, 0, 0))
    out.paste(Image.fromarray(alone, "RGBA"), (-l, -t))
    if ground is None:
        return out
    plain = Image.new("RGBA", out.size, ground)
    plain.alpha_composite(out)
    return plain.convert("RGB")


def tile(img: Image.Image, box: list[int], aspect: float, height: int, margin_pct: int = 12) -> Image.Image:
    """A member in their picture, for *Side by side*: the outline's box with a margin, widened or heightened to `aspect`, inside the picture."""
    l, t, r, b = box
    m = max(r - l, b - t) * margin_pct / 100
    w, h = r - l + 2 * m, b - t + 2 * m
    w, h = max(w, h * aspect), max(h, w / aspect)
    k = min(1.0, img.width / w, img.height / h)    # larger than the picture: as much as fits, in the same shape
    w, h = w * k, h * k
    x = min(max(0.0, (l + r - w) / 2), img.width - w)
    y = min(max(0.0, (t + b - h) / 2), img.height - h)
    return img.convert("RGB").resize((max(1, round(height * aspect)), height), Image.Resampling.LANCZOS, box=(x, y, x + w, y + h))
