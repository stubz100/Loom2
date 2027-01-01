"""S0 (c) · openpose into three models (D315; .docs/proto05/18-the-movement-trials.md holds the marks, written before the first run).

One person: E11's five movements through Wan 2.2 Fun Control (LTX-2.3 and Wan Animate have their numbers on the same five from E11 and E19).
Two people: two movements put together out of the free library (Quaternius, CC0), drawn with body, hands and feet by the engine's own drawing code,
each through Fun Control, Wan Animate and LTX-2.3 with its IC-LoRA. A third pair of films, one person talking and one working with the hands, is
made by Fun Control for trial (b): what every joint does in them is known.
Each clip begins with a picture Qwen-Image-2.1 made held to the first image of the drawing, taken only when SDPose finds the people there.

    orchestrator/.venv/Scripts/python.exe engine/spikes/s0c_openpose.py guides | run [names …] | sheet
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import threading
import time
from fractions import Fraction
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "engine" / "spikes"), str(REPO / "orchestrator"), str(REPO / "scripts")]
import e11_video as e11  # noqa: E402
import e19_animate as e19  # noqa: E402
import e25_hands as e25  # noqa: E402
import e68c_control as e68c  # noqa: E402
import t6_qwen21 as qwen  # noqa: E402
from e10_stage import sdpose_graph  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "s0" / "c"
RESULTS, STATE = OUT / "results.json", OUT / "state"
E11 = REPO / "engine" / "spikes" / "out" / "e11"
SEED = 20270101
WAN, LTX = (832, 480, 16, 81), (1024, 576, 24, 121)                             # width, height, images a second, images
PAIR = "a young woman with short dark hair in a bright red coat and an older bald man with a grey beard in a blue work jacket and dark trousers"
STUDIO = "a plain light grey photo studio with an even floor, soft light, the camera stands still, everybody is seen from head to foot"
# who: the movement, its speed, from when, which way turned (0 to the camera, 90 to the picture's right), from and to where (x, z in metres)
SCENES = {
    "talk2": {"who": [("Idle_Talking_Loop", 1.0, 0.0, 50, (-0.75, 0.0), (-0.75, 0.0)), ("Interact", 0.45, 0.0, -50, (0.75, 0.0), (0.75, 0.0))],
              "words": f"Two people in {STUDIO}: on the left {PAIR.split(' and an ')[0]}, on the right an {PAIR.split(' and an ')[1]}. She talks to him with her hands, he reaches out with his hand"},
    "cross2": {"who": [("Walk_Loop", 0.65, 0.0, 90, (-1.55, 0.4), (1.55, 0.4)), ("Walk_Loop", 0.65, 0.6, -90, (1.55, -0.4), (-1.55, -0.4))],
               "words": f"Two people in {STUDIO}: {PAIR}. She walks from left to right, he walks from right to left behind her, they pass each other"},
    "talk": {"who": [("Idle_Talking_Loop", 1.0, 0.0, 0, (0, 0), (0, 0))], "words": f"A young woman with short dark hair in a bright red coat in {STUDIO}. She talks and gestures with both hands"},
    # for trial (b), which needs somebody running whose joints are known (asked for by name)
    "jog": {"who": [("Jog_Fwd_Loop", 0.8, 0.0, 55, (0, 0), (0, 0))], "words": f"A young woman with short dark hair in a grey tracksuit in {STUDIO}. She runs on the spot, sideways to the camera"},
    # the third round (.docs/proto05/18 (c)): E11's three movements that its cloaks hid, in clothes that show the limbs, seen from three quarters
    "plain_walk": {"who": [("Walk_Loop", 0.65, 0.0, 25, (-0.5, -1.0), (0.3, 0.6))], "ltx": True,
                   "words": f"A young woman with short dark hair in a grey tracksuit and white shoes in {STUDIO}. She walks towards the camera"},
    "plain_jog": {"who": [("Jog_Fwd_Loop", 0.8, 0.0, -10, (0, 0), (0, 0))], "ltx": True,
                  "words": f"A young woman with short dark hair in a grey tracksuit and white shoes in {STUDIO}. She runs on the spot, turned a little to the right"},
    "plain_crouch": {"who": [("Crouch_Fwd_Loop", 0.6, 0.0, 35, (-0.5, 0), (0.5, 0))], "ltx": True,
                     "words": f"A young woman with short dark hair in a grey tracksuit and white shoes in {STUDIO}. She creeps forward in a deep crouch, turned a little to the right"},
    "interact": {"who": [("Interact", 0.45, 0.0, 20, (0, 0), (0, 0))], "words": f"A young woman with short dark hair in a bright red coat in {STUDIO}. She reaches out and works something with her hands"},
}
BONES = [(1, 2), (2, 3), (3, 4), (1, 5), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10), (1, 11), (11, 12), (12, 13), (1, 0)]
CAM = {"y": 0.9, "d": 6.0, "tall": 0.74}                                        # the height of 1.8 m in the picture


def points(rig: e25.Rig, scene: dict, t: float, share: float, cache: dict) -> list[np.ndarray]:
    """Everybody's 134 points in metres at second t: x to the right, y up, z to the camera."""
    out = []
    for name, speed, since, yaw, a, b in scene["who"]:
        if name not in cache:
            dur = max(float(e25.accessor(rig.j, rig.data, s["input"]).max()) for x in rig.j["animations"] if x["name"] == name for s in x["samplers"])
            _, rest = rig.pose(name, 0.0); head = rest[rig.by_name["DEF-head"]]
            _, _, right = e25.wholebody(rig, name, 0.0, head)
            cache[name] = (dur, head, np.pi - np.arctan2(right[2], right[0]))
        dur, head, face = cache[name]
        at = (since + t * speed) % dur if name.endswith("_Loop") else min(since + t * speed, dur)
        kp, _, _ = e25.wholebody(rig, name, at, head)
        r = face + np.radians(yaw); c, s = np.cos(r), np.sin(r)
        kp = kp @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]).T
        kp[:, 0] += a[0] + (b[0] - a[0]) * share; kp[:, 2] += a[1] + (b[1] - a[1]) * share
        out.append(kp)
    return out


