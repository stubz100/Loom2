"""Wave 3, step 3f (D300, .docs/proto05/12-the-clay.md §4): the whole way once. The first keyframe's picture is cast onto a plain room, the
place it shows; two more keyframes are drawn over that room's clay, one from behind and one from above; beside them the same two without
the room, as it was before 3e. On a copy of wave 3's scratch project, one GPU job at a time.

    python scripts/w5_shop_rig.py serve    the orchestrator on the copy (stays up; copied at the first start)
    … place      the room and its table, plain; nothing is cast yet (nothing runs)
    … empty      the first keyframe's picture without the two people in it (one job)
    … look room  the room under the first keyframe, its picture cast on it, the two others (a hidden browser that draws on the processor)
    … look ask   the twelve pictures asked for in the form, left waiting
    … make       the waiting pictures, one after another (--only room_3_0,…)
    … sheet      the clay and the pictures side by side
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import time

import t2_consistency_rig as t2

FROM = t2.ROOT / "engine" / "spikes" / "out" / "w3"
OUT = t2.OUT = t2.ROOT / "engine" / "spikes" / "out" / "w5"
t2.STATE = OUT / "state.json"
api, kept, keep, save = t2.api, t2.kept, t2.keep, t2.save
NAME = "Reading room"
SEEDS = (t2.SEED, t2.SEED + 1, t2.SEED + 2)
# read off the first keyframe's picture with its camera (0 1.55 2 to 0 1.05 -1, 28 mm): the back shelves' foot at 5.3 m, the counters' fronts
# 1.45 m to the left and 1.5 m to the right, the table's legs and its top
ROOM, STANDS = {"width": 3.0, "depth": 6.0, "height": 3.0}, [0.02, 0, -0.3]
TABLE = dict(pos=[-0.05, 0, -1.83], scale=[0.94, 0.82, 1.1])          # in the room's own space


def serve(a) -> int:
    if not (OUT / "proj").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copytree(FROM / "proj", OUT / "proj", ignore=shutil.ignore_patterns("engine_out", "engine_tmp", "engine_in", "_temp", "logs"))
        shutil.copytree(FROM / "state_dir", OUT / "state_dir", ignore=shutil.ignore_patterns("engine_*", "logs"))
    a.project, a.state = str(OUT / "proj"), str(OUT / "state_dir")
    return t2.serve(a)


def place(a) -> int:
    had = next((p for p in api("GET", "/story/profiles")["items"] if p["name"] == NAME), None)
    pid = (had or api("POST", "/story/profiles", {"name": NAME, "cls": "place", "appearance": "an old second-hand bookshop"}))["id"]
    at = lambda: api("GET", f"/story/profiles/{pid}")["revision"]  # noqa: E731
    api("PUT", f"/story/profiles/{pid}/versions/v1/set", {"revision": at(), "place_set": {"kind": "room", "sizes": ROOM, "parts": {}, "faces": [], "baked_key": None, "sources": []}})
    api("PUT", f"/story/profiles/{pid}/versions/v1/pieces", {"revision": at(), "pieces": [{"id": "obj_table", "kind": "prop", "name": "Table", "colour_id": 3,
        "transform": {"pos": TABLE["pos"], "rot": [0, 0, 0], "scale": TABLE["scale"]}}]})
    keep(place=pid)
    print(NAME, pid)
    return 0


def empty(a) -> int:
    """*Change it with words*: the picture as the only basis, made with its own seed. (Remove, tried first with their outlines and then with loose
    boxes as the mask, painted two other people into their places: empty_tight.png, empty_loose.png.)"""
    pic = api("GET", "/board")["keyframes"][0]["picture"]
    seed = api("GET", f"/assets/{pic}")["seed"]
    aid, _ = t2.run(t2.dev("The very same photograph of the same shop, but empty: the woman and the man are gone. Where they stood one sees the wooden counter, the shelves full of old "
                           "books and the plain grey floor. Everything else is exactly as in image 1: the table, the chairs, the lamps, the framed photographs, seen from the same spot.", [pic], 1280, 720, seed))
    save(aid, "empty.png")
    keep(empty=aid)
    print("the shop without them", aid, "seed", seed)
    return 0


def look(a) -> int:
    plan = {**kept(), "name": NAME, "stands": STANDS, "seeds": SEEDS, "cast": a.cast,
            "ask": [int(x) for x in a.only.split(",") if x.isdigit()] or [3, 4], "steps": json.loads(a.steps), "full": a.full,
            # t2's words without its shop: keyframe 4's "worn wooden floor" goes too, this shop has a grey one
            "words": {str(n): t2.SHOTS[n - 1]["words"].split(" an old second-hand bookshop")[0].split(", standing on")[0].rsplit(".", 1)[0] for n in (3, 4)}}
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1", "RIG_PLAN": json.dumps(plan)}
    return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w5", "-g", f"w5 {a.what}"], cwd=str(t2.ROOT / "frontend"), env=env, timeout=1200).returncode


def make(a) -> int:
    for key, v in json.loads((OUT / "asked.json").read_text(encoding="utf-8")).items():
        if (a.only and key not in a.only.split(",")) or (OUT / "made" / f"{key}.png").exists():
            continue
        api("POST", f"/jobs/{v['job']}/release")
        print(key, time.strftime("%H:%M"), flush=True)
        save(t2.wait(v["job"])["result"]["asset_ids"][0], f"made/{key}.png")
    return 0


def check(a) -> int:
    for key, v in json.loads((OUT / "asked.json").read_text(encoding="utf-8")).items():
        r = api("GET", f"/jobs/{v['job']}")["recipe"]
        if r.get("style_id") or r.get("style_text"):
            raise SystemExit(f"{key}: a look goes along ({r['style_text']})")
        print(key, "·", v["who"], "·", [x.get("note") or x.get("mention") for x in r["refs"]], r["seeds"], f"read at {r['ref_max_px']} px")
        if key.endswith("_0"):
            print("   ", api("POST", "/recipes/preview", {"recipe": r})["serialized_prompt"])
            save(r["clay"]["asset_id"], f"made/{key}_clay.png")
            for i, x in enumerate(r["refs"][1:], 1):
                save(x["asset_id"], f"made/{key}_basis{i}.png")
    return 0


TRUE = ("Image 1 is a rough 3D arrangement of this exact shot: its figures in their own colours, and the place itself, with a photograph of it laid on its walls, floor and furniture. "
        "Render it as a finished cinematic photograph: keep image 1's camera, framing, composition, and every figure's pose, position and size exactly, and everything of the place where "
        "image 1 shows it; the faces, hair and clothes come from the other images. Where image 1 is plain grey it only has no picture yet: the place goes on there, in the same style; nothing stays grey.")


def gap(a) -> int:
    """The grey where no picture lies on the room was copied into the pictures. The same twelve recipes' *room* half once more, with settings the
    form has: `own` the place by its own picture instead of from this camera; `says` a sentence that speaks of the room; `both`."""
    empty = kept()["empty"]
    for key, v in json.loads((OUT / "asked.json").read_text(encoding="utf-8")).items():
        way, n, i = key.split("_")
        if way != "room":
            continue
        for w in a.what.split(","):
            name = f"{w}_{n}_{i}"
            if (a.only and name not in a.only.split(",")) or (OUT / "made" / f"{name}.png").exists():
                continue
            r = json.loads(json.dumps(api("GET", f"/jobs/{v['job']}")["recipe"]))
            if w in ("own", "both"):
                r["refs"][-1] = {**r["refs"][-1], "asset_id": empty}
                r["mentions"][-1]["asset_ids"] = [empty]
            if w in ("says", "both"):
                r["clay"]["sentence"] = TRUE
            r["refs"] = [x for x in r["refs"] if x.get("mention") != "clay"]      # the clay is put first again by the server
            print(name, time.strftime("%H:%M"), flush=True)
            save(t2.run(r)[0], f"made/{name}.png")
    return 0


GREY = 154                                         # clay with no picture on it, as a place's basis picture shows it (engine.ts: 0x9a9a9a, no light)
GOES_ON = ("The bookshop goes on: tall dark wooden shelves full of old books along the wall, wooden cupboards below them, the plain grey floor, lit by warm lamps")


def fill(a) -> int:
    """The grey of the place's view from keyframe N's camera painted, everything else left as it is: what one does in the editor with the wand
    and Inpaint. `fill 3 --only fill,fill_match`. The view is the place's newest basis picture."""
    import io
    import numpy as np
    from PIL import Image, ImageFilter
    n = a.what
    view = next(m for m in api("GET", "/cast")["members"] if m["id"] == kept()["place"])["versions"][0]["basis"][-1]["asset_id"] if a.now else api("GET", f"/jobs/{json.loads((OUT / 'asked.json').read_text(encoding='utf-8'))[f'room_{n}_0']['job']}")["recipe"]["refs"][-1]["asset_id"]
    base = Image.open(io.BytesIO(api("GET", f"/assets/{view}/file", raw=True))).convert("RGBA")
    px = np.asarray(base.convert("RGB")).astype(int)
    bare = Image.fromarray(((np.abs(px - GREY).max(2) <= 1) * 255).astype("uint8"))
    hole = bare.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(29))      # specks left out, then 13 px over the ragged edge
    print(f"keyframe {n}: {np.asarray(bare).mean() / 255:.1%} of the view has no picture", flush=True)
    for mode in (a.only or "fill").split(","):
        doc = api("POST", "/documents", {"from_asset": view, "name": f"w5 {n} {mode}"})
        api("PUT", f"/documents/{doc['id']}/selection?w={doc['w']}&h={doc['h']}", data=hole.tobytes())
        j = t2.wait(api("POST", f"/documents/{doc['id']}/ai", {"recipe": {"kind": "inpaint", "mode": mode, "prompt_text": GOES_ON, "seeds": [SEEDS[0]]}})["jobs"][0]["id"])
        q = OUT / f"filled_{n}_{mode}.png"
        t2.painted(doc["id"], base, j).convert("RGB").save(q)
        print(mode, j.get("wall_s"), "s", q.name, t2.bring(q), flush=True)
    return 0


