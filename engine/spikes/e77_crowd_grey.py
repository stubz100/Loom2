"""Spike E77 (2026-11-20, the author's idea after E76c): the street and the crowd made apart and put together in Post.

E76 showed the built street holding on the shot's camera move; E76c showed exact figures performed one by one (Wan Animate) failing for
anyone who walks into the frame late. The author asked: a crowd generated on a plain background with the *same* camera move, then the two
put together. Here, on E76's spike copy of Followed (the same scene, so the same camera, the same 3D places):

  walkers  (CPU)     six anonymous walkers (mannequins, no character) on the cobbles — toward the camera, away from it, one entering late
  crowd    (browser + GPU)  final C: the street hidden, Nora and the two passers-by hidden, the walkers riding on the plate (D184): Clay's
                     makeFinal, then the product's plate route — Klein stills of the clay at frames 0 / 80 / 160 worded "on a plain mid-grey
                     ground" and LTX-2.3 on the walkers' depth from them (D184 / CA3); then SAM 3 "person" over the clip (matte_sequence)
  shadows  (browser) final K: the street, the walkers and Nora shown, every figure exact — Clay renders the plate through the faces and the
                     shadows pass (everything lit over the bare set); no engine job: only its shadows and the walkers' masks are used
  compose  (CPU)     the street × the shadows (K), the crowd cut out (C, its matte inside the walkers' grown clay masks), Nora as E76c
                     performed her (her matte, her contact offset) on top; the frames a footage final (RS6a)
  detail   (GPU)     Post over the footage final, Detail (LTX-2.5) over everything
  sheet    (CPU)     frames side by side and the videos

    orchestrator/.venv/Scripts/python.exe engine/spikes/e77_crowd_grey.py walkers|crowd|shadows|compose|detail|sheet
Outputs under engine/spikes/out/e77/ (git-ignored).
"""
from __future__ import annotations

import copy
import json
import math
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
import e76_street_set as E  # noqa: E402

S = E.S
sys.stdout.reconfigure(encoding="utf-8")
OUT = ROOT / "engine" / "spikes" / "out" / "e77"
OUT.mkdir(parents=True, exist_ok=True)
S.OUT = OUT                                                   # log / record / write_video write here
PROJ, STAGE, SHOT, CAM = E.PROJ, E.STAGE, E.SHOT, E.CAM_SHOT
NORA, OTHERS = "fig_7pe3mq4s", ("fig_uzxq4e4m", "fig_sacw1gbj")
SET_ID = "set_32181daa"
WALK = {"kind": "library", "id": "mot_b94b75c32127", "clip": "Walk_Loop"}
# (id, name, the man's or Nora's body, height, speed, path on the cobbles (x, z)) — the road is x −2.5..2.5 (the pavements stand 0.12 m
# up and a figure's ground is the stage's 0); Nora walks x ≈ 0.5 from z −14.6 toward the camera, which pulls back from z −10 to 1.5
WALKERS = [
    ("fig_e77w1", "Walker 1", "male", 1.80, 1.3, [(-1.9, -20.0), (-1.9, 2.0)]),        # toward the camera, behind Nora on her left
    ("fig_e77w2", "Walker 2", "female", 1.64, 1.2, [(1.8, -8.0), (1.8, -40.0)]),       # away, starts behind the camera: in view after ~1 s
    ("fig_e77w3", "Walker 3", "female", 1.70, 1.3, [(2.2, -26.0), (2.2, 2.0)]),        # toward, far right
    ("fig_e77w4", "Walker 4", "male", 1.76, 1.25, [(-1.5, -13.0), (-1.5, -45.0)]),     # away, beside Nora's start
    ("fig_e77w5", "Walker 5", "male", 1.86, 1.35, [(-2.1, -34.0), (-2.1, 0.0)]),       # toward, far
    ("fig_e77w6", "Walker 6", "female", 1.62, 1.15, [(1.3, -30.0), (1.3, -55.0)]),     # away, far
]
GREY_WORDS = ("A plain seamless studio backdrop of even mid-grey and a matching flat mid-grey floor, nothing else: no street, no buildings, "
              "no walls, no signs. Ordinary townspeople in everyday autumn clothes — coats, jackets, scarves, bags — walking; soft even light.")
SEED = 77


def state() -> dict:
    p = OUT / "state.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}


