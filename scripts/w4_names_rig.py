"""D302 (.docs/proto05/13-runs-and-names.md): a place that stays the same, and its name no longer painted as a sign. On a copy of a project whose
six pictures of one place all carry the place's name on a wall: the same words, seeds and settings again, told in the new way; with the seed the
place's own picture was made with; and painted into the place's own picture. One job at a time.

    python scripts/w4_names_rig.py serve [--source <project>]    the orchestrator on the copy (stays up; copied at the first start, the source is only read)
    … look [what]   pictures of the screens (a hidden browser that draws on the processor)
    … check         what the model would be told, each way (nothing runs)
    … make          the pictures, one after another (--only same,told,seed,into)
    … sheet         the ways side by side, the six as they were in the first row
"""
from __future__ import annotations

import argparse
import copy
import io
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import t2_consistency_rig as t2

OUT = t2.OUT = t2.ROOT / "engine" / "spikes" / "out" / "w4"
t2.STATE = OUT / "state.json"
api, kept, keep, save = t2.api, t2.kept, t2.keep, t2.save
PLACE = "ast_2dfbefb3"
WERE = ["ast_b04a45be", "ast_3bd2ec58", "ast_858b40aa", "ast_5cbd2fea", "ast_7f352cb5", "ast_e47c4fb1"]
TOLD = "the place in {pictures}"
# painted into the place's picture: a loose outline beside its left front pillar, as somebody would draw it, in its own pixels (960 × 544)
BESIDE = [(196, 150), (262, 138), (316, 160), (340, 250), (352, 392), (330, 432), (214, 432), (196, 330)]
INTO = "@Peter is leaning against the concrete pillar, waiting for someone, his hands in his pockets"


def serve(a) -> int:
    if not (OUT / "proj").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copytree(a.source, OUT / "proj", ignore=shutil.ignore_patterns("_temp", "logs"))
        shutil.copytree(t2.ROOT / "engine" / "spikes" / "out" / "w3" / "state_dir", OUT / "state_dir", ignore=shutil.ignore_patterns("engine_*", "logs"))
    a.project, a.state = str(OUT / "proj"), str(OUT / "state_dir")
    return t2.serve(a)


def look(a) -> int:
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1"}
    return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w4", "-g", f"w4 {a.what}"], cwd=str(t2.ROOT / "frontend"), env=env, timeout=1200).returncode


def _was(aid: str) -> tuple[dict, int]:
    r = api("GET", f"/assets/{aid}")
    return copy.deepcopy(r["params"]["recipe"]), r["seed"]


def _told(recipe: dict) -> dict:
    for m in recipe["mentions"]:
        m["colours"] = "words"
        if m["name"] == "BlockEntrance":
            m["called"] = TOLD
            for x in recipe["refs"]:                    # the basis pictures stay the recorded ones, noted as the app notes them now
                if x["mention"] == m["group_id"]:
                    x["note"] = "the place"
    return recipe


def plan() -> dict[str, dict]:
    """Every picture of the trial by its name; the six as they were are not made again but for one, which shows that a seed gives the same picture."""
    seed = api("GET", f"/assets/{PLACE}")["seed"]
    out: dict[str, dict] = {}
    r, s = _was(WERE[3])
    out["same_4"] = {**r, "seeds": [s]}
    for n, aid in enumerate(WERE, 1):
        r, s = _was(aid)
        out[f"told_{n}"] = {**_told(r), "seeds": [s]}
    for n in (1, 3, 5):
        r, _ = _was(WERE[n - 1])
        out[f"seed_{n}"] = {**_told(r), "seeds": [seed]}
    for n in (1, 2, 3, 4):
        r, s = _was(WERE[n - 1])
        peter = next(m for m in _told(r)["mentions"] if m["name"] == "Peter")
        out[f"into_{n}"] = {"kind": "inpaint", "mode": "fill_hero", "prompt_text": INTO, "mentions": [peter], "refs": [x for x in r["refs"] if x["mention"] == peter["group_id"]], "seeds": [s]}
    return out


