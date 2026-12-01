"""K4e (D210, proto03 14): Followed's shot 2 Post made a graph — on a copy of E76's project, through the product's routes and the real
EffectCraft (one render at a time, nothing else on the GPU: rule 10). Frames of the composition before, after *Make it a graph* and after
*Write the composition* again, compared pixel for pixel; the composition file's bytes before and after the conversion; the graph made.

    python engine/spikes/k4e_rig.py [--frames 0,80,160]

The copy (engine/spikes/out/k4e/proj, git-ignored) hard-links the pictures and copies every record, so nothing of E76's copy changes."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import os
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator")]
SRC = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
OUT = ROOT / "engine" / "spikes" / "out" / "k4e"
FID = "fin_3dfcdecf"                                   # Followed's shot 2 Post (Final 2: plate, Nora, shadows; Detail ×2, Repair, Face ×2)
SKIP = {"clips", "assets", "thumbs", "_temp"}          # not read by the Post
LINK = {".png", ".mp4", ".exr", ".wav", ".jpg", ".webp"}


def copy_project(dst: Path) -> None:
    if dst.exists():
        shutil.rmtree(dst)
    for src in SRC.rglob("*"):
        rel = src.relative_to(SRC)
        if rel.parts[0] in SKIP or (rel.parts[0] == "finals" and len(rel.parts) > 1 and rel.parts[1] != FID):
            continue
        to = dst / rel
        if src.is_dir():
            to.mkdir(parents=True, exist_ok=True)
            continue
        to.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix.lower() in LINK:
            os.link(src, to)                               # a picture: never written in place (records and the project file are replaced atomically)
        else:
            shutil.copy2(src, to)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--frames", default="0,80,160")
    a = ap.parse_args()
    import numpy as np
    from fastapi.testclient import TestClient
    from PIL import Image

    from loom2.api import create_app
    from loom2.config import AppState
    proj = OUT / "proj"
    print("copying E76's project (pictures linked) …", flush=True)
    copy_project(proj)
    state = OUT / "state"
    shutil.rmtree(state, ignore_errors=True)
    AppState(state).update_settings({"engine": {"python": str(OUT / "no-engine.exe"), "health_timeout_s": 1}, "variant": "full"})
    app = create_app(state)
    report: dict = {"final": FID}
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        r = cl.post("/project/open", json={"path": str(proj)})
        assert r.status_code == 200, r.text
        f = cl.get(f"/finals/{FID}").json()
        rate = f["rate"]
        times = [int(x) / rate for x in a.frames.split(",")]
        ecproj = proj / "finals" / FID / "comp.ecproj"

        def frames(tag: str) -> list[np.ndarray]:
            out = []
            for t in times:
                r = cl.get(f"/finals/{FID}/composition/frame", params={"t": t, "side": 0})
                assert r.status_code == 200, r.text
                (OUT / f"{tag}_{t:.3f}.png").write_bytes(r.content)
                out.append(np.asarray(Image.open(io.BytesIO(r.content)).convert("RGBA")).astype(int))
            return out

        def diff(x: list, y: list) -> list[int]:
            return [int(np.abs(p - q).max()) if p.shape == q.shape else -1 for p, q in zip(x, y)]
        comp0 = cl.get(f"/finals/{FID}/composition").json()
        sha0 = hashlib.sha256(ecproj.read_bytes()).hexdigest()
        print("rendering before …", flush=True)
        before = frames("before")
        report["opens"] = {"revision": comp0["revision"], "graph_id": comp0["graph_id"], "layers": [(x["id"], x["kind"]) for x in comp0["layers"]]}
        r = cl.post(f"/finals/{FID}/graph")
        assert r.status_code == 200, r.text
        made = r.json()
        report["made"] = {"graph_id": made["graph_id"], "left": made["left"], "file_unchanged": hashlib.sha256(ecproj.read_bytes()).hexdigest() == sha0,
                          "final_layers": [(x["id"], x["kind"], x.get("frames_from")) for x in made["final"]["layers"]],
                          "comp_layers": [(x["id"], x["kind"], x["layer"]) for x in made["composition"]["layers"]],
                          "graph_behind": made["composition"]["graph_behind"]}
        g = cl.get(f"/graphs/{made['graph_id']}").json()
        report["graph"] = [{"id": n["id"], "kind": n["kind"], "props": n["props"], "from": (n.get("inputs") or {}).get("frames"), "takes": len(n.get("takes") or []),
                            "picked": n.get("picked")} for n in g["nodes"]]
        print("rendering after Make it a graph …", flush=True)
        after = frames("made")
        report["made_vs_before_max_diff"] = diff(before, after)
        sid, vid = f["shot_id"], f["shot_version"]
        r = cl.post(f"/story/shots/{sid}/versions/{vid}/post/compose", json={})
        report["again"] = {"status": r.status_code, "detail": r.json().get("detail") if r.status_code != 200 else None}
        if r.status_code == 200:
            c = r.json()["composition"]
            report["again"].update({"graph_behind": c["graph_behind"], "layers": [(x["id"], x["kind"], x["layer"]) for x in c["layers"]]})
            print("rendering after Write it again …", flush=True)
            again = frames("again")
            report["again_vs_before_max_diff"] = diff(before, again)
    (OUT / "k4e_rig.json").write_text(json.dumps(report, indent=1), encoding="utf-8")
    print(json.dumps(report, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
