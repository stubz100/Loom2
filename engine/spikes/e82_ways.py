"""E82 part 3 (proto03_frames 03 §2.3, 02 §4.5, FQ6): the three ways from a mouth lane to the picture, on Nora's line — Followed shot 2,
frames 40–79 of the stack from Nora down, *Wait. I know this street.* laid at 3.0 s (frames 48–79), on a copy of the FB4 rig's project.

The lane: the line's words placed on its sound by part 1's aligner (the bias taken out), each word's letters spread over its frames and
read as part 2's shapes (m b p → MBP, f v → FV, o → O, u w oo → UW, a i y → AI, e → E, l th → LTh, the rest → CDG; silence → rest).
The chart's mouths are put into the face chain's framing (`ref_head.png`, the head box of her hero picture: found by matching).

  (a) 2D      the chart's mouth for each frame pasted onto the frames opened at the head box the read found, colour-matched, feathered — CPU
  (b) lane    the bench's Lip-sync (the talking head) with the queue paused after S2V: its frames replaced by her head with the lane's mouths,
              then Wan Animate follows them — the head made again over the range
  (c) model   the bench's Lip-sync with the lip-sync model's mouth (LatentSync 1.5 after a calm head)

  run    (GPU)   the copy, every earlier remake switched off, (c) then (b), one GPU job at a time
  paste  (no GPU) (a), from the read's plan kept by `run`
  sheet  (no GPU) head crops through the line — opened · (a) · (b) · (c) · FB4's talking head — and one close-up video of the four with the
                  line's sound

    orchestrator/.venv/Scripts/python.exe engine/spikes/e82_ways.py run|paste|sheet
Outputs under engine/spikes/out/e82/ways/."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SP = ROOT / "engine" / "spikes" / "out"
FB4 = SP / "fb4"
OUT = SP / "e82" / "ways"
PROJ = OUT / "proj"
CHART = SP / "e82" / "chart"
HERO = SP / "e76" / "proj" / "assets" / "2026-11" / "ast_5a39c904.png"
HERO_CROP, CLOSE_K = (413, 0), 4                                  # the close-up: the hero's (413, 0) 128-px square ×4 (e82_chart.py)
MOUTH = (210, 304, 302, 372)                                      # the mouth's box on the close-up (e82_chart.py)
NORA, REF = "prf_4e491085", "ast_5a39c904"
HEAD = [{"frame": 40, "box": [537, 132, 185, 179]}, {"frame": 79, "box": [507, 150, 160, 148]}]
A, B, RATE, LAID_AT = 40, 79, 16, 3.0
LINE = "Wait. I know this street."
LINK = {".png", ".mp4", ".exr", ".wav", ".jpg", ".jpeg", ".webp", ".safetensors"}


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def copy_project() -> None:
    if PROJ.exists():
        shutil.rmtree(PROJ)
    for src in (FB4 / "proj").rglob("*"):
        to = PROJ / src.relative_to(FB4 / "proj")
        if src.is_dir():
            to.mkdir(parents=True, exist_ok=True)
            continue
        to.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix.lower() in LINK:
            os.link(src, to)
        else:
            shutil.copy2(src, to)


# ---- the lane ---------------------------------------------------------------------------------------------------------------------------

def letters_to_shapes(word: str) -> list[str]:
    w, out, i = word.lower(), [], 0
    while i < len(w):
        two = w[i:i + 2]
        if two == "th":
            s, i = "LTh", i + 2
        elif two in ("oo", "ou", "ow"):
            s, i = "UW", i + 2
        elif two == "ee":
            s, i = "E", i + 2
        else:
            c = w[i]
            s = ("MBP" if c in "mbp" else "FV" if c in "fv" else "O" if c == "o" else "UW" if c in "uwq" else "AI" if c in "aiy"
                 else "E" if c == "e" else "LTh" if c == "l" else None if c in "'h" else "CDG")
            i += 1
        if s and (not out or out[-1] != s):
            out.append(s)
    return out or ["rest"]


def lane(words: list[dict], n: int, at_s: float) -> list[str]:
    """A shape per frame of the range (local frames 0…n−1); the line's file starts at `at_s` seconds into the range."""
    out = ["rest"] * n
    for w in words:
        f0, f1 = int(round((at_s + w["start"]) * RATE)), max(int(round((at_s + w["start"]) * RATE)) + 1, int(round((at_s + w["end"]) * RATE)))
        shapes = letters_to_shapes(w["w"])
        for f in range(max(0, f0), min(n, f1)):
            out[f] = shapes[min(len(shapes) - 1, int((f - f0) / max(1, f1 - f0) * len(shapes)))]
    return out