def save(s: dict) -> None:
    (OUT / "state.json").write_text(json.dumps(s, indent=1), encoding="utf-8")


def _stage() -> tuple[Path, dict]:
    sp = PROJ / "stages" / f"{STAGE}.json"
    return sp, json.loads(sp.read_text(encoding="utf-8"))


def walkers() -> None:
    """The six walkers added to the scene (hidden until a phase shows them): mannequins with no character, the man's or Nora's proportions
    at their own height, each on a path with the library's Walk_Loop."""
    sp, st = _stage()
    objs = {o["id"]: o for o in st["objects"]}
    body = {"male": objs["fig_uzxq4e4m"], "female": objs[NORA]}
    st["objects"] = [o for o in st["objects"] if not o["id"].startswith("fig_e77w")]
    for k, (wid, name, sex, height, speed, path) in enumerate(WALKERS):
        o = copy.deepcopy(body[sex])
        o.update({"id": wid, "name": name, "profile_id": None, "version": None, "shadow_proxy": None, "visible": False, "exact": False,
                  "colour_id": 2 + k, "path": [list(p) for p in path], "locked": False})
        o["body"]["height_m"] = height
        o["transform"] = {"pos": [path[0][0], 0.0, path[0][1]], "rot": [0, 0, 0], "scale": [1, 1, 1]}
        o["pose"] = {"preset": "stand", "joints": {}, "extra": {}, "ground": 0.0, "pins": {}, "contacts": {}, "gaze": None}
        st["objects"].append(o)
        length = math.dist(path[0], path[1])
        st["tracks"][wid] = [{"id": f"blk_e77w{k + 1}", "source": dict(WALK), "start": 0, "trim_in": 0.0, "trim_out": None, "loops": 0, "speed": speed,
                              "blend_in": 0, "blend_out": 0, "in_place": False, "foot_lock": True, "ground": True, "mirror": False, "path": True,
                              "length": round(length / (0.031 * speed))}]
        st["keyframes"].setdefault("objects", {}).pop(wid, None)
    sp.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")
    S.log(f"walkers: {[w[0] for w in WALKERS]} added to {STAGE}")


def _show(*, street: bool, nora: bool, walkers_exact: bool | None) -> None:
    """What the next Clay build sees: the street, Nora (exact, as E76c), the two passers-by always hidden here, the walkers riding on the
    plate (exact False), shown as exact figures, or hidden (None)."""
    sp, st = _stage()
    for o in st["objects"]:
        if o["id"] == SET_ID:
            o["visible"] = street
        elif o["id"] == NORA:
            o["visible"], o["exact"] = nora, True
        elif o["id"] in OTHERS:
            o["visible"] = False
        elif o["id"].startswith("fig_e77w"):
            o["visible"] = walkers_exact is not None
            o["exact"] = bool(walkers_exact)
    sp.write_text(json.dumps(st, indent=1, ensure_ascii=False), encoding="utf-8")


def _browser(name: str, mode: str) -> dict:
    t0 = time.time()
    r = subprocess.run(["node", str(ROOT / "engine" / "spikes" / "e77_browser.cjs"), SHOT, STAGE, CAM, name, "default", mode], cwd=str(ROOT / "frontend"),
                       capture_output=True, text=True, encoding="utf-8", env={**os.environ, "NODE_PATH": str(ROOT / "frontend" / "node_modules")}, timeout=1800)
    (OUT / f"browser_{mode}.log").write_text(r.stderr, encoding="utf-8")
    if r.returncode != 0:
        raise RuntimeError(r.stderr[-2000:])
    out = json.loads(r.stdout.strip().splitlines()[-1])
    S.record({"what": f"Clay build ({mode}) {name}", "s": round(time.time() - t0, 1), **out})
    S.log(f"Clay build ({mode}) {name}: {out} in {time.time() - t0:.0f} s")
    return out


