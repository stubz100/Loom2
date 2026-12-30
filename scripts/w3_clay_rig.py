"""Wave 3 (D300, .docs/proto05/12-the-clay.md): a keyframe's own clay on real pictures. On a copy of 2g's scratch project: six keyframes of a
bookshop, each drawn over an arrangement that is known, so that what loom2 makes of the picture can be held against what is true.

    python scripts/w3_clay_rig.py serve    the orchestrator on the copy (stays up; made at the first start)
    … find       the outlines of everybody in the six (SAM 3, one job each)
    … stand      *Who is in the picture*: where it puts them, against where they stood (nothing runs)
    … read       everybody in the six read as bodies (SAM 3D Body, one job each), kept with the pictures and written to reads.json
    … twelve     T1's pictures read once more, to hold loom2's own figure against the joints marked by hand
    … look       pictures of the screens (a hidden browser that draws on the processor)
    … sides      3c: nine pictures of two people seen from the side, three ways and three seeds, and 2f's one that failed, asked for in the form and left waiting
    … make       the waiting pictures, one after another (--only all_0,…)
    … sheet      the clay and the pictures side by side
"""
from __future__ import annotations

import argparse
import json
import math
import os
import shutil
import subprocess
import sys
import time

import t2_consistency_rig as t2

FROM = t2.ROOT / "engine" / "spikes" / "out" / "w2g"
OUT = t2.OUT = t2.ROOT / "engine" / "spikes" / "out" / "w3"
t2.STATE = OUT / "state.json"
api, kept, keep, save = t2.api, t2.kept, t2.keep, t2.save
WORDS = {"char01": "woman in a black raincoat", "Walter": "old man in a yellow jumper"}


def serve(a) -> int:
    if not (OUT / "proj").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copytree(FROM / "proj", OUT / "proj", ignore=shutil.ignore_patterns("engine_out", "engine_tmp", "engine_in", "_temp", "logs"))
        shutil.copytree(FROM / "state_dir", OUT / "state_dir")
    a.project, a.state = str(OUT / "proj"), str(OUT / "state_dir")
    return t2.serve(a)


def _frames() -> list[dict]:
    return api("GET", "/board")["keyframes"]


def find(a) -> int:
    names = {m["id"]: m["name"] for m in api("GET", "/cast")["members"]}
    at: dict[str, list[str]] = {}
    for k in _frames():
        for w in api("GET", f"/cast/pictures/{k['picture']}")["who"]:
            if not w["box"]:
                at.setdefault(w["member"], []).append(k["id"])
    for m, kids in at.items():
        print(names[m], len(kids), "keyframes", flush=True)
        for j in api("POST", "/cast/find", {"member": m, "keyframes": kids, "settings": {"words": WORDS[names[m]]}})["jobs"]:
            t2.wait(j["id"])
    return 0


def _seen(st: dict) -> tuple[dict, dict[str, tuple[float, float, float]]]:
    """The camera's height and how far it looks down, and everybody as (to the right of it, ahead of it, turned to it)."""
    c = next(x for x in st["cameras"] if x["id"] == st["active_camera"])
    dx, dy, dz = (t - p for t, p in zip(c["target"], c["pos"]))
    flat = math.hypot(dx, dz)
    fx, fz = dx / flat, dz / flat
    who = {}
    for o in st["objects"]:
        if o["kind"] != "mannequin":
            continue
        x, z = o["transform"]["pos"][0] - c["pos"][0], o["transform"]["pos"][2] - c["pos"][2]
        who[o["name"]] = (x * -fz + z * fx, x * fx + z * fz, 0.0)
    return {"height": c["pos"][1], "down": math.degrees(math.atan2(-dy, flat)), "lens": c["focal_mm"]}, who


