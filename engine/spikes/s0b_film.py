"""S0 · trial (b): a film read as a movement with SAM 3D Body (proto05 step S0, D315; marks: .docs/proto05/18).

SAM 3 finds everybody in each picture, SAM 3D Body reads them, the core's own BuildPoseFile writes the joints as a movement: once as read, once after the
core's own smoothing (its usual values). Who is who from one picture to the next is worked out here (`followed`). No custom node. The films are trial (c)'s, where the joints are known from the drawing they were
made to; the fingertips were marked by eye on cut-outs before the reader saw them (out/s0/b/tips.json).

  orchestrator/.venv/Scripts/python.exe engine/spikes/s0b_film.py run [names …]      (starts its own engine, stops it again)
  orchestrator/.venv/Scripts/python.exe engine/spikes/s0b_film.py pictures           (T1's twelve pictures once more, for trial (a)'s four pairs)
  orchestrator/.venv/Scripts/python.exe engine/spikes/s0b_film.py score | sheet
"""
from __future__ import annotations

import json
import math
import struct
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "engine" / "spikes"), str(REPO / "orchestrator"), str(REPO / "scripts")]
S0 = REPO / "engine" / "spikes" / "out" / "s0"
C, OUT = S0 / "c", S0 / "b"
FILMS = {"talk": ("fun_talk", "talk"), "interact": ("fun_interact", "interact"), "jog": ("fun_plain_jog", "plain_jog"), "two": ("fun_talk2", "talk2"), "cross": ("fun_cross2", "cross2"),
         "walk": ("fun_plain_walk", "plain_walk"), "crouch": ("fun_plain_crouch", "plain_crouch")}
PAIRS = ("two", "cross")
JOINTS = ["Nose", "Neck", "RShoulder", "RElbow", "RWrist", "LShoulder", "LElbow", "LWrist", "RHip", "RKnee", "RAnkle", "LHip", "LKnee", "LAnkle"]   # in the drawing's order
TIPS = {"T": 4, "I": 8, "M": 12, "R": 16, "L": 20}
W, H, FPS = 832, 480, 16
TALL = 0.74 * H                                                                 # a figure of 1.8 m in the picture


def graph(film: str, key: str) -> dict:
    def node(cls: str, **i): return {"class_type": cls, "inputs": i}
    fov = math.degrees(2 * math.atan(H / (2 * math.hypot(W, H))))
    look = {"format": "glb", "format.bone_smooth_window": 1, "format.mesh_style": "openpose", "format.mesh_style.marker_radius_m": 0.01, "format.mesh_style.stick_radius_m": 0.008,
            "format.mesh_style.include_hands": True, "format.mesh_style.hand_marker_radius_m": 0.005, "format.mesh_style.hand_stick_radius_m": 0.003,
            "format.mesh_style.face_style": "disabled", "format.mesh_style.face_marker_radius_m": 0.0}
    build = {"fps": float(FPS), "camera_translation": "absolute", "track_index": -1, **look}
    return {
        "1": node("CheckpointLoaderSimple", ckpt_name="sam3.pt"), "2": node("CLIPTextEncode", text="person:4", clip=["1", 1]),
        "3": node("LoadVideo", file=film), "4": node("GetVideoComponents", video=["3", 0]),
        # everybody found in every picture by itself, as loom2's reader of pictures does: the engine's own following (SAM3_VideoTrack) wants SAM 3.1's file
        "5": node("SAM3_Detect", model=["1", 0], image=["4", 0], conditioning=["2", 0], threshold=0.5, refine_iterations=0, individual_masks=True),
        "6": node("SAM3DBody_Loader", model_file="sam_3d_body_dinov3_bf16.safetensors"),
        "7": node("SAM3DBody_Predict", sam3d_body_model=["6", 0], image=["4", 0], bboxes=["5", 1], run_hand_refinement=True, fov=fov, batch_size=8),
        "8": node("SAM3DBody_Smooth", mhr_pose_data=["7", 0], strength=1.0, method="savgol", window=7, rotation_threshold_degrees=30.0),
        "9": node("BuildPoseFile", pose_data=["7", 0], **build), "10": node("SaveGLB", mesh=["9", 0], filename_prefix=f"s0b/{key}_raw"),
        "11": node("BuildPoseFile", pose_data=["8", 0], **build), "12": node("SaveGLB", mesh=["11", 0], filename_prefix=f"s0b/{key}_smooth"),
    }


