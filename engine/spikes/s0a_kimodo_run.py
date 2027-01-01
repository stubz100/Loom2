"""S0 · trial (a), the part that runs in Kimodo's own environment (Python 3.11, torch on the processor): engine/spikes/out/s0/kimodo_dl/venv.

Loads Kimodo-SOMA-RP-v1.2 without its word part (a stand-in that answers zeros, which is what Kimodo itself puts in for no words), takes the pairs of
poses prepared by s0a_kimodo.py, puts both on Kimodo's skeleton, and writes three ways from the one to the other: the straight one (loom2's own
in-between: every joint turns evenly, the hips go evenly, from rest to rest), Kimodo's as it comes, and Kimodo's with its own correction.

  engine/spikes/out/s0/kimodo_dl/venv/Scripts/python.exe engine/spikes/s0a_kimodo_run.py example | pairs [--threads 6]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
S0 = REPO / "engine" / "spikes" / "out" / "s0"
DL = S0 / "kimodo_dl"
OUT = S0 / "a"
sys.path[:0] = [str(DL / "code"), str(DL / "code" / "MotionCorrection" / "python")]

import numpy as np                                                              # noqa: E402
import torch                                                                    # noqa: E402

if not hasattr(torch.jit, "script"):                                            # gone from this torch; there it only made things faster
    torch.jit.script = lambda f=None, **_k: f if f is not None else (lambda g: g)

FRAMES = 90                                                                     # 3 s at Kimodo's own 30 pictures a second
STEPS = 100                                                                     # Kimodo's own default


class NoWords:
    """Stands where the word part would: zeros, and a length of nothing."""
    def __call__(self, texts):
        return torch.zeros(len(texts), 50, 4096), [0] * len(texts)

    def to(self, *_a, **_k):
        return self

    def eval(self):
        return self


def load():
    from omegaconf import OmegaConf
    from kimodo.model.loading import instantiate_from_dict
    cfg = OmegaConf.load(DL / "weights" / "config.yaml")
    conf = OmegaConf.to_container(OmegaConf.merge(cfg, {"checkpoint_dir": (DL / "weights").as_posix()}), resolve=True)
    conf.pop("checkpoint_dir", None)
    conf["text_encoder"] = None
    model = instantiate_from_dict(conf, overrides={"device": "cpu"})
    model.text_encoder = NoWords()
    return model.eval()


def example() -> None:
    from kimodo.constraints import load_constraints_lst
    t = time.time()
    model = load()
    print(f"loaded in {time.time() - t:.1f} s, {sum(p.numel() for p in model.parameters()) / 1e6:.0f} M", flush=True)
    d = DL / "code" / "kimodo" / "assets" / "demo" / "examples" / "kimodo-soma-rp"
    for e in sorted(d.iterdir()):
        meta = json.loads((e / "meta.json").read_text(encoding="utf-8"))
        m = np.load(e / "motion.npz")
        names = model.skeleton.somaskel77.bone_order_names
        pj = m["posed_joints"]
        low = {n: round(float(np.percentile(pj[:, names.index(n), 1], 10)), 3) for n in ("LeftFoot", "LeftToeBase", "RightFoot", "RightToeBase")} if pj.shape[1] == 77 else pj.shape
        print(e.name, {k: str(v)[:110] for k, v in meta.items()}, pj.shape, low, "hips", round(float(np.median(pj[:, 0, 1])), 3), flush=True)
    e = next(x for x in sorted(d.iterdir()) if "full_body" in x.name)
    cons = load_constraints_lst(str(e / "constraints.json"), model.skeleton)
    print("held:", [(c.name, c.frame_indices.tolist()[:12]) for c in cons], flush=True)
    n = int(max(int(c.frame_indices.max()) for c in cons)) + 1
    torch.manual_seed(1)
    t = time.time()
    with torch.inference_mode():
        o = model([""], [n], num_denoising_steps=STEPS, multi_prompt=True, constraint_lst=cons, num_samples=1, post_processing=False, return_numpy=True, progress_bar=lambda x: x)
    print(f"{n} pictures in {time.time() - t:.1f} s", {k: v.shape for k, v in o.items()}, flush=True)
    idx = model.skeleton.get_skel_slice(model.skeleton.somaskel77)
    for c in cons:
        if hasattr(c, "global_joints_positions"):
            d_ = np.linalg.norm(o["posed_joints"].reshape(-1, 77, 3)[c.frame_indices.numpy()][:, idx] - c.global_joints_positions.numpy(), axis=-1)
            print("  away from the held poses, middle and worst, cm:", round(float(np.median(d_)) * 100, 1), round(float(d_.max()) * 100, 1), flush=True)


# ---- both poses on Kimodo's skeleton ---------------------------------------------------------------------------------------------
def unit(v):
    return v / max(1e-9, float(np.linalg.norm(v)))


def between(u, v):
    """The shortest turn that brings u to v."""
    u, v = unit(u), unit(v)
    c = float(u @ v)
    if c > 0.999999:
        return np.eye(3)
    if c < -0.999999:
        a = unit(np.cross(u, [1.0, 0, 0] if abs(u[0]) < 0.9 else [0, 1.0, 0]))
        return 2 * np.outer(a, a) - np.eye(3)
    x = np.cross(u, v)
    k = np.array([[0, -x[2], x[1]], [x[2], 0, -x[0]], [-x[1], x[0], 0]])
    return np.eye(3) + k + k @ k / (1 + c)


def frame(x, up):
    """Axes from the way across and the way up (across counts in full)."""
    x = unit(x)
    z = unit(np.cross(x, up))
    return np.stack([x, np.cross(z, x), z], axis=1)


def slerp(a, b, w):
    """Between two turns (matrices), the short way, evenly."""
    d = a.T @ b
    ang = np.arccos(np.clip((np.trace(d) - 1) / 2, -1, 1))
    if ang < 1e-6:
        return a
    if ang > np.pi - 1e-3:                                                      # half round: the axis out of the symmetric part
        m = (d + np.eye(3)) / 2
        ax = unit(m[:, int(np.argmax(np.diag(m)))])
    else:
        ax = np.array([d[2, 1] - d[1, 2], d[0, 2] - d[2, 0], d[1, 0] - d[0, 1]]) / (2 * np.sin(ang))
    t = ang * w
    k = np.array([[0, -ax[2], ax[1]], [ax[2], 0, -ax[0]], [-ax[1], ax[0], 0]])
    return a @ (np.eye(3) + np.sin(t) * k + (1 - np.cos(t)) * k @ k)


class Rig30:
    """Kimodo's 30 joints, and a pose given as points put on them: every limb points where it points in the source, with Kimodo's own lengths."""

    def __init__(self, skeleton):
        self.sk = skeleton
        self.names = list(skeleton.bone_order_names)
        self.rest = skeleton.neutral_joints.double().numpy()
        self.parent = [int(x) for x in skeleton.joint_parents]
        self.i = {n: k for k, n in enumerate(self.names)}
        self.floor = float(min(self.rest[self.i[n]][1] for n in ("LeftToeBase", "RightToeBase"))) - self.toe_height()

    def toe_height(self) -> float:
        """How high the ball of the foot is while it stands, from Kimodo's own example movements."""
        d = DL / "code" / "kimodo" / "assets" / "demo" / "examples" / "kimodo-soma-rp"
        ys = []
        for e in d.iterdir():
            pj = np.load(e / "motion.npz")["posed_joints"]
            ys += [np.percentile(pj[:, self.i[n], 1], 20) for n in ("LeftToeBase", "RightToeBase")]
        return float(np.median(ys))

    def off(self, a, b):
        return self.rest[self.i[b]] - self.rest[self.i[a]]

    def pose(self, src: dict, grow: float) -> tuple[np.ndarray, np.ndarray]:
        """Turns of the 30 joints in the world, and where the hips are."""
        s = {k: np.array(v, float) for k, v in src.items()}
        mid = (s["l_hip"] + s["r_hip"]) / 2
        R: dict[str, np.ndarray] = {}
        up_low = s.get("belly", s["neck"]) - mid if "belly" in s else s["neck"] - mid
        up_high = s["neck"] - s["chest"] if "chest" in s else s["neck"] - mid
        R["Hips"] = frame(s["l_hip"] - s["r_hip"], up_low) @ frame(self.off("RightLeg", "LeftLeg"), [0, 1.0, 0]).T
        R["Chest"] = frame(s["l_shoulder"] - s["r_shoulder"], up_high) @ frame(self.off("RightArm", "LeftArm"), [0, 1.0, 0]).T
        R["Spine1"], R["Spine2"] = (slerp(R["Hips"], R["Chest"], w) for w in (1 / 3, 2 / 3))
        head = frame(np.cross(s["crown"], s["face"]), s["crown"])               # across, up, and ahead is what is left: x × up = ahead
        R["Head"] = head
        R["Neck1"], R["Neck2"] = (slerp(R["Chest"], head, w) for w in (1 / 3, 2 / 3))
        for side, q in (("Left", "l"), ("Right", "r")):
            R[f"{side}Shoulder"] = R["Chest"]
            for a, b, of, u, v in (("Arm", "ForeArm", "Shoulder", "shoulder", "elbow"), ("ForeArm", "Hand", "Arm", "elbow", "wrist"), ("Hand", "HandMiddleEnd", "ForeArm", "wrist", "palm"),
                                   ("Leg", "Shin", None, "hip", "knee"), ("Shin", "Foot", "Leg", "knee", "ankle"), ("Foot", "ToeBase", "Shin", "ankle", "toe")):
                base = R[f"{side}{of}"] if of else R["Hips"]
                if f"{q}_{v}" in s:
                    R[f"{side}{a}"] = between(base @ self.off(f"{side}{a}", f"{side}{b}"), s[f"{q}_{v}"] - s[f"{q}_{u}"]) @ base
                else:
                    R[f"{side}{a}"] = base
            R[f"{side}ToeBase"] = R[f"{side}Foot"]
        for n in self.names:                                                    # the ends turn with what holds them
            if n not in R:
                R[n] = R[self.names[self.parent[self.i[n]]]]
        G = np.stack([R[n] for n in self.names])
        p = self.points(G, np.zeros(3))
        low = min(p[self.i[n]][1] - (self.rest[self.i[n]][1] - self.floor) for n in ("LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"))
        return G, np.array([mid[0] * grow, -low, mid[2] * grow])                # the lowest foot stands on the floor

    def points(self, G, root):
        p = np.zeros((len(self.names), 3))
        for k, par in enumerate(self.parent):
            p[k] = root if par < 0 else p[par] + G[par] @ (self.rest[k] - self.rest[par])
        return p

    def local(self, G):
        return np.stack([G[k] if par < 0 else G[par].T @ G[k] for k, par in enumerate(self.parent)])

    def world(self, L):
        G = np.zeros_like(L)
        for k, par in enumerate(self.parent):
            G[k] = L[k] if par < 0 else G[par] @ L[k]
        return G


