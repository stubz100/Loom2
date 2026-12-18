"""KY5 (D251; proto04_keys 04, 05 KQ6/KQ8/KQ9, 07; D200, Q33): a multishot pass — several consecutive shots made in one generation, so one
look carries across the cuts (E68h, E85 e), cut back into one take per shot.

* **The pieces.** Each shot gives its piece: its first key (drawn or edited; D246) or, without keys, its still, as the piece's first frame —
  the first piece's is the pass's start, every later one is held at its cut at full strength. The shot's other keys go in at the *inner keys'
  strength* (0: not at all, E85 e; E88: 0.6 kept the cuts and followed the keys where they agree), each kept `last_gap` frames before the
  next cut (a cut lands ≈ 2 frames early, E88). A piece is as long as the shot's range, at the model's rate.
* **The windows** (KQ6). A range longer than one pass is split into windows of at most `max_shots` shots and `max_seconds`, meeting at a
  cut; the split is shown before the run.
* **The words** (Q33 d). The first shot's look and place once, then each shot's action as a screenplay ("Shot 1: … Cut to shot 2: …"),
  shown and editable per window (G2).
* **What comes back.** The pass is a clip of its own in the Bin; each piece becomes a clip and a take of its shot (never the one in use by
  itself — the author picks which take the cut uses, D251), marked as a multishot piece.

Started from Episode's route of finals on a selected range (KQ9). One job per window; the queue keeps them one at a time (D97)."""
from __future__ import annotations

import math
import shutil
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

MULTISHOT_SURFACE = "multishot"


class MultishotSettings(BaseModel):
    """The pass's own values (the I2V form shows the model's): kept on nothing — the sheet holds them for the session."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str | None = None
    tier: Literal["draft", "hd"] = "draft"
    max_shots: int = Field(4, ge=2, le=6, description="The most shots one pass makes; a longer range is split into windows that meet at a cut.")
    max_seconds: float = Field(10.0, ge=2.0, le=20.0, description="The longest pass. 10 s measured (E68h, E85, E88: 3 shots at 9.4–9.7 GB); longer is the rig's to check.")
    inner_strength: float = Field(0.6, ge=0.0, le=1.0, description="How strongly each shot's keys after its first are held (KQ14, E89: 0.6 kept clear cuts and "
                                  "followed every key on one-seed keys). 0: only the first keys at the cuts (E85 e; on good keys the cuts went soft); full strength loses the cuts (E88).")
    last_gap: int = Field(4, ge=0, le=24, description="A shot's last key is kept this many frames before the next cut — the cut lands about 2 frames early (E88).")
    seed: int = Field(0, ge=0, le=2**31 - 1, description="0: a new seed each run.")


class Inner(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    frame: int                                     # in the piece, at the pass's rate
    asset_id: str
    key_id: str | None = None
    strength: float | None = None                  # D252: the key's own (None: the pass's inner keys' strength)


class Piece(BaseModel):
    """One shot's part of a pass."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    shot_id: str
    version: str
    name: str
    start_asset: str | None = None                 # its first key's picture, else its still
    start_kind: Literal["key", "still", "none"] = "none"
    frames: int = 0                                # at the pass's rate
    inner: list[Inner] = Field(default_factory=list)
    action: str = ""                               # the shot's own words (its action and its extra words)
    problem: str | None = None                     # why it cannot go into a pass


class Window(BaseModel):
    """One pass: its pieces in order, where each starts in the pass, its length and its words."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    pieces: list[Piece]
    starts: list[int]                              # each piece's first frame in the pass
    frames: int                                    # the pass's length, on the model's frame rule
    seconds: float
    screenplay: str
    lead: int = 0                                  # D256: frames of the pass before it pinned at frame 0 (a pass after the first)


def pass_geometry(spec: Any) -> tuple[int, int]:
    """The model's rate and frame step (LTX: 24 fps, 8n + 1)."""
    g = spec.geometry
    return int(g.fps or 24), int(g.frame_step or 8)


def snap_frames(n: int, step: int) -> int:
    """The smallest length on the model's rule (step·k + 1) that holds `n` frames."""
    return max(step + 1, math.ceil(max(0, n - 1) / step) * step + 1)


