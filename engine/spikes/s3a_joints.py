"""S3a (.docs/proto05/20 §3): the joints of a model read from many sides. The model is drawn from known sides without the card, SDPose reads each picture,
and a joint is the place in space nearest to what the sides say.

    orchestrator/.venv/Scripts/python.exe engine/spikes/s3a_joints.py draw          the pictures (six processes, no card)
    … read          SDPose on each, on loom2's own engine (the card, one job at a time)
    … place         the joints, how far the sides agree, and against the known places
    … score         against the marks
    … sheet         the joints drawn over the model
"""
from __future__ import annotations

import io
import json
import struct
import sys
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
W, OUT = REPO / "engine/spikes/out/wrist", REPO / "engine/spikes/out/s3a"
ASSETS = REPO / "engine/spikes/out/w5/proj/assets"
WHO = {"walter": "ast_00823ec8", "char01": "ast_84a34581"}
FITS = [json.loads(x) for x in (W / "fits.json").read_text().splitlines()]
PX = 1024
BODY = ["nose", "neck", "r_shoulder", "r_elbow", "r_wrist", "l_shoulder", "l_elbow", "l_wrist", "r_hip", "r_knee", "r_ankle", "l_hip", "l_knee", "l_ankle", "r_eye", "l_eye", "r_ear", "l_ear"]
FEET = ["l_toe", "l_small", "l_heel", "r_toe", "r_small", "r_heel"]


def glb(aid: str) -> Path:
    return next(ASSETS.rglob(f"{aid}*.glb"))


def texture(aid: str) -> np.ndarray:
    b = glb(aid).read_bytes(); n = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + n]); raw = b[28 + n:]
    t = j["materials"][0]["pbrMetallicRoughness"]["baseColorTexture"]["index"]; im = j["images"][j["textures"][t]["source"]]; v = j["bufferViews"][im["bufferView"]]
    return np.asarray(Image.open(io.BytesIO(raw[v.get("byteOffset", 0):v.get("byteOffset", 0) + v["byteLength"]])).convert("RGB"))


