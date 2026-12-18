"""E90 (2026-12-18, proto04_keys 07, the author: "run spike E90"): does a multishot pass carry the previous pass's look when it starts with a
lead of the previous pass's last frames (pinned at frame 0, as an extension's lead-in, D88 XE), then cuts to its own first shot?

D253's rig made shots A + B in one pass (the scratch copy, its pass clip); shot C went alone into a second pass and its look (the hair) came
from its own keys, not from A and B. Two LTX-2.5 passes of shot C through the product's graph (`build_i2v`, the spec allowed a lead in this
process only), one engine session, the same seed:

  none   as the plan makes it: C alone, its first key the start, its other keys at 0.6 (121 frames)
  lead   the last 9 frames of the A + B pass pinned at frame 0 (and its last frame the start), the cut to C at frame 9 (C's first key held at 1),
         C's other keys at 0.6 after it (129 frames); the lead trimmed off at the real cut

Scored: FaceSim (the face of the A + B pass's B piece, its largest, against C's frames), the cut, time and VRAM; a sheet. One job at a time;
the first fault stops the run and the engine.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e90_pass_lead.py
"""
from __future__ import annotations

import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault  # noqa: E402
from loom2.engine.graphs import build_i2v  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.multishot import real_cuts  # noqa: E402
from loom2.recipes import I2V, Beat, ExtendFrom  # noqa: E402
from loom2.roster import Roster  # noqa: E402
from loom2.tools import facesim  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "engine" / "spikes" / "out" / "e90"
PROJ = Path("C:/Users/stubz/AppData/Local/Temp/claude/s/984971126484/scratchpad/rigui/proj")
CLIPS, ASSETS = PROJ / "clips", PROJ / "assets" / "2026-12"
B_PIECE = "clp_cd064875"                                  # D253's rig (09:29): shot B's piece of the A + B pass
C_KEYS = ["ast_5f9d541c", "ast_6cde938f", "ast_36006a51"]   # E87's one-seed drawings of shot C at 0 / 56 / 112
MODELS = Path("F:/loom2-models")
SEED, LEAD, W, H, FPS = 20261217, 9, 1024, 576, 24
LOOK = "2 shots. char01, a young woman with a sneaky look, wearing a hooded raincoat, piercing eyes."
WORDS = {"none": "1 shot. char01, a young woman with a sneaky look, wearing a hooded raincoat, piercing eyes. Shot 1, close shot, from the front: "
                 "E85 C · close, she looks and points.",
         "lead": f"{LOOK} Shot 1, full shot, three-quarter on char01's right: E85 B · she walks and waves. Cut to shot 2, close shot, from the "
                 "front: E85 C · close, she looks and points."}


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "results.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def main() -> int:
    piece = json.loads((CLIPS / B_PIECE / "clip.json").read_text(encoding="utf-8"))
    pass_id = piece["params"]["multishot"]
    pass_rec = json.loads((CLIPS / pass_id / "clip.json").read_text(encoding="utf-8"))
    frame = lambda cid, n: CLIPS / cid / "master" / f"{n:06d}.png"      # noqa: E731
    lead_frames = [frame(pass_id, n) for n in range(pass_rec["frames"] - LEAD, pass_rec["frames"])]
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    roster = Roster(MODELS, [], "full").scan()
    spec = next(s for s in registry.multishot_specs())
    spec.recipes.extend_lead = LEAD                                     # this process only: the LTX chain's lead-in on LTX-2.5
    write_video([Image.open(p).convert("RGB") for p in lead_frames], OUT / "lead.mp4", FPS)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    made: dict[str, list[Image.Image]] = {}
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)
        names = {aid: e.upload(ASSETS / f"{aid}.png") for aid in C_KEYS}
        last = e.upload(lead_frames[-1])
        lead_name = e.upload(OUT / "lead.mp4")
        for case in ("none", "lead"):
            off = LEAD if case == "lead" else 0
            n = 129 if case == "lead" else 121
            limit = n - 1 - 4
            beats = ([Beat(frame=off, asset_id=C_KEYS[0], strength=1.0)] if case == "lead" else []) + \
                    [Beat(frame=min(off + f, limit), asset_id=a, strength=0.6) for f, a in ((56, C_KEYS[1]), (112, C_KEYS[2]))]
            r = I2V(model_id=spec.id, start_asset="start", prompt_text=WORDS[case], frames=n, fps=FPS, width=W, height=H, preset="draft",
                    beats=beats, seeds=[SEED], extend_from=ExtendFrom(clip_id=pass_id, lead=LEAD) if case == "lead" else None)
            c = build_i2v(r, roster, SEED, f"e90/{case}", last if case == "lead" else names[C_KEYS[0]], None, {a: names[a] for a in C_KEYS},
                          None, lead_name if case == "lead" else None)
            node = next(k for k, v in c.graph.items() if v["class_type"] == "SaveImage")
            log(f"== {case}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(c.graph, timeout=1800)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {case}: {ex}"); write({"case": "abort", "name": case, "error": str(ex)[:500]}); raise GpuFault(case) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                log(f"  FAILED {case}: {full[-600:]}"); write({"case": "abort", "name": case, "error": full[-600:], "gpu_fault": any(x in full for x in GPU_FAULT)})
                raise GpuFault(case)
            paths = download_frames(e, h, node, OUT / case)
            cut = real_cuts(lambda i: paths[i], len(paths), [LEAD])[0] if case == "lead" else 0
            fr = [Image.open(p).convert("RGB") for p in paths[cut:]]
            made[case] = fr
            write_video(fr, OUT / f"{case}.mp4", FPS)
            write({"case": case, "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb(), "frames": len(paths), "cut_at": cut})
            log(f"  {case}: {round(exec_s)} s, {watch.peak_gb()} GB, cut at {cut}")
    except GpuFault:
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
    # the look: FaceSim against the B piece's largest face (CPU, the engine stopped)
    fs = facesim.FaceSim(MODELS)
    bframes = [frame(B_PIECE, n) for n in range(0, piece["frames"], 6)]
    best = None
    for p in bframes:
        img = np.asarray(Image.open(p).convert("RGB"))
        faces = fs.detect(img)
        if faces:
            area = (faces[0].bbox[2] - faces[0].bbox[0]) * (faces[0].bbox[3] - faces[0].bbox[1])
            if best is None or area > best[0]:
                best = (area, img, p.name)
    rows = []
    for case, fr in made.items():
        tmp = OUT / f"{case}_score"
        tmp.mkdir(exist_ok=True)
        paths = []
        for i, im in enumerate(fr):
            q = tmp / f"{i:06d}.png"; im.save(q); paths.append(q)
        score = facesim.clip_identity(fs, best[1], paths, 12) if best else {"status": "no face in the B piece"}
        write({"case": f"{case}_face", "reference": best[2] if best else None, **{k: v for k, v in score.items() if k != "per_frame"}})
        log(f"  {case} face against B: {({k: v for k, v in score.items() if k != "per_frame"})}")
        rows.append((f"{case} · face against B {score.get('mean', score.get('status'))}", [fr[i] for i in (0, len(fr) // 3, 2 * len(fr) // 3, len(fr) - 1)]))
    ref = [Image.open(frame(B_PIECE, n)).convert("RGB") for n in (0, 40, 80, piece["frames"] - 1)]
    rows.insert(0, ("the A + B pass's B piece (the look to carry)", ref))
    tw, th = 384, 216
    sheet = Image.new("RGB", (tw * 4, (th + 20) * len(rows)), "white")
    d = ImageDraw.Draw(sheet)
    for r, (label, ims) in enumerate(rows):
        d.text((4, r * (th + 20) + 3), label, fill="black")
        for c, im in enumerate(ims):
            sheet.paste(im.resize((tw, th)), (c * tw, r * (th + 20) + 18))
    sheet.save(OUT / "e90.jpg", quality=88)
    log(f"sheet {OUT / 'e90.jpg'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
