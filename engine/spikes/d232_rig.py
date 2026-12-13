"""D232 (proto01_rig 02 §11): the shell's run form on the rig — Make the shell with Pixal3D's own stages now the recipe's.

Two shells of char01 (a copy of stubz001), one GPU job at a time, through the skeleton panel's route (POST …/shell with the run form's
settings): the defaults (the template's own values — T8: the same graph as before, so the same kind of shell as the one the copy has),
then the texture off (the shape only: the texture stages, their VAE and bakes not run). Each job's wall time is logged; a GPU fault stops
the run (D97). Then, on the CPU, the three meshes (the copy's shell made before D232, the default, the shape only) compared: their
vertex and face counts, their boxes, the distance between their surfaces, and a sheet of their front and side silhouettes.

    orchestrator/.venv/Scripts/python.exe engine/spikes/d232_rig.py run|score
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "d232"
PROJ = Path("C:/Users/stubz/AppData/Local/Temp/claude/s/984971126484/scratchpad/rigui/proj")   # a copy of stubz001 (never the author's own)
PID = "prf_0e484e9e"                                                                           # char01
DEFAULTS = {"model_id": None, "resolution": 1024, "faces": 50000, "seed": 0, "texture": True, "structure_steps": 12, "structure_cfg": 7.5,
            "shape_steps": 20, "shape_cfg": 7.5, "detail_steps": 12, "detail_cfg": 7.5, "texture_steps": 12, "texture_cfg": 1.0, "remesh": 768,
            "pad": 1.1, "refine": 3}
RUNS = [("default", DEFAULTS), ("shape only", {**DEFAULTS, "texture": False})]


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def cmd_run() -> None:
    import e28_props as P
    P.OUT = OUT
    OUT.mkdir(parents=True, exist_ok=True)
    app = P.App(PROJ)
    made = []
    try:
        prof = P.api("GET", f"/story/profiles/{PID}")
        v = next(x for x in prof["versions"] if x["id"] == prof["current"])
        if v["anim_ref_asset_id"] != v["body_fit_from"]:              # the copy's A-pose moved on after its fit: the shells made from the picture
            P.api("POST", "/assets/restore", {"ids": [v["body_fit_from"]]})   # the copy had trashed it (FD work); the old shell was made from it
            P.api("PUT", f"/story/profiles/{PID}/versions/{v['id']}/anim-ref", {"side": "front", "asset_id": v["body_fit_from"]})
            log(f"the copy's A-pose set back to {v['body_fit_from']} (the fit's and the old shell's picture; no job)")
            prof = P.api("GET", f"/story/profiles/{PID}")
            v = next(x for x in prof["versions"] if x["id"] == prof["current"])
            q = [j for j in P.api("GET", "/jobs")["items"] if j["status"] in ("queued", "running")]
            if q:
                raise RuntimeError(f"setting the A-pose queued {len(q)} job(s) — stopping before the GPU")
        made.append({"name": "before D232", "asset_id": v["shell_asset_id"], "wall_s": None})
        log(f"char01 {v['id']}: the shell before D232 is {v['shell_asset_id']}")
        for name, body in RUNS:
            t0 = time.time()
            try:
                r = P.api("POST", f"/story/profiles/{PID}/versions/{v['id']}/shell", body)
            except Exception as e:                                     # the refusal's reason, said
                raise RuntimeError(f"{name}: refused — {getattr(e, 'read', lambda: b'')().decode('utf-8', 'replace')}") from e
            j = P.wait_job(r["job_id"], timeout=3600)
            wall = round(time.time() - t0, 1)
            if j["status"] != "done":
                raise RuntimeError(f"{name}: {j['status']} {j.get('error')} — stopping (one GPU job at a time; a fault stops the run)")
            aid = ((j.get("result") or {}).get("asset_ids") or [None])[0]
            made.append({"name": name, "asset_id": aid, "wall_s": wall, "job": j["id"], "started": j.get("started_at"), "finished": j.get("finished_at")})
            log(f"{name}: done in {wall} s → {aid}")
        (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")
    finally:
        app.close()


def glb_of(aid: str) -> Path:
    """The asset's GLB in the project (assets/<shard>/<id>.glb, as the catalogue keeps it)."""
    hits = [p for p in (PROJ / "assets").rglob(f"{aid}*") if p.suffix.lower() == ".glb"]
    if not hits:
        raise FileNotFoundError(aid)
    return hits[0]


def mesh(aid: str) -> tuple[np.ndarray, np.ndarray]:
    from loom2.relief import glb_read, mesh_arrays
    doc, binary = glb_read(glb_of(aid))
    pos, _, idx = mesh_arrays(doc, binary)
    return pos.astype(np.float64), (idx if idx is not None else np.arange(len(pos)).reshape(-1, 3)).astype(np.int64)


