"""PO5c-3 (D218, proto02 08 §7.13): the rig — Lip-sync over everything below on the card, one GPU job at a time, on a copy of E76's project
(Followed, shot 2: fin_3dfcdecf, 161 frames at 16, the Post 1216×704; Nora picked where Face picked her, her hero picture).

A line for Nora is written on the shot's own node, voiced by Kokoro (the CPU, through the queue) and laid on the composition's lanes. Then:

  column  PO5c-1: Post's route (`POST /finals/{fid}/layers/{lid}/pass`, Lip-sync, scope below, the talking head) — the line as laid
          (at LAID_AT s); the read, a talking head per line window (S2V), the head batches (Wan Animate), the paste; a processing layer;
  node    PO5c-2: A pass over frames (Lip-sync) in the shot's Post graph, over the same stack below rendered once — the line at Clay's place
          (the shot's start).

  run    (GPU)    the copy, the line voiced and laid, the stack below rendered, column then node; the first failure stops; VRAM sampled from
                  the engine every 2 s
  check  (no GPU) per run: the jobs (stage, model, wall, VRAM peak), every changed pixel inside one head-sized square (the levels outside),
                  the mouth's motion in and out of the line's window
  sheet  (no GPU) head crops before / in / after the window — the stack below · column · node; a close-up video of each with the line's sound

    orchestrator/.venv/Scripts/python.exe engine/spikes/po5c_rig.py run|check|sheet [name]
Outputs under engine/spikes/out/<name>/ (default po5c; git-ignored). 2026-12-08: po5c before D220, po5c2 after."""
from __future__ import annotations

import json
import os
import shutil
import sys
import threading
import time
import urllib.request
import wave
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SRC = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
OUT = ROOT / "engine" / "spikes" / "out" / (sys.argv[2] if len(sys.argv) > 2 else "po5c")   # a run's own folder (D220's re-run: po5c2)
PROJ = OUT / "proj"
FID, LID, SID, VID = "fin_3dfcdecf", "fig_7pe3mq4s", "sht_9c8ebc78", "v2"
NORA, PICK, REF = "prf_4e491085", [650.0, 224.0, 0], "ast_5a39c904"
GID = "grf_po5c"
ONLY = os.environ.get("PO5C_ONLY")                                # "column" or "node": that run alone (D220's repeat)
SEED = int(os.environ.get("PO5C_SEED", "0"))
LINE = "Wait. I know this street."
LAID_AT = 3.0                                                     # seconds into the shot, on the lanes (the column step)
SKIP = {"clips", "thumbs", "_temp"}
LINK = {".png", ".mp4", ".exr", ".wav", ".jpg", ".jpeg", ".webp", ".safetensors"}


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
    """The engine's VRAM in use, sampled every 2 s (`/system_stats`), kept with the time — a job's peak is the most in its own span."""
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


def render_below(state: Path) -> list[str]:
    """The stack from Nora down, as pipeline.render_below renders it — the frames the column step reads, and the node's input."""
    import subprocess
    from loom2.compositions import CompositionStore
    from loom2.config import AppState
    from loom2.effectcraft import render_argv
    from loom2.workspace import Workspace
    cs = CompositionStore(Workspace(PROJ))
    f = cs.finals.get(FID)
    c = cs.get(f)
    point = next(cl for cl in c.layers if cl.id == LID)
    d = PROJ / "graphs" / GID / "below" / "in"
    shutil.rmtree(d, ignore_errors=True)
    d.mkdir(parents=True)
    tmp = cs.folder(FID) / "comp.below.po5c.ecproj"
    below, sig = cs.below_copy(f, point.layer, tmp)
    st = AppState(state).settings
    argv = render_argv(st.effectcraft, tmp, c.comp, d / "f_[####].png")
    env = {**os.environ, "RAYON_NUM_THREADS": str(st.effectcraft.threads), "WGPU_BACKEND": "vulkan"}
    try:
        rc = subprocess.run(argv, env=env, capture_output=True, text=True, timeout=1800)
    finally:
        tmp.unlink(missing_ok=True)
    if rc.returncode != 0:
        raise SystemExit(f"the render of the stack below failed: {rc.stdout[-400:]} {rc.stderr[-400:]}")
    files = sorted(d.glob("*.png"))
    log(f"below: {len(files)} frames of the stack from Nora down (engine layers {below}, signature {sig})")
    return [p.relative_to(PROJ).as_posix() for p in files]