def flat(kp: np.ndarray, w: int, h: int) -> np.ndarray:
    f = CAM["tall"] * h * CAM["d"] / 1.8; z = CAM["d"] - kp[:, 2]
    return np.stack([w / 2 + f * kp[:, 0] / z, h / 2 - f * (kp[:, 1] - CAM["y"]) / z], axis=1)


def seen(people: list[np.ndarray], flats: list[np.ndarray], h: int) -> list[list[int]]:
    """A joint behind somebody nearer to the camera is not seen: within 9 cm of one of their bones in the picture."""
    out = []
    for i, (kp, xy) in enumerate(zip(people, flats)):
        row = []
        for j in range(18):
            hid = False
            for k, (o, oxy) in enumerate(zip(people, flats)):
                if k == i or o[1, 2] <= kp[1, 2] + 0.1:
                    continue
                for a, b in BONES:
                    p, q = oxy[a], oxy[b]; d = q - p; s = np.clip(np.dot(xy[j] - p, d) / max(1e-6, np.dot(d, d)), 0, 1)
                    hid |= bool(np.linalg.norm(p + s * d - xy[j]) < (0.16 if (a, b) in ((1, 8), (1, 11)) else 0.09) * CAM["tall"] * h / 1.8)
            row.append(0 if hid else 1)
        out.append(row)
    return out


