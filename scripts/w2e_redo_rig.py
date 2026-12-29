"""2e (D295, .docs/proto05/11-the-cast.md §3): somebody painted again inside their outline, on the card. Six of the trial's keyframes (T2, way C) in which
the woman wears a black raincoat; her new version wears a red one. Her outline by *Find them*, then *Redo in the picked keyframes*, on a copy of the
trial's project, one GPU job at a time.

Marks, written before the first run: a keyframe passes when 1. the raincoat is red and nothing of the black one is left, 2. she is there once, 3. it is
still her, in the pose and at the size she had, 4. no pixel differs outside the place that was painted (the outline, grown and feathered as set). A
model passes with 5 of 6. The script counts 4; 1 to 3 are looked at (`sheet`).

    python scripts/w2e_redo_rig.py serve       the orchestrator on the copy (stays up; made at the first start)
    … red        her basis pictures in a red raincoat (--model klein|dev)
    … cast       the board, the two versions, who is in the keyframes
    … find       her outline in the six keyframes (--words "…")
    … redo       --model klein|dev  (--shots 1,2)
    … sheet      before and after, side by side, and the count of 4
"""
from __future__ import annotations

import argparse
import io
import json
import shutil
import sys
import time

import t2_consistency_rig as t2

FROM = t2.OUT
OUT = t2.OUT = t2.ROOT / "engine" / "spikes" / "out" / "w2e"
STATE = t2.STATE = OUT / "state.json"
api, kept, keep, save, A = t2.api, t2.kept, t2.keep, t2.save, t2.A
SHOTS = [1, 2, 3, 4, 6, 8]
MODELS = {"klein": t2.KLEIN, "dev": t2.DEV}
BLACK, RED = "a long black hooded raincoat, the hood up, black trousers and black shoes", "a long red hooded raincoat, the hood up, black trousers and black shoes"


def serve(a) -> int:
    if not (OUT / "proj").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copytree(FROM / "proj", OUT / "proj", ignore=shutil.ignore_patterns("engine_out", "engine_tmp", "engine_in", "_temp", "logs"))
        shutil.copytree(FROM / "state_dir", OUT / "state_dir")
        old = json.loads((FROM / "state.json").read_text(encoding="utf-8"))
        keep(a_front=old["a_front"], a_face=old["a_face"], a_back=old["a_back"], pictures={str(n): old["ways"][f"{n}_C"]["asset"] for n in SHOTS})
    a.project, a.state = str(OUT / "proj"), str(OUT / "state_dir")
    return t2.serve(a)


def red(a) -> int:
    """The same three pictures of her, the coat red. Every other thing the same: they are what she is painted from."""
    s = kept()
    front, back = "The same woman, the same face and hair, the same pose, trousers, shoes, light and background.", \
        "She is still seen from directly behind, only the back of the hood is seen, no face; the same pose, trousers, shoes, light and background."   # with the first words she looked out of the back of her hood
    for name, w, h in (("a_front", 768, 1152), ("a_face", 1024, 1024), ("a_back", 768, 1152)):
        key = f"red_{name[2:]}"
        if key in s and a.again != name[2:]:
            continue
        r = t2.dev("The same photograph as image 1, only the raincoat is another colour: a bright red hooded raincoat instead of the black one, the whole coat and its hood red. "
                   + (back if name == "a_back" else front), [s[name]], w, h)
        aid, _ = t2.run({**r, **({} if a.model == "dev" else {"model_id": t2.KLEIN, "turbo": False})})
        s = keep(**{key: aid})
        save(aid, f"basis/{key}.png")
    return 0


