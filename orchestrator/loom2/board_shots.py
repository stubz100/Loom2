"""proto05 wave 4 (D304): a shot made from keyframes of the board — which of them belong to it, and the moment each stands at.

The record is today's shot (`story.py`): its version carries a `ShotTime`. A keyframe stands in one shot. It arrives with the seconds it holds
on the board: what comes after it moves back by so much, and when it leaves, its time leaves with it. Otherwise the board and the shot do not
change each other. Everything a model would need (settings, takes) lives on the shot's graph, not here."""
from __future__ import annotations

import re
from typing import TYPE_CHECKING

from pydantic import BaseModel, ConfigDict

from . import board_clay
from .nodegraph.store import GraphStore
from .stages import StageStore
from .story import _LOCK, SHOT_FRAMES_MAX, Animatic, Shot, ShotMoment, ShotTime, StoryStore
from .storyboard import BoardStore, Keyframe

if TYPE_CHECKING:
    from .workspace import Workspace


class BoardShot(BaseModel):
    """A shot as the new version shows it: the version that is worked on, and what hangs on it."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str
    name: str
    version: str
    revision: int
    time: ShotTime
    fixed: bool = False                            # its version is final: looked at, not changed
    graph: str | None = None                       # the graph its clips are made in
    scene: str | None = None                       # its clay …
    camera: str | None = None                      # … the camera it is seen through
    scene_revision: int | None = None              # … and where it stands; None: it has none, or its file is gone
    recorded: Animatic | None = None               # … and the film that was recorded of it last, with the scene as it was then
    clip: str | None = None                        # the clip it shows
    takes: int = 0


def _hold(k: Keyframe, fps: int) -> int:
    return max(1, round(k.seconds * fps))


def time_of(keyframes: list[Keyframe], fps: int) -> ShotTime:
    """The first at 0, each next one when the one before it has held for its seconds."""
    at, moments = 0, []
    for k in keyframes:
        moments.append(ShotMoment(keyframe=k.id, frame=at))
        at += _hold(k, fps)
    return ShotTime(fps=fps, frames=at, moments=moments)


def with_keyframe(t: ShotTime, k: Keyframe, index: int) -> ShotTime:
    """`k` put before the moment at `index` (at the end: after the last has held); what follows moves back by its hold."""
    n = _hold(k, t.fps)
    at = t.moments[index].frame if index < len(t.moments) else t.frames
    later = [m.model_copy(update={"frame": m.frame + n}) for m in t.moments[index:]]
    return ShotTime(fps=t.fps, frames=t.frames + n, moments=[*t.moments[:index], ShotMoment(keyframe=k.id, frame=at), *later])


def without_keyframe(t: ShotTime, kid: str) -> ShotTime:
    """Its time leaves with it: what stood after it moves up."""
    i = next((n for n, m in enumerate(t.moments) if m.keyframe == kid), None)
    if i is None:
        raise KeyError(f"{kid} is not in this shot")
    if len(t.moments) == 1:
        raise ValueError("a shot keeps at least one keyframe: take the shot apart instead")
    n = (t.moments[i + 1].frame if i + 1 < len(t.moments) else t.frames) - t.moments[i].frame
    return ShotTime(fps=t.fps, frames=t.frames - n, moments=[*t.moments[:i], *(m.model_copy(update={"frame": m.frame - n}) for m in t.moments[i + 1:])])


class BoardShots:
    def __init__(self, ws: "Workspace") -> None:
        self.ws, self.story, self.board, self.stages = ws, StoryStore(ws), BoardStore(ws), StageStore(ws)

    # ---- read ---------------------------------------------------------------------------------------
    def of(self, s: Shot) -> BoardShot | None:
        v = s.version()
        return None if v.time is None else BoardShot(id=s.id, name=s.name, version=v.id, revision=s.revision, time=v.time, fixed=v.state != "open", graph=v.draft_graph_id,
                                                     scene=v.stage_id, camera=v.camera_id, scene_revision=self.stages.revision(v.stage_id) if v.stage_id else None, recorded=v.animatic, clip=v.clip_id, takes=sum(t.kind == "clip" for t in v.takes))

    def list(self) -> "list[BoardShot]":
        """In the order of the board: where each shot's first keyframe that is still on it stands; those with none come last."""
        at = {k: i for i, k in enumerate(self.board.board().order)}
        end = len(at)
        out = [b for s in self.story.shots() if (b := self.of(s)) is not None]
        return sorted(out, key=lambda b: (min((at.get(m.keyframe, end) for m in b.time.moments), default=end), b.name, b.id))

    def get(self, sid: str) -> BoardShot:
        s = self.story.shot(sid)
        b = self.of(s) if s is not None else None
        if b is None:
            raise KeyError(f"no shot {sid!r} made from keyframes")
        return b

    # ---- write --------------------------------------------------------------------------------------
    def _free(self, kids: "list[str]", but: str | None = None) -> None:
        """A keyframe stands in one shot."""
        names = {m.keyframe: b.name for b in self.list() if b.id != but for m in b.time.moments}
        if taken := [k for k in kids if k in names]:
            where = sorted({names[k] for k in taken})
            raise ValueError(f"{'one keyframe stands' if len(taken) == 1 else f'{len(taken)} keyframes stand'} in {', '.join(where)} already: a keyframe stands in one shot")

    def _name(self) -> str:
        """The first number no shot has."""
        used = {int(m.group(1)) for s in self.story.shots() if (m := re.fullmatch(r"Shot (\d+)", s.name.strip()))}
        return f"Shot {next(n for n in range(1, len(used) + 2) if n not in used)}"

    def make(self, kids: "list[str]", name: str = "", fps: int | None = None, time: ShotTime | None = None, graph: str | None = None, clip: str | None = None) -> BoardShot:
        """Out of keyframes that stand side by side on the board, in the order they have there. `time`, `graph`, `clip`: the moments, the ways
        and the clip it had before it was taken apart (Undo)."""
        with _LOCK:
            order = self.board.board().order
            if time is not None:
                kids = [m.keyframe for m in time.moments]
                keyframes = [self.board.keyframe(k) for k in kids]
            else:
                if missing := [k for k in kids if k not in order]:
                    raise ValueError(f"{'one of them is' if len(missing) == 1 else f'{len(missing)} of them are'} not on the board")
                at = sorted({order.index(k) for k in kids})
                if at[-1] - at[0] != len(at) - 1:
                    raise ValueError("a shot is made from keyframes that stand side by side on the board")
                keyframes = [self.board.keyframe(order[i]) for i in at]
            self._free([k.id for k in keyframes])
            s = self.story.create_shot(name.strip() or self._name(), time=time or time_of(keyframes, fps or max(8, min(60, self.ws.load().format.fps))))
            if graph is not None and (g := GraphStore(self.ws.path).get(graph)) is not None:
                self.story.set_shot_draft(s.id, "v1", graph)
                for t in sorted((t for n in g.nodes for t in n.takes if t.outputs.get("out") and t.outputs["out"].clip_id), key=lambda t: t.at):
                    self.story.add_take(s.id, "v1", "clip", str(t.outputs["out"].clip_id), use=False)
            if clip is not None:
                self.story.add_take(s.id, "v1", "clip", clip, use=True)
            return self.get(s.id)

    def change(self, sid: str, *, name: str | None = None, time: ShotTime | None = None, revision: int | None = None) -> BoardShot:
        """Its name; its moments, length and rate (naming the revision they were changed on)."""
        with _LOCK:
            b = self.get(sid)
            if time is not None:
                had = {m.keyframe for m in b.time.moments}
                fresh = [m.keyframe for m in time.moments if m.keyframe not in had]
                for k in fresh:
                    self.board.keyframe(k)                                   # there is one (404)
                self._free(fresh, but=sid)
                self._retime(b, time, revision)
            if name is not None:
                self.story.patch_shot(sid, {"name": name})
            return self.get(sid)

    def add(self, sid: str, kids: "list[str]") -> BoardShot:
        """Keyframes join the shot where the board has them: after the nearest one before them that is in it already."""
        with _LOCK:
            b, order = self.get(sid), self.board.board().order
            if missing := [k for k in kids if k not in order]:
                raise ValueError(f"{'one of them is' if len(missing) == 1 else f'{len(missing)} of them are'} not on the board")
            has = {m.keyframe for m in b.time.moments}
            fresh = sorted({k for k in kids if k not in has}, key=order.index)
            if not fresh:
                raise ValueError("they are in the shot already" if len(kids) > 1 else "it is in the shot already")
            self._free(fresh, but=sid)
            t = b.time
            for kid in fresh:
                before = {k for k in order[:order.index(kid)]}
                i = max((n + 1 for n, m in enumerate(t.moments) if m.keyframe in before), default=0)
                t = with_keyframe(t, self.board.keyframe(kid), i)
            if t.frames > SHOT_FRAMES_MAX:
                raise ValueError("the shot would be too long")
            self._retime(b, t, b.revision)
            return self.get(sid)

    def remove(self, sid: str, kids: "list[str]") -> BoardShot:
        """Keyframes leave the shot, and stay on the board."""
        with _LOCK:
            b = self.get(sid)
            t = b.time
            for kid in kids:
                t = without_keyframe(t, kid)
            self._retime(b, t, b.revision)
            return self.get(sid)

    def _retime(self, b: BoardShot, time: ShotTime, revision: int | None) -> None:
        """The shot's moments, and its clay with them."""
        self.story.set_shot_time(b.id, b.version, time, revision)
        if b.scene:
            board_clay.move_in_time(self.ws, b.scene, b.time, time)

    # ---- its clay (4d) ------------------------------------------------------------------------------
    def begin_clay(self, sid: str, begun: board_clay.ShotScene | None) -> BoardShot:
        """A scene of its own, in the place of the one it had: that one stays in the project, for an Undo."""
        with _LOCK:
            b = self.get(sid)
            st = board_clay.make(self.ws, b.name, b.time, begun)
            try:
                self.story.set_source(sid, b.version, st.id, st.active_camera, st.revision)
            except Exception:
                self.stages.delete(st.id)
                raise
            return self.get(sid)

    def give_clay(self, sid: str, scene: str | None, camera: str | None) -> BoardShot:
        """Without clay; or the scene it had, back again."""
        with _LOCK:
            b = self.get(sid)
            st = self.stages.get(scene) if scene else None
            if scene and st is None:
                raise KeyError(f"no scene {scene!r}")
            self.story.set_source(sid, b.version, scene, camera, st.revision if st else None)
            return self.get(sid)

    def apart(self, sid: str) -> BoardShot:
        """The shot goes; its keyframes stay on the board, its clips in the Bin. What it was comes back, for an Undo."""
        with _LOCK:
            b = self.get(sid)
            self.story.delete_shot(sid)
            return b