def stand(a) -> int:
    true = {s["name"]: s["id"] for s in api("GET", "/stages")["items"]} if isinstance(api("GET", "/stages"), dict) else {s["name"]: s["id"] for s in api("GET", "/stages")}
    rows = []
    for n, k in enumerate(_frames(), 1):
        cam, who = _seen(api("GET", f"/stages/{true[f'Keyframe {n}']}"))
        for way, lens in (("lens given", cam["lens"]), ("35 mm", 35.0)):
            r = api("POST", f"/board/keyframes/{k['id']}/clay", {"start": {"kind": "people", "lens_mm": lens}})
            got, there = _seen(api("GET", f"/stages/{r['arrangement']}"))
            print(f"{n} {way:10} camera {got['height']:.2f} m, {got['down']:.0f}° down (true {cam['height']:.2f} m, {cam['down']:.0f}°, {cam['lens']:.0f} mm)", r["begun"])
            for name, (side, ahead, _) in who.items():
                if name not in there:
                    print(f"     {name}: not there")
                    continue
                s2, a2, _ = there[name]
                rows.append((way, name, abs(math.hypot(s2, a2) / math.hypot(side, ahead) - 1)))
                print(f"     {name:7} right {s2:+.2f} (true {side:+.2f}) · ahead {a2:.2f} (true {ahead:.2f})")
    for way in ("lens given", "35 mm"):
        e = sorted(x[2] for x in rows if x[0] == way)
        print(f"{way}: how far away they stand is off by {e[len(e) // 2]:.0%} in the middle, {e[-1]:.0%} at worst, of {len(e)}")
    return 0


def read(a) -> int:
    all_ = api("GET", "/stages")
    true = {s["name"]: s["id"] for s in (all_["items"] if isinstance(all_, dict) else all_)}
    reads, truth = {}, {}
    for n, k in enumerate(_frames(), 1):
        st = api("GET", f"/stages/{true[f'Keyframe {n}']}")
        lens = next(c for c in st["cameras"] if c["id"] == st["active_camera"])["focal_mm"]
        t0 = time.time()
        t2.wait(api("POST", "/jobs", {"recipe": {"kind": "read_people", "picture": k["picture"], "lens_mm": lens}, "origin": {"suite": "generate", "surface": "read-people"}})["jobs"][0]["id"])
        r = reads[n] = api("GET", f"/cast/pictures/{k['picture']}")
        truth[n] = st
        print(n, k["picture"], f"{time.time() - t0:.1f} s", f"{len(r['read']['people'])} people, lens {r['read']['lens_mm']} mm", [p["box"] for p in r["read"]["people"]], flush=True)
    (OUT / "reads.json").write_text(json.dumps(reads), encoding="utf-8")
    (OUT / "truth.json").write_text(json.dumps(truth), encoding="utf-8")
    return 0


def twelve(a) -> int:
    """T1's twelve pictures once more, read as loom2 reads them: what its own figure makes of them is compared with the joints marked by hand."""
    pics = sorted((t2.ROOT / "engine" / "spikes" / "out" / "t1" / "pics").glob("*.png"))
    got = {}
    for f, rec in zip(pics, api("POST", "/assets/import", {"paths": [str(f) for f in pics]})["items"]):
        job = t2.wait(api("POST", "/jobs", {"recipe": {"kind": "read_people", "picture": rec["id"]}, "origin": {"suite": "generate", "surface": "read-people"}})["jobs"][0]["id"])
        got[f.stem] = api("GET", f"/cast/pictures/{rec['id']}")["read"]
        print(f.stem, len(got[f.stem]["people"]), "people", flush=True)
    (OUT / "twelve.json").write_text(json.dumps(got), encoding="utf-8")
    return 0


def look(a) -> int:
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1"}
    return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w3", "-g", f"w3 {a.what}"], cwd=str(t2.ROOT / "frontend"), env=env, timeout=1200).returncode


SEEDS = (t2.SEED, t2.SEED + 1, t2.SEED + 2)


