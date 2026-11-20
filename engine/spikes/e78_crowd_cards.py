"""Spike E78 (2026-11-20, the author's plan after E77): the crowd for Followed's street as two cards — each a clip of a row of townspeople
walking toward a held camera on a plain light-grey ground, keyed against that grey (no mask: every pixel unlike the ground kept, the
people's shadows kept as darkening), laid as a transparent card in the street's Clay scene and moved slowly forward through the shot's
camera. Nora is left out until the background is done. Step by step, the author looking at each before the next:

  stills  (GPU) Klein 9B: the near card (four people) and the far card (six people), two seeds each, full length, feet near the bottom
          edge, eye height, the camera square on — the product's t2i graph, one job at a time

    orchestrator/.venv/Scripts/python.exe engine/spikes/e78_crowd_cards.py stills
Outputs under engine/spikes/out/e78/ (git-ignored).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
import e75_storefront_strip as S  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
OUT = ROOT / "engine" / "spikes" / "out" / "e78"
OUT.mkdir(parents=True, exist_ok=True)
S.OUT = OUT
W, H = 1280, 720
CARD = ("A full-length photograph of {who} in everyday autumn clothes — coats, jackets, scarves, bags — walking toward the camera, {how}, "
        "seen straight on from eye height with the camera held still; their whole bodies in view, their feet near the bottom of the picture, "
        "room above their heads. A plain, seamless, even light-grey studio backdrop and floor, nothing else: no street, no walls, no props. "
        "Soft even light, soft shadows under their feet; natural, photographic.")
CARDS = {
    "near": CARD.format(who="four ordinary townspeople", how="side by side in one loose row, all at the same distance from the camera"),
    "far": CARD.format(who="six ordinary townspeople", how="in one loose row a little apart, all at the same distance from the camera"),
}
SEEDS = (781, 782)
# the author after the first stills (near 782, far 782): not a group in a row — people scattered across, as E77's crowd; each card's
# people within a band of distance (a farther one's feet higher in the picture, where the ground behind the card would be)
SCATTER = ("A wide photograph from eye height, the camera held still and level, of {who} walking toward the camera, scattered across the "
           "picture {where}: each on their own or in a pair, at different distances and spread from left to right, nobody in a row, some "
           "looking ahead, some aside. Ordinary townspeople in everyday clothes of many kinds — coats, jackets, a raincoat, a cardigan, jeans, "
           "skirts, bags. Their whole bodies in view. A plain, seamless, even light-grey studio backdrop and floor, nothing else: no street, "
           "no walls, no props. Soft even light, soft shadows under their feet; natural, photographic.")
CARDS2 = {
    "near": SCATTER.format(who="four people", where="between five and nine metres away"),
    "far": SCATTER.format(who="seven people", where="between twelve and twenty metres away, small in the picture"),
}
SEEDS2 = (782, 784)


def stills() -> int:
    return _stills(CARDS, SEEDS, "stills_sheet.jpg", "still")


# ---- layout (the author's choice after the scattered stills: lay the scatter out in Clay first) --------------------------------------
# Klein spreads people left to right but hardly in depth; E77's crowd was scattered because the clay set each walker's place. Here each
# card's walkers stand in Followed's scene (E76's spike copy; the street, Nora, the passers-by and E77's walkers hidden) at real depths
# before a held camera at the shot camera's height and tilt (1.45 m, 0.25 m down over 4 m, 35 mm); Clay renders the clay, Klein paints it
# (the clay method, the product's Stage shot) on light grey with the author's pick (782) as the reference for who and what they wear.
CAM_CARD = "cam_e78card"
CAM_POS, CAM_TARGET = [0.0, 1.45, 10.0], [0.0, 1.2, 6.0]
# (x, distance from the camera, sex, height, speed) — walking toward the camera (+z); trim_in staggers each walker's step
NEAR = [(-1.8, 5.6, "female", 1.66, 1.1), (-0.3, 8.6, "male", 1.82, 1.2), (1.2, 6.4, "female", 1.62, 1.0), (1.8, 6.7, "male", 1.78, 1.0)]
FAR = [(-3.2, 13.0, "male", 1.80, 1.2), (-1.5, 17.5, "female", 1.64, 1.1), (-1.0, 17.9, "male", 1.84, 1.1), (0.6, 12.5, "female", 1.70, 1.3),
       (2.0, 19.5, "male", 1.76, 1.0), (3.0, 15.0, "female", 1.60, 1.2), (4.0, 14.2, "male", 1.88, 1.15)]
LAYOUT = {"near": ("fig_e78n", NEAR), "far": ("fig_e78f", FAR)}
LAYOUT_WORDS = ("Ordinary townspeople in everyday clothes of many kinds — coats, jackets, a raincoat, a cardigan, jeans, skirts, bags — walking "
                "toward the camera, each on their own or in a pair, some looking ahead, some aside. A plain, seamless, even light-grey studio "
                "backdrop and floor, nothing else: no street, no walls, no props. Soft even light, soft shadows under their feet; natural, photographic.")
# E78 layout first run: with the pick as a reference Klein drew the reference's row and ignored the clay — `noref` leaves it out (E77 had none)
NOREF = len(sys.argv) > 2 and sys.argv[2] == "noref"
SUFFIX = "_noref" if NOREF else ""
REF_NOTE = "the same kind of people and everyday clothes as in this picture — not their places: the clay sets where everyone stands"


def _scene(card: str | None) -> None:
    """The stage for a card: its walkers shown (riding on the plate), every other figure and the street hidden; the held camera added."""
    import copy
    import math
    import e77_crowd_grey as C77
    S.OUT = OUT
    sp, st = C77._stage()
    objs = {o["id"]: o for o in st["objects"]}
    body = {"male": objs["fig_uzxq4e4m"], "female": objs[C77.NORA]}
    if not any(o["id"].startswith("fig_e78") for o in st["objects"]):
        k = 0
        for prefix, rows in LAYOUT.values():
            for j, (x, d, sex, height, speed) in enumerate(rows):
                wid = f"{prefix}{j + 1}"
                z0 = CAM_POS[2] - d
                path = [[x, z0], [x, z0 + 8.0]]
                o = copy.deepcopy(body[sex])
                o.update({"id": wid, "name": f"E78 {prefix[-1]}{j + 1}", "profile_id": None, "version": None, "shadow_proxy": None, "visible": False,
                          "exact": False, "colour_id": 2 + k % 8, "path": path, "locked": False})
                o["body"]["height_m"] = height
                o["transform"] = {"pos": [x, 0.0, z0], "rot": [0, 0, 0], "scale": [1, 1, 1]}
                o["pose"] = {"preset": "stand", "joints": {}, "extra": {}, "ground": 0.0, "pins": {}, "contacts": {}, "gaze": None}
                st["objects"].append(o)
                st["tracks"][wid] = [{"id": f"blk_{wid[4:]}", "source": {"kind": "library", "id": "mot_b94b75c32127", "clip": "Walk_Loop"}, "start": 0,
                                      "trim_in": round((k * 0.37) % 1.1, 2), "trim_out": None, "loops": 0, "speed": speed, "blend_in": 0, "blend_out": 0,
                                      "in_place": False, "foot_lock": True, "ground": True, "mirror": False, "path": True,
                                      "length": round(math.dist(*path) / (0.031 * speed))}]
                k += 1
        st["cameras"] = [c for c in st["cameras"] if c["id"] != CAM_CARD] + [
            {"id": CAM_CARD, "name": "Crowd card", "pos": CAM_POS, "target": CAM_TARGET, "roll": 0.0, "focal_mm": 35.0, "sensor_mm": 36.0}]
        st["keyframes"]["camera"][CAM_CARD] = [{"frame": f, "ease": "ease", "pos": CAM_POS, "target": CAM_TARGET, "focal_mm": 35} for f in (0, 240)]
    mine = LAYOUT[card][0] if card else None
    for o in st["objects"]:
        if o["kind"] == "set" or o["id"] in (C77.NORA, *C77.OTHERS) or o["id"].startswith("fig_e77w"):
            o["visible"] = False
        elif o["id"].startswith("fig_e78"):
            o["visible"], o["exact"] = bool(mine and o["id"].startswith(mine)), False
    sp.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")


PICKS = {"near": "ast_ce1c1127", "far": "ast_399c3964"}           # the author: seed 782 without the reference, the extra people accepted
CLIP_LEAD = "A crowd of ordinary townspeople walking toward the camera on the spot, each staying where they stand, as on a treadmill."
CLIP_TAIL = ("Their legs and arms swing as they walk; nobody comes closer or goes farther, nobody leaves; the camera is held still. A plain, "
             "seamless, even light-grey studio backdrop and floor, nothing else.")
CLIP_PLACE = "Everyday clothes, soft even light, soft shadows under their feet; natural, photographic"


def _in_place(card: str) -> None:
    """The card's walkers walking on the spot (the block in place, no path) where they stood at frame 0 — the step the still was made at."""
    import e77_crowd_grey as C77
    _scene(card)
    sp, st = C77._stage()
    prefix = LAYOUT[card][0]
    for oid, blocks in st["tracks"].items():
        if oid.startswith(prefix):
            for b in blocks:
                b["in_place"], b["path"] = True, False
    sp.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")