def guides(only: list[str] | None = None) -> None:
    rig = e25.Rig(e25.GLB)
    for name, scene in SCENES.items():
        if only and name not in only:
            continue
        cache: dict = {}
        for tag, (w, h, fps, n) in {"wan": WAN, "ltx": LTX, "first": (1280, 720, 1, 1)}.items():
            if tag == "ltx" and len(scene["who"]) == 1 and not scene.get("ltx"):
                continue
            d = OUT / "guides" / f"{name}_{tag}"; d.mkdir(parents=True, exist_ok=True); truth = []
            for i in range(n):
                people = points(rig, scene, i / fps, i / max(1, n - 1), cache); flats = [flat(p, w, h) for p in people]
                canvas = np.zeros((h, w, 3), np.uint8); sc = np.ones(134); sc[24:92] = 0
                for xy in sorted(range(len(people)), key=lambda k: people[k][1, 2]):        # the nearer one is drawn over the other
                    canvas = np.asarray(e25.KD.draw_wholebody_keypoints(canvas, flats[xy].copy(), sc, draw_face=False, draw_hands=True, draw_feet=True))
                Image.fromarray(canvas).save(d / f"{i:04d}.png")
                truth.append({"flat": [f.round(1).tolist() for f in flats], "seen": seen(people, flats, h), "metres": [p.round(4).tolist() for p in people]})
            (OUT / "guides" / f"{name}_{tag}.json").write_text(json.dumps({"w": w, "h": h, "fps": fps, "frames": truth}), encoding="utf-8")
            if n > 1:
                film(sorted(d.glob("*.png")), OUT / "guides" / f"{name}_{tag}.mp4", fps)
        print(name, "drawn", flush=True)


def film(pics: list[Path], path: Path, fps: int) -> None:
    ims = [Image.open(p).convert("RGB") for p in pics]
    with av.open(str(path), "w") as out:
        s = out.add_stream("libx264", rate=fps); s.width, s.height, s.pix_fmt, s.time_base = ims[0].width, ims[0].height, "yuv420p", Fraction(1, fps); s.options = {"crf": "10"}
        for im in ims:
            for p in s.encode(av.VideoFrame.from_image(im)):
                out.mux(p)
        for p in s.encode():
            out.mux(p)


def jobs() -> dict[str, dict]:
    """In the order they run: a model is loaded once."""
    j: dict[str, dict] = {}
    for s in SCENES:
        j[f"first_{s}"] = {"model": "qwen", "scene": s}
    for s in sorted(p.name for p in E11.iterdir() if (p / "keypoints.json").is_file()):
        j[f"fun_{s}"] = {"model": "fun", "e11": s}
    for s in SCENES:
        j[f"fun_{s}"] = {"model": "fun", "scene": s}
    for m in ("animate", "ltx"):
        for s in ("talk2", "cross2", "plain_walk", "plain_jog", "plain_crouch"):
            j[f"{m}_{s}"] = {"model": m, "scene": s}
    # a second round, asked for by name: three of E11's first pictures show something else than the drawing does (a crouching girl beside the
    # wooden figure, a third runner, a walker a third taller), and a model keeps to both. Here the first picture is made held to the drawing
    for s in ("crouch_crane", "run_track", "walk_dolly"):
        j[f"clean_{s}"] = {"model": "qwen", "e11": s}
        for m in ("fun", "ltx"):
            j[f"clean_{m}_{s}"] = {"model": m, "e11": s, "first": f"clean_{s}"}
    return j


def kept() -> dict:
    return json.loads(RESULTS.read_text(encoding="utf-8")) if RESULTS.exists() else {}


