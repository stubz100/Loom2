"""FB5 (D222, D223; proto03_frames 03 §10): the rig — lip-sync frame by frame on the Frames bench, on the card, one GPU job at a time, on a
copy of the FB4 rig's project (Followed shot 2, the stack from Nora down opened as frs_37e43a4e, her line *Wait. I know this street.* laid
at 3.0 s). Every earlier entry of the session's list is switched off first.

  1  the words: the line's words placed by the real aligner (voices/align.py in the voices venv, the CPU) — `frames_words`;
  2  the chart: E82's mouth chart (the close-up made by Edit's Upscale, nine shapes by Edit's AI Fill) imported into the Bin and picked
     into Nora's version (`PUT …/mouth`), as World's right-click does;
  3  the lane proposed from the words; the head's region keyed at 40 and 79, cut as the close-up was (the head about half its width);
  4  the mouth over 40–79, three ways, each waiting for the one before: (a) the chart pasted (the CPU, at once); (b) the head made again
     following the lane (Wan Animate, the chart's close-up its picture — no talking head); (c) LatentSync from the sound.

  run    (GPU)   all of the above; the first failure stops; VRAM sampled every 2 s
  sheet  (no GPU) the lower face through the line — opened · (a) · (b) · (c) — with the lane's shape over each, and one close-up video of
                  the three ways side by side with the line's sound

    orchestrator/.venv/Scripts/python.exe engine/spikes/fb5_rig.py run|sheet
Outputs under engine/spikes/out/fb5/ (git-ignored)."""
from __future__ import annotations

import json
import os
import shutil
import sys
import threading
import time
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SP = ROOT / "engine" / "spikes" / "out"
FB4 = SP / "fb4"
CHART = SP / "e82" / "chart"
OUT = SP / "fb5"
PROJ = OUT / "proj"
NORA = "prf_4e491085"
A, B, RATE, LAID_AT = 40, 79, 16, 3.0
# the head's region as the close-up was cut (the hero's 128-px square round a ~70-px head: the head about half the box), from PO5c-4's
# head boxes at 40 and 80 — centred on the head, 1.8 × its width
REGION = [{"frame": 40, "box": [517, 109, 225, 225]}, {"frame": 79, "box": [497, 134, 180, 180]}]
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


class VramWatch(threading.Thread):
    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.samples: list[tuple[float, float]] = []
        self.stop = threading.Event()

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                with urllib.request.urlopen("http://127.0.0.1:8188/system_stats", timeout=5) as r:
                    d = (json.loads(r.read()).get("devices") or [{}])[0]
                if d.get("vram_total") and d.get("vram_free") is not None:
                    self.samples.append((time.time(), (d["vram_total"] - d["vram_free"]) / 2**30))
            except Exception:
                pass
            self.stop.wait(2.0)


def _wait_edit(P, sid: str, eid: str, timeout: float = 3600) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        e = next(x for x in P.api("GET", f"/frames/{sid}")["edits"] if x["id"] == eid)
        if e["data"].get("status") == "done":
            return e
        if e["data"].get("status") == "failed":
            raise RuntimeError(f"{eid} failed: {e['data'].get('error')} — stopping (one GPU job at a time)")
        if P.api("GET", "/queue").get("paused"):
            raise RuntimeError(f"the queue is paused while {eid} runs")
        time.sleep(3)
    raise TimeoutError(eid)