def clip() -> None:
    """Step 2, per card: the walkers on the spot, Clay's build through the held camera (the depth of people walking in place), the author's
    pick made the plate's still (no anchor stills: E77's anchors changed the people), the clip's sentences worded for walking on the spot,
    and LTX-2.3 from the still on that depth (the product's generated plate, CA3)."""
    import e28_props as P
    import e76_street_set as E
    import e77_crowd_grey as C77
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    S.OUT = OUT
    P.OUT = OUT
    E._vite()
    st_path = OUT / "state.json"
    s = json.loads(st_path.read_text(encoding="utf-8")) if st_path.is_file() else {}
    clips = s.setdefault("clips", {})
    for card in LAYOUT:
        c = clips.setdefault(card, {})
        if not c.get("final"):
            _in_place(card)
            app = P.App(E.PROJ)
            try:
                t0 = time.time()
                r = subprocess.run(["node", str(ROOT / "engine" / "spikes" / "e77_browser.cjs"), E.SHOT, E.STAGE, CAM_CARD, f"E78 {card} card on the spot", "default", "make"],
                                   cwd=str(ROOT / "frontend"), capture_output=True, text=True, encoding="utf-8",
                                   env={**os.environ, "NODE_PATH": str(ROOT / "frontend" / "node_modules")}, timeout=1800)
                (OUT / f"browser_clip_{card}.log").write_text(r.stderr, encoding="utf-8")
                if r.returncode != 0:
                    raise RuntimeError(r.stderr[-2000:])
                out = json.loads(r.stdout.strip().splitlines()[-1])
                S.log(f"{card}: Clay build on the spot {out} in {time.time() - t0:.0f} s")
            finally:
                app.close()
            c["final"] = out["final_id"]
            FinalStore(Workspace(E.PROJ)).update_layer(c["final"], "plate", still_asset_id=PICKS[card], beats=[])
            st_path.write_text(json.dumps(s, indent=1), encoding="utf-8")
        if c.get("clip_id"):
            continue
        fid = c["final"]
        app = P.App(E.PROJ)
        try:
            P.api("PUT", f"/finals/{fid}/plate/run", {"path_lead": CLIP_LEAD, "path_tail": CLIP_TAIL})
            P.api("PUT", f"/finals/{fid}/layers/plate/method", {"method": "generated", "prompt_text": CLIP_PLACE})
            E._drain_watched(f"{card} card: LTX-2.3 from the still on the walkers' depth (on the spot)")
            plate = next(x for x in P.api("GET", f"/finals/{fid}")["layers"] if x["id"] == "plate")
            if plate["status"] != "done":
                raise RuntimeError(f"{card}: the plate {plate['status']} {plate.get('error')}")
            c["clip_id"] = plate["clip_id"]
            st_path.write_text(json.dumps(s, indent=1), encoding="utf-8")
        finally:
            app.close()
    _scene(None)
    store = FinalStore(Workspace(E.PROJ))
    pick = [0, 40, 80, 120, 160]
    tw, th = 424, 240
    sh = Image.new("RGB", (tw * len(pick), 2 * (th + 22)), (18, 18, 20))
    for r_, card in enumerate(LAYOUT):
        fr = sorted(store.frames_dir(clips[card]["final"], "plate").glob("*.png"))
        ims = [Image.open(p).convert("RGB") for p in fr]
        S.write_video(ims, OUT / f"card_{card}.mp4", fps=16)
        for c_, i in enumerate(pick):
            sh.paste(ims[min(i, len(ims) - 1)].resize((tw, th), Image.LANCZOS), (c_ * tw, r_ * (th + 22) + 22))
        ImageDraw.Draw(sh).text((6, r_ * (th + 22) + 5), f"{card} card on the spot — frames {', '.join(map(str, pick))} of {len(ims)}", fill=(235, 235, 235))
    sh.save(OUT / "clips_sheet.jpg", quality=90)
    S.log(f"clips: {OUT / 'clips_sheet.jpg'}, card_near.mp4, card_far.mp4")
    _ = C77


