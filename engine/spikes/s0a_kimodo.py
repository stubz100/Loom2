"""S0 · trial (a): does a model make a better way from one pose to another than going straight? (proto05 step S0, D315; marks: .docs/proto05/18).

Ten pairs of poses, 3 seconds apart: six out of the free movements (Quaternius, CC0), four out of storyboard pictures read with SAM 3D Body (T1's pictures).
This part runs in the orchestrator's environment: it takes the poses out of their files and, afterwards, measures and draws. The model itself runs in
Kimodo's own environment: s0a_kimodo_run.py.

  orchestrator/.venv/Scripts/python.exe engine/spikes/s0a_kimodo.py poses            → out/s0/a/poses.json
  orchestrator/.venv/Scripts/python.exe engine/spikes/s0a_kimodo.py score            → out/s0/a/score.json
  orchestrator/.venv/Scripts/python.exe engine/spikes/s0a_kimodo.py films            → out/s0/a/<pair>.mp4 and .jpg, three ways side by side, which is which in key.json
"""
from __future__ import annotations

import hashlib
import json
import sys
from fractions import Fraction
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO / "engine" / "spikes"), str(REPO / "orchestrator")]
S0 = REPO / "engine" / "spikes" / "out" / "s0"
OUT = S0 / "a"
LIBRARY = Path("F:/loom2-models/motion/quaternius-ual1/Animation Library[Standard]/Godot/AnimationLibrary_Godot_Standard.glb")
T1 = REPO / "engine" / "spikes" / "out" / "t1" / "state" / "engine_out" / "t1" / "bf16"
WAYS = ("straight", "raw", "corrected")
FPS = 30


def unit(v):
    return np.asarray(v, float) / max(1e-9, float(np.linalg.norm(v)))


# ---- the poses -------------------------------------------------------------------------------------------------------------------
def from_library(rig, anim: str, t: float, head_rest) -> dict[str, list[float]]:
    """One moment of a free movement: the points both sources share, x to the figure's left, y up, z the way it looks."""
    from e25_hands import qmul, qrot
    pos, rot = rig.pose(anim, t)
    P = lambda n: rig.p(pos, n)                                                 # noqa: E731
    hd = qmul(rot[rig.by_name["DEF-head"]], np.array([-head_rest[0], -head_rest[1], -head_rest[2], head_rest[3]]))
    out = {"neck": P("DEF-neck"), "chest": P("DEF-spine.003"), "belly": P("DEF-spine.001"), "face": qrot(hd, np.array([0, 0, 1.0])), "crown": qrot(hd, np.array([0, 1.0, 0]))}
    for s, side in (("L", "l"), ("R", "r")):
        out |= {f"{side}_shoulder": P(f"DEF-upper_arm.{s}"), f"{side}_elbow": P(f"DEF-forearm.{s}"), f"{side}_wrist": P(f"DEF-hand.{s}"),
                f"{side}_palm": P(f"DEF-f_middle.01.{s}") if f"DEF-f_middle.01.{s}" in rig.by_name else P(f"DEF-middle.01.{s}"),
                f"{side}_hip": P(f"DEF-thigh.{s}"), f"{side}_knee": P(f"DEF-shin.{s}"), f"{side}_ankle": P(f"DEF-foot.{s}"), f"{side}_toe": P(f"DEF-toe.{s}")}
    return {k: [float(x) for x in v] for k, v in out.items()}


def from_picture(person: dict[str, list[float]]) -> dict[str, list[float]]:
    """Somebody read out of a picture: camera space (x right, y down, z away) turned to y up, z towards the camera."""
    p = {k: np.array([v[0], -v[1], -v[2]], float) for k, v in person.items()}
    ears = (p["REar"] + p["LEar"]) / 2
    face = unit(p["Nose"] - ears)
    across = unit(p["LEar"] - p["REar"])
    crown = unit(np.cross(face, across))
    out = {"neck": p["Neck"], "face": unit(np.cross(across, crown)), "crown": crown}
    for s, side in (("L", "l"), ("R", "r")):
        out |= {f"{side}_shoulder": p[f"{s}Shoulder"], f"{side}_elbow": p[f"{s}Elbow"], f"{side}_wrist": p[f"{s}Wrist"], f"{side}_palm": p.get(f"{s}_middle1"),
                f"{side}_hip": p[f"{s}Hip"], f"{side}_knee": p[f"{s}Knee"], f"{side}_ankle": p[f"{s}Ankle"]}   # no toes in the file: the foot keeps the shin's turn
    return {k: [float(x) for x in v] for k, v in out.items() if v is not None}


