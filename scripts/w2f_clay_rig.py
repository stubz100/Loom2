"""2f (D295, .docs/proto05/11-the-cast.md §3): a picture of the clay behind a new picture, on the card — the trial's eight keyframes (T2) made once
more through loom2's own path, as a guide (way C) and painted over (way D); one from behind without the face pictures; two over one member's clay
alone; and the people counted in all of them. On a copy of the trial's project, one GPU job at a time.

Marks, written before the first run (11 §3): 1. the request equals the trial's, and the clay picture loom2 draws is the trial's (mean difference
below 2 of 255); 2. at least 7 of 8 for each way with the right people in the right places, nobody lost, and 6 of 8 the same person in the same
clothes; 3. from behind she is seen from behind; 4. 2 of 2 turned as the clay is; 5. every double by eye is counted, at most 1 in 20 of the others
wrongly.

    python scripts/w2f_clay_rig.py same        mark 1's first half: the trial's own requests, kept with its jobs, against what loom2 builds now (no card)
    … serve      the orchestrator on the copy (stays up; made at the first start)
    … prepare    the cast's basis pictures, the eight arrangements, and every picture asked for in the form, left waiting (browser)
    … check      mark 1's second half: the clay loom2 drew against the trial's; what the bar really asks for against what the trial asked for
                 (`same` feeds loom2 the trial's own words and so did not see that the bar added a sentence); the words as the model will get them
    … run        the waiting pictures, one after another (--only 1_C,…)
    … words      three ways of describing the people with their basis pictures, on keyframe 1 (what the first pictures led to)
    … count      the people in all of them and in the trial's 48
    … sheet      the arrangement, the trial's picture and the new one, side by side
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import sqlite3
import subprocess
import sys
import time

import t2_consistency_rig as t2

FROM = t2.OUT
OUT = t2.OUT = t2.ROOT / "engine" / "spikes" / "out" / "w2f"
STATE = t2.STATE = OUT / "state.json"
api, kept, keep, save, A = t2.api, t2.kept, t2.keep, t2.save, t2.A


def _asked() -> dict[str, tuple[dict, dict]]:
    """'1_C' → (the recipe the trial sent, the graph the engine got)."""
    s = json.loads((FROM / "state.json").read_text(encoding="utf-8"))
    db = sqlite3.connect(FROM / "proj" / "catalogue.sqlite")
    out = {}
    for n in range(1, 9):
        job, man = db.execute("select job_id, manifest from assets where id=?", (s["ways"][f"{n}_C"]["asset"],)).fetchone()
        out[f"{n}_C"] = json.loads(man)["params"]["recipe"], json.loads((FROM / "proj" / "jobs" / "graphs" / f"{job}.json").read_text(encoding="utf-8"))
    words = {x["n"]: t2.words(x) for x in t2.SHOTS}
    for (jid, rec) in db.execute("select id, record from jobs where kind='i2i' and status='done' order by created_at"):
        r = json.loads(rec)["recipe"]
        n = next((n for n, w in words.items() if w == r["prompt_text"]), None)
        g = FROM / "proj" / "jobs" / "graphs" / f"{jid}.json"
        if n is not None and r["strength"] == 0.85 and g.is_file():
            out[f"{n}_D"] = r, json.loads(g.read_text(encoding="utf-8"))
    return out


def _met(g: dict) -> dict:
    """What the sampler is given, whatever the nodes are numbered: the text, the pictures in order, where it starts, every setting."""
    ks = next(n for n in g.values() if n["class_type"] == "KSampler")["inputs"]
    at, pics, guidance, text = ks["positive"][0], [], None, None
    while text is None:
        n = g[at]
        if n["class_type"] == "ReferenceLatent":
            pics.insert(0, g[g[n["inputs"]["latent"][0]]["inputs"]["pixels"][0]]["inputs"]["image"])
        elif n["class_type"] == "FluxGuidance":
            guidance = n["inputs"]["guidance"]
        elif n["class_type"] == "CLIPTextEncode":
            text = n["inputs"]["text"]
            break
        at = n["inputs"]["conditioning"][0]
    lat = g[ks["latent_image"][0]]
    start = "nothing" if lat["class_type"] != "VAEEncode" else "the clay"
    lora, m = [], ks["model"][0]
    while g[m]["class_type"].startswith("LoraLoader"):
        lora.append((g[m]["inputs"]["lora_name"], g[m]["inputs"]["strength_model"]))
        m = g[m]["inputs"]["model"][0]
    return {"text": text, "pictures": pics, "guidance": guidance, "start": start, "loras": lora, "size": (lat["inputs"].get("width"), lat["inputs"].get("height")),
            **{k: ks[k] for k in ("seed", "steps", "cfg", "sampler_name", "scheduler", "denoise")}, "weights": g[m]["inputs"]}


def same(a) -> int:
    from loom2.clay_picture import told, with_clay
    from loom2.config import AppState
    from loom2.engine.graphs import build_t2i, kept_refs
    from loom2.models import registry
    from loom2.recipes import Clay, T2I
    from loom2.roster import Roster
    st = AppState(FROM / "state_dir").settings
    roster = Roster(st.models_root, st.mounted_model_trees).scan()
    bad = 0
    for key, (r, g) in sorted(_asked().items()):
        way = key[-1]
        lead = told(Clay()) if way == "C" else ""
        assert r["prompt_text"].startswith(lead), f"{key}: the trial's sentence is another one"
        words = r["prompt_text"][len(lead):].strip()
        refs = r["refs"][1:] if way == "C" else r["refs"]
        clay = Clay(asset_id=r["refs"][0]["asset_id"], way="guide") if way == "C" else Clay(asset_id="clay", way="over", strength=0.85)
        size = {"width": 1280, "height": 720}
        ours = with_clay(T2I(model_id=r["model_id"], prompt_mode="text", prompt_text=words, refs=refs, turbo=True, seeds=[t2.SEED], clay=clay, ref_max_px=r["ref_max_px"], **size))
        files = {x.asset_id: f"loom2ref-{x.asset_id[:24]}.png" for x in kept_refs(ours, registry.get(ours.model_id))}
        seed = next(n for n in g.values() if n["class_type"] == "KSampler")["inputs"]["seed"]
        mine, his = _met(build_t2i(ours, roster, seed, "x", files, "clay.png").graph), _met(g)
        his["pictures"] = [p if p in files.values() else p for p in his["pictures"]]
        other = {k: (his[k], mine[k]) for k in his if his[k] != mine[k]}
        bad += bool(other)
        print(f"{key}: {'the same' if not other else other}")
    print("the requests equal the trial's" if not bad else f"{bad} differ")
    return bad


def serve(a) -> int:
    if not (OUT / "proj").exists():
        OUT.mkdir(parents=True, exist_ok=True)
        shutil.copytree(FROM / "proj", OUT / "proj", ignore=shutil.ignore_patterns("engine_out", "engine_tmp", "engine_in", "_temp", "logs"))
        shutil.copytree(FROM / "state_dir", OUT / "state_dir")
        old = json.loads((FROM / "state.json").read_text(encoding="utf-8"))
        keep(**{k: old[k] for k in ("a_front", "a_face", "a_back", "b_front", "b_close", "b_back", "b_profile", "shot", "stage", "pump_pic", "places")})
    a.project, a.state = str(OUT / "proj"), str(OUT / "state_dir")
    return t2.serve(a)


def _browser(which: str, plan: dict) -> None:
    env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_PLAN": json.dumps(plan)}
    r = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.w2f", "-g", f"w2f {which}"],
                       cwd=str(t2.ROOT / "frontend"), env=env, timeout=1200)
    if r.returncode:
        raise SystemExit(f"{which} did not end well")


# Their own words in this project (*a sneaky look … piercing eyes*, and a long description of the pump) turned her face to us from behind and split
# keyframe 7 into panels; with the trial's words both came out as in the trial (`order.py` in the output folder, 2026-12-29). `--own-words` keeps theirs.
LOOKS = {A: {"appearance": "a young woman with long dark brown hair", "outfit": "wearing a long black hooded raincoat, the hood up, black trousers and black shoes", "marks": ""},
         t2.PUMP: {"appearance": "an old red petrol pump", "outfit": "", "marks": ""}}


def prepare(a) -> int:
    s, b = kept(), kept()["b_profile"]
    name = {i: api("GET", f"/story/profiles/{i}")["name"] for i in (A, b, t2.PUMP)}
    of = lambda *pics: {"basis": [{"asset_id": i, "shows": w, "cut_from": None} for i, w in pics]}  # noqa: E731
    api("PUT", f"/cast/{A}/versions/v1/basis", of((s["a_front"], "front"), (s["a_face"], "face"), (s["a_back"], "back")))
    api("PUT", f"/cast/{b}/versions/v1/basis", of((s["b_front"], "front"), (s["b_close"], "face"), (s["b_back"], "back")))
    api("PUT", f"/cast/{t2.PUMP}/versions/v1/basis", of((s["pump_pic"], "front")))
    if not a.own_words:
        for i, said in LOOKS.items():                                         # as the trial described them; Walter's words are the trial's already
            p = api("GET", f"/story/profiles/{i}")
            if any(v.get(k) != x for v in p["versions"] if v["id"] == "v1" for k, x in said.items()):
                api("PATCH", f"/story/profiles/{i}", {"revision": p["revision"], "versions": [{"id": "v1", **said}]})
    fig = lambda f: f and {"pose": f[0], "pos": f[1], "yaw": f[2]}  # noqa: E731
    back = {"a": s["a_back"], "b": s["b_back"]}

    def shot(x: dict) -> dict:
        # the trial's own basis: the whole figure and the face of who faces us, the back of who does not (that click is the form's)
        said = x["words"].replace("an old red petrol pump", f"@{name[t2.PUMP]}").format(a=f"@{name[A]}", b=f"@{name[b]}") + t2.TAIL
        return {"n": x["n"], "name": x["name"], "words": said, "place": s["places"][str(x["n"])], "out": [back[w] for w in x["who"] if t2.BEHIND.get(x["n"]) != w],
                "cam": x["cam"], "a": fig(x["a"]), "b": fig(x["b"]), "pump": x["pump"] and {"pos": x["pump"][0], "yaw": x["pump"][1]}}
    shots = [shot(x) for x in t2.SHOTS]
    alone = [{"key": f"her_{t}", "turn": t, "words": f"@{name[A]} stands in an old second-hand bookshop{t2.TAIL}", "place": s["places"]["1"], "out": [s["a_back"]] if t == "side" else []} for t in ("behind", "side")]
    plan = {"shot": s["shot"], "stage": s["stage"], "a": A, "b": b, "pump": t2.PUMP, "a_name": name[A], "seed": t2.SEED, "shots": shots, "again": {**shots[2], "out": [s["b_back"]]}, "alone": alone}
    if not (OUT / "arranged.json").exists():
        _browser("arrange", plan)
    for j in api("GET", "/jobs?limit=200")["items"]:                      # an earlier try's waiting ones go
        if j["status"] == "staged":
            api("POST", f"/jobs/{j['id']}/cancel")
    _browser("prepare", plan)
    keep(jobs={k: v["job"] for k, v in json.loads((OUT / "prepared.json").read_text(encoding="utf-8")).items()})
    return 0


def sent(r: dict) -> str:
    """The words as the engine gets them: what is said about the clay, the author's words with the names, what each basis picture shows."""
    from loom2.engine.graphs import serialize_prompt
    from loom2.models import registry
    from loom2.recipes import T2I
    x = T2I.model_validate(r)
    return serialize_prompt(x, registry.get(x.model_id))[0]


