"""T2 (D291, .docs/proto05/09-consistency.md §6): which way of making a keyframe keeps who AND where. The same 8 keyframes — two characters, one
place, one prop — made in five ways from the same words and the same basis pictures, on a copy of a scratch project, one GPU job at a time.

  A   words + basis pictures, FLUX.2 dev (Turbo)                      no clay
  B   over the grey clay, Klein 9B (Clay's Still as it is today)      grey clay + basis
  C   over the clay in its own colours: FLUX.2 dev (C) and Klein (Ck) the coloured picture as image 1 + basis
  D   the coloured clay picture refined, FLUX.2 dev                    starts from the picture itself + basis
  E   B's picture, then each person redone inside their outline, FLUX.2 dev, with their basis

Marks, written before the first run (09 §6): right people in the right places in 8 of 8, and at least 6 of 8 "the same person, the same coat" to the
author's eye, on sheets that do not say which way is which. Measured beside it: how many people, the right one at the right place (by the clay's
outlines), FaceSim to each one's portrait where a face is read (≥ 0.45 reads as the same person), the time.

Steps (each is run by hand and looked at before the next):

    python scripts/t2_consistency_rig.py serve            the rig's orchestrator on the copy (stays up; ends the engine when stopped)
    … cast      the second character's portrait and standing pictures, both characters' basis pictures
    … body      the picked standing picture → body fit and 3D body
    … clay      the 8 arrangements in the app's 3D view → grey clay, coloured clay, outlines (browser)
    … ways      the ways (--only A,B,… --shots 1,2,…)
    … read      the measures and the blind sheets
"""
from __future__ import annotations

import argparse
import io
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]
PORT, TOKEN = 8799, "devtoken"
OUT = ROOT / "engine" / "spikes" / "out" / "t2"
STATE = OUT / "state.json"                       # what was made: ids by name
SEED = 20261228
A, PUMP, SHOP = "prf_0e484e9e", "prf_7f4e722b", "prf_4819cf9a"     # char01, the petrol pump, the bookshop all round
WHO = {"a": "a young woman with long dark brown hair, wearing a long black hooded raincoat, the hood up, black trousers and black shoes",
       "b": "a stout old man of seventy with a short white beard, round wire glasses and a grey flat cap, wearing a thick mustard yellow knitted jumper, brown corduroy "
            "trousers and brown leather boots"}


