"""Spike E76 (2026-11-20, the author's step 2 after E75): the street assembled in Clay from shop-front rows — two rows (the two sides), the
pavements and the road on a built set, the camera moving through it.

E75/E75c gave one row (A: four shop fronts made apart as square-on elevations, stitched, each join greyed in a 256 px band and Filled). Here:

  make      (GPU) row L = A's four shops + two more, row R = six new shops, both joined as E75c; the end of the street a seventh house front
            square on; the road's cobbles and the pavement's flagstones each one plan-view tile made seamless along the street (rolled by
            half, the middle band greyed and Filled) — all Klein 9B, the product's graphs, one job at a time
  assemble  (CPU) a fresh copy of the walk project: Followed's built street set (CW6/CW7, `place_set` kind street) given the pictures as
            its faces' textures — 10 m wide, 2.5 m pavements, 60 m long (six 10 m shops), the fronts 18 m tall (the 7.5 m house rows with
            an overcast sky painted above: the set renders the scene's dark background where no face is), shifted along the street so it
            lies ahead of the camera; the figures hidden (only the street); a second camera walking forward through it
  render    (browser, the GPU's WebGL — no engine job beside it) Clay's own build: makeFinal (the plate method `set`, the server's for a
            built set) and the plate rendered through the faces (picturePlate), once per camera — the product's "Render the plate"
  sheet     (CPU) frames side by side and one video per camera

    orchestrator/.venv/Scripts/python.exe engine/spikes/e76_street_set.py make|assemble|render|sheet
Outputs under engine/spikes/out/e76/ (git-ignored).
"""
from __future__ import annotations

import json
import os
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
import e75_storefront_strip as S  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
OUT = ROOT / "engine" / "spikes" / "out" / "e76"
S.OUT = OUT                                                   # E75's helpers (log, record, Job's downloads, fill's work files) write here
E75 = ROOT / "engine" / "spikes" / "out" / "e75"
SRC = Path("F:/loom2-projects/_final-walk")
PROJ = OUT / "proj"
STAGE, SET_PROFILE, SHOT = "stg_387698e9", "prf_fb4f5959", "sht_9c8ebc78"
CAM_SHOT, CAM_WALK = "cam_ac0ab098", "cam_e76walk"
TW, TH = S.TW, S.TH
BAND = 256
HOUSE_M = 7.5                                                 # a row's height: a shop door ≈ 0.29 of it ≈ 2.2 m
SKY_M = 17.0                                                  # sky painted above (E76 first run: 10.5 m left a void above the end wall for a camera near the near end)
WIDTH, PAVEMENT, LENGTH = 10.0, 2.5, 60.0                     # six shops of 10 m (1024 px at 7.5 m tall)
SHIFT_Z = -LENGTH / 2 + 3.0                                   # the street's near end 3 m behind the camera's last place (z 1.5)
ROW_R_SHOPS = ["a butcher's shop with a deep burgundy front and white tiles", "a toy shop with a bright red front and a wooden sign",
               "a hat shop with a black front and gold lettering", "a watchmaker's shop with a dark brown varnished wooden front",
               "a grocer's shop with a light green front and crates of fruit outside", "a wine shop with a deep purple front"]
ROW_L_MORE = ["a florist's shop with a dark blue front and buckets of flowers outside", "a cheese shop with an ochre yellow front"]
END_SHOP = "a tall corner house with a clockmaker's shop, a slate grey front and a hanging clock sign"
JOIN_WORDS = ("Between the two shop fronts of this old European street, seen straight on: the narrow stretch of wall where the two houses meet — "
              "cream plaster, a drainpipe, a plain door — the eaves line and the pavement kerb continuing straight across from one house to the "
              "next; soft overcast daylight, no people.")
ROAD_WORDS = ("A flat plan view of a cobbled street seen from directly above: worn grey granite cobblestones laid in even rows, slightly uneven, "
              "damp in places; soft overcast daylight, no shadows, no people, no kerb, no markings, no perspective.")
