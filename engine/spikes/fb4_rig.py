"""FB4 (D222, proto03_frames 03 §8): the rig — *Make again here* on the Frames bench, on the card, one GPU job at a time, on a copy of E76's
project (Followed, shot 2: fin_3dfcdecf, 161 frames at 16, the Post 1216×704; Nora's layer).

The bench opens the stack from Nora down (a `frames_open` job: EffectCraft on the CPU). Then, each waiting for the one before (one GPU job
at a time — the queue runs them in turn anyway):

  repair   frames 10–17, the sandwich board on the left (a box), "cobblestones and the shop front" — the region painted out;
  face     frames 40–79, a box on Nora's head at 40 and at 79 (moving between), her hero picture — the Face chain over the range;
  lipsync  frames 40–79, the same region, a line of Nora's voiced by Kokoro (the CPU) and laid at 3.0 s on the lanes — read from the range's
           first frame (2.5 s → 0.5 s in), the talking head (S2V).

Then on the real EffectCraft: a brush stroke on a remade frame (paint over the remake), the session written back as a step of the Post.

  run    (GPU)    the copy, the session, the three remakes, the stroke, the write; the first failure stops; VRAM sampled every 2 s
  check  (no GPU) per remake: its jobs (stage, model, wall, VRAM peak); outside the region every pixel as it was; inside, changed; the frames
                  outside the range as opened; the stroke's frame differs from the remake only near the stroke
  sheet  (no GPU) per remake: three frames of the range — before · after, the region drawn — as one picture

    orchestrator/.venv/Scripts/python.exe engine/spikes/fb4_rig.py run|check|sheet [name]
Outputs under engine/spikes/out/<name>/ (default fb4; git-ignored)."""
from __future__ import annotations

import json
import os
import shutil
import sys
import threading
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SRC = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
OUT = ROOT / "engine" / "spikes" / "out" / (sys.argv[2] if len(sys.argv) > 2 else "fb4")
PROJ = OUT / "proj"
FID, LID, SID = "fin_3dfcdecf", "fig_7pe3mq4s", "sht_9c8ebc78"
NORA, REF = "prf_4e491085", "ast_5a39c904"
LINE, LAID_AT = "Wait. I know this street.", 3.0
SKIP = {"clips", "thumbs", "_temp"}
LINK = {".png", ".mp4", ".exr", ".wav", ".jpg", ".jpeg", ".webp", ".safetensors"}
# the head's change boxes of PO5c-4 (x0, y0, x1, y1) at 40 and 80, grown by 30 px: the region at the range's ends
HEAD = [{"frame": 40, "box": [537, 132, 185, 179]}, {"frame": 79, "box": [507, 150, 160, 148]}]
REMAKES = {
    "repair": {"preset": "repair", "frames": [10, 17], "keys": [{"frame": 10, "box": [230, 340, 140, 190]}], "words": "cobblestones and the shop front", "feather": 12},
    "face": {"preset": "face", "frames": [40, 79], "keys": HEAD, "ref_asset": REF, "feather": 16},
    "lipsync": {"preset": "lipsync", "frames": [40, 79], "keys": HEAD, "ref_asset": REF, "speaker": NORA, "mouth": "head", "feather": 16},
}
STROKE_ON = 45


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def copy_project() -> None:
    """E76's project, the pictures hard-linked (never written in place), the records copied; only this final of the finals."""
    if PROJ.exists():
        shutil.rmtree(PROJ)
    for src in SRC.rglob("*"):
        rel = src.relative_to(SRC)
        if rel.parts[0] in SKIP or (rel.parts[0] == "finals" and len(rel.parts) > 1 and rel.parts[1] != FID):
            continue
        to = PROJ / rel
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


def _session(P, sid: str) -> dict:
    return P.api("GET", f"/frames/{sid}")


def _wait_remake(P, sid: str, eid: str, timeout: float = 3600) -> dict:
    """The remake followed through the bench (GET /frames/{sid}: the orchestrator's follower finishes it); the queue paused or the edit
    failed stops the rig."""
    t0 = time.time()
    while time.time() - t0 < timeout:
        e = next(x for x in _session(P, sid)["edits"] if x["id"] == eid)
        st = e["data"].get("status")
        if st == "done":
            return e
        if st == "failed":
            raise RuntimeError(f"the remake {eid} failed: {e['data'].get('error')} — stopping (one GPU job at a time)")
        if P.api("GET", "/queue").get("paused"):
            raise RuntimeError(f"the queue is paused while {eid} runs")
        time.sleep(3)
    raise TimeoutError(eid)


