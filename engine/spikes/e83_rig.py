"""E83 (D228, proto01_rig 01 FD4): read the A-pose's hands and feet closer.

Today the skeleton bench's hand and foot points come from SDPose on the whole A-pose, where a hand is 21-77 px. At 7x the read stops
about a finger segment short of the fingertips (proto01_rig 01 §3). The spike crops each hand and foot of the A-pose, sizes the crop up,
reads it again with SDPose (a `keypoints` job without person boxes, as RG1 reads a hand picture), maps the points back and compares
both reads with what the picture shows.

Steps (one GPU job at a time; the engine on 8188, started by this rig's own orchestrator):
  crop    the crops from the four A-poses (char01 from a copy of stubz001, Followed's three from the FB5 rig's project) — CPU
  run     each crop read at its size (inset 1.0) and shrunk to 30 % of its canvas (inset 0.3, RG1's best for a lone hand) — GPU
  score   both reads against the picture: how far each fingertip falls short of its finger's end (skin), how far the big toe and the heel
          fall short of the shoe's ends (not the plain ground); sheets per character — CPU

    orchestrator/.venv/Scripts/python.exe engine/spikes/e83_rig.py crop|run|score
"""
from __future__ import annotations

import colorsys
import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SP = ROOT / "engine" / "spikes" / "out"
OUT = SP / "e83"
CROPS = OUT / "crops"
SIDE = 768                                   # the crop sized up to this before it is read
SOURCES = [                                  # (the project, the character's profile id)
    (Path("C:/Users/stubz/AppData/Local/Temp/claude/s/984971126484/scratchpad/rigui/proj"), "prf_0e484e9e"),   # char01, a copy of stubz001
    (SP / "fb5" / "proj", "prf_1d85b6ff"), (SP / "fb5" / "proj", "prf_22e5a690"), (SP / "fb5" / "proj", "prf_4e491085"),
]
CHAINS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]]
FINGERS = ["thumb", "index", "middle", "ring", "pinky"]


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def seen(q) -> bool:
    return bool(q) and len(q) > 2 and q[2] >= 0.3


def read_of(v: dict) -> dict:
    """SDPose's own read of the version's A-pose (kept beside the points moved by hand), else the points."""
    bp = v.get("body_points") or {}
    sd = bp.get("sdpose") or {}
    return {k: sd.get(k) or bp.get(k) for k in ("pose", "hand_left", "hand_right", "feet")} | {"canvas": bp.get("canvas")}


def picture_of(proj: Path, aid: str) -> Path:
    for f in proj.rglob(f"{aid}*"):
        if f.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") and f.is_file():
            return f
    raise FileNotFoundError(aid)


def square(pts: list, pad: float, min_px: float, w: int, h: int) -> list[int]:
    ok = [q for q in pts if seen(q)]
    xs, ys = [q[0] for q in ok], [q[1] for q in ok]
    s = max(min_px, max(max(xs) - min(xs), max(ys) - min(ys)) * (1 + 2 * pad))
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    x0, y0 = int(round(cx - s / 2)), int(round(cy - s / 2))
    return [x0, y0, int(round(s)), int(round(s))]


def cmd_crop() -> None:
    CROPS.mkdir(parents=True, exist_ok=True)
    made = []
    for proj, pid in SOURCES:
        p = json.loads((proj / "story" / "profiles" / f"{pid}.json").read_text(encoding="utf-8"))
        v = p["versions"][0]
        rd = read_of(v)
        src = picture_of(proj, v["anim_ref_asset_id"])
        im = Image.open(src).convert("RGB")
        w, h = im.size
        pose = rd["pose"]
        # whose hand each list is: its nearer wrist (SDPose's hand_left is the character's right on these A-poses, proto01_rig 01 §7)
        parts = []
        for key in ("hand_left", "hand_right"):
            hand = rd.get(key) or []
            if sum(seen(q) for q in hand) < 5:
                continue
            near_r = np.hypot(hand[0][0] - pose[4][0], hand[0][1] - pose[4][1]) < np.hypot(hand[0][0] - pose[7][0], hand[0][1] - pose[7][1])
            parts.append((f"{'right' if near_r else 'left'}_hand", key, hand + [pose[4] if near_r else pose[7]], square(hand + [pose[4] if near_r else pose[7]], 0.6, 0.06 * h, w, h)))
        feet = rd.get("feet") or []
        for side, idx, ankle in (("left", [0, 1, 2], 13), ("right", [3, 4, 5], 10)):
            pts = [feet[i] for i in idx if i < len(feet)] + [pose[ankle]]
            if sum(seen(q) for q in pts) >= 3:
                parts.append((f"{side}_foot", "feet", pts, square(pts, 0.8, 0.07 * h, w, h)))
        for name, key, pts, box in parts:
            x0, y0, s, _ = box
            crop = Image.new("RGB", (s, s), tuple(int(c) for c in np.median(np.asarray(im)[:4].reshape(-1, 3), axis=0)))
            crop.paste(im.crop((max(0, x0), max(0, y0), min(w, x0 + s), min(h, y0 + s))), (max(0, -x0), max(0, -y0)))
            f = CROPS / f"{pid}_{name}.png"
            crop.resize((SIDE, SIDE), Image.LANCZOS).save(f)
            made.append({"pid": pid, "name": p["name"], "part": name, "key": key, "box": box, "file": str(f), "src": str(src), "size": [w, h]})
            log(f"{p['name']} {name}: box {box} from {src.name}")
    (OUT / "crops.json").write_text(json.dumps(made, indent=1), encoding="utf-8")
    log(f"{len(made)} crops")


