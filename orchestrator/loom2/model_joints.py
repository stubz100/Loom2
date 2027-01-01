"""S3 (D316, D317, .docs/proto05/20): where the joints of a 3D model are, read from the model itself. loom2 draws it from sides it knows to the last
digit (`tools/model_views.py`), SDPose reads every picture in one go, and a joint is the place in space nearest to what the sides say. One job
reads the body, from all round and the upper half once more, and the hands with it; another, when it is asked for, the hands from close up, around
the wrists as they stand, so they can be read again alone once a wrist was set by hand.

What is kept stands on the body (`body.ModelSkeleton`), in the model's own frame (shares of its height, the floor at 0, the middle at 0), by the
names of loom2's 52 joints (`jointNames.ts`) and of some points that turn nothing: the nose, the eyes, the ears, the toes, the heels, the fingertips."""
from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np

from .body import FINGERS, ModelSkeleton
from .origin import JobOrigin
from .recipes import JointsHow, ModelJoints
from .tools.model_views import Model, View, axes

if TYPE_CHECKING:
    from .engine.graphs import Submission
    from .queue import JobQueue, JobRecord
    from .story import ProfileVersion

SURFACE = "model_joints"                                   # origin.surface of the reading; payload {version, step}
TALL_CM = 175.0                                            # the settings speak in centimetres on somebody this tall
# OpenPose's order, the nose first
BODY = ("nose", "neck_mid", "r_shoulder", "r_elbow", "r_wrist", "l_shoulder", "l_elbow", "l_wrist", "r_hip", "r_knee", "r_ankle", "l_hip", "l_knee", "l_ankle",
        "r_eye", "l_eye", "r_ear", "l_ear")
FEET = ("l_toe", "l_small", "l_heel", "r_toe", "r_small", "r_heel")
HAND = ("palm", *(f"{f}{k}" if k < 4 else f"{f}_tip" for f in FINGERS for k in (1, 2, 3, 4)))
NEEDED = ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")
MIN_SIDES = 3                                              # fewer sides do not say where a point is
EDGE = 0.02                                                # so near a picture's edge the point may lie outside it: a reader puts it inside all the same


def views(how: JointsHow, step: str, aim: dict[str, list[float]] | None) -> list[View]:
    if step == "hands":
        span = how.hand_view_cm / TALL_CM
        return [View(f"hand_{s}_{i:02d}", i * 360 / how.hands, (0, 35, -35)[i % 3], tuple(at), span) for s, at in sorted((aim or {}).items()) for i in range(how.hands)]  # type: ignore[arg-type]
    return [View(f"whole_{i:02d}", i * 360 / how.around, 0, (0, 0.5, 0), 1.12) for i in range(how.around)] + \
           [View(f"upper_{i:02d}", (i + 0.5) * 360 / how.upper, how.upper_from, (0, 0.68, 0), how.upper_shows) for i in range(how.upper)]


Row = tuple[np.ndarray, float, float]                      # a direction, how far along it the point lies, how sure the reader was