def people_of(glb: Path, pictures: int) -> list[dict[str, np.ndarray]]:
    """Everybody's joints, [pictures, 3] each, in camera space: metres, x right, y down, z away. A picture somebody was not found in is not a number."""
    raw = glb.read_bytes()
    n = struct.unpack("<I", raw[12:16])[0]
    doc, data = json.loads(raw[20:20 + n]), raw[20 + n + 8:]

    def read(i: int) -> np.ndarray:
        a = doc["accessors"][i]; v = doc["bufferViews"][a["bufferView"]]; k = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        at = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        return np.frombuffer(data, "<f4", a["count"] * k, at).reshape(a["count"], k)
    keyed = {}
    for an in doc.get("animations", []):
        for ch in an["channels"]:
            if ch["target"]["path"] == "translation":
                s = an["samplers"][ch["sampler"]]
                keyed[ch["target"]["node"]] = (np.rint(read(s["input"])[:, 0] * FPS).astype(int), read(s["output"]))

    def along(i: int) -> np.ndarray:
        out = np.full((pictures, 3), np.nan)
        if i in keyed:
            t, v = keyed[i]; ok = t < pictures; out[t[ok]] = v[ok]
        else:
            out[:] = doc["nodes"][i].get("translation", [0, 0, 0])
        return out
    people = []

    def walk(i: int, at: np.ndarray, into: dict) -> None:
        here = at + along(i); name = doc["nodes"][i].get("name", "")
        if "openpose_" in name and "limb" not in name.lower():
            into[name.split("openpose_", 1)[1]] = here * np.array([1, -1, -1])
        for c in doc["nodes"][i].get("children", []):
            walk(c, here, into)
    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        into: dict = {}
        walk(root, np.zeros((pictures, 3)), into)
        if into:
            people.append(into)
    return people


def followed(people: list[dict[str, np.ndarray]], pictures: int) -> list[dict[str, np.ndarray]]:
    """The same people told apart through the film. The reader lists whoever it finds in a picture by how sure it is, so the first of one picture may be the
    second of the next. Somebody goes on where they would be by now, at the speed of their last pictures; in the first picture from left to right."""
    from itertools import permutations
    at = [(p["RHip"] + p["LHip"] + p["Neck"]) / 3 for p in people]
    n = max(sum(not np.isnan(a[i, 0]) for a in at) for i in range(pictures))
    who: list[list[int | None]] = [[None] * pictures for _ in range(n)]; seen: list[list[tuple[int, np.ndarray]]] = [[] for _ in range(n)]
    for i in range(pictures):
        here = [k for k in range(len(people)) if not np.isnan(at[k][i, 0])]
        def due(t: int) -> np.ndarray | None:
            s = seen[t][-5:]
            return None if not s else s[-1][1] if len(s) < 2 else s[-1][1] + (s[-1][1] - s[0][1]) / (s[-1][0] - s[0][0]) * min(i - s[-1][0], 8)
        if not any(seen):
            best = tuple(sorted(here, key=lambda k: at[k][i, 0] / at[k][i, 2])) + (None,) * (n - len(here))
        else:
            slots = here + [None] * (n - len(here))
            cost = lambda pick: sum(0.0 if k is None else 3.0 if due(t) is None else float(np.linalg.norm((at[k][i] - due(t)) * np.array([1, 1, 0.5]))) for t, k in enumerate(pick))  # noqa: E731
            best = min(set(permutations(slots, n)), key=cost)
        for t, k in enumerate(best):
            if k is not None:
                who[t][i] = k; seen[t].append((i, at[k][i]))
    return [{j: np.stack([people[k][j][i] if (k := who[t][i]) is not None else np.full(3, np.nan) for i in range(pictures)]) for j in people[0]} for t in range(n)]


def read(k: str, tag: str, pictures: int) -> list[dict[str, np.ndarray]]:
    """A film's people, told apart. Two people are smoothed here, after that, with the core's own recipe (window 7): before it, its smoothing would mix them."""
    people = people_of(OUT / f"{k}_{'raw' if k in PAIRS else tag}.glb", pictures)
    people = followed(people, pictures)
    return [{j: smooth_path(v, 3) for j, v in p.items()} for p in people] if k in PAIRS and tag == "smooth" else people


