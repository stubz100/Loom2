"""S3b (.docs/proto05/20 §6): how a side of a 3D model has to be framed for SDPose. The trial S3a cut each picture to a box round the person, loom2's own
reading gave the whole picture, and the hips came out 5 to 8 cm apart. The reader stretches whatever it gets to 3:4. Judged on figures whose joints are
known: loom2's own two rigged mannequins (CC0), their arms let down from the T to 45 degrees, as a standing picture has them (both changed before the first
run: a third file held the first figure once more, and arms straight out made every picture as wide as it is high).

    orchestrator/.venv/Scripts/python.exe engine/spikes/s3b_frame.py run      the pictures, then SDPose on loom2's engine (the card, one job at a time)
    … score

Ways: `square` the picture as loom2 gives it, 1:1; `three_four` drawn 3:4, so that nothing is stretched; `box` 1:1 cut to the person's own box (the trial's way,
the box known from the model instead of looked for); `box_34` cut to a 3:4 picture round the person, so near as it goes and nothing stretched.
Rule, written before the run: the way with the smallest mean distance from the known shoulders, elbows, wrists, hips, knees and ankles of all figures is
loom2's; within 0.3 cm of each other the one that needs the least is taken, in the order written here."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "engine/spikes"), str(REPO / "orchestrator"), str(REPO / "scripts")]
OUT = REPO / "engine/spikes/out/s3b"
MOTION = Path("F:/loom2-models/motion")
WAYS = ("square", "three_four", "box", "box_34")
BONES = {"shoulder": "upperarm", "elbow": "lowerarm", "wrist": "hand", "hip": "thigh", "knee": "calf", "ankle": "foot"}

from loom2.model_joints import found, gather, views  # noqa: E402
from loom2.recipes import JointsHow  # noqa: E402
from loom2.relief import glb_read  # noqa: E402
from loom2.tools.model_views import Model, View, axes, draw  # noqa: E402

HOW = JointsHow()


def figures() -> dict[str, tuple[Model, dict[str, np.ndarray]]]:
    out = {}
    for f in sorted(MOTION.rglob("*.glb")):
        d, b = glb_read(f)
        if not d.get("skins") or not d.get("meshes"):
            continue

        def raw(i: int, n: int, t: str) -> np.ndarray:
            a = d["accessors"][i]; v = d["bufferViews"][a["bufferView"]]; o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
            return np.frombuffer(b, t, a["count"] * n, o).reshape(-1, n)
        if f.stem.startswith("UAL2"):
            continue                                                                                        # the same figure again
        tris, held = [], []
        for m in d["meshes"]:
            for p in m["primitives"]:
                pos = raw(p["attributes"]["POSITION"], 3, "<f4").astype(float); it = {5123: "<u2", 5125: "<u4"}[d["accessors"][p["indices"]]["componentType"]]
                ix = raw(p["indices"], 1, it)[:, 0].astype(int).reshape(-1, 3); tris.append(pos[ix]); ja, wa = (d["accessors"][p["attributes"][k]] for k in ("JOINTS_0", "WEIGHTS_0"))
                jt = raw(p["attributes"]["JOINTS_0"], 4, {5121: "u1", 5123: "<u2"}[ja["componentType"]]); wt = raw(p["attributes"]["WEIGHTS_0"], 4, {5126: "<f4", 5121: "u1", 5123: "<u2"}[wa["componentType"]]).astype(float)
                held.append((jt[ix], wt[ix] / wt[ix].sum(-1, keepdims=True)))
        tri = np.concatenate(tris); s = d["skins"][0]; inv = raw(s["inverseBindMatrices"], 16, "<f4").reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
        at = {d["nodes"][j].get("name"): np.linalg.inv(m)[:3, 3] for j, m in zip(s["joints"], inv)}
        key = lambda side, bone: next((k for k in at if k and k.lower() in (f"{bone}_{side}", f"{bone}.{side}", f"def-{bone}.{side}", f"def-{bone.replace('thigh', 'thigh').replace('calf', 'shin').replace('upperarm', 'upper_arm').replace('lowerarm', 'forearm')}.{side}")), None)
        J = {f"{side}_{j}": at[k] for side in "rl" for j, bone in BONES.items() if (k := key(side, bone))}
        if len(J) != 12:
            print("left out", f.name, list(at)[:8]); continue
        lo, hi = tri.reshape(-1, 3).min(0), tri.reshape(-1, 3).max(0)
        if (up := int(np.argmax(hi - lo))) != 1 and hi[2] - lo[2] > hi[1] - lo[1]:                      # z up in the file
            turn = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float); tri, J = tri @ turn.T, {k: turn @ x for k, x in J.items()}; lo, hi = tri.reshape(-1, 3).min(0), tri.reshape(-1, 3).max(0)
        h, mid = hi[1] - lo[1], np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
        J = {k: (x - mid) / h for k, x in J.items()}; tri = (tri - mid) / h
        if J["l_shoulder"][0] < 0:                                                                        # it looks the other way
            turn = np.diag([-1.0, 1, -1]); tri, J = tri @ turn, {k: x @ turn for k, x in J.items()}
        print(f.stem, "box", (tri.reshape(-1, 3).max(0) - tri.reshape(-1, 3).min(0)).round(2), "hip", J["r_hip"].round(3), "wrist", J["r_wrist"].round(3))
        # the arms let down from the T to where a standing picture has them (45 degrees), each about its shoulder
        below = lambda k: {k} | {x for c in d["nodes"][k].get("children", []) for x in below(c)}
        names = {n.get("name"): i for i, n in enumerate(d["nodes"])}; jt, wt = np.concatenate([x[0] for x in held]), np.concatenate([x[1] for x in held])
        for side, sign in (("r", 1), ("l", -1)):
            arm = below(names[next(k for k in at if np.allclose(at[k], at[key(side, "upperarm")]))]); mine = np.array([j in arm for j in s["joints"]]); w = (wt * mine[jt]).sum(-1)[..., None]
            a = np.radians(45) * sign; R = np.array([[np.cos(a), -np.sin(a), 0], [np.sin(a), np.cos(a), 0], [0, 0, 1]]); o = J[f"{side}_shoulder"]
            tri = tri * (1 - w) + ((tri - o) @ R.T + o) * w; J |= {k: R @ (J[k] - o) + o for k in (f"{side}_elbow", f"{side}_wrist")}
        print("   arms down: wrist", J["r_wrist"].round(3), J["l_wrist"].round(3))
        out[f.stem] = (Model(tri, None, None, float(h)), J)
    return out


def frame(m: Model, v: View, way: str) -> tuple[np.ndarray, list[float]]:
    """The picture, and what of the view it shows: middle right and up (shares of the height), width, height."""
    r, u, _ = axes(v.yaw, v.pitch); c = np.array(v.at); P = m.tri.reshape(-1, 3); x, y = P @ r, P @ u
    if way in ("square", "three_four"):
        w, h, mx, my = v.span * (0.75 if way == "three_four" else 1), v.span, c @ r, c @ u
    else:
        inside = (abs(x - c @ r) < v.span / 2) & (abs(y - c @ u) < v.span / 2); x, y = x[inside], y[inside]
        mx, my, w, h = (x.min() + x.max()) / 2, (y.min() + y.max()) / 2, 1.02 * np.ptp(x), 1.02 * np.ptp(y)
        if way == "box_34":
            h = max(h, w / 0.75); w = h * 0.75
    big = max(w, h); at = c + r * (mx - c @ r) + u * (my - c @ u)
    im = draw(m, View(v.name, v.yaw, v.pitch, tuple(at), big), 1024, HOW.lift)
    cut = [round(512 * (1 - w / big)), round(512 * (1 - h / big)), round(512 * (1 + w / big)), round(512 * (1 + h / big))]
    return im[cut[1]:cut[3], cut[0]:cut[2]], [float(mx), float(my), float((cut[2] - cut[0]) / 1024 * big), float((cut[3] - cut[1]) / 1024 * big)]


def graph(name: str) -> dict:
    return {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sdpose_wholebody_fp16.safetensors"}}, "3": {"class_type": "LoadImage", "inputs": {"image": name}},
            "5": {"class_type": "SDPoseKeypointExtractor", "inputs": {"model": ["1", 0], "vae": ["1", 2], "image": ["3", 0], "batch_size": 1}}, "6": {"class_type": "PreviewAny", "inputs": {"source": ["5", 0]}}}


def people() -> dict[str, Model]:
    from loom2.tools.model_views import read
    return {n: read(next((REPO / "engine/spikes/out/w5/proj/assets").rglob(f"{a}*.glb"))) for n, a in (("walter", "ast_00823ec8"), ("char01", "ast_84a34581"))}


def run() -> None:
    import s0c_openpose as s0c
    from concurrent.futures import ThreadPoolExecutor
    from loom2.engine.follow import gpu_fault
    todo = []
    for name, m in {**{k: v[0] for k, v in figures().items()}, **people()}.items():
        for v in views(HOW, "body", None):
            todo += [(name, m, v, way) for way in WAYS]
    t0 = time.time()

    def one(a: tuple) -> tuple[str, list[float]]:
        name, m, v, way = a; im, shows = frame(m, v, way); p = OUT / name / way / f"{v.name}.png"; p.parent.mkdir(parents=True, exist_ok=True); Image.fromarray(im).save(p, compress_level=1)
        return f"{name}/{way}/{v.name}", shows
    with ThreadPoolExecutor(6) as ex:
        shows = dict(ex.map(one, todo))
    print(len(todo), "pictures", round(time.time() - t0), "s", flush=True)
    e, p, log = s0c.engine(); got = {}
    try:
        for k in shows:
            h, _, _ = e.run(graph(e.upload(OUT / f"{k}.png"))); got[k] = json.loads(h["outputs"]["6"]["text"][0])[0]
            if gpu_fault(log.read_text(encoding="utf-8", errors="replace")) or p.poll() is not None:
                raise SystemExit(f"THE CARD FAULTED: see {log}")
    finally:
        p.terminate(); p.wait(30)
    (OUT / "read.json").write_text(json.dumps({"shows": shows, "got": got}), encoding="utf-8"); print("done", round(time.time() - t0), "s")


def placed(d: dict, name: str, way: str) -> dict[str, np.ndarray]:
    """loom2's own putting together: every picture's points are told as the plain view would have them."""
    seen, fr = views(HOW, "body", None), []
    for v in seen:
        f = json.loads(json.dumps(d["got"][f"{name}/{way}/{v.name}"])); mx, my, w, h = d["shows"][f"{name}/{way}/{v.name}"]; r, u, _ = axes(v.yaw, v.pitch); at = np.array(v.at); W, H = f["canvas_width"], f["canvas_height"]
        for q in f["people"]:
            for key in [k for k in q if k.endswith("_2d")]:
                a = np.array(q[key] or [], float).reshape(-1, 3)
                a[:, 0] = ((mx + (a[:, 0] / W - .5) * w - at @ r) / v.span + .5) * 1000; a[:, 1] = (.5 - (my + (.5 - a[:, 1] / H) * h - at @ u) / v.span) * 1000; q[key] = a.ravel().tolist()
        fr.append({**f, "canvas_width": 1000, "canvas_height": 1000})
    return {j: x[0] for j, x in found(gather(seen, fr, HOW.sure), HOW).items()}


def score() -> None:
    d = json.loads((OUT / "read.json").read_text()); figs = figures(); total = {w: [] for w in WAYS}
    for name, (_, J) in figs.items():
        print(f"## {name}: cm (somebody 1.75 m tall) from where the joint is; in brackets up")
        for way in WAYS:
            at = placed(d, name, way); off = {j: (at[j] - x) * 175 if j in at else np.full(3, 99.) for j, x in J.items()}; n = {j: float(np.linalg.norm(x)) for j, x in off.items()}; total[way] += list(n.values())
            print(f"  {way:11} mean {np.mean(list(n.values())):.2f}  " + "  ".join(f"{j} {np.mean([n[f'{s}_{j}'] for s in 'rl']):.1f} ({np.mean([off[f'{s}_{j}'][1] for s in 'rl']):+.1f})" for j in BONES))
    print("## all:", {w: round(float(np.mean(x)), 2) for w, x in total.items()})
    for name in ("walter", "char01"):
        print(f"## {name}: how high, in shares"); [print(f"  {way:11}", {j: round(float(np.mean([placed(d, name, way)[f'{s}_{j}'][1] for s in 'rl'])), 3) for j in BONES}) for way in WAYS]


if __name__ == "__main__":
    {"run": run, "score": score, "figures": figures}[sys.argv[1]]()
