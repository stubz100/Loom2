"""K0 (D210, proto03 07): the go / no-go — E77's crowd on grey, rebuilt as a node graph with no crowd code, run through the product's queue.

The graph is content (`engine/spikes/k0/e77.graph.json`): three scene passes of E77's finals, three frames, three Redraws (Klein), one Clip from
depth (LTX-2.3 on the walkers' depth, the two later stills held at their frames), one Matte (BiRefNet subject), a Mask from depth and an Over
onto the built street. `loom2.nodegraph` knows none of those words (G7; its test checks).

  cpu     (no GPU)  the CPU nodes on E77's own clip and matte: their cut-out must equal E77's `crowd_cut/` bit for bit
  rig     (GPU)     the whole graph through a private orchestrator on E76's spike copy, one job at a time; then `check`
  check   (no GPU)  the jobs' ComfyUI prompts against E77's (ids mapped), the inputs' bytes, the outputs' pixels against E77's
  again   (no GPU)  the graph run again: nothing is made; then a property changed: exactly what it feeds shows stale
  sheet   (no GPU)  E77 and K0 side by side, frames 0 / 80 / 160

    orchestrator/.venv/Scripts/python.exe engine/spikes/k0_graph.py cpu|rig|check|again|sheet
Outputs under engine/spikes/out/k0/ (git-ignored).
"""
from __future__ import annotations

import json
import re
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

from loom2.nodegraph import KINDS, Ctx, Graph, Value, load_graph, plan, run, save_graph  # noqa: E402
from loom2.nodegraph.kinds import files, props_of  # noqa: E402

