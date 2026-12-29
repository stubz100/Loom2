"""Wave 2 of proto05, step 2c (D295): does one click find a whole person or thing? SAM 3 through the product path on the trial's eight
keyframes (`engine/spikes/out/t2/ways/<n>_C.png`), one job at a time (D97), in a project of its own.

    serve            the orchestrator on the rig's port (Ctrl+C or `stop` ends it)
    run              every thing in three ways: one click on its middle, three clicks (head, middle, foot), a box around it; `--passes 1` keeps
                     SAM 3 to the pass that sees the click (its later passes see only the mask), `--words person` finds every one by a word
    sheet            the outlines drawn over the pictures

`WHOLE` was written by eye before the run: the box each whole thing fills. An outline whose own box overlaps it by 70 % or more counts as the
whole thing; the mark was set before the run and is not moved after it."""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts"), str(ROOT / "orchestrator")]
import t2_consistency_rig as t2  # noqa: E402

OUT = ROOT / "engine/spikes/out/pick"
PICTURES = ROOT / "engine/spikes/out/t2/ways"
MARK = 0.7
# keyframe → what: the box of the whole thing, then its head, middle and foot, all as parts of the picture
WHOLE: dict[int, dict[str, tuple[list[float], list[tuple[float, float]]]]] = {
    1: {"her": ([.165, .13, .30, 1], [(.25, .24), (.235, .5), (.225, .88)]), "him": ([.66, .16, .865, 1], [(.74, .28), (.76, .5), (.74, .85)])},
    2: {"her": ([.6875, .13, .825, 1], [(.755, .25), (.76, .6), (.75, .87)]), "him": ([.12, .14, .455, 1], [(.25, .25), (.23, .5), (.22, .82)])},
    3: {"her": ([.11, .1, .405, 1], [(.25, .22), (.23, .5), (.25, .75)]), "him": ([.53, .22, .73, 1], [(.625, .33), (.62, .52), (.62, .8)])},
    4: {"her": ([.23, .055, .405, .87], [(.30, .2), (.32, .5), (.33, .75)]), "him": ([.545, .11, .80, .95], [(.69, .29), (.68, .5), (.65, .78)])},
    5: {"him": ([.48, .12, .81, 1], [(.64, .28), (.655, .55), (.66, .9)])},
    6: {"her": ([.275, .13, .418, 1], [(.35, .25), (.35, .5), (.35, .82)]), "him": ([.465, .055, .85, 1], [(.64, .12), (.66, .55), (.66, .97)])},
    7: {"her": ([.175, 0, .325, 1], [(.265, .25), (.25, .6), (.235, .85)]), "him": ([.62, .115, .88, 1], [(.76, .31), (.77, .53), (.75, .8)]),
        "pump": ([.41, 0, .62, .98], [(.535, .08), (.535, .65), (.54, .37)])},
    8: {"her": ([.525, .275, .77, .99], [(.62, .4), (.66, .55), (.63, .8)]), "him": ([.21, .08, .43, .93], [(.325, .2), (.325, .4), (.32, .7)]),
        "pump": ([.08, .02, .25, .9], [(.175, .1), (.165, .55), (.198, .33)])},
}


def overlap(a: list[float], b: list[float]) -> float:
    w, h = min(a[2], b[2]) - max(a[0], b[0]), min(a[3], b[3]) - max(a[1], b[1])
    both = max(0.0, w) * max(0.0, h)
    return both / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - both)


def find(doc: dict, tool: str, way: str, box: list[float], pts: list[tuple[float, float]], **more) -> tuple[np.ndarray, dict]:
    w, h = doc["w"], doc["h"]
    points = [{"x": round(x * w), "y": round(y * h), "label": 1} for x, y in ([pts[1]] if way == "one" else pts)]
    recipe = {"kind": "segment", "model_id": tool, "mode": "box" if way == "box" else "points", "text": "", "points": [] if way == "box" else points,
              "box": [round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h)] if way == "box" else None, "op": "replace", "seeds": [0], **more}
    j = t2.wait(t2.api("POST", f"/documents/{doc['id']}/ai", {"recipe": recipe, "stage": False})["jobs"][0]["id"])
    return np.frombuffer(t2.api("GET", f"/documents/{doc['id']}/selection", raw=True), np.uint8).reshape(h, w), j