PAVE_WORDS = ("A flat plan view of a town pavement seen from directly above: large worn grey flagstones in even rows, fine joints between them; "
              "soft overcast daylight, no shadows, no people, no kerb, no perspective.")


def state() -> dict:
    p = OUT / "state.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}


def save(s: dict) -> None:
    (OUT / "state.json").write_text(json.dumps(s, indent=1), encoding="utf-8")


# ---- make (GPU) -------------------------------------------------------------------------------------------------------------------
def tile(job, roster, shop: str, seed: int, what: str) -> Image.Image:
    from loom2.engine.graphs import build_t2i
    from loom2.recipes import T2I
    c = build_t2i(T2I(model_id=S.MODEL, prompt_mode="text", prompt_text=S.STYLE.format(shop=shop), width=TW, height=TH, seeds=[seed]), roster, seed, f"e76/{what}")
    im = job.run(c.graph, c.output_node, what).resize((TW, TH))
    im.save(OUT / "work" / f"{what}.png")
    return im


def join(job, roster, strip: Image.Image, x: int, seed: int, what: str) -> None:
    """E75c: the join at x greyed in a BAND and Filled on a TW window centred on it, pasted back softly."""
    x0 = x - TW // 2
    win = strip.crop((x0, 0, x0 + TW, TH))
    m = Image.new("L", (TW, TH), 0)
    ImageDraw.Draw(m).rectangle((TW // 2 - BAND // 2, 0, TW // 2 + BAND // 2, TH), fill=255)
    grey = Image.composite(Image.new("RGB", win.size, (128, 128, 128)), win, m)
    out = S.fill(job, roster, grey, m.convert("RGB"), JOIN_WORDS, seed, what)
    strip.paste(Image.composite(out, win, m.filter(ImageFilter.GaussianBlur(10))), (x0, 0))


def ground_tile(job, roster, words: str, seed: int, what: str) -> Image.Image:
    """A plan-view tile made seamless along the street (top to bottom): rolled by half, the middle band greyed and Filled."""
    from loom2.engine.graphs import build_t2i
    from loom2.recipes import T2I
    c = build_t2i(T2I(model_id=S.MODEL, prompt_mode="text", prompt_text=words, width=TW, height=TW, seeds=[seed]), roster, seed, f"e76/{what}")
    im = job.run(c.graph, c.output_node, what).resize((TW, TW))
    im.save(OUT / "work" / f"{what}_raw.png")
    rolled = Image.fromarray(np.roll(np.asarray(im), TW // 2, axis=0))
    m = Image.new("L", (TW, TW), 0)
    ImageDraw.Draw(m).rectangle((0, TW // 2 - BAND // 2, TW, TW // 2 + BAND // 2), fill=255)
    grey = Image.composite(Image.new("RGB", rolled.size, (128, 128, 128)), rolled, m)
    out = S.fill(job, roster, grey, m.convert("RGB"), words, seed + 1, f"{what}_seam")
    done = Image.composite(out, rolled, m.filter(ImageFilter.GaussianBlur(10)))
    done.save(OUT / "work" / f"{what}.png")
    return done


def make() -> int:
    from e12_angles import Engine
    from e68a_h3 import ENGINE, engine_up
    from loom2.models import registry
    from loom2.roster import Roster
    registry.load()
    roster = Roster(Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models")), variant="full").scan()
    oi = json.loads((ROOT / "engine" / "spikes" / "out" / "object_info_v0.39.0.json").read_text(encoding="utf-8"))
    oi = oi.get("object_info", oi)
    (OUT / "work").mkdir(parents=True, exist_ok=True)
    if engine_up():
        print("an engine is already listening on 8188 — stop it first (one GPU job at a time)"); return 2
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(ROOT / "scripts" / "engine-start.ps1")], stdout=(OUT / "engine.log").open("a", encoding="utf-8"),
                           stderr=subprocess.STDOUT, text=True)
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        job = S.Job(Engine(ENGINE), oi)
        # row L: A's four (joined, E75c) and two more
        row_l = Image.new("RGB", (6 * TW, TH))
        row_l.paste(Image.open(E75 / "strip_A_joined.png").convert("RGB"), (0, 0))
        for k, shop in enumerate(ROW_L_MORE):
            row_l.paste(tile(job, roster, shop, 410 + k, f"L{k + 5}"), ((4 + k) * TW, 0))
        row_l.save(OUT / "row_L_raw.png")
        for k in (4, 5):
            join(job, roster, row_l, k * TW, 710 + k, f"L_join{k}")
        row_l.save(OUT / "row_L.png")
        # row R: six new shops
        row_r = Image.new("RGB", (6 * TW, TH))
        for k, shop in enumerate(ROW_R_SHOPS):
            row_r.paste(tile(job, roster, shop, 420 + k, f"R{k + 1}"), (k * TW, 0))
        row_r.save(OUT / "row_R_raw.png")
        for k in range(1, 6):
            join(job, roster, row_r, k * TW, 720 + k, f"R_join{k}")
        row_r.save(OUT / "row_R.png")
        # the end of the street, the road, the pavement
        tile(job, roster, END_SHOP, 450, "end").save(OUT / "end.png")
        ground_tile(job, roster, ROAD_WORDS, 460, "road").save(OUT / "road_tile.png")
        ground_tile(job, roster, PAVE_WORDS, 470, "pavement").save(OUT / "pavement_tile.png")
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(ROOT / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    S.log("make: done")
    return 0


# ---- assemble (CPU) ---------------------------------------------------------------------------------------------------------------
def with_sky(house: Image.Image) -> Image.Image:
    """A house row with an overcast sky painted above it: SKY_M more, a soft gradient (pale at the eaves, a little greyer-blue higher)."""
    w, h = house.size
    sky_h = round(h * SKY_M / HOUSE_M)
    t = np.linspace(1.0, 0.0, sky_h)[:, None, None]                         # 1 at the top of the picture, 0 at the eaves
    lo, hi = np.array([228, 229, 230], np.float32), np.array([196, 204, 214], np.float32)
    sky = (lo + (hi - lo) * t) * np.ones((1, w, 1), np.float32)
    out = Image.new("RGB", (w, sky_h + h))
    out.paste(Image.fromarray(sky.round().astype(np.uint8)), (0, 0))
    out.paste(house, (0, sky_h))
    return out


def ground(tile_im: Image.Image, width_m: float, px_w: int) -> Image.Image:
    """A ground face's texture: the seamless tile (one tile = the face's width) repeated along the street's length."""
    t = tile_im.resize((px_w, px_w), Image.LANCZOS)
    n = LENGTH / width_m
    h = round(px_w * n)
    out = Image.new("RGB", (px_w, h))
    for k in range(int(np.ceil(n))):
        out.paste(t, (0, k * px_w))
    return out


def assemble() -> None:
    import e28_props as P
    P.OUT = OUT
    tex = OUT / "tex"
    tex.mkdir(parents=True, exist_ok=True)
    with_sky(Image.open(OUT / "row_L.png").convert("RGB")).save(tex / "facade_left.png")
    with_sky(Image.open(OUT / "row_R.png").convert("RGB")).save(tex / "facade_right.png")
    with_sky(Image.open(OUT / "end.png").convert("RGB")).save(tex / "end.png")
    road_m = WIDTH - 2 * PAVEMENT
    ground(Image.open(OUT / "road_tile.png").convert("RGB"), road_m, 512).save(tex / "road.png")
    pave = ground(Image.open(OUT / "pavement_tile.png").convert("RGB"), PAVEMENT, 256)
    pave.save(tex / "pavement_left.png")
    pave.transpose(Image.FLIP_LEFT_RIGHT).save(tex / "pavement_right.png")
    if PROJ.exists():
        S.log(f"{PROJ} exists — kept")
    else:
        shutil.copytree(SRC, PROJ, ignore=shutil.ignore_patterns("_temp"))
    app = P.App(PROJ)
    try:
        faces = ["road", "pavement_left", "pavement_right", "facade_left", "facade_right", "end"]
        ids = [a["id"] for a in P.api("POST", "/assets/import", {"paths": [str(tex / f"{f}.png") for f in faces], "suite": "story"})["items"]]
    finally:
        app.close()
    tex_of = dict(zip(faces, ids))
    sizes = {"width": WIDTH, "length": LENGTH, "pavement": PAVEMENT, "height_l": HOUSE_M + SKY_M, "height_r": HOUSE_M + SKY_M}

    def new_set(old: dict) -> dict:
        return {**old, "sizes": sizes, "parts": {}, "faces": [{"id": f, "texture_asset_id": tex_of[f], "texel_m": 0.04, "filled": True} for f in faces]}
    p = PROJ / "story" / "profiles" / f"{SET_PROFILE}.json"
    d = json.loads(p.read_text(encoding="utf-8"))
    for v in d["versions"]:
        if v.get("place_set"):
            v["place_set"] = new_set(v["place_set"])
    p.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")
    sp = PROJ / "stages" / f"{STAGE}.json"
    st = json.loads(sp.read_text(encoding="utf-8"))
    for o in st["objects"]:
        if o["kind"] == "set" and o.get("place_set"):
            o["place_set"] = new_set(o["place_set"])
            o["transform"]["pos"] = [0.0, 0.0, SHIFT_Z]
        elif o["kind"] != "set":
            o["visible"] = False                                                # only the street
    st["cameras"] = [c for c in st["cameras"] if c["id"] != CAM_WALK] + [
        {"id": CAM_WALK, "name": "Walk", "pos": [-0.3, 1.6, 0.0], "target": [-2.2, 1.5, -8.0], "roll": 0.0, "focal_mm": 28.0, "sensor_mm": 36.0}]
    st["keyframes"]["camera"][CAM_WALK] = [
        {"frame": 0, "ease": "ease", "pos": [-0.3, 1.6, 0.0], "target": [-2.2, 1.5, -8.0], "focal_mm": 28},
        {"frame": 240, "ease": "ease", "pos": [0.3, 1.6, -22.0], "target": [2.4, 1.5, -30.0], "focal_mm": 28}]
    sp.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")
    s = state()
    s["textures"] = tex_of
    save(s)
    S.log(f"assemble: {tex_of}; the set {sizes}, shifted to z {SHIFT_Z}; the figures hidden; camera {CAM_WALK} added")


# ---- render (browser) -------------------------------------------------------------------------------------------------------------
def _browser_render(cam: str, name: str, size: str) -> dict:
    t0 = time.time()
    r = subprocess.run(["node", str(ROOT / "engine" / "spikes" / "e76_browser.cjs"), SHOT, STAGE, cam, name, size], cwd=str(ROOT / "frontend"),
                       capture_output=True, text=True, encoding="utf-8", env={**os.environ, "NODE_PATH": str(ROOT / "frontend" / "node_modules")}, timeout=1800)
    (OUT / f"browser_{cam}.log").write_text(r.stderr, encoding="utf-8")
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-2000:])
    out = json.loads(r.stdout.strip().splitlines()[-1])
    S.record({"what": f"render {cam} at {size}", "s": round(time.time() - t0, 1), **out})
    S.log(f"render {cam} at {size}: {out} in {time.time() - t0:.0f} s")
    return out


def _vite() -> None:
    with socket.socket() as so:
        if so.connect_ex(("127.0.0.1", 1420)) != 0:
            raise SystemExit("Vite is not on 1420 — start it (cd frontend; npm run dev)")


def render() -> None:
    import e28_props as P
    P.OUT = OUT
    _vite()
    s = state()
    app = P.App(PROJ)
    try:
        for cam in (CAM_SHOT, CAM_WALK):
            s.setdefault("finals", {})[cam] = _browser_render(cam, f"E76 {cam}", "1280x720")
            save(s)
    finally:
        app.close()


# ---- post (the author's ask after E76: the plate as Post's draft, refined there) --------------------------------------------------
STREET_WORDS = ("An old European shopping street on an overcast day: cream plaster town houses with painted wooden shop fronts, shuttered "
                "windows, a cobbled road and flagstone pavements; real depth and relief — awnings, signs, sills and door frames stand out from "
                "the walls; natural light, steady camera")


def _job(path: str, body: dict, what: str) -> dict:
    import e28_props as P
    from e73_plate_keys import Vram
    v = Vram(); v.start()
    t0 = time.time()
    jid = P.api("POST", path, body)["job_id"]
    j = P.wait_job(jid, timeout=3600)
    v.stop.set()
    row = {"what": what, "job": jid, "status": j["status"], "s": round(time.time() - t0, 1), "vram_peak_gb": round(v.peak, 2), "error": j.get("error")}
    S.record(row); S.log(f"{what}: {row}")
    if j["status"] != "done":
        raise RuntimeError(f"{what} failed: {j.get('error')} — stopping (one GPU job at a time; check the engine log before anything else)")
    return j


def post() -> None:
    """The shot camera's plate at Clay's own size (848×480, D18) assembled into a Post; on the plate Creative (LTX-2.3 on its Clay depth) at
    the form's 0.35 and at 0.55, then Detail (LTX-2.5) over everything — each from the original plate, so they compare."""
    import e28_props as P
    P.OUT = OUT
    _vite()
    s = state()
    app = P.App(PROJ)
    try:
        if not s.get("post_final"):
            s["post_final"] = _browser_render(CAM_SHOT, "E76 Post draft", "default")["final_id"]
            save(s)
        fid = s["post_final"]
        if not P.api("GET", f"/finals/{fid}").get("assembled_at"):
            _job(f"/finals/{fid}/assemble", {}, "assemble (CPU)")
        if P.api("GET", f"/finals/{fid}/composition") is None:
            P.api("POST", f"/finals/{fid}/composition")
            S.log("the composition made (Post opens it)")
        runs = s.setdefault("post_runs", {})
        for key, strength in (("creative35", 0.35), ("creative55", 0.55)):
            if key in runs:
                continue
            P.api("POST", f"/finals/{fid}/layers/plate/source", {"take": None})
            _job(f"/finals/{fid}/layers/plate/pass", {"preset": "creative", "strength": strength, "words": STREET_WORDS, "scope": "layer"},
                 f"Creative {strength} on the plate (LTX-2.3 on its depth)")
            plate = next(x for x in P.api("GET", f"/finals/{fid}")["layers"] if x["id"] == "plate")
            runs[key] = plate["takes"][-1]["id"]
            save(s)
        if "detail" not in runs:
            P.api("POST", f"/finals/{fid}/layers/plate/source", {"take": None})
            _job(f"/finals/{fid}/layers/plate/pass", {"preset": "detail", "strength": 0.5, "scope": "below"}, "Detail over everything (LTX-2.5)")
            runs["detail"] = P.api("GET", f"/finals/{fid}")["processing"][-1]["id"]
            save(s)
    finally:
        app.close()


def post_sheet() -> None:
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    s = state()
    fid, runs = s["post_final"], s["post_runs"]
    store = FinalStore(Workspace(PROJ))
    srcs = [("Clay's set plate (the draft)", store.pass_dir(fid, "plate", "frames")),
            ("Creative 0.35 (LTX-2.3 on the depth)", store.pass_dir(fid, "plate", f"passes/{runs['creative35']}")),
            ("Creative 0.55", store.pass_dir(fid, "plate", f"passes/{runs['creative55']}")),
            ("Detail (LTX-2.5, the Post grown)", store.processing_dir(fid, runs["detail"]) / "frames")]
    W, H = 848, 480
    rows = [(n, [Image.open(p).convert("RGB").resize((W, H), Image.LANCZOS) for p in sorted(d.glob("*.png"))]) for n, d in srcs]
    n = min(len(fr) for _, fr in rows)
    pick = [0, 80, 160]
    tw, th = 640, 362
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(rows)), (18, 18, 20))
    for r_, (name, fr) in enumerate(rows):
        for c_, i in enumerate(pick):
            sh.paste(fr[min(i, len(fr) - 1)].resize((tw, th), Image.LANCZOS), (c_ * tw, r_ * (th + 22) + 22))
        ImageDraw.Draw(sh).text((6, r_ * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))}", fill=(235, 235, 235))
    sh.save(OUT / "post_sheet.jpg", quality=88)
    frames = []
    for i in range(n):
        im = Image.new("RGB", (2 * W, 2 * H))
        for k, (name, fr) in enumerate(rows):
            im.paste(fr[i], ((k % 2) * W, (k // 2) * H))
            ImageDraw.Draw(im).text(((k % 2) * W + 8, (k // 2) * H + 6), name, fill=(255, 230, 120))
        frames.append(im)
    S.write_video(frames, OUT / "post_compare.mp4", fps=16)
    for name, fr in rows:
        a = [np.asarray(x.resize((212, 120)), np.float32) for x in fr]
        dd = [float(np.abs(a[i + 1] - a[i]).mean()) for i in range(len(a) - 1)]
        d0 = float(np.mean([np.abs(np.asarray(x, np.float32) - np.asarray(y, np.float32)).mean() for x, y in zip(fr, rows[0][1])]))
        S.record({"what": f"post {name}", "frame_to_frame_median": round(float(np.median(dd)), 2), "max": round(max(dd), 2), "vs_draft": round(d0, 1)})
    S.log(f"post sheet: {OUT / 'post_sheet.jpg'}, {OUT / 'post_compare.mp4'}")


# ---- figures (E76c, the author's ask after D209: the kerb drawn, then the figures back over this plate) -------------------------------
FIGS = {"fig_7pe3mq4s": "Nora", "fig_uzxq4e4m": "Man with a newspaper", "fig_sacw1gbj": "Woman with shopping"}


def _drain_watched(what: str, timeout: float = 4 * 3600) -> list[dict]:
    """Every job the owed run queued (and those they queue in turn) to the end, one at a time through the queue; the first failure pauses
    the queue and stops here (a faulted GPU gets nothing more)."""
    import e28_props as P
    from e73_plate_keys import Vram
    v = Vram(); v.start()
    t0, seen = time.time(), {}
    try:
        while time.time() - t0 < timeout:
            items = P.api("GET", "/jobs")["items"]
            for j in items:
                if j["id"] not in seen and j["status"] in ("queued", "running", "preparing"):
                    seen[j["id"]] = time.time()
            bad = [j for j in items if j["id"] in seen and j["status"] in ("failed", "cancelled")]
            if bad:
                try:
                    P.api("POST", "/queue/pause")
                except Exception:
                    pass
                raise RuntimeError(f"{what}: {bad[0]['recipe'].get('kind')} {bad[0]['id']} {bad[0]['status']}: {bad[0].get('error')} — the queue paused, stopping")
            if not [j for j in items if j["status"] in ("queued", "running", "preparing")]:
                break
            time.sleep(3.0)
        else:
            raise TimeoutError(what)
    finally:
        v.stop.set()
    done = [j for j in P.api("GET", "/jobs")["items"] if j["id"] in seen]
    rows = [{"job": j["id"], "kind": j["recipe"].get("kind"), "layer": j["recipe"].get("layer_id"), "status": j["status"],
             **{k: j.get(k) for k in ("started_at", "finished_at") if j.get(k)}} for j in done]
    S.record({"what": what, "s": round(time.time() - t0, 1), "vram_peak_gb": round(v.peak, 2), "jobs": rows})
    S.log(f"{what}: {len(rows)} jobs in {time.time() - t0:.0f} s, peak {v.peak:.2f} GB")
    return rows


def figures() -> None:
    """The three figures shown again and made exact (each a figure layer, so the plate stays the built set: D184's figures on the plate
    would make it generated), the shot's camera rendered at Clay's own size (the plate through the faces, D209's kerb drawn), Clay's
    *Perform the owed layers ▶* (Wan Animate per figure, its matte, its face work), the Post assembled and composed, Detail over it all."""
    import e28_props as P
    P.OUT = OUT
    _vite()
    sp = PROJ / "stages" / f"{STAGE}.json"
    st = json.loads(sp.read_text(encoding="utf-8"))
    for o in st["objects"]:
        if o["id"] in FIGS:
            o["visible"], o["exact"] = True, True
    sp.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")
    s = state()
    app = P.App(PROJ)
    try:
        if not s.get("fig_final"):
            r = _browser_render(CAM_SHOT, "E76c figures", "default")
            s["fig_final"] = r["final_id"]
            save(s)
        fid = s["fig_final"]
        f = P.api("GET", f"/finals/{fid}")
        S.log(f"final {fid}: {[(x['id'], x['kind'], x['method'], x['status']) for x in f['layers']]}")
        if not s.get("fig_owed_done"):
            owed = P.api("GET", f"/finals/{fid}/owed")
            S.log(f"owed: {json.dumps(owed)[:1500]}")
            r = P.api("POST", f"/finals/{fid}/owed")
            S.record({"what": "owed run", "queued": r["queued"], "refused": r["refused"]})
            S.log(f"owed run: queued {r['queued']}, refused {r['refused']}")
            _drain_watched("perform the owed layers")
            s["fig_owed_done"] = True
            save(s)
        if not P.api("GET", f"/finals/{fid}").get("assembled_at"):
            _job(f"/finals/{fid}/assemble", {}, "assemble (CPU)")
        c = P.api("GET", f"/finals/{fid}/composition") or P.api("POST", f"/finals/{fid}/composition")
        S.log(f"composition layers (bottom first, as the route lists them): {[(x.get('id'), x.get('name')) for x in c['layers']]}")
        if not s.get("fig_detail"):
            top = c["layers"][-1]["id"]                                         # E76c first run took [0] — the plate: Detail on the plate alone
            _job(f"/finals/{fid}/layers/{top}/pass", {"preset": "detail", "strength": 0.5, "scope": "below"}, "Detail over everything (LTX-2.5)")
            s["fig_detail"] = P.api("GET", f"/finals/{fid}")["processing"][-1]["id"]
            save(s)
    finally:
        app.close()


def figures_sheet() -> None:
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    s = state()
    ws = Workspace(PROJ)
    store = FinalStore(ws)
    fid = s["fig_final"]
    f = store.get(fid)
    W, H = 848, 480
    srcs = [("Clay's set plate, the kerb drawn (D209)", store.pass_dir(fid, "plate", "frames")),
            ("Clay's draft assembled: the plate and the three performed figures", ws.clips_dir / str(f.clip_id) / "master"),
            ("Detail over everything (LTX-2.5)", store.processing_dir(fid, s["fig_detail"]) / "frames")]
    old = s.get("post_final")
    if old:
        srcs.insert(0, ("before: E76b's plate (no kerb face)", store.pass_dir(old, "plate", "frames")))
    rows = []
    for name, d in srcs:                                                         # every row at the plate's 161 frames (the clip is 24 fps)
        ps = sorted(d.glob("*.png"))
        idx = [round(i * (len(ps) - 1) / (f.frames - 1)) for i in range(f.frames)]
        rows.append((name, [Image.open(ps[i]).convert("RGB").resize((W, H), Image.LANCZOS) for i in idx]))
        S.log(f"{name}: {len(ps)} frames")
    n = f.frames
    pick = [0, 100, 130, 160]
    tw, th = 640, 362
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(rows)), (18, 18, 20))
    for r_, (name, fr) in enumerate(rows):
        for c_, i in enumerate(pick):
            sh.paste(fr[min(i, len(fr) - 1)].resize((tw, th), Image.LANCZOS), (c_ * tw, r_ * (th + 22) + 22))
        ImageDraw.Draw(sh).text((6, r_ * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))}", fill=(235, 235, 235))
    sh.save(OUT / "figures_sheet.jpg", quality=88)
    frames = []
    for i in range(n):
        im = Image.new("RGB", (2 * W, 2 * H))
        for k, (name, fr) in enumerate(rows[-4:]):
            im.paste(fr[i], ((k % 2) * W, (k // 2) * H))
            ImageDraw.Draw(im).text(((k % 2) * W + 8, (k // 2) * H + 6), name, fill=(255, 230, 120))
        frames.append(im)
    S.write_video(frames, OUT / "figures_compare.mp4", fps=16)
    S.write_video(rows[-1][1], OUT / "figures_detail.mp4", fps=16)
    S.log(f"figures sheet: {OUT / 'figures_sheet.jpg'}, figures_compare.mp4, figures_detail.mp4")


# ---- sheet (CPU) ------------------------------------------------------------------------------------------------------------------
def plate_frames(fid: str) -> list[Path]:
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    return sorted(FinalStore(Workspace(PROJ)).frames_dir(fid, "plate").glob("*.png"))


def sheet() -> None:
    s = state()
    rows = []
    for cam, name in ((CAM_SHOT, "the shot's camera (pulling back, looking down the street)"), (CAM_WALK, "a camera walking forward, panning left to right")):
        fr = plate_frames(s["finals"][cam]["final_id"])
        rows.append((name, fr))
        ims = [Image.open(p).convert("RGB") for p in fr]
        S.write_video(ims, OUT / f"street_{'shot' if cam == CAM_SHOT else 'walk'}.mp4", fps=16)
    pick = [0, 40, 80, 120, 160]
    tw, th = 512, 288
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(rows)), (18, 18, 20))
    d = ImageDraw.Draw(sh)
    for r_, (name, fr) in enumerate(rows):
        for c_, i in enumerate(pick):
            with Image.open(fr[min(i, len(fr) - 1)]) as im:
                sh.paste(im.convert("RGB").resize((tw, th), Image.LANCZOS), (c_ * tw, r_ * (th + 22) + 22))
        d.text((6, r_ * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))} of {len(fr)}", fill=(235, 235, 235))
    sh.save(OUT / "sheet.jpg", quality=88)
    W = 2048
    tex = OUT / "tex"
    parts = [("left front", Image.open(OUT / "row_L.png")), ("right front", Image.open(OUT / "row_R.png"))]
    hh = round(W * TH / (6 * TW))
    rs = Image.new("RGB", (W, (hh + 22) * len(parts) + 22 + 256), (18, 18, 20))
    for k, (n, im) in enumerate(parts):
        ImageDraw.Draw(rs).text((6, k * (hh + 22) + 5), n, fill=(235, 235, 235))
        rs.paste(im.convert("RGB").resize((W, hh), Image.LANCZOS), (0, k * (hh + 22) + 22))
    y = len(parts) * (hh + 22)
    ImageDraw.Draw(rs).text((6, y + 5), "the end house · the road tile · the pavement tile", fill=(235, 235, 235))
    rs.paste(Image.open(OUT / "end.png").convert("RGB").resize((341, 256)), (0, y + 22))
    rs.paste(Image.open(OUT / "road_tile.png").convert("RGB").resize((256, 256)), (360, y + 22))
    rs.paste(Image.open(OUT / "pavement_tile.png").convert("RGB").resize((256, 256)), (630, y + 22))
    rs.save(OUT / "pictures.jpg", quality=88)
    _ = tex
    S.log(f"sheet: {OUT / 'sheet.jpg'}, {OUT / 'pictures.jpg'}, street_shot.mp4, street_walk.mp4")


if __name__ == "__main__":
    sys.exit({"make": make, "assemble": assemble, "render": render, "sheet": sheet, "post": post, "post_sheet": post_sheet,
                     "figures": figures, "figures_sheet": figures_sheet}[sys.argv[1]]() or 0)
