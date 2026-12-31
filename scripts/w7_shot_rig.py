"""D304 (the Shot room): the screens on real keyframes. Starts the orchestrator on a scratch copy an earlier rig made (w5: six keyframes with
their clay), takes the pictures with a hidden browser that draws on the processor, and stops it again; no job is started and no model runs.

    python scripts/w7_shot_rig.py look
    … clips     wave 4b on the card (14-the-shot.md §4): two neighbouring keyframes of the bookshop, 5 s, on each of the three models that hold pictures
                at frames, one seed, one job at a time. The second keyframe is the first one changed, as a storyboard would have it: the camera and the
                people stay, he points at the shelves. Mark, written before: on at least two of the three both keyframes are reached at their moments,
                the people stay the same people, and there is no cut between them. Seconds and memory are noted
    … ways      step 4c on the card (§4): one clip for each of the other ways on the same shot, then 4b's three models on another seed, for their memory. Mark,
                written before: it begins with its keyframe and what the words say happens; the end picture is reached on the last image; the camera's move
                is seen all through; both people of the cast are known from their pictures; no cut in any of them
    … along     step 4e (T5): what two shots' clay gives their clips to follow, drawn on the processor and looked at before a clip is made. The first is 4b's
                shot: its second keyframe gets the first one's clay, with its people's poses read from its picture (on the card, seconds). The second rises
                from behind her to above both of them
    … follow    T5 on the card: from each of the two, a clip on the clay's depth with every keyframe held at its moment, and one with only the first held;
                the same words, size and seed. Mark, written before: with every keyframe held both are reached at their moments, and everybody keeps one
                body throughout; without the second it is seen whether the clay alone carries the movement there
    … graph     step 4f: the shot opened as a graph, with a clip that begins with the last image of the clay's clip, not made yet
    … onward    4f on the card: that clip. Mark, written before: it begins with that very image, the same two people go on, no cut at the seam
    … lines     step 4e's picture from what is drawn: a sketch by hand on an empty clay, and a cat drawn into the clay of the keyframe from above, both drawn
                with the mouse in a hidden browser; the pictures are asked for in the form and left waiting
    … paint     those pictures on the card, one at a time. Mark, written before: what is drawn stands in the picture where its lines are, and no line is left
                over; with the clay together, the two people stand as in the clay as well
    … sentence  FLUX.2 dev left scribbles round the people beside a cat put rightly where it was drawn. Chance, or the sentence? Three sentences on three seeds,
                on both models (`sentence klein` runs those of one model). Rule, written before: a sentence becomes the default only if it leaves no line on
                either model, with everybody still in their places
    … read      the numbers and the sheets of the clips that are there
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time

import t2_consistency_rig as t2

SPIKES = t2.ROOT / "engine" / "spikes" / "out"
OUT = SPIKES / "w7"


MODELS = ["ltx23-distilled-fp8", "ltx25-distilled-bf16", "minimax-h3-fl2va-fp8"]
SEED, FPS, FRAMES, SECOND = 20261231, 24, 120, 84                    # the second keyframe stands at 3.5 s, and holds until 5 s
STATE, WAYS = OUT / "clips.json", OUT / "ways.json"
FIRST = "ast_3d97c59e"
CHANGE = ("Keep image 1 as it is: the same photograph, the same camera, the same bookshop, the same two people in the same places and clothes. Only this is "
          "different: the old man has raised his left arm and points at the bookshelves on the right, and the woman has turned her head to look there")
WHOLE = "The camera stands still. Two people in an old second-hand bookshop, warm lamp light, calm natural movement"
BETWEEN = ["the old man lifts his arm and points at the books on the right while the woman turns her head to look there",
           "he holds the pose, she keeps looking at the shelves"]


def clips() -> int:
    api, had = t2.api, json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {}

    def keep(**kw) -> None:
        had.update(kw); STATE.write_text(json.dumps(had, indent=1), encoding="utf-8")
    if "second" not in had:
        print("the second keyframe", time.strftime("%H:%M"), flush=True)
        aid, j = t2.run(t2.dev(CHANGE, [FIRST], 1280, 720, seed=SEED))
        keep(second=aid, second_s=j.get("wall_s"))
        (OUT / "second.png").write_bytes(api("GET", f"/assets/{aid}/file", raw=True))
        (OUT / "first.png").write_bytes(api("GET", f"/assets/{FIRST}/file", raw=True))
        return 0                                                                   # it is looked at before a clip is made of it
    board = api("GET", "/board")
    by = {k["picture"]: k["id"] for k in board["keyframes"]}
    if had["second"] not in by:
        board = api("POST", "/board/keep", {"ids": [had["second"]]}); by = {k["picture"]: k["id"] for k in board["keyframes"]}
    a, b = by[FIRST], by[had["second"]]
    order = [k for k in board["board"]["order"] if k != b]; order.insert(order.index(a) + 1, b)
    api("PUT", "/board", {"order": order, "chapters": board["board"]["chapters"], "sizes": board["board"]["sizes"], "revision": board["board"]["revision"]})
    if "shot" not in had:
        for x in api("GET", "/board/shots")["shots"]:
            api("DELETE", f"/board/shots/{x['id']}")
        sid = api("POST", "/board/shots", {"keyframes": [a, b]})["shot"]["id"]
        api("PATCH", f"/board/shots/{sid}", {"time": {"fps": FPS, "frames": FRAMES, "moments": [{"keyframe": a, "frame": 0}, {"keyframe": b, "frame": SECOND}]}})
        w = api("POST", f"/board/shots/{sid}/ways", {"way": "keyframes"})
        keep(shot=sid, node=w["node"], graph=w["shot"]["graph"])
    for m in MODELS:
        if m in had:
            continue
        cap = api("GET", "/capabilities")["i2v"]["models"][m]
        g = api("GET", f"/graphs/{had['graph']}")
        n = next(x for x in g["nodes"] if x["id"] == had["node"])
        w, h = cap["geometry"]["tiers"]["draft"][:2]
        n["props"] = {**n["props"], "model_id": m, "preset": "draft" if "draft" in cap["presets"] else next(iter(cap["presets"])), "prompt_text": WHOLE, "gap_words": BETWEEN, "width": w, "height": h}
        api("PUT", f"/graphs/{g['id']}", {"graph": g, "base": g["revision"]})
        p = next(x for x in api("GET", f"/graphs/{g['id']}/plan")["nodes"] if x["id"] == had["node"])
        print(m, p.get("runs"), p.get("notes"), p.get("why"), time.strftime("%H:%M"), flush=True)
        jobs = {j["id"] for j in api("GET", "/jobs")["items"]}
        api("POST", f"/board/shots/{had['shot']}/ways/{had['node']}/make", {"seed": SEED})
        for _ in range(600):
            new = [j for j in api("GET", "/jobs")["items"] if j["id"] not in jobs]
            if new:
                break
            time.sleep(0.5)
        j = t2.wait(new[0]["id"])
        for _ in range(240):
            g = api("GET", f"/graphs/{had['graph']}"); takes = next(x for x in g["nodes"] if x["id"] == had["node"])["takes"]
            if len(takes) > sum(x in had for x in MODELS):
                break
            time.sleep(0.5)
        keep(**{m: {"clip": takes[-1]["outputs"]["out"]["clip_id"], "wall_s": j.get("wall_s"), "vram_gb": j.get("vram_peak_gb"), "runs": p.get("runs")}})
    return read()


ONE = "The old man lifts his arm and points at the books on the right, and the woman turns her head to look there. The camera stands still, warm lamp light"
PAN = "Two people stand in an old second-hand bookshop full of shelves, warm lamp light, they barely move"
CAST = "In an old second-hand bookshop full of shelves, in warm lamp light, the old man lifts his arm and points at the books on the right, and the woman turns her head to look there. Both are seen from head to foot, the camera stands still"


def ways() -> int:
    """One clip for each: (its name, the way, its settings, what it ends on). Then the three models of 4b on another seed."""
    from cr_acceptance import VramSampler
    api, had, vram = t2.api, json.loads(STATE.read_text(encoding="utf-8")), VramSampler()
    i2v = api("GET", "/capabilities")["i2v"]
    wan, cam = (next(k for k, m in sorted(i2v["models"].items(), key=lambda x: x[1]["order"]) if m["recipes"].get(f) and not m["recipes"].get("beats")) for f in ("flf", "camera"))
    size = lambda m: dict(zip(("width", "height"), i2v["models"][m]["geometry"]["tiers"]["draft"][:2]))  # noqa: E731
    a, b = (x["keyframe"] for x in next(s for s in api("GET", "/board/shots")["shots"] if s["id"] == had["shot"])["time"]["moments"][:2])
    todo = [("one_open", "one", {"model_id": wan, "prompt_text": ONE, **size(wan)}, None), ("one_ends", "one", {"model_id": wan, "prompt_text": ONE, **size(wan)}, b),
            ("one_camera", "one", {"model_id": cam, "prompt_text": PAN, "camera": {"move": "pan_left", "speed": 1.0}, **size(cam)}, None), ("cast", "cast", {"prompt_text": CAST}, None)]
    done = json.loads(WAYS.read_text(encoding="utf-8")) if WAYS.exists() else {}
    for name, way, props, end in todo + [(f"again_{m}", None, {"model_id": m, "prompt_text": WHOLE, "gap_words": BETWEEN, **size(m)}, None) for m in MODELS]:
        if name in done:
            continue
        nid = api("POST", f"/board/shots/{had['shot']}/ways", {"way": way, "keyframe": a})["node"] if way else had["node"]
        g = api("GET", f"/graphs/{had['graph']}"); n = next(x for x in g["nodes"] if x["id"] == nid)
        if way:
            n["props"] = {**n["props"], **props}
        else:
            m = i2v["models"][props["model_id"]]
            n["props"] = {**n["props"], **props, "preset": "draft" if "draft" in m["presets"] else next(iter(m["presets"]))}
        if end:
            g["nodes"].append({"id": f"end_{nid}", "kind": "keyframe", "props": {"keyframe": end}}); n["inputs"]["end"] = {"node": f"end_{nid}"}
        api("PUT", f"/graphs/{g['id']}", {"graph": g, "base": g["revision"]})
        p = next(x for x in api("GET", f"/graphs/{g['id']}/plan")["nodes"] if x["id"] == nid)
        print(name, p.get("runs"), p.get("notes"), p.get("why"), time.strftime("%H:%M"), flush=True)
        jobs, was = {j["id"] for j in api("GET", "/jobs")["items"]}, len(n.get("takes") or [])
        vram.mark()
        api("POST", f"/board/shots/{had['shot']}/ways/{nid}/make", {"seed": SEED + (0 if way else 1)})
        new: list = []
        for _ in range(600):
            new = [j for j in api("GET", "/jobs")["items"] if j["id"] not in jobs]
            if new:
                break
            time.sleep(0.5)
        j = t2.wait(new[0]["id"])
        takes: list = []
        for _ in range(240):
            takes = next(x for x in api("GET", f"/graphs/{had['graph']}")["nodes"] if x["id"] == nid)["takes"]
            if len(takes) > was:
                break
            time.sleep(0.5)
        done[name] = {"clip": takes[-1]["outputs"]["out"]["clip_id"], "wall_s": j.get("wall_s"), "vram_gb": round(vram.window(), 1), "runs": p.get("runs"), "pictures": n["props"].get("pictures")}
        WAYS.write_text(json.dumps(done, indent=1), encoding="utf-8")
        print("  ", done[name]["wall_s"], "s,", done[name]["vram_gb"], "GB", flush=True)
    return sheets(done)


ABOVE = "In an old second-hand bookshop full of shelves, warm lamp light. The camera begins behind the woman in the black raincoat and rises slowly until it looks down on her and the old man from above"
RISES = ["the camera rises over her shoulder and turns to look down while she turns to face the camera's side of the room, the old man stands by the shelves", "the camera stands still high above them, both look up"]
ALONG = OUT / "along.json"


def along_ready() -> None:
    """Both shots with nothing in the clay's way: keyframe 2 without clay but with its people read, and the second shot of keyframes 4 and 5."""
    api, board = t2.api, t2.api("GET", "/board")
    order, by = board["board"]["order"], {k["id"]: k for k in board["keyframes"]}
    shots = {s["name"]: s for s in api("GET", "/board/shots")["shots"]}
    if "Clay look" in shots:
        api("DELETE", f"/board/shots/{shots['Clay look']['id']}")
    if "Above" not in shots:
        ids = order[3:5]
        s = api("POST", "/board/shots", {"keyframes": ids, "name": "Above"})["shot"]
        api("PATCH", f"/board/shots/{s['id']}", {"time": {"fps": FPS, "frames": FRAMES, "moments": [{"keyframe": ids[0], "frame": 0}, {"keyframe": ids[1], "frame": SECOND}]}})
    second = by[order[1]]
    if not second["arrangement"]:
        j = t2.wait(api("POST", "/jobs", {"recipe": {"kind": "read_people", "picture": second["picture"], "lens_mm": 28}, "origin": {"suite": "generate", "surface": "read-people"}})["jobs"][0]["id"])
        print("the people of keyframe 2 read in", j.get("wall_s"), "s", flush=True)


