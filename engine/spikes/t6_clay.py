"""T6 (D305): the eight arrangements of T2 drawn again by the present version, with the models' own hands and feet (D296).

T2's own clay (engine/spikes/out/t2/clay) is of 2026-12-28, before D296: fitted hands, torn sleeves. Nothing of it may be shown to a model again.
Draws on the processor (RIG_CPU=1), so it may run beside a job of the card; the server gets an engine port of its own and never starts an engine.

    python engine/spikes/t6_clay.py            → engine/spikes/out/t6/clay_rig/clay/N_{colour,depth,pose,mask,…}.png
"""
from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "orchestrator"), str(REPO / "scripts")]
import t2_consistency_rig as t2  # noqa: E402

OUT, PROJECT = REPO / "engine/spikes/out/t6/clay_rig", REPO / "engine/spikes/out/w5/proj"


def main() -> None:
    from loom2.config import AppState
    from m1_acceptance import port_busy
    if port_busy(t2.PORT) or port_busy(8766):
        raise SystemExit("loom2 or another rig is running")
    OUT.mkdir(parents=True, exist_ok=True)
    if not (OUT / "state.json").exists():
        shutil.copy(t2.STATE, OUT / "state.json")
    t2.OUT, t2.STATE = OUT, OUT / "state.json"
    state = OUT / "state_dir"
    AppState(state).update_settings({"models_root": "F:/loom2-models", "mounted_model_trees": [], "variant": "full", "engine": {"port": 8189}})
    os.environ["RIG_CPU"] = "1"
    with (OUT / "server.log").open("w", encoding="utf-8") as f:
        p = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(t2.PORT), "--state", str(state), "--project", str(PROJECT)], cwd=REPO / "orchestrator",
                             env={**os.environ, "LOOM2_TOKEN": t2.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=f, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            if p.poll() is not None:
                raise SystemExit(f"the server stopped: see {OUT / 'server.log'}")
            if port_busy(t2.PORT):
                break
            time.sleep(0.5)
        t2.clay(argparse.Namespace(shots=[int(x) for x in sys.argv[1:]] or None))
        print(*sorted(x.name for x in (OUT / "clay").iterdir()))
    finally:
        p.terminate()
        p.wait(30)


if __name__ == "__main__":
    main()
