"""K4f (D210, proto03 14): Followed's Post steps run as nodes against the way Post runs them — one GPU job at a time, in one engine session
(K3f: LTX takes one of two encode paths per session; Wan varies run to run), on a copy of E76's project.

The three steps Followed's shot 2 shows (fin_3dfcdecf, over everything from Nora down): Detail (job_a7e38043), Repair (job_f84dd042) and
Face (job_aff2bfcc's read and three head batches, the last job_52718c31). Each is run twice in the same session, Post's way first:

  post   the product's route (`POST /finals/{fid}/layers/{lid}/pass`, scope below, the recorded settings and seed): it renders the stack below
         and runs the pass — a new processing layer of the final;
  node   A pass over frames (K4c) with the settings Make it a graph reads from the recorded job (post_graph.step_props), reading the stack
         below as the product renders it (`CompositionStore.below_copy` + `effectcraft-cli render`, once, before the engine starts) through
         a node holding those frames.

  run    (GPU)    the copy made, the stack below rendered, then post / node for each step, one job at a time (the first failure stops)
  check  (no GPU) per step: the recipes as the queue parses them, the ComfyUI prompts, the files each job uploaded (hashes), the pixels —
                  node vs post today, post today vs November
  sheet  (no GPU) a frame of each: November · post today · node

    orchestrator/.venv/Scripts/python.exe engine/spikes/k4f_rig.py run|check|sheet
Outputs under engine/spikes/out/k4f/ (git-ignored)."""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SRC = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
OUT = ROOT / "engine" / "spikes" / "out" / "k4f"
PROJ = OUT / "proj"
FID, LID = "fin_3dfcdecf", "fig_7pe3mq4s"
STEPS = {"detail": ("job_a7e38043", "proc_fc30f755"), "repair": ("job_f84dd042", "proc_4d28e334"), "face": ("job_52718c31", "proc_6e6cd4bf")}
SKIP = {"clips", "thumbs", "_temp"}
LINK = {".png", ".mp4", ".exr", ".wav", ".jpg", ".jpeg", ".webp", ".safetensors"}


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def copy_project() -> None:
    """E76's project, the pictures hard-linked (never written in place), the records copied; only this final of the finals."""
    if PROJ.exists():
        shutil.rmtree(PROJ)
    for src in SRC.rglob("*"):
        rel = src.relative_to(SRC)
        if rel.parts[0] in SKIP or (rel.parts[0] == "finals" and len(rel.parts) > 1 and rel.parts[1] != FID):
            continue
        to = PROJ / rel
        if src.is_dir():
            to.mkdir(parents=True, exist_ok=True)
            continue
        to.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix.lower() in LINK:
            os.link(src, to)
        else:
            shutil.copy2(src, to)


def queue() -> dict[str, dict]:
    return {j["id"]: j for j in json.loads((PROJ / "jobs" / "queue.json").read_text(encoding="utf-8"))["jobs"]}


def render_below(state: Path) -> list[str]:
    """The stack from Nora down, as pipeline.render_below renders it (a copy with the layers above switched off, effectcraft-cli render)."""
    from loom2.compositions import CompositionStore
    from loom2.config import AppState
    from loom2.effectcraft import render_argv
    from loom2.workspace import Workspace
    cs = CompositionStore(Workspace(PROJ))
    f = cs.finals.get(FID)
    c = cs.get(f)
    point = next(cl for cl in c.layers if cl.id == LID)
    d = PROJ / "graphs" / "grf_k4f" / "below" / "in"
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    tmp = cs.folder(FID) / "comp.below.k4f.ecproj"
    below, sig = cs.below_copy(f, point.layer, tmp)
    st = AppState(state).settings
    argv = render_argv(st.effectcraft, tmp, c.comp, d / "f_[####].png")
    env = {**os.environ, "RAYON_NUM_THREADS": str(st.effectcraft.threads), "WGPU_BACKEND": "vulkan"}
    try:
        rc = subprocess.run(argv, env=env, capture_output=True, text=True, timeout=1800)
    finally:
        tmp.unlink(missing_ok=True)
    if rc.returncode != 0:
        raise SystemExit(f"the render of the stack below failed: {rc.stdout[-400:]} {rc.stderr[-400:]}")
    files = sorted(d.glob("*.png"))
    log(f"below: {len(files)} frames of the stack from Nora down (engine layers {below}, signature {sig})")
    return [p.relative_to(PROJ).as_posix() for p in files]