def follow() -> int:
    """Six clips, one after the other: each shot with every keyframe held, with only the first, and with the second held half as strongly."""
    from cr_acceptance import VramSampler
    api, vram, done = t2.api, VramSampler(), json.loads(ALONG.read_text(encoding="utf-8")) if ALONG.exists() else {}
    shots = {s["name"]: s for s in api("GET", "/board/shots")["shots"]}
    for name, sid, whole, gaps in (("still", json.loads(STATE.read_text(encoding="utf-8"))["shot"], WHOLE, BETWEEN), ("above", shots["Above"]["id"], ABOVE, RISES)):
        s = next(x for x in shots.values() if x["id"] == sid)
        for hold in ("all", "first", "half"):
            key = f"{name}_{hold}"
            if key in done:
                continue
            g = api("GET", f"/graphs/{s['graph']}"); n = next(x for x in g["nodes"] if x["kind"] == "clip_from_depth")
            n["props"] = {**n["props"], "prompt": whole, "gap_words": gaps, "hold": "first" if hold == "first" else "all", "key_strength": 0.5 if hold == "half" else 1.0}
            api("PUT", f"/graphs/{g['id']}", {"graph": g, "base": g["revision"]})
            p = next(x for x in api("GET", f"/graphs/{g['id']}/plan")["nodes"] if x["id"] == n["id"])
            print(key, p.get("runs"), p.get("notes"), p.get("why"), time.strftime("%H:%M"), flush=True)
            jobs, was = {j["id"] for j in api("GET", "/jobs")["items"]}, len(n.get("takes") or [])
            vram.mark()
            api("POST", f"/board/shots/{sid}/ways/{n['id']}/make", {"seed": SEED})
            new: list = []
            for _ in range(600):
                new = [j for j in api("GET", "/jobs")["items"] if j["id"] not in jobs]
                if new:
                    break
                time.sleep(0.5)
            j = t2.wait(new[0]["id"])
            takes: list = []
            for _ in range(240):
                takes = next(x for x in api("GET", f"/graphs/{s['graph']}")["nodes"] if x["id"] == n["id"])["takes"]
                if len(takes) > was:
                    break
                time.sleep(0.5)
            done[key] = {"clip": takes[-1]["outputs"]["out"]["clip_id"], "wall_s": j.get("wall_s"), "vram_gb": round(vram.window(), 1), "runs": p.get("runs"), "keyframes": [m["keyframe"] for m in s["time"]["moments"]]}
            ALONG.write_text(json.dumps(done, indent=1), encoding="utf-8")
            print("  ", done[key]["wall_s"], "s,", done[key]["vram_gb"], "GB", flush=True)
    return beside(done)