def _chain(P, into: str) -> list[tuple]:
    jobs = sorted((j for j in P.api("GET", "/jobs")["items"] if (j.get("recipe") or {}).get("into") == into), key=lambda j: j.get("created_at") or "")
    return [(j["id"], (j["recipe"].get("step") or {}).get("stage"), j["recipe"].get("model_id"), j.get("wall_s")) for j in jobs]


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

    app = P.App(PROJ)
    watch = VramWatch()
    watch.start()
    try:
        s = P.api("GET", f"/frames/{sid}")
        for e in s["edits"]:
            if e["on"]:
                P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})
        # 1 — the words, by the real aligner (the CPU)
        line = next(x for x in P.api("GET", f"/frames/{sid}/lines")["items"] if x["asset_id"] == fb4["line"]["asset_id"])
        t0 = time.time()
        j = P.wait_job(P.api("POST", f"/frames/{sid}/words", {"layer": line["layer"]})["job_id"], timeout=600)
        if j["status"] != "done":
            raise RuntimeError(f"the words {j['id']} {j['status']}: {j.get('error')}")
        words = next(x for x in P.api("GET", f"/frames/{sid}")["lip"]["lines"] if x["layer"] == line["layer"])["words"]
        made["words"] = {"job": j["id"], "wall_s": j.get("wall_s"), "s": round(time.time() - t0, 1), "words": words, "log": j.get("log_tail", [])[-1:]}
        log(f"words in {made['words']['s']} s: " + " ".join(f"{w['w']}@{w['f0']}–{w['f1'] - 1}" for w in words))
        save()
        # 2 — E82's chart into Nora's version, as World's right-click picks it
        prof = P.api("GET", f"/story/profiles/{NORA}")
        vid = prof["current"]
        chart = {"closeup": CHART / "closeup.png", **{p.stem: p for p in sorted((CHART / "shapes").glob("*.png"))}}
        for key, path in chart.items():
            aid = P.api("POST", "/assets/import", {"paths": [str(path)]})["items"][0]["id"]
            P.api("PUT", f"/story/profiles/{NORA}/versions/{vid}/mouth", {"key": key, "asset_id": aid})
        made["chart"] = {"version": vid, "keys": list(chart)}
        log(f"chart: {len(chart)} pictures picked into {NORA} {vid}")
        # 3 — the lane from the words
        s = P.api("POST", f"/frames/{sid}/mouth/propose", {"layer": line["layer"]})
        made["lane"] = s["lip"]["shapes"]
        log("lane " + " ".join(f"{f}:{k}" for f, k in enumerate(made["lane"]) if k and A <= f <= B))
        save()
        # 4 — the three ways, one at a time
        t0 = time.time()
        s = P.api("POST", f"/frames/{sid}/mouths", {"frames": [A, B], "keys": REGION, "profile": NORA, "version": vid})
        e = s["edits"][-1]
        made["a"] = {"edit": e["id"], "s": round(time.time() - t0, 1)}
        log(f"(a) the chart pasted in {made['a']['s']} s")
        P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})
        save()
        for way, extra in (("b", {"lane": True, "profile": NORA, "version": vid}), ("c", {"mouth": "model", "speaker": NORA, "ref_asset": "ast_5a39c904"})):
            t0 = time.time()
            e = P.api("POST", f"/frames/{sid}/remakes", {"preset": "lipsync", "frames": [A, B], "keys": REGION, "feather": 16, **extra})["edits"][-1]
            log(f"({way}) {e['id']} queued")
            _wait_edit(P, sid, e["id"])
            made[way] = {"edit": e["id"], "s": round(time.time() - t0, 1), "jobs": _chain(P, f"frames/{sid}/runs/{e['id']}/res")}
            log(f"({way}) done in {made[way]['s']} s: {made[way]['jobs']}")
            P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})
            save()
    finally:
        watch.stop.set()
        made["vram"] = watch.samples
        save()
        app.close()


