"""proto05 (D302): the runs — each press of *Make* kept as a small picture beside the band's selector. A run is what stood in the fields: words,
names, basis pictures, model, settings, shape, look and clay. It is read from the pictures themselves (every one carries its whole recipe),
so nothing has to be written when a picture is made; pressing *Make* again with the same joins the run it equals. Only what the author does
with one is a record (`runs.json`): a name, kept in front, taken off the row. One that has a name or stands in front carries its own copy of
the recipe, so it outlives its pictures."""
from __future__ import annotations

import hashlib
import json
import threading
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .fsio import StateError, atomic_write_json, read_json, utc_now

if TYPE_CHECKING:
    from .catalogue import AssetRecord, Catalogue
    from .workspace import Workspace

RUNS_SCHEMA_VERSION = 1
SURFACE = "sketch"                                 # the origin of a picture made by the band
Kind = Literal["picture", "place", "character", "prop"]
KINDS = ("picture", "place", "character", "prop")
WORDS_SHOWN = 400
_LOCK = threading.RLock()                          # held from the read to the write of every change


class RunMade(BaseModel):
    """All a run needs to stand in the fields again."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    kind: Kind
    recipe: dict[str, Any]
    prompt_text: str | None = None                 # the words as they were sent
    count: int = 1                                 # how many pictures the last press asked for
    made_at: str


class RunMark(BaseModel):
    """What the author did with a run."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    name: str = Field("", max_length=80)
    front: bool = False                            # it stands before the others
    off_at: str | None = None                      # taken off the row; made again after that, it is back
    made: RunMade | None = None


