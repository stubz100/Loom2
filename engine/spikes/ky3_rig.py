"""KY3's rig (2026-12-17, D246 / D241): a clip made from a shot's keys through the product path — the Draft's *From keys* starters on E85's
shot A in the scratch copy of stubz001 (keys at 0 / 56 / 112, their pictures E87's *alone* drawings, one seed), the orchestrator on 8799
with the real engine. Two drafts in turn, each run by the graph runner (a node at a time, the GPU node a queue job — one job at a time):

  beats   From keys: Picture to clip on LTX-2.3, each key held at its frame, the words of each gap joined (D245)
  depth   From keys, with the clay's depth: Clip from depth on the scene's depth sequence (E85's case c)
  ltx25   KY3b (D249): From keys with the clip's model LTX-2.5 distilled at 1024 × 576 (E85's case b through the product)

The first failed run stops the script. Frames at 0 / 28 / 56 / 84 / 112 of each clip on a sheet; each clip's mp4 kept.

    orchestrator/.venv/Scripts/python.exe engine/spikes/ky3_rig.py [--cases from_keys,from_keys_depth,ltx25]
"""
from __future__ import annotations

import argparse
import io
import json
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "engine" / "spikes" / "out" / "ky3"
API, TOKEN = "http://127.0.0.1:8799", "rigui"
SHOT = "sht_94031bfa"
WORDS = ("A young woman in a hooded raincoat in a bare grey concrete room, soft daylight; the camera holds still.")
GAPS = ["she crouches on the floor, then slowly rises to stand", "she lifts her right arm and points straight toward the camera", "she holds the point"]
PICK = (0, 28, 56, 84, 112)


def call(method: str, url: str, body: dict | None = None, raw: bool = False):
    req = urllib.request.Request(API + url, method=method, headers={"X-Loom-Token": TOKEN, "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    return data if raw else json.loads(data)


def log(*a) -> None:
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def alone_pictures() -> dict[int, str]:
    """E87's *alone* drawings of shot A (one seed), by key frame."""
    rows = [json.loads(x) for x in (REPO / "engine" / "spikes" / "out" / "e87" / "results.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    r = next(x for x in rows if x["shot"] == "A" and x["case"] == "alone")
    return dict(zip((0, 56, 112), r["assets"]))


def run_draft(case: str) -> tuple[dict, float]:
    starter = "from_keys" if case == "ltx25" else case
    shot = call("GET", f"/story/shots/{SHOT}")
    v = shot["versions"][0]
    shot = call("POST", f"/story/shots/{SHOT}/versions/{v['id']}/draft", {"starter": starter})
    gid = shot["versions"][0]["draft_graph_id"]
    g = call("GET", f"/graphs/{gid}")
    clip = next(n for n in g["nodes"] if n["id"] == "clip")
    clip["props"]["gap_words"] = GAPS
    clip["props"]["prompt" if clip["kind"] == "clip_from_depth" else "prompt_text"] = WORDS
    if case == "ltx25":                                                  # D249: the clip's model LTX-2.5, at its Draft tier
        ltx25 = next(m for m, c in call("GET", "/capabilities")["i2v"]["models"].items() if c["family"] == "ltx25")
        clip["props"].update({"model_id": ltx25, "width": 1024, "height": 576})
    g = call("PUT", f"/graphs/{gid}", {"graph": g, "base": g["revision"]})
    log(starter, gid, clip["kind"], {k: x for k, x in clip["props"].items() if k not in ("gap_words",)}, sorted(clip["inputs"]))
    t0 = time.time()
    call("POST", f"/graphs/{gid}/run")
    while True:
        time.sleep(5)
        r = call("GET", f"/graphs/{gid}/run")
        if not r["running"]:
            break
    plan = call("GET", f"/graphs/{gid}/plan")
    state = {n["id"]: n["state"] for n in plan["nodes"]}
    if r.get("error") or state.get("clip") != "done":
        raise SystemExit(f"{starter}: the run stopped — {r.get('error')} {state}")
    g = call("GET", f"/graphs/{gid}")
    clip = next(n for n in g["nodes"] if n["id"] == "clip")
    take = clip["takes"][clip["picked"] if clip.get("picked") is not None else -1]
    return take["outputs"]["out"], time.time() - t0


def frames(clip_id: str) -> list[Image.Image]:
    c = call("GET", f"/clips/{clip_id}")
    out = []
    for i in PICK:
        k = min(i, int(c["frames"]) - 1)
        out.append(Image.open(io.BytesIO(call("GET", f"/clips/{clip_id}/frames/{k}", raw=True))).convert("RGB"))
    return out


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    shot = call("GET", f"/story/shots/{SHOT}")
    v = shot["versions"][0]
    pics = alone_pictures()
    for k in v["keys"]:                                                  # the keys' pictures: E87's one-seed drawings
        if k["frame"] in pics:
            call("POST", f"/story/shots/{SHOT}/versions/{v['id']}/keys/{k['id']}/picture", {"asset_id": pics[k["frame"]], "edited": False})
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="from_keys,from_keys_depth")
    cases = ap.parse_args().cases.split(",")
    rows = []
    for starter in cases:
        out, secs = run_draft(starter)
        log(starter, "made in", round(secs), "s", out.get("clip_id"), out.get("meta"))
        rows.append((starter, frames(out["clip_id"]), secs))
        if out.get("asset_id"):
            (OUT / f"{starter}.mp4").write_bytes(call("GET", f"/assets/{out['asset_id']}/file", raw=True))
    w = 320
    h = int(w * rows[0][1][0].height / rows[0][1][0].width)
    im = Image.new("RGB", (150 + len(PICK) * (w + 6), 28 + len(rows) * (h + 22)), (24, 24, 28))
    d = ImageDraw.Draw(im)
    d.text((10, 8), "KY3 rig · E85 shot A · From keys (LTX-2.3 beats) and From keys with the clay's depth · frames 0 / 28 / 56 / 84 / 112", fill=(230, 230, 230))
    for i, (name, fr, secs) in enumerate(rows):
        y = 28 + i * (h + 22)
        d.text((10, y + h // 2), f"{name}\n{round(secs)} s", fill=(240, 170, 60))
        for j, (f, img) in enumerate(zip(PICK, fr)):
            im.paste(img.resize((w, h)), (150 + j * (w + 6), y))
            d.text((150 + j * (w + 6) + 4, y + h + 4), f"frame {f}{' · key' if f in (0, 56, 112) else ''}", fill=(200, 200, 200))
    name = "ky3_rig.jpg" if cases == ["from_keys", "from_keys_depth"] else f"ky3_rig_{'_'.join(cases)}.jpg"
    im.save(OUT / name, quality=88)
    log("sheet", OUT / name)


if __name__ == "__main__":
    main()