def check(a) -> int:
    import numpy as np
    from PIL import Image, ImageChops
    from loom2.clay_picture import told
    from loom2.config import AppState
    from loom2.engine.graphs import build_t2i, kept_refs
    from loom2.models import registry
    from loom2.recipes import T2I
    from loom2.roster import Roster
    st = AppState(FROM / "state_dir").settings
    roster, trial, other = Roster(st.models_root, st.mounted_model_trees).scan(), _asked(), 0
    asked, worst = json.loads((OUT / "prepared.json").read_text(encoding="utf-8")), 0.0
    for key, x in asked.items():
        j = api("GET", f"/jobs/{x['job']}")
        r = j["recipe"]
        mine = Image.open(save(r["clay"]["asset_id"], f"clay/{key}.png")).convert("RGB")
        line = f"{key}: {x['who']} · {len(r['refs'])} pictures · {mine.size}"
        if key[0].isdigit():
            his = Image.open(FROM / "clay" / f"{key[0]}_colour.png").convert("RGB")
            d = np.asarray(ImageChops.difference(mine, his.resize(mine.size)), dtype=np.float32)
            worst = max(worst, float(d.mean()))
            line += f" · differs by {d.mean():.2f} of 255 on average, {(d.max(2) > 24).mean() * 100:.2f} % of the picture by more than 24"
        if key in trial:
            t = T2I.model_validate(r)
            files = {q.asset_id: f"loom2ref-{q.asset_id[:24]}.png" for q in kept_refs(t, registry.get(t.model_id))}
            his, ours = _met(trial[key][1]), _met(build_t2i(t, roster, t2.SEED, "x", files, "clay.png").graph)
            lead = his["text"][:his["text"].index("nothing stays grey.") + 19] if key[-1] == "C" else ""
            odd = [k for k in his if k not in ("text", "pictures", "seed") and his[k] != ours[k]] + (["how many pictures"] if len(his["pictures"]) != len(ours["pictures"]) else [])
            odd += ["what is said about the clay"] if told(t.clay) != lead else []
            own = ours["text"][len(lead):].strip()                                # the words, without the names loom2 puts before each look
            for m in r["mentions"]:
                own = own.replace(f"{m['name']}, ", "")
            until = lambda q: q.split(" Image 2 shows")[0].strip()  # noqa: E731
            odd += ["the words"] if until(own) != until(his["text"][len(lead):].strip()) else []
            other += bool(odd)
            line += f" · {'asked as in the trial' if not odd else 'ASKED OTHERWISE: ' + ', '.join(odd)}"
        print(line, "·", "; ".join(x["clicked"]))
        if a.words:
            print("    " + sent(r))
    print(f"the largest mean difference: {worst:.2f} (the mark: below 2); {other} asked otherwise than the trial, beside the names and the pictures' order")
    return worst >= 2 or bool(other)


