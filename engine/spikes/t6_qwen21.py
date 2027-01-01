"""T6 · Qwen-Image-2.1 against FLUX.2 dev (D305, .docs/proto05/15-the-qwen-family.md §2): the eight keyframes, people, clay and bookshop of T2 and
wave 3 made again with 2.1, its fast LoRA, its control model, LanPaint and the three camera and story LoRAs. Core nodes and the pinned LanPaint only.

  a  from words                      b  with basis pictures             c  over the clay (control model · coloured clay as image 1)
  d  inside a mask, and wider        e  edits by words                  f  the camera (Multiple Angles · AnyAngle)        g  the next picture

Marks: 15 §2, written before the first run. An engine of its own, one job after another; it stops at the first fault of the card (D97).

  orchestrator/.venv/Scripts/python.exe engine/spikes/t6_qwen21.py list
  … run a_1_base c_1_depth …     (names or their beginnings; what is made already is left out unless --again)
  … sheet NAME a_ b_1            (the made pictures whose names begin so, side by side)
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "engine" / "spikes"), str(REPO / "orchestrator"), str(REPO / "scripts")]
OUTS = REPO / "engine" / "spikes" / "out"
OUT, T2, W5 = OUTS / "t6", OUTS / "t2", OUTS / "w5"
# The clay with the models' own hands and feet (D296), drawn by t6_clay.py, and FLUX.2 dev's pictures over the same arrangements (2026-12-30). T2's own
# clay is older: fitted hands and torn sleeves, which a model copies. The first pictures of this trial were made from it and are in made_oldclay/.
CLAY = OUT / "clay_rig" / "clay"
DEV = {n: OUTS / "w2f" / "made" / f"{n}_{'D' if n == 5 else 'C'}.png" for n in range(1, 9)}      # 5_C has the old man twice
MADE, SRC, STATE = OUT / "made", OUT / "src", OUT / "state"
RESULTS = OUT / "results.json"
SEED = 20261228                                                                # T2's
SIZE = (1280, 720)
MODEL, TE, VAE = "qwen_image_2.1_bf16.safetensors", "qwen3vl_8b_int8_convrot.safetensors", "qwen_image_2.1_vae_bf16.safetensors"
FAST, CONTROL = "qwen_image_2.1_turbo_lora_avg_rank_178_bf16.safetensors", "qwen_image_2.1_fun_controlnet_union_bf16.safetensors"
ANGLES, ANY, NEXT = "qwen_image_2.1_multiple_angles_v2.safetensors", "qwen_image_2.1_any_angle.safetensors", "qwen_image_2.1_next_scene.safetensors"
RED, GREEN, PURPLE = (255, 26, 26), (0, 179, 52), (159, 26, 255)               # her, him and the pump in T2's outlines


def node(cls: str, **i) -> dict:
    return {"class_type": cls, "inputs": i}


def graph(words: str, up, pics: list[Path] = (), size: tuple[int, int] | None = SIZE, seed: int = SEED, steps: int = 25, cfg: float = 1.0, loras: list[tuple[str, float]] = (),
          budget: int = 1024, control: dict | None = None, paint: Path | None = None, mask: Path | None = None, neg: str = "", start: Path | None = None, denoise: float = 1.0) -> dict:
    """`size` None: the first picture's own size, which is how the model edits. `control`: image / inpaint / mask / strength / end of the control model.
    `paint`: LanPaint inside `mask` of this picture. `start` / `denoise`: on from a picture, the schedule's last part."""
    g = {"1": node("UNETLoader", unet_name=MODEL, weight_dtype="default"), "2": node("CLIPLoader", clip_name=TE, type="qwen_image", device="default"),
         "3": node("VAELoader", vae_name=VAE)}
    model = ["1", 0]
    for i, (name, strength) in enumerate(loras):
        g[f"l{i}"] = node("LoraLoaderModelOnly", model=model, lora_name=name, strength_model=strength)
        model = [f"l{i}", 0]
    g["enc"] = node("TextEncodeQwenImage21", clip=["2", 0], prompt=words, negative_prompt=neg, vae=["3", 0], resolution=budget)
    for i, p in enumerate(pics, 1):
        g[f"p{i}"] = node("LoadImage", image=up(p))
        g["enc"]["inputs"][f"images.image_{i}"] = [f"p{i}", 0]
    if control:
        g["cp"] = node("ModelPatchLoader", name=CONTROL)
        c = {"model": model, "model_patch": ["cp", 0], "vae": ["3", 0], "strength": control.get("strength", 1.0), "start_percent": 0.0, "end_percent": control.get("end", 1.0)}
        for k in ("image", "inpaint_image"):
            if control.get(k):
                g[f"c_{k}"] = node("LoadImage", image=up(control[k]))
                c[k] = [f"c_{k}", 0]
        if control.get("mask"):
            g["c_mask"] = node("LoadImageMask", image=up(control["mask"]), channel="red")
            c["mask"] = ["c_mask", 0]
        g["ctl"] = node("ZImageFunControlnet", **c)
        model = ["ctl", 0]
    if paint:
        g["src"], g["msk"] = node("LoadImage", image=up(paint)), node("LoadImageMask", image=up(mask), channel="red")
        g["lat"] = node("LanPaint_ImageEncode", image=["src", 0], vae=["3", 0], mask=["msk", 0])
        g["ks"] = node("LanPaint_KSampler", model=model, seed=seed, steps=steps, cfg=cfg, sampler_name="euler", scheduler="simple", positive=["enc", 0], negative=["enc", 1],
                       latent_image=["lat", 0], denoise=1.0, LanPaint_NumSteps=5, LanPaint_PromptMode="Image First", LanPaint_Info="", Inpainting_mode="🖼️ Image Inpainting")
        g["dec"] = node("LanPaint_ImageDecode", samples=["ks", 0], vae=["3", 0], image=["src", 0], mask=["msk", 0], blend_overlap=9)
    else:
        latent = ["enc", 2]
        if size:
            g["lat"] = node("EmptyLatentImage", width=size[0], height=size[1], batch_size=1)
            latent = ["lat", 0]
        if start:
            g["from"], g["lat"] = node("LoadImage", image=up(start)), node("VAEEncode", pixels=["from", 0], vae=["3", 0])
            latent = ["lat", 0]
        g["ks"] = node("KSampler", model=model, seed=seed, steps=steps, cfg=cfg, sampler_name="euler", scheduler="simple", positive=["enc", 0], negative=["enc", 1], latent_image=latent, denoise=denoise)
        g["dec"] = node("VAEDecode", samples=["ks", 0], vae=["3", 0])
    g["out"] = node("SaveImage", images=["dec", 0], filename_prefix="t6/x")
    return g


