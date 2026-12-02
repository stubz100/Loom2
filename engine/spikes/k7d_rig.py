"""K7d (proto03 17 §3): the crowd made with Scatter + the K0 group, on a second place, with no new code — the rig.

On a copy of "Followed" (E76's project: its three passers have shells; its street is the place not to use), through the product:

  1. place   (GPU)     a second place in World — its picture (the place's reference, one job), the set built from it (MoGe-2, one job)
  2. bake    (browser) the set baked in the app's page (the set builder's own bake)
  3. stage   (no GPU)  a scene on that place: its built set, the picture's camera, a Scatter of the three passers (8, seed 7, Walk_Loop) on a
                       Crowd view layer over the floor 5–11 m ahead
  4. final   (browser) the final made in the page — Main's plate (the built set) and the Crowd layer's clay, depth and pose alone on grey
  5. graph   (GPU)     E77's group as content (engine/spikes/k0/e77.graph.json) pointed at this final: three frames of the Crowd's clay,
                       three Redraws, Clip from depth on its depth, Matte, Mask from depth, Over onto the plate — run through the queue,
                       one job at a time; each job's time and VRAM
  6. sheet  (no GPU)   the plate · the Crowd's clay · the clip · the crowd over the place — first, middle, last

    orchestrator/.venv/Scripts/python.exe engine/spikes/k7d_rig.py run [--reuse] | sheet
Ports 8188, 8792 and 1420 must be free (the rig starts Vite on 1420 for the page). Outputs under engine/spikes/out/k7d/ (git-ignored)."""
from __future__ import annotations

import json
import math
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "k7d"
PROJ = OUT / "proj"
SRC = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
FRONT = ROOT / "frontend"
PLACE = {"name": "Limestone street", "cls": "place",
         "appearance": "a wide pedestrian shopping street of pale limestone buildings with tall shop windows and striped awnings, flat stone paving, overcast morning"}
PASSERS = ("Nora", "Man with a newspaper", "Woman with shopping")
WALK = {"kind": "library", "id": "mot_b94b75c32127", "clip": "Walk_Loop"}      # Followed's own walk (E76)
CROWD = "crowd"


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "log.txt").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def state() -> dict:
    p = OUT / "state.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}


def keep(s: dict) -> None:
    (OUT / "state.json").write_text(json.dumps(s, indent=1), encoding="utf-8")


def copy_project() -> None:
    """Followed, hard-linked (the files are replaced, never written in place — fsio), its catalogue copied (SQLite writes in place)."""
    def link(src: str, dst: str) -> None:
        if Path(src).suffix.startswith(".sqlite") or "sqlite" in Path(src).name:
            shutil.copy2(src, dst)
        else:
            os.link(src, dst)
    shutil.copytree(SRC, PROJ, ignore=shutil.ignore_patterns("_temp", "*.lock"), copy_function=link)


def browser(step: str, ident: str) -> dict:
    r = subprocess.run(["node", "e2e/spikes/k7d.run.mjs", step, str(OUT), ident], cwd=FRONT, capture_output=True, text=True, encoding="utf-8", timeout=3600)
    (OUT / f"browser_{step}.log").write_text(r.stderr, encoding="utf-8")
    if r.returncode:
        raise SystemExit(f"the browser half ({step}) failed: {r.stderr[-1500:]}")
    return json.loads(r.stdout.strip().splitlines()[-1])


def version(P, pid: str) -> dict:
    p = P.api("GET", f"/story/profiles/{pid}")
    return next(v for v in p["versions"] if v["id"] == p["current"])


def area(cam: dict, sizes: dict) -> list[list[float]]:
    """The floor 5–11 m ahead of the picture's camera, as wide as the set allows (a metre in from its sides)."""
    pos, tgt = cam["pos"], cam["target"]
    fx, fz = tgt[0] - pos[0], tgt[2] - pos[2]
    n = math.hypot(fx, fz) or 1.0
    fx, fz = fx / n, fz / n
    rx, rz = -fz, fx
    half = max(1.0, min(3.0, float(sizes.get("width", 6.0)) / 2 - 1.0))
    pts = []
    for d, s in ((5.0, -1), (5.0, 1), (11.0, 1), (11.0, -1)):
        pts.append([round(pos[0] + fx * d + rx * half * s, 3), round(pos[2] + fz * d + rz * half * s, 3)])
    return pts