def turned(pose: dict, deg: float) -> dict:
    a = np.radians(deg)
    m = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
    return {k: [float(x) for x in m @ np.array(v)] for k, v in pose.items()}


def moved(pose: dict, x: float, z: float) -> dict:
    return {k: (v if k in ("face", "crown") else [v[0] + x, v[1], v[2] + z]) for k, v in pose.items()}


def centred(pose: dict) -> dict:
    """Its hips over the middle."""
    return moved(pose, -(pose["l_hip"][0] + pose["r_hip"][0]) / 2, -(pose["l_hip"][2] + pose["r_hip"][2]) / 2)


def poses() -> None:
    from e25_hands import Rig
    OUT.mkdir(parents=True, exist_ok=True)
    rig = Rig(LIBRARY)
    head_rest = rig.pose("Idle_Loop", 0.0)[1][rig.by_name["DEF-head"]]
    lib = lambda a, t: from_library(rig, a, t, head_rest)                       # noqa: E731
    low = min(np.arange(0, 5.2, 0.1), key=lambda t: min(lib("Fixing_Kneeling", t)["l_wrist"][1], lib("Fixing_Kneeling", t)["r_wrist"][1]))
    idle = lib("Idle_Loop", 0.0)
    pairs = {
        "stand_sit": (lib("Sitting_Enter", 0.0), lib("Sitting_Enter", 1.3)),
        "stand_crouch": (centred(idle), centred(lib("Crouch_Idle_Loop", 0.0))),
        "stand_floor": (centred(idle), centred(lib("Fixing_Kneeling", float(low)))),
        "walk_stand": (centred(lib("Walk_Loop", 0.3)), moved(centred(idle), 0.0, 2.0)),
        "turn_round": (centred(idle), turned(centred(lib("Idle_Loop", 1.2)), 180.0)),
        "sit_stand": (lib("Sitting_Exit", 0.0), lib("Sitting_Exit", 1.03)),
    }
    said = {"stand_floor": {"at": round(float(low), 2)}}
    files = {k: next(iter(sorted(T1.glob(f"{k}*.glb"))), None) for k in ("01_", "02_", "03_", "09_", "10_", "11_")}
    if all(files.values()):
        from t1_read_poses import people_of
        # everybody from left to right in the picture, as they stand there
        who = {k: sorted(people_of(f), key=lambda p: p["Neck"][0] / p["Neck"][2]) for k, f in files.items()}
        pic = lambda k, i: centred(from_picture(who[k][i]))                     # noqa: E731
        reach = pic("01_", 1)
        ahead = unit([reach["face"][0], 0, reach["face"][2]])
        pairs |= {
            "push_hip": (pic("02_", 0), pic("01_", 0)),                         # both arms thrown up → a hand on the hip
            "point_touch": (pic("02_", 1), moved(reach, 0.6 * ahead[0], 0.6 * ahead[2])),   # pointing → one step nearer, a hand on somebody
            "chair_stand": (pic("03_", 0), moved(pic("09_", 1), 0.0, 0.45)),    # on a chair → standing in front of it
            "stand_squat": (pic("11_", 0), pic("10_", 1)),                      # standing → squatting
        }
    (OUT / "poses.json").write_text(json.dumps({"pairs": {k: list(v) for k, v in pairs.items()}, "said": said}, indent=1), encoding="utf-8")
    print(len(pairs), "pairs:", ", ".join(pairs))


