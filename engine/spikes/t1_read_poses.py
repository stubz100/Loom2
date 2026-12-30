"""T1 · poses read from one picture (proto05 wave 3, D300; .docs/proto05/12-the-clay.md).

SAM 3 finds the people, SAM 3D Body (core nodes, both sizes of Comfy-Org's weights) reads each one: 18 body points and 42 hand points in metres
and where the camera stands, written by the core's own BuildPoseFile, which is the path loom2 would take. No custom node.

Twelve pictures loom2 made earlier, one or two people each: standing, touching, sitting, squatting, crouching, running, from behind, from above,
small, cut by the edge, one near and one far, on a bicycle. Their visible joints were marked by hand from grids before the model saw any of them
(out/t1/mark.py → truth.json: 19 people, 195 joints).

Marks (set 2026-12-30, before the first run):
  a joint counts when it lies within 5 % of the figure's height from the hand's mark; a picture passes when at least nine in ten of its visible
  joints count, for everybody marked in it; the trial passes at 9 of 12 pictures, under a minute each, with no fault on the card.
  Where left and right leg cannot be told apart in the picture (`legs_either`) the better of the two ways round is taken.

  orchestrator/.venv/Scripts/python.exe engine/spikes/t1_read_poses.py run [--weights bf16|int8]   (starts its own engine, stops it again)
  orchestrator/.venv/Scripts/python.exe engine/spikes/t1_read_poses.py score | sheet
"""
from __future__ import annotations

import argparse
import json
import math
import os
import struct
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "engine" / "spikes"), str(REPO / "orchestrator")]
OUT = REPO / "engine" / "spikes" / "out" / "t1"
STATE = OUT / "state"
WEIGHTS = {"bf16": "sam_3d_body_dinov3_bf16.safetensors", "int8": "sam_3d_body_dinov3_int8_convrot.safetensors"}
NAMES = {"nose": "Nose", "neck": "Neck", **{f"{s}_{j}": f"{s.upper()}{j.capitalize()}" for s in "rl" for j in ("shoulder", "elbow", "wrist", "hip", "knee", "ankle")}}
BONES = [("Neck", "Nose"), *[(a, f"{s}{b}") for s in "RL" for a, b in (("Neck", "Shoulder"), ("Neck", "Hip"))],
         *[(f"{s}{a}", f"{s}{b}") for s in "RL" for a, b in (("Shoulder", "Elbow"), ("Elbow", "Wrist"), ("Hip", "Knee"), ("Knee", "Ankle"))]]
NEAR = 0.05                                                                     # of the figure's height
SHARE = 0.9


def graph(image: str, weights: str, w: int, h: int, key: str) -> dict:
    def node(cls: str, **i): return {"class_type": cls, "inputs": i}
    fov = math.degrees(2 * math.atan(h / (2 * math.hypot(w, h))))               # the model's own assumption (focal = the picture's diagonal), said aloud
    build = {"pose_data": ["6", 0], "fps": 24.0, "camera_translation": "absolute", "track_index": -1}
    return {
        "1": node("CheckpointLoaderSimple", ckpt_name="sam3.pt"), "2": node("CLIPTextEncode", text="person:8", clip=["1", 1]),
        "3": node("LoadImage", image=image),
        "4": node("SAM3_Detect", model=["1", 0], image=["3", 0], conditioning=["2", 0], threshold=0.5, refine_iterations=0, individual_masks=True),
        "5": node("SAM3DBody_Loader", model_file=weights),
        "6": node("SAM3DBody_Predict", sam3d_body_model=["5", 0], image=["3", 0], bboxes=["4", 1], run_hand_refinement=True, fov=fov, batch_size=8),
        "7": node("BuildPoseFile", **build, **{"format": "glb", "format.bone_smooth_window": 1, "format.mesh_style": "openpose", "format.mesh_style.marker_radius_m": 0.01,
                  "format.mesh_style.stick_radius_m": 0.008, "format.mesh_style.include_hands": True, "format.mesh_style.hand_marker_radius_m": 0.005,
                  "format.mesh_style.hand_stick_radius_m": 0.003, "format.mesh_style.face_style": "disabled", "format.mesh_style.face_marker_radius_m": 0.0}),
        "8": node("SaveGLB", mesh=["7", 0], filename_prefix=f"t1/{key}"),
        "9": node("PreviewAny", source=["4", 1]),
    }