def cast(a) -> int:
    s = kept()
    pics = [s["pictures"][str(n)] for n in SHOTS]
    view = api("GET", "/board")
    if "kids" not in s:
        api("POST", "/board/keep", {"ids": pics, "after": None, "first": False, "again": False})
        view = api("GET", "/board")
        by = {k["picture"]: k["id"] for k in view["keyframes"]} if isinstance(view["keyframes"], list) else {k["picture"]: i for i, k in view["keyframes"].items()}
        s = keep(kids={str(n): by[s["pictures"][str(n)]] for n in SHOTS})
    p = api("GET", f"/story/profiles/{A}")
    if "v_red" not in s:
        made = api("POST", f"/story/profiles/{A}/versions", {})
        s = keep(v_black="v1", v_red=made["current"])
    api("PATCH", f"/story/profiles/{A}", {"versions": [{"id": "v1", "outfit": BLACK}, {"id": s["v_red"], "label": "red raincoat", "outfit": RED}], "current": s["v_red"]})
    of = lambda front, face, back: {"basis": [{"asset_id": i, "shows": w, "cut_from": None} for i, w in ((front, "front"), (face, "face"), (back, "from behind"))]}  # noqa: E731
    api("PUT", f"/cast/{A}/versions/v1/basis", of(s["a_front"], s["a_face"], s["a_back"]))
    api("PUT", f"/cast/{A}/versions/{s['v_red']}/basis", of(s["red_front"], s["red_face"], s["red_back"]))
    for x in pics:
        api("POST", f"/cast/pictures/{x}/who", {"member": A, "version": "v1", "document_id": None})
    c = api("GET", "/cast")
    print("keyframes with her:", sum(any(w["member"] == A for w in k["who"]) for k in c["keyframes"]), "· versions:", [(v["id"], v["label"]) for v in api("GET", f"/story/profiles/{A}")["versions"]], p["name"])
    return 0


def outline(aid: str):
    """Her outline in this picture, or None."""
    import numpy as np
    who = next((w for w in api("GET", f"/cast/pictures/{aid}")["who"] if w["member"] == A), None)
    if who is None or not who.get("box"):
        return None
    w, h = size(aid)
    return np.frombuffer(api("GET", f"/cast/pictures/{aid}/who/{who['id']}/outline", raw=True), np.uint8).reshape(h, w)


def picture(aid: str):
    import numpy as np
    from PIL import Image
    return np.asarray(Image.open(io.BytesIO(api("GET", f"/assets/{aid}/file", raw=True))).convert("RGB"))


def size(aid: str) -> tuple[int, int]:
    h, w = picture(aid).shape[:2]
    return w, h