OUT = ROOT / "engine" / "spikes" / "out" / "k0"
OUT.mkdir(parents=True, exist_ok=True)
PROJ = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
E77_OUT = ROOT / "engine" / "spikes" / "out" / "e77"
K0 = ROOT / "engine" / "spikes" / "k0"
GID = "grf_k0_e77"
FX = json.loads((K0 / "e77_jobs.json").read_text(encoding="utf-8"))
GPU_NODES = ("still0", "still80", "still160", "clip", "matte")


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def record(row: dict) -> None:
    with (OUT / "results.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def graph() -> Graph:
    """The project's copy of the graph (its takes live there); made from the content file the first time."""
    from loom2.fsio import StateError
    try:
        return load_graph(PROJ, GID)
    except StateError:
        g = Graph.model_validate(json.loads((K0 / "e77.graph.json").read_text(encoding="utf-8")))
        save_graph(PROJ, g)
        return g


def diff(a: Path, b: Path) -> dict:
    with Image.open(a) as x, Image.open(b) as y:
        if x.size != y.size or x.mode != y.mode:
            return {"same_size": False, "a": [x.size, x.mode], "b": [y.size, y.mode]}
        p, q = np.asarray(x, np.float32), np.asarray(y, np.float32)
    d = np.abs(p - q)
    mse = float((d ** 2).mean())
    return {"identical": bool(d.max() == 0), "max": float(d.max()), "mean": round(float(d.mean()), 4),
            "psnr": None if mse == 0 else round(10 * np.log10(255 ** 2 / mse), 2)}


def diffs(pairs: list[tuple[Path, Path]]) -> dict:
    ds = [diff(a, b) for a, b in pairs]
    return {"frames": len(ds), "identical": sum(1 for d in ds if d.get("identical")), "max": max(d.get("max", 999) for d in ds),
            "mean": round(float(np.mean([d.get("mean", 999) for d in ds])), 4),
            "psnr_min": min((d["psnr"] for d in ds if d.get("psnr") is not None), default=None)}


# ---- cpu: the CPU nodes on E77's own clip and matte -------------------------------------------------------------------------------------

def cpu() -> None:
    g, ctx = graph(), Ctx(root=PROJ)
    here = PROJ / "graphs" / GID / "_cpu_check"                                  # a take's files live in the project
    depth, _ = KINDS["scene_pass"].make(ctx, props_of(g.node("depth")), {}, here)
    street, _ = KINDS["scene_pass"].make(ctx, props_of(g.node("street")), {}, here)
    cid = FX["jobs"]["clip"]["outputs"]["clip_id"]
    from loom2.clips import ClipStore
    from loom2.workspace import Workspace
    cs = ClipStore(Workspace(PROJ))
    clip = Value(type="clip", clip_id=cid, paths=[cs.frame_path(cid, i).relative_to(PROJ).as_posix() for i in range(cs.get(cid).frames)])
    matte = Value(type="mask", paths=[p.relative_to(PROJ).as_posix() for p in sorted((cs.dir(cid) / "matte").glob("*.png"))])
    t0 = time.time()
    region, _ = KINDS["mask_from_depth"].make(ctx, props_of(g.node("region")), {"depth": depth["out"]}, here / "region")
    over, _ = KINDS["over"].make(ctx, props_of(g.node("over")), {"fg": clip, "bg": street["out"], "matte": matte, "region": region["out"]}, here / "over")
    pairs = list(zip(files(ctx, over["cut"]), sorted((E77_OUT / "crowd_cut").glob("*.png"))))
    row = {"what": "K0 cpu: Mask from depth + Over on E77's clip and matte vs E77's crowd_cut", "s": round(time.time() - t0, 1), **diffs(pairs)}
    record(row)
    log(f"cpu: {row}")


# ---- rig: the graph through the product's queue ------------------------------------------------------------------------------------------

class HttpBackend:
    """The orchestrator's HTTP API: an import is /assets/import, a job is /jobs, one at a time; the first failure pauses the queue."""

    def __init__(self, P):
        self.P = P

    def import_file(self, path: Path) -> dict:
        return self.P.api("POST", "/assets/import", {"paths": [str(path)], "suite": "stage"})["items"][0]

    def run_job(self, recipe: dict) -> dict:
        from e73_plate_keys import Vram
        v = Vram()
        v.start()
        t0 = time.time()
        try:
            jid = self.P.api("POST", "/jobs", {"recipe": recipe})["jobs"][0]["id"]
            j = self.P.wait_job(jid, timeout=3600)
        finally:
            v.stop.set()
        row = {"what": f"K0 job {recipe['kind']}", "job": jid, "status": j["status"], "s": round(time.time() - t0, 1), "vram_peak_gb": round(v.peak, 2),
               "wall_s": j.get("wall_s"), "error": j.get("error")}
        record(row)
        log(f"job: {row}")
        if j["status"] != "done":
            try:
                self.P.api("POST", "/queue/pause")
            except Exception:  # noqa: BLE001
                pass
            raise RuntimeError(f"{recipe['kind']} {jid} {j['status']}: {j.get('error')} — the queue paused, stopping (one GPU job at a time)")
        return {**j, "vram_peak_gb": round(v.peak, 2)}

    def asset_path(self, asset_id: str) -> Path:
        return PROJ / self.P.api("GET", f"/assets/{asset_id}")["path"]


def rig() -> None:
    import e28_props as P
    P.OUT = OUT
    g = graph()
    app = P.App(PROJ)
    t0 = time.time()
    try:
        rep = run(g, Ctx(root=PROJ, backend=HttpBackend(P)), log=log)
    finally:
        app.close()
    made = [r for r in rep if r["state"] == "made"]
    row = {"what": "K0 rig: E77 as a graph", "s": round(time.time() - t0, 1), "made": len(made), "jobs": sum(len(r.get("job_ids", [])) for r in made),
           "gpu_s": round(sum(r["seconds"] for r in made if r["node"] in GPU_NODES), 1),
           "vram_peak_gb": max((r.get("vram_peak_gb") or 0) for r in made) if made else None}
    record(row)
    log(f"rig: {row}")
    check()


# ---- check: prompts, inputs, pixels ------------------------------------------------------------------------------------------------------

IDS = re.compile(r"\b(ast|job|clp)_[0-9a-f]{8}\b")


def _prompt(jid: str) -> dict:
    return json.loads((PROJ / "jobs" / "graphs" / f"{jid}.json").read_text(encoding="utf-8"))


def _norm(x):
    return json.loads(IDS.sub(lambda m: f"{m.group(1)}_<id>", json.dumps(x, sort_keys=True)))


def _asset(aid: str) -> dict:
    import sqlite3
    con = sqlite3.connect(PROJ / "catalogue.sqlite")
    try:
        m = con.execute("select manifest from assets where id=?", (aid,)).fetchone()
    finally:
        con.close()
    return json.loads(m[0])


def check() -> None:
    g, ctx = graph(), Ctx(root=PROJ)
    takes = {n.id: n.takes[-1] for n in g.nodes if n.takes}
    out: dict = {"what": "K0 check: the graph's jobs vs E77's"}
    for nid in GPU_NODES:
        t = takes.get(nid)
        if t is None:
            out[nid] = "not made"
            continue
        mine, e77 = _prompt(t.job_ids[0]), _prompt(FX["jobs"][nid]["job_id"])
        same = _norm(mine) == _norm(e77)
        out[nid] = {"prompt_equal_ids_mapped": same}
        if not same:
            a, b = _norm(mine), _norm(e77)
            out[nid]["differ"] = sorted(k for k in set(a) | set(b) if a.get(k) != b.get(k))
    for nid, frame in (("still0", 0), ("still80", 80), ("still160", 160)):          # the clay frame each Redraw imported: the same bytes
        t = takes.get(nid)
        if t:
            j = json.loads(json.dumps(_prompt(t.job_ids[0])))
            name = next(n["inputs"]["image"] for n in j.values() if n["class_type"] == "LoadImage")
            aid = IDS.search(name).group(0)
            e77_in = FX["jobs"][nid]["recipe"]["passes"]["clay"]
            out[nid]["input_bytes_equal"] = _asset(aid)["sha256"] == FX["inputs"][e77_in]
    if takes.get("clip"):
        j = _prompt(takes["clip"].job_ids[0])
        gname = next(n["inputs"]["file"] for n in j.values() if n["class_type"] == "LoadVideo")
        out["clip"]["guide_bytes_equal"] = _asset(IDS.search(gname).group(0))["sha256"] == FX["inputs"][FX["jobs"]["clip"]["recipe"]["guide"]["asset_id"]]
    for nid in ("still0", "still80", "still160"):
        if takes.get(nid):
            e77_aid = FX["jobs"][nid]["outputs"]["asset_ids"][0]
            out[nid]["pixels"] = diff(PROJ / takes[nid].outputs["out"].paths[0], PROJ / _asset(e77_aid)["path"])
    from loom2.clips import ClipStore
    from loom2.workspace import Workspace
    cs = ClipStore(Workspace(PROJ))
    e77_clip = FX["jobs"]["clip"]["outputs"]["clip_id"]
    if takes.get("clip"):
        out["clip"]["pixels"] = diffs([(PROJ / p, cs.frame_path(e77_clip, i)) for i, p in enumerate(takes["clip"].outputs["out"].paths)])
    if takes.get("matte"):
        out["matte"]["pixels_vs_e77_clip_matte"] = diffs(list(zip(files(ctx, takes["matte"].outputs["out"]), sorted((cs.dir(e77_clip) / "matte").glob("*.png")))))
    if takes.get("over"):
        out["over"] = {"cut_vs_e77_crowd_cut": diffs(list(zip(files(ctx, takes["over"].outputs["cut"]), sorted((E77_OUT / "crowd_cut").glob("*.png")))))}
    record(out)
    log(f"check: {json.dumps(out, ensure_ascii=False)}")


# ---- again: nothing runs twice; a change shows stale where it reaches ---------------------------------------------------------------------

def again() -> None:
    g = graph()
    rep = run(g, Ctx(root=PROJ, backend=None), save=lambda x: None, log=log)       # no backend: a GPU node that wanted to run would show
    kept = sum(1 for r in rep if r["state"] == "kept")
    g.node("matte").props["threshold"] = 0.3                                       # not saved: a what-if
    stale_matte = [p.node.id for p in plan(g, Ctx(root=PROJ)) if p.state != "done"]
    g = graph()
    g.node("still80").props["seed"] = 78
    stale_still = [p.node.id for p in plan(g, Ctx(root=PROJ)) if p.state != "done"]
    row = {"what": "K0 again", "nodes": len(rep), "kept": kept, "made": sum(1 for r in rep if r["state"] == "made"),
           "matte_threshold_changed_stale": stale_matte, "still80_seed_changed_stale": stale_still}
    record(row)
    log(f"again: {row}")


# ---- sheet --------------------------------------------------------------------------------------------------------------------------------

def sheet() -> None:
    from loom2.clips import ClipStore
    from loom2.workspace import Workspace
    g = graph()
    t = {n.id: n.takes[-1] for n in g.nodes if n.takes}
    cs = ClipStore(Workspace(PROJ))
    e77_clip = FX["jobs"]["clip"]["outputs"]["clip_id"]
    pick = [0, 80, 160]
    rows = [("E77 (product): the crowd on grey", [cs.frame_path(e77_clip, i) for i in pick]),
            ("K0 (graph): the crowd on grey", [PROJ / t["clip"].outputs["out"].paths[i] for i in pick]),
            ("E77: the cut-out over black", [E77_OUT / "crowd_cut" / f"{i:04d}.png" for i in pick]),
            ("K0: Over's cut-out over black", [PROJ / t["over"].outputs["cut"].paths[i] for i in pick]),
            ("K0: Over onto the built street", [PROJ / t["over"].outputs["out"].paths[i] for i in pick])]
    tw, th = 512, 288
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(rows)), (18, 18, 20))
    for r, (name, ps) in enumerate(rows):
        for c, p in enumerate(ps):
            with Image.open(p) as im:
                if im.mode == "RGBA":
                    bg = Image.new("RGB", im.size)
                    bg.paste(im, mask=im.split()[3])
                    im = bg
                sh.paste(im.convert("RGB").resize((tw, th), Image.LANCZOS), (c * tw, r * (th + 22) + 22))
        ImageDraw.Draw(sh).text((6, r * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))}", fill=(235, 235, 235))
    sh.save(OUT / "k0_sheet.jpg", quality=88)
    log(f"sheet: {OUT / 'k0_sheet.jpg'}")


if __name__ == "__main__":
    sys.exit({"cpu": cpu, "rig": rig, "check": check, "again": again, "sheet": sheet}[sys.argv[1]]() or 0)