# ---- the sources, cut once ------------------------------------------------------------------------------------------------------------------
def sources() -> None:
    """Pictures for the masks, 1280 × 704 (sides of 32, so nothing is moved by a resize), their masks, and two wider canvases."""
    import numpy as np
    from PIL import ImageFilter
    SRC.mkdir(parents=True, exist_ok=True)
    cut = lambda im: im.crop((0, 8, 1280, 712))  # noqa: E731
    pic = lambda n: cut(Image.open(DEV[n]).convert("RGB"))  # noqa: E731

    def outline(n: int, colour, grow: int) -> Image.Image:
        a = np.asarray(cut(Image.open(CLAY / f"{n}_mask.png").convert("RGB"))).astype(int)
        return Image.fromarray(((abs(a - np.array(colour)).sum(2) < 24) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * grow + 1))
    for n in (1, 5, 7):
        pic(n).save(SRC / f"pic_{n}.png")
    outline(1, GREEN, 20).save(SRC / "m_man.png")
    outline(7, PURPLE, 24).save(SRC / "m_pump.png")
    m = np.asarray(outline(1, GREEN, 12)).copy(); m[:170] = 0; m[490:] = 0          # his jumper: from the shoulders to the hips
    Image.fromarray(m).save(SRC / "m_jumper.png")
    m = Image.new("L", (1280, 704)); ImageDraw.Draw(m).rectangle((560, 330, 760, 590), fill=255); m.save(SRC / "m_floor.png")
    for n in (5, 1):                                                              # wider: the picture in the middle, 256 more at each side
        w = Image.new("RGB", (1792, 704), (127, 127, 127)); w.paste(pic(n), (256, 0)); w.save(SRC / f"wide_{n}.png")
        m = Image.new("L", (1792, 704), 255); ImageDraw.Draw(m).rectangle((256, 0, 1535, 703), fill=0); m.save(SRC / "m_sides.png")