def place(rows: list[Row], keep: float) -> tuple[np.ndarray, float, int] | None:
    """The place nearest to what the sides say, how far they are from it and how many of them agree. Each side counts as sure as its reader was; one
    further off than the rest loses its say step by step (`keep`), so a side that took the left for the right pulls nobody along."""
    if len(rows) < 2 * MIN_SIDES:
        return None
    a, b, c = np.array([r[0] for r in rows]), np.array([r[1] for r in rows]), np.array([r[2] for r in rows])
    w, x = c.copy(), np.zeros(3)
    for scale in (0.29, 0.12, 0.06, 2 * keep, keep, keep, keep, keep):
        s = np.sqrt(w)[:, None]
        x = np.linalg.lstsq(a * s, b * s[:, 0], rcond=None)[0]
        off = np.abs(a @ x - b)
        off = np.maximum(off[0::2], off[1::2]).repeat(2)
        w = c * np.clip(1 - (off / (3 * scale)) ** 2, 0, 1) ** 2
        if (w > 0).sum() < 2 * MIN_SIDES:
            return None
    return x, float(np.sqrt((w * (a @ x - b) ** 2).sum() / w.sum())), int((w > c * 0.3).sum() // 2)


def gather(seen: list[View], frames: list[dict], sure: float) -> dict[str, list[Row]]:
    """What every side says of every point it sees."""
    rows: dict[str, list[Row]] = {}
    for v, fr in zip(seen, frames):
        people, w, h = fr.get("people") or [], fr.get("canvas_width") or 1, fr.get("canvas_height") or 1
        if not people:
            continue
        who = max(people, key=lambda q: sum((q.get("pose_keypoints_2d") or [])[2::3]))
        r, u, _ = axes(v.yaw, v.pitch)
        at = np.array(v.at)

        def say(names: tuple[str, ...], key: str, before: str = "") -> None:
            k = np.array(who.get(key) or [], float).reshape(-1, 3)  # noqa: B023
            for n, (x, y, c) in zip(names, k):
                if c > sure and EDGE < x / w < 1 - EDGE and EDGE < y / h < 1 - EDGE:  # noqa: B023
                    rows.setdefault(before + n, []).extend([(r, (x / w - 0.5) * v.span + at @ r, c), (u, (0.5 - y / h) * v.span + at @ u, c)])  # noqa: B023
        if not v.name.startswith("hand"):
            say(BODY, "pose_keypoints_2d")
        if v.name.startswith("whole"):
            say(FEET, "foot_keypoints_2d")
        for s, key in (("r", "hand_left_keypoints_2d"), ("l", "hand_right_keypoints_2d")):       # the engine's node calls the right hand left (skeleton.ts handSide)
            if v.name.startswith("upper") or v.name.startswith(f"hand_{s}"):
                say(HAND, key, f"{s}_")
    return rows


Found = dict[str, tuple[np.ndarray, float, int]]


def found(rows: dict[str, list[Row]], how: JointsHow) -> Found:
    hand = {f"{s}_{n}" for s in "rl" for n in HAND}
    out = {j: place(q, (how.hand_cm if j in hand else how.body_cm) / TALL_CM) for j, q in rows.items()}
    return {j: p for j, p in out.items() if p is not None}


def aims(got: Found) -> dict[str, list[float]]:
    """Where each hand's close pictures look: the middle of the hand as the far pictures saw it, or a little past the wrist, the way the forearm goes."""
    out = {}
    for s in "rl":
        mid = [got[f"{s}_{n}"][0] for n in HAND if f"{s}_{n}" in got]
        if len(mid) >= 8:
            out[s] = np.mean(mid, 0)
        elif f"{s}_wrist" in got and f"{s}_elbow" in got:
            w, e = got[f"{s}_wrist"][0], got[f"{s}_elbow"][0]
            out[s] = w + (w - e) / max(1e-6, float(np.linalg.norm(w - e))) * 0.045
    return {s: [round(float(x), 5) for x in p] for s, p in out.items()}


def whole_body(got: Found) -> tuple[dict[str, np.ndarray], list[str]]:
    """The body's joints out of what was read, and which of them no side saw well enough: an arm or a leg of which one joint is missing takes the other
    side's, mirrored. The joints no reader knows (the back, the collars, the balls of the feet, the head's own) stand where a body has them between
    those that were read, in loom2's own proportions (builders.ts)."""
    p = {j: v[0] for j, v in got.items()}
    lost = []
    have = [s for s in "rl" if all(f"{s}_{j}" in p for j in ("shoulder", "hip"))]
    if "nose" not in p or not have:
        raise ValueError("no person was found in the 3D model: this reading knows a human's shape. Set the joints by hand, or begin from the picture")
    mid_x = np.mean([p[k][0] for k in ("r_hip", "l_hip")]) if "r_hip" in p and "l_hip" in p else 0.0
    for s, o in (("r", "l"), ("l", "r")):
        for j in (*NEEDED, "toe", "small", "heel"):
            if f"{s}_{j}" in p:
                continue
            if f"{o}_{j}" not in p:
                if j in NEEDED:
                    raise ValueError(f"neither {j} was seen from enough sides: set the joints by hand, or begin from the picture")
                continue
            p[f"{s}_{j}"] = p[f"{o}_{j}"] * np.array([-1, 1, 1]) + np.array([2 * mid_x, 0, 0])
            lost.append(f"{s}_{j}")
    root, mid = (p["r_hip"] + p["l_hip"]) / 2, (p["r_shoulder"] + p["l_shoulder"]) / 2
    neck = mid + (mid - root) * (0.04 / 0.46)
    ears = [p[k] for k in ("r_ear", "l_ear") if k in p]
    size = float(np.linalg.norm(ears[0] - ears[1])) / 0.19 if len(ears) == 2 else 0.6                    # 1: the head of loom2's own figure, in metres at 1.75 m
    size = min(1.2, max(0.35, size))
    head = np.mean(ears, 0) - np.array([0, 0.04 * size, 0]) if len(ears) == 2 else p["nose"] - np.array([0, 0.02, 0.11]) * size
    if head[1] < neck[1] + 0.005:
        head = np.array([head[0], neck[1] + 0.005, head[2]])
    spine = root + (neck - root) * 0.12
    p |= {"root": root, "spine": spine, "waist": spine + (neck - spine) / 3, "chest": spine + (neck - spine) * 2 / 3, "neck": neck, "head": head}
    p.pop("neck_mid", None)
    for s in "rl":
        p[f"{s}_collar"] = mid + (p[f"{s}_shoulder"] - mid) * 0.15
        toe = [p[k] for k in (f"{s}_toe", f"{s}_small") if k in p]
        ankle = p[f"{s}_ankle"]
        if toe and f"{s}_heel" in p:
            tip, heel = np.mean(toe, 0), p[f"{s}_heel"]
            ball = heel + (tip - heel) * 0.72
            p[f"{s}_ball"] = np.array([ball[0], min(tip[1], ankle[1] * 0.6), ball[2]])
        else:                                                                     # a long robe: the feet as loom2's own figure has them
            p[f"{s}_ball"] = np.array([ankle[0], ankle[1] * 0.35, ankle[2] + 0.075])
            p.setdefault(f"{s}_toe", np.array([ankle[0], ankle[1] * 0.3, ankle[2] + 0.11]))
            p.setdefault(f"{s}_small", np.array([ankle[0] + (-0.02 if s == "r" else 0.02), ankle[1] * 0.3, ankle[2] + 0.095]))
            p.setdefault(f"{s}_heel", np.array([ankle[0], ankle[1] * 0.3, ankle[2] - 0.035]))
            lost.append(f"{s}_ball")
    for s in "rl":                                                               # a hand counts when all of it was found
        if not all(f"{s}_{n}" in p for n in HAND if n != "palm"):
            for n in HAND:
                p.pop(f"{s}_{n}", None)
            lost.append(f"{s}_hand")
        p.pop(f"{s}_palm", None)
    return p, lost


def kept(now: ModelSkeleton | None, of: str, joints: dict[str, np.ndarray], over_hand: bool, only: set[str] | None = None) -> ModelSkeleton:
    """What was read, put with what a hand has set: that stays unless the reading may go over it. `only`: a reading of these joints alone (the hands')."""
    new = {j: [round(float(x), 5) for x in p] for j, p in joints.items()}
    old, by_hand = (now.joints, list(now.by_hand)) if now is not None else ({}, [])
    if only is not None:
        new = {**old, **{j: p for j, p in new.items() if j in only}}
    stays = [j for j in by_hand if j in old and (not over_hand or (only is not None and j not in only))]
    new |= {j: old[j] for j in stays}
    nose = now.nose_y if now is not None and now.of == of else None             # the figure's size hangs on it: the same model, the same size
    return ModelSkeleton(of=of, how="model", joints=new, by_hand=sorted(stays), nose_y=nose or new["nose"][1])


def landed(q: "JobQueue", job: "JobRecord", recipe: ModelJoints, frames: list[dict], sub: "Submission") -> dict[str, Any] | None:
    """The reading kept with the member's version. Returns the next job's recipe (the hands), or None."""
    from .story import StoryStore
    seen = views(recipe, recipe.step, recipe.aim)
    if len(frames) != len(seen):
        raise ValueError(f"the engine read {len(frames)} of {len(seen)} pictures")
    got = found(gather(seen, frames, recipe.sure), recipe)
    only, nxt = None, None
    if recipe.step == "hands":
        sides = [s for s in sorted(recipe.aim or {}) if all(f"{s}_{n}" in got for n in HAND if n != "palm")]
        missed = [s for s in sorted(recipe.aim or {}) if s not in sides]
        only = {f"{s}_{n}" for s in sides for n in HAND if n != "palm"}
        joints, lost = {j: got[j][0] for j in only}, [f"{s}_hand" for s in missed]
        if not only:
            raise ValueError("no hand was found in the close pictures: let them show more, or set the fingers by hand")
    else:
        joints, lost = whole_body(got)
        aim = aims(got) if recipe.near_hands else {}
        if aim:
            nxt = {**recipe.model_dump(), "step": "hands", "aim": aim}
    off = {j: round(v[1] * TALL_CM, 2) for j, v in got.items() if j in joints}
    n = {j: v[2] for j, v in got.items() if j in joints}
    job.result["joints"] = {"step": recipe.step, "found": len(joints), "lost": lost, "off_cm": off, "sides": n}
    job.log_tail.append(f"{len(joints)} joints and points, the sides {np.median(list(off.values()) or [0]):.1f} cm from them in the middle"
                        + (f"; not seen well enough: {', '.join(lost)}" if lost else ""))
    if job.origin and job.origin.surface == SURFACE and job.origin.ref:
        p = StoryStore(q.ws).set_model_joints(job.origin.ref, str((job.origin.payload or {}).get("version") or ""), recipe.asset_id, joints, only,
                                              {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"), "off_cm": off, "sides": n, "lost": lost}, over_hand=recipe.over_hand)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
    return nxt


def prepare(model: Model, recipe: ModelJoints, folder: Path, check: Any) -> list[Path]:
    """The pictures the reader gets, on the processor."""
    from .tools.model_views import draw_all
    todo = views(recipe, recipe.step, recipe.aim)
    if not todo:
        raise ValueError("nothing to read: every number of sides is 0")
    return draw_all(model, todo, folder, recipe.px, recipe.lift, check)


def origin(pid: str, vid: str) -> JobOrigin:
    return JobOrigin(suite="story", surface=SURFACE, ref=pid, payload={"version": vid})


def recipe_for(v: "ProfileVersion", step: str = "body") -> dict[str, Any]:
    """The reading of a version's own 3D model with the settings kept on it. The hands alone are looked for where its joints stand now."""
    if not v.shell_asset_id:
        raise ValueError("there is no 3D model yet: the joints are read from it")
    how = JointsHow.model_validate(v.skeleton_how.model_dump(exclude={"after_model"})) if v.skeleton_how else JointsHow()
    now, aim = v.body.skeleton if v.body else None, None
    if step == "hands":
        if now is None:
            raise ValueError("the hands are read after the body: read the whole model first")
        at = {j: (np.array(x), 0.0, 0) for j, x in now.joints.items()}
        aim = aims(at)
    return {**how.model_dump(), "kind": "model_joints", "asset_id": v.shell_asset_id, "step": step, "aim": aim}
