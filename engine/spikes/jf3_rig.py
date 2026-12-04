"""JF3 (proto03_rev 03; review J8, J9): a late entrant's Draft nodes on the GPU — E76c's two passers-by (K8e's final on the K7d copy) as a
Layered draft the starter builds, their Animate figure and Matte nodes made again, one job at a time, against K8e's product run.

Before JF3 the starter's Animate node could not know a late entrant's start (its guide is a video), so a re-run performed the figure from
frame 0 on black pose frames; and Matte stitched its batches to every frame of the shot, counting the blank ones before the start.

  plan   (no GPU)  the draft built; each passer's Animate node carries its final layer's start (K8e: 91, 120) and its batches from there;
                   which GPU nodes a run would make (only the passers' four)
  rig    (GPU)     those four made through a private orchestrator on the copy (the engine on 8188, one job at a time; the first failure stops);
                   each job's time and VRAM
  check  (no GPU)  each figure: grey before its start, performed from it; its matte: empty before, the figure after; against K8e's own frames
  sheet  (no GPU)  Draft and K8e side by side around each start

    orchestrator/.venv/Scripts/python.exe engine/spikes/jf3_rig.py plan|rig|check|sheet
Ports 8188 and 8792 must be free. Outputs under engine/spikes/out/jf3/ (git-ignored); the draft is the copy's graph grf_jf3_late."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

from k3d_followed import Records  # noqa: E402
from loom2.catalogue import Catalogue  # noqa: E402
from loom2.finals import FinalStore  # noqa: E402
from loom2.nodegraph import Ctx, Graph, load_graph, plan, run, save_graph  # noqa: E402
from loom2.nodegraph.kinds import animate_figure_recipes, props_of  # noqa: E402
from loom2.nodegraph.starters import build  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

PROJ = ROOT / "engine" / "spikes" / "out" / "k7d" / "proj"
OUT = ROOT / "engine" / "spikes" / "out" / "jf3"
OUT.mkdir(parents=True, exist_ok=True)
WS = Workspace(PROJ)
FID = "fin_0c88ffa2"
GID = "grf_jf3_late"
PASSERS = {"fig_sacw1gbj": "Woman with shopping", "fig_uzxq4e4m": "Man with a newspaper"}
UNDER_TEST = [*PASSERS, *(f"{lid}_matte" for lid in PASSERS)]


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def local() -> Ctx:
    return Ctx(root=PROJ, backend=Records(Catalogue(WS), WS))


def final():
    return FinalStore(WS).get(FID)


def draft(fresh: bool) -> Graph:
    """The Layered draft as the starter builds it from K8e's final; `fresh`: the passers' Animate and Matte nodes without their takes."""
    g = Graph.model_validate({"id": GID, "name": "JF3 late entrants", "nodes": [n.model_dump() for n in build(WS, local(), None, "layered", "", final())]})
    if fresh:
        for nid in UNDER_TEST:
            g.node(nid).takes, g.node(nid).picked = [], None
    return g


def cmd_plan() -> None:
    f = final()
    g = draft(fresh=True)
    starts = {x.id: x.start for x in f.layers if x.kind == "figure"}
    for lid, name in PASSERS.items():
        n = g.node(lid)
        p = props_of(n)
        guide = g.node(n.inputs["guide"].node)
        batches = animate_figure_recipes(p, {"guide": _guide_value(guide)}, {"reference": "ast_r", "guide": "ast_g"})
        log(f"{name}: final layer start {starts[lid]}, node start {p.start}, {len(batches)} batch(es) of {[b['frames'] for b in batches]} frames")
        assert p.start == starts[lid], "the starter did not carry the layer's start"
    others = [x for x in starts if x not in PASSERS]
    log(f"the other figures' start on their nodes: {[props_of(g.node(x)).start for x in others]} (None: not late)")
    owed = [pl.node.id for pl in plan(g, local()) if pl.gpu and pl.state != "done"]
    log(f"GPU nodes a run makes: {owed}")
    assert sorted(owed) == sorted(UNDER_TEST), "a run would make more than the passers' four GPU nodes"


def _guide_value(node):
    from loom2.nodegraph import KINDS
    return KINDS[node.kind].make(local(), props_of(node), {}, PROJ)[0]["out"]


def cmd_rig() -> None:
    import e28_props as P
    from k0_graph import HttpBackend
    from k5e_rig import JobVram, port_busy

    class Backend(HttpBackend):
        def asset_record(self, aid: str) -> dict:
            return self.P.api("GET", f"/assets/{aid}")

        def asset_path(self, aid: str) -> Path:
            return PROJ / self.P.api("GET", f"/assets/{aid}")["path"]

    for port, what in ((8188, "the engine"), (8792, "the rig's orchestrator")):
        if port_busy(port):
            raise SystemExit(f"port {port} is busy — {what}; one GPU job at a time")
    P.OUT = OUT
    app = P.App(PROJ)
    vram = JobVram(P)
    vram.start()
    try:
        g = draft(fresh=True)
        save_graph(PROJ, g)
        t0 = time.time()
        rep = run(g, Ctx(root=PROJ, backend=Backend(P)), lambda x: save_graph(PROJ, x), log=log)
        jobs = {j["id"]: j for j in P.api("GET", "/jobs")["items"]}
        g = load_graph(PROJ, GID)
        rows = []
        for nid in UNDER_TEST:
            t = g.node(nid).takes[-1]
            for jid in t.job_ids or []:
                j = jobs.get(jid, {})
                rows.append({"node": nid, "job": jid, "kind": (j.get("recipe") or {}).get("kind"), "frames": (j.get("recipe") or {}).get("frames"),
                             "status": j.get("status"), "wall_s": j.get("wall_s"), "vram_peak_gb": vram.peak.get(jid)})
        res = {"s": round(time.time() - t0, 1), "made": getattr(rep, "made", None), "jobs": rows}
        (OUT / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
        for r in rows:
            log(f"  {r['node']}: {r['kind']} {r['frames'] or ''} {r['status']} {r['wall_s']} s, VRAM peak {r['vram_peak_gb']} GB")
        log(f"rig: {res['s']} s")
    finally:
        vram.stop.set()
        app.close()


def _arr(p: Path, mode: str = "RGB") -> np.ndarray:
    with Image.open(p) as im:
        return np.asarray(im.convert(mode))


def cmd_check() -> None:
    f, store, g = final(), FinalStore(WS), load_graph(PROJ, GID)
    res = json.loads((OUT / "results.json").read_text(encoding="utf-8")) if (OUT / "results.json").is_file() else {}
    res["check"] = {}
    for lid, name in PASSERS.items():
        start = props_of(g.node(lid)).start
        frames = [PROJ / p for p in g.node(lid).takes[-1].outputs["out"].paths]
        masks = [PROJ / p for p in g.node(f"{lid}_matte").takes[-1].outputs["out"].paths]
        grey_before = all(float(_arr(p).std()) < 1.0 and abs(float(_arr(p).mean()) - 128) < 2 for p in frames[:start])
        performed = sum(float(_arr(p).std()) > 5.0 for p in frames[start:])
        empty_before = all(int(_arr(p, "L").max()) == 0 for p in masks[:start])
        on = [i for i, p in enumerate(masks) if int(_arr(p, "L").max()) > 127]
        k8e = sorted(store.matte_dir(FID, lid).glob("*.png"))
        ious = []
        for i in range(start, f.frames):
            a, b = _arr(masks[i], "L") > 127, (_arr(k8e[i], "L") > 127) if i < len(k8e) else None
            if b is not None and (a | b).any():
                ious.append(float((a & b).sum() / (a | b).sum()))
        row = {"name": name, "start": start, "frames": len(frames), "masks": len(masks), "grey_before": grey_before,
               "performed_from_start": f"{performed}/{f.frames - start}", "matte_empty_before": empty_before,
               "matte_first_on": on[0] if on else None, "matte_on": f"{sum(1 for i in on if i >= start)}/{f.frames - start}",
               "iou_vs_k8e_mean": round(float(np.mean(ious)), 3) if ious else None, "iou_vs_k8e_min": round(float(np.min(ious)), 3) if ious else None}
        res["check"][lid] = row
        log(f"{name}: {json.dumps(row)}")
    (OUT / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")


def cmd_sheet() -> None:
    f, store, g = final(), FinalStore(WS), load_graph(PROJ, GID)
    w, h = 424, 240
    sheet = Image.new("RGB", (190 + 5 * (w + 6), 4 * (h + 6) + 30), (24, 24, 24))
    d = ImageDraw.Draw(sheet)
    r = 0
    for lid, name in PASSERS.items():
        start = props_of(g.node(lid)).start
        picks = [start - 1, start, start + (f.frames - start) // 3, start + 2 * (f.frames - start) // 3, f.frames - 1]
        frames = [PROJ / p for p in g.node(lid).takes[-1].outputs["out"].paths]
        masks = [PROJ / p for p in g.node(f"{lid}_matte").takes[-1].outputs["out"].paths]
        k8e_f, k8e_m = sorted(store.frames_dir(FID, lid).glob("*.png")), sorted(store.matte_dir(FID, lid).glob("*.png"))
        for label, fs, ms in ((f"{name}\nDraft (JF3)", frames, masks), (f"{name}\nK8e (Process)", k8e_f, k8e_m)):
            d.text((8, 30 + r * (h + 6) + h // 2 - 10), label, fill=(225, 225, 225))
            for c, i in enumerate(picks):
                im = Image.open(fs[i]).convert("RGB")
                m = Image.open(ms[i]).convert("L").resize(im.size)
                tint = Image.new("RGB", im.size, (240, 166, 58))
                im = Image.composite(Image.blend(im, tint, 0.45), im, m.point(lambda v: 255 if v > 127 else 0))
                sheet.paste(im.resize((w, h)), (190 + c * (w + 6), 30 + r * (h + 6)))
                if r % 2 == 0:
                    d.text((190 + c * (w + 6) + 4, 8 + r * (h + 6)), f"frame {i}{' (before its start)' if c == 0 else ''}", fill=(225, 225, 225))
            r += 1
    sheet.save(OUT / "jf3_sheet.jpg", quality=88)
    log(f"sheet: {OUT / 'jf3_sheet.jpg'}")


if __name__ == "__main__":
    {"plan": cmd_plan, "rig": cmd_rig, "check": cmd_check, "sheet": cmd_sheet}[sys.argv[1]]()