def check(a) -> int:
    for k, r in plan().items():
        if r["kind"] == "t2i":
            v = api("POST", "/recipes/preview", {"recipe": r})
            print(k, r["seeds"], len(r["refs"]), "basis pictures\n   ", v["serialized_prompt"])
        else:
            print(k, r["seeds"], r["mode"], "·", r["prompt_text"])
    return 0


def make(a) -> int:
    from PIL import Image, ImageDraw
    for k, r in plan().items():
        if (a.only and k.split("_")[0] not in a.only.split(",") and k not in a.only.split(",")) or (k in kept().get("made", {}) and not a.again):
            continue
        print(k, flush=True)
        if r["kind"] == "t2i":
            aid, j = t2.run(r)
            save(aid, f"made/{k}.png")
        else:
            doc = api("POST", "/documents", {"from_asset": PLACE, "name": f"w4 {k}"})
            m = Image.new("L", (doc["w"], doc["h"]))
            ImageDraw.Draw(m).polygon(BESIDE, fill=255)
            api("PUT", f"/documents/{doc['id']}/selection?w={doc['w']}&h={doc['h']}", data=m.tobytes())
            j = t2.wait(api("POST", f"/documents/{doc['id']}/ai", {"recipe": r})["jobs"][0]["id"])
            base = Image.open(io.BytesIO(api("GET", f"/assets/{PLACE}/file", raw=True))).convert("RGBA")
            (OUT / "made").mkdir(exist_ok=True)
            t2.painted(doc["id"], base, j).convert("RGB").save(OUT / "made" / f"{k}.png")
            aid = None
        keep(made={**kept().get("made", {}), k: {"asset": aid, "wall_s": j.get("wall_s"), "peak_gb": j.get("vram_peak_gb")}})
    return 0


def sheet(a) -> int:
    from PIL import Image, ImageDraw, ImageFont
    font, W, H, T = ImageFont.truetype("arial.ttf", 20), 620, 351, 30
    rows = [("as it was: the name and the colour's code in the words", [("w", x) for x in WERE]), ("the name left out, the colour in words, the same seeds", [("m", f"told_{n}") for n in range(1, 7)]),
            ("the same with the seed of the place's picture (one picture for each of the three texts)", [("m", f"seed_{n}") if n in (1, 3, 5) else None for n in range(1, 7)]),
            ("painted into the place's own picture, beside its pillar", [("m", f"into_{n}") for n in range(1, 5)] + [None, ("w", PLACE)])]
    im = Image.new("RGB", (W * 6, (H + T) * 4), "#1d1d1d"); d = ImageDraw.Draw(im)
    for y, (name, cells) in enumerate(rows):
        d.text((8, y * (H + T) + 4), name, font=font, fill="white")
        for x, c in enumerate(cells):
            if not c or (c[0] == "m" and not (OUT / "made" / f"{c[1]}.png").exists()):
                continue
            p = Image.open(OUT / "made" / f"{c[1]}.png") if c[0] == "m" else Image.open(io.BytesIO(api("GET", f"/assets/{c[1]}/file", raw=True)))
            im.paste(p.convert("RGB").resize((W - 6, H)), (x * W, y * (H + T) + T))
            if c == ("w", PLACE):
                d.text((x * W + 8, y * (H + T) + 4), "the place's own picture", font=font, fill="#ffd27a")
    im.save(OUT / "sheet.jpg", quality=88)
    print(OUT / "sheet.jpg", im.size)
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("step", choices=["serve", "look", "check", "make", "sheet"])
    ap.add_argument("what", nargs="?", default="")
    ap.add_argument("--source"); ap.add_argument("--only", default=""); ap.add_argument("--again", action="store_true")
    args = ap.parse_args()
    sys.exit(globals()[args.step](args))