def group(fid: str, frames: int) -> dict:
    """E77's group (K0's content file) pointed at this final: the Crowd's clay and depth, the plate's beauty; frames first, middle, last."""
    g = json.loads((ROOT / "engine" / "spikes" / "k0" / "e77.graph.json").read_text(encoding="utf-8"))
    mid, last = frames // 2, frames - 1
    rename = {"f80": f"f{mid}", "still80": f"still{mid}", "f160": f"f{last}", "still160": f"still{last}"}
    nodes = []
    for n in g["nodes"]:
        n = json.loads(json.dumps(n))
        n["id"] = rename.get(n["id"], n["id"])
        n["inputs"] = {(f"key:{mid}" if k == "key:80" else f"key:{last}" if k == "key:160" else k): {**r, "node": rename.get(r["node"], r["node"])} for k, r in (n.get("inputs") or {}).items()}
        if n["kind"] == "scene_pass":
            n["props"] = {"final_id": fid, "layer": "plate" if n["id"] == "street" else f"view_{CROWD}", "pass": n["props"]["pass"]}
        if n["kind"] == "frame":
            n["props"] = {"index": {"f0": 0}.get(n["id"], mid if n["id"] == f"f{mid}" else last)}
        for k in ("takes", "picked"):
            n.pop(k, None)
        nodes.append(n)
    return {"id": "grf_k7d_crowd", "name": "K7d crowd — E77's group", "nodes": nodes}