def _sentence(t: str) -> str:
    t = " ".join(t.split()).strip()
    return t if not t or t[-1] in ".!?" else t + "."


def piece_of(ws: Any, story: Any, sid: str, fps: int) -> Piece:
    """A shot's piece: its version in use, its range at the pass's rate, its first key (else its still) and its other keys."""
    from .nodegraph.starters import key_picture, keys_in_range
    from .stages import StageStore
    s = story.shot(sid)
    if s is None:
        return Piece(shot_id=sid, version="", name=sid, problem="the shot is not in the project")
    v = s.version(s.current)
    p = Piece(shot_id=s.id, version=v.id, name=s.name)
    st = StageStore(ws).get(v.stage_id) if v.stage_id else None
    keys, r0, r1 = keys_in_range(ws, v)
    scene_fps = max(1, int(st.size.get("fps", 24))) if st else 24
    p.frames = max(1, round((r1 - r0 + 1) / scene_fps * fps)) if r1 >= r0 else 0
    first = keys[0] if keys and keys[0].frame == r0 else None
    if first is not None and key_picture(first):
        p.start_asset, p.start_kind = key_picture(first), "key"
    elif v.frame_asset_id:
        p.start_asset, p.start_kind = v.frame_asset_id, "still"
    for k in keys:
        if k is first:
            continue
        pic = key_picture(k)
        if pic:
            p.inner.append(Inner(frame=round((k.frame - r0) / scene_fps * fps), asset_id=pic, key_id=k.id, strength=k.strength))
    try:
        from .shot_prompt import shot_prompt
        sp = shot_prompt(ws, s.id, v.id, "performance")
        p.action = " ".join(_sentence(x.text) for x in sp.parts if x.id in ("action", "shot") and x.text.strip())
    except Exception:                                                     # noqa: BLE001 — words are the author's to write in the sheet
        p.action = ""
    if not p.action:
        p.action = _sentence(s.name)
    if p.frames < 9:
        p.problem = "its range is shorter than 9 frames"
    elif p.start_asset is None:
        p.problem = "no key on its first frame and no still — take a shot key there (Clay) or make its still"
    return p


FIGURE_M = 1.75                                   # a figure's height at scale 1 (the mannequin)
SIZES = ((0.7, "wide shot"), (1.2, "full shot"), (2.0, "medium shot"), (3.5, "close shot"), (math.inf, "close-up"))   # the frame's height / the figure's


def _size_word(fill: float) -> str:
    """How much of the frame's height the figure fills → the shot size's word (D253)."""
    ratio = fill
    return next(w for limit, w in SIZES if ratio < limit)