def cmd_run() -> None:
    import e28_props as P
    P.OUT = OUT
    made = json.loads((OUT / "crops.json").read_text(encoding="utf-8"))
    app = P.App(OUT / "proj")
    try:
        ids = P.api("POST", "/assets/import", {"paths": [m["file"] for m in made]})["items"]
        by_name = {Path(a.get("original_name") or a.get("name") or "").stem: a["id"] for a in ids}
        reads = []
        for m in made:
            aid = by_name.get(Path(m["file"]).stem) or ids[made.index(m)]["id"]
            for inset in (1.0, 0.3):
                t0 = time.time()
                r = P.api("POST", "/jobs", {"recipe": {"kind": "keypoints", "asset_id": aid, "boxes": False, "inset": inset}, "stage": False})
                j = P.wait_job(r["jobs"][0]["id"])
                if j["status"] != "done":
                    raise RuntimeError(f"{m['name']} {m['part']} inset {inset}: {j['status']} {j.get('error')} — stopping (one GPU job at a time)")
                people = (j.get("result") or {}).get("people") or []
                reads.append({**m, "inset": inset, "people": people, "wall_s": round(time.time() - t0, 1)})
                log(f"{m['name']} {m['part']} inset {inset}: {len(people)} found in {reads[-1]['wall_s']} s")
        (OUT / "reads.json").write_text(json.dumps(reads, indent=1), encoding="utf-8")
    finally:
        app.close()


def rows(flat) -> list:
    return [flat[k:k + 3] for k in range(0, len(flat or []) - 2, 3)]


def back(q, box) -> list:
    """A point read on the crop (SIDE px) back in the A-pose's pixels."""
    k = box[2] / SIDE
    return [box[0] + q[0] * k, box[1] + q[1] * k, q[2]]


def pick(read: dict, near: list | None = None) -> list | None:
    """The part's points from a read: the surest hand of any person (21), or the foot's three (big toe, small toe, heel) nearest today's
    read of that foot (`near`, in the A-pose's pixels: a crop can hold both shoes)."""
    best, conf = None, float("-inf")
    if read["key"] == "feet" and near:
        nx = np.mean([q[0] for q in near if seen(q)]); ny = np.mean([q[1] for q in near if seen(q)])
    for p in read["people"]:
        if read["key"] == "feet":
            f = rows(p.get("foot_keypoints_2d"))
            cands = [f[0:3], f[3:6]] if len(f) >= 6 else []
        else:
            cands = [rows(p.get("hand_left_keypoints_2d")), rows(p.get("hand_right_keypoints_2d"))]
        for c in cands:
            if len(c) < 3:
                continue
            s = sum(q[2] for q in c) / len(c)
            if read["key"] == "feet" and near:
                if s < 0.3:
                    continue
                b = [back(q, read["box"]) for q in c]
                s = -float(np.hypot(np.mean([q[0] for q in b]) - nx, np.mean([q[1] for q in b]) - ny))   # the nearest wins
            if s > conf:
                best, conf = c, s
    return [back(q, read["box"]) for q in best] if best else None