def axes(yaw: float, pitch: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Right, up and towards the viewer, for a side (0: from the front, 90: from the figure's left)."""
    y, p = np.radians(yaw), np.radians(pitch); f = np.array([np.sin(y) * np.cos(p), np.sin(p), np.cos(y) * np.cos(p)]); r = np.array([np.cos(y), 0, -np.sin(y)])
    return r, np.cross(f, r), f


def views(who: str) -> dict[str, dict]:
    P = np.fromfile(W / f"{who}_before.bin", np.float32).reshape(-1, 3); top = float(P[:, 1].max()); out = {}
    for i in range(16):
        out[f"whole_{i:02d}"] = {"yaw": i * 22.5, "pitch": 0, "at": [0, top / 2, .03], "span": top * 1.12}
        out[f"upper_{i:02d}"] = {"yaw": i * 22.5 + 11.25, "pitch": 12, "at": [0, top * .68, .03], "span": top * .78}
    for f in FITS:
        if f["who"] == who:
            at = (np.array(f["wrist"]) + np.array(f["way"]) * .03).tolist()
            for i in range(12):
                out[f"hand_{f['side']}_{i:02d}"] = {"yaw": i * 30, "pitch": [0, 35, -35][i % 3], "at": at, "span": .62, "side": f["side"]}
    return out


def bary(k: int) -> np.ndarray:
    b = np.array([(i / k, j / k) for i in range(k + 1) for j in range(k + 1 - i)], np.float32)
    return np.c_[1 - b.sum(1), b]


def draw(args: tuple[str, str, dict]) -> str:
    who, name, v = args
    P, uv, T = np.fromfile(W / f"{who}_before.bin", np.float32).reshape(-1, 3), np.fromfile(W / f"{who}_before_uv.bin", np.float32).reshape(-1, 2), texture(WHO[who])
    r, u, f = axes(v["yaw"], v["pitch"]); at, span = np.array(v["at"]), v["span"]
    tri, tu = P.reshape(-1, 3, 3), uv.reshape(-1, 3, 2); c = tri.mean(1) - at; near = (abs(c @ r) < span * .55) & (abs(c @ u) < span * .55); tri, tu = tri[near], tu[near]
    nrm = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]); nrm /= np.linalg.norm(nrm, axis=1, keepdims=True) + 1e-9; shade = .5 + .5 * abs(nrm @ f)
    BARY = bary(44 if name.startswith("hand") else 24); depth, im, H, Wd = np.full(PX * PX, -1e9, np.float32), np.full((PX * PX, 3), 190, np.uint8), *T.shape[:2]
    for part in np.array_split(np.arange(len(tri)), max(1, len(tri) * len(BARY) // 2_500_000)):                  # a dot for each bit of surface, the nearest one seen
        pts = np.einsum("kb,tbc->tkc", BARY, tri[part]).reshape(-1, 3) - at; q = np.einsum("kb,tbc->tkc", BARY, tu[part]).reshape(-1, 2); sh = np.repeat(shade[part], len(BARY))
        x, y, z = ((pts @ r) / span + .5) * PX, (.5 - (pts @ u) / span) * PX, (pts @ f).astype(np.float32); ok = (x >= 0) & (x < PX) & (y >= 0) & (y < PX)
        at_ = y[ok].astype(int) * PX + x[ok].astype(int); z, q, sh = z[ok], q[ok], sh[ok]; o = np.argsort(z, kind="stable"); at_, z, q, sh = at_[o], z[o], q[o], sh[o]
        win = np.zeros(PX * PX, np.int64) - 1; win[at_] = np.arange(len(at_)); cell = np.flatnonzero(win >= 0); k = win[cell]; better = z[k] > depth[cell]; cell, k = cell[better], k[better]
        depth[cell] = z[k]; im[cell] = np.clip(255 * (T[(q[k, 1] * H).astype(int) % H, (q[k, 0] * Wd).astype(int) % Wd] / 255) ** .62 * sh[k, None] + 26 * sh[k, None] ** 3, 0, 255)   # the darks lifted: a black coat shows its folds
    p = OUT / who / f"{name}.png"; p.parent.mkdir(parents=True, exist_ok=True); Image.fromarray(im.reshape(PX, PX, 3)).save(p)
    return str(p)


def read() -> None:
    sys.path[:0] = [str(REPO / "engine/spikes"), str(REPO / "orchestrator"), str(REPO / "scripts")]
    import s0c_openpose as s0c
    from loom2.engine.follow import gpu_fault
    e, p, log = s0c.engine(); print(time.strftime("%H:%M:%S"), "engine", p.pid, flush=True)
    try:
        for who in WHO:
            t0, got = time.time(), {}
            for name in views(who):
                got[name] = s0c.sdpose(e, OUT / who / f"{name}.png")
                if gpu_fault(log.read_text(encoding="utf-8", errors="replace")) or p.poll() is not None:
                    raise SystemExit(f"THE CARD FAULTED: see {log}")
            (OUT / f"{who}.json").write_text(json.dumps(got), encoding="utf-8")
            print(time.strftime("%H:%M:%S"), who, len(got), "pictures", round(time.time() - t0, 1), "s; somebody found in", sum(bool(x) for x in got.values()), flush=True)
    finally:
        p.terminate(); p.wait(30); print(time.strftime("%H:%M:%S"), "engine stopped", flush=True)


def place(rows: list[tuple[np.ndarray, np.ndarray, float]], keep: float = .03) -> tuple[np.ndarray | None, float, int]:
    """The place in space nearest to what the sides say: each row is a direction, what it measures, and how sure. Sides far from the rest lose their say."""
    if len(rows) < 6:
        return None, 9.0, 0
    A, b, c = np.array([r[0] for r in rows]), np.array([r[1] for r in rows], float), np.array([r[2] for r in rows]); w = c.copy(); x = np.zeros(3)
    for scale in (.5, .2, .1, .06, keep, keep, keep, keep):
        s = np.sqrt(w)[:, None]; x = np.linalg.lstsq(A * s, b * s[:, 0], rcond=None)[0]; off = np.abs(A @ x - b); off = np.maximum(off[0::2], off[1::2]).repeat(2); w = c * np.clip(1 - (off / (3 * scale)) ** 2, 0, None) ** 2
        if (w > 0).sum() < 6:
            return None, 9.0, 0
    return x, float(np.sqrt((w * (A @ x - b) ** 2).sum() / w.sum())), int((w > c * .3).sum() // 2)


def joints(who: str, which: slice = slice(None)) -> dict[str, tuple]:
    got, vs, rows = json.loads((OUT / f"{who}.json").read_text()), views(who), {}
    for kind in ("whole", "upper", "hand_r", "hand_l"):
        for name in sorted(n for n in vs if n.startswith(kind))[which]:
            if not got[name]:
                continue
            v = vs[name]; r, u, _ = axes(v["yaw"], v["pitch"]); at = np.array(v["at"])

            def say(j: str, x: float, y: float, c: float) -> None:
                if c > .3:
                    rows.setdefault(j, []).extend([(r, (x / PX - .5) * v["span"] + at @ r, c), (u, (.5 - y / PX) * v["span"] + at @ u, c)])
            who_ = max(got[name], key=lambda q: sum(q["pose_keypoints_2d"][2::3]))
            k = np.array(who_["pose_keypoints_2d"], float).reshape(-1, 3)
            if kind in ("whole", "upper"):
                [say(j, *q) for j, q in zip(BODY, k)]
                if kind == "whole" and who_.get("foot_keypoints_2d"):
                    [say(j, *q) for j, q in zip(FEET, np.array(who_["foot_keypoints_2d"], float).reshape(-1, 3))]
            for side, key in (("r", "hand_left_keypoints_2d"), ("l", "hand_right_keypoints_2d")):       # the engine's node names them the other way round (skeleton.ts handSide): 103 of 103 readings
                if kind in ("upper", f"hand_{side}") and who_.get(key):
                    [say(f"{side}_hand{i}", *q) for i, q in enumerate(np.array(who_[key], float).reshape(-1, 3))]
    return {j: place(q, .012 if "hand" in j else .03) for j, q in rows.items()}


def report() -> None:
    for who in WHO:
        al, even, odd = joints(who), joints(who, slice(0, None, 2)), joints(who, slice(1, None, 2))
        print(f"## {who}: joint, place, how far the sides are from it (cm), how many sides, half against half (cm)")
        for j in BODY + FEET:
            if j in al and al[j][0] is not None:
                x, r, n = al[j]; d = np.linalg.norm(even[j][0] - odd[j][0]) * 100 if even.get(j, (None,))[0] is not None and odd.get(j, (None,))[0] is not None else float("nan")
                print(f"{j:12} {np.round(x, 3)}  {r * 100:4.1f}  {n:3d}  {d:4.1f}")
        for s in "rl":
            hs = [al.get(f"{s}_hand{i}", (None, 9, 0)) for i in range(21)]
            print(f"{s} hand: found {sum(h[0] is not None for h in hs)} of 21, sides off by {np.median([h[1] for h in hs if h[0] is not None] or [9]) * 100:.1f} cm")
        (OUT / f"{who}_joints.json").write_text(json.dumps({j: v[0].tolist() for j, v in al.items() if v[0] is not None}, indent=0))


def score() -> None:
    """Against the marks of 20 §3: the joints put by eye (eye.json, written before the results were seen), the tips found from the hand's shape, and today's places."""
    sys.path[:0] = [str(REPO / "engine/spikes/out/fingers"), str(W)]
    import os
    os.chdir(REPO)
    from bend import bones
    from find import weld
    eye, today = json.loads((OUT / "eye.json").read_text()), {w: json.loads((W / f"{w}_bind.json").read_text()) for w in WHO}
    good, all_, tips, near_ = 0, 0, [], 0
    for who in WHO:
        at = {k: np.array(x) for k, x in json.loads((OUT / f"{who}_joints.json").read_text()).items()}
        for j, e in eye[who].items():
            d = np.linalg.norm(at[j] - np.array(e)) * 100 if j in at else 99; all_ += 1; good += d <= 3; near_ += 3 < d <= 5
            old = {"r_wrist": ("wrists", 0), "l_wrist": ("wrists", 1), "r_elbow": ("elbows", 0), "l_elbow": ("elbows", 1)}.get(j)
            t = "" if not old else f"   today's {np.linalg.norm(np.array(today[who][old[0]][old[1]]) - np.array(e)) * 100:4.1f}"
            print(f"{who:7} {j:11} {d:4.1f} cm  ({', '.join(f'{x * 100:+.1f}' for x in (at[j] - np.array(e)))}){t}" if j in at else f"{who} {j} not found")
        V, F = weld(np.fromfile(W / f"{who}_before.bin", np.float32).reshape(-1, 3))
        for f in FITS:
            if f["who"] == who:
                shape = [b["tip"] for b in bones(V, F, f)[0]]
                d = [np.linalg.norm(at[f"{f['side']}_hand{n}"] - t) * 100 if f"{f['side']}_hand{n}" in at else 99 for n, t in zip((4, 8, 12, 16, 20), shape)]; tips += d
                print(f"{who} {f['side']} fingertips, thumb first: {[round(float(x), 1) for x in d]} cm")
    print(f"joints within 3 cm: {good} of {all_} (and {near_} within 5); fingertips within 1.5 cm: {sum(x <= 1.5 for x in tips)} of {len(tips)}, in the middle {np.median(tips):.1f}")


LINES = [("neck", "r_shoulder"), ("r_shoulder", "r_elbow"), ("r_elbow", "r_wrist"), ("neck", "l_shoulder"), ("l_shoulder", "l_elbow"), ("l_elbow", "l_wrist"), ("neck", "r_hip"), ("r_hip", "r_knee"), ("r_knee", "r_ankle"),
         ("neck", "l_hip"), ("l_hip", "l_knee"), ("l_knee", "l_ankle"), ("neck", "nose"), ("l_ankle", "l_toe"), ("l_ankle", "l_heel"), ("r_ankle", "r_toe"), ("r_ankle", "r_heel")]
FINGERS = [(0, 1, 2, 3, 4), (0, 5, 6, 7, 8), (0, 9, 10, 11, 12), (0, 13, 14, 15, 16), (0, 17, 18, 19, 20)]


def sheet() -> None:
    """The joints worked out, drawn over the model from sides of the trial."""
    rows = []
    for who in WHO:
        vs, at = views(who), {k: np.array(x) for k, x in json.loads((OUT / f"{who}_joints.json").read_text()).items()}
        for names in (["whole_00", "whole_02", "whole_04", "whole_08"], ["hand_r_00", "hand_r_04", "hand_l_00", "hand_l_08"]):
            cells = []
            for n in names:
                v = vs[n]; r, u, _ = axes(v["yaw"], v["pitch"]); im = Image.open(OUT / who / f"{n}.png").convert("RGB"); d = ImageDraw.Draw(im)
                flat = lambda x: (((x - np.array(v["at"])) @ r / v["span"] + .5) * PX, (.5 - (x - np.array(v["at"])) @ u / v["span"]) * PX)  # noqa: B023, E731
                for a, b in LINES:
                    if a in at and b in at:
                        d.line([flat(at[a]), flat(at[b])], fill=(255, 60, 60), width=5)
                for s, c in (("r", (0, 120, 255)), ("l", (0, 170, 60))):
                    for f in FINGERS:
                        q = [flat(at[f"{s}_hand{i}"]) for i in f if f"{s}_hand{i}" in at]
                        if len(q) > 1:
                            d.line(q, fill=c, width=4 if "hand" in n else 2)
                        [d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=c, width=2) for x, y in (q if "hand" in n else [])]
                cells.append(im.resize((560, 560), Image.LANCZOS))
            row = Image.new("RGB", (560 * 4 + 12, 564), (30, 30, 30)); [row.paste(c, (i * 564, 0)) for i, c in enumerate(cells)]; rows.append(row)
    out = Image.new("RGB", (rows[0].width, 564 * len(rows)), (30, 30, 30)); [out.paste(r, (0, 564 * i)) for i, r in enumerate(rows)]
    out.save(OUT / "sheet.jpg", quality=88); print(out.size)


if __name__ == "__main__":
    what = sys.argv[1]
    if what == "draw":
        todo = [(who, n, v) for who in WHO for n, v in views(who).items()]; t = time.time()
        with ProcessPoolExecutor(6) as ex:
            n = len(list(ex.map(draw, todo)))
        print(n, "pictures", round(time.time() - t), "s")
    else:
        {"read": read, "place": report, "score": score, "sheet": sheet}[what]()