def framing_of(ws: Any, story: Any, sid: str, vid: str) -> str:
    """D253: the shot's framing as its camera sees its main figure (the one nearest the frame's centre, named): the size from how much of the
    frame it fills, the side from the camera against its facing (a figure faces +Z at yaw 0), a high or low angle past 20°. The scene as laid
    out, not its animation. '' when the shot has no scene or camera."""
    from .shot_prompt import _basis, screen_x
    from .stages import StageStore
    s = story.shot(sid)
    v = s.version(vid) if s else None
    stage = StageStore(ws).get(v.stage_id) if v is not None and v.stage_id else None
    cam = next((c for c in stage.cameras if c.id == v.camera_id), None) if stage is not None else None
    if cam is None:
        return ""
    aspect = stage.size.get("w", 16) / max(1, stage.size.get("h", 9))
    tan_v = (cam.sensor_mm / aspect / 2) / max(1e-3, cam.focal_mm)
    best: tuple[float, Any] | None = None
    for o in stage.objects:
        if not o.visible or o.kind != "mannequin":
            continue
        h = FIGURE_M * float(o.transform.scale[1] if len(o.transform.scale) > 1 else 1.0)
        x = screen_x([o.transform.pos[0], o.transform.pos[1] + h * 0.55, o.transform.pos[2]], cam, aspect)
        if x is not None and (best is None or abs(x) < best[0]):
            best = (abs(x), o)
    f, _, _ = _basis(cam)
    pitch = math.degrees(math.asin(max(-1.0, min(1.0, f[1]))))
    angle = " from above" if pitch < -20 else " from below" if pitch > 20 else ""
    if best is None:                                                      # no figure in frame: the lens says it
        return ("wide shot" if cam.focal_mm < 35 else "medium shot" if cam.focal_mm < 70 else "close shot") + angle
    o = best[1]
    h = FIGURE_M * float(o.transform.scale[1] if len(o.transform.scale) > 1 else 1.0)
    centre = [o.transform.pos[0], o.transform.pos[1] + h * 0.55, o.transform.pos[2]]
    d = math.dist(centre, list(cam.pos))
    size = _size_word(h / max(1e-3, 2 * d * tan_v) if d > 0 else 1.0)
    p = story.profile(o.profile_id) if o.profile_id else None
    name = (p.name if p is not None else o.name) or "the figure"
    yaw = math.radians(float(o.transform.rot[0]))
    fx, fz = math.sin(yaw), math.cos(yaw)                                 # its facing
    cx, cz = cam.pos[0] - o.transform.pos[0], cam.pos[2] - o.transform.pos[2]
    n = math.hypot(cx, cz)
    if n < 1e-6:
        return size + angle
    cx, cz = cx / n, cz / n
    a = math.degrees(math.acos(max(-1.0, min(1.0, fx * cx + fz * cz))))   # 0: in front of it
    side = "right" if (fz * cx - fx * cz) < 0 else "left"                 # its right is −X when it faces +Z
    where = ("from the front" if a < 30 else f"three-quarter on {name}'s {side}" if a < 70 else f"from {name}'s {side} side" if a < 110
             else f"three-quarter from behind {name}" if a < 150 else f"from behind {name}")
    return f"{size}, {where}{angle}"


def screenplay(ws: Any, story: Any, pieces: list[Piece]) -> str:
    """Q33 (d): the first shot's look and place once, then each shot's action — "Shot 1: … Cut to shot 2: …"."""
    head = ""
    if pieces:
        try:
            from .shot_prompt import shot_prompt
            sp = shot_prompt(ws, pieces[0].shot_id, pieces[0].version, "performance")
            head = " ".join(_sentence(x.text) for x in sp.parts if x.id in ("look", "place", "cast") and x.text.strip())
        except Exception:                                                 # noqa: BLE001
            head = ""
    n = len(pieces)
    lines = [f"{n} shot{'s' if n != 1 else ''}." + (f" {head}" if head else "")]
    for i, p in enumerate(pieces):
        try:
            frame = framing_of(ws, story, p.shot_id, p.version) if ws is not None else ""
        except Exception:                                                 # noqa: BLE001 — the words stay the author's to edit
            frame = ""
        lines.append(f"{'Shot 1' if i == 0 else f'Cut to shot {i + 1}'}{', ' + frame if frame else ''}: {p.action}")
    return " ".join(lines)


def windows(ws: Any, story: Any, pieces: list[Piece], settings: MultishotSettings, fps: int, step: int) -> list[Window]:
    """KQ6: the pieces in order, split into windows of at most `max_shots` shots and `max_seconds` (a piece never split; one longer than a
    pass is cut to it), each on the model's frame rule."""
    cap = int(settings.max_seconds * fps)
    out: list[list[Piece]] = []
    cur: list[Piece] = []
    for p in pieces:
        if p.problem:
            continue
        if p.frames > cap:
            p = p.model_copy(update={"frames": cap, "inner": [x for x in p.inner if x.frame < cap]})
        if cur and (len(cur) >= settings.max_shots or sum(x.frames for x in cur) + p.frames > cap):
            out.append(cur)
            cur = []
        cur.append(p)
    if cur:
        out.append(cur)
    res: list[Window] = []
    for w in out:
        starts, at = [], 0
        for p in w:
            starts.append(at)
            at += p.frames
        n = snap_frames(at, step)
        res.append(Window(pieces=w, starts=starts, frames=n, seconds=round(n / fps, 2), screenplay=screenplay(ws, story, w)))
    return res


