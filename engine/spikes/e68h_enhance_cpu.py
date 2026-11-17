"""E68h, part enhance on the CPU (journal 2026-11-17 15:39): LTX's prompt enhancer (TextGenerateLTX2Prompt on Gemma-4 E2B-it bf16) faulted the
GPU and the next job took the machine down, so it runs here in a second engine that cannot reach the card: loom2's own launch with `--cpu`, the
GPU hidden from the process (HIP_VISIBLE_DEVICES / CUDA_VISIBLE_DEVICES = -1), its own port (8189) and folders. The engine's /system_stats must
list no GPU before anything is sent; the first error ends the run. Writes engine/spikes/out/e68h/enh_*.txt, which e68h_ltx25_more.py reads.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68h_enhance_cpu.py [--threads N]
    … --device gpu --max-s 180      the plain eager path on the card (GPU_PLAIN), only when nothing else runs on it
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e68h_ltx25_more import E2B, FRAMES, MS_PROMPT, OUT, SHOTS, _write, textgen, preview_text  # noqa: E402

PORT = 8189
ADDR = f"127.0.0.1:{PORT}"


def up() -> dict | None:
    try:
        return json.loads(urllib.request.urlopen(f"http://{ADDR}/system_stats", timeout=2).read())
    except Exception:
        return None


# The GPU fault (journal 15:39) was in comfy-aimdo's path: the decode loop streamed Gemma's weights per token through DynamicVRAM's vbar cast and
# the model compiler's malloc graph (ops.cast_modules_with_vbar → cast_to_gathered on an offload stream; the abort raised "aimdo memory compile
# error"). On the GPU the enhancer runs on the plain eager path instead: no DynamicVRAM, no compiler, no CUDA/HIP graphs, no async offload, the
# 9.6 GB model resident (--highvram).
GPU_PLAIN = ["--disable-dynamic-vram", "--disable-comfy-compiler", "--disable-cuda-graphs", "--disable-async-offload", "--highvram"]


def launch(threads: int | None, te: str = "fp32", device: str = "cpu") -> tuple[list[str], dict, str]:
    orch = REPO / "orchestrator" / ".venv" / "Scripts" / "python.exe"
    spec = json.loads(subprocess.run([str(orch), "-m", "loom2.engine.supervisor", "--argv"], cwd=REPO / "orchestrator", capture_output=True, text=True, check=True).stdout)
    argv, out = list(spec["argv"]), []
    skip = {"--port": str(PORT), "--output-directory": str(OUT / "cpu_engine" / "out"), "--temp-directory": str(OUT / "cpu_engine" / "tmp"),
            "--user-directory": str(OUT / "cpu_engine" / "user"), "--input-directory": str(OUT / "cpu_engine" / "in")}
    drop = {"--reserve-vram", "--vram-headroom"}
    i = 0
    while i < len(argv):
        a = argv[i]
        if a in skip:
            out += [a, skip[a]]; i += 2; continue
        if a in drop:
            i += 2; continue
        out.append(a); i += 1
    if device == "gpu":
        out += GPU_PLAIN                            # the model's own bf16 on the card
    else:
        out.append("--cpu")
        if te in ("fp32", "bf16"):                  # fp16 has no fast path on this CPU: 24 s a token (2026-11-17 16:12)
            out.append(f"--{te}-text-enc")
    for d in skip.values():
        if d != str(PORT):
            Path(d).mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, **{k: str(v) for k, v in (spec.get("env") or {}).items()})
    if device != "gpu":
        env.update({"HIP_VISIBLE_DEVICES": "-1", "CUDA_VISIBLE_DEVICES": "-1", "ROCR_VISIBLE_DEVICES": "-1"})
    if threads:
        env.update({"OMP_NUM_THREADS": str(threads), "MKL_NUM_THREADS": str(threads), "OPENBLAS_NUM_THREADS": str(threads)})
    if os.environ.get("E68H_OMP"):                  # torch's own threads apart from the BLAS ones (the ROCm wheel's threaded OpenBLAS is the slow part)
        env["OMP_NUM_THREADS"] = os.environ["E68H_OMP"]
    return out, env, spec["cwd"]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--threads", type=int, default=0, help="0: torch's default")
    ap.add_argument("--only", default="01,05,ms")
    ap.add_argument("--te", default="fp32", choices=["fp32", "bf16", "fp16"])
    ap.add_argument("--max-s", type=float, default=900.0, help="one prompt's limit; past it the engine is stopped")
    ap.add_argument("--device", default="cpu", choices=["cpu", "gpu"], help="gpu: the plain eager path (GPU_PLAIN); nothing else may run on the card")
    a = ap.parse_args()
    if a.device == "gpu":
        try:
            urllib.request.urlopen("http://127.0.0.1:8188/system_stats", timeout=2)
            print("loom2's engine is up on 8188 — one GPU job at a time, nothing is started"); return 2
        except Exception:
            pass
    if up():
        print(f"something already listens on {PORT}"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    tasks = {t["id"][:2]: t for t in json.loads((REPO / "bench" / "i2v" / "tasks.json").read_text(encoding="utf-8"))["tasks"]}
    argv, env, cwd = launch(a.threads or None, a.te, a.device)
    log_path = OUT / f"{a.device}_engine.log"
    log_from = log_path.stat().st_size if log_path.exists() else 0
    log = log_path.open("a", encoding="utf-8")
    p = subprocess.Popen(argv, cwd=cwd, env=env, stdout=log, stderr=subprocess.STDOUT, text=True)
    try:
        t0 = time.time()
        stats = None
        while time.time() - t0 < 180 and not (stats := up()):
            if p.poll() is not None:
                print("the CPU engine exited"); return 1
            time.sleep(1.0)
        if not stats:
            print("the CPU engine did not come up"); return 1
        devs = [d.get("type") for d in stats.get("devices", [])]
        print("devices:", devs, flush=True)
        if a.device == "cpu" and any(t not in ("cpu",) for t in devs):
            print("the engine sees a GPU — nothing is sent"); return 3
        if a.device == "gpu" and not any(t not in ("cpu",) for t in devs):
            print("the engine sees no GPU"); return 3
        if a.device == "gpu":
            log.flush()
            with log_path.open("r", encoding="utf-8", errors="replace") as f:
                f.seek(log_from); started = f.read()
            if "DynamicVRAM support detected and enabled" in started or "aimdo inited" in started:
                print("DynamicVRAM came up anyway — nothing is sent"); return 3
            print("plain path:", [ln for ln in started.splitlines() if "VRAM" in ln or "vram" in ln][:4], flush=True)
        e = Engine(ADDR)
        img = {"01": SHOTS[0][0], "05": SHOTS[2][0], "ms": SHOTS[0][0]}
        prompts = {"01": tasks["01"]["prompt"], "05": tasks["05"]["prompt"], "ms": MS_PROMPT}
        for k in a.only.split(","):
            name = f"enh_e2b_{k}" + ("_gpu" if a.device == "gpu" else "")
            image = e.upload(FRAMES / img[k])
            g = textgen(E2B, prompts[k], image)
            g["1"]["inputs"]["device"] = "cpu" if a.device == "cpu" else "default"
            print(f"== {name}", flush=True)
            try:
                h, wall, exec_s = e.run(g, timeout=a.max_s)
            except Exception as ex:  # noqa: BLE001
                print(f"  STOPPED {name}: {type(ex).__name__}: {str(ex)[:300]}", flush=True)
                _write({"case": "enhance_cpu", "name": name, "te": a.te, "error": f"{type(ex).__name__} after {a.max_s:.0f} s"}); return 4
            if h.get("status", {}).get("status_str") == "error":
                msg = json.dumps(h["status"].get("messages", []))[-900:]
                print(f"  FAILED {name}: {msg} — stopping", flush=True)
                _write({"case": "enhance_cpu", "name": name, "error": msg}); return 4
            text = preview_text(h, "5")
            (OUT / f"{name}.txt").write_text(f"IN: {prompts[k]}\n\nOUT: {text}\n", encoding="utf-8")
            row = {"case": "enhance_cpu", "name": name, "threads": a.threads or "default", "te": a.te, "exec_s": round(exec_s, 1),
                   "words_in": len(prompts[k].split()), "words_out": len(text.split()), "text": text}
            _write(row)
            print(f"  {name}: {exec_s:.0f} s, {len(text.split())} words → {text[:400]}", flush=True)
    finally:
        try:
            p.terminate(); p.wait(timeout=20)
        except Exception:
            p.kill()
    return 0


if __name__ == "__main__":
    sys.exit(main())