def cmd_resume() -> None:
    """After the GPU fault of 2026-12-09 18:20 (the author's driver update under a running job): the same project reopened — the words,
    the chart and the lane as they were — and only (b) and (c) run again, one at a time, stopping at the first fault."""
    import e28_props as P
    P.OUT = OUT
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    sid, vid = made["session"], made["chart"]["version"]

    def save() -> None:
        (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")

    app = P.App(PROJ)
    watch = VramWatch()
    watch.start()
    try:
        for _ in range(20):                                              # the faulted run's remake: its follower marks it failed on the first read
            left = [e for e in P.api("GET", f"/frames/{sid}")["edits"] if e["kind"] == "remake" and e["data"].get("status") in ("queued", "running")]
            if not left:
                break
            time.sleep(1)
        log(f"resumed after the GPU fault; earlier remakes: {[(e['id'], e['data'].get('status')) for e in P.api('GET', f'/frames/{sid}')['edits'] if e['kind'] == 'remake']}")
        for way, extra in (("b", {"lane": True, "profile": NORA, "version": vid}), ("c", {"mouth": "model", "speaker": NORA, "ref_asset": "ast_5a39c904"})):
            t0 = time.time()
            e = P.api("POST", f"/frames/{sid}/remakes", {"preset": "lipsync", "frames": [A, B], "keys": REGION, "feather": 16, **extra})["edits"][-1]
            log(f"({way}) {e['id']} queued")
            _wait_edit(P, sid, e["id"])
            made[way] = {"edit": e["id"], "s": round(time.time() - t0, 1), "jobs": _chain(P, f"frames/{sid}/runs/{e['id']}/res")}
            log(f"({way}) done in {made[way]['s']} s: {made[way]['jobs']}")
            P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})
            save()
    finally:
        watch.stop.set()
        made["vram_resume"] = watch.samples
        save()
        app.close()


def cmd_sheet() -> None:
    from po5c_rig import _video
    from e82_ways import _wav
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    sd = PROJ / "frames" / made["session"]
    from loom2.frames_bench import region_box
    ways = {"opened": lambda f: sd / "in" / f"{f:04d}.png", "(a) the chart pasted": lambda f: sd / "runs" / made["a"]["edit"] / "out" / f"{f:04d}.png",
            "(b) the head follows the lane": lambda f: sd / "runs" / made["b"]["edit"] / "out" / f"{f:04d}.png",
            "(c) LatentSync": lambda f: sd / "runs" / made["c"]["edit"] / "out" / f"{f:04d}.png"}

    def crop(p: Path, f: int, size: int) -> Image.Image:
        x, y, w, h = region_box({"keys": REGION}, f)
        cx, cy, half = x + w / 2, y + h * 0.62, w * 0.22                  # the lower face
        return Image.open(p).convert("RGB").crop((int(cx - half), int(cy - half), int(cx + half), int(cy + half))).resize((size, size), Image.LANCZOS)
    lane = made["lane"]
    picks = list(range(A + 8, B + 1, 3))
    tw = 150
    sheet = Image.new("RGB", (220 + tw * len(picks), 26 + len(ways) * (tw + 6)), (20, 20, 20))
    dr = ImageDraw.Draw(sheet)
    for k, f in enumerate(picks):
        dr.text((220 + k * tw + 4, 6), f"f{f} {lane[f] or '-'}", fill=(230, 230, 230))
    for r, (name, path) in enumerate(ways.items()):
        y = 26 + r * (tw + 6)
        dr.text((6, y + tw // 2), name, fill=(230, 230, 230))
        for k, f in enumerate(picks):
            sheet.paste(crop(path(f), f, tw), (220 + k * tw, y))
    sheet.save(OUT / "fb5_sheet.jpg", quality=88)
    aud, sr = _wav(next(p for p in (PROJ / "assets").rglob(f"{made['line']['asset_id']}.*") if p.suffix.lower() != ".json"))
    frames = []
    for f in range(A, B + 1):
        row = Image.new("RGB", (3 * 256, 284), (20, 20, 20))
        d2 = ImageDraw.Draw(row)
        for k, name in enumerate([n for n in ways if n != "opened"]):
            row.paste(crop(ways[name](f), f, 256), (k * 256, 28))
            d2.text((k * 256 + 4, 6), f"{name} · {lane[f] or '-'}", fill=(230, 230, 230))
        frames.append(row)
    _video(frames, OUT / "fb5_closeup.mp4", RATE, aud, sr, LAID_AT - A / RATE)
    print(OUT / "fb5_sheet.jpg", OUT / "fb5_closeup.mp4")


if __name__ == "__main__":
    {"run": cmd_run, "resume": cmd_resume, "sheet": cmd_sheet}[sys.argv[1]]()