# ---- measuring -------------------------------------------------------------------------------------------------------------------
def score() -> dict:
    got = json.loads((OUT / "runs.json").read_text(encoding="utf-8"))
    res: dict = {"pairs": {}}
    for k, r in got["pairs"].items():
        z = np.load(OUT / f"{k}.npz")
        names = [str(n) for n in z["names"]]
        rest = {n: float(z["rest"][names.index(n)][1] - z["floor"]) for n in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase")}
        row: dict = {"s": r["s"], "s_corrected": r.get("s_corrected")}
        for w in WAYS:
            p = z[w]                                                            # [pictures, joints, 3], metres, the floor at 0
            ends = np.linalg.norm(p[[0, -1]] - z["held"], axis=-1)              # how far from what was given
            slid, down = 0.0, 0
            for n, up in rest.items():
                j = p[:, names.index(n)]
                on = (j[1:, 1] < up + 0.03) & (j[:-1, 1] < up + 0.03)           # within 3 cm of where it is when the foot stands
                slid += float(np.linalg.norm(np.diff(j[:, [0, 2]], axis=0), axis=-1)[on].sum())
                down += int(on.sum())
            row[w] = {"end_cm": round(float(np.median(ends)) * 100, 2), "end_worst_cm": round(float(ends.max()) * 100, 1),
                      "slide_cm_s": round(slid / max(1, down) * FPS * 100, 2), "down": round(down / (4 * (len(p) - 1)), 2),
                      "under_cm": round(max(0.0, -float((p[:, [names.index(n) for n in rest], 1] - np.array(list(rest.values()))).min())) * 100, 1)}
        for w in ("raw", "corrected"):
            row[w]["slide_of_straight"] = round(row[w]["slide_cm_s"] / max(0.01, row["straight"]["slide_cm_s"]), 2)
        res["pairs"][k] = row
    for w in ("raw", "corrected"):
        rows = [v[w] for v in res["pairs"].values()]
        res[w] = {"ends_within_5_cm": sum(x["end_cm"] <= 5 for x in rows), "of": len(rows), "slide_of_straight_middle": round(float(np.median([x["slide_of_straight"] for x in rows])), 2)}
    (OUT / "score.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    for k, v in res["pairs"].items():
        print(f"{k:12}", f"{v['s']:5.0f} s", " | ".join(f"{w}: ends {v[w]['end_cm']:4.1f} (worst {v[w]['end_worst_cm']:4.1f}) slide {v[w]['slide_cm_s']:5.1f} down {v[w]['down']:.2f} under {v[w]['under_cm']}" for w in WAYS))
    print({w: res[w] for w in ("raw", "corrected")})
    return res


# ---- drawing ---------------------------------------------------------------------------------------------------------------------
LIMBS = [("Hips", "Spine1", .13), ("Spine1", "Spine2", .13), ("Spine2", "Chest", .14), ("Chest", "Neck1", .12), ("Neck1", "Neck2", .055), ("Neck2", "Head", .055), ("LeftArm", "RightArm", .07), ("LeftLeg", "RightLeg", .1),
         *[(f"{s}{a}", f"{s}{b}", r) for s in ("Left", "Right") for a, b, r in (("Arm", "ForeArm", .05), ("ForeArm", "Hand", .04), ("Hand", "HandMiddleEnd", .035), ("Leg", "Shin", .075), ("Shin", "Foot", .052), ("Foot", "ToeBase", .045))]]
COLOUR = {"Left": (92, 148, 222), "Right": (226, 138, 74), "": (196, 196, 200)}


def draw(p: np.ndarray, names: list[str], view: tuple, size: tuple[int, int], words: str):
    """One figure as thick limbs on a floor of half-metre squares; its left side blue, its right side orange."""
    from PIL import Image, ImageDraw
    w, h = size
    im = Image.new("RGB", size, (38, 39, 43))
    d = ImageDraw.Draw(im)
    eye, right, up, ahead, f = view

    def at(q):
        v = np.asarray(q, float) - eye
        z = max(0.1, float(v @ ahead))
        return w / 2 + f * float(v @ right) / z, h / 2 - f * float(v @ up) / z, z
    for i in np.arange(-4, 4.01, 0.5):
        for a, b in (((i, 0, -4), (i, 0, 4)), ((-4, 0, i), (4, 0, i))):
            n = 24
            pts = [np.array(a) + (np.array(b) - np.array(a)) * t / n for t in range(n + 1)]
            for u, v in zip(pts, pts[1:]):
                if float((u - eye) @ ahead) > 0.4 and float((v - eye) @ ahead) > 0.4:
                    d.line([at(u)[:2], at(v)[:2]], fill=(66, 67, 72), width=1)
    J = {n: p[i] for i, n in enumerate(names)}
    todo = [(at((J[a] + J[b]) / 2)[2], a, b, r) for a, b, r in LIMBS]
    head = J["Head"] + (J["Head"] - J["Neck2"]) * 0.9
    todo.append((at(head)[2], "head", "", .105))
    for n in ("LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase"):           # a shadow under each foot: it shows sliding and floating
        x, y, z = at([J[n][0], 0, J[n][2]])
        r = f * 0.06 / z
        d.ellipse([x - r, y - r * 0.4, x + r, y + r * 0.4], fill=(22, 22, 25))
    for z, a, b, r in sorted(todo, key=lambda t: -t[0]):
        side = "Left" if a.startswith("Left") and b.startswith("Left") else "Right" if a.startswith("Right") and b.startswith("Right") else ""
        ends = [at(head)] if a == "head" else [at(J[a]), at(J[b])]
        for grow, c in ((2, (18, 18, 20)), (0, COLOUR[side])):
            px = [f * r / e[2] + grow for e in ends]
            if len(ends) == 2:
                d.line([ends[0][:2], ends[1][:2]], fill=c, width=max(1, int(2 * min(px))))
            for e, q in zip(ends, px):
                d.ellipse([e[0] - q, e[1] - q, e[0] + q, e[1] + q], fill=c)
    d.text((10, 8), words, fill=(230, 230, 230))
    return im


def films() -> None:
    import av
    from PIL import Image
    key = {}
    for f in sorted(OUT.glob("*.npz")):
        k = f.stem
        z = np.load(f)
        names = [str(n) for n in z["names"]]
        order = sorted(WAYS, key=lambda w: hashlib.sha256(f"{k}/{w}/2027".encode()).hexdigest())   # which is which is not shown
        key[k] = dict(zip("ABC", order))
        pts = np.concatenate([z[w][:, :, :] for w in WAYS])
        mid = (pts.reshape(-1, 3).min(0) + pts.reshape(-1, 3).max(0)) / 2
        aim = np.array([mid[0], 0.85, mid[2]])
        start = z["held"][0]
        across = start[names.index("LeftLeg")] - start[names.index("RightLeg")]
        face = unit(np.cross([across[0], 0, across[2]], [0, 1, 0]))             # the way it looks at the start; the camera stands three quarters in front
        a = np.radians(50)
        m = np.array([[np.cos(a), 0, np.sin(a)], [0, 1, 0], [-np.sin(a), 0, np.cos(a)]])
        way = unit(m @ face + np.array([0, 0.28, 0]))
        size = (560, 560)
        reach = max(2.1, float((pts.reshape(-1, 3).max(0) - pts.reshape(-1, 3).min(0))[[0, 2]].max()) + 1.0)
        eye = aim + way * (reach * 1.9)
        ahead = unit(aim - eye)
        right = unit(np.cross(ahead, [0, 1, 0]))
        view = (eye, right, np.cross(right, ahead), ahead, size[0] * 1.55)
        n = len(z["straight"])
        shots = []
        with av.open(str(OUT / f"{k}.mp4"), "w") as out:
            s = out.add_stream("libx264", rate=Fraction(FPS, 1))
            s.width, s.height, s.pix_fmt = size[0] * 3, size[1], "yuv420p"
            s.options = {"crf": "18"}
            for i in [0] * 12 + list(range(n)) + [n - 1] * 18:
                im = Image.new("RGB", (size[0] * 3, size[1]))
                for c, (letter, w) in enumerate(key[k].items()):
                    im.paste(draw(z[w][i], names, view, size, f"{letter}"), (c * size[0], 0))
                for pkt in s.encode(av.VideoFrame.from_image(im)):
                    out.mux(pkt)
            for pkt in s.encode():
                out.mux(pkt)
        sheet = Image.new("RGB", (8 * 280, 3 * 280))
        for c, (letter, w) in enumerate(key[k].items()):
            for x, i in enumerate(np.linspace(0, n - 1, 8).round().astype(int)):
                sheet.paste(draw(z[w][i], names, view, size, f"{letter}  {i / FPS:.1f} s").resize((280, 280), Image.LANCZOS), (x * 280, c * 280))
        sheet.save(OUT / f"{k}.jpg", quality=90)
        shots.append(k)
        print(k, flush=True)
    (OUT / "key.json").write_text(json.dumps(key, indent=1), encoding="utf-8")


if __name__ == "__main__":
    {"poses": poses, "score": score, "films": films}[sys.argv[1]]()