class Runs(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = RUNS_SCHEMA_VERSION
    marks: dict[str, RunMark] = Field(default_factory=dict)
    revision: int = 0
    updated_at: str = Field(default_factory=utc_now)


class Run(BaseModel):
    """One of the row."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    kind: Kind
    name: str = ""
    front: bool = False
    off: bool = False
    picture: str | None = None                     # the one it is shown by: its newest, one from the Trash when all of them lie there
    pictures: list[str] = Field(default_factory=list)      # those that are not thrown away, newest first
    thrown: int = 0                                # how many of its pictures lie in the Trash
    last: str | None = None                        # the press that made its newest: a batch's id, or a job's
    words: str = ""
    model_id: str | None = None
    w: int | None = None
    h: int | None = None
    made_at: str


class RunChanges(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None = Field(None, max_length=80)
    front: bool | None = None
    off: bool | None = None


# ---- which run a recipe is ---------------------------------------------------------------------------------------------------------------
_MENTION = ("group_id", "profile_id", "version", "without", "asset_ids", "shot", "sheet", "lora", "subject", "held_by", "scene", "called", "colours", "unsaid")
_NOT_ASKED = {"count_after"}                       # what is done with the picture afterwards


def _bare(v: Any) -> Any:
    """Without what says nothing, so a field a later loom2 adds does not make another run of an old recipe."""
    if isinstance(v, dict):
        return {k: x for k, y in v.items() if (x := _bare(y)) not in (None, "", [], {}, False)}
    return [_bare(x) for x in v] if isinstance(v, list) else v


def key(recipe: dict[str, Any], kind: str) -> str:
    """The run a recipe belongs to: everything that was asked for. How many pictures, and a seed drawn by chance (0), are not."""
    r = {k: v for k, v in recipe.items() if k not in _NOT_ASKED}
    r["seeds"] = [s for s in (r.get("seeds") or [])[:1] if s]
    r["mentions"] = [{k: m.get(k) for k in _MENTION if not (k == "colours" and m.get(k) == "codes")} for m in r.get("mentions") or []]
    if isinstance(clay := r.get("clay"), dict) and clay.get("taken"):       # its picture is drawn anew for every press
        drawn = clay.get("asset_id")
        r["clay"] = {k: v for k, v in clay.items() if k != "asset_id"}
        r["refs"] = [x for x in r.get("refs") or [] if x.get("asset_id") != drawn]
    return "run_" + hashlib.sha1(json.dumps([kind, _bare(r)], sort_keys=True, ensure_ascii=False).encode()).hexdigest()[:16]


@dataclass(frozen=True)
class _Seen:
    """What a picture says of its run; it never changes."""
    run: str
    kind: Kind
    last: str
    words: str
    model_id: str | None
    w: int | None
    h: int | None


def _words(recipe: dict[str, Any], sent: str | None) -> str:
    """The words as they were written; from the fields of the Tree, what is seen."""
    tree = recipe.get("prompt_json") if recipe.get("prompt_mode") in ("tree", "json") else None
    said = [recipe.get("prompt_text")]
    if isinstance(tree, dict):
        subs = tree.get("subjects") if isinstance(tree.get("subjects"), list) else []
        said += [tree.get("scene"), *(s.get("description") for s in subs if isinstance(s, dict)), tree.get("composition")]
    text = "; ".join(str(x).strip() for x in said if x and str(x).strip())
    return " ".join((text or sent or "").split())[:WORDS_SHOWN]


def _of(a: "AssetRecord") -> _Seen | None:
    recipe = (a.params or {}).get("recipe")
    if a.origin is None or a.origin.surface != SURFACE or not isinstance(recipe, dict) or recipe.get("kind") != "t2i":
        return None
    kind = (a.origin.payload or {}).get("making")
    kind = kind if kind in KINDS else "picture"                             # from before the band had four kinds
    return _Seen(key(recipe, kind), kind, a.batch_id or a.job_id or a.id, _words(recipe, a.prompt_text), recipe.get("model_id"),
                 recipe.get("width"), recipe.get("height"))


class RunStore:
    def __init__(self, ws: "Workspace", cat: "Catalogue") -> None:
        self.ws, self.cat = ws, cat
        self.path = ws.path / "runs.json"

    def marks(self) -> Runs:
        if not self.path.exists():
            return Runs()
        try:
            return Runs.model_validate(read_json(self.path))
        except ValueError as e:
            raise StateError(f"invalid runs.json: {e}") from e

    def _seen(self) -> list[tuple[str, str, bool, _Seen]]:
        """(picture, made at, thrown away, its run), newest first. A picture's recipe is read once: it never changes."""
        known: dict[str, _Seen | None] = self.cat.runs_seen
        rows = self.cat.made_by("generate")
        for a in self.cat.get_many([i for i, _, _ in rows if i not in known]):
            known[a.id] = _of(a)
        return [(i, at, thrown, s) for i, at, thrown in rows if (s := known.get(i)) is not None]

    def list(self, kind: str | None = None, thrown: bool = False, off: bool = False) -> list[Run]:
        """The runs, those in front first, then the newest. `thrown`: also those whose pictures all lie in the Trash; `off`: only those
        taken off the row."""
        marks = self.marks().marks
        out: dict[str, Run] = {}
        for pid, at, gone, s in self._seen():
            if kind and s.kind != kind:
                continue
            r = out.get(s.run)
            if r is None:
                m = marks.get(s.run) or RunMark()
                r = out[s.run] = Run(id=s.run, kind=s.kind, name=m.name, front=m.front, off=bool(m.off_at and at <= m.off_at), last=s.last, words=s.words, model_id=s.model_id,
                                     w=s.w, h=s.h, made_at=at)
            if gone:
                r.thrown += 1
                r.picture = r.picture or pid
            else:
                r.pictures.append(pid)
        for rid, m in marks.items():                                         # its pictures are deleted for good: the copy is still there
            if rid not in out and m.made is not None and (not kind or m.made.kind == kind):
                out[rid] = Run(id=rid, kind=m.made.kind, name=m.name, front=m.front, off=bool(m.off_at), words=_words(m.made.recipe, m.made.prompt_text),
                               model_id=m.made.recipe.get("model_id"), w=m.made.recipe.get("width"), h=m.made.recipe.get("height"), made_at=m.made.made_at)
        for r in out.values():
            r.picture = r.pictures[0] if r.pictures else r.picture
        rows = [r for r in out.values() if r.off == off and (off or thrown or r.pictures or r.name or r.front)]
        rows.sort(key=lambda r: r.made_at, reverse=True)
        return sorted(rows, key=lambda r: not r.front)

    def _newest(self, rid: str) -> "AssetRecord | None":
        pid = next((i for i, _, _, s in self._seen() if s.run == rid), None)
        return self.cat.get(pid) if pid else None

    def made(self, rid: str) -> RunMade:
        """What stood in the fields: from its newest picture, thrown away or not, else from its own copy."""
        a = self._newest(rid)
        if a is not None:
            recipe = a.params["recipe"]
            return RunMade(kind=_of(a).kind, recipe=recipe, prompt_text=a.prompt_text, count=max(1, len(recipe.get("seeds") or [0])), made_at=a.created_at)
        m = self.marks().marks.get(rid)
        if m is None or m.made is None:
            raise KeyError(f"no run {rid!r}")
        return m.made

    def change(self, rid: str, by: RunChanges) -> Runs:
        with _LOCK:
            made = self.made(rid)
            all_ = self.marks()
            m = all_.marks.get(rid) or RunMark()
            say = by.model_dump(exclude_unset=True)
            up: dict[str, Any] = {}
            if say.get("name") is not None:
                up["name"] = say["name"].strip()
            if say.get("front") is not None:
                up["front"] = say["front"]
            if say.get("off") is not None:
                up["off_at"] = utc_now() if say["off"] else None
                if say["off"]:
                    up["front"] = False
            m = m.model_copy(update=up)
            m = m.model_copy(update={"made": made if m.name or m.front else None})
            marks = {k: v for k, v in all_.marks.items() if k != rid}
            if m.name or m.front or m.off_at:
                marks[rid] = m
            new = all_.model_copy(update={"marks": marks, "revision": all_.revision + 1, "updated_at": utc_now()})
            atomic_write_json(self.path, new.model_dump())
            return new
