"""D305 to D307 through loom2 itself, on the card: each new way with the Qwen picture models once, asked for as the forms ask for it, on the scratch
copy the earlier rigs share (w5). T6 and T7 tried the models with graphs of their own; this shows that loom2's graphs do the same, and what they really take.

    python scripts/w8_qwen_rig.py check          nothing runs: what each job would send, and how long loom2 thinks it takes
    … run [name …]                                one job at a time, stops at the first fault (D97)
    … run dev                                     FLUX.2 dev from T6's words alone, without a basis picture, for a fair part a
    … run old                                     the older Qwen edit model on T6's six changes and on turned views: is it still wanted beside 2.1?
    … room                                        two keyframes held to their own clay with the bookshop in it (3f's), at 0.8, 1.0 and 1.2, asked in the form, then made
    … sheet                                       before and after, side by side

Marks, written before the first run:
    who      the two people of the basis pictures and their shop, nobody twice
    held     everybody where the clay's depth has them, no grey left
    change   her hood is off, everything else as it was; the words name no picture
    part     the coat is another one, nothing outside the mark changed
    wider    the new sides go on from the picture without a seam
    side     somebody and a thing seen from the side asked for, the same person and the same thing
    apart    everybody on a layer of their own, the place behind them; together they are the picture again
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import time

import t2_consistency_rig as t2

SPIKES = t2.ROOT / "engine" / "spikes" / "out"
OUT, SRC, BASIS, CLAY = SPIKES / "w8", SPIKES / "t6" / "src", SPIKES / "t2" / "basis", SPIKES / "t6" / "clay_rig" / "clay"
STATE = OUT / "state.json"
QWEN, APART, SEED = "qwen-image-21-bf16", "qwen-image-layered-bf16", 20261231
OLD = "qwen-edit-2509-fp8"                                  # the model of before: may it go? The same six changes and turned views
EDITS = {"night": (1, "Make it night: all lamps off but the one on the left, cold moonlight from above. Everything and everybody else stays as it is."),
         "hood": (1, "The young woman has taken her hood off, her long dark hair is seen. Everything else stays the same."),
         "nopump": (7, "Take the red petrol pump out of the picture. Everything else stays the same."),
         "cup": (5, "The old man holds a steaming white cup of tea in his right hand. Everything else stays the same."),
         "rain": (6, "Rain runs down the window and the street outside is dark and wet. Everything else stays the same."),
         "pencil": (8, "Turn it into a pencil storyboard sketch with grey shading. Keep the composition.")}
PICS = {"pic_1": SRC / "pic_1.png", "pic_5": SRC / "pic_5.png", **{f"pic_{n}": SPIKES / "w2f" / "made" / f"{n}_C.png" for n in (6, 7, 8)}, "her": BASIS / "a_front.png", "him": BASIS / "b_front_1.png", "his_face": BASIS / "b_close.png", "his_back": BASIS / "b_back.png",
        "pump": BASIS / "pump.png", "place_1": BASIS / "place_1.png", "place_6": BASIS / "place_6.png", "depth_6": CLAY / "6_depth.png"}
NOTES = {"her": "the woman: her whole figure", "him": "the old man: his whole figure", "his_face": "the old man's face", "his_back": "the old man from behind", "place_1": "the bookshop", "place_6": "the bookshop"}


def kept() -> dict:
    return json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}


def keep(**kw) -> dict:
    s = {**kept(), **kw}
    STATE.write_text(json.dumps(s, indent=1), encoding="utf-8")
    return s


def pictures() -> dict[str, str]:
    had = kept().get("pics", {})
    for k, p in PICS.items():
        if k not in had:
            had[k] = t2.bring(p); keep(pics=had)
    return had


def refs(a: dict[str, str], *names: str) -> list[dict]:
    return [{"asset_id": a[n], "note": NOTES[n]} for n in names]


def todo(a: dict[str, str]) -> dict[str, dict]:
    """name → the job: a recipe, and for the picture editor's the picture it is opened on and the marked part."""
    shots = {x["n"]: x for x in t2.SHOTS}
    t2i = {"kind": "t2i", "model_id": QWEN, "prompt_mode": "text", "width": 1280, "height": 720, "seeds": [SEED], "ref_max_px": 640}
    q = {"model_id": QWEN, "seeds": [SEED]}
    return {
        "who": {"recipe": {**t2i, "prompt_text": t2.words(shots[1]), "refs": refs(a, "her", "him", "his_face", "place_1")}},
        "held": {"recipe": {**t2i, "prompt_text": t2.words(shots[6]), "refs": refs(a, "her", "his_back", "place_6"), "clay": {"asset_id": a["depth_6"], "way": "held", "shows": "depth"}}},
        "change": {"on": "pic_1", "recipe": {"kind": "instruct", **q, "prompt_text": "The young woman has taken her hood off, her long dark hair is seen. Everything else stays the same."}},
        "part": {"on": "pic_1", "mask": SRC / "m2_jumper.png", "recipe": {"kind": "inpaint", "mode": "fill", **q, "prompt_text": "a dark green wool coat with brass buttons"}},
        "wider": {"on": "pic_5", "recipe": {"kind": "inpaint", "mode": "outpaint", **q, "outpaint": {"left": 320, "top": 0, "right": 320, "bottom": 0},
                                            "prompt_text": "an old second-hand bookshop, shelves full of old books, warm lamp light"}},
        "side_him": {"recipe": {"kind": "reangle", "asset_id": a["him"], "move": "left45", "method": "views", "turn": 90, "height": "eye", "seeds": [SEED]}},
        "side_pump": {"recipe": {"kind": "reangle", "asset_id": a["pump"], "move": "left45", "method": "views", "turn": 150, "height": "raised", "seeds": [SEED]}},
        "apart": {"on": "pic_1", "recipe": {"kind": "take_apart", "model_id": APART, "parts": 3, "seeds": [SEED]}},
        **{f"time_{n}": {"on": "pic_1", "recipe": {"kind": "take_apart", "model_id": APART, "parts": n, "seeds": [SEED]}} for n in (2, 4)},                # how long two and four layers take without words
        **{f"dev_{n}": {"recipe": t2.dev(t2.words(shots[n]), [], 1280, 720, seed=SEED)} for n in (1, 2, 3, 4, 5, 7)},      # T6's part a had no FLUX.2 dev from the same words alone
        **{f"old_{k}": {"on": f"pic_{n}", "recipe": {"kind": "instruct", "model_id": OLD, "seeds": [SEED], "prompt_text": w}} for k, (n, w) in EDITS.items()},
        **{f"old_{k}_{m}": {"recipe": {"kind": "reangle", "asset_id": a[k], "move": m, "method": "angles_lora", "seeds": [SEED]}} for k in ("her", "him", "pump") for m in ("left90", "right90", "topdown")},
    }