def cmd_run(reuse: bool) -> None:
    import e28_props as P
    from k5e_rig import JobVram, port_busy
    for port, what in ((8188, "the engine"), (8792, "the rig's orchestrator"), (1420, "the app's origin (a dev server or the author's app)")):
        if port_busy(port):
            raise SystemExit(f"port {port} is busy — {what}; one GPU job at a time, and 1420 is the only origin the orchestrator allows")
    s = state() if reuse else {}
    if not reuse:
        shutil.rmtree(OUT, ignore_errors=True)
        OUT.mkdir(parents=True)
        log("run: copying Followed")
        copy_project()
    P.OUT = OUT
    npx = "npx.cmd" if os.name == "nt" else "npx"
    vite = subprocess.Popen([npx, "vite", "--host", "127.0.0.1", "--port", "1420", "--strictPort"], cwd=FRONT, stdout=(OUT / "vite.log").open("a"), stderr=subprocess.STDOUT)
    app = None
    vram = None
    try:
        for _ in range(120):
            try:
                urllib.request.urlopen("http://127.0.0.1:1420/", timeout=2); break
            except Exception:
                time.sleep(0.5)
        app = P.App(PROJ)
        vram = JobVram(P)
        vram.start()
        res = s.setdefault("results", {})
        # 1. the second place: its picture, its set
        if "place" not in s:
            p = P.api("POST", "/story/profiles", {"name": PLACE["name"], "cls": "place", "appearance": PLACE["appearance"]})
            t0 = time.time()
            r = P.api("POST", f"/story/profiles/{p['id']}/versions/v1/anim-ref", {"side": "front", "count": 1})
            j = P.wait_job(r["job_ids"][0], timeout=1800)
            if j["status"] != "done":
                raise SystemExit(f"the place's picture failed: {j.get('error')}")
            aid = j["result"]["asset_ids"][0]
            P.api("PUT", f"/story/profiles/{p['id']}/versions/v1/anim-ref", {"side": "front", "asset_id": aid})
            res["picture"] = {"job": j["id"], "model_id": j["recipe"].get("model_id"), "s": round(time.time() - t0, 1), "vram_peak_gb": vram.peak.get(j["id"]),
                              "asset": aid, "prompt": j["recipe"].get("prompt_text")}
            t0 = time.time()
            fj = P.wait_job(P.api("POST", f"/story/profiles/{p['id']}/versions/v1/set/fit", {"camera_height_m": 1.6})["job_id"], timeout=1800)
            ps = version(P, p["id"])["place_set"]
            if fj["status"] != "done" or not ps:
                raise SystemExit(f"the set's fit failed: {fj.get('error')} {(fj.get('result') or {}).get('set_error')}")
            res["fit"] = {"job": fj["id"], "s": round(time.time() - t0, 1), "vram_peak_gb": vram.peak.get(fj["id"]), "kind": ps["kind"], "sizes": ps["sizes"]}
            s["place"] = p["id"]
            keep(s)
            log(f"place: {json.dumps(res['picture'])[:300]} · fit {json.dumps(res['fit'])}")
        pid = s["place"]
        # 2. the bake, in the page (no job runs meanwhile)
        if "bake" not in res:
            P.drain()
            b = browser("bake", pid)
            faces = version(P, pid)["place_set"]["faces"]
            res["bake"] = {**b, "faces": {f["id"]: {"seen": f.get("seen"), "baked": bool(f.get("baked_asset_id"))} for f in faces}}
            keep(s)
            log(f"bake: {json.dumps(res['bake'])}")
        # 3. the scene: the set, the picture's camera, the Scatter on the Crowd layer
        if "stage" not in s:
            ps = version(P, pid)["place_set"]
            cam = ps["sources"][0]["camera"]
            e76 = P.api("GET", "/stages/stg_387698e9")
            figs = {o["name"]: o for o in e76["objects"] if o.get("profile_id") and o["kind"] == "mannequin"}
            entities = [{"profile_id": figs[n]["profile_id"], "version": figs[n].get("version") or "v1", "body": figs[n].get("body"), "shell": figs[n].get("shadow_proxy"),
                         "detail": figs[n].get("detail")} for n in PASSERS]
            st = P.api("POST", "/stages", {"name": "K7d crowd"})
            objs = [{"id": "set_street", "kind": "set", "name": PLACE["name"], "preset": "built", "locked": True, "profile_id": pid, "version": "v1", "place_set": ps, "colour_id": 1},
                    {"id": "scat_passers", "kind": "scatter", "name": "Passers", "view_layer": CROWD, "colour_id": 2,
                     "scatter": {"entities": entities, "where": "area", "points": area(cam, ps["sizes"]), "count": 8, "seed": 7, "actions": [WALK], "heading": "towards",
                                 "spread": 25.0, "offset": 24, "speed": [0.85, 1.15], "foot_lock": True}}]
            cams = [{"id": "cam_pic", "name": "The picture's camera", **{k: cam[k] for k in ("pos", "target", "roll", "focal_mm", "sensor_mm")}}]
            st = P.api("PUT", f"/stages/{st['id']}", {**st, "objects": objs, "cameras": cams, "active_camera": "cam_pic", "length": 121,
                                                      "view_layers": [{"id": CROWD, "name": "Crowd", "shown": True}]})
            s["stage"] = st["id"]
            res["scene"] = {"stage": st["id"], "points": objs[1]["scatter"]["points"], "entities": [e["profile_id"] for e in entities], "shells": [bool(e["shell"]) for e in entities]}
            keep(s)
            log(f"stage: {json.dumps(res['scene'])}")
        # 4. the final, in the page
        if "final" not in s:
            P.drain()
            made = browser("final", s["stage"])
            s["final"] = made["final_id"]
            f = P.api("GET", f"/finals/{s['final']}")
            res["final"] = {"id": f["id"], "frames": f["frames"], "s": made.get("seconds"), "layers": [(x["id"], x["kind"], x.get("method"), x.get("status"), sorted((x.get("passes") or {}).keys()))
                                                                                                    for x in f["layers"]]}
            keep(s)
            log(f"final: {json.dumps(res['final'])}")
        # 5. E77's group on it, on the GPU
        f = P.api("GET", f"/finals/{s['final']}")
        if "graph" not in res:
            g = group(f["id"], f["frames"])
            have = [x["id"] for x in P.api("GET", "/graphs")]
            if g["id"] not in have:
                P.api("POST", "/graphs", {"name": g["name"], "graph": g})
            P.drain()
            t0 = time.time()
            P.api("POST", f"/graphs/{g['id']}/run")
            while True:
                time.sleep(3)
                runs = {x["id"]: x for x in P.api("GET", "/graphs")}
                if not runs[g["id"]]["running"]:
                    break
                if time.time() - t0 > 5400:
                    raise SystemExit("the group did not finish in 90 min")
            gr = P.api("GET", f"/graphs/{g['id']}")
            nodes = {}
            for n in gr["nodes"]:
                t = n["takes"][-1] if n["takes"] else None
                nodes[n["id"]] = None if t is None else {"s": t.get("seconds"), "jobs": t.get("job_ids"), "seed": t.get("seed"),
                                                          "vram_peak_gb": max([vram.peak.get(j, 0.0) for j in t.get("job_ids") or []], default=None)}
            res["graph"] = {"id": g["id"], "s": round(time.time() - t0, 1), "nodes": nodes,
                            "models": {n["id"]: P.api("GET", f"/jobs/{t['jobs'][0]}")["recipe"].get("model_id") for n in gr["nodes"] if (t := nodes[n["id"]]) and t["jobs"]}}
            keep(s)
            log(f"graph: {json.dumps(res['graph'])}")
            missing = [k for k, v in nodes.items() if v is None]
            if missing:
                raise SystemExit(f"the group left {missing} unmade — see the orchestrator's log")
    finally:
        if vram is not None:
            vram.stop.set()
        if app is not None:
            app.close()
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(vite.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        vite.kill()
    cmd_sheet()


def cmd_retake(node: str, seed: int) -> None:
    """Another take of a Redraw (the product's way: its seed set, the stale rendered) — the clip, the matte and the Over follow it."""
    import e28_props as P
    from k5e_rig import JobVram
    s = state()
    P.OUT = OUT
    app = P.App(PROJ)
    vram = JobVram(P)
    vram.start()
    try:
        gid = s["results"]["graph"]["id"]
        g = P.api("GET", f"/graphs/{gid}")
        for n in g["nodes"]:
            if n["id"] == node:
                n["props"]["seed"] = seed
        P.api("PUT", f"/graphs/{gid}", {"graph": g, "base": g["revision"]})
        t0 = time.time()
        P.api("POST", f"/graphs/{gid}/run")
        while True:
            time.sleep(3)
            if not {x["id"]: x for x in P.api("GET", "/graphs")}[gid]["running"]:
                break
        gr = P.api("GET", f"/graphs/{gid}")
        made = {}
        for n in gr["nodes"]:
            t = n["takes"][-1] if n["takes"] else None
            if t and len(n["takes"]) > 1:
                made[n["id"]] = {"takes": len(n["takes"]), "s": t.get("seconds"), "seed": t.get("seed"),
                                 "vram_peak_gb": max([vram.peak.get(j, 0.0) for j in t.get("job_ids") or []], default=None)}
        s["results"].setdefault("retakes", []).append({"node": node, "seed": seed, "s": round(time.time() - t0, 1), "made": made})
        keep(s)
        log(f"retake: {node} seed {seed} — {json.dumps(made)}")
    finally:
        vram.stop.set()
        app.close()
    cmd_sheet()


def cmd_sheet() -> None:
    from PIL import Image, ImageDraw
    s = state()
    g = json.loads((PROJ / "graphs" / "grf_k7d_crowd.json").read_text(encoding="utf-8"))
    take = {n["id"]: n["takes"][-1]["outputs"] for n in g["nodes"] if n.get("takes")}
    fin = PROJ / "finals" / s["final"]
    plate = sorted((fin / "plate" / "frames").glob("*.png"))
    clay = sorted((fin / f"view_{CROWD}" / "passes" / "clay").glob("*.png")) or sorted((fin / f"view_{CROWD}" / "clay").glob("*.png"))
    clip = [PROJ / p for p in take["clip"]["out"]["paths"]] if take.get("clip") else []
    over = [PROJ / p for p in take["over"]["out"]["paths"]] if take.get("over") else []
    rows = [("the place (built set)", plate), ("the Crowd layer's clay", clay), ("the clip (LTX on its depth)", clip), ("over the place", over)]
    w, h = 480, 270
    sheet = Image.new("RGB", (170 + 3 * (w + 6), len(rows) * (h + 6) + 30), (24, 24, 24))
    d = ImageDraw.Draw(sheet)
    for k, label in enumerate(("first", "middle", "last")):
        d.text((170 + k * (w + 6) + 4, 8), label, fill=(225, 225, 225))
    for i, (label, seq) in enumerate(rows):
        d.text((8, 30 + i * (h + 6) + h // 2), label, fill=(225, 225, 225))
        if not seq:
            continue
        for k, j in enumerate((0, len(seq) // 2, len(seq) - 1)):
            sheet.paste(Image.open(seq[j]).convert("RGB").resize((w, h)), (170 + k * (w + 6), 30 + i * (h + 6)))
    sheet.save(OUT / "k7d_sheet.png")
    log(f"sheet: {OUT / 'k7d_sheet.png'}")


if __name__ == "__main__":
    if sys.argv[1] == "run":
        cmd_run("--reuse" in sys.argv)
    elif sys.argv[1] == "retake":
        cmd_retake(sys.argv[2], int(sys.argv[3]))
    else:
        cmd_sheet()
