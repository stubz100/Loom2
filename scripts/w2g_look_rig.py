"""2g (D295, .docs/proto05/11-the-cast.md §3): a look on the card — four of the trial's keyframes made in it with the clay as a guide, and six
made again in it, both asked for in the new version's own forms. On a copy of 2f's scratch project, one GPU job at a time.

Marks, written before the first run (11 §3): 2. on keyframes 1, 4, 5 and 8, the look (words and one picture) is seen in 4 of 4, nothing that is in
its picture turns up in any, the right people in the right places in at least 3 of 4; 3. *Redo in this look* on keyframes 1 to 6 with the model and
the settings the form starts with: seen in 6 of 6, people, place and framing kept in at least 5 of 6. (Marks 1 and 4 need no card: the tests.)

    python scripts/w2g_look_rig.py serve      the orchestrator on the copy (stays up; made at the first start)
    … picture    the look's own picture (one job)
    … prepare    the look, the four and the six, asked for in the forms, the four left waiting, the six's request kept; pictures of the screens (browser)
    … check      what will be sent: the same request as 2f's, and the look with it
    … run        the waiting ones, one after another (--only made_1,redo_3,…)
    … after      the new pictures beside the old on the screen (browser; nothing runs)
    … sheet      without the look, in it, made again in it, side by side
    … ways       after the first run (the harbour was copied as a place, both marks missed): keyframes 4 and 6 made again with the look's picture
                 left out, blurred, cut into tiles that are mixed, and very small. The rule, set before: nothing of the harbour in either, people,
                 place and framing kept in both; and more of the look than its words alone bring, else it is not worth a setting
    … aside      the first run's pictures put aside (`whole`): D297, a look's pictures are not shown unless that is switched on. After it `prepare`,
                 `check`, `run`, `after` and `sheet` again: the same ten with the same seeds, the look as it is at the start
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import os
import sys
import time

import t2_consistency_rig as t2

FROM = t2.ROOT / "engine" / "spikes" / "out" / "w2f"
OUT = t2.OUT = t2.ROOT / "engine" / "spikes" / "out" / "w2g"
STATE = t2.STATE = OUT / "state.json"
api, kept, keep, save = t2.api, t2.kept, t2.keep, t2.save
MADE, REDO = (1, 4, 5, 8), (1, 2, 3, 4, 5, 6)
REDO_SEED = 403151910                                                      # what the form's 0 (another each time) drew in the first run
NAME, WORDS = "Harbour night", "cold blue-green night light, orange sodium lamps, deep shadows, wet reflections, heavy film grain"
# far from the bookshop on purpose: whatever of a harbour is seen in a picture came from the look's picture
PICTURE = ("A photograph of a container harbour in the rain at night: cranes, stacked containers, a moored ship, black water. Cold blue-green light, a few orange sodium lamps, "
           "deep shadows, wet reflections, heavy 35 mm film grain. Nobody is there.")


def serve(a) -> int:
    if not (OUT / "proj").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copytree(FROM / "proj", OUT / "proj", ignore=shutil.ignore_patterns("engine_out", "engine_tmp", "engine_in", "_temp", "logs"))
        shutil.copytree(FROM / "state_dir", OUT / "state_dir")
        old = json.loads((FROM / "state.json").read_text(encoding="utf-8"))
        keep(guide={k[0]: old["made"][k]["asset"] for k in old["made"] if k[1:] == "_C"})
    a.project, a.state = str(OUT / "proj"), str(OUT / "state_dir")
    return t2.serve(a)


def picture(a) -> int:
    aid, d = t2.run(t2.dev(PICTURE, [], 1280, 720))
    save(aid, "look.png")
    keep(look_pic=aid)
    return 0


def _browser(which: str, plan: dict) -> None:
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_PLAN": json.dumps(plan)}
    r = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w2g", "-g", f"w2g {which}"],
                       cwd=str(t2.ROOT / "frontend"), env=env, timeout=1200)
    if r.returncode:
        raise SystemExit(f"{which} did not end well")


def _plan() -> dict:
    s = kept()
    return {"name": NAME, "words": WORDS, "picture": s["look_pic"], "seed": t2.SEED, "guide": s["guide"], "made": MADE, "redo": REDO}


def prepare(a) -> int:
    for j in api("GET", "/jobs?limit=200")["items"]:                      # an earlier try's waiting ones go
        if j["status"] == "staged":
            api("POST", f"/jobs/{j['id']}/cancel")
    v = api("GET", "/looks")
    for x in v["looks"]:                                                  # … and its look
        api("DELETE", f"/looks/{x['id']}")
    had = api("GET", "/board")["board"]["order"]
    if had:
        api("POST", "/board/take-off", {"ids": had})
    api("POST", "/board/keep", {"ids": [kept()["guide"][str(n)] for n in REDO], "after": None, "first": False, "again": False})
    for k in api("GET", "/looks")["keyframes"]:                           # what an earlier run made is no longer offered beside them
        if k["redone"]:
            api("PATCH", f"/board/keyframes/{k['keyframe']}", {"changes": {"passed": [x["picture"] for x in k["redone"]]}})
    _browser("prepare", _plan())
    keep(jobs=json.loads((OUT / "prepared.json").read_text(encoding="utf-8")))
    return 0


def check(a) -> int:
    """The four against 2f's own requests, and the words as the engine will get them."""
    from w2f_clay_rig import sent
    t2.OUT, t2.STATE = OUT, STATE                                         # that script points these at its own folder
    s, old, bad = kept(), json.loads((FROM / "state.json").read_text(encoding="utf-8")), 0
    for key, jid in s["jobs"].items():
        r = api("GET", f"/jobs/{jid}")["recipe"]
        look = r["look"] or {}
        line = f"{key}: {len(r['refs'])} pictures, the look's {look.get('pictures')} · {r['width']} × {r['height']} · turbo {r['turbo']}"
        if key.startswith("made_"):
            was = api("GET", f"/jobs/{old['jobs'][key[-1] + '_C']}")["recipe"]
            strip = lambda x: {k: v for k, v in x.items() if k not in ("style_id", "style_text", "style_without", "look", "count_after", "refs", "mentions")}  # noqa: E731
            odd = [k for k in strip(was) if strip(was)[k] != strip(r).get(k)]
            mine = [x["asset_id"] for x in r["refs"] if x["asset_id"] not in (look.get("pictures") or [])]
            odd += [] if mine == [x["asset_id"] for x in was["refs"]] else ["its pictures"]
            bad += bool(odd)
            line += f" · {'as in 2f, beside the look' if not odd else 'OTHER THAN IN 2f: ' + ', '.join(odd)}"
        print(line, "\n    " + sent(r))
    return bad