def layout() -> None:
    """Per card: the scene set (its walkers only), Clay's build through the held camera (its clay pass at frame 0), then Klein's Stage
    shot by the clay method from that clay — the plate still's words (D184's lead: only the people the clay shows), the author's pick as
    a reference, seeds 782 and 784; one job at a time."""
    import e28_props as P
    import e76_street_set as E
    import e77_crowd_grey as C77
    from loom2.finals import PLATE_LEAD_PEOPLE, FinalStore
    from loom2.workspace import Workspace
    S.OUT = OUT
    P.OUT = OUT
    E._vite()
    st_path = OUT / "state.json"
    s = json.loads(st_path.read_text(encoding="utf-8")) if st_path.is_file() else {}
    made = s.setdefault("layout", {})
    for card in LAYOUT:
        _scene(card)
        app = P.App(E.PROJ)
        try:
            if not made.get(card, {}).get("final"):
                t0 = time.time()
                r = subprocess.run(["node", str(ROOT / "engine" / "spikes" / "e77_browser.cjs"), E.SHOT, E.STAGE, CAM_CARD, f"E78 {card} card clay", "default", "make"],
                                   cwd=str(ROOT / "frontend"), capture_output=True, text=True, encoding="utf-8",
                                   env={**os.environ, "NODE_PATH": str(ROOT / "frontend" / "node_modules")}, timeout=1800)
                (OUT / f"browser_{card}.log").write_text(r.stderr, encoding="utf-8")
                if r.returncode != 0:
                    raise RuntimeError(r.stderr[-2000:])
                out = json.loads(r.stdout.strip().splitlines()[-1])
                S.log(f"{card}: Clay build {out} in {time.time() - t0:.0f} s")
                made[card] = {"final": out["final_id"]}
                st_path.write_text(json.dumps(s, indent=1), encoding="utf-8")
            fid = made[card]["final"]
            clay = FinalStore(Workspace(E.PROJ)).pass_dir(fid, "plate", "clay") / "0000.png"
            Image.open(clay).convert("RGB").save(OUT / f"layout_{card}_clay.png")
            ids = [a["id"] for a in P.api("POST", "/assets/import", {"paths": [str(clay), str(OUT / f"scatter_{card}_782.png")], "suite": "story"})["items"]]
            for seed in (782, 784):
                key = f"seed_{seed}{SUFFIX}"
                if made[card].get(key):
                    continue
                recipe = {"kind": "stage_shot", "stage_id": E.STAGE, "camera_id": CAM_CARD, "passes": {"clay": ids[0]}, "method": "clay", "empty": False,
                          "prompt_text": f"{PLATE_LEAD_PEOPLE} {LAYOUT_WORDS}", "refs": [] if NOREF else [{"asset_id": ids[1], "note": REF_NOTE}], "mentions": [],
                          "seeds": [seed], "width": W, "height": H, "model_id": None}
                t0 = time.time()
                jid = P.api("POST", "/jobs", {"recipe": recipe})["jobs"][0]["id"]
                j = P.wait_job(jid, timeout=1800)
                if j["status"] != "done":
                    P.api("POST", "/queue/pause")
                    raise RuntimeError(f"{card} {seed}: {j['status']} {j.get('error')} — the queue paused, stopping")
                aid = j["result"]["asset_ids"][0]
                rel = P.api("GET", f"/assets/{aid}")["path"]
                Image.open(E.PROJ / rel).convert("RGB").save(OUT / f"layout_{card}_{seed}{SUFFIX}.png")
                S.record({"what": f"layout {card} {seed}", "job": jid, "s": round(time.time() - t0, 1), "asset": aid})
                S.log(f"{card} {seed}: Klein from the clay {time.time() - t0:.0f} s ({aid})")
                made[card][key] = aid
                st_path.write_text(json.dumps(s, indent=1), encoding="utf-8")
        finally:
            app.close()
    _scene(None)
    tw, th = 640, 360
    sh = Image.new("RGB", (3 * tw, 2 * (th + 22)), (18, 18, 20))
    for r_, card in enumerate(LAYOUT):
        for c_, (name, f) in enumerate([("the clay (Clay's layout)", f"layout_{card}_clay.png"), (f"Klein, seed 782{SUFFIX}", f"layout_{card}_782{SUFFIX}.png"), (f"Klein, seed 784{SUFFIX}", f"layout_{card}_784{SUFFIX}.png")]):
            x, y = c_ * tw, r_ * (th + 22)
            sh.paste(Image.open(OUT / f).convert("RGB").resize((tw, th), Image.LANCZOS), (x, y + 22))
            ImageDraw.Draw(sh).text((x + 6, y + 5), f"{card} card · {name}", fill=(235, 235, 235))
    sh.save(OUT / f"layout_sheet{SUFFIX}.jpg", quality=90)
    S.log(f"layout: {OUT / f'layout_sheet{SUFFIX}.jpg'}")
    _ = C77