def run(a) -> int:
    s = kept()
    for key, jid in s["jobs"].items():
        if (a.only and key not in a.only) or key in kept().get("made", {}):
            continue
        print(key, time.strftime("%H:%M"), flush=True)
        api("POST", f"/jobs/{jid}/release")
        d = t2.wait(jid)
        aid = d["result"]["asset_ids"][0]
        save(aid, f"made/{key}.png")
        keep(made={**kept().get("made", {}), key: {"asset": aid, "wall_s": d.get("wall_s")}})
    return 0


# read through blind_key.json from the author's verdict on the trial (10-the-trial.md, 2026-12-28): somebody is there twice; everybody else once
from w2e_redo_rig import SHOWN, TWICE  # noqa: E402  (it moves t2's folders to its own: they are set again below)

t2.OUT, t2.STATE = OUT, STATE
WAYS = ("A", "B", "C", "Ck", "D", "E")


def count(a) -> int:
    """All the pictures of this test and the trial's 48, counted by loom2's own job; what it says against what is seen (`--twice`: the keys seen to be doubled here)."""
    s = kept()
    if "trial" not in s:
        s = keep(trial={f"{n}_{w}": t2.bring(FROM / "ways" / f"{n}_{w}.png") for n in range(1, 9) for w in WAYS})
    want = {**{k: v["asset"] for k, v in s["made"].items()}, **{f"trial {k}": v for k, v in s["trial"].items()}}
    ids = list(want.values())
    t0 = time.time()
    for i in range(0, len(ids), 64):
        t2.wait(api("POST", "/jobs", {"recipe": {"kind": "count_people", "pictures": ids[i:i + 64]}, "origin": {"suite": "generate", "surface": "count-people"}})["jobs"][0]["id"])
    print(f"{len(ids)} pictures counted in {time.time() - t0:.0f} s")
    c = api("GET", "/cast/counts")["counts"]
    found = missed = wrong = others = 0
    for key, aid in want.items():
        old = key.startswith("trial ")
        n = key.removeprefix("trial ").split("_")[0]
        shown = SHOWN.get(int(n), 2) if n.isdigit() else 1
        twice = key.split("_")[1] in TWICE.get(int(n), []) if old else key in a.twice
        said = c[aid]["n"] > shown if old else c[aid]["more"]                  # the trial's words name nobody of the cast, so its note cannot show
        found, missed, wrong, others = found + (said and twice), missed + (twice and not said), wrong + (said and not twice), others + (not twice)
        if said or twice or not old:
            print(f"  {key}: {c[aid]['n']} counted, {shown} belong there{' · said' if said else ''}{' · twice by eye' if twice else ''}")
    print(f"doubles found {found} of {found + missed}; said wrongly {wrong} of {others}")
    return bool(missed) or wrong * 20 > others