def _redo() -> None:
    """The six the form asked for, sent as it asked; the queue takes them one after another."""
    if any(k.startswith("redo_") for k in kept()["jobs"]):
        return
    s, at = kept(), {k["keyframe"]: k["picture"] for k in api("GET", "/looks")["keyframes"]}
    of = {v: n for n, v in s["guide"].items()}
    body = json.loads((OUT / "redo_body.json").read_text(encoding="utf-8"))
    made = api("POST", "/looks/redo", {**body, "settings": {**body["settings"], "seed": REDO_SEED}})["jobs"]
    keep(jobs={**s["jobs"], **{f"redo_{of[at[j['origin']['ref']]]}": j["id"] for j in made}})


def run(a) -> int:
    for part in ("made", "redo"):
        if part == "redo" and not a.only:
            _redo()
        _run(a, part)
    return 0


def _run(a, part: str) -> None:
    for key, jid in kept()["jobs"].items():
        if not key.startswith(part) or (a.only and key not in a.only) or key in kept().get("done", {}):
            continue
        print(key, time.strftime("%H:%M"), flush=True)
        if part == "made":
            api("POST", f"/jobs/{jid}/release")
        d = t2.wait(jid)
        aid = d["result"]["asset_ids"][0]
        save(aid, f"done/{key}.png")
        keep(done={**kept().get("done", {}), key: {"asset": aid, "wall_s": d.get("wall_s")}})


