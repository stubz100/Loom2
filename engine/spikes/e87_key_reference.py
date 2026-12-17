"""E87 (2026-12-17, proto04_keys, after KY2's rig): does the first drawn key, given as a reference, keep the look across a shot's keys?

KY2's rig drew E85's shot A key by key with the Still's form: each key kept its clay pose and framing, but the room and the coat changed
between keys (boxes appeared, the coat went from black to grey) — a key drawn alone does not know the others. Three ways, on E85's three
shots in the scratch copy of stubz001 (keys at 0 / 56 / 112, taken by `scratchpad/e87/keys.mjs`), every job with the same seed:

  alone   each key drawn alone (KY2 as built)
  first   key 0 drawn alone; keys 56 and 112 with key 0's picture as an extra reference ("the same woman, coat and room as this picture")
  chain   key 0 alone; key 56 as in `first`; key 112 with key 56's picture (the one before it)

Each job goes through the product's own path (POST /jobs, `origin.surface = shot_key`, so each picture lands on its key as a version) on the
orchestrator at 8799 with the real engine; one job at a time, the first failed job stops the run. Scored by eye on a sheet per shot, and by
two numbers against key 0's picture: the room (the mean difference of the pixels outside the figure's mask, 96 × 54, 0–255) and the coat
(the distance between the figure's median colours). Writes `engine/spikes/out/e87/` (results.jsonl, sheets).

    orchestrator/.venv/Scripts/python.exe engine/spikes/e87_key_reference.py [--shots A,B,C]
"""
from __future__ import annotations

import argparse
import io
import json
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "engine" / "spikes" / "out" / "e87"
API, TOKEN = "http://127.0.0.1:8799", "rigui"
SHOTS = {"A": "sht_94031bfa", "B": "sht_a4234517", "C": "sht_f2937e06"}
SEED = 20261217
LOOK = "a young woman in a hooded raincoat with a sneaky look and piercing eyes, in a bare grey concrete room, soft daylight"
NOTE = "the same woman, the same coat and the same room as in this picture"
SW, SH = 96, 54