def cmd_run() -> None:
    import e28_props as P
    from k0_graph import HttpBackend
    from pydantic import BaseModel
    from loom2.nodegraph import KINDS, Ctx, Graph, NodeKind, Value, run, save_graph
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    OUT.mkdir(parents=True, exist_ok=True)
    log("copying E76's project (pictures linked) …")
    copy_project()
    P.OUT = OUT
    made: dict = {}

    def save() -> None:
        (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")

    class Backend(HttpBackend):
        def wait_job(self, jid: str) -> dict:
            j = self.P.wait_job(jid, timeout=3600)
            if j["status"] != "done":
                raise RuntimeError(f"{jid} {j['status']}: {j.get('error')}")
            return j

        def asset_record(self, aid: str) -> dict:
            return self.P.api("GET", f"/assets/{aid}")

        def asset_path(self, aid: str) -> Path:
            return PROJ / self.P.api("GET", f"/assets/{aid}")["path"]

    class _None(BaseModel):
        pass
    below_paths: list[str] = []
    KINDS["po5c_below"] = NodeKind("po5c_below", "The stack below (the rig's)", {}, {"out": "frames"}, _None,
                                   make=lambda ctx, p, ins, here: ({"out": Value(type="frames", paths=list(below_paths), meta={"rate": 16, "size": [1216, 704]})}, {}))

    def chain(jid: str) -> list[str]:
        ids = [jid]
        while True:
            j = P.wait_job(ids[-1], timeout=3600)
            if j["status"] != "done":
                raise RuntimeError(f"{ids[-1]} {j['status']}: {j.get('error')} — stopping (one GPU job at a time)")
            nxt = (j.get("result") or {}).get("next_job_id")
            if not nxt:
                return ids
            ids.append(nxt)

    app = P.App(PROJ)
    watch = VramWatch()
    watch.start()
    try:
        # ---- Nora's line on the shot's own node, voiced by Kokoro (the CPU, through the queue), laid on the lanes ----
        node_id = StoryStore(Workspace(PROJ)).shot(SID).owner_node
        nd = next(n for n in P.api("GET", "/story/flow")["nodes"] if n["id"] == node_id)
        P.api("PATCH", f"/story/flow/nodes/{node_id}", {"revision": nd.get("revision"), "lines": [{"speaker": NORA, "text": LINE}]})
        voice = P.api("POST", "/story/voices", {"name": "Nora (rig)", "voice": "af_heart"})
        t0 = time.time()
        tts = P.api("POST", f"/story/flow/nodes/{node_id}/lines/0/voice", {"voice_id": voice["id"]})["job_ids"][0]
        j = P.wait_job(tts, timeout=900)
        if j["status"] != "done":
            raise RuntimeError(f"the line's voice {tts} {j['status']}: {j.get('error')}")
        line = next(n for n in P.api("GET", "/story/flow")["nodes"] if n["id"] == node_id)["lines"][0]
        aid = line["audio_asset_id"]
        secs = P.api("GET", f"/assets/{aid}").get("duration_s")
        made["line"] = {"text": LINE, "asset_id": aid, "seconds": secs, "voice_s": round(time.time() - t0, 1), "laid_at": LAID_AT}
        P.api("POST", f"/finals/{FID}/composition/audio", {"asset_id": aid, "layer_id": LID, "node_id": node_id, "index": 0, "t": LAID_AT})
        log(f"line: {LINE!r} voiced in {made['line']['voice_s']} s ({secs} s of speech), laid at {LAID_AT} s")
        save()
        below_paths[:] = render_below(app.tmp / "state")
        made["below"] = below_paths
        save()

        # ---- column: Post's route, the line as laid ----
        t0 = time.time()
        if ONLY == "node":
            raise SystemExit(0)
        first = P.api("POST", f"/finals/{FID}/layers/{LID}/pass", {"preset": "lipsync", "scope": "below", "mouth": "head", "pick": PICK, "ref_asset": REF, "seed": SEED})["job_id"]
        ids = chain(first)
        f = json.loads((PROJ / "finals" / FID / "final.json").read_text(encoding="utf-8"))
        rec = next(p for p in f["processing"] if p["job_id"] == ids[-1])
        made["column"] = {"jobs": ids, "pid": rec["id"], "speaker": rec.get("speaker"), "s": round(time.time() - t0, 1)}
        log(f"column: {ids} → {rec['id']} in {made['column']['s']} s")
        save()

        if ONLY == "column":
            return
        # ---- node: the shot's Post graph, the line at Clay's place ----
        g = Graph.model_validate({"id": GID, "name": "PO5c rig", "nodes": [
            {"id": "below", "kind": "po5c_below"},
            {"id": "lips", "kind": "video_pass", "props": {"preset": "lipsync", "pick": PICK, "ref_asset": REF, "speaker": "Nora", "mouth": "head", "seed": SEED},
             "inputs": {"frames": {"node": "below", "out": "out"}}}]})
        save_graph(PROJ, g)
        StoryStore(Workspace(PROJ)).set_shot_post(SID, VID, GID)
        t0 = time.time()
        rep = run(g, Ctx(root=PROJ, backend=Backend(P), variant="full"), log=log)
        r = next(x for x in rep if x["node"] == "lips")
        if r["state"] != "made":
            raise RuntimeError(f"the node: {r}")
        made["node"] = {"jobs": r["job_ids"], "paths": g.node("lips").takes[-1].outputs["out"].paths, "s": round(time.time() - t0, 1)}
        log(f"node: {r['job_ids']} in {made['node']['s']} s")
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


def _frames(made: dict, way: str) -> list[Path]:
    if way == "below":
        return [PROJ / p for p in made["below"]]
    if way == "column":
        return sorted((PROJ / "finals" / FID / "processing" / made["column"]["pid"] / "frames").glob("*.png"))
    return [PROJ / p for p in made["node"]["paths"]]


def _window(made: dict, way: str, n: int, rate: int = 16) -> tuple[int, int]:
    t0 = LAID_AT if way == "column" else 0.0
    secs = float(made["line"]["seconds"] or 0)
    return max(0, int(round(t0 * rate))), min(n, int(round((t0 + secs) * rate)))


def _changed(a: Path, b: Path) -> tuple[np.ndarray, int]:
    x = np.asarray(Image.open(a).convert("RGB"), np.int16)
    y = np.asarray(Image.open(b).convert("RGB"), np.int16)
    d = np.abs(x - y).max(axis=2)
    return d, int(d.max())


def _bbox(d: np.ndarray, thr: int = 0) -> tuple[int, int, int, int] | None:
    ys, xs = np.nonzero(d > thr)
    if not len(xs):
        return None
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def cmd_check() -> None:
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    q = _jobs()
    vram = made.get("vram") or []
    out: dict = {"line": made["line"]}
    below = _frames(made, "below")
    for way in ("column", "node"):
        if way not in made:
            continue
        jobs = []
        for jid in made[way]["jobs"]:
            j = q[jid]
            a, b = _ts(j.get("started_at")), _ts(j.get("finished_at"))
            peak = max((v for t, v in vram if a and b and a - 1 <= t <= b + 1), default=None)
            jobs.append({"id": jid, "stage": j["recipe"]["step"]["stage"], "k": j["recipe"]["step"]["k"], "model": j["recipe"]["model_id"], "wall_s": j.get("wall_s"),
                         "vram_peak_gb": round(peak, 2) if peak else None})
        frames = _frames(made, way)
        sides, outside, boxes = [], 0, []
        for a, b in zip(below, frames):
            d, _ = _changed(a, b)
            bb = _bbox(d)
            boxes.append(bb)
            if bb:
                w, h = bb[2] - bb[0], bb[3] - bb[1]
                sides.append(max(w, h))
                cx, cy, s = (bb[0] + bb[2]) // 2, (bb[1] + bb[3]) // 2, max(w, h)
                m = np.ones_like(d, bool)
                m[max(0, cy - s):cy + s, max(0, cx - s):cx + s] = False                 # a square twice the change's side round its centre
                outside = max(outside, int(d[m].max()) if m.any() else 0)
        w0, w1 = _window(made, way, len(frames))

        def motion(paths: list[Path]) -> list[float]:
            vals = []
            for i in range(1, len(paths)):
                bb = boxes[i] or boxes[i - 1]
                if not bb:
                    vals.append(0.0)
                    continue
                x0, y0, x1, y1 = bb
                mouth = (x0, y0 + (y1 - y0) // 2, x1, y1)                                 # the lower half of the head's change
                p = np.asarray(Image.open(paths[i]).convert("L").crop(mouth).resize((48, 32)), np.float32)
                r = np.asarray(Image.open(paths[i - 1]).convert("L").crop(mouth).resize((48, 32)), np.float32)
                vals.append(float(np.abs(p - r).mean()))
            return vals
        mv, mb = motion(frames), motion(below)
        inside = [i - 1 for i in range(1, len(frames)) if w0 <= i < w1]
        rest = [i - 1 for i in range(1, len(frames)) if not (w0 <= i < w1)]
        avg = lambda xs, idx: round(float(np.mean([xs[i] for i in idx])), 3) if idx else None   # noqa: E731
        out[way] = {"jobs": jobs, "total_s": made[way]["s"], "frames": len(frames), "changed_frames": sum(1 for x in boxes if x),
                    "change_side_px": [min(sides), max(sides)] if sides else None, "levels_outside_head": outside, "window": [w0, w1],
                    "mouth_motion": {"result_in": avg(mv, inside), "result_out": avg(mv, rest), "below_in": avg(mb, inside), "below_out": avg(mb, rest)},
                    "boxes": boxes}
        log(f"{way}: {json.dumps({k: v for k, v in out[way].items() if k != 'boxes'})}")
    (OUT / "check.json").write_text(json.dumps(out, indent=1), encoding="utf-8")


# ---- sheet -----------------------------------------------------------------------------------------------------------------------------

def _crop(p: Path, bb: tuple[int, int, int, int], size: int = 200) -> Image.Image:
    x0, y0, x1, y1 = bb
    s = int(max(x1 - x0, y1 - y0) * 1.5)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    with Image.open(p) as im:
        return im.convert("RGB").crop((cx - s // 2, cy - s // 2, cx + s // 2, cy + s // 2)).resize((size, size), Image.LANCZOS)


def _wav(path: Path) -> tuple[np.ndarray, int]:
    with wave.open(str(path), "rb") as w:
        sr, n, ch, sw = w.getframerate(), w.getnframes(), w.getnchannels(), w.getsampwidth()
        raw = w.readframes(n)
    a = np.frombuffer(raw, dtype={2: np.int16, 4: np.int32}[sw]).astype(np.float32)
    a = a.reshape(-1, ch).mean(axis=1) / (32768.0 if sw == 2 else 2**31)
    return a, sr


def _video(frames: list[Image.Image], out: Path, rate: int, audio: np.ndarray | None, sr: int, at: float) -> None:
    import av
    with av.open(str(out), "w", format="mp4") as c:
        v = c.add_stream("libx264", rate=rate)
        v.width, v.height, v.pix_fmt = frames[0].width, frames[0].height, "yuv420p"
        v.options = {"crf": "16"}
        a = c.add_stream("aac", rate=48000) if audio is not None else None
        for i, im in enumerate(frames):
            vf = av.VideoFrame.from_ndarray(np.asarray(im), format="rgb24")
            vf.pts = i
            for pkt in v.encode(vf):
                c.mux(pkt)
        for pkt in v.encode():
            c.mux(pkt)
        if a is not None:
            total = int(len(frames) / rate * 48000)
            track = np.zeros(total, np.float32)
            src = np.interp(np.arange(0, len(audio) * 48000 // sr) * sr / 48000, np.arange(len(audio)), audio).astype(np.float32)
            s0 = int(at * 48000)
            track[s0:s0 + len(src)] = src[: max(0, total - s0)]
            pcm = (np.clip(track, -1, 1) * 32767).astype(np.int16)
            for k in range(0, total, 1024):
                af = av.AudioFrame.from_ndarray(pcm[None, k:k + 1024], format="s16", layout="mono")
                af.sample_rate, af.pts = 48000, k
                for pkt in a.encode(af):
                    c.mux(pkt)
            for pkt in a.encode():
                c.mux(pkt)


def cmd_sheet() -> None:
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    chk = json.loads((OUT / "check.json").read_text(encoding="utf-8"))
    below = _frames(made, "below")
    rows = []
    for way in ("column", "node"):
        if way not in chk:
            continue
        frames, boxes = _frames(made, way), chk[way]["boxes"]
        w0, w1 = chk[way]["window"]
        pick = [max(0, w0 - 8), w0 + (w1 - w0) // 4, w0 + (w1 - w0) // 2, w0 + 3 * (w1 - w0) // 4, min(len(frames) - 1, w1 + 8)]
        for label, paths in ((f"the stack below · {way}'s frames", below), (f"{way} · Lip-sync", frames)):
            row = []
            for i in pick:
                bb = boxes[i] or next(b for b in boxes if b)
                im = _crop(paths[i], tuple(bb))
                ImageDraw.Draw(im).text((6, 4), f"f{i}{' · line' if w0 <= i < w1 else ''}", fill=(255, 255, 0))
                row.append(im)
            rows.append((label, row))
        # the close-up video with the line's sound
        aud, sr = _wav(_asset_file(made["line"]["asset_id"]))
        bb0 = next(b for b in boxes if b)
        crops = [_crop(p, tuple(boxes[i] or bb0), 384) for i, p in enumerate(frames)]
        _video(crops, OUT / f"po5c_{way}_nora_closeup.mp4", 16, aud, sr, LAID_AT if way == "column" else 0.0)
    W = 200 * 5 + 6 * 4
    sheet = Image.new("RGB", (W, len(rows) * 226 + 10), (20, 20, 20))
    d = ImageDraw.Draw(sheet)
    for r, (label, row) in enumerate(rows):
        y = 10 + r * 226
        d.text((4, y), label, fill=(230, 230, 230))
        for k, im in enumerate(row):
            sheet.paste(im, (k * 206, y + 18))
    sheet.save(OUT / "sheet.jpg", quality=88)
    log(f"sheet: {OUT / 'sheet.jpg'}; videos po5c_column_nora_closeup.mp4, po5c_node_nora_closeup.mp4")


def _asset_file(aid: str) -> Path:
    """The line's audio under assets/ (its manifest beside it is the .json)."""
    return next(p for p in (PROJ / "assets").rglob(f"{aid}.*") if p.suffix.lower() != ".json")


if __name__ == "__main__":
    {"run": cmd_run, "check": cmd_check, "sheet": cmd_sheet}[sys.argv[1]]()