def fit(p: Path, side: int, crop: bool = False) -> Path:
    """A copy of about side × side pixels with sides of 32, which the text node then leaves alone (budget 0). `crop`: cut 1280 × 720 to 704 instead of scaling it."""
    SRC.mkdir(parents=True, exist_ok=True)
    out = SRC / f"{p.stem}_{'cut' if crop else side}.png"
    if not out.exists():
        im = Image.open(p).convert("RGB")
        if crop:
            im = im.crop((0, 8, 1280, 712))
        else:
            r = (side * side / (im.width * im.height)) ** 0.5
            im = im.resize((max(32, round(im.width * r / 32) * 32), max(32, round(im.height * r / 32) * 32)), Image.LANCZOS)
        im.save(out)
    return out


# ---- the jobs ---------------------------------------------------------------------------------------------------------------------------------
def jobs() -> dict[str, dict]:
    import t2_consistency_rig as t2
    shots = {x["n"]: x for x in t2.SHOTS}
    said = {n: t2.words(x) for n, x in shots.items()}
    B, C, F = T2 / "basis", CLAY, (FAST, 1.0)
    file = {**{k: B / f"{k}.png" for k in ("a_front", "a_face", "a_back", "b_close", "b_back", "pump")}, "b_front": B / "b_front_1.png"}
    key = lambda n: DEV[n]  # noqa: E731
    j: dict[str, dict] = {}

    def basis(n: int, first: int, room: int = 9) -> tuple[list[Path], str]:
        """T2's own choice of basis pictures and its notes, said the way 2.1 is asked: <image1>."""
        x = shots[n]
        whole = [f"{w}_back" if t2.BEHIND.get(n) == w else f"{w}_front" for w in x["who"]]
        names = whole + (["pump"] if x["pump"] else []) + ["place"] + [{"a": "a_face", "b": "b_close"}[w] for w in x["who"] if t2.BEHIND.get(n) != w]
        if n == 5:
            names = ["b_close", "b_front", "place"]
        names = names[:room]
        note = " ".join(f"<image{first + i}> shows {t2.NOTE[k]}." for i, k in enumerate(names))
        return [B / f"place_{n}.png" if k == "place" else file[k] for k in names], note
    for n in (1, 2, 3, 4, 5, 7):
        j[f"a_{n}_base"] = dict(words=said[n])
        j[f"a_{n}_fast"] = dict(words=said[n], loras=[F], steps=8)
    j["a_1_2k"] = dict(words=said[1], size=(2560, 1440))
    j["a_1_40"] = dict(words=said[1], steps=40)
    for n in range(1, 9):
        pics, note = basis(n, 1)
        j[f"b_{n}"] = dict(words=f"{said[n]} {note} Keep their faces and clothes exactly.", pics=pics)
        j[f"b_{n}_fast"] = dict(words=f"{said[n]} {note} Keep their faces and clothes exactly.", pics=pics, loras=[F], steps=8)
        j[f"c_{n}_depth"] = dict(words=f"{said[n]} {note} Keep their faces and clothes exactly.", pics=pics, control={"image": C / f"{n}_depth.png", "strength": 0.8})
        pics, note = basis(n, 2)
        lead = ("Render <image1> as a finished cinematic photograph. <image1> is a rough 3D arrangement of this exact shot on a plain grey ground: keep its camera, framing and every "
                "figure's pose, position and size exactly; nothing stays grey.")
        j[f"c_{n}_colour"] = dict(words=f"{lead} {said[n]} {note} Faces, hair and clothes come from these pictures.", pics=[C / f"{n}_colour.png", *pics])
        # The new picture must have the clay's own size, or it shifts (the engine's note at TextEncodeQwenImage21): `colour` asked for another one.
        after = f"{lead} {said[n]} {note} Faces, hair and clothes come from these pictures."
        lean = [fit(C / f"{n}_colour.png", 0, crop=True), *(fit(x, 640) for x in pics)]
        j[f"c_{n}_same"] = dict(words=after, pics=[C / f"{n}_colour.png", *pics], size=None)
        j[f"c_{n}_lean"] = dict(words=after, pics=lean, budget=0, size=None)
        j[f"c_{n}_lean_fast"] = dict(words=after, pics=lean, budget=0, size=None, loras=[F], steps=8)
        # Given at its own size the clay is a picture to edit: people and poses stay, and so does the grey ground. Asked for as an edit, and the depth as the only guide:
        spot = next(i for i, x in enumerate(pics, 2) if x.stem.startswith("place"))
        j[f"c_{n}_edit"] = dict(words=f"Replace the plain grey ground of <image1> with the real bookshop of <image{spot}>, seen from <image1>'s camera, and turn the figures into real people. Everybody "
                                f"keeps their place, size and pose from <image1> exactly. {said[n]} {note}", pics=lean, budget=0, size=None)
        few, says = basis(n, 1)
        guide = dict(words=f"{said[n]} {says} Keep their faces and clothes exactly.", pics=[fit(x, 640) for x in few], budget=0, size=(1280, 704), control={"image": fit(C / f"{n}_depth.png", 0, crop=True), "strength": 0.8})
        j[f"c_{n}_guide"] = guide
        j[f"c_{n}_guide_fast"] = {**guide, "loras": [F], "steps": 8}
        j[f"c_{n}_both"] = dict(words=f"{lead} {said[n]} {note} Faces, hair and clothes come from these pictures.", pics=[C / f"{n}_colour.png", *pics],
                                control={"image": C / f"{n}_depth.png", "strength": 0.6, "end": 0.6})
    j["c_1_pose"] = dict(words=said[1], control={"image": C / "1_pose.png", "strength": 0.9})
    for d in (30, 55):                                                             # Refine: on from a fast picture, a third and half of the way
        j[f"h_ref_{d}"] = dict(words=said[3], start=MADE / "a_3_fast.png", denoise=d / 100)
        # Harsh and too contrasty: made with the very seed of the picture it goes on from, so the same noise twice? With another seed, and with the fast LoRA:
        j[f"hs_ref_{d}"] = {**j[f"h_ref_{d}"], "seed": SEED + 3}
        j[f"hs_ref_{d}_fast"] = {**j[f"hs_ref_{d}"], "loras": [F], "steps": 8}
    for d in (65, 80):                                                             # the clay painted over (loom2's second way with it)
        j[f"h_over_{d}"] = dict(words=said[1], start=C / "1_colour.png", denoise=d / 100)
    masks = {"man": (1, "m_man", "The old man in <image1> becomes a tall bald man in a dark blue suit, in the same place.", "a tall bald man in a dark blue suit"),
             "jumper": (1, "m_jumper", "The old man's yellow jumper in <image1> becomes a dark green wool coat with brass buttons.", None),
             "pump": (7, "m_pump", "The petrol pump in <image1> is gone; the table, the window and the shop's floor are seen there.", None),
             "clock": (1, "m_floor", "A tall antique grandfather clock stands on the floor in the middle of the shop in <image1>.", None)}
    whole = {"man": said[1].replace(t2.WHO["b"], "a tall bald man in a dark blue suit"), "jumper": said[1].replace("a thick mustard yellow knitted jumper", "a dark green wool coat with brass buttons"),
             "pump": said[7].replace("In the middle an old red petrol pump. ", ""), "clock": said[1] + " Between them stands a tall antique grandfather clock."}
    for k, (n, m, w, _) in masks.items():
        j[f"d_{k}_lan"] = dict(words=w, pics=[SRC / f"pic_{n}.png"], budget=0, paint=SRC / f"pic_{n}.png", mask=SRC / f"{m}.png", steps=20, cfg=4.0)
        j[f"d_{k}_ctl"] = dict(words=whole[k], size=(1280, 704), control={"inpaint_image": SRC / f"pic_{n}.png", "mask": SRC / f"{m}.png"})
    for n in (5, 1):
        j[f"d_wide{n}_lan"] = dict(words="A wider view of <image1>: the bookshop goes on to the left and to the right, shelves full of old books, warm lamp light.", pics=[SRC / f"wide_{n}.png"], budget=0,
                                   paint=SRC / f"wide_{n}.png", mask=SRC / "m_sides.png", steps=20, cfg=4.0)
        j[f"d_wide{n}_ctl"] = dict(words=said[n], size=(1792, 704), control={"inpaint_image": SRC / f"wide_{n}.png", "mask": SRC / "m_sides.png"})
    for k, n, w in (("night", 1, "Make it night: all lamps off but the one on the left, cold moonlight from above. Everything and everybody else stays as in <image1>."),
                    ("hood", 1, "The young woman in <image1> has taken her hood off, her long dark hair is seen. Everything else stays the same."),
                    ("nopump", 7, "Take the red petrol pump out of <image1>. Everything else stays the same."),
                    ("cup", 5, "The old man in <image1> holds a steaming white cup of tea in his right hand. Everything else stays the same."),
                    ("rain", 6, "Rain runs down the window in <image1> and the street outside is dark and wet. Everything else stays the same."),
                    ("pencil", 8, "Turn <image1> into a pencil storyboard sketch with grey shading. Keep the composition.")):
        j[f"e_{k}"] = dict(words=w, pics=[key(n)], size=None)
    turn = {"right": "right side view, eye-level shot", "back": "back view, eye-level shot", "quarter": "front-left quarter view, eye-level shot", "high": "front view, high-angle shot"}
    for k, p in {"her": file["a_front"], "him": file["b_front"], "pump": file["pump"], "shop": W5 / "empty.png", "key": key(1)}.items():
        for t in (("right", "back", "high") if k in ("her", "him") else ("back", "high") if k == "pump" else ("quarter", "high")):
            j[f"f_{k}_{t}"] = dict(words=f"<mva> {turn[t]}", pics=[p], size=None, loras=[(ANGLES, 1.0)])
    # Whose right is the "right side view"? In f_ it was hers, but his left. The pump's hose hangs at one side, so it cannot be mistaken; and does the fast LoRA turn too?
    for k, p in {"her": file["a_front"], "him": file["b_front"], "pump": file["pump"]}.items():
        for deg, say in ((90, "right side view"), (270, "left side view"), (60, "front-right quarter view"), (300, "front-left quarter view")):
            j[f"x_{k}_{deg}"] = dict(words=f"<mva> {say}, eye-level shot", pics=[p], size=None, loras=[(ANGLES, 1.0)], seed=SEED + 7)
        j[f"x_{k}_90_fast"] = dict(words="<mva> right side view, eye-level shot", pics=[p], size=None, loras=[(ANGLES, 1.0), F], steps=8, seed=SEED + 7)
    for n, back in ((3, ["a_back", "b_front"]), (4, ["a_front", "b_front"])):
        room, people = W5 / "made" / f"room_{n}_0_clay.png", [file[x] for x in back]
        j[f"f_any_{n}"] = dict(words="Change the camera angle from <image2> to <image1>.", pics=[room, W5 / "empty.png"], size=None, loras=[(ANY, 1.0)], cfg=3.0)
        j[f"f_any_{n}_who"] = dict(words="Change the camera angle from <image2> to <image1>. The woman is the one in <image3>, the old man the one in <image4>.",
                                   pics=[room, W5 / "empty.png", *people], size=None, loras=[(ANY, 1.0)], cfg=3.0)
        j[f"f_plain_{n}_who"] = dict(words="Render <image1> as a finished cinematic photograph of the shop in <image2>, seen from <image1>'s camera; nothing stays grey. The woman is the one in <image3>, "
                                     "the old man the one in <image4>.", pics=[room, W5 / "empty.png", *people], size=None)
    steps = ["Next Scene: The camera moves in to a close-up of the old man, who looks worried.", "Next Scene: Cut to the young woman, she turns away and walks towards the door.",
             "Next Scene: The camera pulls back to a wide shot from above; the old man is alone in the shop.", "Next Scene: Cut to the street outside at night, the woman walks past the lit shop window."]
    for i, w in enumerate(steps, 1):
        j[f"g_{i}"] = dict(words=w, pics=[key(1) if i == 1 else MADE / f"g_{i - 1}.png"], size=None, loras=[(NEXT, 0.7)])
        j[f"g_{i}_plain"] = dict(words=w, pics=[key(1) if i == 1 else MADE / f"g_{i - 1}_plain.png"], size=None)
        if i == 2:                                                             # the same seed twice, but the new picture at another size: does it burn too?
            j["gs_2_small"] = dict(words=w, pics=[MADE / "g_1_plain.png"], size=(1024, 576))
            j["gs_2_fast"] = dict(words=w, pics=[MADE / "g_1_plain.png"], size=None, loras=[F], steps=8)
        # The first four burnt from the second on: each took the picture before it, made from the same seed. Again with a seed of its own each:
        j[f"n_{i}"] = dict(words=w, pics=[key(1) if i == 1 else MADE / f"n_{i - 1}.png"], size=None, loras=[(NEXT, 0.7)], seed=SEED + i)
        j[f"n_{i}_plain"] = dict(words=w, pics=[key(1) if i == 1 else MADE / f"n_{i - 1}_plain.png"], size=None, seed=SEED + i)
    # The first masks were cut from the clay, but dev's old man stands further left: his arm, hand and shoe stayed outside. Outlined on the picture itself, and a
    # place for the clock as tall as a clock (masks drawn by hand on 2026-12-31):
    for k, text in (("man", "man"), ("jumper", "jumper"), ("clock", "clock")):
        w = masks[k][2]
        j[f"r_{k}_ctl"] = dict(words=whole[text], size=(1280, 704), control={"inpaint_image": SRC / "pic_1.png", "mask": SRC / f"m2_{k}.png"})
        j[f"r_{k}_ctl_fast"] = {**j[f"r_{k}_ctl"], "loras": [F], "steps": 8}
        j[f"r_{k}_lan"] = dict(words=w, pics=[SRC / "pic_1.png"], budget=0, paint=SRC / "pic_1.png", mask=SRC / f"m2_{k}.png", steps=20, cfg=4.0)
    # As loom2's Inpaint is asked: words for the marked part alone, and somebody of the cast made again there from their basis pictures, with the open picture
    # handed over as image 1 or not.
    at = lambda k: dict(size=(1280, 704), budget=0, control={"inpaint_image": SRC / "pic_1.png", "mask": SRC / f"m2_{k}.png"})  # noqa: E731
    him = [fit(file["b_front"], 640), fit(file["b_close"], 640)]
    j["r_man_short"] = dict(words="a tall bald man in a dark blue suit", **at("man"))
    j["r_clock_short"] = dict(words="a tall antique grandfather clock", **at("clock"))
    j["r_him_short"] = dict(words="The old man of <image1> looks down into an open book he holds in both hands. <image2> shows his face.", pics=him, **at("man"))
    j["r_him_with"] = dict(words="The old man of <image2> looks down into an open book he holds in both hands. <image3> shows his face. Everything else is as in <image1>.",
                           pics=[SRC / "pic_1.png", *him], **at("man"))
    j["r_him_with_fast"] = {**j["r_him_with"], "loras": [F], "steps": 8}
    # The clay holding by less than its depth: its poses alone, half as strongly, and a sketch by hand alone (wave 4's kitchen), its lines white on black or as drawn.
    for n in (1, 2):
        j[f"k_{n}_pose"] = {**j[f"c_{n}_guide_fast"], "control": {"image": fit(C / f"{n}_pose.png", 0, crop=True), "strength": 0.8}}
    # 7 lost her raised arms and 8 its whole arrangement at 0.8 by depth: by poses, by depth harder, and by depth with the pictures left out (do they pull it away?).
    for n in (7, 8):
        g = j[f"c_{n}_guide_fast"]
        j[f"kk_{n}_pose"] = {**g, "control": {"image": fit(C / f"{n}_pose.png", 0, crop=True), "strength": 0.8}}
        j[f"kk_{n}_pose_full"] = {**g, "control": {"image": fit(C / f"{n}_pose.png", 0, crop=True), "strength": 1.2}}
        j[f"kk_{n}_depth_full"] = {**g, "control": {**g["control"], "strength": 1.2}}
        j[f"kk_{n}_depth_bare"] = dict(words=said[n], size=(1280, 704), loras=[F], steps=8, control=g["control"])
    j["k_2_half"] = {**j["c_2_guide_fast"], "control": {**j["c_2_guide_fast"]["control"], "strength": 0.4}}
    sketch = "A woman in a long red coat stands beside a round wooden table in the old kitchen of a lighthouse at dusk, a lamp hangs above the table, a window looks out on the sea. Cinematic photograph."
    for k in ("white", "black"):
        j[f"k_lines_{k}"] = dict(words=sketch, size=(1280, 704), loras=[F], steps=8, control={"image": SRC / f"lines_{k}.png", "strength": 0.8})
    # Held at 0.8 to the end, the woman of a rough sketch became the red shape that was drawn. Softer, and only for the first steps:
    for k, (strength, end) in {"half": (0.4, 1.0), "early": (0.8, 0.3), "mid": (0.6, 0.5)}.items():
        j[f"ks_lines_{k}"] = {**j["k_lines_white"], "control": {"image": SRC / "lines_white.png", "strength": strength, "end": end}}
    # 0.6 for half of the steps gave a person where the drawing had a shape: with other seeds, and a second rough drawing, before it is a default of loom2's.
    two = "Two old friends sit facing each other at a small table in a railway dining car at night, an open door behind them. Cinematic photograph."
    for s in (1, 2):
        for d, words, lines in (("a", sketch, "lines_white"), ("b", two, "lines2_white"), ("c", two, "lines2_onblack")):      # b by mistake black on white; loom2 sends white on black
            for k, (strength, end) in {"full": (0.8, 1.0), "early": (0.8, 0.5), "mid": (0.6, 0.5)}.items():
                j[f"kl_{d}{s}_{k}"] = dict(words=words, size=(1280, 704), loras=[F], steps=8, seed=SEED + s, control={"image": SRC / f"{lines}.png", "strength": strength, "end": end})
    # With basis pictures 0.8 loses raised arms and 1.2 the place around everybody: between the two, and 1.2 for the first half only.
    for n in (7, 8):
        for k, (strength, end) in {"one": (1.0, 1.0), "early": (1.2, 0.5)}.items():
            j[f"kn_{n}_{k}"] = {**j[f"c_{n}_guide_fast"], "control": {**j[f"c_{n}_guide_fast"]["control"], "strength": strength, "end": end}}
    return j