def surface_points(pos: np.ndarray, tri: np.ndarray, n: int, rng: np.random.Generator) -> np.ndarray:
    a, b, c = pos[tri[:, 0]], pos[tri[:, 1]], pos[tri[:, 2]]
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    pick = rng.choice(len(tri), n, p=area / area.sum())
    u, w = rng.random(n), rng.random(n)
    flip = u + w > 1
    u[flip], w[flip] = 1 - u[flip], 1 - w[flip]
    return a[pick] + u[:, None] * (b[pick] - a[pick]) + w[:, None] * (c[pick] - a[pick])


def nearest(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """Each of a's points' distance to the nearest of b's (in blocks, numpy only)."""
    out = np.empty(len(a))
    for k in range(0, len(a), 512):
        d = ((a[k:k + 512, None, :] - b[None, :, :]) ** 2).sum(-1)
        out[k:k + 512] = np.sqrt(d.min(1))
    return out


def silhouette(pos: np.ndarray, tri: np.ndarray, axis: str, size: int = 360) -> Image.Image:
    """The mesh's silhouette seen from the front (x, y) or the side (z, y), shaded by its normal's facing."""
    lo, hi = pos.min(0), pos.max(0)
    h = hi[1] - lo[1]
    u = (pos[:, 0] if axis == "front" else pos[:, 2])
    cu = (u.max() + u.min()) / 2
    sc = (size - 20) / h
    xy = np.stack([size / 2 + (u - cu) * sc, size - 10 - (pos[:, 1] - lo[1]) * sc], 1)
    n = np.cross(pos[tri[:, 1]] - pos[tri[:, 0]], pos[tri[:, 2]] - pos[tri[:, 0]])
    n /= np.linalg.norm(n, axis=1, keepdims=True) + 1e-12
    facing = n[:, 2] if axis == "front" else n[:, 0]
    depth = (pos[tri, 2].mean(1) if axis == "front" else pos[tri, 0].mean(1))
    im = Image.new("RGB", (size, size), (29, 30, 34))
    d = ImageDraw.Draw(im)
    for t in np.argsort(depth):
        g = int(90 + 140 * abs(facing[t]))
        d.polygon([tuple(xy[i]) for i in tri[t]], fill=(g, g, g))
    return im


def cmd_score() -> None:
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    rng = np.random.default_rng(0)
    meshes = {m["name"]: mesh(m["asset_id"]) for m in made}
    ref = made[0]["name"]
    rp = surface_points(*meshes[ref], 6000, rng)
    rows = []
    for m in made:
        pos, tri = meshes[m["name"]]
        box = (pos.max(0) - pos.min(0)).round(3).tolist()
        row = {"name": m["name"], "vertices": int(len(pos)), "faces": int(len(tri)), "box_m": box, "wall_s": m["wall_s"]}
        if m["name"] != ref:
            sp = surface_points(pos, tri, 6000, rng)
            d1, d2 = nearest(sp, rp), nearest(rp, sp)
            row |= {"to_before_mean_mm": round(float(np.r_[d1, d2].mean()) * 1000, 2), "to_before_p95_mm": round(float(np.percentile(np.r_[d1, d2], 95)) * 1000, 2)}
        rows.append(row)
        log(json.dumps(row))
    (OUT / "score.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    S = 360
    sheet = Image.new("RGB", (S * 2 * len(made), S + 64), (22, 22, 26))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("arial.ttf", 15)
    except OSError:
        font = ImageFont.load_default()
    for k, m in enumerate(made):
        pos, tri = meshes[m["name"]]
        sheet.paste(silhouette(pos, tri, "front"), (k * 2 * S, 56)); sheet.paste(silhouette(pos, tri, "side"), (k * 2 * S + S, 56))
        r = rows[k]
        t = f"{m['name']} · {r['faces']} faces" + (f" · {r['wall_s']:.0f} s" if r["wall_s"] else "") + (f" · {r['to_before_mean_mm']} mm from before (p95 {r['to_before_p95_mm']})" if "to_before_mean_mm" in r else "")
        d.text((k * 2 * S + 10, 10), t, fill=(230, 230, 230), font=font)
        d.text((k * 2 * S + 10, 32), "front · side", fill=(150, 150, 150), font=font)
    sheet.save(OUT / "d232-shells.jpg", quality=90)
    log(f"sheet → {OUT / 'd232-shells.jpg'}")


if __name__ == "__main__":
    {"run": cmd_run, "score": cmd_score}[sys.argv[1]]()