def find(a) -> int:
    import numpy as np
    from PIL import Image
    s = kept()
    for n in SHOTS if a.again else []:                                      # That is not them, so that the words are asked again
        aid = s["pictures"][str(n)]
        for w in api("GET", f"/cast/pictures/{aid}")["who"]:
            if w["member"] == A and w.get("box"):
                api("PATCH", f"/cast/pictures/{aid}/who/{w['id']}", {"outline": False})
    t0 = time.time()
    r = api("POST", "/cast/find", {"member": A, "keyframes": [s["kids"][str(n)] for n in SHOTS], "settings": {"words": a.words}})
    for j in r["jobs"]:
        t2.wait(j["id"])
    print(f"{len(r['jobs'])} looked at in {time.time() - t0:.0f} s, left out {[x['why'] for x in r['left_out']]}")
    W, H = 640, 360
    sheet = Image.new("RGB", (W * 3, H * 2))
    for i, n in enumerate(SHOTS):
        aid = s["pictures"][str(n)]
        m, im = outline(aid), picture(aid).astype(np.float32)
        print(f"  {n}: {'not found' if m is None else f'{(m > 127).mean() * 100:.1f} % of the picture'}")
        if m is not None:
            k = (m.astype(np.float32) / 255 * 0.5)[..., None]
            im = im * (1 - k) + np.array([255, 0, 255]) * k
        sheet.paste(Image.fromarray(im.astype(np.uint8)).resize((W, H)), ((i % 3) * W, (i // 3) * H))
    sheet.save(OUT / "found.jpg", quality=88)
    return 0


def redo(a) -> int:
    s = kept()
    body = {"member": A, "version": s["v_red"], "keyframes": [s["kids"][str(n)] for n in (a.shots or SHOTS)],
            "without": [s[f"red_{x}"] for x in a.without], "settings": {"model_id": MODELS[a.model], "seed": t2.SEED, "expand": a.expand}, "find": {}}
    plan = api("POST", "/cast/redo/plan", body)
    print(f"{plan['model_id']} · {len(plan['items'][0]['basis'])} basis pictures · said to take {plan['estimate']}\n  {plan['items'][0]['words']}", flush=True)
    r = api("POST", "/cast/redo", body)
    print("left out:", [x["why"] for x in r["left_out"]])
    nums = {v: k for k, v in s["kids"].items()}
    for j in r["jobs"]:
        n = nums[j["origin"]["ref"]]
        d = t2.wait(j["id"])
        aid = d["result"]["asset_ids"][0]
        save(aid, f"redo/{n}_{a.model}{a.tag}.png")
        s = keep(redo={**kept().get("redo", {}), f"{n}_{a.model}{a.tag}": {"asset": aid, "wall_s": d.get("wall_s"), "expand": a.expand, "said_s": (plan["estimate"] or {}).get("seconds")}})
    for _ in range(300):                                                    # the new outlines, looked for afterwards
        if not [j for j in api("GET", "/jobs?limit=50")["items"] if j["status"] in ("queued", "running")]:
            break
        time.sleep(1)
    return 0


def sheet(a) -> int:
    """Mark 4 counted exactly as the painting was laid: the outline grown, feathered; outside it not one value may differ."""
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    from loom2.edit_ai import dilate, feather
    s, font = kept(), ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 22)
    tags = sorted({k.split("_", 1)[1] for k in s.get("redo", {})}, key=lambda t: (not t.startswith("klein"), t))
    W, H = 800, 450
    for n in SHOTS:
        aid = s["pictures"][str(n)]
        before, m = picture(aid), outline(aid)
        there = [t for t in tags if f"{n}_{t}" in s["redo"]]
        out = Image.new("RGB", (W * (1 + len(there)), H + 34), "#1c1c1c")
        d = ImageDraw.Draw(out)
        out.paste(Image.fromarray(before).resize((W, H), Image.Resampling.LANCZOS), (0, 34))
        d.text((8, 2), f"Keyframe {n}, before", font=font, fill="white")
        for i, t in enumerate(there, 1):
            row = s["redo"][f"{n}_{t}"]
            after = picture(row["asset"])
            place = feather(dilate(m, row["expand"]), 8) > 0
            differs = (after != before).any(2) if after.shape == before.shape else None
            outside = None if differs is None else int((differs & ~place).sum())
            v = after.astype(int)
            coat = m > 127
            is_red = (v[..., 0] > 70) & (v[..., 0] > 1.6 * v[..., 1]) & (v[..., 0] > 1.6 * v[..., 2])
            print(f"{n} {t:12} outside {outside} px · inside her outline {is_red[coat].mean() * 100:.0f} % red (before {((before[..., 0] > 70) & (before[..., 0] > 1.6 * before[..., 1].astype(int)) & (before[..., 0] > 1.6 * before[..., 2].astype(int)))[coat].mean() * 100:.0f} %) · {row['wall_s']} s, said {row['said_s']} s")
            out.paste(Image.fromarray(after).resize((W, H), Image.Resampling.LANCZOS), (i * W, 34))
            d.text((i * W + 8, 2), f"{t} · {row['wall_s']:.0f} s · outside {outside} px", font=font, fill="#ffb347")
        (OUT / "sheets").mkdir(exist_ok=True)
        out.save(OUT / "sheets" / f"redo_{n}.jpg", quality=88)
    return 0


# the author's verdict on the trial (10-the-trial.md, 2026-12-28), read through blind_key.json: somebody is there twice
TWICE = {1: ["A", "E"], 3: ["E", "A"], 5: ["Ck", "A", "E", "B"], 6: ["A"], 8: ["E", "B"]}
SHOWN = {5: 1}                                                              # everybody else shows two


def doubles(a) -> int:
    """Whole figures counted by SAM 3 (one box a person) in the trial's 48 pictures, asked of the engine itself while loom2's queue is empty."""
    import urllib.request
    names = [(n, w) for n in range(1, 9) for w in ("A", "B", "C", "Ck", "D", "E")]
    g: dict = {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": a.ckpt}}, "2": {"class_type": "CLIPTextEncode", "inputs": {"text": a.words, "clip": ["1", 1]}}}
    for i, (n, w) in enumerate(names):
        p = FROM / "ways" / f"{n}_{w}.png"
        edge = "w2eboundary"
        data = (f"--{edge}\r\nContent-Disposition: form-data; name=\"image\"; filename=\"w2e_{n}_{w}.png\"\r\nContent-Type: image/png\r\n\r\n").encode() + p.read_bytes() \
            + f"\r\n--{edge}\r\nContent-Disposition: form-data; name=\"overwrite\"\r\n\r\ntrue\r\n--{edge}--\r\n".encode()
        urllib.request.urlopen(urllib.request.Request("http://127.0.0.1:8188/upload/image", data=data, headers={"Content-Type": f"multipart/form-data; boundary={edge}"}), timeout=60).read()
        g[f"i{i}"] = {"class_type": "LoadImage", "inputs": {"image": f"w2e_{n}_{w}.png"}}
        g[f"d{i}"] = {"class_type": "SAM3_Detect", "inputs": {"model": ["1", 0], "image": [f"i{i}", 0], "conditioning": ["2", 0], "threshold": a.threshold, "refine_iterations": 0, "individual_masks": True}}
        g[f"o{i}"] = {"class_type": "PreviewAny", "inputs": {"source": [f"d{i}", 1]}}
    t0 = time.time()
    req = urllib.request.Request("http://127.0.0.1:8188/prompt", data=json.dumps({"prompt": g}).encode(), headers={"Content-Type": "application/json"})
    pid = json.loads(urllib.request.urlopen(req, timeout=60).read())["prompt_id"]
    while not (h := json.loads(urllib.request.urlopen(f"http://127.0.0.1:8188/history/{pid}", timeout=60).read())):
        time.sleep(1)
    out = h[pid]["outputs"]
    print(f"{len(names)} pictures in {time.time() - t0:.0f} s, {h[pid]['status']['status_str']}")
    rows = {}
    for i, (n, w) in enumerate(names):
        t = out[f"o{i}"]["text"]
        boxes = json.loads(t[0] if isinstance(t, list) else t)
        rows[f"{n}_{w}"] = boxes[0] if boxes and isinstance(boxes[0], list) else boxes
    (OUT / f"doubles_{a.threshold}.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    right = missed = false = 0
    for n in range(1, 9):
        line = []
        for w in ("A", "B", "C", "Ck", "D", "E"):
            b = rows[f"{n}_{w}"]
            tall = max((x["height"] for x in b), default=0)
            many = sum(x["height"] >= a.least * tall for x in b)
            said, known = many > SHOWN.get(n, 2), w in TWICE.get(n, [])
            right, missed, false = right + (said and known), missed + (known and not said), false + (said and not known)
            line.append(f"{w} {many}{'!' if said else ' '}{'(twice)' if known else ''}")
        print(n, " · ".join(line))
    print(f"named {right} of {right + missed}, wrongly {false} of {48 - right - missed}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("serve").set_defaults(f=serve)
    p = sub.add_parser("red"); p.add_argument("--model", choices=list(MODELS), default="klein"); p.add_argument("--again", choices=["front", "face", "back"]); p.set_defaults(f=red)
    sub.add_parser("cast").set_defaults(f=cast)
    p = sub.add_parser("find"); p.add_argument("--words", default="woman in a black raincoat"); p.add_argument("--again", action="store_true"); p.set_defaults(f=find)
    p = sub.add_parser("redo"); p.add_argument("--model", choices=list(MODELS), required=True); p.add_argument("--shots", type=lambda t: [int(x) for x in t.split(",")])
    p.add_argument("--expand", type=int, default=16); p.add_argument("--tag", default="")
    p.add_argument("--without", nargs="*", default=[], choices=["front", "face", "back"], help="basis pictures left out, as in the form"); p.set_defaults(f=redo)
    sub.add_parser("sheet").set_defaults(f=sheet)
    p = sub.add_parser("doubles"); p.add_argument("--words", default="person:8"); p.add_argument("--threshold", type=float, default=0.5); p.add_argument("--ckpt", required=True)
    p.add_argument("--least", type=float, default=0.2, help="of the tallest one's height"); p.set_defaults(f=doubles)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    return a.f(a) or 0


if __name__ == "__main__":
    raise SystemExit(main())