def led(ws: Any, story: Any, w: Window, before: Window, lead: int, step: int, fps: int) -> Window:
    """D256 (E90): a pass after the first, led in by the one before — its pieces after `lead` frames (the previous pass's last ones,
    pinned at frame 0 when it runs), its first piece's first key held at its cut, the words naming the previous pass's last shot first."""
    starts = [lead + at for at in w.starts]
    n = snap_frames(lead + sum(p.frames for p in w.pieces), step)
    words = screenplay(ws, story, [before.pieces[-1], *w.pieces])
    return w.model_copy(update={"starts": starts, "frames": n, "seconds": round(n / fps, 2), "screenplay": words, "lead": lead})


def beats_of(w: Window, settings: MultishotSettings) -> list[dict[str, Any]]:
    """The pass's held pictures: every later piece's first frame at its cut (full strength), and the pieces' other keys at their own
    strength (D252) or else the inner keys' strength, each kept `last_gap` frames before the next cut (D251, E88); a key at no strength
    (the pass's 0 and none of its own) is not held."""
    out: list[dict[str, Any]] = []
    for i, (p, at) in enumerate(zip(w.pieces, w.starts)):
        if (i > 0 or w.lead) and p.start_asset:                             # D256: a led pass's first shot cuts in after the lead
            out.append({"frame": at, "asset_id": p.start_asset, "strength": 1.0})
        limit = p.frames - 1 - settings.last_gap
        for k in p.inner:
            s = k.strength if k.strength is not None else settings.inner_strength
            f = min(k.frame, limit)
            if s >= 0.1 and 0 < f and not any(b["frame"] == at + f for b in out):
                out.append({"frame": at + f, "asset_id": k.asset_id, "strength": round(s, 2)})
    return sorted(out, key=lambda b: b["frame"])


def recipe_of(w: Window, settings: MultishotSettings, spec: Any, words: str | None = None) -> dict[str, Any]:
    """The pass as an image-to-video recipe on the multishot model (the panels' I2V, so its form and its compile are the same)."""
    fps, _ = pass_geometry(spec)
    tiers = getattr(spec.geometry, "tiers", None) or {}
    size = tiers.get(settings.tier) or tiers.get("draft") or list(spec.geometry.size)
    return {"kind": "i2v", "model_id": spec.id, "start_asset": w.pieces[0].start_asset, "prompt_text": words if words is not None else w.screenplay,
            "frames": w.frames, "fps": fps, "width": int(size[0]), "height": int(size[1]), "preset": "draft",
            "beats": beats_of(w, settings), "seeds": [settings.seed]}


def origin_payload(w: Window) -> dict[str, Any]:
    """What the finisher needs to cut the pass back: each piece's shot, version, first frame and length (and the lead to trim, D256)."""
    return {"lead": w.lead, "pieces": [{"shot_id": p.shot_id, "version": p.version, "name": p.name, "start": at, "frames": p.frames, "start_asset": p.start_asset}
                       for p, at in zip(w.pieces, w.starts)]}


SNAP = 4                                          # E88 / KY5's rig: the model's cut lands up to a few frames off the asked one


def real_cuts(frame: Any, total: int, asked: list[int], reach: int = SNAP) -> list[int]:
    """Each asked cut moved to where the picture changes most within `reach` frames of it (the model cuts ≈ 2 frames early, E88; KY5's
    rig: shot A's piece ended on two frames of shot B). `frame(n)` opens frame n; the frames are compared small and grey."""
    import numpy as np
    from PIL import Image

    cache: dict[int, Any] = {}

    def grey(n: int) -> Any:
        if n not in cache:
            with Image.open(frame(n)) as im:
                cache[n] = np.asarray(im.convert("L").resize((96, 54)), dtype=np.float32)
        return cache[n]
    out: list[int] = []
    for c in asked:
        lo, hi = max(1, c - reach), min(total - 1, c + reach)
        if lo > hi:
            out.append(c)
            continue
        out.append(max(range(lo, hi + 1), key=lambda n: float(np.abs(grey(n) - grey(n - 1)).mean())))
    return out


SWING_RATIO, SWING_MAX = 5.0, 16                 # D258: a frame changing past 5× the pass's median is part of a move; a run of up to 16 is a swing