def crowd() -> None:
    import e28_props as P
    P.OUT = OUT
    E._vite()
    s = state()
    if not s.get("crowd_final"):
        _show(street=False, nora=False, walkers_exact=False)
    app = P.App(PROJ)
    try:
        if not s.get("crowd_final"):
            r = _browser("E77 crowd on grey", "make")
            if r["method"] != "generated" or r["extras"] != len(WALKERS):
                raise RuntimeError(f"the crowd's final is not a generated plate with the walkers on it: {r}")
            s["crowd_final"] = r["final_id"]
            save(s)
        fid = s["crowd_final"]
        if not s.get("crowd_plate_done"):
            q = P.api("POST", f"/finals/{fid}/plate", {"prompt_text": GREY_WORDS, "seed": SEED, "beats": True})
            S.log(f"the plate queued: {q}")
            E._drain_watched("the crowd's plate: Klein anchors + LTX-2.3 on the walkers' depth")
            plate = next(x for x in P.api("GET", f"/finals/{fid}")["layers"] if x["id"] == "plate")
            if plate["status"] != "done":
                raise RuntimeError(f"the plate: {plate['status']} {plate.get('error')}")
            s["crowd_clip"], s["crowd_plate_done"] = plate["clip_id"], True
            save(s)
            S.log(f"the crowd's plate done: clip {plate['clip_id']}, beats {plate.get('beats')}")
        if not s.get("crowd_matte_done"):
            r = P.api("POST", "/jobs", {"recipe": {"kind": "matte_sequence", "clip_id": s["crowd_clip"], "mode": "text", "text": "person", "threshold": 0.4}})
            S.log(f"matte queued: {r}")
            E._drain_watched("the crowd's matte (SAM 3, person)")
            s["crowd_matte_done"] = True
            save(s)
    finally:
        app.close()


def rematte() -> None:
    """E77 first matte: SAM 3 "person" at the product's 0.4 kept only the nearest walker (the far ones score lower; the union is of the
    detections over the threshold) — again at a lower threshold (argv[2])."""
    import e28_props as P
    P.OUT = OUT
    th = float(sys.argv[2])
    s = state()
    app = P.App(PROJ)
    try:
        P.api("POST", "/jobs", {"recipe": {"kind": "matte_sequence", "clip_id": s["crowd_clip"], "mode": sys.argv[3] if len(sys.argv) > 3 else "text", "text": "person", "threshold": th}})
        E._drain_watched(f"the crowd's matte again ({sys.argv[3] if len(sys.argv) > 3 else 'text'}: SAM 3 person / BiRefNet subject, threshold {th})")
        s["crowd_matte_threshold"] = th
        save(s)
    finally:
        app.close()


def shadows() -> None:
    import e28_props as P
    P.OUT = OUT
    E._vite()
    s = state()
    if s.get("shadow_final"):
        return
    _show(street=True, nora=True, walkers_exact=True)
    app = P.App(PROJ)
    try:
        r = _browser("E77 the walkers' shadows on the street", "plate")
        s["shadow_final"] = r["final_id"]
        save(s)
    finally:
        app.close()