def serve(a) -> int:
    from loom2.workspace import Workspace
    if not (OUT / "proj" / "project.json").exists():
        Workspace.create(OUT / "proj", name="pick rig")
    return t2.serve(argparse.Namespace(project=str(OUT / "proj"), state=str(OUT / "state_dir")))


def run(a) -> int:
    caps = t2.api("GET", "/capabilities")
    tool = next(k for k, v in caps["tools"].items() if "points" in (v["recipes"].get("segment") or []))
    rows = []
    docs = {}
    for n in WHOLE:
        aid = t2.api("POST", "/assets/import", {"paths": [str(PICTURES / f"{n}_C.png")]})["items"][0]["id"]
        docs[n] = t2.api("POST", "/documents", {"from_asset": aid, "name": f"pick {n}"})
    more = {} if a.passes is None else {"refine_iterations": a.passes}          # none: what loom2 itself starts with
    tag = "" if a.passes is None else f"_p{a.passes}"
    if a.words:
        for n in WHOLE:
            m, _ = find(docs[n], tool, "one", *WHOLE[n]["him"], mode="text", text=a.words, **more)
            Image.fromarray(m).save(OUT / f"{n}_words{tag}.png")
        return 0
    for way in a.ways:
        for n, things in WHOLE.items():
            for what, (box, pts) in things.items():
                print(f"{way} · {n} {what}", flush=True)
                m, j = find(docs[n], tool, way, box, pts, **more)
                Image.fromarray(m).save(OUT / f"{n}_{what}_{way}{tag}.png")
                ys, xs = np.nonzero(m > 127)
                h, w = m.shape
                got = [float(xs.min() / w), float(ys.min() / h), float((xs.max() + 1) / w), float((ys.max() + 1) / h)] if len(xs) else [0, 0, 0, 0]
                rows.append({"way": way, "n": n, "what": what, "box": [round(v, 3) for v in got], "overlap": round(overlap(got, box), 3) if len(xs) else 0.0,
                             "covers": round(float((m > 127).mean()), 4), "s": j.get("wall_s"), "gb": j.get("vram_peak_gb")})
                (OUT / f"results{tag}.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    for way in a.ways:
        r = [x for x in rows if x["way"] == way]
        s = sorted(x["s"] or 0 for x in r)
        print(f"{way}: whole {sum(x['overlap'] >= MARK for x in r)} of {len(r)} · seconds {s[len(s) // 2]} in the middle, {s[-1]} at most · not whole: "
              + ", ".join(f"{x['n']} {x['what']} {x['overlap']}" for x in r if x["overlap"] < MARK), flush=True)
    return 0


def sheet(a) -> int:
    W, H = 480, 270
    COLOUR = {"her": (255, 60, 60), "him": (60, 160, 255), "pump": (80, 230, 90)}
    for way in a.ways:
        out = Image.new("RGB", (W * 4, H * 2), (20, 20, 20))
        for i, (n, things) in enumerate(WHOLE.items()):
            im = np.asarray(Image.open(PICTURES / f"{n}_C.png").convert("RGB")).astype(np.float32) * 0.55
            for what in things:
                m = (np.asarray(Image.open(OUT / f"{n}_{what}_{way}{a.tag}.png")).astype(np.float32) / 255)[..., None]
                im = im * (1 - m * 0.5) + np.array(COLOUR[what], np.float32) * m * 0.5 + im * m * 0.4
            out.paste(Image.fromarray(im.clip(0, 255).astype(np.uint8)).resize((W, H)), ((i % 4) * W, (i // 4) * H))
        out.save(OUT / f"sheet_{way}{a.tag}.jpg", quality=88)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve").set_defaults(f=serve)
    p = sub.add_parser("run"); p.add_argument("--passes", type=int, default=None); p.add_argument("--words", default=""); p.add_argument("--ways", nargs="+", default=["one", "three", "box"]); p.set_defaults(f=run)
    p = sub.add_parser("sheet"); p.add_argument("--tag", default=""); p.add_argument("--ways", nargs="+", default=["one", "three", "box"]); p.set_defaults(f=sheet)
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    t0 = time.time()
    r = a.f(a)
    print(f"{a.cmd}: {time.time() - t0:.0f} s")
    return r


if __name__ == "__main__":
    raise SystemExit(main())