def sheet(a) -> int:
    from PIL import Image, ImageDraw
    d, w, h = OUT / "made", 620, 349
    out = Image.new("RGB", (4 * w, 6 * (h + 30)), "#202020")
    t = ImageDraw.Draw(out)
    for r, (key, label) in enumerate((("bare_3", "from behind, people alone in the clay, as before"), ("room_3", "from behind, the room in the clay with its first picture"), ("full_3", "from behind, the room with its grey painted and cast"), ("bare_4", "from above, people alone in the clay, as before"), ("room_4", "from above, the room in the clay with its first picture"), ("full_4", "from above, the room with its grey painted and cast"))):
        t.text((8, r * (h + 30) + 5), label, fill="white", font_size=18)
        for c, f in enumerate([d / f"{key}_0_clay.png", *(d / f"{key}_{i}.png" for i in range(3))]):
            if f.exists():
                out.paste(Image.open(f).convert("RGB").resize((w - 6, h)), (c * w, r * (h + 30) + 30))
    out.save(OUT / "sheet.jpg", quality=90)
    print(OUT / "sheet.jpg", out.size)
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=["serve", "place", "empty", "look", "check", "make", "gap", "fill", "sheet"])
    ap.add_argument("what", nargs="?", default="room")
    ap.add_argument("--only", default="")
    ap.add_argument("--steps", default="[]", help='look steps: [{"n": 3, "cast": "ast_…"}, {"n": 4, "view": true}]')
    ap.add_argument("--full", action="store_true", help="look ask: with the room its views were filled and cast on, as full_…")
    ap.add_argument("--now", action="store_true", help="fill: the place's newest basis picture instead of the one its first pictures were made with")
    ap.add_argument("--cast", default="own", choices=["own", "empty"], help="which picture is cast on the room: the keyframe's own, people left out, or the one without them")
    args = ap.parse_args()
    raise SystemExit(globals()[args.do](args))