# ---- running them -----------------------------------------------------------------------------------------------------------------------------
def kept() -> dict:
    return json.loads(RESULTS.read_text(encoding="utf-8")) if RESULTS.exists() else {}


def follow(server: str, client: str, spent: dict[str, float]) -> None:
    """Seconds in each node of the running job, from the engine's own messages."""
    from websockets.sync.client import connect
    at, since = None, 0.0
    try:
        with connect(f"ws://{server}/ws?clientId={client}", max_size=None) as ws:
            for m in ws:
                if isinstance(m, bytes):
                    continue
                m = json.loads(m)
                if m.get("type") == "executing":
                    if at:
                        spent[at] = spent.get(at, 0.0) + time.time() - since
                    at, since = m["data"].get("node"), time.time()
    except Exception:                                                              # the engine was stopped
        return


def run(which: list[str], again: bool) -> None:
    import io
    from e12_angles import Engine
    from loom2.engine.follow import gpu_fault
    from m1_acceptance import port_busy
    all_, done = jobs(), kept()
    todo = [k for w in which for k in all_ if (k == w or k.startswith(w + "_")) and (again or k not in done)]
    todo = list(dict.fromkeys(todo))
    if not todo:
        raise SystemExit("nothing to make")
    if any(port_busy(p) for p in (8188, 8766, 8799)):
        raise SystemExit("the engine or loom2 is running: one GPU job at a time (rule 10)")
    MADE.mkdir(parents=True, exist_ok=True)
    if not (SRC / "m_sides.png").exists():
        sources()
    ask = [sys.executable, "-m", "loom2.engine.supervisor", "--argv", "--state", str(STATE)]
    launch = json.loads(subprocess.run(ask, capture_output=True, text=True, cwd=REPO, check=True).stdout.strip().splitlines()[-1])
    log = OUT / f"engine_{time.strftime('%H%M')}.log"
    with log.open("w", encoding="utf-8") as f:
        p = subprocess.Popen(launch["argv"], cwd=launch["cwd"], env={**os.environ, **launch["env"]}, stdout=f, stderr=subprocess.STDOUT)
    print(f"{time.strftime('%H:%M:%S')} engine {p.pid}: {len(todo)} pictures", flush=True)
    low = {"free": 1e18, "total": 0.0}

    def watch() -> None:
        while p.poll() is None:
            try:
                d = e.http.get("/system_stats").json()["devices"][0]
                low["free"], low["total"] = min(low["free"], d["vram_free"]), d["vram_total"]
            except Exception:
                pass
            time.sleep(1)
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
        threading.Thread(target=watch, daemon=True).start()
        spent: dict[str, float] = {}
        threading.Thread(target=follow, args=(e.server, e.client_id, spent), daemon=True).start()
        for k in todo:
            low["free"] = 1e18
            spent.clear()
            spec = dict(all_[k])
            h, wall, secs = e.run(graph(spec.pop("words"), e.upload, **spec), timeout=1500)
            said = log.read_text(encoding="utf-8", errors="replace")
            if gpu_fault(said) or p.poll() is not None:
                raise SystemExit(f"{k}: THE CARD FAULTED, stopped here: see {log}")
            err = next((m[1] for m in h["status"].get("messages", []) if m[0] == "execution_error"), None)
            if err:
                print(f"  {k}: {err.get('node_type')}: {err.get('exception_message', '').strip()[:400]}", flush=True)
                raise SystemExit(1)
            o = h["outputs"]["out"]["images"][0]
            r = e.http.get("/view", params={"filename": o["filename"], "subfolder": o.get("subfolder", ""), "type": o.get("type", "output")})
            im = Image.open(io.BytesIO(r.content))
            clear = min(im.getchannel("A").getextrema()) if im.mode == "RGBA" else None
            im.convert("RGB").save(MADE / f"{k}.png")
            done[k] = {"s": round(secs, 1), "gb": round((low["total"] - low["free"]) / 1e9, 1) if low["total"] else None, "size": im.size, "alpha_min": clear, "nodes": {n: round(s, 1) for n, s in spent.items() if s >= 0.5}, "at": time.strftime("%Y-%m-%d %H:%M")}
            RESULTS.write_text(json.dumps(done, indent=1), encoding="utf-8")
            print(f"  {time.strftime('%H:%M:%S')} {k:18} {secs:6.1f} s  {done[k]['gb']} GB  {im.size} {'' if clear is None else f'alpha from {clear}'}  {done[k]['nodes']}", flush=True)
    finally:
        p.terminate()
        p.wait(30)
        print(f"{time.strftime('%H:%M:%S')} engine stopped", flush=True)