# ---- the chart in the chain's framing ---------------------------------------------------------------------------------------------------

def ref_box(ref_head: Path) -> tuple[int, int, int]:
    """Where `ref_head.png` (a square of the hero picture scaled to 512) was cut from: (x0, y0, side), by the least squared difference
    over sides 64–300 (FFT correlation)."""
    hero = np.asarray(Image.open(HERO).convert("L"), np.float64) / 255
    H, W = hero.shape
    F = np.fft.rfft2(hero)
    sq = np.fft.rfft2(hero ** 2)
    best = (np.inf, 0, 0, 0)
    ref = Image.open(ref_head).convert("L")
    for s in range(64, min(H, W, 300) + 1, 2):
        r = np.asarray(ref.resize((s, s), Image.LANCZOS), np.float64) / 255
        k = np.zeros_like(hero)
        k[:s, :s] = r[::-1, ::-1]
        corr = np.fft.irfft2(F * np.fft.rfft2(k), s=hero.shape)[s - 1:, s - 1:]
        ones = np.zeros_like(hero)
        ones[:s, :s] = 1
        win = np.fft.irfft2(sq * np.fft.rfft2(ones), s=hero.shape)[s - 1:, s - 1:]
        ssd = (win - 2 * corr + (r ** 2).sum()) / (s * s)
        y, x = np.unravel_index(np.argmin(ssd), ssd.shape)
        if ssd[y, x] < best[0]:
            best = (float(ssd[y, x]), int(x), int(y), s)
    return best[1], best[2], best[3]


def chart_mouths(box: tuple[int, int, int]) -> tuple[dict[str, Image.Image], np.ndarray]:
    """Each shape of the chart moved into the 512 head framing (the close-up → the hero → the box), and the mouth's soft mask there."""
    x0, y0, s = box
    a = 512 / (CLOSE_K * s)                                           # close-up px → framing px
    ox, oy = (HERO_CROP[0] - x0) * 512 / s, (HERO_CROP[1] - y0) * 512 / s
    data = (1 / a, 0, -ox / a, 0, 1 / a, -oy / a)
    shapes = {p.stem: Image.open(p).convert("RGB").transform((512, 512), Image.AFFINE, data, Image.BICUBIC) for p in sorted((CHART / "shapes").glob("*.png"))}
    m = Image.new("L", (512, 512), 0)
    mx0, my0, mx1, my1 = (MOUTH[0] * a + ox, MOUTH[1] * a + oy, MOUTH[2] * a + ox, MOUTH[3] * a + oy)
    ImageDraw.Draw(m).ellipse([mx0, my0, mx1, my1], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(max(1.0, (mx1 - mx0) * 0.08)))
    return shapes, np.asarray(m, np.float32)[..., None] / 255


# ---- run ----------------------------------------------------------------------------------------------------------------------------------

def _wait_edit(P, sid: str, eid: str, timeout: float = 3600) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        e = next(x for x in P.api("GET", f"/frames/{sid}")["edits"] if x["id"] == eid)
        if e["data"].get("status") == "done":
            return e
        if e["data"].get("status") == "failed":
            raise RuntimeError(f"{eid} failed: {e['data'].get('error')} — stopping (one GPU job at a time)")
        time.sleep(3)
    raise TimeoutError(eid)


def _chain(P, into: str) -> list[dict]:
    return sorted((j for j in P.api("GET", "/jobs")["items"] if (j.get("recipe") or {}).get("into") == into), key=lambda j: j.get("created_at") or "")