def graph(job: dict, e, name: str, seed: int) -> tuple[dict, str]:
    if job["model"] == "qwen" and "e11" in job:
        d = E11 / job["e11"]; up = OUT / "guides" / f"e11_{job['e11']}_first.png"; e68c.cover(Image.open(d / "pose" / "0000.png").convert("RGB"), 832, 480).resize((1280, 736)).save(up)
        return qwen.graph(json.loads((d / "keypoints.json").read_text(encoding="utf-8"))["prompt"] + ". A photograph", e.upload, size=(1280, 736), seed=seed, steps=8, loras=[(qwen.FAST, 1.0)], control={"image": up, "strength": 0.9}), "out"
    if job["model"] == "ltx" and "e11" in job:
        d = E11 / job["e11"]; start = OUT / "first" / f"{job['first']}_ltx.png"; e68c.cover(Image.open(OUT / "made" / job["first"] / "0000.png").convert("RGB"), 1024, 576).save(start)
        return e11.ltx_graph(json.loads((d / "keypoints.json").read_text(encoding="utf-8"))["prompt"], e.upload(start), e.upload(d / "pose.mp4"))
    if job["model"] == "qwen":
        s = job["scene"]
        pose = OUT / "guides" / f"{s}_first" / "0000.png"; up = OUT / "guides" / f"{s}_first.png"; Image.open(pose).resize((1280, 704)).save(up)
        return qwen.graph(SCENES[s]["words"] + ". A photograph", e.upload, size=(1280, 704), seed=seed, steps=8, loras=[(qwen.FAST, 1.0)], control={"image": up, "strength": 0.9}), "out"
    if "e11" in job:
        d = E11 / job["e11"]; kp = json.loads((d / "keypoints.json").read_text(encoding="utf-8")); pics = sorted((d / "pose").glob("*.png"))
        guide = OUT / "guides" / f"e11_{job['e11']}.mp4"
        if not guide.exists():                                                  # E11's drawing is 24 a second; Fun Control's own pace is 16
            tmp = OUT / "guides" / f"e11_{job['e11']}"; tmp.mkdir(parents=True, exist_ok=True)
            for i in range(WAN[3]):
                e68c.cover(Image.open(pics[min(len(pics) - 1, round(i * 24 / 16))]).convert("RGB"), 832, 480).save(tmp / f"{i:04d}.png")
            film(sorted(tmp.glob("*.png")), guide, 16)
        start = OUT / "first" / f"{job.get('first', 'e11')}_{job['e11']}.png"; start.parent.mkdir(parents=True, exist_ok=True)
        e68c.cover(Image.open(OUT / "made" / job["first"] / "0000.png" if "first" in job else d / "start.png").convert("RGB"), 832, 480).save(start)
        return e68c.fun_graph(e.upload(start), e.upload(guide), 832, 480, kp["prompt"], f"s0c/{name}")
    s = job["scene"]; w, h, _, _ = LTX if job["model"] == "ltx" else WAN
    start = OUT / "first" / f"{s}_{w}.png"; e68c.cover(Image.open(OUT / "made" / f"first_{s}" / "0000.png").convert("RGB"), w, h).save(start)
    guide = OUT / "guides" / f"{s}_{'ltx' if job['model'] == 'ltx' else 'wan'}.mp4"
    if job["model"] == "fun":
        return e68c.fun_graph(e.upload(start), e.upload(guide), w, h, SCENES[s]["words"], f"s0c/{name}")
    if job["model"] == "animate":
        g, out = e19.animate_graph(e.upload(start), e.upload(guide), seed, f"s0c/{name}"); g["5"]["inputs"]["text"] = SCENES[s]["words"]
        return g, out
    return e11.ltx_graph(SCENES[s]["words"], e.upload(start), e.upload(guide))


def sdpose(e, path: Path) -> list[dict]:
    h, _, _ = e.run(sdpose_graph(e.upload(path)))
    return json.loads(h["outputs"]["6"]["text"][0])[0]["people"]


def near(truth: list, seen_: list, people: list[dict]) -> list[dict]:
    """For each known person the found one whose joints lie nearest, no one twice: how many seen joints within a tenth of the figure's size (PCK@0.1)."""
    from itertools import permutations
    pred = [np.array(p["pose_keypoints_2d"], float).reshape(-1, 3) for p in people]
    want = []
    for t, v in zip(truth, seen_):
        g = np.array(t, float)[:18]; want.append((g, np.array(v, bool), 0.1 * max(np.ptp(g[:, 0]), np.ptp(g[:, 1]))))

    def far(w, p) -> float:
        g, v, _ = w; ok = v & (p[:, 2] >= 0.3)
        return float(np.linalg.norm(p[ok, :2] - g[ok], axis=1).mean()) if ok.any() else 1e4
    best = min(permutations(list(range(len(pred))) + [None] * len(want), len(want)), key=lambda c: sum(1e4 if k is None else far(w, pred[k]) for w, k in zip(want, c))) if want else ()
    out = []
    for (g, v, thr), k in zip(want, best):
        hit = 0 if k is None else int(((np.linalg.norm(pred[k][:, :2] - g, axis=1) <= thr) & (pred[k][:, 2] >= 0.3) & v).sum())
        out.append({"hit": hit, "of": int(v.sum()), "who": k})
    return out