def document(asset: str, name: str) -> dict:
    return t2.api("POST", "/documents", {"from_asset": asset, "name": f"W8 {name}"})


def whole(did: str, w: int, h: int, only: list[str] | None = None):
    """The document as it stands with the layers a job made (or one of them alone), without the editor."""
    from PIL import Image
    d = t2.api("GET", f"/documents/{did}")
    out = Image.new("RGBA", (d["w"], d["h"]), (0, 0, 0, 0))
    flat = [n for m in reversed(d["layers"]) for n in reversed(m.get("children") or [m])]      # top first in the record, so from the bottom up here
    for n in flat:
        if n.get("kind", "pixel") not in ("pixel", "raster", "image") or (only is None and n.get("visible") is False) or (only and n["id"] not in only):
            continue
        im = Image.open(io.BytesIO(t2.api("GET", f"/documents/{did}/layers/{n['id']}/pixels", raw=True))).convert("RGBA")
        lay = Image.new("RGBA", out.size, (0, 0, 0, 0)); lay.paste(im, (int(n["x"]), int(n["y"]))); out.alpha_composite(lay)
    return out


def run(names: list[str]) -> int:
    from PIL import Image
    from cr_acceptance import VramSampler
    import numpy as np
    a, vram = pictures(), VramSampler()
    done = kept().get("done", {})
    for name, x in todo(a).items():
        kind = name.split("_")[0] if name.startswith(("old_", "dev_", "time_")) else ""
        if name in done or (name not in names and kind not in names if names else kind):
            continue
        print(name, time.strftime("%H:%M:%S"), flush=True); vram.mark()
        if "on" not in x:
            aid, j = t2.run(x["recipe"])
            (OUT / f"{name}.png").write_bytes(t2.api("GET", f"/assets/{aid}/file", raw=True)); row = {"asset": aid}
        else:
            doc = document(a[x["on"]], name); did, w, h = doc["id"], doc["w"], doc["h"]
            if "mask" in x:
                m = np.asarray(Image.open(x["mask"]).convert("L").resize((w, h), Image.Resampling.NEAREST))
                t2.api("PUT", f"/documents/{did}/selection?w={w}&h={h}", data=np.ascontiguousarray(m).tobytes())
            j = t2.wait(t2.api("POST", f"/documents/{did}/ai", {"recipe": x["recipe"]})["jobs"][0]["id"])
            layers = j["result"]["layers"]; row = {"document": did, "layers": layers}
            whole(did, w, h).save(OUT / f"{name}.png")
            if name == "apart":
                for i, lid in enumerate(layers):
                    whole(did, w, h, [lid]).save(OUT / f"{name}_{i}.png")
        done[name] = {**row, "wall_s": j.get("wall_s"), "said_s": (j.get("estimate") or {}).get("seconds"), "vram_gb": round(vram.window(), 1)}
        keep(done=done); print("  ", done[name], flush=True)
    return sheet()