def cut_spans(frame: Any, total: int, asked: list[int], reach: int = SNAP) -> list[tuple[int, int]]:
    """D258: each asked cut as (the earlier piece's end, the later piece's start). The largest change within `reach` of the asked frame is
    the cut (`real_cuts`); the frames around it changing past `SWING_RATIO` × the pass's median change are one move — a single one is a
    hard cut (end == start), a run of up to `SWING_MAX` a swing dropped from both pieces (the earlier ends on its last steady frame, the
    later starts on its first); a longer run is not a swing — the cut stays at the largest change."""
    import numpy as np
    from PIL import Image

    cache: dict[int, Any] = {}

    def grey(n: int) -> Any:
        if n not in cache:
            with Image.open(frame(n)) as im:
                cache[n] = np.asarray(im.convert("L").resize((96, 54)), dtype=np.float32)
        return cache[n]

    def change(n: int) -> float:                                          # the picture's change from frame n − 1 to n
        return float(np.abs(grey(n) - grey(n - 1)).mean())
    step = max(1, total // 120)
    sample = [change(n) for n in range(1, total, step)]
    med = float(np.median(sample)) if sample else 0.0
    out: list[tuple[int, int]] = []
    for c in real_cuts(frame, total, asked, reach):
        thr = SWING_RATIO * med
        if med <= 0 or change(c) <= thr:
            out.append((c, c))
            continue
        lo, hi = c, c
        while lo - 1 >= 1 and change(lo - 1) > thr and hi - lo < SWING_MAX:
            lo -= 1
        while hi + 1 < total and change(hi + 1) > thr and hi - lo < SWING_MAX:
            hi += 1
        if hi - lo + 1 >= SWING_MAX:                                       # not a swing: a long move stays in the shots
            out.append((c, c))
        else:
            out.append((lo, hi))                                          # frames lo … hi − 1 dropped; the earlier ends before lo, the later starts at hi
    return out


def split_pass(q: Any, job: Any, pass_clip_id: str, pass_asset_id: str, payload: dict[str, Any]) -> list[str]:
    """The finished pass cut back into one clip per piece: its frames copied, a clip (master, proxy, asset with the pass and the piece's
    first picture as parents, landed at the shot's home) and a take of its shot, not the one in use (D251). Returns the pieces' clip ids.
    A piece whose shot or version is gone (or final) stays a clip in the Bin."""
    from .bins import land
    from .clips import ClipStore
    from .origin import JobOrigin
    from .story import StoryStore
    clips = ClipStore(q.ws)
    rec = clips.get(pass_clip_id)
    if rec is None:
        raise ValueError(f"the pass {pass_clip_id} is not in the project")
    story = StoryStore(q.ws)
    made: list[str] = []
    pieces = [x for x in payload.get("pieces") or [] if isinstance(x, dict)]
    asked = [int(p.get("start", 0)) for p in pieces]
    lead = int(payload.get("lead") or 0)                                  # D256: the lead-in trimmed at its real cut
    spans = cut_spans(lambda n: clips.frame_path(rec.id, n), rec.frames, asked if lead else asked[1:])   # D258: a swing dropped from both
    starts = ([0] if not lead else []) + [b for _, b in spans]
    ends = [a for a, _ in spans][(1 if lead else 0):] + [min(rec.frames, asked[-1] + int(pieces[-1].get("frames", 0)))] if pieces else []
    for i, p in enumerate(pieces):
        start, end = starts[i], ends[i]
        swing = [spans[i - (0 if lead else 1)][0], spans[i - (0 if lead else 1)][1]] if (i > 0 or lead) else None
        n = max(1, min(end - start, rec.frames - start))
        if start >= rec.frames:
            break
        tmp = q.ws.temp_dir / f"multishot-{job.id}-{i}"
        shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True, exist_ok=True)
        copies = []
        for k in range(n):
            dst = tmp / f"{k:06d}.png"
            shutil.copyfile(clips.frame_path(rec.id, start + k), dst)
            copies.append(dst)
        sid, vid = str(p.get("shot_id") or ""), str(p.get("version") or "")
        piece = clips.create(copies, job_id=job.id, batch_id=job.batch_id, model_id=rec.model_id, preset="multishot", prompt=rec.prompt, seed=rec.seed,
                             fps=rec.fps, start_asset_id=str(p.get("start_asset") or ""), beats=[],
                             params={"multishot": rec.id, "piece": i + 1, "of": len(pieces), "start": start, "asked_start": asked[i], "shot_id": sid,
                                     **({"swing": swing} if swing and swing[0] != swing[1] else {})})
        shutil.rmtree(tmp, ignore_errors=True)
        piece = clips.encode_proxy(piece)
        origin = JobOrigin(suite="story", surface="for_shot", ref=sid, payload={"shot_id": sid, "version": vid, "multishot": rec.id})
        parents = [pass_asset_id] + ([str(p["start_asset"])] if p.get("start_asset") else [])
        asset = q.catalogue.ingest_file(q.ws.path / piece.proxy_path, kind="video", in_place=True, job_id=job.id, batch_id=job.batch_id, suite="story",
                                        model_id=rec.model_id, seed=rec.seed, prompt_text=f"{p.get('name') or sid} — piece {i + 1} of {len(pieces)} of a multishot pass",
                                        params={"clip_id": piece.id, "multishot": rec.id, "piece": i + 1, "of": len(pieces)},
                                        parents=parents, lineage_kind="multishot", frames=piece.frames, w=piece.w, h=piece.h, origin=origin)
        asset = q.catalogue.make_thumbs(asset, clips.frame_path(piece.id, 0))
        piece.asset_id = asset.id
        clips.save(piece)
        q.hub.broadcast("asset.created", asset.model_dump())
        if q.groups is not None:
            try:
                land(q.groups, q.ws, origin, [asset.id])
            except Exception:                                             # noqa: BLE001 — the Bin's place is a convenience
                pass
        try:
            s = story.add_take(sid, vid, "clip", piece.id, use=False)
            q.hub.broadcast("story.changed", {"kind": "shot", "id": s.id, "revision": s.revision})
        except Exception as e:                                            # noqa: BLE001 — never the job's failure: the piece stays in the Bin
            job.log_tail.append(f"piece {i + 1} ({p.get('name') or sid}): not a take — {e}")
        made.append(piece.id)
    return made


