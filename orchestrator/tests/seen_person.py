"""S3 (D316): somebody whose joints are known, and what SDPose would say of them seen from any side: for the tests of the reading
(test_model_joints_s3.py) and for the fake engine when it runs by itself (fake_comfy.py, the browser scenarios)."""
from __future__ import annotations

import numpy as np

from loom2.body import FINGERS
from loom2.model_joints import BODY, FEET, HAND
from loom2.tools.model_views import View, axes


def person() -> dict[str, list[float]]:
    """Somebody in a model's own frame: shares of the height, facing +z, the left at +x; the two sides not alike, as in life."""
    half = {"shoulder": (0.11, 0.81, -0.02), "elbow": (0.18, 0.66, -0.02), "wrist": (0.23, 0.53, 0.03), "hip": (0.06, 0.52, -0.01), "knee": (0.065, 0.29, 0.0), "ankle": (0.07, 0.06, -0.03),
            "eye": (0.018, 0.94, 0.08), "ear": (0.042, 0.93, 0.01), "toe": (0.08, 0.012, 0.09), "small": (0.1, 0.012, 0.07), "heel": (0.065, 0.015, -0.06)}
    p = {"nose": [0.0, 0.92, 0.1]}
    for s, k in (("r", -1), ("l", 1)):
        p |= {f"{s}_{j}": [k * x + 0.004 * (k > 0), y - 0.006 * (k > 0), z] for j, (x, y, z) in half.items()}
        w = np.array(p[f"{s}_wrist"])
        for i, f in enumerate(FINGERS):
            base = w + np.array([k * 0.008, -0.045 if i else -0.015, 0.03 - 0.013 * i])
            step = np.array([k * 0.003, -0.013, 0.012 if not i else 0.0])
            p |= {(f"{s}_{f}{n + 1}" if n < 3 else f"{s}_{f}_tip"): (base + step * n).tolist() for n in range(4)}
        p[f"{s}_palm"] = w.tolist()
    p["neck_mid"] = ((np.array(p["r_shoulder"]) + np.array(p["l_shoulder"])) / 2).tolist()
    return p


def sides(seen: list[View], p: dict[str, list[float]], blind=lambda view, name: False, px: int = 1024) -> list[dict]:
    """What the reader says of every picture: points in pixels, the right hand under the name of the left, as the engine's node has them."""
    out = []
    for v in seen:
        r, u, _ = axes(v.yaw, v.pitch)

        def row(names: tuple[str, ...], before: str = "") -> list[float]:
            q: list[float] = []
            for n in names:
                d = np.array(p.get(before + n, [0, 0, 0])) - np.array(v.at)  # noqa: B023
                sure = 0.0 if before + n not in p or blind(v, before + n) else 0.9  # noqa: B023
                q += [float((d @ r / v.span + 0.5) * px), float((0.5 - d @ u / v.span) * px), sure]  # noqa: B023
            return q
        out.append({"people": [{"pose_keypoints_2d": row(BODY), "foot_keypoints_2d": row(FEET), "hand_left_keypoints_2d": row(HAND, "r_"), "hand_right_keypoints_2d": row(HAND, "l_")}],
                    "canvas_width": px, "canvas_height": px})
    return out


def every_side() -> list[dict]:
    """The answer to a reading with the settings as they come."""
    from loom2.model_joints import views
    from loom2.recipes import JointsHow
    return sides(views(JointsHow(), "body", None), person())
