"""proto05/24 §4 (D319): one movement into another by Kimodo, against loom2's own way. Marks: .docs/proto05/24. Runs in Kimodo's own environment
(s0a_kimodo_run.py), on the processor, without words.

  engine/spikes/out/s0/kimodo_dl/venv/Scripts/python.exe engine/spikes/s6_joins.py run <shard> <of> [--threads 6]   → out/s6/join/<n>.npz
  orchestrator/.venv/Scripts/python.exe engine/spikes/s6_joins.py score | films
"""
from __future__ import annotations

import hashlib
import json
import sys
import time
from pathlib import Path

import numpy as np

REPO = Path(__file__).resolve().parents[2]
S6 = REPO / "engine" / "spikes" / "out" / "s6"
OUT = S6 / "join"
sys.path[:0] = [str(REPO / "engine" / "spikes")]
GIVEN, GAP, FPS, TAIL = 5, 30, 30, 25                                           # given pictures on each side, pictures between, and how much of each movement is kept for looking


def run(shard: int, of: int) -> None:
    from s0a_kimodo_run import STEPS, Rig30, load, slerp                       # first: it says where Kimodo lies

    import torch
    from kimodo.constraints import FullBodyConstraintSet
    model = load()
    sk, rig = model.skeleton, Rig30(model.skeleton)
    legs = float(np.linalg.norm(rig.off("LeftLeg", "LeftShin")) + np.linalg.norm(rig.off("LeftShin", "LeftFoot")))
    src = json.loads((S6 / "joins.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    for k, (name, j) in enumerate(src.items()):
        if k % of != shard:
            continue
        put = []
        for side in ("a", "b"):
            p0 = j[side][0]
            grow = legs / sum(np.linalg.norm(np.subtract(p0[f"l_{u}"], p0[f"l_{v}"])) for u, v in (("hip", "knee"), ("knee", "ankle")))
            put.append([rig.pose(p, grow) for p in j[side]])
        a, b = put
        t = np.radians(j["turn"])
        T = np.array([[np.cos(t), 0, np.sin(t)], [0, 1, 0], [-np.sin(t), 0, np.cos(t)]])
        b = [(np.einsum("ij,njk->nik", T, G), T @ r) for G, r in b]
        flat = np.array([1.0, 0, 1.0])
        va, vb = ((s[GIVEN - 1][1] - s[0][1]) * flat / (GIVEN - 1) if s is b else (s[-1][1] - s[-GIVEN][1]) * flat / (GIVEN - 1) for s in (a, b))
        go = a[-1][1] * flat + (va + vb) / 2 * (GAP + 1) - b[0][1] * flat       # the second begins as far on as one gets at the mean of both speeds
        b = [(G, r + go) for G, r in b]
        shift = a[-GIVEN][1] * flat
        a, b = ([(G, r - shift) for G, r in s] for s in (a, b))
        ends = a[-GIVEN:] + b[:GIVEN]
        held = np.stack([rig.points(G, r) for G, r in ends])
        LA, LB = rig.local(a[-1][0]), rig.local(b[0][0])
        ours = []
        for n in range(GAP):
            x = (n + 1) / (GAP + 1)
            w = x * x * (3 - 2 * x)
            ours.append(rig.points(rig.world(np.stack([slerp(p, q, w) for p, q in zip(LA, LB)])), a[-1][1] * (1 - w) + b[0][1] * w))
        frames = list(range(GIVEN)) + list(range(GIVEN + GAP, 2 * GIVEN + GAP))
        con = FullBodyConstraintSet(sk, torch.tensor(frames), torch.tensor(held, dtype=torch.float32), torch.tensor(np.stack([G for G, _ in ends]), dtype=torch.float32))
        hips = held[0][rig.i["RightLeg"]] - held[0][rig.i["LeftLeg"]]
        torch.manual_seed(20270102)                                             # one seed for all ten, and the first result counts
        t0 = time.time()
        with torch.inference_mode():
            o = model([""], [2 * GIVEN + GAP], num_denoising_steps=STEPS, multi_prompt=True, constraint_lst=[con], num_samples=1, post_processing=False, return_numpy=False,
                      first_heading_angle=torch.tensor([float(np.arctan2(hips[2], -hips[0]))]), progress_bar=lambda x: x)
        s = time.time() - t0
        keep = sk.get_skel_slice(sk.somaskel77)
        before, after = (np.stack([rig.points(G, r) for G, r in q]) for q in (a, b))
        np.savez_compressed(OUT / f"{k}.npz", names=np.array(rig.names), rest=rig.rest, floor=rig.floor, held=held, ours=np.stack(ours), model=o["posed_joints"][0][:, keep].numpy(), before=before, after=after, title=name, s=s)
        print(name, round(s, 1), "s", flush=True)


def ways(z) -> dict[str, np.ndarray]:
    """The join by each way with the given pictures around it, as it would stand on the timeline: outside the join the movements themselves."""
    return {"ours": np.concatenate([z["before"], z["ours"], z["after"]]), "model": np.concatenate([z["before"][:-GIVEN], z["model"], z["after"][GIVEN:]])}


def slide(p, names, rest) -> float:
    s, n = 0.0, 0
    for k in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"):
        q, up = p[:, names.index(k)], rest[k]
        on = (q[1:, 1] < up + 0.03) & (q[:-1, 1] < up + 0.03)
        s += float(np.linalg.norm(np.diff(q[:, [0, 2]], axis=0), axis=-1)[on].sum())
        n += int(on.sum())
    return s / max(1, n) * FPS * 100


def score() -> None:
    rows = []
    for f in sorted(OUT.glob("*.npz"), key=lambda f: int(f.stem)):
        z = np.load(f)
        names = [str(n) for n in z["names"]]
        rest = {n: float(z["rest"][names.index(n)][1] - z["floor"]) for n in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase")}
        g, m, h = GIVEN, z["model"], z["held"]
        met = np.linalg.norm(np.concatenate([m[:g], m[-g:]]) - h, axis=-1) * 100
        step = lambda p: np.linalg.norm(np.diff(p, axis=0), axis=-1).max(-1) * 100   # noqa: E731 — the fastest joint of each picture, cm
        most = max(step(h[:g]).max(), step(h[g:]).max())
        row = {"title": str(z["title"]), "s": float(z["s"]), "met": float(np.median(met)), "met_worst": float(met.max()), "recorded": (slide(z["before"], names, rest) + slide(z["after"], names, rest)) / 2, "given_step": float(most)}
        for w, p in (("ours", z["ours"]), ("model", m[g:-g])):
            full = np.concatenate([h[g - 1:g], p, h[g:g + 1]])                  # into what really stands beside it
            row[w] = {"slide": slide(full, names, rest), "seam": float(max(step(full)[0], step(full)[-1])) / most, "fastest": float(step(full).max()), "under": max(0.0, -float((p[:, [names.index(n) for n in rest], 1] - np.array(list(rest.values()))).min()) * 100)}
        rows.append(row)
        print(f"{row['title']:34} {row['s']:5.1f} s | met {row['met']:.1f} (worst {row['met_worst']:.1f}) | slide: recorded {row['recorded']:5.1f}, ours {row['ours']['slide']:5.1f}, model {row['model']['slide']:5.1f} | seam: ours {row['ours']['seam']:.2f} model {row['model']['seam']:.2f} of the fastest given ({most:.1f} cm) | under: ours {row['ours']['under']:.0f} model {row['model']['under']:.0f}")
    (S6 / "joins_score.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    print("slides less:", sum(r["model"]["slide"] < r["ours"]["slide"] for r in rows), "of", len(rows), "| of the recordings', middle:", round(float(np.median([r["model"]["slide"] / max(0.1, r["recorded"]) for r in rows])), 2), "ours", round(float(np.median([r["ours"]["slide"] / max(0.1, r["recorded"]) for r in rows])), 2),
          "| no seam:", sum(r["model"]["seam"] <= 1.5 and r["met"] <= 3 for r in rows))


def films() -> None:
    import av
    from PIL import Image

    from s0a_kimodo import draw, unit
    from fractions import Fraction
    key = {}
    files = sorted(OUT.glob("*.npz"), key=lambda f: int(f.stem))
    sheet = Image.new("RGB", (10 * 190, 2 * len(files) * 190))
    size = (460, 460)
    for r, f in enumerate(files):
        z = np.load(f)
        names = [str(n) for n in z["names"]]
        W = ways(z)
        lo, hi = len(z["before"]) - TAIL, len(z["before"]) + GAP + TAIL
        order = sorted(W, key=lambda w: hashlib.sha256(f"{f.stem}/{w}/0102".encode()).hexdigest())
        key[f.stem] = dict(zip("AB", order))
        pts = np.concatenate([p[lo:hi] for p in W.values()]).reshape(-1, 3)
        mid = (pts.min(0) + pts.max(0)) / 2
        aim = np.array([mid[0], 0.85, mid[2]])
        way = unit([0.95, 0.28, 0.3])
        eye = aim + way * (max(2.1, float((pts.max(0) - pts.min(0))[[0, 2]].max()) + 0.8) * 1.9)
        ahead = unit(aim - eye)
        right = unit(np.cross(ahead, [0, 1, 0]))
        view = (eye, right, np.cross(right, ahead), ahead, size[0] * 1.55)
        with av.open(str(OUT / f"{f.stem}.mp4"), "w") as out:
            s = out.add_stream("libx264", rate=Fraction(FPS, 1))
            s.width, s.height, s.pix_fmt = size[0] * 2, size[1], "yuv420p"
            s.options = {"crf": "18"}
            for i in list(range(lo, hi)) + [hi - 1] * 8:
                im = Image.new("RGB", (size[0] * 2, size[1]))
                inside = len(z["before"]) <= i < len(z["before"]) + GAP
                for c, (letter, w) in enumerate(key[f.stem].items()):
                    im.paste(draw(W[w][i], names, view, size, f"{letter}  {z['title']}{'   · between ·' if inside else ''}"), (c * size[0], 0))
                for pkt in s.encode(av.VideoFrame.from_image(im)):
                    out.mux(pkt)
            for pkt in s.encode():
                out.mux(pkt)
        for c, (letter, w) in enumerate(key[f.stem].items()):
            for x, i in enumerate(np.linspace(len(z["before"]) - 4, len(z["before"]) + GAP + 3, 10).round().astype(int)):
                sheet.paste(draw(W[w][i], names, view, size, f"{letter} {z['title'] if x == 0 else ''}").resize((190, 190), Image.LANCZOS), (x * 190, (2 * r + c) * 190))
        print(f.stem, flush=True)
    sheet.save(S6 / "joins.jpg", quality=90)
    (S6 / "joins_key.json").write_text(json.dumps(key, indent=1), encoding="utf-8")


if __name__ == "__main__":
    if sys.argv[1] == "run":
        import torch
        torch.set_num_threads(int(sys.argv[sys.argv.index("--threads") + 1]) if "--threads" in sys.argv else 6)
        run(int(sys.argv[2]), int(sys.argv[3]))
    else:
        {"score": score, "films": films}[sys.argv[1]]()