def queue_next(q: Any, job: Any, pass_clip_id: str, payload: dict[str, Any]) -> str | None:
    """D256: the chain's next pass, as an extension of the one that landed — its last frame the start picture (a frame-extract asset), its
    last frames the lead-in — with the rest of the chain in its origin. Returns the queued job's id, or None at the chain's end."""
    from .clips import ClipStore
    from .models import registry
    from .origin import JobOrigin
    rest = [x for x in payload.get("next") or [] if isinstance(x, dict)]
    if not rest:
        return None
    nxt, after = rest[0], rest[1:]
    clips = ClipStore(q.ws)
    rec = clips.get(pass_clip_id)
    if rec is None:
        raise ValueError(f"the pass {pass_clip_id} is not in the project")
    spec = registry.get(rec.model_id)
    lead = int(spec.recipes.extend_lead or 0) if spec is not None else 0
    if not lead:
        raise ValueError(f"{rec.model_id} takes no lead-in — the next pass was not queued")
    n = rec.frames - 1
    tmp = q.ws.temp_dir / "extract" / f"{rec.id}_{n:06d}.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    tmp.write_bytes(clips.frame_path(rec.id, n).read_bytes())
    a = q.catalogue.ingest_file(tmp, kind="image", move=True, suite="story", lineage_kind="frame-extract", job_id=job.id, batch_id=job.batch_id,
                                model_id=rec.model_id, seed=rec.seed, prompt_text=rec.prompt, parents=[rec.asset_id] if rec.asset_id else [],
                                params={"clip_id": rec.id, "frame_index": n, "fps": rec.fps, "multishot_lead": True})
    a = q.catalogue.make_thumbs(a)
    q.hub.broadcast("asset.created", a.model_dump())
    recipe = {**nxt["recipe"], "start_asset": a.id, "extend_from": {"clip_id": rec.id, "lead": lead}}
    origin = JobOrigin(suite="story", surface=MULTISHOT_SURFACE, ref=None, payload={**nxt["origin_payload"], "next": after})
    jobs = q.submit(recipe, origin=origin)
    return jobs[0].id if jobs else None