def stills2() -> int:
    return _stills(CARDS2, SEEDS2, "stills2_sheet.jpg", "scatter")


def _stills(cards: dict[str, str], seeds: tuple[int, ...], sheet: str, tag: str) -> int:
    from e12_angles import Engine
    from e68a_h3 import ENGINE, engine_up
    from loom2.engine.graphs import build_t2i
    from loom2.models import registry
    from loom2.recipes import T2I
    from loom2.roster import Roster
    registry.load()
    roster = Roster(Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models")), variant="full").scan()
    oi = json.loads((ROOT / "engine" / "spikes" / "out" / "object_info_v0.39.0.json").read_text(encoding="utf-8"))
    oi = oi.get("object_info", oi)
    if engine_up():
        print("an engine is already listening on 8188 — stop it first (one GPU job at a time)"); return 2
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(ROOT / "scripts" / "engine-start.ps1")], stdout=(OUT / "engine.log").open("a", encoding="utf-8"),
                           stderr=subprocess.STDOUT, text=True)
    made = []
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        job = S.Job(Engine(ENGINE), oi)
        for card, words in cards.items():
            for seed in seeds:
                what = f"{card}_{seed}"
                c = build_t2i(T2I(model_id=S.MODEL, prompt_mode="text", prompt_text=words, width=W, height=H, seeds=[seed]), roster, seed, f"e78/{what}")
                im = job.run(c.graph, c.output_node, what).resize((W, H))
                im.save(OUT / f"{tag}_{what}.png")
                made.append((what, im))
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(ROOT / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    tw, th = 640, 360
    sh = Image.new("RGB", (2 * tw, 2 * (th + 22)), (18, 18, 20))
    for k, (what, im) in enumerate(made):
        x, y = (k % 2) * tw, (k // 2) * (th + 22)
        sh.paste(im.resize((tw, th), Image.LANCZOS), (x, y + 22))
        ImageDraw.Draw(sh).text((x + 6, y + 5), f"{'near card' if what.startswith('near') else 'far card'} · seed {what.split('_')[1]}", fill=(235, 235, 235))
    sh.save(OUT / sheet, quality=90)
    S.log(f"{tag}: {OUT / sheet}")
    return 0


if __name__ == "__main__":
    sys.exit({"stills": stills, "stills2": stills2, "layout": layout, "clip": clip}[sys.argv[1]]() or 0)