def cmd_run() -> None:
    import e28_props as P
    OUT.mkdir(parents=True, exist_ok=True)
    log("copying the FB4 rig's project (pictures linked) …")
    copy_project()
    P.OUT = OUT
    fb4 = json.loads((FB4 / "made.json").read_text(encoding="utf-8"))
    sid = fb4["session"]["id"]
    made: dict = {"session": sid, "line": fb4["line"]}

    def save() -> None:
        (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")

    # the line's words on its sound (part 1's aligner, the engine venv on the CPU)
    line_wav = next(p for p in (PROJ / "assets").rglob(f"{fb4['line']['asset_id']}.*") if p.suffix.lower() != ".json")
    subprocess.run([str(ROOT / "engine" / ".venv" / "Scripts" / "python.exe"), str(ROOT / "engine" / "spikes" / "e82_words.py"), "words", str(line_wav), LINE,
                    str(OUT / "words.json")], check=True, capture_output=True)
    words = json.loads((OUT / "words.json").read_text(encoding="utf-8"))["words"]
    made["lane"] = lane(words, B - A + 1, LAID_AT - A / RATE)
    log("words: " + " ".join(f"{w['w']}@{w['start']}" for w in words) + " · lane: " + " ".join(made["lane"]))
    save()

    app = P.App(PROJ)
    try:
        s = P.api("GET", f"/frames/{sid}")
        for e in s["edits"]:
            if e["kind"] == "remake" and e["on"]:
                P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})
        base = {"preset": "lipsync", "frames": [A, B], "keys": HEAD, "ref_asset": REF, "speaker": NORA, "feather": 16}
        # ---- (c) the lip-sync model's mouth ----
        t0 = time.time()
        e = P.api("POST", f"/frames/{sid}/remakes", {**base, "mouth": "model"})["edits"][-1]
        log(f"(c) model: {e['id']} queued")
        _wait_edit(P, sid, e["id"])
        made["c"] = {"edit": e["id"], "s": round(time.time() - t0, 1), "jobs": [(j["id"], (j["recipe"].get("step") or {}).get("stage"), j["recipe"].get("model_id"), j.get("wall_s"))
                                                                              for j in _chain(P, f"frames/{sid}/runs/{e['id']}/res")]}
        log(f"(c) done in {made['c']['s']} s: {made['c']['jobs']}")
        save()
        P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})
        # ---- (b) the head made again following the lane: the talking head's frames replaced while the queue is paused ----
        t0 = time.time()
        e = P.api("POST", f"/frames/{sid}/remakes", {**base, "mouth": "head"})["edits"][-1]
        into = f"frames/{sid}/runs/{e['id']}/res"
        work = PROJ / "frames" / sid / "runs" / e["id"] / "work"
        log(f"(b) lane: {e['id']} queued")
        paused = False
        while True:
            ch = _chain(P, into)
            if any(j["status"] in ("failed", "cancelled") for j in ch):
                raise RuntimeError(f"(b): {[(j['id'], j['status'], j.get('error')) for j in ch]}")
            talk = [j for j in ch if (j["recipe"].get("step") or {}).get("stage") == "face_video"]
            if talk and not paused and talk[0]["status"] in ("running", "queued"):
                P.api("POST", "/queue/pause")
                paused = True
                log("(b) the talking head runs: the queue paused for after it")
            heads = [j for j in ch if (j["recipe"].get("step") or {}).get("stage") == "head"]
            if paused and talk and all(j["status"] == "done" for j in talk) and heads:
                if heads[0]["status"] != "queued":
                    raise RuntimeError("(b): the head batch started before the talking head's frames were replaced")
                break
            time.sleep(1.0)
        plan = json.loads((work / "plan.json").read_text(encoding="utf-8"))
        keep = OUT / "kept"
        shutil.rmtree(keep, ignore_errors=True)
        keep.mkdir(parents=True)
        shutil.copy2(work / "plan.json", keep / "plan.json")
        shutil.copy2(work / "ref_head.png", keep / "ref_head.png")
        shutil.copytree(work / "face", keep / "s2v_face")
        box = ref_box(work / "ref_head.png")
        shapes, m = chart_mouths(box)
        ref = np.asarray(Image.open(work / "ref_head.png").convert("RGB"), np.float32)
        (keep / "lane_face").mkdir()
        for wnd in plan["windows"]:
            d = work / "face" / str(wnd["k"])
            for p in d.glob("*.png"):
                p.unlink()
            for i, f in enumerate(range(int(wnd["f0"]), int(wnd["f0"]) + int(wnd["frames"]))):
                shp = made["lane"][min(f, len(made["lane"]) - 1)]
                im = Image.fromarray(np.clip(ref * (1 - m) + np.asarray(shapes[shp], np.float32) * m, 0, 255).astype(np.uint8))
                im.save(d / f"{i:04d}.png")
                im.save(keep / "lane_face" / f"{f:04d}_{shp}.png")
        made["ref_box"] = box
        made["windows"] = [{k: w[k] for k in ("k", "f0", "f1", "frames")} for w in plan["windows"]]
        log(f"(b) {sum(int(w['frames']) for w in plan['windows'])} talking-head frames replaced by the lane's (her head from the hero at {box}); the queue resumed")
        save()
        P.api("POST", "/queue/unpause")
        _wait_edit(P, sid, e["id"])
        made["b"] = {"edit": e["id"], "s": round(time.time() - t0, 1), "jobs": [(j["id"], (j["recipe"].get("step") or {}).get("stage"), j["recipe"].get("model_id"), j.get("wall_s"))
                                                                              for j in _chain(P, into)]}
        log(f"(b) done in {made['b']['s']} s: {made['b']['jobs']}")
    finally:
        save()
        try:
            P.api("POST", "/queue/unpause")
        except Exception:
            pass
        app.close()