def cmd_run(seq: list[tuple[str, str]] | None = None, fresh: bool = True, made_file: str = "made.json") -> None:
    """`seq`: (step, post | node) in order — by default each step Post's way then the node's; `fresh`: a new copy first."""
    seq = seq or [(n, w) for n in STEPS for w in ("post", "node")]
    import e28_props as P
    from k0_graph import HttpBackend
    from loom2.finals import FinalStore, ProcessingLayer
    from loom2.nodegraph import Ctx, Graph, run, save_graph
    from loom2.post_graph import step_props
    from loom2.workspace import Workspace
    OUT.mkdir(parents=True, exist_ok=True)
    if fresh or not PROJ.exists():
        log("copying E76's project (pictures linked) …")
        copy_project()
    P.OUT = OUT

    class Backend(HttpBackend):
        def wait_job(self, jid: str) -> dict:
            j = self.P.wait_job(jid, timeout=3600)
            if j["status"] != "done":
                raise RuntimeError(f"{jid} {j['status']}: {j.get('error')}")
            return j

        def asset_record(self, aid: str) -> dict:
            return self.P.api("GET", f"/assets/{aid}")

        def asset_path(self, aid: str) -> Path:
            return PROJ / self.P.api("GET", f"/assets/{aid}")["path"]

    from pydantic import BaseModel
    from loom2.nodegraph import KINDS, NodeKind, Value

    class _None(BaseModel):
        pass
    below_paths: list[str] = []
    KINDS["k4f_below"] = NodeKind("k4f_below", "The stack below (the rig's)", {}, {"out": "frames"}, _None,   # the frames rendered above, handed over
                                  make=lambda ctx, p, ins, here: ({"out": Value(type="frames", paths=list(below_paths), meta={"rate": 16, "size": [1216, 704]})}, {}))
    app = P.App(PROJ)
    made: dict = {}
    seen: dict[str, tuple[int, int]] = {}
    engine_in = app.tmp / "state" / "engine_in"

    def uploads(label: str = "") -> dict[str, str]:
        """The files written to the engine's input folder since the last call (the same names are written again: by time and size), kept."""
        out = {}
        for f in sorted(engine_in.rglob("*")) if engine_in.is_dir() else []:
            if not f.is_file():
                continue
            st = f.stat()
            if seen.get(str(f)) != (st.st_mtime_ns, st.st_size):
                seen[str(f)] = (st.st_mtime_ns, st.st_size)
                out[f.name] = hashlib.md5(f.read_bytes()).hexdigest()[:12]
                if label:
                    keep = OUT / "uploads" / label
                    keep.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(f, keep / f.name)
        return out

    def chain(jid: str) -> list[str]:
        ids = [jid]
        while True:
            j = P.wait_job(ids[-1], timeout=3600)
            if j["status"] != "done":
                raise RuntimeError(f"{ids[-1]} {j['status']}: {j.get('error')} — stopping (one GPU job at a time)")
            nxt = (j.get("result") or {}).get("next_job_id")
            if not nxt:
                return ids
            ids.append(nxt)
    try:
        below = render_below(app.tmp / "state")
        below_paths[:] = below
        uploads()
        store = FinalStore(Workspace(PROJ))
        recs = {p.id: p for p in store.get(FID).processing}
        q = queue()
        for i, (name, way) in enumerate(seq):
            jid, pid = STEPS[name]
            rec: ProcessingLayer = recs[pid]
            props = step_props(rec, q[jid])
            label = f"{i}_{name}_{way}"
            made.setdefault(name, {})
            if way == "post":                                                 # ---- Post's way ----
                body = {"preset": rec.preset, "strength": rec.strength, "scope": "below", "seed": int(q[jid]["seed"]),
                        **({"area": props["area"]} if "area" in props else {}), **({"words": props["words"]} if "words" in props else {}),
                        **({"pick": props["pick"]} if "pick" in props else {}), **({"ref_asset": props["ref_asset"]} if "ref_asset" in props else {})}
                t0 = time.time()
                first = P.api("POST", f"/finals/{FID}/layers/{LID}/pass", body)["job_id"]
                ids = chain(first)
                f = store.get(FID)
                new = next(p for p in f.processing if p.job_id == ids[-1])
                key = "post" if "post" not in made[name] else f"post{i}"
                made[name][key] = {"jobs": ids, "pid": new.id, "s": round(time.time() - t0, 1), "uploads": uploads(label)}
                log(f"{name} {key}: {ids} → {new.id} in {made[name][key]['s']} s")
            else:                                                             # ---- the node's ----
                g = Graph.model_validate({"id": f"grf_k4f_{i}", "name": "K4f", "nodes": [
                    {"id": "below", "kind": "k4f_below"},
                    {"id": name, "kind": "video_pass", "props": props, "inputs": {"frames": {"node": "below", "out": "out"}}}]})
                save_graph(PROJ, g)
                t0 = time.time()
                rep = run(g, Ctx(root=PROJ, backend=Backend(P), variant="full"), log=log)
                r = next(x for x in rep if x["node"] == name)
                if r["state"] != "made":
                    raise RuntimeError(f"{name} node: {r}")
                take = g.node(name).takes[-1]
                made[name]["node"] = {"jobs": r["job_ids"], "paths": take.outputs["out"].paths, "s": round(time.time() - t0, 1), "uploads": uploads(label)}
                log(f"{name} node: {r['job_ids']} in {made[name]['node']['s']} s")
            (OUT / made_file).write_text(json.dumps(made, indent=1), encoding="utf-8")
    finally:
        app.close()