def run(which: list[str]) -> None:
    import s0c_openpose as c
    from loom2.engine.follow import gpu_fault
    OUT.mkdir(parents=True, exist_ok=True)
    f = OUT / "runs.json"; done = json.loads(f.read_text(encoding="utf-8")) if f.exists() else {}
    todo = [k for k in FILMS if (not which or k in which) and k not in done and (C / f"{FILMS[k][0]}.mp4").is_file()]
    e, p, log = c.engine()
    print(f"{time.strftime('%H:%M:%S')} engine {p.pid}: {todo}", flush=True)
    try:
        for k in todo:
            h, _, secs = e.run(graph(e.upload(C / f"{FILMS[k][0]}.mp4"), k), timeout=900)
            if gpu_fault(log.read_text(encoding="utf-8", errors="replace")) or p.poll() is not None:
                raise SystemExit(f"{k}: THE CARD FAULTED, stopped here: see {log}")
            err = next((m[1] for m in h["status"].get("messages", []) if m[0] == "execution_error"), None)
            if err:
                raise SystemExit(f"{k}: {err.get('node_type')}: {err.get('exception_message', '').strip()[:500]}")
            for node, tag in (("10", "raw"), ("12", "smooth")):
                o = h["outputs"][node]["3d"][0]
                r = e.http.get("/view", params={"filename": o["filename"], "subfolder": o.get("subfolder", ""), "type": o.get("type", "output")}); (OUT / f"{k}_{tag}.glb").write_bytes(r.content)
            done[k] = {"s": round(secs, 1), "at": time.strftime("%Y-%m-%d %H:%M")}; f.write_text(json.dumps(done, indent=1), encoding="utf-8")
            print(f"  {time.strftime('%H:%M:%S')} {k:10} {secs:.1f} s", flush=True)
    finally:
        p.terminate(); p.wait(30); print(f"{time.strftime('%H:%M:%S')} engine stopped", flush=True)


def pictures() -> None:
    import t1_read_poses as t1
    t1.run(["bf16"])


def smooth_path(v: np.ndarray, half: int = 4) -> np.ndarray:
    """Each point's own smooth path: a parabola through the nine pictures around it (half a second)."""
    out = np.full_like(v, np.nan)
    for i in range(len(v)):
        a, b = max(0, i - half), min(len(v), i + half + 1); t = np.arange(a, b) - i; ok = ~np.isnan(v[a:b, 0])
        if ok.sum() >= min(5, half + 1):                                        # the ends of the film have half a window
            m = np.stack([np.ones(ok.sum()), t[ok], t[ok] ** 2], axis=1); out[i] = np.linalg.lstsq(m, v[a:b][ok], rcond=None)[0][0]
    return out


def flat(v: np.ndarray) -> np.ndarray:
    f = math.hypot(W, H)
    return np.stack([f * v[:, 0] / v[:, 2] + W / 2, f * v[:, 1] / v[:, 2] + H / 2], axis=1)