def pairs(only: list[str]) -> None:
    from kimodo.constraints import FullBodyConstraintSet
    from kimodo.postprocess import post_process_motion
    model = load()
    sk = model.skeleton
    rig = Rig30(sk)
    src = json.loads((OUT / "poses.json").read_text(encoding="utf-8"))["pairs"]
    legs = float(np.linalg.norm(rig.off("LeftLeg", "LeftShin")) + np.linalg.norm(rig.off("LeftShin", "LeftFoot")))
    print("the ball of a standing foot is", round(rig.toe_height() * 100, 1), "cm up; the ankle", round((rig.rest[rig.i["LeftFoot"]][1] - rig.floor) * 100, 1), flush=True)
    f = OUT / (f"runs_{only[0]}.json" if only else "runs.json")
    res = {"pairs": {}}
    for k in only or list(src):
        a, b = src[k]
        theirs = [sum(np.linalg.norm(np.subtract(p[f"l_{u}"], p[f"l_{v}"])) for u, v in (("hip", "knee"), ("knee", "ankle"))) for p in (a, b)]
        ends = [rig.pose(p, legs / t) for p, t in zip((a, b), theirs)]
        shift = np.array([ends[0][1][0], 0, ends[0][1][2]])                     # the first pose stands over the middle
        ends = [(G, r - shift) for G, r in ends]
        held = np.stack([rig.points(G, r) for G, r in ends])
        # the straight way: loom2's in-between for two new keys, from rest to rest
        LA, LB = (rig.local(G) for G, _ in ends)
        straight = []
        for n in range(FRAMES):
            t = n / (FRAMES - 1)
            w = t * t * (3 - 2 * t)
            straight.append(rig.points(rig.world(np.stack([slerp(x, y, w) for x, y in zip(LA, LB)])), ends[0][1] * (1 - w) + ends[1][1] * w))
        con = FullBodyConstraintSet(sk, torch.tensor([0, FRAMES - 1]), torch.tensor(held, dtype=torch.float32), torch.tensor(np.stack([G for G, _ in ends]), dtype=torch.float32))
        hips = held[0][rig.i["RightLeg"]] - held[0][rig.i["LeftLeg"]]
        torch.manual_seed(20270101)                                             # one seed for all ten, and the first result counts
        t0 = time.time()
        with torch.inference_mode():
            o = model([""], [FRAMES], num_denoising_steps=STEPS, multi_prompt=True, constraint_lst=[con], num_samples=1, post_processing=False, return_numpy=False,
                      first_heading_angle=torch.tensor([float(np.arctan2(hips[2], -hips[0]))]), progress_bar=lambda x: x)
            s = time.time() - t0
            local = sk.from_SOMASkeleton77(o["local_rot_mats"])
            t0 = time.time()
            fixed = post_process_motion(local, o["root_positions"], o["foot_contacts"][..., [0, 1, 3, 4]], sk, [con])
        keep = sk.get_skel_slice(sk.somaskel77)
        np.savez_compressed(OUT / f"{k}.npz", names=np.array(rig.names), rest=rig.rest, floor=rig.floor, held=held, straight=np.stack(straight), raw=o["posed_joints"][0][:, keep].numpy(),
                            corrected=fixed["posed_joints"][0].numpy(), contacts=o["foot_contacts"][0].numpy())
        res["pairs"][k] = {"s": round(s, 1), "s_corrected": round(time.time() - t0, 2)}
        print(k, res["pairs"][k], flush=True)
        f.write_text(json.dumps(res, indent=1), encoding="utf-8")


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("what")
    a.add_argument("names", nargs="*")
    a.add_argument("--threads", type=int, default=6)
    ns = a.parse_args()
    torch.set_num_threads(ns.threads)
    if ns.what == "pairs":
        pairs(ns.names)
    else:
        example()
