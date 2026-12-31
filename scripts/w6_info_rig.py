"""D303 (Info at the right): the screens on real pictures. Starts the orchestrator on a scratch copy an earlier rig made, takes the pictures with a
hidden browser that draws on the processor, and stops it again; no job is started and no model runs.

    python scripts/w6_info_rig.py words     w4's copy: a project whose people have no words yet
    … bodies    w5's copy: 3D bodies, props, places, keyframes drawn over clay
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time

import t2_consistency_rig as t2

SPIKES = t2.ROOT / "engine" / "spikes" / "out"
OUT = SPIKES / "w6"


def main() -> int:
    from m1_acceptance import port_busy
    what = sys.argv[1]
    copy = SPIKES / {"words": "w4", "bodies": "w5"}[what]
    if any(port_busy(p) for p in (8188, t2.PORT, 1420)):
        raise SystemExit("a port is busy — is loom2 open?")
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / f"server_{what}.log").open("w", encoding="utf-8") as log:
        server = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(t2.PORT), "--state", str(copy / "state_dir"), "--project", str(copy / "proj")],
                                  cwd=str(t2.ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": t2.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=log)
        try:
            for _ in range(120):
                if port_busy(t2.PORT):
                    break
                time.sleep(0.25)
            env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1"}
            return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w6", "-g", f"w6 {what}"],
                                  cwd=str(t2.ROOT / "frontend"), env=env, timeout=240).returncode
        finally:
            server.terminate()
            server.wait(20)


if __name__ == "__main__":
    sys.exit(main())
