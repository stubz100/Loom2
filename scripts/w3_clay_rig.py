"""Wave 3 (D300, .docs/proto05/12-the-clay.md): a keyframe's own clay on real pictures. On a copy of 2g's scratch project: six keyframes of a
bookshop, each drawn over an arrangement that is known, so that what loom2 makes of the picture can be held against what is true.

    python scripts/w3_clay_rig.py serve    the orchestrator on the copy (stays up; made at the first start)
    … find       the outlines of everybody in the six (SAM 3, one job each)
    … stand      *Who is in the picture*: where it puts them, against where they stood (nothing runs)
    … read       everybody in the six read as bodies (SAM 3D Body, one job each), kept with the pictures and written to reads.json
    … twelve     T1's pictures read once more, to hold loom2's own figure against the joints marked by hand
    … look       pictures of the screens (a hidden browser that draws on the processor)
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


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("do", choices=["serve", "find", "stand", "read", "twelve", "look"])
    ap.add_argument("what", nargs="?", default="clay")
    args = ap.parse_args()
    raise SystemExit({"serve": serve, "find": find, "stand": stand, "read": read, "twelve": twelve, "look": look}[args.do](args))