def cmd_detail() -> None:
    """Detail again on the same copy, in one session: Post's way, the node's, Post's way once more — the files each uploaded kept — to tell
    an input that differs from LTX-2.5 drawing another picture from the same job."""
    cmd_run([("detail", "post"), ("detail", "node"), ("detail", "post")], fresh=False, made_file="made_detail.json")
    made = json.loads((OUT / "made_detail.json").read_text(encoding="utf-8"))["detail"]
    later = next(k for k in made if k.startswith("post") and k != "post")

    def frames(pid: str) -> list[Path]:
        return sorted((PROJ / "finals" / FID / "processing" / pid / "frames").glob("*.png"))
    row = {"uploads": {k: v["uploads"] for k, v in made.items()},
           "node_vs_post": diffs([PROJ / p for p in made["node"]["paths"]], frames(made["post"]["pid"])),
           "post_vs_post_again": diffs(frames(made["post"]["pid"]), frames(made[later]["pid"])),
           "node_vs_post_again": diffs([PROJ / p for p in made["node"]["paths"]], frames(made[later]["pid"]))}
    (OUT / "detail.json").write_text(json.dumps(row, indent=1), encoding="utf-8")
    log(f"detail: {json.dumps(row)}")


# ---- check ----------------------------------------------------------------------------------------------------------------------------

def diffs(a: list[Path], b: list[Path]) -> dict:
    if len(a) != len(b):
        return {"error": f"{len(a)} frames vs {len(b)}"}
    mx, mean, same = 0, 0.0, 0
    for p, q in zip(a, b):
        x = np.asarray(Image.open(p).convert("RGB"), np.int16)
        y = np.asarray(Image.open(q).convert("RGB"), np.int16)
        if x.shape != y.shape:
            return {"error": f"sizes differ {x.shape} vs {y.shape}"}
        d = np.abs(x - y)
        mx, mean, same = max(mx, int(d.max())), mean + float(d.mean()), same + int(d.max() == 0)
    return {"frames": len(a), "identical": same, "max": mx, "mean": round(mean / max(1, len(a)), 4)}


def _prompt(jid: str) -> dict | None:
    p = PROJ / "jobs" / "graphs" / f"{jid}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


def _norm(x) -> dict:
    s = re.sub(r"\b(ast|job|clp|take|proc|fin|grf)_[0-9a-f]{8}\b", lambda m: f"{m.group(1)}_<id>", json.dumps(x, sort_keys=True))
    return json.loads(re.sub(r'"filename_prefix": "[^"]*"', '"filename_prefix": "<out>"', s))