def truth_of(job: dict) -> dict:
    if "scene" in job:
        tag = {"qwen": "first", "ltx": "ltx"}.get(job["model"], "wan")
        return json.loads((OUT / "guides" / f"{job['scene']}_{tag}.json").read_text(encoding="utf-8"))
    kp = json.loads((E11 / job["e11"] / "keypoints.json").read_text(encoding="utf-8")); sw, sh = kp.get("size") or (1024, 576); s = max(832 / sw, 480 / sh)
    if job["model"] == "ltx":
        return {"w": sw, "h": sh, "fps": 24, "frames": [{"flat": [[[x, y] for x, y, _ in f] for f in figs], "seen": [[1 if v > 0 else 0 for _, _, v in f] for f in figs]} for figs in kp["frames"]]}
    frames = []
    for i in range(WAN[3]):
        figs = kp["frames"][min(len(kp["frames"]) - 1, round(i * 24 / 16))]
        frames.append({"flat": [[[x * s - (sw * s - 832) / 2, y * s - (sh * s - 480) / 2] for x, y, _ in f] for f in figs], "seen": [[1 if v > 0 else 0 for _, _, v in f] for f in figs]})
    return {"w": 832, "h": 480, "fps": 16, "frames": frames}


def measure(e, name: str, job: dict) -> dict:
    """SDPose on every 8th image (12th at 24 a second): PCK for each person, how many were found, the colour of each one's chest, and the hands."""
    t = truth_of(job); pics = sorted((OUT / "made" / name).glob("*.png")); each = 1 if len(pics) == 1 else (12 if t["fps"] == 24 else 8)
    n = len(t["frames"][0]["flat"]); hit, of = [0] * n, [0] * n; count, chest, hands, shape = [], [[] for _ in range(n)], [0, 0], [0, 0]; low = [1.0] * n
    for i in range(0, min(len(pics), len(t["frames"])), each):
        f = t["frames"][i]; im = Image.open(pics[i]).convert("RGB"); k = (t["w"] / im.width, t["h"] / im.height)
        people = sdpose(e, pics[i])
        for p in people:
            for key in ("pose_keypoints_2d", "hand_right_keypoints_2d", "hand_left_keypoints_2d"):
                if p.get(key):
                    a = np.array(p[key], float).reshape(-1, 3); a[:, 0] *= k[0]; a[:, 1] *= k[1]; p[key] = a.ravel().tolist()
        sure = [p for p in people if sum(c >= 0.3 for c in p["pose_keypoints_2d"][2::3]) >= 6]
        count.append(len(sure))
        for w, r in enumerate(near(f["flat"], f["seen"], people)):
            hit[w] += r["hit"]; of[w] += r["of"]
            if r["of"]:
                low[w] = min(low[w], r["hit"] / r["of"])
            g = np.array(f["flat"][w])[:18]; mid = (g[1] + (g[8] + g[11]) / 2) / 2
            if f["seen"][w][1] and f["seen"][w][8]:
                x, y = mid[0] / k[0], mid[1] / k[1]; box = im.crop((int(x - 6), int(y - 6), int(x + 6), int(y + 6))); chest[w].append([int(c) for c in np.asarray(box).reshape(-1, 3).mean(0)] if box.width else None)
            if job.get("scene") in ("talk", "interact", "talk2") and r["who"] is not None:
                for lo, field in ((92, "hand_left_keypoints_2d"), (113, "hand_right_keypoints_2d")):       # the clay draws the right hand at 92; the engine's node calls the right hand left
                    want, got = np.array(f["flat"][w][lo:lo + 21], float), people[r["who"]].get(field)
                    a, b = e25.hand_pck(want, got); hands[0] += a; hands[1] += b
                    if got:                                                      # the same with both hands laid on one wrist: the hand's own shape, wherever the arm holds it
                        q = np.array(got, float).reshape(-1, 3); q[:, :2] += want[0] - q[0, :2]; a, b = e25.hand_pck(want, q.ravel().tolist())
                    else:
                        a = 0
                    shape[0] += a; shape[1] += b
    return {"pck": [round(a / b, 3) if b else None for a, b in zip(hit, of)], "worst": [round(x, 2) for x in low], "found": count, "chest": chest, "hands": round(hands[0] / hands[1], 3) if hands[1] else None, "hand_shape": round(shape[0] / shape[1], 3) if shape[1] else None}


