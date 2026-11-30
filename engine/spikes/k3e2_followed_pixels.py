"""K3e-2 (D210, proto03 13): Followed's Layered shot composed by its draft — on the CPU only. Shot v1's draft (fin_92d559c1: the plate,
the shadows, three performed figures and their mattes, all made) is built by the Layered starter, its CPU nodes run (the scene passes, the
silhouettes, the actors' union, Shade, the three Overs; no job is queued — every GPU node is made), and the shot's frames are compared with
the assembly's own frames for the same final (`final_assembly.assemble_frames`, at the final's rate — its clip is conformed to 24 fps by
RIFE, so it is not compared frame by frame). The draft's working files go under `graphs/grf_k3e2check/`, the assembly's under
`_temp/k3e2check/`; both are removed after.

    orchestrator/.venv/Scripts/python.exe engine/spikes/k3e2_followed_pixels.py [--project engine/spikes/out/e76/proj] [--keep]
"""
from __future__ import annotations

import argparse
import shutil
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "orchestrator"))
sys.path.insert(0, str(Path(__file__).parent))

from k3d_followed import Records  # noqa: E402
from loom2.catalogue import Catalogue  # noqa: E402
from loom2.nodegraph import Ctx, Graph, plan, run  # noqa: E402
from loom2.nodegraph.starters import build, final_of  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", default=str(ROOT / "engine" / "spikes" / "out" / "e76" / "proj"))
    ap.add_argument("--shot", default="sht_9c8ebc78")
    ap.add_argument("--version", default="v1")
    ap.add_argument("--keep", action="store_true")
    ap.add_argument("--sample", default=None, help="a PNG of one frame: the draft's beside the assembly's")
    a = ap.parse_args()
    ws = Workspace(Path(a.project))
    ctx = Ctx(root=ws.path, backend=Records(Catalogue(ws), ws))
    s = next(x for x in StoryStore(ws).shots() if x.id == a.shot)
    v = s.version(a.version)
    final = final_of(ws, s.id, v)
    nodes = build(ws, ctx, v, "layered", v.words, final)
    g = Graph.model_validate({"id": "grf_k3e2check", "name": "check", "nodes": [n.model_dump() for n in nodes]})
    gpu_owed = [p.node.id for p in plan(g, ctx) if p.gpu and p.state != "done"]
    print(f"{s.name} {v.id} from {final.id}: {len(nodes)} nodes, GPU nodes not made: {gpu_owed or 'none'}")
    t0 = time.time()
    try:
        rep = run(g, ctx, lambda x: None, gpu=False, log=lambda m: None)
        print(f"ran on the CPU in {time.time() - t0:.0f} s:", ", ".join(f"{r['node']} {r['state']}" for r in rep if r["state"] != "kept"))
        last = [n for n in nodes if n.kind == "over"][-1]
        shot = g.node(last.id).takes[-1].outputs["out"]
        print("the figures' feet moved by:", {n.id: g.node(n.id).takes[-1].outputs["out"].meta.get("offset") for n in nodes if n.kind == "over"},
              "· the assembly's:", (final.assembly or {}).get("offsets_px"))
        from loom2.final_assembly import assemble_frames
        from loom2.finals import FinalStore
        t1 = time.time()
        done = assemble_frames(FinalStore(ws), final, ws.path / "_temp" / "k3e2check")
        print(f"the assembly ran in {time.time() - t1:.0f} s, its offsets {done['offsets_px']}, its stack {done['stack']}")
        theirs_p = sorted((ws.path / "_temp" / "k3e2check").glob("*.png"))
        n = min(len(shot.paths), len(theirs_p))
        diffs = []
        for i in range(n):
            mine = np.asarray(Image.open(ws.path / shot.paths[i]).convert("RGB"), np.int16)
            theirs = np.asarray(Image.open(theirs_p[i]).convert("RGB"), np.int16)
            if mine.shape != theirs.shape:
                print(f"frame {i}: sizes differ {mine.shape} vs {theirs.shape}")
                return 1
            d = np.abs(mine - theirs)
            diffs.append((int(d.max()), float(d.mean()), float((d > 2).mean())))
        mx = max(x[0] for x in diffs)
        mean = sum(x[1] for x in diffs) / n
        over2 = max(x[2] for x in diffs)
        print(f"against the assembly's frames: {n} compared — max |Δ| {mx}, mean |Δ| {mean:.3f}, "
              f"the most of a frame off by more than 2: {over2 * 100:.2f} %")
        if a.sample:
            i = n // 2
            l, r = Image.open(ws.path / shot.paths[i]).convert("RGB"), Image.open(theirs_p[i]).convert("RGB")
            both = Image.new("RGB", (l.width * 2 + 8, l.height), (40, 40, 40))
            both.paste(l, (0, 0))
            both.paste(r, (l.width + 8, 0))
            both.save(a.sample)
            print("sample frame", i, "→", a.sample)
        return 0
    finally:
        if not a.keep:
            shutil.rmtree(ws.path / "graphs" / "grf_k3e2check", ignore_errors=True)
            shutil.rmtree(ws.path / "_temp" / "k3e2check", ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())