def _recipe(j: dict) -> dict:
    """What the job asked as the queue parses it, without where it reads and writes (a final's layer, or a node's frames, and the face take's
    id: the step's stage and batch stay)."""
    from loom2.recipes import parse_recipe
    r = parse_recipe({**j["recipe"], "seeds": [int(j["seed"])]}).model_dump()
    for k in ("final_id", "layer_id", "frames", "rate", "depth", "into", "scope"):
        r.pop(k, None)
    if r.get("step"):
        r["step"] = {k: v for k, v in r["step"].items() if k != "take_id"}
    return r


def _prompt_diff(a: dict | None, b: dict | None) -> list[str]:
    if a is None or b is None:
        return ["a prompt is missing"]
    a, b = _norm(a), _norm(b)
    out = []
    for k in sorted(set(a) | set(b)):
        if a.get(k) != b.get(k):
            ia = (a.get(k) or {}).get("inputs", {})
            ib = (b.get(k) or {}).get("inputs", {})
            keys = sorted(x for x in set(ia) | set(ib) if ia.get(x) != ib.get(x))
            out.append(f"{k} {(a.get(k) or b.get(k)).get('class_type')}: {keys}")
    return out


def cmd_check() -> None:
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    q = queue()
    rows = {}
    for name, m in made.items():
        if "node" not in m:
            continue
        jid, pid = STEPS[name]
        post_frames = sorted((PROJ / "finals" / FID / "processing" / m["post"]["pid"] / "frames").glob("*.png"))
        node_frames = [PROJ / p for p in m["node"]["paths"]]
        nov_frames = sorted((PROJ / "finals" / FID / "processing" / pid / "frames").glob("*.png"))
        pairs = list(zip(m["post"]["jobs"], m["node"]["jobs"]))
        jobs = []
        for a, b in pairs:
            ja, jb = q[a], q[b]
            ra, rb = _recipe(ja), _recipe(jb)
            jobs.append({"post": a, "node": b, "stage": (ja["recipe"].get("step") or {}).get("stage", ja["recipe"].get("preset")),
                         "recipe_equal": ra == rb, "recipe_diff": sorted(k for k in set(ra) | set(rb) if ra.get(k) != rb.get(k)),
                         "prompt_diff": _prompt_diff(_prompt(a), _prompt(b)), "seed": (ja.get("seed"), jb.get("seed"))})
        ua, ub = m["post"]["uploads"], m["node"]["uploads"]
        rows[name] = {"jobs": jobs, "uploads_equal": sorted(ua.values()) == sorted(ub.values()), "uploads": {"post": ua, "node": ub},
                      "node_vs_post": diffs(node_frames, post_frames), "post_vs_november": diffs(post_frames, nov_frames),
                      "node_vs_november": diffs(node_frames, nov_frames), "s": {"post": m["post"]["s"], "node": m["node"]["s"]}}
        log(f"check {name}: {json.dumps({k: v for k, v in rows[name].items() if k != 'uploads'})}")
    (OUT / "check.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")


def cmd_sheet() -> None:
    from PIL import ImageDraw
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    tiles = []
    for name, m in made.items():
        if "node" not in m:
            continue
        i = 80
        row = [("November", PROJ / "finals" / FID / "processing" / STEPS[name][1] / "frames" / f"{i:04d}.png"),
               ("Post today", PROJ / "finals" / FID / "processing" / m["post"]["pid"] / "frames" / f"{i:04d}.png"),
               ("the node", PROJ / m["node"]["paths"][i])]
        tiles.append((name, row))
    w, h = 608, 352
    sheet = Image.new("RGB", (w * 3 + 20, (h + 24) * len(tiles)), (20, 20, 20))
    d = ImageDraw.Draw(sheet)
    for r, (name, row) in enumerate(tiles):
        for c, (label, p) in enumerate(row):
            im = Image.open(p).convert("RGB").resize((w, h))
            sheet.paste(im, (c * (w + 10), r * (h + 24) + 24))
            d.text((c * (w + 10) + 6, r * (h + 24) + 6), f"{name} · {label} · frame {i}", fill=(230, 230, 230))
    sheet.save(OUT / "k4f_sheet.png")
    log(f"sheet: {OUT / 'k4f_sheet.png'}")


if __name__ == "__main__":
    {"run": lambda: (cmd_run(), cmd_check()), "check": cmd_check, "detail": cmd_detail, "sheet": cmd_sheet}[sys.argv[1]]()