def engine():
    from e12_angles import Engine
    from m1_acceptance import port_busy
    if any(port_busy(p) for p in (8188, 8766, 8799)):
        raise SystemExit("the engine or loom2 is running: one GPU job at a time (rule 10)")
    ask = [sys.executable, "-m", "loom2.engine.supervisor", "--argv", "--state", str(STATE)]
    launch = json.loads(subprocess.run(ask, capture_output=True, text=True, cwd=REPO, check=True).stdout.strip().splitlines()[-1])
    log = OUT / f"engine_{time.strftime('%H%M')}.log"
    with log.open("w", encoding="utf-8") as f:
        p = subprocess.Popen(launch["argv"], cwd=launch["cwd"], env={**os.environ, **launch["env"]}, stdout=f, stderr=subprocess.STDOUT)
    e = Engine(f"127.0.0.1:{launch['port']}")
    for _ in range(240):
        try:
            if e.http.get("/system_stats").status_code == 200:
                return e, p, log
        except Exception:
            pass
        if p.poll() is not None:
            break
        time.sleep(1)
    p.terminate()
    raise SystemExit(f"the engine did not start: see {log}")


def run(which: list[str]) -> None:
    from loom2.engine.follow import gpu_fault
    all_, done = jobs(), kept(); todo = [k for k in all_ if (not which or k in which) and k not in done]
    e, p, log = engine(); low = {"free": 1e18, "total": 0.0}
    print(f"{time.strftime('%H:%M:%S')} engine {p.pid}: {len(todo)} to make", flush=True)

    def watch() -> None:
        while p.poll() is None:
            try:
                d = e.http.get("/system_stats").json()["devices"][0]; low["free"], low["total"] = min(low["free"], d["vram_free"]), d["vram_total"]
            except Exception:
                pass
            time.sleep(1)
    threading.Thread(target=watch, daemon=True).start()

    def safe(what: str) -> None:
        if gpu_fault(log.read_text(encoding="utf-8", errors="replace")) or p.poll() is not None:
            raise SystemExit(f"{what}: THE CARD FAULTED, stopped here: see {log}")
    try:
        for k in todo:
            job = all_[k]
            for turn in range(3 if job["model"] == "qwen" else 1):                # a first picture that missed the drawing is made again, on another seed
                low["free"] = 1e18
                g, node = graph(job, e, k, SEED + turn); h, _, secs = e.run(g, timeout=1800); safe(k)
                err = next((m[1] for m in h["status"].get("messages", []) if m[0] == "execution_error"), None)
                if err:
                    raise SystemExit(f"{k}: {err.get('node_type')}: {err.get('exception_message', '').strip()[:500]}")
                gb = round((low["total"] - low["free"]) / 1e9, 1); d = OUT / "made" / k; d.mkdir(parents=True, exist_ok=True)
                for i, o in enumerate(h["outputs"][node]["images"]):
                    r = e.http.get("/view", params={"filename": o["filename"], "subfolder": o.get("subfolder", ""), "type": o.get("type", "output")})
                    Image.open(io.BytesIO(r.content)).convert("RGB").save(d / f"{i:04d}.png")
                m = measure(e, k, job); safe(k)
                if min(x or 0 for x in m["pck"]) >= 0.85:
                    break
            done[k] = {"s": round(secs, 1), "gb": gb, "seed": SEED + turn, **m, "at": time.strftime("%Y-%m-%d %H:%M")}
            RESULTS.write_text(json.dumps(done, indent=1), encoding="utf-8")
            if job["model"] != "qwen":
                film(sorted((OUT / "made" / k).glob("*.png")), OUT / f"{k}.mp4", 24 if job["model"] == "ltx" else 16)
            print(f"  {time.strftime('%H:%M:%S')} {k:18} {secs:6.1f} s  {gb} GB  joints {m['pck']} (worst image {m['worst']})  found {m['found']}  hands {m['hands']} (own shape {m['hand_shape']})", flush=True)
    finally:
        p.terminate(); p.wait(30)
        print(f"{time.strftime('%H:%M:%S')} engine stopped", flush=True)