def api(method: str, path: str, body=None, raw: bool = False, data: bytes | None = None):
    payload = data if data is not None else (None if body is None else json.dumps(body).encode())
    req = urllib.request.Request(f"http://127.0.0.1:{PORT}{path}", data=payload, method=method,
                                 headers={"X-Loom-Token": TOKEN, "Content-Type": "application/octet-stream" if data is not None else "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=600) as r:
            return r.read() if raw else json.loads(r.read().decode() or "null")
    except urllib.error.HTTPError as e:
        raise SystemExit(f"{method} {path} → {e.code} {e.read().decode()[:600]}")


def kept() -> dict:
    return json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}


def keep(**kw) -> dict:
    s = {**kept(), **kw}
    STATE.write_text(json.dumps(s, indent=1), encoding="utf-8")
    return s


def wait(jid: str) -> dict:
    """The job at its end; a failed one ends the run — nothing is queued after a fault (D97)."""
    while (j := api("GET", f"/jobs/{jid}"))["status"] not in ("done", "failed", "cancelled"):
        time.sleep(1)
    print(f"  {j['status']} in {j.get('wall_s')} s · {j.get('vram_peak_gb')} GB {j.get('error') or ''}", flush=True)
    if j["status"] != "done":
        raise SystemExit(f"{jid} {j['status']}: {j.get('error')}")
    return j


def run(recipe: dict) -> tuple[str, dict]:
    j = wait(api("POST", "/jobs", {"recipe": recipe})["jobs"][0]["id"])
    return j["result"]["asset_ids"][0], j


def save(aid: str, name: str) -> Path:
    p = OUT / name
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(api("GET", f"/assets/{aid}/file", raw=True))
    return p


def dev(words: str, refs: list[str], w: int, h: int, seed: int = SEED, **kw) -> dict:
    return {"kind": "t2i", "model_id": "flux2-dev-fp8mixed", "turbo": True, "prompt_mode": "text", "prompt_text": words, "refs": [{"asset_id": r} for r in refs],
            "width": w, "height": h, "seeds": [seed], **kw}


def serve(a) -> int:
    from m1_acceptance import port_busy
    from loom2.config import AppState
    if port_busy(8188) or port_busy(PORT):
        raise SystemExit("the engine's or the rig's port is busy — one GPU job at a time (rule 10)")
    AppState(Path(a.state)).update_settings({"models_root": os.environ.get("LOOM2_MODELS", "F:/loom2-models"), "mounted_model_trees": [], "variant": "full", "engine": {"port": 8188}})
    return subprocess.call([sys.executable, "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                           cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN, "PYTHONIOENCODING": "utf-8"})


def cast(a) -> int:
    ver = api("GET", f"/story/profiles/{A}")["versions"][0]
    front_a = ver["anim_ref_asset_id"]
    s = keep(a_front=front_a)
    save(front_a, "basis/a_front.png")
    if "b_face" not in s:
        print("the old man's portrait", flush=True)
        s = keep(b_face=run(dev(f"A photograph, close-up portrait of {WHO['b']}. Neutral light grey studio background, soft even light, looking into the camera, calm.", [], 1024, 1024))[0])
        save(s["b_face"], "basis/b_face.png")
    if "a_face" not in s:
        print("her close-up", flush=True)
        s = keep(a_face=run(dev("A photograph, close-up portrait of the woman in image 1, the same face, the same black hooded raincoat with the hood up. Neutral light grey studio "
                                "background, soft even light, looking into the camera, calm.", [front_a], 1024, 1024))[0])
        save(s["a_face"], "basis/a_face.png")
    if "b_profile" not in s:
        p = api("POST", "/story/profiles", {"name": "Walter", "cls": "character", "hero_asset_id": s["b_face"], "appearance": WHO["b"].split(", wearing ")[0],
                                            "outfit": WHO["b"].split(", wearing ")[1]})
        s = keep(b_profile=p["id"])
    if "b_fronts" not in s:
        print("his standing picture, two of them", flush=True)
        made = api("POST", f"/story/profiles/{s['b_profile']}/versions/v1/anim-ref", {"side": "front", "count": 2})
        ids = [x for j in made["job_ids"] for x in wait(j)["result"]["asset_ids"]]
        s = keep(b_fronts=ids)
        for i, x in enumerate(ids):
            save(x, f"basis/b_front_{i}.png")
    if "a_back" not in s:
        print("her from behind", flush=True)
        s = keep(a_back=run(dev("A photograph of the woman in image 1 seen from directly behind, her whole figure from head to feet, standing, arms a little away from the body: the same "
                                "long black hooded raincoat with the hood up, black trousers, black shoes. Neutral light grey studio background, soft even light.", [front_a], 768, 1152))[0])
        save(s["a_back"], "basis/a_back.png")
    return 0


def body(a) -> int:
    s = kept()
    pick = s["b_fronts"][a.pick]
    base = f"/story/profiles/{s['b_profile']}/versions/v1"
    s = keep(b_front=pick)
    v = lambda: api("GET", f"/story/profiles/{s['b_profile']}")["versions"][0]  # noqa: E731
    if v()["anim_ref_asset_id"] != pick:           # choosing it starts the fit and the 3D body
        api("PUT", f"{base}/anim-ref", {"side": "front", "asset_id": pick})
    t0 = time.time()
    while not v()["body_fit_from"]:
        if time.time() - t0 > 300:
            raise SystemExit("the body was not fitted in five minutes")
        time.sleep(1)
    print(f"fitted after {round(time.time() - t0)} s; the 3D body", flush=True)
    while not v()["shell_asset_id"]:
        bad = [j["error"] for j in api("GET", "/jobs")["items"] if j["status"] == "failed" and (j.get("origin") or {}).get("ref") == s["b_profile"]]   # his own; the copied project has old ones
        if bad or time.time() - t0 > 1500:
            raise SystemExit(f"no 3D body: {bad[:1]}")
        time.sleep(2)
    print(f"3D body after {round(time.time() - t0)} s", flush=True)
    if "b_close" not in s:                         # the "portrait" came out as a whole figure; hers is a close-up, so his has to be one too
        print("his close-up", flush=True)
        s = keep(b_close=run(dev("A photograph, close-up portrait of the old man in image 1, the same face, the same glasses, beard and grey flat cap, head and shoulders filling the "
                                 "picture. Neutral light grey studio background, soft even light, looking into the camera, calm.", [s["b_face"]], 1024, 1024))[0])
        save(s["b_close"], "basis/b_close.png")
    if "b_back" not in s:
        print("him from behind", flush=True)
        s = keep(b_back=run(dev("A photograph of the old man in image 1 seen from directly behind, his whole figure from head to feet, standing, arms a little away from the body: the same "
                                "grey flat cap, mustard yellow knitted jumper, brown corduroy trousers, brown leather boots. Neutral light grey studio background, soft even light.", [pick], 768, 1152))[0])
        save(s["b_back"], "basis/b_back.png")
    return 0


def colours(a) -> int:
    """Her 3D body again with its colours: the kept one was made without (a body is drawn grey today). The same picture, seed and settings."""
    params = api("GET", "/assets/ast_edf176c6")["params"]
    recipe = {**params["recipe"], "texture": True, "seeds": [params["seed"]]}
    j = wait(api("POST", "/jobs", {"recipe": recipe, "origin": {"suite": "story", "surface": "character_shell", "ref": A, "payload": {"version": "v1", "from": params["recipe"]["asset_id"]}}})["jobs"][0]["id"])
    print("her body:", keep(a_body=j["result"]["asset_ids"][0])["a_body"], "· the version has", api("GET", f"/story/profiles/{A}")["versions"][0]["shell_asset_id"])
    return 0


# The bookshop stays out of the clay: its relief (one picture all round, 1–3 m deep) hides the people from any camera but the one it was taken from, as
# the first try showed. Every way gets it as a basis picture instead.
# The arrangements (metres; the bookshop's own camera stands at the origin, 1.6 m up, the reading table ahead of it at −z). `who`: left to right as the
# camera sees them. The words are the same for every way; they say who is where, as a person writing a storyboard would.
SHOTS = [
    dict(n=1, name="facing each other", cam=dict(pos=[0, 1.55, 2.0], target=[0, 1.05, -1.0], focal_mm=28), a=("stand", [-0.85, 0, -0.35], 60), b=("stand", [0.85, 0, -0.35], -60), pump=None, who="ab",
         words="On the left {a}, on the right {b}. They stand facing each other in an old second-hand bookshop"),
    dict(n=2, name="sides crossed", cam=dict(pos=[0, 1.55, 2.0], target=[0, 1.05, -1.0], focal_mm=28), a=("arms_crossed", [0.85, 0, -0.35], -40), b=("point", [-0.85, 0, -0.35], 50), pump=None, who="ba",
         words="On the left {b}, pointing at the woman. On the right {a}, her arms crossed. They stand in an old second-hand bookshop"),
    dict(n=3, name="her from behind", cam=dict(pos=[-0.5, 1.7, 2.1], target=[0.25, 1.15, -1.0], focal_mm=32), a=("stand", [-0.45, 0, 0.55], 172), b=("stand", [0.65, 0, -0.75], -20), pump=None, who="ab",
         words="In the foreground on the left, seen from behind, {a}. Further away on the right, facing us, {b}. An old second-hand bookshop"),
    dict(n=4, name="from above", cam=dict(pos=[0.1, 2.75, 1.5], target=[0, 0.5, -0.45], focal_mm=26), a=("stand", [-0.7, 0, -0.3], 60), b=("stand", [0.7, 0, -0.3], -60), pump=None, who="ab",
         words="Seen from high above: on the left {a}, on the right {b}, standing on the worn wooden floor of an old second-hand bookshop"),
    dict(n=5, name="close, him", cam=dict(pos=[0.15, 1.6, 0.85], target=[0.0, 1.5, -0.3], focal_mm=60), a=None, b=("stand", [0, 0, -0.3], 8), pump=None, who="b",
         words="A close-up of {b}, looking past the camera, in an old second-hand bookshop"),
    dict(n=6, name="over his shoulder", cam=dict(pos=[0.7, 1.68, 1.35], target=[-0.35, 1.4, -0.8], focal_mm=40), a=("stand", [-0.35, 0, -0.55], 28), b=("stand", [0.5, 0, 0.45], 205), pump=None, who="ab",
         words="Over the shoulder of {b}, who is seen from behind on the right, we look at {a}, on the left, facing him. An old second-hand bookshop"),
    dict(n=7, name="with the pump", cam=dict(pos=[-0.2, 1.45, 2.1], target=[0.0, 1.05, -1.0], focal_mm=26), a=("reach", [-0.95, 0, -0.3], 70), b=("wave", [1.05, 0, -0.45], -30), pump=([0.05, 0, -0.75], 0), who="ab",
         words="On the left {a}, reaching up with both arms. In the middle an old red petrol pump. On the right {b}, waving. An old second-hand bookshop"),
    dict(n=8, name="she crouches", cam=dict(pos=[1.1, 1.2, 1.9], target=[-0.1, 0.85, -0.6], focal_mm=28), a=("crouch", [0.65, 0, 0.1], -60), b=("stand", [-0.6, 0, -0.45], 40), pump=([-1.5, 0, -0.9], 40), who="ba",
         words="On the left {b} beside an old red petrol pump. On the right {a}, crouching. An old second-hand bookshop"),
]
SIZE = (1280, 720)


def clay(a) -> int:
    """The eight arrangements in the app's own 3D view. `--shots` lays out some again."""
    s = kept()
    (OUT / "clay").mkdir(exist_ok=True)
    if "shot" not in s:
        r = api("POST", "/story/flow/shots", {"title": f"T2 {time.strftime('%H%M')}", "scene": "new"})
        shot = api("GET", f"/story/shots/{r['shot_id']}")
        s = keep(shot=shot["id"], stage=next(v for v in shot["versions"] if v["id"] == shot["current"])["stage_id"])
    fig = lambda f: f and {"pose": f[0], "pos": f[1], "yaw": f[2]}  # noqa: E731
    name = lambda pid: api("GET", f"/story/profiles/{pid}")["name"]  # noqa: E731
    plan = {"shot": s["shot"], "stage": s["stage"], "a": A, "b": s["b_profile"], "pump": PUMP, "place": SHOP, "place_name": name(SHOP), "pump_name": name(PUMP), "w": SIZE[0], "h": SIZE[1],
            "shots": [{"n": x["n"], "cam": x["cam"], "a": fig(x["a"]), "b": fig(x["b"]), "pump": x["pump"] and {"pos": x["pump"][0], "yaw": x["pump"][1]}} for x in SHOTS if not a.shots or x["n"] in a.shots]}
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_PLAN": json.dumps(plan)}
    r = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.t2"], cwd=str(ROOT / "frontend"), env=env, timeout=900)
    if r.returncode:
        raise SystemExit("the arrangements were not all drawn")
    made = json.loads((OUT / "browser.json").read_text(encoding="utf-8"))
    s = kept()
    keep(clay={**s.get("clay", {}), **{n: {"camera": m["camera"], **m["passes"]["assets"], "legend": m["passes"].get("legend")} for n, m in made.items()}})
    for n, m in made.items():
        for p, aid in m["passes"]["assets"].items():
            save(aid, f"clay/{n}_{p}.png")
    return 0


# ---- the ways ---------------------------------------------------------------------------------------------------------------------------
DEV, KLEIN = "flux2-dev-fp8mixed", "klein-9b"
BEHIND = {3: "a", 6: "b"}                        # who is seen from behind: their basis is their back
NOTE = {"a_front": "the woman: her whole figure", "a_face": "the woman's face", "a_back": "the woman from behind", "b_front": "the old man: his whole figure",
        "b_close": "the old man's face", "b_back": "the old man from behind", "pump": "the red petrol pump", "place": "the bookshop they are in"}
COLOUR_LEAD = ("Image 1 is a rough 3D arrangement of this exact shot, its figures and things already in their own colours, on a plain grey ground. Render it as a finished cinematic "
               "photograph: keep image 1's camera, framing, composition, and every figure's pose, position and size exactly; the faces, hair and clothes come from the other images; the "
               "plain grey ground becomes the real place described below, nothing stays grey.")
TAIL = ". A cinematic photograph, warm lamp light, shelves full of old books."


def words(x: dict) -> str:
    return x["words"].format(**WHO) + TAIL


def basis(x: dict, room: int) -> list[dict]:
    """The basis pictures of a keyframe, the most needed first; `room`: how many the model takes beside a clay picture."""
    s, n = kept(), x["n"]
    whole = [f"{w}_back" if BEHIND.get(n) == w else f"{w}_front" for w in x["who"]]
    names = whole + (["pump"] if x["pump"] else []) + ["place"] + [{"a": "a_face", "b": "b_close"}[w] for w in x["who"] if BEHIND.get(n) != w]
    if n == 5:
        names = ["b_close", "b_front", "place"]    # a close-up: the face first
    ids = {**s, "pump": s["pump_pic"], "place": s["places"][str(n)]}
    return [{"asset_id": ids[k], "note": NOTE[k]} for k in names[:room]]


def bring(path: Path) -> str:
    return api("POST", "/assets/import", {"paths": [str(path)]})["items"][0]["id"]


def prepare() -> None:
    """The pictures every way takes: the bookshop as each keyframe's camera would face it (a flat view cut from its all-round picture), the pump, the coloured clay."""
    import numpy as np
    from PIL import Image
    s = kept()
    if "pump_pic" not in s:
        keep(pump_pic=api("GET", f"/story/profiles/{PUMP}")["versions"][0]["hero_asset_id"])
    if "places" not in s:
        pano = np.asarray(Image.open(OUT / "pano.png").convert("RGB")); H, W = pano.shape[:2]; made = {}
        for x in SHOTS:
            p, t = np.array(x["cam"]["pos"]), np.array(x["cam"]["target"]); yaw = np.arctan2((t - p)[0], -(t - p)[2])
            w, h = 1024, 576; f = 24 / 36 * w          # a 24 mm view: the place, not a detail of it
            u, v = np.meshgrid(np.arange(w) - w / 2 + .5, np.arange(h) - h / 2 + .5)
            lon, lat = np.arctan2(u, f) + yaw, np.arctan2(-v, np.hypot(u, f))
            im = pano[np.clip(((0.5 - lat / np.pi) * H).astype(int), 0, H - 1), (((lon / (2 * np.pi)) + 0.5) * W).astype(int) % W]
            q = OUT / "basis" / f"place_{x['n']}.png"; Image.fromarray(im).save(q); made[str(x["n"])] = bring(q)
        keep(places=made)
    stamp = {str(x["n"]): (OUT / "clay" / f"{x['n']}_colour.png") for x in SHOTS}
    if "colour" not in s:
        keep(colour={n: bring(p) for n, p in stamp.items()})


def painted(did: str, base, jobs: dict):
    """The document's picture with the layer a job made on it."""
    from PIL import Image
    lid = jobs["result"]["layers"][0]
    d = api("GET", f"/documents/{did}")
    lay = next(n for m in d["layers"] for n in [m] + (m.get("children") or []) if n["id"] == lid)
    im = Image.open(io.BytesIO(api("GET", f"/documents/{did}/layers/{lid}/pixels", raw=True))).convert("RGBA")
    out = base.copy(); out.alpha_composite(im, (int(lay["x"]), int(lay["y"])))
    return out


def make(way: str, x: dict, strength: float) -> dict:
    """One keyframe in one way; returns its row (the picture is written beside it)."""
    import numpy as np
    from PIL import Image, ImageFilter
    s, n = kept(), x["n"]; k = str(n); clay = s["clay"][k]; q = OUT / "ways" / f"{n}_{way}.png"; q.parent.mkdir(exist_ok=True)
    t = 0.0
    if way == "A":
        aid, j = run({**dev(words(x), [], *SIZE), "refs": basis(x, 10)})
    elif way == "B":                               # Clay's Still as it is today: Klein, each figure bound to its own pictures by the words
        aid, j = run({"kind": "stage_shot", "stage_id": s["stage"], "camera_id": clay["camera"], "passes": {"clay": clay["clay"]}, "method": "clay", "refs": basis(x, 3),
                      "prompt_text": words(x), "width": SIZE[0], "height": SIZE[1], "seeds": [SEED]})
    elif way in ("C", "Ck"):
        refs = [{"asset_id": s["colour"][k]}] + basis(x, 9 if way == "C" else 3)
        aid, j = run({**dev(f"{COLOUR_LEAD} {words(x)}", [], *SIZE), "refs": refs, **({} if way == "C" else {"model_id": KLEIN, "turbo": False})})
    else:
        src = s["colour"][k] if way.startswith("D") else s["ways"][f"{n}_B"]["asset"]
        doc = api("POST", "/documents", {"from_asset": src, "name": f"T2 {n} {way}"}); did, W, H = doc["id"], doc["w"], doc["h"]
        pic = Image.open(io.BytesIO(api("GET", f"/assets/{src}/file", raw=True))).convert("RGBA")
        if way.startswith("D"):
            j = wait(api("POST", f"/documents/{did}/ai", {"recipe": {"kind": "i2i", "model_id": DEV, "strength": strength, "prompt_text": words(x), "refs": basis(x, 9), "seeds": [SEED]}})["jobs"][0]["id"])
            pic = painted(did, pic, j)
        else:
            who = {i: ("a" if o == A else "b") for o, i in ((o["profile_id"], o["id"]) for o in api("GET", f"/stages/{s['stage']}")["objects"]) if o in (A, s["b_profile"])}
            mask = np.asarray(Image.open(OUT / "clay" / f"{n}_mask.png").convert("RGB").resize((W, H), Image.Resampling.NEAREST)).astype(int)
            for hexed, oid in clay["legend"].items():
                if oid not in who:
                    continue
                w = who[oid]; rgb = [int(hexed[i:i + 2], 16) for i in (1, 3, 5)]
                m = (np.abs(mask - rgb).sum(2) < 24).astype(np.uint8) * 255
                if not m.any():
                    continue
                m = np.asarray(Image.fromarray(m).filter(ImageFilter.MaxFilter(17)))      # 8 px around the outline
                api("PUT", f"/documents/{did}/selection?w={W}&h={H}", data=np.ascontiguousarray(m).tobytes())
                names = [f"{w}_back"] if BEHIND.get(n) == w else [f"{w}_front", "a_face" if w == "a" else "b_close"]
                j = wait(api("POST", f"/documents/{did}/ai", {"recipe": {"kind": "inpaint", "mode": "fill_hero", "prompt_text": f"{WHO[w]}, the same person with the same face and the same clothes as in "
                             "the reference images, in an old bookshop, warm lamp light", "refs": [{"asset_id": s[z], "note": NOTE[z]} for z in names], "seeds": [SEED]}})["jobs"][0]["id"])
                t += j.get("wall_s") or 0; pic = painted(did, pic, j)
        pic.convert("RGB").save(q)
        return {"asset": None, "wall_s": round(t or j.get("wall_s") or 0, 1), "peak_gb": j.get("vram_peak_gb")}
    save(aid, f"ways/{n}_{way}.png")
    return {"asset": aid, "wall_s": j.get("wall_s"), "peak_gb": j.get("vram_peak_gb")}


def ways(a) -> int:
    prepare()
    for way in a.only.split(","):                  # one way at a time: the model stays loaded
        for x in SHOTS:
            key = f"{x['n']}_{way}"
            if (a.shots and x["n"] not in a.shots) or (key in kept().get("ways", {}) and not a.again):
                continue
            print(f"{key} · {x['name']}", flush=True)
            row = make(way, x, a.strength)
            keep(ways={**kept().get("ways", {}), key: {**row, **({"strength": a.strength} if way.startswith("D") else {})}})
    return 0


# ---- reading them -------------------------------------------------------------------------------------------------------------------------
WAYS = ("A", "B", "C", "Ck", "D", "E")


def read(a) -> int:
    """The numbers (faces against the two portraits, where each person's middle lies against the arrangement's outline, the time) and the blind sheets: one a
    keyframe, its rows lettered at random; which letter is which way is in blind_key.json, not on the sheet."""
    import random
    import numpy as np
    from PIL import Image, ImageDraw, ImageFont
    from loom2.tools.facesim import FaceSim
    s, fs = kept(), FaceSim(Path("F:/loom2-models"))
    who = {o["id"]: ("a" if o["profile_id"] == A else "b") for o in api("GET", f"/stages/{s['stage']}")["objects"] if o["profile_id"] in (A, s["b_profile"])}
    rgb = lambda p: np.asarray(Image.open(p).convert("RGB"))  # noqa: E731
    first = {w: fs.embed(im, fs.detect(im)[0].kps) for w, im in ((w, rgb(OUT / "basis" / f)) for w, f in (("a", "a_face.png"), ("b", "b_close.png")))}
    font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 26)
    rows, key, rng = [], {}, random.Random(SEED)
    for x in SHOTS:
        n = x["n"]; there = [w for w in WAYS if (OUT / "ways" / f"{n}_{w}.png").exists()]
        mask = np.asarray(Image.open(OUT / "clay" / f"{n}_mask.png").convert("RGB")).astype(int); wants = {}
        for hexed, oid in s["clay"][str(n)]["legend"].items():
            m = np.abs(mask - [int(hexed[i:i + 2], 16) for i in (1, 3, 5)]).sum(2) < 24
            if oid in who and m.any():
                wants[who[oid]] = float(np.nonzero(m)[1].mean() / mask.shape[1])
        for w in there:
            im = rgb(OUT / "ways" / f"{n}_{w}.png"); h, wd = im.shape[:2]; faces = []
            for f in fs.detect(im):
                e = fs.embed(im, f.kps); sim = {k: round(float(np.dot(e, v) / (np.linalg.norm(e) * np.linalg.norm(v))), 3) for k, v in first.items()}
                faces.append({"x": round(float((f.bbox[0] + f.bbox[2]) / 2 / wd), 3), "tall": round(float((f.bbox[3] - f.bbox[1]) / h), 3), **sim})
            v = im.astype(int); yellow = (v[..., 0] > 120) & (v[..., 0] - v[..., 2] > 80) & (v[..., 1] - v[..., 2] > 40) & (v[..., 0] - v[..., 1] < 90)
            rows.append({"n": n, "way": w, "wants": {k: round(q, 3) for k, q in wants.items()}, "faces": faces, "a": max((f["a"] for f in faces), default=None), "b": max((f["b"] for f in faces), default=None),
                         "yellow_x": round(float(np.median(np.nonzero(yellow)[1]) / wd), 3) if yellow.sum() > 500 else None, "wall_s": s["ways"][f"{n}_{w}"]["wall_s"]})
        order = there[:]; rng.shuffle(order); key[str(n)] = dict(zip("PQRSTU", order))
        W, H, top = 800, 450, 230; sheet = Image.new("RGB", (2 * W + 30, top + ((len(order) + 1) // 2) * (H + 50)), "#1c1c1c"); d = ImageDraw.Draw(sheet)
        d.text((10, 6), f"Keyframe {n}: {x['name']}", font=font, fill="white"); at = 10
        for f in ("a_front", "a_face", "b_front_0", "b_close") + (("pump",) if x["pump"] else ()) + (f"place_{n}",):
            q = Image.open(OUT / "basis" / f"{f}.png").convert("RGB"); q.thumbnail((400, 175)); sheet.paste(q, (at, 46)); at += q.width + 8
        for i, w in enumerate(order):
            px, py = 10 + (i % 2) * (W + 10), top + (i // 2) * (H + 50)
            sheet.paste(Image.open(OUT / "ways" / f"{n}_{w}.png").convert("RGB").resize((W, H), Image.Resampling.LANCZOS), (px, py + 38)); d.text((px, py), "PQRSTU"[i], font=font, fill="#ffb347")
        (OUT / "blind").mkdir(exist_ok=True); sheet.save(OUT / "blind" / f"keyframe_{n}.jpg", quality=90)
    (OUT / "blind_key.json").write_text(json.dumps(key, indent=1), encoding="utf-8"); (OUT / "read.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    for r in rows:
        print(f"{r['n']} {r['way']:2} her {r['a']} him {r['b']} · yellow {r['yellow_x']} (wants {r['wants'].get('b')}) · {r['wall_s']} s · faces {[(f['x'], f['a'], f['b']) for f in r['faces']]}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("serve"); p.add_argument("--project", required=True); p.add_argument("--state", required=True); p.set_defaults(f=serve)
    sub.add_parser("cast").set_defaults(f=cast)
    p = sub.add_parser("body"); p.add_argument("--pick", type=int, required=True); p.set_defaults(f=body)
    sub.add_parser("colours").set_defaults(f=colours)
    p = sub.add_parser("clay"); p.add_argument("--shots", type=lambda t: [int(x) for x in t.split(",")]); p.set_defaults(f=clay)
    p = sub.add_parser("ways"); p.add_argument("--only", default="A,B,C,Ck,D,E"); p.add_argument("--shots", type=lambda t: [int(x) for x in t.split(",")])
    p.add_argument("--strength", type=float, default=0.75); p.add_argument("--again", action="store_true"); p.set_defaults(f=ways)
    sub.add_parser("read").set_defaults(f=read)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    OUT.mkdir(parents=True, exist_ok=True)
    return a.f(a) or 0


if __name__ == "__main__":
    raise SystemExit(main())
