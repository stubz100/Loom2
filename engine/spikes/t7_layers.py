"""T7 · a picture taken apart into layers by Qwen-Image-Layered, its larger version (D305, .docs/proto05/15-the-qwen-family.md §3): six pictures of
T2, two to four layers each, at 640 and at 1024 pixels. Core nodes, after the engine's own example (image_qwen_image_layered).

  orchestrator/.venv/Scripts/python.exe engine/spikes/t7_layers.py list | run NAME… | look NAME…

`look`: each layer on a checked ground; the layers put together again; and, the way a full-size picture would be served, the layer's edge laid over
the original at its own size, on another place. Marks: 15 §3, written before the first run. Stops at the first fault of the card (D97).
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image, ImageDraw

import t6_qwen21 as t6
from t6_qwen21 import OUTS, REPO, T2, node

OUT = OUTS / "t7"
MADE, SRC, RESULTS = OUT / "made", OUT / "src", OUT / "results.json"
MODEL, TE, VAE = "qwen_image_layered_bf16.safetensors", "qwen_2.5_vl_7b_fp8_scaled.safetensors", "qwen_image_layered_vae.safetensors"
SEED = 20261228


def graph(image: str, words: str, size: tuple[int, int], layers: int, steps: int = 20, cfg: float = 2.5, seed: int = SEED) -> dict:
    return {
        "1": node("UNETLoader", unet_name=MODEL, weight_dtype="default"), "2": node("CLIPLoader", clip_name=TE, type="qwen_image", device="default"), "3": node("VAELoader", vae_name=VAE),
        "4": node("LoadImage", image=image), "5": node("ImageScale", image=["4", 0], upscale_method="lanczos", width=size[0], height=size[1], crop="disabled"),
        "6": node("VAEEncode", pixels=["5", 0], vae=["3", 0]), "7": node("CLIPTextEncode", text=words, clip=["2", 0]), "8": node("CLIPTextEncode", text="", clip=["2", 0]),
        "9": node("ReferenceLatent", conditioning=["7", 0], latent=["6", 0]), "10": node("ReferenceLatent", conditioning=["8", 0], latent=["6", 0]),
        "11": node("ModelSamplingAuraFlow", model=["1", 0], shift=1.0), "12": node("EmptyQwenImageLayeredLatentImage", width=size[0], height=size[1], layers=layers, batch_size=1),
        "13": node("KSampler", model=["11", 0], seed=seed, steps=steps, cfg=cfg, sampler_name="euler", scheduler="simple", positive=["9", 0], negative=["10", 0], latent_image=["12", 0], denoise=1.0),
        "14": node("LatentCut", samples=["13", 0], dim="t", index=1, amount=16384), "15": node("LatentCutToBatch", samples=["14", 0], dim="t", slice_size=1),
        "16": node("VAEDecode", samples=["15", 0], vae=["3", 0]), "out": node("SaveImage", images=["16", 0], filename_prefix="t7/x")}


def jobs() -> dict[str, dict]:
    import t2_consistency_rig as t2
    said = {x["n"]: t2.words(x) for x in t2.SHOTS}
    S, L = (640, 352), (1024, 576)
    j: dict[str, dict] = {}
    for n, k in ((1, 3), (3, 3), (4, 3), (5, 2), (7, 4), (8, 4)):              # people and things, and the place behind them
        j[f"{n}_{k}"] = dict(pic=n, words=said[n], size=S, layers=k)
    j["1_3_1024"] = dict(pic=1, words=said[1], size=L, layers=3)
    j["7_4_1024"] = dict(pic=7, words=said[7], size=L, layers=4)
    j["1_3_full"] = dict(pic=1, words=said[1], size=S, layers=3, steps=50, cfg=4.0)
    j["1_3_bare"] = dict(pic=1, words="", size=S, layers=3)
    for n, k in ((1, 3), (3, 3), (4, 3), (5, 2), (7, 4), (8, 4)):              # what the first ten showed: larger is better behind people, and words keep them there
        j[f"{n}_{k}_1024_bare"] = dict(pic=n, words="", size=L, layers=k)
    return j


def run(which: list[str]) -> None:
    from e12_angles import Engine
    from loom2.engine.follow import gpu_fault
    from m1_acceptance import port_busy
    all_ = jobs()
    done = json.loads(RESULTS.read_text(encoding="utf-8")) if RESULTS.exists() else {}
    todo = [k for k in all_ if k in which or (which == ["all"] and k not in done)]
    if not todo or any(port_busy(p) for p in (8188, 8766, 8799)):
        raise SystemExit("nothing to make, or the engine / loom2 is running (rule 10)")
    MADE.mkdir(parents=True, exist_ok=True)
    SRC.mkdir(parents=True, exist_ok=True)
    ask = [sys.executable, "-m", "loom2.engine.supervisor", "--argv", "--state", str(t6.STATE)]
    launch = json.loads(subprocess.run(ask, capture_output=True, text=True, cwd=REPO, check=True).stdout.strip().splitlines()[-1])
    log = OUT / f"engine_{time.strftime('%H%M')}.log"
    with log.open("w", encoding="utf-8") as f:
        p = subprocess.Popen(launch["argv"], cwd=launch["cwd"], env={**os.environ, **launch["env"]}, stdout=f, stderr=subprocess.STDOUT)
    print(f"{time.strftime('%H:%M:%S')} engine {p.pid}: {len(todo)}", flush=True)
    try:
        e = Engine(f"127.0.0.1:{launch['port']}")
        for _ in range(240):
            try:
                if e.http.get("/system_stats").status_code == 200:
                    break
            except Exception:
                pass
            if p.poll() is not None:
                raise SystemExit(f"the engine stopped while starting: see {log}")
            time.sleep(1)
        for k in todo:
            s = dict(all_[k]); n = s.pop("pic"); src = SRC / f"{n}.png"
            if not src.exists():                                               # sides of 32, so that half of it is a size the model takes
                Image.open(t6.DEV[n]).convert("RGB").crop((0, 8, 1280, 712)).save(src)
            h, wall, secs = e.run(graph(e.upload(src), **s), timeout=2400)
            if gpu_fault(log.read_text(encoding="utf-8", errors="replace")) or p.poll() is not None:
                raise SystemExit(f"{k}: THE CARD FAULTED, stopped here: see {log}")
            err = next((m[1] for m in h["status"].get("messages", []) if m[0] == "execution_error"), None)
            if err:
                raise SystemExit(f"{k}: {err.get('node_type')}: {err.get('exception_message', '').strip()[:400]}")
            for i, o in enumerate(h["outputs"]["out"]["images"]):
                r = e.http.get("/view", params={"filename": o["filename"], "subfolder": o.get("subfolder", ""), "type": o.get("type", "output")})
                Image.open(io.BytesIO(r.content)).save(MADE / f"{k}_{i}.png")
            done[k] = {"s": round(secs, 1), "layers": len(h["outputs"]["out"]["images"]), "at": time.strftime("%Y-%m-%d %H:%M")}
            RESULTS.write_text(json.dumps(done, indent=1), encoding="utf-8")
            print(f"  {time.strftime('%H:%M:%S')} {k:10} {secs:6.1f} s  {done[k]['layers']} layers", flush=True)
    finally:
        p.terminate()
        p.wait(30)
        print(f"{time.strftime('%H:%M:%S')} engine stopped", flush=True)


def checked(size: tuple[int, int], a=(205, 205, 205), b=(245, 245, 245), step: int = 16) -> Image.Image:
    im = Image.new("RGBA", size, (*a, 255)); d = ImageDraw.Draw(im)
    for y in range(0, size[1], step):
        for x in range((y // step % 2) * step, size[0], 2 * step):
            d.rectangle((x, y, x + step - 1, y + step - 1), fill=(*b, 255))
    return im


def look(which: list[str]) -> None:
    done = json.loads(RESULTS.read_text(encoding="utf-8"))
    for k in [k for k in done if k in which or which == ["all"]]:
        n = jobs()[k]["pic"]; src = Image.open(SRC / f"{n}.png").convert("RGBA")
        lay = [Image.open(MADE / f"{k}_{i}.png").convert("RGBA").resize(src.size, Image.Resampling.LANCZOS) for i in range(done[k]["layers"])]
        again = Image.new("RGBA", src.size)
        for im in lay:
            again.alpha_composite(im)
        tiles = [("the picture", src), ("put together again", again)]
        for i, im in enumerate(lay):
            g = checked(src.size); g.alpha_composite(im); tiles.append((f"layer {i + 1}", g))
        other = Image.new("RGBA", src.size, (70, 120, 90, 255))                # the original's own pixels inside the edges of every layer but the lowest
        for im in lay[1:]:
            cut = src.copy(); cut.putalpha(im.getchannel("A")); other.alpha_composite(cut)
        tiles.append(("the original cut by the layers", other))
        w, hh = 640, 352
        page = Image.new("RGB", (w * 3, (hh + 20) * ((len(tiles) + 2) // 3)), (20, 20, 20)); d = ImageDraw.Draw(page)
        for i, (t, im) in enumerate(tiles):
            page.paste(im.convert("RGB").resize((w, hh)), (i % 3 * w, i // 3 * (hh + 20) + 20)); d.text((i % 3 * w + 6, i // 3 * (hh + 20) + 4), f"{k}  {t}", fill=(235, 235, 235))
        page.save(OUT / f"look_{k}.jpg", quality=90); other.convert("RGB").save(OUT / f"cut_{k}.png")
        print(OUT / f"look_{k}.jpg")


if __name__ == "__main__":
    what, names = sys.argv[1], sys.argv[2:]
    {"list": lambda: print(*jobs()), "run": lambda: run(names), "look": lambda: look(names)}[what]()
