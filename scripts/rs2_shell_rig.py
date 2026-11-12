"""RS2 (D197 G2, proto02 03 §4): the shell's run form on the rig. The form shows Pixal3D's resolution and face count; E14 measured only
the defaults (1024, 50 000 faces: 243 s warm, 361 s cold). This makes char01's shell twice through the product path, alone on the GPU:

  default — the A-pose front picked on an untouched body: the body is fitted (SDPose) and the shell queued by itself (D183), at the
            version's settings — none kept, so 1024 / 50 000 / seed 0;
  fine    — *Make the shell ▶* with the form's settings 1536 / 100 000 / seed 0, kept on the version.

and records each job's seconds, the peak VRAM, the triangles and the file's size, so the form's cost line can say what 1536 costs.
char01's A-pose front is copied from stubz002 into a scratch project; nothing is written to stubz002.

    orchestrator/.venv/Scripts/python.exe scripts/rs2_shell_rig.py

Results: engine/spikes/out/rs2/shell.json and .docs/proto01/img/rs2-shell-form.jpg (the two shells' renders beside the A-pose).
"""
from __future__ import annotations

import io
import json
import os
import struct
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]

from edit_refs_rig import PORT, TOKEN, api  # noqa: E402

OUT = ROOT / "engine" / "spikes" / "out" / "rs2"
SHEET = ROOT / ".docs" / "proto01" / "img" / "rs2-shell-form.jpg"
STUBZ002 = Path("F:/loom2-projects/stubz002")
CHAR01 = "prf_2fb0d705"