def onward(make: bool) -> int:
    """A clip that begins with the last image of another: the two steps put into the shot's graph, and made when asked."""
    api, had = t2.api, json.loads(STATE.read_text(encoding="utf-8"))
    g = api("GET", f"/graphs/{had['graph']}")
    if not any(n["id"] == "onward" for n in g["nodes"]):
        first = next(n for n in g["nodes"] if n["id"] == had["node"])
        g["nodes"] += [{"id": "last", "kind": "frame", "props": {"index": FRAMES}, "inputs": {"frames": {"node": "clay"}}},
                       {"id": "onward", "kind": "picture_to_clip", "inputs": {"start": {"node": "last"}},
                        "props": {**{k: v for k, v in first["props"].items() if k in ("width", "height", "frames", "fps")}, "model_id": MODELS[0], "preset": "draft", "width": 1024, "height": 576,
                                  "prompt_text": "The old man lowers his arm and looks at the woman, she turns her head back to him. The camera stands still, warm lamp light, calm natural movement"}}]
        g = api("PUT", f"/graphs/{g['id']}", {"graph": g, "base": g["revision"]})
    if not make:
        return 0
    from cr_acceptance import VramSampler
    vram = VramSampler()
    p = next(x for x in api("GET", f"/graphs/{g['id']}/plan?apart=true")["nodes"] if x["id"] == "onward")
    print("onward", p.get("state"), p.get("runs"), p.get("why"), time.strftime("%H:%M"), flush=True)
    jobs = {j["id"] for j in api("GET", "/jobs")["items"]}
    vram.mark()
    api("POST", f"/board/shots/{had['shot']}/ways/onward/make", {"seed": SEED})
    new: list = []
    for _ in range(600):
        new = [j for j in api("GET", "/jobs")["items"] if j["id"] not in jobs]
        if new:
            break
        time.sleep(0.5)
    j = t2.wait(new[0]["id"])
    n: dict = {}
    for _ in range(240):
        nodes = {x["id"]: x for x in api("GET", f"/graphs/{had['graph']}")["nodes"]}; n = nodes["onward"]
        if n.get("takes"):
            break
        time.sleep(0.5)
    before = nodes["clay"]["takes"][-1]["outputs"]["out"]["clip_id"]
    return seam(before, n["takes"][-1]["outputs"]["out"]["clip_id"], j.get("wall_s"), round(vram.window(), 1))