# ---- (a) the 2D paste ---------------------------------------------------------------------------------------------------------------------

def cmd_paste() -> None:
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    keep = OUT / "kept"
    plan = json.loads((keep / "plan.json").read_text(encoding="utf-8"))
    shapes, m = chart_mouths(tuple(made["ref_box"]))
    d = PROJ / "frames" / made["session"] / "in"
    out = OUT / "a"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    t0 = time.time()

    def lips(rgb: np.ndarray) -> tuple[float, float, float] | None:
        """Her lips in a picture: the reddest 3 % (R − (G + B) / 2) — their centroid and their width (the 5th to 95th percentile)."""
        r = rgb[..., 0] - 0.5 * (rgb[..., 1] + rgb[..., 2])
        t = np.percentile(r, 97)
        ys, xs = np.nonzero(r >= t)
        if len(xs) < 4:
            return None
        return float(xs.mean()), float(ys.mean()), float(np.percentile(xs, 95) - np.percentile(xs, 5))
    # the chart's closed mouth in the head framing: where its lips are and how wide (inside the mouth's mask)
    # (measured as in the frames: the lower middle of the 512 head box, so "the reddest 3 %" means the same in both)
    rest = np.asarray(shapes["rest"], np.float32)
    ox, oy = int(0.25 * 512), int(0.45 * 512)
    c0 = lips(rest[oy:int(0.95 * 512), ox:int(0.75 * 512)])
    mcx, mcy, mw = c0[0] + ox, c0[1] + oy, c0[2]
    # each frame's lips, found in the lower middle of its head box (E82's first paste trusted the hero's framing, clamped at the picture's
    # top, and landed on her nose); smoothed over five frames
    found = []
    for i, f in enumerate(range(A, B + 1)):
        x0, y0, s = plan["boxes"][i]
        rgb = np.asarray(Image.open(d / f"{f:04d}.png").convert("RGB"), np.float32)
        rx0, ry0 = int(x0 + 0.25 * s), int(y0 + 0.45 * s)
        c = lips(rgb[ry0:int(y0 + 0.95 * s), rx0:int(x0 + 0.75 * s)])
        found.append((c[0] + rx0, c[1] + ry0, c[2]) if c else (np.nan, np.nan, np.nan))
    fa = np.asarray(found, np.float32)
    sm = np.stack([np.nanmedian(fa[max(0, i - 2):i + 3], axis=0) for i in range(len(fa))])
    made["paste_lips"] = [[round(float(v), 1) for v in r] for r in sm]
    (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")
    m_img = Image.fromarray((m[..., 0] * 255).astype(np.uint8))
    for i, f in enumerate(range(A, B + 1)):
        frame = np.asarray(Image.open(d / f"{f:04d}.png").convert("RGB"), np.float32)
        cx, cy, lw = sm[i]
        sc = plan["boxes"][i][2] / 512                                  # chart px → frame px: the head boxes follow one rule (heads.head_boxes)
        P = int(np.ceil(mw * 2.2 * sc)) | 1
        data = (1 / sc, 0, mcx - (P / 2) / sc, 0, 1 / sc, mcy - (P / 2) / sc)
        patch = np.asarray(shapes[made["lane"][i]].transform((P, P), Image.AFFINE, data, Image.BICUBIC), np.float32)
        mm = np.asarray(m_img.transform((P, P), Image.AFFINE, data, Image.BICUBIC), np.float32)[..., None] / 255
        px0, py0 = int(round(cx - P / 2)), int(round(cy - P / 2))
        under = frame[py0:py0 + P, px0:px0 + P]
        w = mm[..., 0] > 0.3
        if w.any():                                                     # the chart's light to the frame's: a gain per channel over the mouth
            patch *= (under[w].mean(axis=0) + 1) / (patch[w].mean(axis=0) + 1)
        frame[py0:py0 + P, px0:px0 + P] = under * (1 - mm) + patch * mm
        Image.fromarray(np.clip(frame, 0, 255).astype(np.uint8)).save(out / f"{f:04d}.png")
    log(f"(a) 2D: {B - A + 1} frames pasted in {round(time.time() - t0, 1)} s (CPU)")


# ---- sheet ---------------------------------------------------------------------------------------------------------------------------------

def _wav(p: Path) -> tuple[np.ndarray, int]:
    import wave
    with wave.open(str(p)) as w:
        sr, ch, sw, raw = w.getframerate(), w.getnchannels(), w.getsampwidth(), w.readframes(w.getnframes())
    a = np.frombuffer(raw, dtype={2: np.int16, 4: np.int32}[sw]).astype(np.float32).reshape(-1, ch).mean(axis=1)
    return a / (32768.0 if sw == 2 else 2**31), sr


def cmd_sheet() -> None:
    from po5c_rig import _video
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    fb4 = json.loads((FB4 / "made.json").read_text(encoding="utf-8"))
    plan = json.loads((OUT / "kept" / "plan.json").read_text(encoding="utf-8"))
    sd = PROJ / "frames" / made["session"]
    ways = {"opened": lambda f: sd / "in" / f"{f:04d}.png", "(a) 2D paste": lambda f: OUT / "a" / f"{f:04d}.png",
            "(b) the head follows the lane": lambda f: sd / "runs" / made["b"]["edit"] / "out" / f"{f:04d}.png",
            "(c) LatentSync": lambda f: sd / "runs" / made["c"]["edit"] / "out" / f"{f:04d}.png",
            "FB4: the talking head (S2V)": lambda f: FB4 / "proj" / "frames" / fb4["session"]["id"] / "runs" / fb4["remakes"]["lipsync"]["edit"] / "out" / f"{f:04d}.png"}

    def crop(p: Path, i: int, size: int) -> Image.Image:
        x0, y0, s = plan["boxes"][i]
        cx, cy, half = x0 + s / 2, y0 + s * 0.62, s * 0.32                # the lower face
        return Image.open(p).convert("RGB").crop((int(cx - half), int(cy - half), int(cx + half), int(cy + half))).resize((size, size), Image.LANCZOS)
    picks = list(range(8, 40, 3))
    tw = 150
    sheet = Image.new("RGB", (190 + tw * len(picks), 26 + len(ways) * (tw + 6)), (20, 20, 20))
    dr = ImageDraw.Draw(sheet)
    for k, i in enumerate(picks):
        dr.text((190 + k * tw + 4, 6), f"f{A + i} {made['lane'][i]}", fill=(230, 230, 230))
    for r, (name, path) in enumerate(ways.items()):
        y = 26 + r * (tw + 6)
        dr.text((6, y + tw // 2), name, fill=(230, 230, 230))
        for k, i in enumerate(picks):
            sheet.paste(crop(path(A + i), i, tw), (190 + k * tw, y))
    sheet.save(OUT / "e82_ways_sheet.jpg", quality=88)
    # one close-up video: the four ways side by side, the line's sound at its place
    aud, sr = _wav(next(p for p in (PROJ / "assets").rglob(f"{made['line']['asset_id']}.*") if p.suffix.lower() != ".json"))
    frames = []
    for i in range(B - A + 1):
        row = Image.new("RGB", (4 * 256, 284), (20, 20, 20))
        d2 = ImageDraw.Draw(row)
        for k, name in enumerate([n for n in ways if n != "opened"]):
            row.paste(crop(ways[name](A + i), i, 256), (k * 256, 28))
            d2.text((k * 256 + 4, 6), name, fill=(230, 230, 230))
        frames.append(row)
    _video(frames, OUT / "e82_ways_closeup.mp4", RATE, aud, sr, LAID_AT - A / RATE)
    print(OUT / "e82_ways_sheet.jpg", OUT / "e82_ways_closeup.mp4")


if __name__ == "__main__":
    {"run": cmd_run, "paste": cmd_paste, "sheet": cmd_sheet}[sys.argv[1]]()