def triangles(glb: bytes) -> int:
    """The triangles of a GLB: its JSON chunk's index accessors' counts / 3."""
    n = struct.unpack_from("<I", glb, 12)[0]
    doc = json.loads(glb[20:20 + n].decode("utf-8"))
    acc = doc.get("accessors", [])
    return sum(acc[p["indices"]]["count"] // 3 for m in doc.get("meshes", []) for p in m.get("primitives", []) if "indices" in p)


def jobs_of(kind: str) -> list[dict]:
    return [j for j in api("GET", "/jobs")["items"] if j["recipe"].get("kind") == kind]


def wait(pred, timeout: float, what: str):
    t0 = time.time()
    while time.time() - t0 < timeout:
        got = pred()
        if got:
            return got
        time.sleep(2.0)
    raise TimeoutError(what)


def main() -> int:
    import cr_acceptance as cr
    from m1_acceptance import port_busy
    from loom2.config import AppState
    if port_busy(8188):
        raise SystemExit("the engine port is busy — one GPU job at a time (rule 10)")
    OUT.mkdir(parents=True, exist_ok=True)
    prof = json.loads((STUBZ002 / "story" / "profiles" / f"{CHAR01}.json").read_text(encoding="utf-8"))
    ver = next(v for v in prof["versions"] if v["id"] == prof["current"])
    front = next(STUBZ002.glob(f"assets/*/{ver['anim_ref_asset_id']}.png"))

    models = os.environ.get("LOOM2_MODELS", "F:/loom2-models")
    tmp = Path(tempfile.mkdtemp(prefix="loom2-rs2-"))
    AppState(tmp / "state").update_settings({"models_root": models, "mounted_model_trees": [], "variant": "full", "engine": {"port": 8188}})
    log = (OUT / "orchestrator.log").open("a", encoding="utf-8")
    proc = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(PORT), "--state", str(tmp / "state"), "--parent-pid", str(os.getpid())],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=subprocess.STDOUT)
    res: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "character": prof["name"], "runs": []}
    vram = cr.VramSampler()
    tiles: list[tuple[str, Image.Image]] = [("char01's A-pose front", Image.open(front).convert("RGB"))]
    try:
        t0 = time.time()
        while time.time() - t0 < 60:
            try:
                api("GET", "/health")
                break
            except Exception:  # noqa: BLE001
                time.sleep(0.3)
        api("POST", "/project", {"path": str(tmp / "proj"), "name": "RS2", "size_cap_gb": 20})
        pic = api("POST", "/assets/import", {"paths": [str(front)]})["items"][0]["id"]
        p = api("POST", "/story/profiles", {"name": prof["name"], "cls": "character", "hero_asset_id": pic, "appearance": ver.get("appearance") or ""})
        base = f"/story/profiles/{p['id']}/versions/v1"
        version = lambda: api("GET", f"/story/profiles/{p['id']}")["versions"][0]  # noqa: E731

        def record(label: str, job: dict, shell_id: str) -> None:
            glb = api("GET", f"/assets/{shell_id}/file", raw=True)
            row = {"run": label, "status": job["status"], "wall_s": job.get("wall_s"), "resolution": job["recipe"]["resolution"], "faces_asked": job["recipe"]["faces"],
                   "seed": job["recipe"]["seeds"], "triangles": triangles(glb), "mb": round(len(glb) / 2**20, 2), "peak_gb": vram.window()}
            res["runs"].append(row)
            print(json.dumps(row), flush=True)
            try:
                tiles.append((f"{label}: {row['resolution']} / {row['faces_asked']} -> {row['triangles']} tris, {row['wall_s']} s, {row['mb']} MB",
                              Image.open(io.BytesIO(api("GET", f"/thumbs/{shell_id}/1024", raw=True))).convert("RGB")))
            except Exception as e:  # noqa: BLE001 — the numbers stand without the picture
                print(f"   no thumbnail: {e}", flush=True)

        # default: the front picked → the fit → the shell by itself (D183), at the version's settings (none kept)
        vram.mark()
        api("PUT", f"{base}/anim-ref", {"side": "front", "asset_id": pic})
        wait(lambda: version().get("body_fit_from"), 300, "the body fit")
        print("the body fitted; the shell queued by itself", flush=True)
        first = wait(lambda: version().get("shell_asset_id"), 1500, "the default shell")
        job = next(j for j in jobs_of("image_to_mesh") if j["status"] == "done")
        record("default (by itself after the fit)", job, first)
        done = {j["id"] for j in jobs_of("image_to_mesh")}

        # fine: the form's settings, kept on the version
        vram.mark()
        q = api("POST", f"{base}/shell", {"resolution": 1536, "faces": 100000, "seed": 0})
        j2 = wait(lambda: next((j for j in jobs_of("image_to_mesh") if j["id"] == q["job_id"] and j["status"] in ("done", "failed", "cancelled")), None), 2400, "the fine shell")
        assert q["job_id"] not in done
        if j2["status"] != "done":
            res["runs"].append({"run": "fine", "status": j2["status"], "error": j2.get("error")})
            print(f"fine: {j2['status']} {j2.get('error')}", flush=True)
        else:
            second = wait(lambda: (lambda s: s if s and s != first else None)(version().get("shell_asset_id")), 120, "the fine shell on the version")
            record("fine (the form: 1536 / 100 000)", j2, second)
        res["kept"] = version().get("mesh")

        hh = 520
        scaled = [(lbl, im.resize((round(im.width * hh / im.height), hh))) for lbl, im in tiles]
        sheet = Image.new("RGB", (sum(im.width + 10 for _, im in scaled), hh + 22), (24, 24, 24))
        dr = ImageDraw.Draw(sheet)
        x = 0
        for lbl, im in scaled:
            sheet.paste(im, (x, 22)); dr.text((x + 4, 5), lbl, fill=(230, 230, 230)); x += im.width + 10
        sheet.save(SHEET, quality=88)
        (OUT / "shell.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
        print(f"{SHEET}", flush=True)
        return 0
    finally:
        vram.stop = True
        try:
            api("POST", "/engine/stop")
            api("POST", "/shutdown")
            time.sleep(1.5)
        except Exception:  # noqa: BLE001
            pass
        if proc.poll() is None:
            proc.kill()
        log.close()


if __name__ == "__main__":
    raise SystemExit(main())