def compose() -> None:
    """Per frame at the final's size: the street (K's plate) darkened by K's shadows ratio (the lit clay of everything over the bare set's,
    1 under any figure — the assembly's rule), the crowd (C's frames) by SAM 3's matte kept inside the walkers' clay masks grown 10 px, then
    Nora as E76c performed her (her matte inside her figure's mask, moved by her contact offset — the assembly's rule) on top."""
    import loom2.final_assembly as A
    from loom2.clips import ClipStore
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    s = state()
    ws = Workspace(PROJ)
    store, clips = FinalStore(ws), ClipStore(ws)
    C, K, N = store.get(s["crowd_final"]), store.get(s["shadow_final"]), store.get(E.state()["fig_final"])
    n, w, h = K.frames, K.size["w"], K.size["h"]
    assert C.frames == n == N.frames and C.size == K.size == N.size, (C.frames, K.frames, N.frames, C.size, K.size, N.size)
    fs = A._frames
    street, bare_c, bare_d, shad = fs(store.frames_dir(K.id, "plate")), fs(store.pass_dir(K.id, "plate", "clay")), fs(store.pass_dir(K.id, "plate", "depth")), fs(store.pass_dir(K.id, "shadows", "clay"))
    kdep = [fs(store.pass_dir(K.id, x.id, "depth")) for x in K.layers if x.kind == "figure"]
    crowd, cdep = fs(store.frames_dir(C.id, "plate")), fs(store.pass_dir(C.id, "plate", "depth"))
    mattes = sorted((clips.dir(s["crowd_clip"]) / "matte").glob("*.png"))
    nd, nbd, nm, nf = fs(store.pass_dir(N.id, NORA, "depth")), fs(store.pass_dir(N.id, "plate", "depth")), fs(store.matte_dir(N.id, NORA)), fs(store.frames_dir(N.id, NORA))
    S.log(f"compose: street {len(street)}, shadows {len(shad)}, walkers' masks {len(kdep)}×, crowd {len(crowd)}, mattes {len(mattes)}, Nora {len(nf)}/{len(nm)}")
    step = max(1, n // 24)
    sm = [np.abs(A.gray(nd[i]) - A.gray(nbd[i])) > A.DEPTH_EPS for i in range(0, n, step)]
    mm = [A.gray(nm[i]) * A.dilate(sm[k], A.GROW) for k, i in enumerate(range(0, n, step))]
    dx, dy = A.contact_offset(sm, mm, h)
    out_dir, cut_dir = OUT / "comp", OUT / "crowd_cut"
    for d in (out_dir, cut_dir):
        d.mkdir(parents=True, exist_ok=True)
        for p in d.glob("*.png"):
            p.unlink()
    cover = []
    for i in range(n):
        ratio = np.clip(A.gray(shad[i]) / np.maximum(8 / 255, A.gray(bare_c[i])), 0.0, 1.0)
        bd = A.gray(bare_d[i])
        actors = np.zeros((h, w), bool)
        for dep in kdep:
            actors |= np.abs(A.gray(dep[i]) - bd) > A.DEPTH_EPS
        ratio[A.dilate(actors, 2)] = 1.0
        out = A.rgb(street[i]) * ratio[..., None]
        with Image.open(mattes[min(i, len(mattes) - 1)]) as im:
            cm = np.asarray(im.convert("L").resize((w, h), Image.BILINEAR), np.float32) / 255.0
        region = A.dilate(A.gray(cdep[i]) > A.DEPTH_EPS, 10)                   # the far walkers' depth is 1–4 / 255 (the background 0)
        a = A.soft(cm * region, 0.8)
        cover.append(float((a > 0.5).mean()))
        cimg = A.rgb(crowd[i])
        out = out * (1 - a[..., None]) + cimg * a[..., None]
        Image.fromarray(np.clip(np.dstack([cimg, a * 255]) + 0.5, 0, 255).astype(np.uint8), "RGBA").save(cut_dir / f"{i:04d}.png")
        dep = A.gray(nd[i])
        smn = np.abs(dep - A.gray(nbd[i])) > A.DEPTH_EPS
        mt = A.gray(nm[i]) * A.dilate(smn, A.GROW)
        al = np.clip(A.shift(A.soft(mt, 1.2) * A.dilate(mt > 0.5, 3), dx, dy), 0, 1)
        out = out * (1 - al[..., None]) + A.shift(A.rgb(nf[i]), dx, dy) * al[..., None]
        Image.fromarray(np.clip(out + 0.5, 0, 255).astype(np.uint8)).save(out_dir / f"{i:04d}.png")
    S.record({"what": "compose", "frames": n, "nora_offset_px": [round(dx, 1), round(dy, 1)], "crowd_cover_mean": round(float(np.mean(cover)), 4),
              "crowd_cover_min": round(min(cover), 4), "crowd_cover_max": round(max(cover), 4)})
    S.log(f"compose: {n} frames into {out_dir}; Nora's offset ({dx:.1f}, {dy:.1f}); the crowd covers {np.mean(cover):.3%} on average")


def detail() -> None:
    """The composite as a footage final (RS6a's create_from_clip, its clip made from the frames), Post's composition made, Detail (LTX-2.5)
    over everything."""
    import e28_props as P
    from loom2.clips import ClipStore
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    P.OUT = OUT
    s = state()
    if not s.get("comp_final"):
        ws = Workspace(PROJ)
        _, st = _stage()
        frames = sorted((OUT / "comp").glob("*.png"))
        tmp = OUT / "comp_clip"
        tmp.mkdir(exist_ok=True)
        moved = []
        for p in frames:                                                                  # ClipStore.create moves its frames: copies go
            q = tmp / p.name
            q.write_bytes(p.read_bytes())
            moved.append(q)
        clip = ClipStore(ws).create(moved, model_id="e77-composite", fps=16, start_asset_id="", prompt="E77: the street, the crowd on grey, Nora")
        clips = ClipStore(ws)
        f = FinalStore(ws).create_from_clip({"name": "E77 street + crowd + Nora", "stage_id": STAGE, "camera_id": CAM, "stage_revision": st["revision"],
                                             "range": st["range"], "rate": 16, "size": {"w": clip.w, "h": clip.h}, "frames": clip.frames,
                                             "shot_id": None, "shot_version": None, "from_clip": clip.id}, [clips.frame_path(clip.id, i) for i in range(clip.frames)])
        s["comp_clip"], s["comp_final"] = clip.id, f.id
        save(s)
        S.log(f"the composite as footage final {f.id} (clip {clip.id}, {clip.frames} frames {clip.w}×{clip.h})")
    fid = s["comp_final"]
    app = P.App(PROJ)
    try:
        c = P.api("GET", f"/finals/{fid}/composition") or P.api("POST", f"/finals/{fid}/composition")
        S.log(f"composition layers: {[(x.get('id'), x.get('name')) for x in c['layers']]}")
        if not s.get("comp_detail"):
            top = c["layers"][-1]["id"]
            E._job(f"/finals/{fid}/layers/{top}/pass", {"preset": "detail", "strength": 0.5, "scope": "below"}, "Detail over everything (LTX-2.5)")
            s["comp_detail"] = P.api("GET", f"/finals/{fid}")["processing"][-1]["id"]
            save(s)
    finally:
        app.close()


def sheet() -> None:
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    s = state()
    ws = Workspace(PROJ)
    store = FinalStore(ws)
    C = store.get(s["crowd_final"])
    W, H = C.size["w"], C.size["h"]
    srcs = [("C: the crowd on grey (Klein anchors + LTX-2.3 on the walkers' depth)", store.frames_dir(C.id, "plate")),
            ("the crowd cut out (SAM 3 inside the walkers' masks), over black", OUT / "crowd_cut"),
            ("the composite: the street × the shadows, the crowd, Nora (E76c) on top", OUT / "comp")]
    if s.get("comp_detail"):
        srcs.append(("Detail over everything (LTX-2.5)", store.processing_dir(s["comp_final"], s["comp_detail"]) / "frames"))
    rows = []
    for name, d in srcs:
        ps = sorted(d.glob("*.png"))
        idx = [round(i * (len(ps) - 1) / (C.frames - 1)) for i in range(C.frames)]
        fr = []
        for i in idx:
            with Image.open(ps[i]) as im:
                if im.mode == "RGBA":
                    bg = Image.new("RGB", im.size, (0, 0, 0))
                    bg.paste(im, mask=im.split()[3])
                    fr.append(bg.resize((W, H), Image.LANCZOS))
                else:
                    fr.append(im.convert("RGB").resize((W, H), Image.LANCZOS))
        rows.append((name, fr))
        S.log(f"{name}: {len(ps)} frames")
    pick = [0, 50, 100, 160]
    tw, th = 640, 362
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(rows)), (18, 18, 20))
    for r_, (name, fr) in enumerate(rows):
        for c_, i in enumerate(pick):
            sh.paste(fr[i].resize((tw, th), Image.LANCZOS), (c_ * tw, r_ * (th + 22) + 22))
        ImageDraw.Draw(sh).text((6, r_ * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))}", fill=(235, 235, 235))
    sh.save(OUT / "crowd_sheet.jpg", quality=88)
    frames = []
    for i in range(C.frames):
        im = Image.new("RGB", (2 * W, 2 * H))
        for k, (name, fr) in enumerate(rows[:4]):
            im.paste(fr[i], ((k % 2) * W, (k // 2) * H))
            ImageDraw.Draw(im).text(((k % 2) * W + 8, (k // 2) * H + 6), name, fill=(255, 230, 120))
        frames.append(im)
    S.write_video(frames, OUT / "crowd_compare.mp4", fps=16)
    S.write_video(rows[0][1], OUT / "crowd_grey.mp4", fps=16)
    S.write_video(rows[2][1], OUT / "crowd_composite.mp4", fps=16)
    if len(rows) > 3:
        S.write_video(rows[3][1], OUT / "crowd_detail.mp4", fps=16)
    S.log(f"sheet: {OUT / 'crowd_sheet.jpg'}, crowd_compare.mp4, crowd_grey.mp4, crowd_composite.mp4, crowd_detail.mp4")


if __name__ == "__main__":
    sys.exit({"walkers": walkers, "crowd": crowd, "rematte": rematte, "shadows": shadows, "compose": compose, "detail": detail, "sheet": sheet}[sys.argv[1]]() or 0)