def people_of(glb: Path) -> list[dict[str, list[float]]]:
    """The file's points, a person each, in camera space: metres, x right, y down, z away from the camera."""
    raw = glb.read_bytes()
    doc = json.loads(raw[20:20 + struct.unpack("<I", raw[12:16])[0]])
    nodes, people = doc["nodes"], []

    def walk(i: int, at: list[float], into: dict[str, list[float]]) -> None:
        n = nodes[i]
        here = [a + b for a, b in zip(at, n.get("translation", [0, 0, 0]))]
        name = n.get("name", "")
        if "openpose_" in name and "limb" not in name.lower() and "translation" in n:
            into[name.split("openpose_", 1)[1]] = [here[0], -here[1], -here[2]]
        for c in n.get("children", []):
            walk(c, here, into)
    for root in doc["scenes"][doc.get("scene", 0)]["nodes"]:
        into: dict[str, list[float]] = {}
        walk(root, [0.0, 0.0, 0.0], into)
        if into:
            people.append(into)
    return people


def run(which: list[str]) -> None:
    from e12_angles import Engine
    from loom2.engine.follow import gpu_fault
    truth = json.loads((OUT / "truth.json").read_text(encoding="utf-8"))
    ask = [sys.executable, "-m", "loom2.engine.supervisor", "--argv", "--state", str(STATE)]
    launch = json.loads(subprocess.run(ask, capture_output=True, text=True, cwd=REPO, check=True).stdout.strip().splitlines()[-1])
    for w in which:                                                             # an engine of its own for each size, so that each has its cold start
        log = OUT / f"engine_{w}.log"
        with log.open("w", encoding="utf-8") as f:
            p = subprocess.Popen(launch["argv"], cwd=launch["cwd"], env={**os.environ, **launch["env"]}, stdout=f, stderr=subprocess.STDOUT)
        print(f"{w}: engine {p.pid}", flush=True)
        try:
            e = Engine(f"127.0.0.1:{launch['port']}")
            for _ in range(240):
                try:
                    if e.http.get("/system_stats").status_code == 200:
                        break
                except Exception:
                    pass
                if p.poll() is not None:
                    raise SystemExit(f"the engine stopped while starting: see {log}")
                time.sleep(1)
            res: dict = {}
            for key, t in truth["pictures"].items():
                name = e.upload(OUT / "pics" / f"{key}.png")
                h, wall, secs = e.run(graph(name, WEIGHTS[w], *t["size"], f"{w}/{key}"), timeout=600)
                said = log.read_text(encoding="utf-8", errors="replace")
                if gpu_fault(said) or p.poll() is not None:
                    raise SystemExit(f"{key}: THE CARD FAULTED, stopped here: see {log}")
                err = next((m[1] for m in h["status"].get("messages", []) if m[0] == "execution_error"), None)
                rec = {"wall": round(wall, 1), "engine": round(secs, 1)}
                if err:
                    rec["error"] = f"{err.get('node_type')}: {err.get('exception_message', '').strip()[:300]}"
                else:
                    o = h["outputs"]["8"]["3d"][0]
                    rec["file"] = str(STATE / "engine_out" / o["subfolder"] / o["filename"])
                    rec["boxes"] = h["outputs"]["9"]["text"][0]
                res[key] = rec
                print(f"  {key:16} {secs:6.1f} s  {rec.get('error') or str(len(people_of(Path(rec['file'])))) + ' people'}", flush=True)
                (OUT / f"run_{w}.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
        finally:
            p.terminate()
            p.wait(30)
            print(f"{w}: engine stopped", flush=True)
            time.sleep(5)


def flat(person: dict[str, list[float]], w: int, h: int) -> dict[str, tuple[float, float]]:
    f = math.hypot(w, h)
    return {k: (f * x / z + w / 2, f * y / z + h / 2) for k, (x, y, z) in person.items() if z > 0.01}


def compare(marked: dict, got: dict[str, tuple[float, float]]) -> dict[str, float]:
    """Each marked joint's distance as a share of the figure's height; legs the better way round where the picture does not tell."""
    def dist(swap: bool) -> dict[str, float]:
        out = {}
        for j, (x, y) in marked["joints"].items():
            n = NAMES[j]
            if swap and n[1:] in ("Hip", "Knee", "Ankle"):
                n = ("L" if n[0] == "R" else "R") + n[1:]
            out[j] = math.dist((x, y), got[n]) / marked["height"] if n in got else 9.0
        return out
    ways = [dist(False), *([dist(True)] if marked["legs_either"] else [])]
    return min(ways, key=lambda d: sum(min(v, 1) for v in d.values()))


def score() -> dict:
    truth = json.loads((OUT / "truth.json").read_text(encoding="utf-8"))
    report: dict = {}
    for w in WEIGHTS:
        f = OUT / f"run_{w}.json"
        if not f.exists():
            continue
        res, passed = json.loads(f.read_text(encoding="utf-8")), 0
        print(f"\n== {w}")
        for key, t in truth["pictures"].items():
            r = res.get(key)
            if not r or r.get("error"):
                print(f"  {key:16} {'—' if not r else r['error']}")
                continue
            found = [flat(p, *t["size"]) for p in people_of(Path(r["file"]))]
            near = total = 0
            lines = []
            for m in t["people"]:
                d = min((compare(m, g) for g in found), key=lambda d: sum(min(v, 1) for v in d.values()), default={j: 9.0 for j in m["joints"]})
                ok = [j for j, v in d.items() if v <= NEAR]
                near, total = near + len(ok), total + len(d)
                off = ", ".join(f"{j} {v * 100:.0f} %" for j, v in d.items() if v > NEAR)
                lines.append(f"{m['who']} {len(ok)}/{len(d)} (middle {sorted(d.values())[len(d) // 2] * 100:.1f} %){' off: ' + off if off else ''}")
            good = near / total >= SHARE and r["engine"] < 60
            passed += good
            report.setdefault(w, {})[key] = {"near": near, "of": total, "pass": good, "seconds": r["engine"], "found": len(found)}
            print(f"  {key:16} {'pass' if good else 'MISS'} {near:2}/{total:2}  {r['engine']:5.1f} s  {len(found)} found  " + " · ".join(lines))
        print(f"  {passed} of {len(truth['pictures'])} pictures (the mark is 9)")
    (OUT / "score.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    return report


def sheet() -> None:
    truth = json.loads((OUT / "truth.json").read_text(encoding="utf-8"))
    for w in WEIGHTS:
        f = OUT / f"run_{w}.json"
        if not f.exists():
            continue
        res, tiles = json.loads(f.read_text(encoding="utf-8")), []
        for key, t in truth["pictures"].items():
            im = Image.open(OUT / "pics" / f"{key}.png").convert("RGB")
            d = ImageDraw.Draw(im)
            r = res.get(key) or {}
            for i, p in enumerate(people_of(Path(r["file"])) if r.get("file") else []):
                g, c = flat(p, *t["size"]), [(255, 60, 60), (60, 160, 255), (255, 200, 0), (80, 220, 80)][i % 4]
                for a, b in BONES:
                    if a in g and b in g:
                        d.line([g[a], g[b]], fill=c, width=3)
                for k, q in g.items():
                    if k.startswith(("R_", "L_")):
                        d.ellipse([q[0] - 1.5, q[1] - 1.5, q[0] + 1.5, q[1] + 1.5], fill=c)
            for m in t["people"]:
                for x, y in m["joints"].values():
                    d.ellipse([x - 4, y - 4, x + 4, y + 4], outline=(255, 255, 255), width=2)
            im.thumbnail((800, 520))
            tile = Image.new("RGB", (800, 540), (24, 24, 24))
            tile.paste(im, ((800 - im.width) // 2, 20))
            ImageDraw.Draw(tile).text((8, 4), f"{key}   {r.get('engine', '')} s", fill=(230, 230, 230))
            tiles.append(tile)
        for n in range(0, len(tiles), 6):
            page = Image.new("RGB", (1600, 1620), (0, 0, 0))
            for i, t2 in enumerate(tiles[n:n + 6]):
                page.paste(t2, (i % 2 * 800, i // 2 * 540))
            page.save(OUT / f"sheet_{w}_{n // 6 + 1}.jpg", quality=88)
            print(OUT / f"sheet_{w}_{n // 6 + 1}.jpg")


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("what", choices=["run", "score", "sheet"])
    a.add_argument("--weights", choices=list(WEIGHTS))
    o = a.parse_args()
    if o.what == "run":
        run([o.weights] if o.weights else list(WEIGHTS))
    elif o.what == "score":
        score()
    else:
        sheet()