def sheet(name: str, which: list[str], cols: int, wide: int) -> None:
    have = [Path(w) if w.endswith(".png") else None for w in which]
    fs = [f for w, h in zip(which, have) for f in ([h] if h else [MADE / f"{k}.png" for k in jobs() if (k == w or k.startswith(w + "_")) and (MADE / f"{k}.png").exists()])]
    done, tiles = kept(), []
    for f in fs:
        im = Image.open(f).convert("RGB")
        im = im.resize((wide, round(im.height * wide / im.width))) if im.width >= im.height else im.resize((round(im.width * wide * 0.75 / im.height), round(wide * 0.75)))
        t = Image.new("RGB", (wide, im.height + 20), (24, 24, 24)); t.paste(im, ((wide - im.width) // 2, 20))
        r = done.get(f.stem) if f.parent == MADE else None
        ImageDraw.Draw(t).text((6, 4), f"{f.stem}{'  ' + str(r['s']) + ' s' if r else '  (before)'}", fill=(235, 235, 235))
        tiles.append(t)
    rows = [tiles[i:i + cols] for i in range(0, len(tiles), cols)]
    page = Image.new("RGB", (wide * cols, sum(max(t.height for t in r) for r in rows)), (0, 0, 0)); y = 0
    for r in rows:
        for i, t in enumerate(r):
            page.paste(t, (i * wide, y))
        y += max(t.height for t in r)
    page.save(OUT / f"{name}.jpg", quality=88)
    print(OUT / f"{name}.jpg", page.size)


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("what", choices=["list", "run", "sheet"])
    a.add_argument("names", nargs="*")
    a.add_argument("--again", action="store_true")
    a.add_argument("--cols", type=int, default=3)
    a.add_argument("--wide", type=int, default=640)
    o = a.parse_args()
    if o.what == "list":
        print(*jobs(), sep="  ")
    elif o.what == "run":
        run(o.names, o.again)
    else:
        sheet(o.names[0], o.names[1:], o.cols, o.wide)