def call(method: str, url: str, body: dict | None = None, raw: bool = False):
    req = urllib.request.Request(API + url, method=method, headers={"X-Loom-Token": TOKEN, "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    return data if raw else json.loads(data)


def image(aid: str) -> Image.Image:
    return Image.open(io.BytesIO(call("GET", f"/assets/{aid}/file", raw=True))).convert("RGB")


def log(*a) -> None:
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def template() -> dict:
    """The Still's recipe as KY2's rig sent it (model, encoder, method, the figure's mentions, size) — the newest shot-key job's."""
    jobs = call("GET", "/jobs?limit=200")
    items = jobs.get("jobs") or jobs.get("items") or []
    for j in items:
        if (j.get("origin") or {}).get("surface") == "shot_key" and (j.get("recipe") or {}).get("kind") == "stage_shot":
            return j["recipe"]
    raise SystemExit("no shot-key job to copy the Still's recipe from (run KY2's rig first)")


def draw(tpl: dict, shot: str, version: str, stage: str, key: dict, refs: list[dict]) -> tuple[str, float]:
    """One key drawn by one job, the same seed every time; waits for it (one job at a time). The picture's asset id and the wall time."""
    recipe = {**tpl, "stage_id": stage, "camera_id": key["camera_id"], "passes": key["passes"], "frame": key["frame"], "seeds": [SEED],
              "prompt_text": LOOK, "refs": refs}
    r = call("POST", "/jobs", {"recipe": recipe, "stage": False, "origin": {"suite": "stage", "surface": "shot_key", "ref": stage,
                                                                        "payload": {"shot_id": shot, "version": version, "key_id": key["id"]}}})
    jid = r["jobs"][0]["id"] if isinstance(r["jobs"][0], dict) else r["jobs"][0]
    while True:
        time.sleep(2)
        j = call("GET", f"/jobs/{jid}")
        if j["status"] == "done":
            return j["result"]["asset_ids"][0], float(j.get("wall_s") or 0)
        if j["status"] in ("failed", "cancelled"):
            raise SystemExit(f"job {jid} {j['status']}: {j.get('error')} — the run stops (one job at a time; a fault stops it)")


def figure_mask(key: dict) -> np.ndarray:
    """The figure's pixels from the key's mask pass and its legend (the mannequin's colour), at the score's size."""
    a = call("GET", f"/assets/{key['passes']['mask']}")
    legend = (a.get("params") or {}).get("legend") or {}
    m = np.asarray(image(key["passes"]["mask"]).resize((SW, SH), Image.NEAREST)).astype(int)
    out = np.zeros((SH, SW), bool)
    for colour, what in legend.items():
        name = json.dumps(what).lower()
        if "fig" in name or "mannequin" in name or "char" in name:
            c = colour.lstrip("#")
            rgb = np.array([int(c[i:i + 2], 16) for i in (0, 2, 4)])
            out |= np.abs(m - rgb).sum(-1) < 30
    return out


def scores(pics: list[Image.Image], masks: list[np.ndarray]) -> list[dict]:
    """Each key against key 0: the room (mean |Δ| outside both figures) and the coat (the distance between the figures' median colours)."""
    a0 = np.asarray(pics[0].resize((SW, SH))).astype(float)
    out = []
    for p, m in zip(pics, masks):
        a = np.asarray(p.resize((SW, SH))).astype(float)
        room = ~(m | masks[0])
        r = float(np.abs(a - a0)[room].mean()) if room.any() else float("nan")
        c0 = np.median(a0[masks[0]], 0) if masks[0].any() else np.zeros(3)
        c = np.median(a[m], 0) if m.any() else np.zeros(3)
        out.append({"room": round(r, 1), "coat": round(float(np.linalg.norm(c - c0)), 1)})
    return out


def sheet(name: str, rows: list[tuple[str, list[Image.Image], list[dict]]]) -> Path:
    w = 400
    h = int(w * rows[0][1][0].height / rows[0][1][0].width)
    im = Image.new("RGB", (110 + 3 * (w + 8), 28 + len(rows) * (h + 22)), (24, 24, 28))
    d = ImageDraw.Draw(im)
    d.text((10, 8), f"E87 · shot {name} · keys 0 / 56 / 112 · seed {SEED} · room / coat against key 0 (lower is closer)", fill=(230, 230, 230))
    for i, (case, pics, sc) in enumerate(rows):
        y = 28 + i * (h + 22)
        d.text((10, y + h // 2), case, fill=(240, 170, 60))
        for k, (p, s) in enumerate(zip(pics, sc)):
            x = 110 + k * (w + 8)
            im.paste(p.resize((w, h)), (x, y))
            d.text((x + 4, y + h + 4), f"room {s['room']} · coat {s['coat']}", fill=(200, 200, 200))
    path = OUT / f"e87_{name}.jpg"
    im.save(path, quality=88)
    return path


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--shots", default="A,B,C")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    tpl = template()
    log("template", {k: tpl.get(k) for k in ("model_id", "te_id", "method", "width", "height")}, "mentions", len(tpl.get("mentions") or []))
    for name in args.shots.split(","):
        sid = SHOTS[name]
        shot = call("GET", f"/story/shots/{sid}")
        v = shot["versions"][0]
        keys = sorted(v["keys"], key=lambda k: k["frame"])
        if len(keys) != 3:
            raise SystemExit(f"shot {name} has {len(keys)} keys — take them first (scratchpad/e87/keys.mjs)")
        masks = [figure_mask(k) for k in keys]
        got: dict[str, list[str]] = {}
        t: dict[str, list[float]] = {}
        a = [draw(tpl, sid, v["id"], v["stage_id"], k, []) for k in keys]                         # alone
        got["alone"], t["alone"] = [x[0] for x in a], [x[1] for x in a]
        log(name, "alone", t["alone"])
        ref0 = [{"asset_id": got["alone"][0], "note": NOTE}]
        f = [draw(tpl, sid, v["id"], v["stage_id"], k, ref0) for k in keys[1:]]                  # first
        got["first"], t["first"] = [got["alone"][0]] + [x[0] for x in f], [0.0] + [x[1] for x in f]
        log(name, "first", t["first"])
        c = draw(tpl, sid, v["id"], v["stage_id"], keys[2], [{"asset_id": got["first"][1], "note": NOTE}])   # chain
        got["chain"], t["chain"] = got["first"][:2] + [c[0]], t["first"][:2] + [c[1]]
        log(name, "chain", t["chain"])
        rows = []
        for case in ("alone", "first", "chain"):
            pics = [image(x) for x in got[case]]
            sc = scores(pics, masks)
            rows.append((case, pics, sc))
            with (OUT / "results.jsonl").open("a", encoding="utf-8") as fh:
                fh.write(json.dumps({"shot": name, "case": case, "assets": got[case], "wall_s": t[case], "scores": sc}) + "\n")
            log(name, case, sc)
        log("sheet", sheet(name, rows))


if __name__ == "__main__":
    main()
