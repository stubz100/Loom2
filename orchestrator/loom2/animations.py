"""U5 (D157 G9; proto01_UI2 04 §3.2, 06 §2.4): animation templates — a stretch of a figure's motion saved in the stage's own key format
on the shared mannequin rig (re-based to frame 0 and its start position, the Detailed bones and the pins kept), so it applies to any
figure as a clip block (`BlockSource.kind == "template"`). A template is the project's (`stages/animations.json`, revision-guarded like
the poses); *Save to my library* copies it into the app's state (`<state>/animations/<id>.json`), so it is the author's in every project
(Q4). The motion library lists both as *Mine*."""
from __future__ import annotations

import logging
import threading
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .fsio import StateError, atomic_write_json, new_id, plain_name, read_json_or, unlink, utc_now

log = logging.getLogger("loom2.animations")
_LOCK = threading.RLock()                          # review K91: the project's book and the library are read-modify-written from route threads

ANIMATIONS_SCHEMA_VERSION = 1


class AnimationFrom(BaseModel):
    """Where a template was saved from (lineage). D182 (C2b): a downloaded clip made one's own keeps its file, clip and licence (D17)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    stage_id: str | None = None
    object_id: str | None = None
    start: int = 0
    end: int = 0
    file_id: str | None = None
    clip: str | None = None
    licence: str | None = None


class AnimationTemplate(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = ANIMATIONS_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("anm"))
    name: str
    rig: Literal["mannequin"] = "mannequin"
    frames: int = Field(..., ge=1, le=100_000)      # its length (keys run 0 … frames − 1)
    fps: int = Field(24, ge=1, le=240)
    hip: float = Field(0.91, gt=0.2, le=2.0)       # the hip height (m) of the figure it was saved from — a figure's root is scaled by its own over this
    keys: list[dict[str, Any]] = Field(default_factory=list)   # ObjectKey[] (anim.ts): frame, ease, transform, pose; S4 (D315): `holds`, for a motion of a part of the body
    lies: Literal["instead", "on_top"] = "instead"   # S4 (proto05/23): on_top — its keys say how far it goes from what is below
    source: AnimationFrom = Field(default_factory=AnimationFrom)
    thumb_asset_id: str | None = None             # D182 (C2b): its first frame on the mannequin, rendered by the client on the animation bench
    try_on: str | None = None                      # D183 (C2c): the character (a profile id) whose shell the bench figure wears for it; None: the dummy
    created_at: str = Field(default_factory=utc_now)


class AnimationBook(BaseModel):
    """`stages/animations.json`."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = ANIMATIONS_SCHEMA_VERSION
    revision: int = 0
    items: list[AnimationTemplate] = Field(default_factory=list)


class StaleAnimations(ValueError):
    pass


def check_template(t: AnimationTemplate) -> None:
    if not t.name.strip():
        raise ValueError("an animation needs a name")
    if not t.keys:
        raise ValueError(f"{t.name}: an animation has at least one key")
    for k in t.keys:
        f = k.get("frame") if isinstance(k, dict) else None
        if not isinstance(f, (int, float)) or not 0 <= f < t.frames or not isinstance(k.get("transform"), dict):
            raise ValueError(f"{t.name}: each key has a frame in 0 … {t.frames - 1} and a transform")


class AnimationStore:
    def __init__(self, stages_dir: Path, state_dir: Path) -> None:
        self.path = Path(stages_dir) / "animations.json"
        self.lib = Path(state_dir) / "animations"

    def book(self) -> AnimationBook:
        return AnimationBook.model_validate(read_json_or(self.path, {}))

    def put(self, revision: int, items: list[AnimationTemplate]) -> AnimationBook:
        """The project's templates replaced (the client sends the revision it read: 409 when they changed meanwhile)."""
        with _LOCK:
            return self._put(revision, items)

    def _put(self, revision: int, items: list[AnimationTemplate]) -> AnimationBook:
        cur = self.book()
        if revision != cur.revision:
            raise StaleAnimations(f"the animations are at revision {cur.revision}, the change is based on {revision} — reload them first")
        if len({t.id for t in items}) != len(items):
            raise ValueError("animation ids are unique")
        for t in items:
            check_template(t)
        out = AnimationBook(revision=cur.revision + 1, items=items)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.path, out.model_dump())
        return out

    def library(self) -> list[AnimationTemplate]:
        """The author's library, every project's (newest first)."""
        if not self.lib.is_dir():
            return []
        out = []
        for p in self.lib.glob("anm_*.json"):
            try:
                raw = read_json_or(p, None)
            except StateError as e:                                    # review K91: one torn file no longer fails the whole library (a 400)
                log.warning("library animation %s left out: %s", p.name, e)
                continue
            if isinstance(raw, dict):
                try:
                    out.append(AnimationTemplate.model_validate(raw))
                except ValueError:
                    continue
        return sorted(out, key=lambda t: t.created_at, reverse=True)

    def to_library(self, aid: str) -> AnimationTemplate:
        """*Save to my library*: a copy of the project's template in the app's state (KeyError: no such template)."""
        t = next((x for x in self.book().items if x.id == aid), None)
        if t is None:
            raise KeyError(aid)
        self.lib.mkdir(parents=True, exist_ok=True)
        atomic_write_json(self.lib / f"{plain_name(t.id)}.json", t.model_dump())
        return t

    def from_library_remove(self, aid: str) -> None:
        p = self.lib / f"{plain_name(aid)}.json"
        if not p.is_file():
            raise KeyError(aid)
        unlink(p)

    def library_put(self, t: AnimationTemplate) -> AnimationTemplate:
        """D182 (C2b): a library animation written over (*Save* on the animation bench, a rename) — its file replaced; KeyError when it is
        not in the library (a project animation goes through `put`)."""
        p = self.lib / f"{plain_name(t.id)}.json"
        with _LOCK:
            if not p.is_file():
                raise KeyError(t.id)
            check_template(t)
            atomic_write_json(p, t.model_dump())
        return t

    def set_thumb(self, aid: str, asset_id: str) -> AnimationTemplate:
        """D182 (C2b): the animation's thumbnail — the project's item, else the library's (KeyError: neither)."""
        with _LOCK:                                                    # review K91: read → write as one
            return self._set_thumb(aid, asset_id)

    def _set_thumb(self, aid: str, asset_id: str) -> AnimationTemplate:
        b = self.book()
        for t in b.items:
            if t.id == aid:
                t.thumb_asset_id = asset_id
                self.path.parent.mkdir(parents=True, exist_ok=True)
                atomic_write_json(self.path, b.model_dump())             # no revision step: the thumbnail is not an edit of the keys
                return t
        for t in self.library():
            if t.id == aid:
                t.thumb_asset_id = asset_id
                return self.library_put(t)
        raise KeyError(aid)