def sheet(a) -> int:
    from PIL import Image, ImageDraw, ImageFont
    s, font, W, H = kept(), ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 24), 960, 540
    (OUT / "sheets").mkdir(exist_ok=True)
    for x in t2.SHOTS:
        n = x["n"]
        cells = [("the clay", OUT / "clay" / f"{n}_C.png"), *[(f"{t} · {p}", d / f"{n}_{w}.png") for w, t in (("C", "as a guide"), ("D", "painted over")) for p, d in (("the trial", FROM / "ways"), ("now", OUT / "made"))]]
        if n == 3:
            cells.append(("as a guide · with all her pictures", OUT / "made" / "3_C_all.png"))
        out = Image.new("RGB", (W * 3, (H + 36) * 2), "#1c1c1c")
        d = ImageDraw.Draw(out)
        row = [*cells[:3], cells[5] if len(cells) > 5 else ("", None), *cells[3:5]]      # the clay and *as a guide*; under them *painted over*
        for i, (t, p) in enumerate(row):
            if p is None or not p.is_file():
                continue
            at = ((i % 3) * W, (i // 3) * (H + 36))
            out.paste(Image.open(p).convert("RGB").resize((W, H), Image.Resampling.LANCZOS), (at[0], at[1] + 36))
            key = p.stem
            wall = f" · {s['made'][key]['wall_s']:.0f} s" if p.parent.name == "made" and key in s.get("made", {}) else ""
            d.text((at[0] + 10, at[1] + 2), f"{n} · {t}{wall}", font=font, fill="#ffb347" if "now" in t or "all" in t else "white")
        out.save(OUT / "sheets" / f"{n}.jpg", quality=88)
    out = Image.new("RGB", (416 * 4, 512 + 36), "#1c1c1c")
    d = ImageDraw.Draw(out)
    for i, key in enumerate(("her_behind", "her_side")):
        for k, folder in enumerate(("clay", "made")):
            p = OUT / folder / f"{key}.png"
            if p.is_file():
                out.paste(Image.open(p).convert("RGB").resize((416, 512), Image.Resampling.LANCZOS), ((i * 2 + k) * 416, 36))
                d.text(((i * 2 + k) * 416 + 8, 2), f"{'from behind' if i == 0 else 'from the side'} · {'the clay' if k == 0 else 'the picture'}", font=font, fill="white" if k == 0 else "#ffb347")
    out.save(OUT / "sheets" / "her.jpg", quality=90)
    return 0


SAID = {"every": "look with every picture", "once": "look with the first picture", "words": "look in the words", "silent": "look in the words, pictures not named"}
# as a guide: three ways, three seeds. Painted over: one seed of each; then, because all three fell into panels, with and without a sentence for each
# basis picture (the trial had none there), three seeds. Its rule, set before those: `silent` counts when 3 of 3 are one whole picture with both in place.
TRIED = [*[("C", h, n) for n in range(3) for h in ("every", "once", "words")], *[("D", h, 0) for h in ("every", "once", "words")], *[("D", h, n) for n in range(3) for h in ("words", "silent")]]


def _said(r: dict, how: str) -> dict:
    """Keyframe 1's own request with its people described in another way; nothing else differs."""
    seen: set[str] = set()
    look = {m["group_id"]: (m["name"], m["sheet"]) for m in r["mentions"]}
    text, refs = r["prompt_text"], []
    for x in r["refs"]:
        if x.get("mention") == "clay":
            continue
        g = x.get("mention")
        if g in look:
            name, sheet = look[g]
            shows = x["note"].removeprefix(f"{name}, {sheet}").lstrip(", ")
            x = {**x, "mention": None, "note": None if how == "silent" else x["note"] if how == "every" or (how == "once" and g not in seen) else f"{'the same ' if how == 'once' else ''}{name}, {shows}"}
            seen.add(g)
        refs.append({**x, "note": None} if how == "silent" else x)
    for name, sheet in look.values():
        text = text.replace(f"@{name}", f"{name}, {sheet}" if how in ("words", "silent") else name, 1).replace(f"@{name}", name)
    return {**r, "prompt_text": text, "refs": refs, "mentions": []}


def words(a) -> int:
    """How often somebody of the basis is said to look like something, and whether that makes two of them: keyframe 1 as a guide with three seeds for each
    way of saying it, and once painted over; at 960 × 544 with the basis pictures at 768 px. The rule, set before the first run: the fewest pictures
    with somebody twice; a tie goes to `once`, which leaves the author's words as they are."""
    s = kept()
    base = {w: api("GET", f"/jobs/{json.loads((OUT / 'first' / 'prepared.json').read_text(encoding='utf-8'))[f'1_{w}']['job']}")["recipe"] for w in ("C", "D")}
    small = {"width": 960, "height": 544, "ref_max_px": 768}
    for w, how, n in TRIED:
        key = f"{w}_{how}_{n}"
        if key in kept().get("words", {}):
            continue
        r = {**_said(base[w], how), **small, "seeds": [t2.SEED + n]}
        if a.show:
            print(key, "\n   ", sent(r)[-900:])
            continue
        print(key, time.strftime("%H:%M"), flush=True)
        aid, d = t2.run(r)
        save(aid, f"words/{key}.png")
        keep(words={**kept().get("words", {}), key: {"asset": aid, "wall_s": d.get("wall_s")}})
    if a.show:
        return 0
    s = kept()["words"]
    t2.wait(api("POST", "/jobs", {"recipe": {"kind": "count_people", "pictures": [v["asset"] for v in s.values()]}, "origin": {"suite": "generate", "surface": "count-people"}})["jobs"][0]["id"])
    c = api("GET", "/cast/counts")["counts"]
    for how, t in SAID.items():
        print(f"{how}: {t}\n   ", " · ".join(f"{k} {c[v['asset']]['n']}" for k, v in s.items() if f"_{how}_" in k))
    from PIL import Image, ImageDraw, ImageFont
    font, W, H = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 20), 640, 363
    for w, name in (("C", "guide"), ("D", "over")):
        rows = [h for h in SAID if f"{w}_{h}_0" in s]
        out = Image.new("RGB", (W * 3, (H + 30) * len(rows)), "#1c1c1c")
        d = ImageDraw.Draw(out)
        for y, how in enumerate(rows):
            for n in range(3):
                key = f"{w}_{how}_{n}"
                if key in s:
                    out.paste(Image.open(OUT / "words" / f"{key}.png").convert("RGB").resize((W, H), Image.Resampling.LANCZOS), (n * W, y * (H + 30) + 30))
                    d.text((n * W + 8, y * (H + 30) + 2), f"{SAID[how]} · seed {n + 1} · {c[s[key]['asset']]['n']} people counted", font=font, fill="white")
        out.save(OUT / f"words_{name}.jpg", quality=88)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("same").set_defaults(f=same)
    sub.add_parser("serve").set_defaults(f=serve)
    p = sub.add_parser("prepare"); p.add_argument("--own-words", action="store_true"); p.set_defaults(f=prepare)
    p = sub.add_parser("check"); p.add_argument("--words", action="store_true"); p.set_defaults(f=check)
    p = sub.add_parser("count"); p.add_argument("--twice", type=lambda t: t.split(","), default=[]); p.set_defaults(f=count)
    sub.add_parser("sheet").set_defaults(f=sheet)
    p = sub.add_parser("words"); p.add_argument("--show", action="store_true"); p.set_defaults(f=words)
    p = sub.add_parser("run"); p.add_argument("--only", type=lambda t: t.split(",")); p.set_defaults(f=run)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    return a.f(a) or 0


if __name__ == "__main__":
    raise SystemExit(main())