def sides(a) -> int:
    old = json.loads((t2.ROOT / "engine" / "spikes" / "out" / "w2f" / "state.json").read_text(encoding="utf-8"))
    her, him = t2.A, old["b_profile"]
    name = {i: api("GET", f"/story/profiles/{i}")["name"] for i in (her, him)}
    for i in (her, him):                                                  # what an earlier try took from their clay goes again
        v = next(m for m in api("GET", "/cast")["members"] if m["id"] == i)["versions"][0]
        api("PUT", f"/cast/{i}/versions/{v['id']}/basis", {"basis": [{k: b[k] for k in ("asset_id", "shows", "cut_from")} for b in v["basis"] if b["shows"] in ("front", "face", "back")]})
        print(name[i], [b["shows"] for b in v["basis"]], v["appearance"], "·", v["outfit"])
    for j in api("GET", "/jobs?limit=200")["items"]:
        if j["status"] == "staged":
            api("POST", f"/jobs/{j['id']}/cancel")
    st = next(s for s in api("GET", "/stages")["items"] if s["name"] == "Keyframe 1")
    if not any(s["name"] == "Both from the side" for s in api("GET", "/stages")["items"]):
        new, full = api("POST", "/stages", {"name": "Both from the side"}), api("GET", f"/stages/{st['id']}")
        turn = {her: ([-0.65, 0, -0.35], 90), him: ([0.65, 0, -0.35], -90)}
        objs = [{**o, "transform": {**o["transform"], "pos": turn[o["profile_id"]][0], "rot": [0, turn[o["profile_id"]][1], 0]}} for o in full["objects"] if o.get("profile_id") in turn]
        api("PUT", f"/stages/{new['id']}", {**new, "objects": objs, "cameras": full["cameras"], "active_camera": full["active_camera"]})
    x = t2.SHOTS[0]
    plan = {"scene": "Both from the side", "names": [name[her], name[him]], "seeds": SEEDS, "place": old["places"]["1"], "words": x["words"].format(a=f"@{name[her]}", b=f"@{name[him]}") + t2.TAIL,
            "alone": f"@{name[her]} stands in an old second-hand bookshop{t2.TAIL}"}
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1", "RIG_PLAN": json.dumps(plan)}
    r = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w3", "-g", "w3 sides"], cwd=str(t2.ROOT / "frontend"), env=env, timeout=1200)
    if r.returncode:
        return r.returncode
    for key, v in json.loads((OUT / "sides.json").read_text(encoding="utf-8")).items():
        j = api("GET", f"/jobs/{v['job']}")["recipe"]
        print(key, "·", v["who"], "·", [x.get("note") or x.get("mention") for x in j["refs"]], j["seeds"], f"read at {j['ref_max_px']} px")
        if j.get("style_id") or j.get("style_text"):
            raise SystemExit(f"{key}: a look goes along ({j['style_text']}): these pictures are about the side somebody is seen from")
        save(j["clay"]["asset_id"], f"sides/{key}_clay.png")
    return 0


def make(a) -> int:
    for key, v in json.loads((OUT / "sides.json").read_text(encoding="utf-8")).items():
        if (a.only and key not in a.only.split(",")) or (OUT / "sides" / f"{key}.png").exists():
            continue
        api("POST", f"/jobs/{v['job']}/release")
        d = t2.wait(v["job"])
        save(d["result"]["asset_ids"][0], f"sides/{key}.png")
        print(key, time.strftime("%H:%M"), f"{d.get('wall_s')} s", flush=True)
    return 0


def sheet(a) -> int:
    from PIL import Image, ImageDraw
    d, w, h = OUT / "sides", 640, 360
    out = Image.new("RGB", (4 * w, 3 * h + 90), "#202020")
    t = ImageDraw.Draw(out)
    for c, (way, label) in enumerate((("clay", "the clay"), ("all", "all their basis pictures"), ("fit", "only what fits: the words alone"), ("side", "the side view from their clay"))):
        t.text((c * w + 8, 8), label, fill="white", font_size=18)
        for r in range(3):
            f = d / ("all_0_clay.png" if way == "clay" else f"{way}_{r}.png")
            if f.exists() and (way != "clay" or r == 0):
                out.paste(Image.open(f).convert("RGB").resize((w, h)), (c * w, 30 + r * (h + 10)))
    out.save(OUT / "sides_sheet.jpg", quality=92)
    if (d / "alone.png").exists():
        pics = [d / "alone_clay.png", t2.ROOT / "engine/spikes/out/w2f/made/her_side.png", d / "alone.png"]
        two = Image.new("RGB", (3 * 520, 640))
        for i, f in enumerate(pics):
            two.paste(Image.open(f).convert("RGB").resize((520, 640)), (i * 520, 0))
        two.save(OUT / "alone_sheet.jpg", quality=92)
    return 0


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=["serve", "find", "stand", "read", "twelve", "look", "sides", "make", "sheet"])
    ap.add_argument("what", nargs="?", default="clay")
    ap.add_argument("--only", default="")
    args = ap.parse_args()
    raise SystemExit({"serve": serve, "find": find, "stand": stand, "read": read, "twelve": twelve, "look": look, "sides": sides, "make": make, "sheet": sheet}[args.do](args))