def hands() -> None:
    """The hands of the films that show them, measured once more: until 2027-01-01 15:04 each was held against the other hand."""
    from loom2.engine.follow import gpu_fault
    all_, done = jobs(), kept(); e, p, log = engine()
    try:
        for k in [k for k in done if all_[k].get("scene") in ("talk", "interact", "talk2")]:
            m = measure(e, k, all_[k])
            if gpu_fault(log.read_text(encoding="utf-8", errors="replace")) or p.poll() is not None:
                raise SystemExit(f"{k}: THE CARD FAULTED, stopped here: see {log}")
            print(f"  {time.strftime('%H:%M:%S')} {k:18} joints {m['pck']} (then {done[k]['pck']})  hands {m['hands']} (then {done[k]['hands']})  own shape {m['hand_shape']} (then {done[k].get('hand_shape')})", flush=True)
            done[k] |= {"hands_other": done[k].get("hands_other", done[k]["hands"]), "hands": m["hands"], "hand_shape": m["hand_shape"]}
            RESULTS.write_text(json.dumps(done, indent=1), encoding="utf-8")
    finally:
        p.terminate(); p.wait(30); print(f"{time.strftime('%H:%M:%S')} engine stopped", flush=True)


def sheet() -> None:
    done = kept(); all_ = jobs()
    for group, names in {"plain": [k for k in done if "plain" in k and all_[k]["model"] != "qwen"], "one": [k for k in done if "e11" in all_[k] and all_[k]["model"] != "qwen"], "two": [k for k in done if all_[k].get("scene", "").endswith("2") and all_[k]["model"] != "qwen"], "hands": [k for k in done if k in ("fun_talk", "fun_interact")]}.items():
        if not names:
            continue
        W, H = 300, 173; S = Image.new("RGB", (7 * (W + 6) + 6, len(names) * (2 * H + 30) + 6), "#1c1c1c"); d = ImageDraw.Draw(S)
        for r, k in enumerate(names):
            job, x = all_[k], done[k]; made = sorted((OUT / "made" / k).glob("*.png"))
            g = sorted((OUT / "guides" / (f"e11_{job['e11']}" if "e11" in job else f"{job['scene']}_{'ltx' if job['model'] == 'ltx' else 'wan'}")).glob("*.png")); y = 6 + r * (2 * H + 30)
            d.text((8, y), f"{k} · {x['s']} s · {x['gb']} GB · joints {x['pck']} · found {x['found']} · hands {x['hands']}", fill="#eee")
            for c, i in enumerate(np.linspace(0, min(len(made), len(g)) - 1, 7).round().astype(int)):
                S.paste(Image.open(g[i]).convert("RGB").resize((W, H)), (6 + c * (W + 6), y + 16)); S.paste(Image.open(made[i]).convert("RGB").resize((W, H)), (6 + c * (W + 6), y + 18 + H))
        S.save(OUT / f"sheet_{group}.jpg", quality=86); print(OUT / f"sheet_{group}.jpg")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    {"guides": lambda: guides(sys.argv[2:]), "run": lambda: run(sys.argv[2:]), "hands": hands, "sheet": sheet}[sys.argv[1]]()