def score() -> None:
    runs = json.loads((OUT / "runs.json").read_text(encoding="utf-8")); tips = json.loads((OUT / "tips.json").read_text(encoding="utf-8"))["hands"]; res = {}
    for k, r in runs.items():
        truth = json.loads((C / "guides" / f"{FILMS[k][1]}_wan.json").read_text(encoding="utf-8"))["frames"]; n = len(truth); res[k] = {"s": r["s"]}
        known = np.array([[f["flat"][w][:14] for f in truth] for w in range(len(truth[0]["flat"]))], float)           # [who, picture, joint, 2]
        seen = np.array([[f["seen"][w][:14] for f in truth] for w in range(len(truth[0]["flat"]))], bool)
        deep = np.array([[f["metres"][w][:14] for f in truth] for w in range(len(truth[0]["flat"]))], float) * np.array([1, -1, -1])
        for tag in ("raw", "smooth"):
            people = read(k, tag, n); row: dict = {"found": len(people)}; xy = [np.stack([flat(p[j]) for j in JOINTS], axis=1) for p in people]
            who = [int(np.argmin([np.nanmedian(np.linalg.norm(x - known[w], axis=-1)) for x in xy])) for w in range(len(known))]
            row["who"] = who; near, shake, still, mixed, missing, deepth = [], [], [], 0, 0, []
            for w, i in enumerate(who):
                d = np.linalg.norm(xy[i] - known[w], axis=-1); near.append(round(float(((d <= 0.05 * TALL) & seen[w]).sum() / seen[w].sum()), 3)); missing += int(np.isnan(d[:, 1]).sum())
                v = np.stack([people[i][j] for j in JOINTS], axis=1); hips = (v[:, 8] + v[:, 11]) / 2
                off = np.stack([np.linalg.norm(v[:, j] - smooth_path(v[:, j]), axis=-1) for j in range(14)], axis=1); shake.append(float(np.nanpercentile(off, 95)) * 100)
                rel = v - hips[:, None]; off = np.stack([np.linalg.norm(rel[:, j] - smooth_path(rel[:, j]), axis=-1) for j in range(14)], axis=1); still.append(float(np.nanpercentile(off, 95)) * 100)
                for a, b in ((2, 5), (3, 6), (4, 7), (8, 11), (9, 12), (10, 13)):                                   # left taken for right, where the two are well apart
                    apart = np.linalg.norm(known[w][:, a] - known[w][:, b], axis=-1) > 0.08 * TALL
                    right = np.linalg.norm(xy[i][:, a] - known[w][:, a], axis=-1) + np.linalg.norm(xy[i][:, b] - known[w][:, b], axis=-1)
                    wrong = np.linalg.norm(xy[i][:, a] - known[w][:, b], axis=-1) + np.linalg.norm(xy[i][:, b] - known[w][:, a], axis=-1); mixed += int((apart & (wrong < right)).sum())
                g = deep[w] - (deep[w][:, 8:9] + deep[w][:, 11:12]) / 2; deepth.append(round(float(np.nanmedian(np.linalg.norm(rel - g, axis=-1))) * 100, 1))   # in 3D, from the hips, as they stand: cm
                if len(known) > 1:                                              # is each the same one all through? whoever lies nearest in every picture
                    row.setdefault("changes", 0); row["changes"] += int(sum(np.nanargmin([np.nanmedian(np.linalg.norm(x[t] - known[w][t], axis=-1)) if not np.isnan(x[t]).all() else 1e9 for x in xy]) != i for t in range(n)))
            row |= {"near": near, "shake_cm": [round(s, 2) for s in shake], "shake_from_hips_cm": [round(s, 2) for s in still], "left_right_mixed": mixed, "not_found_in": missing, "off_in_3d_cm": deepth}
            hit = of = 0; far = []
            for name, marks in tips.items():
                f_, t, side = name.split("_")
                if f_ != k:
                    continue
                p = people[who[0]]; side_ = "right" if side == "R" else "left"
                for finger, at in marks.items():
                    got = [flat(hand(p, side_, TIPS[q])[int(t)][None])[0] for q in finger]; d = min(float(np.linalg.norm(g - np.array(at))) for g in got); far.append(round(d, 1)); hit += d <= 0.2 * 0.19 / 1.8 * TALL; of += 1
            if of:
                row["tips"] = [int(hit), of]; row["tips_px"] = far
            res[k][tag] = row
            print(f"{k:9} {tag:7}", {a: b for a, b in row.items() if a != "tips_px"}, flush=True)
    (OUT / "score.json").write_text(json.dumps(res, indent=1), encoding="utf-8")


def hand(p: dict, side: str, k: int) -> np.ndarray:
    """One of the 21 points of a hand."""
    return p[f"{side[0].upper()}_" + ("wrist" if k == 0 else f"{('thumb', 'index', 'middle', 'ring', 'pinky')[(k - 1) // 4]}{(k - 1) % 4 + 1}")]


def sheet() -> None:
    runs = json.loads((OUT / "runs.json").read_text(encoding="utf-8")); S = Image.new("RGB", (6 * 422, len(runs) * 246), (20, 20, 20))
    bones = [("Neck", "Nose"), *[(a, f"{s}{b}") for s in "RL" for a, b in (("Neck", "Shoulder"), ("Neck", "Hip"))], *[(f"{s}{a}", f"{s}{b}") for s in "RL" for a, b in (("Shoulder", "Elbow"), ("Elbow", "Wrist"), ("Hip", "Knee"), ("Knee", "Ankle"))]]
    for r, k in enumerate(runs):
        pics = sorted((C / "made" / FILMS[k][0]).glob("*.png")); people = read(k, "smooth", len(pics))
        for c, i in enumerate(np.linspace(0, len(pics) - 1, 6).round().astype(int)):
            im = Image.open(pics[i]).convert("RGB"); d = ImageDraw.Draw(im)
            for who, p in enumerate(people):
                q = {j: flat(v[i][None])[0] for j, v in p.items() if not np.isnan(v[i]).any()}
                for a, b in bones:
                    if a in q and b in q:
                        d.line([tuple(q[a]), tuple(q[b])], fill=("#ff9a3c" if b.startswith("R") else "#52b6ff" if b.startswith("L") else "#ffffff") if who == 0 else ("#ff4f9a" if b.startswith("R") else "#5dff8f" if b.startswith("L") else "#ffff66"), width=3)
            S.paste(im.resize((418, 241)), (c * 422, r * 246))
    S.save(OUT / "sheet.jpg", quality=88); print(OUT / "sheet.jpg")


if __name__ == "__main__":
    {"run": lambda: run(sys.argv[2:]), "pictures": pictures, "score": score, "sheet": sheet}[sys.argv[1]]()
