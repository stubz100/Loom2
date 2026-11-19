"""E71 (2026-11-19, PO5 / F5): the pose of a take read from its own frames — what the face pass needs on footage that has no Clay keypoints
and no pose pass. The pinned engine's core nodes: RT-DETR boxes the people in every frame, SDPose wholebody reads each box (one batch over
the clip), SDPoseDrawKeypoints renders the pose pictures Wan Animate is driven by, SDPoseFaceBBoxes the face boxes.

Takes: RS6i's bench-01 Wan Draft (832×480 × 81 @ 16, one woman turning to the camera — a medium face) and Followed's shot 2 as its Post
rendered at the Draft size (848×480, the first 161 of 241 frames @ 24; three people walking, small faces). Scored: time and VRAM; people
found per frame; for the person a face pass would follow (the largest face in the first frame, then the nearest head each frame) the share
of frames with nose, neck and eyes, the head box's side and how much its centre jumps frame to frame; a sheet with the pose drawn over the take
and the head crops. One job at a time; the first failure or fault stops the run and the engine.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e71_take_pose.py [--cases bench,followed] [--check]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(REPO / "orchestrator"))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, sheet  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault  # noqa: E402
from loom2.engine.contract import check_graph  # noqa: E402
from loom2.heads import head_boxes  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e71"
RESULTS = OUT / "results.jsonl"
SPIKES = REPO / "engine" / "spikes" / "out"
TAKES = {   # name: (file, frames used, fps)
    "bench": (SPIKES / "rs6i" / "preset_clp_8fadc121.mp4", 81, 16),
    "followed": (Path("F:/loom2-projects/_final-walk/clips/clp_76ab9623/proxy.mp4"), 161, 24),
}
SDPOSE, RTDETR = "sdpose_wholebody_fp16.safetensors", "rt_detr_v4-x-hgnet_fp16.safetensors"   # the roster's sdpose-wholebody, rtdetr-v4


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def frames_of(path: Path, n: int) -> list[Image.Image]:
    with av.open(str(path)) as c:
        out = [f.to_image().convert("RGB") for f in c.decode(video=0)]
    return out[:n]


def write_video(frames: list[Image.Image], path: Path, fps: int) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(path), "w") as c:
        s = c.add_stream("libx264", rate=fps)
        s.width, s.height, s.pix_fmt = frames[0].width, frames[0].height, "yuv420p"
        s.options = {"crf": "12"}
        for im in frames:
            for p in s.encode(av.VideoFrame.from_image(im)):
                c.mux(p)
        for p in s.encode():
            c.mux(p)
    return path


def pose_graph(video: str, n: int, prefix: str) -> tuple[dict, dict[str, str]]:
    def N(cls: str, **inp) -> dict:
        return {"class_type": cls, "inputs": inp}
    g = {
        "1": N("CheckpointLoaderSimple", ckpt_name=SDPOSE), "2": N("UNETLoader", unet_name=RTDETR, weight_dtype="default"),
        "3": N("LoadVideo", file=video), "4": N("GetVideoComponents", video=["3", 0]),
        "5": N("ImageFromBatch", image=["4", 0], batch_index=0, length=n),
        "6": N("RTDETR_detect", model=["2", 0], image=["5", 0], threshold=0.4, class_name="person", max_detections=6),
        "7": N("SDPoseKeypointExtractor", model=["1", 0], vae=["1", 2], image=["5", 0], batch_size=16, bboxes=["6", 0]),
        "8": N("PreviewAny", source=["7", 0]),
        "9": N("SDPoseDrawKeypoints", keypoints=["7", 0], draw_body=True, draw_hands=True, draw_face=True, draw_feet=False, stick_width=4, face_point_size=3,
               score_threshold=0.3, draw_head=True),
        "10": N("SaveImage", images=["9", 0], filename_prefix=prefix),
        "11": N("SDPoseFaceBBoxes", keypoints=["7", 0], scale=1.5, force_square=True),
        "12": N("PreviewAny", source=["11", 0]),
    }
    return g, {"kps": "8", "pose": "10", "faces": "12"}


def text_of(h: dict, node: str) -> str:
    o = (h.get("outputs") or {}).get(node) or {}
    t = o.get("text") or o.get("string") or []
    return t[0] if isinstance(t, list) and t else (t if isinstance(t, str) else "")


def people(kp_json: str) -> list[list[list[float]]]:
    """Per frame, the people as COCO-18 lists of [x, y, score] (OpenPose's pose_keypoints_2d)."""
    data = json.loads(kp_json) if kp_json else []
    frames = data if isinstance(data, list) else [data]
    out = []
    for fr in frames:
        ppl = []
        for p in (fr.get("people") or []):
            k = p.get("pose_keypoints_2d") or []
            ppl.append([k[i:i + 3] for i in range(0, min(len(k), 54), 3)])
        cw, ch = fr.get("canvas_width"), fr.get("canvas_height")
        if cw and ch and ppl and all(0 <= q[0] <= 1.5 and 0 <= q[1] <= 1.5 for p in ppl for q in p if q[2] > 0):   # normalised → pixels
            ppl = [[[q[0] * cw, q[1] * ch, q[2]] for q in p] for p in ppl]
        out.append(ppl)
    return out


def track(ppl: list[list[list[list[float]]]]) -> list[list[list[float]] | None]:
    """The person a face pass would follow: the one with the widest head span in the first frame they are seen, then each frame the person
    whose head points sit nearest the last seen head."""
    def head(p):
        pts = [q for j, q in enumerate(p) if j in (0, 14, 15, 16, 17) and q[2] > 0.3]
        return (np.mean([q[0] for q in pts]), np.mean([q[1] for q in pts]), (max(q[0] for q in pts) - min(q[0] for q in pts)) if len(pts) > 1 else 0) if pts else None
    cur, out = None, []
    for fr in ppl:
        heads = [(p, head(p)) for p in fr]
        heads = [(p, h) for p, h in heads if h]
        if not heads:
            out.append(None); continue
        if cur is None:
            p, h = max(heads, key=lambda x: x[1][2])
        else:
            p, h = min(heads, key=lambda x: np.hypot(x[1][0] - cur[0], x[1][1] - cur[1]))
        cur = h
        out.append(p)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="bench,followed")
    ap.add_argument("--check", action="store_true", help="contract-check the graph against the pinned engine's capture and stop")
    a = ap.parse_args()
    cases = [c for c in a.cases.split(",") if c]
    oi = json.loads((SPIKES / "object_info_v0.39.0.json").read_text(encoding="utf-8"))
    oi = oi.get("object_info", oi)
    g, _ = pose_graph("x.mp4", 81, "e71/x")
    probs = [p for p in check_graph(oi, g) if "not in enum" not in p]
    print("contract:", probs or "ok")
    if a.check or probs:
        return 1 if probs else 0
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list[tuple[str, list[Image.Image]]] = []
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)
        for c in cases:
            path, n, fps = TAKES[c]
            src = frames_of(path, n)
            vid = write_video(src, OUT / "inputs" / f"{c}.mp4", fps)
            name = e.upload(vid)
            g, nodes = pose_graph(name, len(src), f"e71/{c}")
            log(f"== {c} ({path.name}, {len(src)} f {src[0].size})")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=1800)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {c}: {type(ex).__name__}: {str(ex)[:500]} — stopping"); write({"case": "abort", "name": c, "error": str(ex)[:500]})
                raise GpuFault(c) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                log(f"  FAILED {c}: {full[-800:]} — stopping"); write({"case": "abort", "name": c, "error": full[-800:], "gpu_fault": any(m in full for m in GPU_FAULT)})
                raise GpuFault(c)
            kp_txt = text_of(h, nodes["kps"])
            (OUT / f"{c}_keypoints.json").write_text(kp_txt or "", encoding="utf-8")
            (OUT / f"{c}_faces.json").write_text(text_of(h, nodes["faces"]) or "", encoding="utf-8")
            pose = [Image.open(p).convert("RGB") for p in download_frames(e, h, nodes["pose"], OUT / c)]
            ppl = people(kp_txt)
            counts = [len(p) for p in ppl]
            tr = track(ppl)
            seen = [p for p in tr if p]
            share = lambda js: round(sum(1 for p in seen if all(p[j][2] > 0.3 for j in js)) / max(1, len(tr)), 3)   # noqa: E731
            W, H = src[0].size
            kps18, last = [], None
            for p in tr:                                                 # a frame the person is not found in keeps the last seen pose
                last = p or last
                kps18.append(last or [[0.0, 0.0, 0.0]] * 18)
            boxes = head_boxes(kps18, len(tr), W, H) if seen else []
            jumps = [float(np.hypot(b[0] + b[2] / 2 - a_[0] - a_[2] / 2, b[1] + b[2] / 2 - a_[1] - a_[2] / 2)) for a_, b in zip(boxes, boxes[1:])]
            row = {"case": c, "take": path.name, "frames": len(src), "size": [W, H], "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb(),
                   "people_per_frame": {"min": min(counts) if counts else 0, "median": float(np.median(counts)) if counts else 0, "max": max(counts) if counts else 0},
                   "tracked_frames": len(seen), "nose_neck": share((0, 1)), "eyes": share((14, 15)),
                   "head_side_px": {"median": float(np.median([b[2] for b in boxes])) if boxes else 0, "min": min(b[2] for b in boxes) if boxes else 0},
                   "head_jump_px": {"median": round(float(np.median(jumps)), 1) if jumps else 0, "max": round(float(max(jumps)), 1) if jumps else 0},
                   "pose_frames": len(pose)}
            write(row); log(f"  {c}: {row}")
            pick = np.linspace(0, len(src) - 1, 5).astype(int)
            over = []
            for i in pick:
                im = src[i].copy()
                if i < len(pose):
                    im = Image.blend(im, pose[i].resize(im.size), 0.45)
                if boxes:
                    x0, y0, s = boxes[i]
                    ImageDraw.Draw(im).rectangle((x0, y0, x0 + s, y0 + s), outline=(255, 220, 0), width=3)
                over.append(im)
            rows.append((f"{c} — pose over the take · {row['exec_s']} s · {row['vram_peak_gb']} GB · people {row['people_per_frame']} · nose+neck {row['nose_neck']} · head {row['head_side_px']}", over))
            if boxes:
                rows.append((f"{c} — the followed head (crop as the face pass takes it)", [src[i].crop((boxes[i][0], boxes[i][1], boxes[i][0] + boxes[i][2], boxes[i][1] + boxes[i][2])).resize((256, 256)) for i in pick]))
        sheet(rows, OUT / "sheet.jpg", n=5)
        log(f"sheet → {OUT / 'sheet.jpg'}")
    except GpuFault:
        if rows:
            sheet(rows, OUT / "sheet.jpg", n=5)
        return 3
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    return 0


if __name__ == "__main__":
    sys.exit(main())
