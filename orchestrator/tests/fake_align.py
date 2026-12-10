"""A stand-in for voices/align.py (FB5's tests and the e2e smoke): reads the request, prints the runner's lines ("loading …", "item k/n",
"done"), spreads each line's words evenly over its sound (0.1 s in from either end) and writes the result JSON. Standard library only;
never loads a model. FAKE_ALIGN_FAIL=1 exits 1 after loading.

    python fake_align.py <request.json>
"""
from __future__ import annotations

import json
import os
import sys
import wave
from pathlib import Path


def main(argv: list[str]) -> int:
    req = json.loads(Path(argv[1]).read_text(encoding="utf-8"))
    print("loading the aligner on the CPU", flush=True)
    print("loaded in 0.0 s", flush=True)
    if os.environ.get("FAKE_ALIGN_FAIL"):
        print("RuntimeError: the fake aligner was asked to fail", flush=True)
        return 1
    out = []
    for n, it in enumerate(req["items"], 1):
        with wave.open(it["wav"]) as w:
            secs = w.getnframes() / w.getframerate()
        words = it["text"].split()
        span = max(0.05, secs - 0.2) / max(1, len(words))
        out.append({"i": it["i"], "greedy": " ".join(words).lower(), "seconds": 0.01,
                    "words": [{"w": x, "start": round(0.1 + k * span, 3), "end": round(0.1 + (k + 1) * span, 3)} for k, x in enumerate(words)]})
        print(f"item {n}/{len(req['items'])}: {len(words)} words in 0.01 s", flush=True)
    Path(req["result"]).write_text(json.dumps({"load_s": 0.0, "items": out}), encoding="utf-8")
    print("done", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