def masks(rgb: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """Skin (a hand's) and not the plain light ground (a shoe, a leg) — the A-poses stand on a plain grey ground."""
    a = rgb.astype(np.float32) / 255
    mx, mn = a.max(axis=2), a.min(axis=2)
    s = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    r, g, b = a[..., 0], a[..., 1], a[..., 2]
    skin = (s > 0.14) & (mx > 0.3) & (r >= g) & (g >= b * 0.85)
    ground = (s < 0.12) & (mx > 0.55)
    return skin, ~ground


def reach(mask: np.ndarray, at, d, far: float = 60) -> float:
    """How far (px) `mask` goes on past `at` along `d`; negative: how far back the first masked pixel is when `at` is off the mask."""
    h, w = mask.shape
    d = np.asarray(d, float); d /= max(1e-9, np.hypot(*d))
    on = lambda t: (lambda x, y: 0 <= x < w and 0 <= y < h and bool(mask[y, x]))(int(round(at[0] + d[0] * t)), int(round(at[1] + d[1] * t)))
    if on(0):
        t, gap = 0.0, 0.0
        while t < far:
            t += 0.5
            gap = 0 if on(t) else gap + 0.5
            if gap > 1.5:
                return t - gap
        return far
    t = 0.0
    while t < far / 2:
        t += 0.5
        if on(-t):
            return -t
    return -far / 2


def shortfall(read: dict, pts: list, skin: np.ndarray, solid: np.ndarray) -> dict:
    """The part's error the picture can tell: each fingertip's shortfall (px the finger goes on past its tip point), or the big toe's and
    the heel's (px the shoe goes on past them); with the palm (the wrist to the middle knuckle) or the foot (the heel to the big toe)."""
    if read["key"] == "feet":
        toe, heel = pts[0], pts[2]
        d = [toe[0] - heel[0], toe[1] - heel[1]]
        return {"toe": round(reach(solid, toe, d), 1), "heel": round(reach(solid, heel, [-d[0], -d[1]]), 1), "foot_px": round(float(np.hypot(*d)), 1)}
    out = {}
    for f, c in zip(FINGERS, CHAINS):
        a, b = pts[c[3]], pts[c[4]]
        out[f] = round(reach(skin, b, [b[0] - a[0], b[1] - a[1]]), 1) if seen(a) and seen(b) else None
    out["palm_px"] = round(float(np.hypot(pts[9][0] - pts[0][0], pts[9][1] - pts[0][1])), 1) if seen(pts[0]) and seen(pts[9]) else None
    return out


def draw(im: Image.Image, box, sets: list[tuple[list, str]], z: int = 5) -> Image.Image:
    x0, y0, s, _ = box
    c = im.crop((x0, y0, x0 + s, y0 + s)).resize((s * z, s * z), Image.LANCZOS)
    d = ImageDraw.Draw(c)
    for pts, col in sets:
        if not pts:
            continue
        P = [((q[0] - x0) * z, (q[1] - y0) * z) for q in pts]
        chains = CHAINS if len(pts) >= 21 else [[3, 2, 0], [0, 1]] if len(pts) >= 4 else [[2, 0, 1]]
        for ch in chains:
            for a, b in zip(ch, ch[1:]):
                if a < len(pts) and b < len(pts) and seen(pts[a]) and seen(pts[b]):
                    d.line([P[a], P[b]], fill=col, width=3)
        for q, (x, y) in zip(pts, P):
            if seen(q):
                d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=col, width=2)
    return c


def cmd_score() -> None:
    reads = json.loads((OUT / "reads.json").read_text(encoding="utf-8"))
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/segoeui.ttf", 20)
    except OSError:
        font = None
    results, by_part = [], {}
    for r in reads:
        by_part.setdefault((r["pid"], r["part"]), []).append(r)
    sheets = {}
    for (pid, part), rs in by_part.items():
        m = rs[0]
        im = Image.open(m["src"]).convert("RGB")
        skin, solid = masks(np.asarray(im))
        src = json.loads(next(Path(p) for p, q in SOURCES if q == pid).joinpath("story", "profiles", f"{pid}.json").read_text(encoding="utf-8"))
        rd = read_of(src["versions"][0])
        today = rd[m["key"]] if m["key"] != "feet" else ([rd["feet"][i] for i in ((0, 1, 2) if part.startswith("left") else (3, 4, 5))] + [rd["pose"][13 if part.startswith("left") else 10]])
        row = {"name": m["name"], "part": part, "today": shortfall(m, today, skin, solid)}
        sets = [(today, "#ff8c1a")]
        for r in rs:
            pts = pick(r, today[:3] if r["key"] == "feet" else None)
            row[f"close_{r['inset']}"] = shortfall(r, pts + ([today[3]] if r["key"] == "feet" else []), skin, solid) if pts else None
            row[f"wall_{r['inset']}"] = r["wall_s"]
            if pts:
                sets.append((pts, "#1ad0ff" if r["inset"] == 1.0 else "#5aff7a"))
        results.append(row)
        tile = draw(im, m["box"], sets)
        sheets.setdefault(pid, (m["name"], []))[1].append((part, tile))
        log(json.dumps(row))
    (OUT / "scores.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    for pid, (name, tiles) in sheets.items():
        T = 360
        sheet = Image.new("RGB", (len(tiles) * (T + 10) + 10, T + 70), "#18191c")
        d = ImageDraw.Draw(sheet)
        d.text((10, 8), f"{name}: today's read (orange) · the close read at its size (blue) · shrunk to 30 % (green)", fill="#e6e6e6", font=font)
        for i, (part, t) in enumerate(tiles):
            sheet.paste(t.resize((T, T), Image.LANCZOS), (10 + i * (T + 10), 40))
            d.text((10 + i * (T + 10), T + 44), part.replace("_", " "), fill="#bdbdbd", font=font)
        sheet.save(OUT / f"sheet_{pid}.jpg", quality=88)
    log(f"scored {len(results)} parts; sheets in {OUT}")


if __name__ == "__main__":
    {"crop": cmd_crop, "run": cmd_run, "score": cmd_score}[sys.argv[1]]()