def cmd_run() -> None:
    import e28_props as P
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    OUT.mkdir(parents=True, exist_ok=True)
    log("copying E76's project (pictures linked) …")
    copy_project()
    P.OUT = OUT
    made: dict = {"remakes": {}}

    def save() -> None:
        (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")

    app = P.App(PROJ)
    watch = VramWatch()
    watch.start()
    try:
        # ---- Nora's line, voiced (Kokoro, the CPU) and laid at LAID_AT on the lanes — the lip-sync's line ----
        node_id = StoryStore(Workspace(PROJ)).shot(SID).owner_node
        nd = next(n for n in P.api("GET", "/story/flow")["nodes"] if n["id"] == node_id)
        P.api("PATCH", f"/story/flow/nodes/{node_id}", {"revision": nd.get("revision"), "lines": [{"speaker": NORA, "text": LINE}]})
        voice = P.api("POST", "/story/voices", {"name": "Nora (rig)", "voice": "af_heart"})
        tts = P.api("POST", f"/story/flow/nodes/{node_id}/lines/0/voice", {"voice_id": voice["id"]})["job_ids"][0]
        j = P.wait_job(tts, timeout=900)
        if j["status"] != "done":
            raise RuntimeError(f"the line's voice {tts} {j['status']}: {j.get('error')}")
        aid = next(n for n in P.api("GET", "/story/flow")["nodes"] if n["id"] == node_id)["lines"][0]["audio_asset_id"]
        P.api("POST", f"/finals/{FID}/composition/audio", {"asset_id": aid, "layer_id": LID, "node_id": node_id, "index": 0, "t": LAID_AT})
        made["line"] = {"text": LINE, "asset_id": aid, "seconds": P.api("GET", f"/assets/{aid}").get("duration_s"), "laid_at": LAID_AT}
        log(f"line: {LINE!r} ({made['line']['seconds']} s) laid at {LAID_AT} s")
        save()

        # ---- the bench: the stack from Nora down ----
        t0 = time.time()
        s = P.api("POST", "/frames", {"final_id": FID, "layer_id": LID, "scope": "below"})
        sid = s["id"]
        j = P.wait_job(s["job_id"], timeout=1800)
        if j["status"] != "done":
            raise RuntimeError(f"the opening {s['job_id']} {j['status']}: {j.get('error')}")
        s = _session(P, sid)
        made["session"] = {"id": sid, "frames": s["frames"], "size": s["size"], "open_s": round(time.time() - t0, 1)}
        log(f"session {sid}: {s['frames']} frames {s['size']} opened in {made['session']['open_s']} s")
        made["speakers"] = P.api("GET", f"/frames/{sid}/speakers")["items"]
        save()

        # ---- the remakes, one at a time ----
        for name, body in REMAKES.items():
            t0 = time.time()
            s = P.api("POST", f"/frames/{sid}/remakes", body)
            e = s["edits"][-1]
            log(f"{name}: {e['id']} queued, job {e['data']['job_id']}")
            e = _wait_remake(P, sid, e["id"])
            made["remakes"][name] = {"edit": e["id"], "first_job": e["data"]["job_id"], "s": round(time.time() - t0, 1), "body": body}
            log(f"{name}: done in {made['remakes'][name]['s']} s")
            save()
            if name == "lipsync":
                break
            # the next one reads the frames under the paint as the list makes them: switch this one off so each is measured on the frames opened
            P.api("PATCH", f"/frames/{sid}/edits/{e['id']}", {"on": False})

        # ---- paint over the remake (the real EffectCraft), then written back ----
        P.api("PATCH", f"/frames/{sid}/edits/{made['remakes']['face']['edit']}", {"on": False})
        x, y, w, h = HEAD[0]["box"]
        s = P.api("POST", f"/frames/{sid}/strokes", {"kind": "brush", "frames": [STROKE_ON, STROKE_ON], "points": [[x + 10, y + h - 20], [x + 60, y + h - 20]],
                                                       "diameter": 10, "color": [1, 0.2, 0.2]})
        made["stroke"] = {"edit": s["edits"][-1]["id"], "frame": STROKE_ON}
        w = P.api("POST", f"/frames/{sid}/write")
        made["written"] = {"kind": w["kind"], "id": w["id"]}
        log(f"stroke on {STROKE_ON} over the lip-sync; written back as {w['kind']} {w['id']}")
    finally:
        watch.stop.set()
        made["vram"] = watch.samples
        save()
        app.close()


# ---- check -----------------------------------------------------------------------------------------------------------------------------

def _jobs() -> dict[str, dict]:
    return {j["id"]: j for j in json.loads((PROJ / "jobs" / "queue.json").read_text(encoding="utf-8"))["jobs"]}


def _ts(iso: str | None) -> float | None:
    from datetime import datetime
    return datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp() if iso else None


def _rgb(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGB"), np.int16)


def _chain(jobs: dict, into: str) -> list[dict]:
    """Every job of a remake's chain: they all write into its run folder (the edit's job_id follows the chain to its last)."""
    return sorted((j for j in jobs.values() if (j.get("recipe") or {}).get("into") == into), key=lambda j: j.get("created_at") or "")


def cmd_check() -> None:
    from loom2.frames_bench import region_box, region_mask
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    sid = made["session"]["id"]
    d = PROJ / "frames" / sid
    jobs, vram = _jobs(), made.get("vram") or []
    W, H = made["session"]["size"]
    rep: dict = {"session": made["session"], "remakes": {}}
    for name, r in made["remakes"].items():
        run = d / "runs" / r["edit"]
        a, b = r["body"]["frames"]
        chain = []
        for j in _chain(jobs, f"frames/{sid}/runs/{r['edit']}/res"):
            t0, t1 = _ts(j.get("started_at")), _ts(j.get("finished_at"))
            peak = max((v for t, v in vram if t0 and t1 and t0 <= t <= t1), default=None)
            chain.append({"id": j["id"], "stage": ((j["recipe"].get("step") or {}).get("stage")), "model": j["recipe"].get("model_id"), "wall_s": j.get("wall_s"),
                          "vram_peak_gb": round(peak, 2) if peak else None})
        outside, changed, mean_in = 0, 0, []
        for i, f in enumerate(range(a, b + 1)):
            under, now = _rgb(run / "in" / f"{i:04d}.png"), _rgb(run / "out" / f"{f:04d}.png")
            box = region_box({"keys": r["body"]["keys"]}, f)
            m = region_mask(box, W, H, 0) > 0
            outside += int((np.abs(now - under).max(axis=2)[~m] > 0).sum())
            diff = np.abs(now - under).max(axis=2)[m]
            changed += int((diff > 8).any())
            mean_in.append(float(diff.mean()))
        rep["remakes"][name] = {"jobs": chain, "total_s": r["s"], "frames": b - a + 1, "pixels_changed_outside_region": outside, "frames_changed_inside": changed,
                                "mean_change_inside": round(float(np.mean(mean_in)), 2)}
    # the frames no remake touched, as opened (the lip-sync on: 40–79 its; the stroke on 45)
    touched = set(range(40, 80))
    same = sum(int(np.array_equal(_rgb(d / "out" / f"{n:04d}.png"), _rgb(d / "in" / f"{n:04d}.png"))) for n in range(made["session"]["frames"]) if n not in touched)
    rep["untouched_frames_as_opened"] = f"{same} of {made['session']['frames'] - len(touched)}"
    # the stroke: frame 45 against the lip-sync's frame 45 — changed only near the stroke
    lip = d / "runs" / made["remakes"]["lipsync"]["edit"] / "out" / f"{STROKE_ON:04d}.png"
    diff = np.abs(_rgb(d / "out" / f"{STROKE_ON:04d}.png") - _rgb(lip)).max(axis=2) > 8
    ys, xs = np.nonzero(diff)
    rep["stroke"] = {"pixels": int(diff.sum()), "bbox": [int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())] if len(xs) else None}
    rep["written"] = made.get("written")
    (OUT / "check.json").write_text(json.dumps(rep, indent=1), encoding="utf-8")
    print(json.dumps(rep, indent=1))


def cmd_sheet() -> None:
    from loom2.frames_bench import region_box
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    d = PROJ / "frames" / made["session"]["id"]
    rows = []
    for name, r in made["remakes"].items():
        run = d / "runs" / r["edit"]
        a, b = r["body"]["frames"]
        picks = [a, (a + b) // 2, b]
        x0 = min(region_box({"keys": r["body"]["keys"]}, f)[0] for f in picks) - 40
        y0 = min(region_box({"keys": r["body"]["keys"]}, f)[1] for f in picks) - 40
        x1 = max(sum(region_box({"keys": r["body"]["keys"]}, f)[0::2]) for f in picks) + 40
        y1 = max(sum(region_box({"keys": r["body"]["keys"]}, f)[1::2]) for f in picks) + 40
        crop = (int(max(0, x0)), int(max(0, y0)), int(min(1216, x1)), int(min(704, y1)))
        tiles = []
        for f in picks:
            bx = region_box({"keys": r["body"]["keys"]}, f)
            for src in (run / "in" / f"{f - a:04d}.png", run / "out" / f"{f:04d}.png"):
                im = Image.open(src).convert("RGB")
                ImageDraw.Draw(im).rectangle([bx[0], bx[1], bx[0] + bx[2], bx[1] + bx[3]], outline=(255, 210, 0), width=2)
                im = im.crop(crop)
                k = 260 / im.height
                tiles.append(im.resize((round(im.width * k), 260)))
        row = Image.new("RGB", (sum(t.width for t in tiles) + 6 * len(tiles), 290), (20, 20, 20))
        x = 0
        dr = ImageDraw.Draw(row)
        for i, t in enumerate(tiles):
            row.paste(t, (x, 28))
            dr.text((x + 4, 6), f"{name} · frame {picks[i // 2]} · {'before' if i % 2 == 0 else 'after'}", fill=(230, 230, 230))
            x += t.width + 6
        rows.append(row)
    sheet = Image.new("RGB", (max(r.width for r in rows), sum(r.height for r in rows)), (20, 20, 20))
    y = 0
    for r in rows:
        sheet.paste(r, (0, y))
        y += r.height
    sheet.save(OUT / "fb4_sheet.jpg", quality=88)
    print(OUT / "fb4_sheet.jpg")


if __name__ == "__main__":
    {"run": cmd_run, "check": cmd_check, "sheet": cmd_sheet}[sys.argv[1]]()
