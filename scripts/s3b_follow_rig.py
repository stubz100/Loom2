"""S3b (D315, .docs/proto05/21-from-the-clay-to-a-clip.md §6, the marks written before the first run): the clips that follow a clay, through loom2 itself, on the
two shots of T5 (two people in both; in *still* the camera stands, in *above* it rises from behind her until it looks down on both). Works on the rigs' copy
of the project (engine/spikes/out/w5), never on one of the author's.

    python scripts/s3b_follow_rig.py draw       what the clips follow, drawn by the form in a hidden browser on the processor, and where everybody's joints are
                                               (RIG_DRAW=depth_wan: only that one; a shot keeps one drawing of its depth, Wan's or LTX's)
    … make [names]     the clips on the card, one job at a time; their images are kept beside the numbers
    … score [names]    the joints of the clips read by SDPose on the engine alone, counted as in trial (c) (18-the-movement-trials.md)
    … sheet            per shot: what was followed and the clips, over their time
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import time

import t2_consistency_rig as t2
import w7_shot_rig as w7

OUT = w7.SPIKES / "s3b" / "rig"
DONE = OUT / "clips.json"
FUN, ANIMATE, LTX25 = "wan22-fun-control-high-fp8", "wan22-animate-fp8", "ltx25-distilled-bf16"
# one model after the other, so that each is read from the disk once; the last one is asked for by name
CLIPS = {f"{s}_{tag}": {"shot": s, "follows": f, "model": m, "preset": p} for tag, f, m, p in (
    ("fun_pose", "pose", FUN, "draft"), ("fun_depth", "depth", FUN, "draft"), ("animate_pose", "pose", ANIMATE, "draft"), ("ltx25_depth", "depth", LTX25, "draft"),
    ("fun_quality", "pose", FUN, "quality")) for s in ("still", "above")}
WORDS = {"still": (w7.WHOLE, w7.BETWEEN), "above": (w7.ABOVE, w7.RISES)}


def kept() -> dict:
    return json.loads(DONE.read_text(encoding="utf-8")) if DONE.exists() else {}


def make(which: list[str]) -> int:
    from cr_acceptance import VramSampler
    api, vram, done = t2.api, VramSampler(), kept()
    shots = {("above" if s["name"] == "Above" else "still"): s for s in api("GET", "/board/shots")["shots"] if s["scene"]}
    along = api("GET", "/capabilities")["i2v"]["along"]
    for key, c in CLIPS.items():
        if key in done or (key not in which if which else c["preset"] != "draft"):
            continue
        s = shots[c["shot"]]; whole, gaps = WORDS[c["shot"]]; cap = along[c["model"]]; w, h = cap["geometry"]["tiers"]["draft"][:2]
        g = api("GET", f"/graphs/{s['graph']}"); n = next(x for x in g["nodes"] if x["kind"] == "clip_from_depth"); moves = next(x for x in g["nodes"] if x["kind"] == "scene_sequence")
        moves["props"] = {**moves["props"], "sequence": c["follows"]}
        n["props"] = {"prompt": whole, "gap_words": gaps, "hold": "first", "model_id": c["model"], "preset": c["preset"], "width": w, "height": h}
        api("PUT", f"/graphs/{g['id']}", {"graph": g, "base": g["revision"]})
        p = next(x for x in api("GET", f"/graphs/{g['id']}/plan")["nodes"] if x["id"] == n["id"])
        if ((p.get("runs") or {}).get("drawn") or {}).get("owed"):
            raise SystemExit(f"{key}: what it follows has to be drawn first: {p['runs']['drawn']}")
        print(time.strftime("%H:%M:%S"), key, p.get("state"), p.get("runs"), p.get("notes"), p.get("why"), flush=True)
        jobs, was = {j["id"] for j in api("GET", "/jobs")["items"]}, len(n.get("takes") or [])
        vram.mark()
        api("POST", f"/board/shots/{s['id']}/ways/{n['id']}/make", {"seed": w7.SEED})
        new: list = []
        for _ in range(600):
            new = [j for j in api("GET", "/jobs")["items"] if j["id"] not in jobs]
            if new:
                break
            time.sleep(0.5)
        if not new:
            raise SystemExit(f"{key}: no job came")
        j = t2.wait(new[0]["id"])
        takes: list = []
        for _ in range(240):
            takes = next(x for x in api("GET", f"/graphs/{s['graph']}")["nodes"] if x["id"] == n["id"])["takes"]
            if len(takes) > was:
                break
            time.sleep(0.5)
        clip = api("GET", f"/clips/{takes[-1]['outputs']['out']['clip_id']}"); d = OUT / key; d.mkdir(parents=True, exist_ok=True)
        for i in range(clip["frames"]):
            (d / f"{i:04d}.png").write_bytes(api("GET", f"/clips/{clip['id']}/frames/{i}.png", raw=True))
        (OUT / f"{key}.mp4").write_bytes(api("GET", f"/clips/{clip['id']}/proxy.mp4", raw=True))
        drawn = (p.get("runs") or {}).get("drawn") or {}
        if drawn.get("asset"):
            (OUT / f"{c['shot']}_{c['follows']}_{w}.mp4").write_bytes(api("GET", f"/assets/{drawn['asset']}/file", raw=True))
        done[key] = {**c, "clip": clip["id"], "wall_s": j.get("wall_s"), "vram_gb": round(vram.window(), 1), "frames": clip["frames"], "fps": clip["fps"], "size": [clip["w"], clip["h"]], "drawn": drawn.get("asset")}
        DONE.write_text(json.dumps(done, indent=1), encoding="utf-8")
        print("  ", done[key]["wall_s"], "s,", done[key]["vram_gb"], "GB,", clip["frames"], "images", flush=True)
    return 0


def score(which: list[str]) -> int:
    sys.path.insert(0, str(t2.ROOT / "engine" / "spikes"))
    import numpy as np
    import s0c_openpose as s0
    done = kept(); todo = [k for k in done if (k in which if which else "joints" not in done[k])]
    e, p, log = s0.engine()
    try:
        for k in todo:
            c = done[k]; t = json.loads((OUT / f"points_{c['shot']}_{'ltx' if c['fps'] == 24 else 'wan'}.json").read_text(encoding="utf-8"))
            n = len(t["who"]); hit, of, low, found = [0] * n, [0] * n, [1.0] * n, []
            for i, figs in t["all"].items():
                pic = OUT / k / f"{int(i):04d}.png"
                if not pic.exists():
                    continue
                people = s0.sdpose(e, pic); found.append(sum(sum(v >= 0.3 for v in q["pose_keypoints_2d"][2::3]) >= 6 for q in people))
                xy = [[[a[0], a[1]] for a in f] for f in figs]; seen = [[1 if a[2] > 0 and 0 <= a[0] < t["w"] and 0 <= a[1] < t["h"] else 0 for a in f] for f in figs]
                for w, r in enumerate(s0.near(xy, seen, people)):
                    hit[w] += r["hit"]; of[w] += r["of"]; low[w] = min(low[w], r["hit"] / r["of"]) if r["of"] else low[w]
            c["joints"] = dict(zip(t["who"], [round(a / b, 3) if b else None for a, b in zip(hit, of)])); c["worst"] = [round(float(np.float64(x)), 2) for x in low]; c["found"] = found
            DONE.write_text(json.dumps(done, indent=1), encoding="utf-8")
            print(f"{k:20} {c['wall_s']} s  {c['vram_gb']} GB  joints {c['joints']} worst {c['worst']} found {found}", flush=True)
    finally:
        p.terminate(); p.wait(30)
    return 0


def sheet() -> int:
    import av
    import numpy as np
    from PIL import Image, ImageDraw
    done = kept(); W, H, N = 346, 200, 7
    for s in ("still", "above"):
        rows: list[tuple[str, list]] = []
        for k, c in done.items():
            if c["shot"] != s:
                continue
            path = OUT / f"{s}_{c['follows']}_{c['size'][0]}.mp4"; tag = f"{s}: {c['follows']}, {c['size'][0]}"
            if path.exists() and not any(t == tag for t, _ in rows):
                with av.open(str(path)) as f:
                    rows.append((tag, [x.to_image() for x in f.decode(video=0)]))
            rows.append((f"{k} · {c['wall_s']} s · {c['vram_gb']} GB · joints {c.get('joints')}, worst {c.get('worst')}", sorted((OUT / k).glob("*.png"))))
        S = Image.new("RGB", (N * (W + 6) + 6, len(rows) * (H + 20) + 6), "#1c1c1c"); d = ImageDraw.Draw(S)
        for r, (tag, ims) in enumerate(rows):
            y = 4 + r * (H + 20); d.text((8, y), tag, fill="#ffb347" if tag.startswith(f"{s}:") else "#eee")
            for c_, i in enumerate(np.linspace(0, len(ims) - 1, N).round().astype(int)):
                im = ims[i] if isinstance(ims[i], Image.Image) else Image.open(ims[i])
                S.paste(im.convert("RGB").resize((W, H)), (6 + c_ * (W + 6), y + 14))
        S.save(OUT / f"sheet_{s}.jpg", quality=88); print(OUT / f"sheet_{s}.jpg")
    return 0


def main() -> int:
    from m1_acceptance import port_busy
    what, which = sys.argv[1], sys.argv[2:]
    if what == "sheet":
        return sheet()
    if any(port_busy(p) for p in (8188, t2.PORT, 1420)):
        raise SystemExit("a port is busy — is loom2 open?")
    OUT.mkdir(parents=True, exist_ok=True)
    if what == "score":
        return score(which)
    copy = w7.SPIKES / "w5"
    with (OUT / f"server_{what}.log").open("a", encoding="utf-8") as log:
        server = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(t2.PORT), "--state", str(copy / "state_dir"), "--project", str(copy / "proj")],
                                  cwd=str(t2.ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": t2.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=log)
        try:
            for _ in range(120):
                if port_busy(t2.PORT):
                    break
                time.sleep(0.25)
            if what == "make":
                return make(which)
            env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1"}
            return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.s3b", "-g", f"s3b {what}"],
                                  cwd=str(t2.ROOT / "frontend"), env=env, timeout=1300).returncode
        finally:
            server.terminate()
            server.wait(20)


if __name__ == "__main__":
    sys.exit(main())