def after(a) -> int:
    _browser("after", _plan())
    return 0


WAYS, ON = ("words", "blur", "tiles", "small"), (4, 6)
# the second round, with the look's words left out, so that only its picture can bring the look. The rule, set before: nothing of the harbour in
# either, everybody and the place kept, and the colours at least a third nearer to the look's picture than they were
BARE = ("blur", "tiles", "small")


def shown(img, way: str):
    """The look's picture as a model could be shown it: its light and colours without what is in it."""
    import numpy as np
    from PIL import Image, ImageFilter
    w, h = img.size
    if way == "blur":
        return img.filter(ImageFilter.GaussianBlur(h / 16))
    if way == "small":
        return img.resize((w // 5, h // 5), Image.Resampling.LANCZOS)
    n = h // 9                                                              # 16 x 9 tiles, each in another's place
    px = np.asarray(img)[: n * 9, : (w // n) * n]
    t = px.reshape(9, n, w // n, n, 3).swapaxes(1, 2).reshape(-1, n, n, 3)
    t = t[np.random.default_rng(1).permutation(len(t))]
    return Image.fromarray(t.reshape(9, w // n, n, n, 3).swapaxes(1, 2).reshape(px.shape))


def far(p, ref) -> float:
    """How far a picture's colours are from another's (Lab, the two distributions along 64 directions)."""
    import numpy as np
    from PIL import Image

    def lab(q):
        x = np.asarray(Image.open(q).convert("RGB").resize((320, 180)), dtype=float).reshape(-1, 3) / 255
        x = np.where(x > 0.04045, ((x + 0.055) / 1.055) ** 2.4, x / 12.92) @ np.array([[0.4124, 0.2126, 0.0193], [0.3576, 0.7152, 0.1192], [0.1805, 0.0722, 0.9505]]) / [0.9505, 1, 1.089]
        f = np.where(x > 0.008856, np.cbrt(x), 7.787 * x + 16 / 116)
        return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], 1)
    d = np.random.default_rng(0).normal(size=(64, 3))
    x, y = lab(p), lab(ref)
    return float(np.mean([np.abs(np.sort(x @ v) - np.sort(y @ v)).mean() for v in d / np.linalg.norm(d, axis=1, keepdims=True)]))


def aside(a) -> int:
    s = kept()
    if "whole" not in s:
        (OUT / "done").rename(OUT / "whole")
        for p in ("prepared.json", "redo_body.json", *(f"ui_{x}.png" for x in ("bar", "redo", "page", "board_on", "board_off"))):
            shutil.copy2(OUT / p, OUT / "whole" / p)
        keep(whole={"jobs": s["jobs"], "done": s["done"]}, jobs={}, done={})
    return 0


def ways(a) -> int:
    from PIL import Image, ImageDraw, ImageFont
    s, body = kept(), json.loads((OUT / "redo_body.json").read_text(encoding="utf-8"))
    seed, src = api("GET", f"/jobs/{s['jobs']['redo_4']}")["recipe"]["seeds"][0], Image.open(OUT / "look.png").convert("RGB")
    looks = {x["name"]: x["id"] for x in api("GET", "/looks")["looks"]}
    for way in WAYS:
        name = f"{NAME} {way}"
        if name not in looks:
            looks[name] = api("POST", "/looks", {"name": name, "copy_of": looks[NAME]})["looks"][-1]["id"]
            pics = []
            if way != "words":
                (OUT / "ways").mkdir(exist_ok=True)
                shown(src, way).save(OUT / "ways" / f"look_{way}.png")
                pics = [t2.bring(OUT / "ways" / f"look_{way}.png")]
            api("PATCH", f"/looks/{looks[name]}", {"pictures": pics, "shown": True})
    of = {k["picture"]: k["keyframe"] for k in api("GET", "/looks")["keyframes"]}
    for way, bare in [*((w, False) for w in WAYS), *((w, True) for w in BARE)]:
        for n in ON:
            key = f"{way}_{'bare_' if bare else ''}{n}"
            if key in kept().get("ways", {}):
                continue
            print(key, time.strftime("%H:%M"), flush=True)
            j = api("POST", "/looks/redo", {"keyframes": [of[s["guide"][str(n)]]], "look": looks[f"{NAME} {way}"], "group_id": body["group_id"], "settings": {**body["settings"], "seed": seed, "without": ["words"] if bare else []}})["jobs"][0]
            d = t2.wait(j["id"])
            save(d["result"]["asset_ids"][0], f"ways/{key}.png")
            keep(ways={**kept().get("ways", {}), key: {"asset": d["result"]["asset_ids"][0], "wall_s": d.get("wall_s")}})
    font, W, H = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 22), 832, 468
    rows = [("before", None), ("the picture whole", "look.png"), *((w, f"ways/look_{w}.png") for w in WAYS), *((f"{w}_bare", f"ways/look_{w}.png") for w in BARE)]
    out = Image.new("RGB", (W * 2 + W // 2, (H + 32) * len(rows)), "#1c1c1c")
    d = ImageDraw.Draw(out)
    for y, (t, look) in enumerate(rows):
        d.text((8, y * (H + 32) + 2), t, font=font, fill="#ffb347")
        if look and (OUT / look).is_file():
            out.paste(Image.open(OUT / look).convert("RGB").resize((W // 2, H // 2)), (0, y * (H + 32) + 32))
        for x, n in enumerate(ON):
            p = FROM / "made" / f"{n}_C.png" if y == 0 else OUT / "whole" / f"redo_{n}.png" if y == 1 else OUT / "ways" / f"{t}_{n}.png"
            if p.is_file():
                out.paste(Image.open(p).convert("RGB").resize((W, H), Image.Resampling.LANCZOS), (W // 2 + x * W, y * (H + 32) + 32))
                d.text((W // 2 + x * W + 8, y * (H + 32) + 2), f"keyframe {n} · {far(p, OUT / 'look.png'):.1f} from the look's colours", font=font, fill="white")
                print(t, n, round(far(p, OUT / "look.png"), 1))
    out.save(OUT / "sheet_ways.jpg", quality=88)
    return 0


def sheet(a) -> int:
    from PIL import Image, ImageDraw, ImageFont
    s, font, W, H = kept(), ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 22), 720, 405
    done, first = s.get("done", {}), s.get("whole", {}).get("done", {})
    for name, kind, ns in (("made", "made in it", MADE), ("redo", "made again in it", REDO)):
        out = Image.new("RGB", (W * 3, (H + 32) * len(ns)), "#1c1c1c")
        d = ImageDraw.Draw(out)
        for y, n in enumerate(ns):
            for x, (t, p, d2) in enumerate((("without the look", FROM / "made" / f"{n}_C.png", {}), (f"{kind}, its picture shown", OUT / "whole" / f"{name}_{n}.png", first),
                                            (f"{kind}, its words only", OUT / "done" / f"{name}_{n}.png", done))):
                if p.is_file():
                    out.paste(Image.open(p).convert("RGB").resize((W, H), Image.Resampling.LANCZOS), (x * W, y * (H + 32) + 32))
                wall = f" · {d2[f'{name}_{n}']['wall_s']:.0f} s" if f"{name}_{n}" in d2 else ""
                d.text((x * W + 8, y * (H + 32) + 2), f"keyframe {n} · {t}{wall}", font=font, fill="#ffb347" if x else "white")
        out.save(OUT / f"sheet_{name}.jpg", quality=88)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    for n, f in (("serve", serve), ("picture", picture), ("prepare", prepare), ("check", check), ("after", after), ("sheet", sheet), ("ways", ways), ("aside", aside)):
        sub.add_parser(n).set_defaults(f=f)
    p = sub.add_parser("run"); p.add_argument("--only", type=lambda t: t.split(",")); p.set_defaults(f=run)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    return a.f(a) or 0


if __name__ == "__main__":
    raise SystemExit(main())