def seam(one: str, two: str, wall: float | None, gb: float) -> int:
    """The last images of the first clip and the images of the second over its time, and how far they lie apart at the seam."""
    import io

    import numpy as np
    from PIL import Image, ImageDraw
    api = t2.api
    get = lambda c, i: Image.open(io.BytesIO(api("GET", f"/clips/{c}/frames/{i}.png", raw=True))).convert("RGB")  # noqa: E731
    a, b = api("GET", f"/clips/{one}"), api("GET", f"/clips/{two}")
    small = lambda im: np.asarray(im.resize((160, 90)).convert("L")).astype(float)  # noqa: E731
    at = float(np.abs(small(get(one, a["frames"] - 1)) - small(get(two, 0))).mean()); ims = [get(two, i) for i in range(b["frames"])]
    step = [float(np.abs(small(x) - small(y)).mean()) for x, y in zip(ims, ims[1:])]
    print(f"onward: {wall} s, {gb} GB, {b['frames']} images; at the seam {at:.2f}, from image to image {float(np.median(step)):.2f}, at most {max(step):.2f} at {int(np.argmax(step)) + 1}", flush=True)
    W, H = 480, 270; S = Image.new("RGB", (4 * W + 50, 4 * (H + 22) + 40), "#1c1c1c"); d = ImageDraw.Draw(S); d.text((10, 6), f"onward · {wall} s · {gb} GB", fill="white")
    cells = [(f"the clip before, {i}", get(one, i)) for i in (0, 40, 80, a["frames"] - 1)] + [(f"{i / b['fps']:.2f} s", ims[i]) for i in np.linspace(0, b["frames"] - 1, 12).round().astype(int)]
    for i, (t, im) in enumerate(cells):
        px, py = 10 + (i % 4) * (W + 10), 30 + (i // 4) * (H + 22); d.text((px, py), t, fill="#ffb347" if i < 4 else "#ccc"); S.paste(im.resize((W, H)), (px, py + 13))
    S.save(OUT / "onward.jpg", quality=86); (OUT / "onward.mp4").write_bytes(api("GET", f"/clips/{two}/proxy.mp4", raw=True))
    return 0


def paper() -> None:
    """One more keyframe with an empty clay, to draw on."""
    api, path = t2.api, OUT / "paper.json"
    if path.exists():
        return
    board = api("GET", "/board"); used = {k["picture"] for k in board["keyframes"]}
    aid = next(a["id"] for a in api("GET", "/assets?limit=200")["items"] if a["id"] not in used and a["kind"] == "image" and (a.get("w") or 0) > (a.get("h") or 1))
    kid = next(k["id"] for k in api("POST", "/board/keep", {"ids": [aid]})["keyframes"] if k["picture"] == aid)
    api("POST", f"/board/keyframes/{kid}/clay", {"start": {"kind": "scene", "objects": [], "cameras": [{"id": "cam_p", "name": "Camera 1", "pos": [0, 1.5, 5], "target": [0, 1.2, 0], "roll": 0, "focal_mm": 35, "sensor_mm": 36}], "active_camera": "cam_p"}})
    order = api("GET", "/board")["board"]["order"]
    path.write_text(json.dumps({"paper": kid, "tile": order.index(kid)}), encoding="utf-8")


def paint() -> int:
    """The pictures that wait, one after the other, each beside what the model was shown."""
    import io

    from PIL import Image, ImageDraw
    api, path = t2.api, OUT / "lines.json"
    asked = json.loads(path.read_text(encoding="utf-8")); rows = []
    for key, x in asked.items():
        j = api("GET", f"/jobs/{x['job']}")
        if j["status"] != "done":
            print(key, time.strftime("%H:%M"), flush=True); api("POST", f"/jobs/{x['job']}/release"); j = t2.wait(x["job"])
        rows.append((key, j.get("wall_s"), j["recipe"]["clay"]["asset_id"], j["result"]["asset_ids"][0]))
    W, H = 760, 428; S = Image.new("RGB", (2 * W + 30, len(rows) * (H + 24) + 10), "#1c1c1c"); d = ImageDraw.Draw(S)
    for i, (key, wall, shown, made) in enumerate(rows):
        for k, (t, aid) in enumerate(((f"{key}: what the model was shown", shown), (f"{key}: made in {wall} s", made))):
            im = Image.open(io.BytesIO(api("GET", f"/assets/{aid}/file", raw=True))).convert("RGB"); im.thumbnail((W, H)); px, py = 10 + k * (W + 10), 8 + i * (H + 24)
            d.text((px, py), t, fill="#ccc"); S.paste(im, (px, py + 14))
    S.save(OUT / "lines.jpg", quality=88)
    return 0


ARRANGED = "Image 1 is a rough 3D arrangement of this exact shot, its figures and things already in their own colours, on a plain grey ground, with "
RENDER = " Render it as a finished cinematic photograph: keep image 1's camera, framing, composition, and every figure's pose, position and size exactly; "
REST = "the faces, hair and clothes come from the other images; the plain grey ground becomes the real place described below, nothing stays grey."
SAID = {
    "lines": ARRANGED + "lines drawn over it by hand." + RENDER + "the lines are outlines of what else is there, at its place and size: render each as the real thing described below, draw no lines; " + REST,
    "outline": ARRANGED + "the outline of something more put into it by hand." + RENDER + "where the outline is stands one more real thing described below, as large as its outline and in its place; " + REST,
    "gone": ARRANGED + "the outline of something more put into it by hand." + RENDER + "where the outline is stands one more real thing described below, as large as its outline and in its "
            "place, and nothing of the outline itself is left; " + REST,
}


def sentence(only: str = "") -> int:
    """`only`: the tries whose name begins so (dev or klein, and which sentence)."""
    import io

    from PIL import Image, ImageDraw
    api, path = t2.api, OUT / "sentence.json"
    asked = json.loads((OUT / "lines.json").read_text(encoding="utf-8")); base = {m: api("GET", f"/jobs/{asked[f'cat_{m}']['job']}") for m in ("dev", "klein")}
    done = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    for m, one in base.items():
        done.setdefault(f"{m}_lines_0", {"picture": one["result"]["asset_ids"][0], "wall_s": one.get("wall_s")})              # `paint` made it
    tries = [(f"{m}_{k}", base[m]["recipe"], SAID[k]) for m in ("dev", "klein") for k in SAID]
    for key, recipe, words in tries:
        for i in range(3):
            if f"{key}_{i}" in done or not key.startswith(only):
                continue
            print(key, i, time.strftime("%H:%M"), flush=True)
            aid, j = t2.run({**recipe, "seeds": [SEED + i], "clay": {**recipe["clay"], "sentence": words}})
            done[f"{key}_{i}"] = {"picture": aid, "wall_s": j.get("wall_s")}; path.write_text(json.dumps(done, indent=1), encoding="utf-8")
    W, H = 760, 428
    for m in base:
        S = Image.new("RGB", (3 * W + 40, 3 * (H + 24) + 10), "#1c1c1c"); d = ImageDraw.Draw(S)
        for k, key in enumerate(SAID):
            for i in range(3):
                x = done.get(f"{m}_{key}_{i}")
                if not x:
                    continue
                im = Image.open(io.BytesIO(api("GET", f"/assets/{x['picture']}/file", raw=True))).convert("RGB").resize((W, H)); px, py = 10 + k * (W + 10), 8 + i * (H + 24)
                d.text((px, py), f"{m}, {key}, seed {SEED + i}, {x['wall_s']} s", fill="#ccc"); S.paste(im, (px, py + 14))
        S.save(OUT / f"sentence_{m}.jpg", quality=88)
    return 0


def beside(done: dict) -> int:
    """Each clip under the clay it followed: ten images over its time of both, and its own image at each keyframe's moment beside the keyframe."""
    import io

    import numpy as np
    from PIL import Image, ImageDraw
    get = lambda path: Image.open(io.BytesIO(t2.api("GET", path, raw=True))).convert("RGB")  # noqa: E731
    pictures = {k["id"]: k["picture"] for k in t2.api("GET", "/board")["keyframes"]}
    for name, x in done.items():
        c = t2.api("GET", f"/clips/{x['clip']}"); ims = [get(f"/clips/{c['id']}/frames/{i}.png") for i in range(c["frames"])]
        clay = [get(f"/clips/{x['runs']['drawn']['asset']}/frames/{i}.png") for i in range(c["frames"])] if (x["runs"].get("drawn") or {}).get("asset", "").startswith("clp_") else film(x["runs"]["drawn"]["asset"])
        small = np.stack([np.asarray(i.resize((160, 90)).convert("L")).astype(float) for i in ims]); step = np.abs(np.diff(small, axis=0)).mean((1, 2))
        beat = [0, min(c["frames"] - 1, round(SECOND / FPS * c["fps"]))]; keys = [get(f"/assets/{pictures[k]}/file") for k in x["keyframes"]]
        off = [round(float(np.abs(np.asarray(k.resize((320, 180))).astype(float) - np.asarray(ims[b].resize((320, 180))).astype(float)).mean()), 1) for k, b in zip(keys, beat)]
        x["read"] = {"frames": c["frames"], "size": [c["w"], c["h"]], "off_the_keyframes": off, "step_usual": round(float(np.median(step)), 2), "step_largest": round(float(step.max()), 2), "at_frame": int(step.argmax()) + 1}
        print(name, x["wall_s"], "s", x["vram_gb"], "GB", x["read"], flush=True)
        W, H = 480, 270; S = Image.new("RGB", (4 * W + 50, 7 * (H + 22) + 40), "#1c1c1c"); d = ImageDraw.Draw(S); d.text((10, 6), f"{name} · {x['wall_s']} s · {x['vram_gb']} GB", fill="white")
        at = np.linspace(0, c["frames"] - 1, 12).round().astype(int)
        cells = [("keyframe 1", keys[0]), (f"the clip at {beat[0]}", ims[beat[0]]), ("keyframe 2", keys[1]), (f"the clip at {beat[1]}", ims[beat[1]])]
        for r in range(3):
            row = at[r * 4:r * 4 + 4]; cells += [(f"clay {f / c['fps']:.2f} s", clay[min(f, len(clay) - 1)]) for f in row] + [(f"{f / c['fps']:.2f} s", ims[f]) for f in row]
        for i, (t, im) in enumerate(cells):
            px, py = 10 + (i % 4) * (W + 10), 30 + (i // 4) * (H + 22); d.text((px, py), t, fill="#ffb347" if i < 4 else "#ccc"); S.paste(im.resize((W, H)), (px, py + 13))
        S.save(OUT / f"along_{name}.jpg", quality=86); (OUT / f"along_{name}.mp4").write_bytes(t2.api("GET", f"/clips/{c['id']}/proxy.mp4", raw=True))
    ALONG.write_text(json.dumps(done, indent=1), encoding="utf-8")
    return 0


def film(asset: str) -> list:
    """The images of a film kept as a file."""
    import av
    path = OUT / f"{asset}.film"; path.write_bytes(t2.api("GET", f"/assets/{asset}/file", raw=True))
    with av.open(str(path)) as f:
        return [x.to_image() for x in f.decode(video=0)]


def sheets(done: dict) -> int:
    """What each was made from, and twelve images over its time; how large the largest step between two images is against the usual one."""
    import io

    import numpy as np
    from PIL import Image, ImageDraw
    get = lambda path: Image.open(io.BytesIO(t2.api("GET", path, raw=True))).convert("RGB")  # noqa: E731
    for name, x in done.items():
        c = t2.api("GET", f"/clips/{x['clip']}")
        ims = [get(f"/clips/{c['id']}/frames/{i}.png") for i in range(c["frames"])]
        small = np.stack([np.asarray(i.resize((160, 90)).convert("L")).astype(float) for i in ims]); step = np.abs(np.diff(small, axis=0)).mean((1, 2))
        x["read"] = {"frames": c["frames"], "fps": c["fps"], "size": [c["w"], c["h"]], "step_usual": round(float(np.median(step)), 2), "step_largest": round(float(step.max()), 2), "at_frame": int(step.argmax()) + 1}
        print(name, x["wall_s"], "s", x["vram_gb"], "GB", x["read"], flush=True)
        made = [(p["name"], get(f"/assets/{p['asset_id']}/file")) for p in x.get("pictures") or []] or [(f"keyframe {i + 1}", Image.open(OUT / f"{k}.png").convert("RGB")) for i, k in enumerate(("first", "second"))]
        W, H = 480, 270; rows = -(-len(made) // 4) + 3; S = Image.new("RGB", (4 * W + 50, rows * (H + 26) + 40), "#1c1c1c"); d = ImageDraw.Draw(S); d.text((10, 6), f"{name} · {x['wall_s']} s · {x['vram_gb']} GB", fill="white")
        cells = [*made, *[("", None)] * (-len(made) % 4), *[(f"{f / c['fps']:.2f} s", ims[f]) for f in np.linspace(0, c["frames"] - 1, 12).round().astype(int)]]
        for i, (t, im) in enumerate(cells):
            px, py = 10 + (i % 4) * (W + 10), 30 + (i // 4) * (H + 26); d.text((px, py), t, fill="#ffb347" if i < len(made) else "#ccc")
            if im is not None:
                im = im.copy(); im.thumbnail((W, H)); S.paste(im, (px, py + 14))
        S.save(OUT / f"way_{name}.jpg", quality=88)
        (OUT / f"way_{name}.mp4").write_bytes(t2.api("GET", f"/clips/{c['id']}/proxy.mp4", raw=True))
    WAYS.write_text(json.dumps(done, indent=1), encoding="utf-8")
    return 0


def read() -> int:
    """At each moment the clip's own image beside the keyframe; twelve images over its time; the largest step between two images against the usual one; faces."""
    import io
    from pathlib import Path

    import numpy as np
    from loom2.tools.facesim import FaceSim
    from PIL import Image, ImageDraw
    had, fs = json.loads(STATE.read_text(encoding="utf-8")), FaceSim(Path("F:/loom2-models"))
    keys = [Image.open(OUT / f"{x}.png").convert("RGB") for x in ("first", "second")]

    def faces(im) -> list:
        v = np.asarray(im)
        return sorted(((float((f.bbox[0] + f.bbox[2]) / 2 / v.shape[1]), fs.embed(v, f.kps)) for f in fs.detect(v)), key=lambda x: x[0])
    known = faces(keys[0])
    for m in MODELS:
        if m not in had:
            continue
        c = t2.api("GET", f"/clips/{had[m]['clip']}")
        at = lambda i, c=c: Image.open(io.BytesIO(t2.api("GET", f"/clips/{c['id']}/frames/{i}.png", raw=True))).convert("RGB")  # noqa: E731
        ims = [at(i) for i in range(c["frames"])]
        small = np.stack([np.asarray(x.resize((160, 90)).convert("L")).astype(float) for x in ims]); step = np.abs(np.diff(small, axis=0)).mean((1, 2))
        beat = [0, min(c["frames"] - 1, round(SECOND / FPS * c["fps"]))]
        off = [round(float(np.abs(np.asarray(k.resize((320, 180))).astype(float) - np.asarray(ims[b].resize((320, 180))).astype(float)).mean()), 1) for k, b in zip(keys, beat)]
        same = [[round(max((float(np.dot(e, f) / np.linalg.norm(e) / np.linalg.norm(f)) for _, f in known), default=0), 2) for _, e in faces(ims[i])] for i in range(0, c["frames"], max(1, c["frames"] // 8))]
        row = {"frames": c["frames"], "fps": c["fps"], "size": [c["w"], c["h"]], "off_the_keyframes": off, "step_usual": round(float(np.median(step)), 2), "step_largest": round(float(step.max()), 2), "at_frame": int(step.argmax()) + 1, "faces": same}
        had[m]["read"] = row; print(m, had[m]["wall_s"], "s", had[m]["vram_gb"], "GB", row, flush=True)
        W, H = 480, 270; S = Image.new("RGB", (4 * W + 50, 4 * (H + 26) + 40), "#1c1c1c"); d = ImageDraw.Draw(S); d.text((10, 6), f"{m} · {had[m]['wall_s']} s · {had[m]['vram_gb']} GB", fill="white")
        first = [("keyframe 1", keys[0]), (f"the clip at {beat[0]}", ims[beat[0]]), ("keyframe 2", keys[1]), (f"the clip at {beat[1]}", ims[beat[1]])]
        for i, (t, x) in enumerate(first + [(f"{f / c['fps']:.2f} s", ims[f]) for f in np.linspace(0, c["frames"] - 1, 12).round().astype(int)]):
            px, py = 10 + (i % 4) * (W + 10), 30 + (i // 4) * (H + 26); d.text((px, py), t, fill="#ffb347" if i < 4 else "#ccc"); S.paste(x.resize((W, H)), (px, py + 14))
        S.save(OUT / f"clip_{m}.jpg", quality=88)
        (OUT / f"{m}.mp4").write_bytes(t2.api("GET", f"/clips/{c['id']}/proxy.mp4", raw=True))
    STATE.write_text(json.dumps(had, indent=1), encoding="utf-8")
    return 0


def main() -> int:
    from m1_acceptance import port_busy
    what = sys.argv[1]
    copy = SPIKES / "w5"
    if any(port_busy(p) for p in (8188, t2.PORT, 1420)):
        raise SystemExit("a port is busy — is loom2 open?")
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / f"server_{what}.log").open("a", encoding="utf-8") as log:
        server = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(t2.PORT), "--state", str(copy / "state_dir"), "--project", str(copy / "proj")],
                                  cwd=str(t2.ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": t2.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=log)
        try:
            for _ in range(120):
                if port_busy(t2.PORT):
                    break
                time.sleep(0.25)
            if what in ("clips", "read", "ways", "follow", "onward", "paint", "sentence"):
                return {"clips": clips, "read": read, "ways": ways, "follow": follow, "onward": lambda: onward(True), "paint": paint, "sentence": lambda: sentence(sys.argv[2] if len(sys.argv) > 2 else "")}[what]()
            if what == "along":
                along_ready()
            if what == "graph":
                onward(False)
            if what == "lines":
                paper()
            env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1"}
            return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w7", "-g", f"w7 {what}"],
                                  cwd=str(t2.ROOT / "frontend"), env=env, timeout=900 if what == "along" else 240).returncode
        finally:
            server.terminate()
            server.wait(20)


if __name__ == "__main__":
    sys.exit(main())