def room() -> int:
    """T6 held keyframes whose clay had nobody but the people in it: above 1 the emptiness behind them was held too. Here the place stands in the clay."""
    from cr_acceptance import VramSampler
    WORDS = {"4": "@char01, seen from behind, stands at the left. @Walter faces her and looks at her. They are in @Reading room. A cinematic photograph, warm lamp light.",
             "5": "Seen from high above: @char01 at the left and @Walter at the right look up at the camera. They are in @Reading room. A cinematic photograph, warm lamp light."}
    env = {**os.environ, "RIG_CPU": "1", "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT),
           "RIG_PLAN": json.dumps({"model": QWEN, "seed": SEED, "words": WORDS, "holds": [0.8, 1.0, 1.2]})}
    if subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w8"], cwd=str(t2.ROOT / "frontend"), env=env, timeout=600).returncode:
        return 1
    vram, rows = VramSampler(), {}
    for key, job in json.loads((OUT / "asked.json").read_text(encoding="utf-8")).items():
        print(key, time.strftime("%H:%M:%S"), flush=True); vram.mark()
        t2.api("POST", f"/jobs/{job}/release")
        j = t2.wait(job)
        (OUT / f"{key}.png").write_bytes(t2.api("GET", f"/assets/{j['result']['asset_ids'][0]}/file", raw=True))
        clay = j["recipe"]["clay"]
        (OUT / f"{key}_clay.png").write_bytes(t2.api("GET", f"/assets/{clay['asset_id']}/file", raw=True))
        rows[key] = {"wall_s": j.get("wall_s"), "vram_gb": round(vram.window(), 1), "refs": len(j["recipe"].get("refs") or []), "clay": {k: clay.get(k) for k in ("way", "shows", "hold", "hold_until")}}
        print("  ", rows[key], flush=True); keep(room=rows)
    return 0


def check() -> int:
    a = pictures()
    for name, x in todo(a).items():
        body = {"recipe": {**x["recipe"], **({"document_id": document(a[x["on"]], f"{name}, asked")["id"]} if "on" in x else {})}}
        if "mask" in x:
            print(name, "is asked with its mark when it runs"); continue
        p = t2.api("POST", "/recipes/preview", body)
        print(name, json.dumps({k: p.get(k) for k in ("estimate", "serialized_prompt", "warnings")}, ensure_ascii=False)[:700])
    return 0


def sheet() -> int:
    from PIL import Image, ImageDraw, ImageFont
    font, done = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 18), kept().get("done", {})
    rows = [("from words and four basis pictures", None, "who"), ("held to the clay's depth", PICS["depth_6"], "held"), ("changed by words: her hood off", PICS["pic_1"], "change"),
            ("a marked part: another coat", PICS["pic_1"], "part"), ("wider", PICS["pic_5"], "wider"), ("from his right side", PICS["him"], "side_him"),
            ("the pump, from behind and above", PICS["pump"], "side_pump"), ("taken apart and together again", PICS["pic_1"], "apart")]
    rows = [r for r in rows if r[2] in done]
    W, H = 640, 366
    S = Image.new("RGB", (4 * (W + 10) + 10, max(1, -(-len(rows) // 2)) * (H + 32) + 10), "#1c1c1c"); d = ImageDraw.Draw(S)
    for i, (t, before, name) in enumerate(rows):
        x, y = 10 + (i % 2) * 2 * (W + 10), 6 + (i // 2) * (H + 32)
        d.text((x, y), f"{t} · {round(done[name]['wall_s'])} s · {done[name]['vram_gb']} GB", fill="#ffb347", font=font)
        for k, p in enumerate((before, OUT / f"{name}.png")):
            if p is not None:
                im = Image.open(p).convert("RGBA"); im.thumbnail((W, H)); S.paste(im, (x + k * (W + 10), y + 26), im)
    S.save(OUT / "sheet.jpg", quality=88); print(OUT / "sheet.jpg")
    if (parts := sorted(OUT.glob("apart_*.png"))):
        P = Image.new("RGB", (len(parts) * (W + 10) + 10, H + 40), "#3a6a3a")
        for i, p in enumerate(parts):
            im = Image.open(p).convert("RGBA"); im.thumbnail((W, H)); P.paste(im, (10 + i * (W + 10), 30), im)
        P.save(OUT / "parts.jpg", quality=88); print(OUT / "parts.jpg")
    return 0


def main() -> int:
    from m1_acceptance import port_busy
    what = sys.argv[1]
    OUT.mkdir(parents=True, exist_ok=True)
    if what == "sheet":
        return sheet()
    if port_busy(t2.PORT) or (what in ("run", "room") and port_busy(8188)):
        raise SystemExit("a port is busy: is loom2 open, or another job on the card?")
    copy = SPIKES / "w5"
    with (OUT / f"server_{what}.log").open("a", encoding="utf-8") as log:
        server = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(t2.PORT), "--state", str(copy / "state_dir"), "--project", str(copy / "proj")],
                                  cwd=str(t2.ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": t2.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=log)
        try:
            for _ in range(120):
                if port_busy(t2.PORT):
                    break
                time.sleep(0.25)
            return check() if what == "check" else room() if what == "room" else run(sys.argv[2:])
        finally:
            server.terminate()
            server.wait(20)


if __name__ == "__main__":
    sys.exit(main())
