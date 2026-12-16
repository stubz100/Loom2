"""E85 (2026-12-16, .docs/proto04_keys 03): keys from real clay, one shot at a time and three shots in one pass.

The keys come from the scratch copy of stubz001 (phase 1, CPU, `scratchpad/e85/scenes.mjs`): three shots of char01's shell on a block floor
before a block wall, each posed at three frames (0 / 56 / 119 of the scene; the shot's clip is the scene's 113 frames, so the third key sits
at the clip's last frame, 112) and its clay passes rendered there, plus the shot's depth sequence. Here (GPU, one job at a time):

  keys     each clay key drawn by Klein 9B (the Still's clay method, char01's hero picture as the reference); one key per shot edited by
           instruction (Qwen-Image-Edit 2509 — a change the clay does not show)
  a        LTX-2.3 beats (the product today): each shot alone, its drawn keys (the edited one in its place) as beats, the gap words
  b        LTX-2.5 guides: the same keys as guides (E69's chain)
  c        LTX-2.3 beats + the clay's depth sequence through the IC-LoRA union (does Clay's blocking between the keys hold?)
  d        one LTX-2.5 pass of the three shots (81 frames each, 241 in all), every key at its place, the cuts at 80 / 160, the screenplay
  e        d with only each shot's first key (E68h's guided multishot)

Scored as E69 (the pose at each key's frame against the key, SDPose PCK at 0.1; one figure between the keys; the largest jump) and E68h (the
cuts); time and VRAM per job. A sheet per case group and an mp4 per clip. One job at a time; the first fault stops the run and the engine.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e85_clay_keys.py --manifest <scratchpad>/e85/manifest.json [--cases keys,a,b,c,d,e]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault, draft25, find_cuts, with_guides  # noqa: E402
from e69_clay_keys import body, fit, jumps, pck, sdpose_graph  # noqa: E402
from loom2.engine.graphs import build_i2v, build_instruct, build_stage_shot  # noqa: E402
from loom2.recipes import I2V, Beat, Guide, Instruct, RefImage, StageShot  # noqa: E402
from loom2.roster import Roster  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "engine" / "spikes" / "out" / "e85"
RESULTS = OUT / "results.jsonl"
MODELS = Path("F:/loom2-models")
SEED = 20261216
LTX23 = "ltx23-distilled-fp8"
W, H, N, FPS = 1024, 576, 113, 24
KEYS_AT = (0, 56, 112)
PASS_N, PASS_SHOT = 241, 80                         # d / e: 81-frame shots in one 241-frame pass, the cuts at 80 and 160
LOOK = "a young woman in a hooded raincoat with a sneaky look and piercing eyes, in a bare grey concrete room, soft daylight"
WORDS = [
    "A young woman in a hooded raincoat crouches on the grey floor of a bare concrete room, then slowly rises to stand, then lifts her right "
    "arm and points straight toward the camera; the camera holds still.",
    "A young woman in a hooded raincoat stands in a bare concrete room, then takes a step forward, then raises her right arm high above her "
    "head and waves; the camera holds still.",
    "Close on a young woman in a hooded raincoat in a bare concrete room: she looks to her left, turns her face back toward the camera, then "
    "raises her right arm and points across to the left; the camera holds still.",
]
EDITS = [   # (key index, instruction): a change the clay does not show
    (1, "Make her pull the hood of her raincoat back from her head with both hands, her face and the room unchanged."),
    (1, "Make her carry a red umbrella, closed, in her left hand, everything else unchanged."),
    (1, "Make her smile with her eyes closed, everything else unchanged."),
]
SCREENPLAY = ("Three shots of a young woman in a hooded raincoat in a bare grey concrete room. Shot 1, wide: she crouches, rises and points "
              "toward the camera. Cut to shot 2, from her left: she stands, steps forward and waves her raised right arm. Cut to shot 3, close "
              "on her face: she looks to her left, turns back and points across to the left.")


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--manifest", required=True)
    ap.add_argument("--cases", default="keys,a,b,c,d,e")
    ap.add_argument("--hero", required=True, help="char01's hero picture (the reference of the drawn keys)")
    a = ap.parse_args()
    cases = a.cases.split(",")
    m = json.loads(Path(a.manifest).read_text(encoding="utf-8"))
    shots = m["shots"]
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    roster = Roster(MODELS, [], "full").scan()
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list[tuple[str, list[Image.Image]]] = []
    tag = time.strftime("%H%M%S")
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)

        def job(name: str, g: dict, limit: float = 1800) -> tuple[dict, dict]:
            log(f"== {name}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=limit)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:500]} — stopping, no further job")
                write({"case": "abort", "name": name, "error": str(ex)[:500]}); raise GpuFault(name) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                log(f"  FAILED {name}: {full[-700:]} — stopping, no further job")
                write({"case": "abort", "name": name, "error": full[-700:], "gpu_fault": any(x in full for x in GPU_FAULT)}); raise GpuFault(name)
            return h, {"exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def up(img: Image.Image, name: str) -> str:
            p = OUT / "inputs" / f"{name}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True)
            img.save(p)
            return e.upload(p)

        def first_image(h: dict) -> Image.Image:
            out = next(o for n in h["outputs"].values() for o in n.get("images", []))
            raw = e.http.get("/view", params={"filename": out["filename"], "subfolder": out.get("subfolder", ""), "type": "output"}).content
            p = OUT / "tmp.png"; p.write_bytes(raw)
            return Image.open(p).convert("RGB")

        def frames_of(h: dict, node: str, name: str) -> list[Image.Image]:
            return [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / name)]

        def pose(img: Image.Image, name: str) -> tuple[np.ndarray | None, int]:
            h, _ = job(f"pose {name}", sdpose_graph(up(img, f"pose-{name}")), 300)
            people = json.loads(h["outputs"]["6"]["text"][0])[0]["people"]
            if not people:
                return None, 0
            best = max(people, key=lambda p: body(p)[:, 2].sum())
            return body(best), len(people)

        # ---- the keys: each clay key drawn (Klein, the Still's clay method), one per shot edited by instruction -------------------------
        keys_dir = OUT / "keys"
        keys_dir.mkdir(parents=True, exist_ok=True)
        hero_name = None
        drawn: list[list[Image.Image]] = []
        for si, s in enumerate(shots):
            row: list[Image.Image] = []
            for ki, k in enumerate(s["keys"]):
                p = keys_dir / f"s{si}_k{ki}.png"
                if "keys" in cases or not p.exists():
                    hero_name = hero_name or e.upload(Path(a.hero))
                    clay = e.upload(Path(k["clay_path"]))
                    r = StageShot(stage_id=s["stage_id"], camera_id="cam", passes={"clay": "clay"}, method="clay", prompt_text=LOOK,
                                  refs=[RefImage(asset_id="hero", note="the woman")], seeds=[SEED], width=1024, height=576)
                    c = build_stage_shot(r, roster, SEED, f"e85/s{si}k{ki}", {"clay": clay}, {"hero": hero_name})
                    h, info = job(f"draw s{si} k{ki} ({k['pose']})", c.graph, 600)
                    first_image(h).save(p)
                    write({"case": "keys", "shot": si, "key": ki, "pose": k["pose"], **info})
                row.append(Image.open(p).convert("RGB"))
            ei, instr = EDITS[si]
            pe = keys_dir / f"s{si}_k{ei}_edited.png"
            if "keys" in cases or not pe.exists():
                c = build_instruct(Instruct(prompt_text=instr, seeds=[SEED]), roster, SEED, f"e85/s{si}edit", up(row[ei], f"s{si}k{ei}"))
                h, info = job(f"edit s{si} k{ei}", c.graph, 600)
                fit(first_image(h), row[ei].size).save(pe)
                write({"case": "edit", "shot": si, "key": ei, "instruction": instr, **info})
            row[ei] = Image.open(pe).convert("RGB")
            drawn.append(row)
            rows.append((f"shot {si + 1} keys (drawn; key {ei + 1} edited: {instr[:60]}…)",
                         [Image.open(k['clay_path']).convert("RGB") for k in s["keys"]] + row))
        sheet(rows, OUT / "sheet_keys.jpg", n=6)

        def score(name: str, fr: list[Image.Image], keys: list[Image.Image], at: tuple[int, ...], info: dict, extra: dict, sheet_rows: list) -> dict:
            size = fr[0].size
            key_pck, between = [], []
            for k, idx in enumerate(at):
                gt, _ = pose(fit(keys[k], size), f"{name}-key{k}")
                pr, _ = pose(fr[min(idx, len(fr) - 1)], f"{name}-f{idx}")
                key_pck.append(pck(gt, pr) if gt is not None and pr is not None else None)
            for i in range(4, len(fr) - 1, 12):
                if i in at:
                    continue
                pr, n = pose(fr[i], f"{name}-b{i}")
                between.append((n, float(pr[:, 2].mean()) if pr is not None else 0.0))
            one = sum(1 for n, _ in between if n == 1)
            row = {"case": name, **info, **extra, "frames": len(fr), "key_pck": key_pck, "between_one_person": f"{one}/{len(between)}",
                   "between_conf": round(float(np.mean([c for _, c in between])), 3) if between else None, "jump_ratio": jumps(fr)}
            write(row); log(f"  {name}: {row}")
            pick_at = sorted({0, at[1] // 2, at[1], (at[1] + at[-1]) // 2, len(fr) - 1})
            sheet_rows.append((f"{name} · {info.get('exec_s')} s · {info.get('vram_peak_gb')} GB · PCK at the keys {key_pck} · one figure {one}/{len(between)} · jumps ×{row['jump_ratio']}",
                               [fr[i] for i in pick_at]))
            return row

        # ---- a, b, c: each shot alone ----------------------------------------------------------------------------------------------
        clip_rows: list = []
        for si, s in enumerate(shots):
            keys = drawn[si]
            names = None
            for case in ("a", "b", "c"):
                if case not in cases:
                    continue
                names = names or [up(k, f"s{si}k{i}u") for i, k in enumerate(keys)]
                name = f"{case}_s{si}"
                if case in ("a", "c"):
                    guide = Guide(asset_id="g", kind="depth") if case == "c" else None
                    r = I2V(start_asset="k0", model_id=LTX23, prompt_text=WORDS[si], frames=N, fps=FPS, width=W, height=H, preset="draft",
                            beats=[Beat(frame=KEYS_AT[1], asset_id="k1"), Beat(frame=KEYS_AT[2], asset_id="k2")], guide=guide, seeds=[SEED])
                    gname = e.upload(Path(s["guide_path"])) if case == "c" else None
                    c = build_i2v(r, roster, SEED, f"e85/{name}", names[0], None, {"k1": names[1], "k2": names[2]}, gname)
                    g, node = c.graph, next(k for k, n in c.graph.items() if n["class_type"] == "SaveImage")
                else:
                    g, node = draft25(roster, WORDS[si], names[0], f"e85/{name}", n=N)
                    g = with_guides(g, [(names[1], KEYS_AT[1]), (names[2], KEYS_AT[2])])
                h, info = job(name, g)
                fr = frames_of(h, node, name)
                write_video(fr, OUT / f"{name}.mp4", FPS)
                score(name, fr, keys, KEYS_AT, info, {"shot": si, "words": WORDS[si]}, clip_rows)
            if clip_rows:
                sheet(clip_rows, OUT / "sheet_shots.jpg", n=5)

        # ---- d, e: the three shots in one LTX-2.5 pass ---------------------------------------------------------------------------
        pass_rows: list = []
        for case in ("d", "e"):
            if case not in cases:
                continue
            names = [[up(k, f"p{si}k{i}") for i, k in enumerate(drawn[si])] for si in range(len(shots))]
            g, node = draft25(roster, SCREENPLAY, names[0][0], f"e85/{case}", n=PASS_N)
            guides: list[tuple[str, int]] = []
            for si in range(len(shots)):
                off = si * PASS_SHOT
                at = (off, off + PASS_SHOT // 2, off + PASS_SHOT - 1) if case == "d" else (off,)
                for ki, f in enumerate(at):
                    if f > 0:
                        guides.append((names[si][ki], f))
            g = with_guides(g, guides)
            h, info = job(case, g)
            fr = frames_of(h, node, case)
            write_video(fr, OUT / f"{case}.mp4", FPS)
            cuts = find_cuts(fr, 2)
            for si in range(len(shots)):
                off = si * PASS_SHOT
                part = fr[off: off + PASS_SHOT]
                score(f"{case}_s{si}", part, drawn[si], (0, PASS_SHOT // 2, PASS_SHOT - 1), info, {"shot": si, "pass": case, "guides": len(guides), **cuts}, pass_rows)
            write({"case": case, **info, "guides": len(guides), **cuts})
            sheet(pass_rows, OUT / "sheet_pass.jpg", n=5)
    except GpuFault:
        for name, rr in (("sheet_keys.jpg", rows),):
            if rr:
                sheet(rr, OUT / name, n=6)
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
