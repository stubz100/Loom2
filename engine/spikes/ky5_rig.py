"""KY5's rig (2026-12-17, D251): a multishot pass through the product path — E85's three shots in the scratch copy of stubz001, each key's
picture set to E87's one-seed drawing, planned by POST /story/multishot/plan (the windows of at most 10 s: shots A and B in one pass, C
alone), each pass queued as the sheet does (POST /jobs, origin surface `multishot`), the orchestrator on 8799 with the real engine; one job
at a time, the first failed job stops the run. Checks that each shot gets its piece as a take (not the one in use), the cuts, and writes a
sheet of each piece's first / middle / last frames and the pass's mp4.

    orchestrator/.venv/Scripts/python.exe engine/spikes/ky5_rig.py [--inner 0.6]

D252's rig: `--strengths A:56=1.0,A:112=0.3,B:56=0.4 --passes 1 --out ky5_d252` — each key's own strength set first (the others cleared
to the pass's default), only the first pass run; the beats the pass sends are written beside the sheet.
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
OUT = REPO / "engine" / "spikes" / "out" / "ky5"
API, TOKEN = "http://127.0.0.1:8799", "rigui"
SHOTS = {"A": "sht_94031bfa", "B": "sht_a4234517", "C": "sht_f2937e06"}


def call(method: str, url: str, body: dict | None = None, raw: bool = False):
    req = urllib.request.Request(API + url, method=method, headers={"X-Loom-Token": TOKEN, "Content-Type": "application/json"},
                                 data=json.dumps(body).encode() if body is not None else None)
    with urllib.request.urlopen(req, timeout=300) as r:
        data = r.read()
    return data if raw else json.loads(data)


def log(*a) -> None:
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def alone() -> dict[str, list[str]]:
    rows = [json.loads(x) for x in (REPO / "engine" / "spikes" / "out" / "e87" / "results.jsonl").read_text(encoding="utf-8").splitlines() if x.strip()]
    return {r["shot"]: r["assets"] for r in rows if r["case"] == "alone"}


def image(aid: str, frame: int | None = None) -> Image.Image:
    return Image.open(io.BytesIO(call("GET", f"/clips/{aid}/frames/{frame or 0}", raw=True))).convert("RGB")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--inner", type=float, default=0.6)
    ap.add_argument("--strengths", default="", help="SHOT:frame=strength,… — each key's own strength (D252); the rest cleared")
    ap.add_argument("--passes", type=int, default=0, help="run only the first n passes (0: all)")
    ap.add_argument("--out", default="ky5")
    ap.add_argument("--words", default="", help="the first pass's words, as typed in the sheet (empty: the plan's screenplay)")
    ap.add_argument("--chain", action="store_true", help="D256: queue the first pass with the rest riding on it, as the sheet does, and follow the chain")
    a = ap.parse_args()
    global OUT
    OUT = REPO / "engine" / "spikes" / "out" / a.out
    OUT.mkdir(parents=True, exist_ok=True)
    own = {}
    for item in filter(None, a.strengths.split(",")):
        where, val = item.split("=")
        shot, fr = where.split(":")
        own[(shot, int(fr))] = float(val)
    pics = alone()
    for name, sid in SHOTS.items():                                          # the keys' pictures: E87's one-seed drawings
        v = call("GET", f"/story/shots/{sid}")["versions"][0]
        for k, aid in zip(sorted(v["keys"], key=lambda k: k["frame"]), pics[name]):
            call("POST", f"/story/shots/{sid}/versions/{v['id']}/keys/{k['id']}/picture", {"asset_id": aid})
            call("PUT", f"/story/shots/{sid}/versions/{v['id']}/keys/{k['id']}/strength", {"strength": own.get((name, k["frame"]))})
    plan = call("POST", "/story/multishot/plan", {"shot_ids": list(SHOTS.values()), "settings": {"inner_strength": a.inner, "seed": 20261217}})
    log("plan:", [[p["name"] for p in x["window"]["pieces"]] for x in plan["passes"]], "skipped", [p["name"] for p in plan["skipped"]])
    results = []
    (OUT / "beats.json").write_text(json.dumps([p["recipe"]["beats"] for p in plan["passes"]], indent=1), encoding="utf-8")
    passes = plan["passes"][: a.passes or None]
    chained: str | None = None
    for i, p in enumerate(passes):
        log(f"== pass {i + 1}: {p['window']['frames']} frames, {len(p['recipe']['beats'])} held, lead {p['window'].get('lead', 0)}")
        if a.words and i == 0:
            p["recipe"]["prompt_text"] = a.words
        if a.chain and i > 0:
            if not chained:
                log("   the chain queued no next pass"); return 3
            job = {"id": chained}
        else:
            payload = {**p["origin_payload"], **({"next": [{"recipe": x["recipe"], "origin_payload": x["origin_payload"]} for x in passes[1:]]} if a.chain else {})}
            job = call("POST", "/jobs", {"recipe": p["recipe"], "origin": {"suite": "story", "surface": "multishot", "ref": None, "payload": payload}})["jobs"][0]
        t0 = time.time()
        while True:
            j = call("GET", f"/jobs/{job['id']}")
            if j["status"] in ("done", "failed", "cancelled", "error"):
                break
            time.sleep(5)
        log(f"   {j["status"]} in {time.time() - t0:.0f} s; pieces {j.get('result', {}).get('pieces')}; {j.get('error') or ''}")
        if j["status"] != "done":
            (OUT / "failed.json").write_text(json.dumps(j, indent=1), encoding="utf-8")
            return 3
        results.append((p, j))
        chained = (j.get("result") or {}).get("next_pass")
        if a.chain:
            log(f"   start {j['recipe'].get('start_asset')}, extend_from {j['recipe'].get('extend_from')}; next {chained}")
    rows: list[tuple[str, list[Image.Image]]] = []
    for p, j in results:
        for x, cid in zip(p["window"]["pieces"], j["result"].get("pieces") or []):
            v = call("GET", f"/story/shots/{x['shot_id']}")["versions"][0]
            take = any(t["id"] == cid for t in v["takes"]) and v["clip_id"] != cid
            clip = call("GET", f"/clips/{cid}")
            log(f"   {x['name']}: clip {cid}, {clip['frames']} f — a take {take}, in use {v['clip_id'] == cid}")
            frames = [Image.open(io.BytesIO(call("GET", f"/clips/{cid}/frames/{n}", raw=True))).convert("RGB") for n in (0, clip["frames"] // 2, clip["frames"] - 1)]
            rows.append((f"{x['name']} · piece of pass {results.index((p, j)) + 1} · {clip['frames']} f · a take: {take}", frames))
    tw, th = 384, 216
    sheet = Image.new("RGB", (tw * 3, (th + 20) * len(rows)), "white")
    d = ImageDraw.Draw(sheet)
    for r, (label, fr) in enumerate(rows):
        d.text((4, r * (th + 20) + 2), label, fill="black")
        for c, im in enumerate(fr):
            sheet.paste(im.resize((tw, th)), (c * tw, r * (th + 20) + 18))
    sheet.save(OUT / "ky5_rig.jpg", quality=88)
    log("sheet", OUT / "ky5_rig.jpg")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
