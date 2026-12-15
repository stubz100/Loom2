"""D231 (proto01_rig 02 §9): a character version's shell rig — how its shell is bound to the skeleton beyond the bind's own computing.

- `method`: the weighting (the frontend's shellWeights.ts): `sleeves` (the default: the heat with its arms held to the transfer from the
  fitted mannequin, E84), `heat` (E36 / D138), `visible` (the heat with the visibility test), `transfer` (from the mannequin).
- `weights`: the weights painted on the Shell bench — per placed mesh (its index in the shell's traversal) and per soup vertex of that mesh,
  the four segments and their four weights that replace the computed ones.
- `removed`: the faces taken away (a web at an armpit) — per mesh, the triangle indices of its soup.
- `clean`, `smooth`: SB4's tidying over the whole shell at every bind — weights under `clean` dropped (the rest normalised), the weights
  smoothed `smooth` times over the surface. A *Cut* (the surface split along a stroke, Blender's Rip) is kept as painted weights: each
  triangle under it given wholly to the limb or to the body, so the two sides part when posed instead of stretching a web.

Kept beside the story in `story/rigs/<pid>_<vid>.json` (fsio's atomic write), against the shell it was made for: a rig of another shell
is not applied (its vertices are not this shell's) — read back as the default, marked `stale`.
"""
from __future__ import annotations

from pathlib import Path
from typing import Literal

from pydantic import BaseModel, Field

from .fsio import atomic_write_json, read_json_or, utc_now
from .params import p

SHELL_RIG_SCHEMA = 1
Method = Literal["sleeves", "heat", "visible", "transfer"]


class ShellRig(BaseModel):
    schema_version: int = SHELL_RIG_SCHEMA
    shell_asset_id: str | None = None
    method: Method = "sleeves"
    weights: dict[str, dict[str, list[float]]] = Field(default_factory=dict)   # mesh → soup vertex → [s0..s3, w0..w3]
    removed: dict[str, list[int]] = Field(default_factory=dict)                 # mesh → soup triangle indices
    clean: float = Field(0.0, ge=0.0, le=0.5)                                   # SB4: weights under this dropped, every bind
    smooth: int = Field(0, ge=0, le=40)                                         # SB4: passes of smoothing over the surface, every bind
    # D234 (proto01_rig 02 §13): the automatic weights' own values (shellWeights.ts) — the defaults what every bind ran with
    heat_core_cm: float = Field(1.0, ge=0.1, le=10.0, description="The heat a bone gives a point falls as 1 / (distance² + core²): a larger core "
                                "spreads each bone's heat further and softer (1 cm: what every shell so far was bound with).", json_schema_extra=p("heat core", step=0.1, unit="cm"))
    iterations: int = Field(600, ge=50, le=3000, description="The surface solve's iterations for each bone's heat (and the transfer's fill). More: "
                            "settled further on a large shell, slower.", json_schema_extra=p("solve iterations", step=50))
    reach: float = Field(0.05, ge=0.005, le=0.25, description="How far a shell point copies the fitted mannequin's weights from its nearest mannequin "
                         "point, as a share of the shell's size (0.05). Further: more of the shell copied, coats and sleeves included.",
                         json_schema_extra=p("transfer reach", step=0.005))
    facing_deg: float = Field(35.0, ge=5.0, le=90.0, description="A shell point copies the mannequin's weights only when their surfaces face within "
                              "this angle (35°): an arm's inside does not take the chest's.", json_schema_extra=p("facing within", step=1, unit="°"))
    leg_cm: float = Field(3.0, ge=0.5, le=10.0, description="A point the mannequin gives mostly to a leg is copied only this near (3 cm): a coat's "
                          "hem between the legs keeps the heat.", json_schema_extra=p("leg nearer than", step=0.5, unit="cm"))
    transfer_smooth: int = Field(8, ge=0, le=60, description="Passes of smoothing over the transferred weights (8).", json_schema_extra=p("transfer smoothing", step=1))
    hybrid_smooth: int = Field(24, ge=0, le=80, description="The hybrid's: passes of smoothing over the arms' share before it holds the heat (24, E84: "
                               "wider than the transfer's own, so the hold has no seam).", json_schema_extra=p("hybrid smoothing", step=1))
    # D236 (.docs/racks 00 §3): placing the shell on the figure (proxy.ts' bindProxy) — the defaults what every bind ran with
    hand_cm: float = Field(18.0, ge=5.0, le=40.0, description="The hand's length past the wrist on the forearm: the shell's own hand (Pixal3D's "
                           "mitten) is folded into it when the hand rig draws the hands (18 cm).", json_schema_extra=p("hand past the wrist", step=0.5, unit="cm"))
    fold_depth_cm: float = Field(30.0, ge=1.0, le=100.0, description="A shell point lying further than this in front of or behind its bone is not "
                                 "the hand's, and is not folded (30 cm).", json_schema_extra=p("fold depth", step=1, unit="cm"))
    fold_hand_depth_cm: float = Field(40.0, ge=1.0, le=100.0, description="… within the picture's hand region (a hand reaching forward: 40 cm).",
                                      json_schema_extra=p("fold depth at the hand", step=1, unit="cm"))
    shoe_miss_cm: float = Field(6.0, ge=0.0, le=50.0, description="A shoe whose ball and toe miss the foot placed from the character's feet by more "
                                "than this is not rigged: it rides on the shin (6 cm).", json_schema_extra=p("shoe may miss by", step=0.5, unit="cm"))
    foot_per_leg: float = Field(0.3, ge=0.1, le=0.6, description="A foot's length per leg length when the foot's own shape does not say (0.3).",
                                json_schema_extra=p("foot per leg", step=0.01))
    point_conf: float = Field(0.3, ge=0.05, le=0.95, description="How sure the picture's nose and hand points must be for the shell to be placed "
                              "by its picture and its hands found (0.3).", json_schema_extra=p("point sureness", step=0.05))
    revision: int = 0
    updated_at: str | None = None
    stale: bool = False                                                       # read back for another shell than the one it was made on


def rig_path(story_dir: Path, pid: str, vid: str) -> Path:
    return story_dir / "rigs" / f"{pid}_{vid}.json"


def read_rig(story_dir: Path, pid: str, vid: str, shell_asset_id: str | None) -> ShellRig:
    """The version's rig for its shell now; the default (sleeves, nothing painted) when there is none, and marked stale when the one kept
    was made on another shell."""
    raw = read_json_or(rig_path(story_dir, pid, vid), None)
    if not raw:
        return ShellRig(shell_asset_id=shell_asset_id)
    rig = ShellRig.model_validate(raw)
    if rig.shell_asset_id != shell_asset_id:
        return ShellRig(shell_asset_id=shell_asset_id, method=rig.method, revision=rig.revision, stale=True)
    return rig


def write_rig(story_dir: Path, pid: str, vid: str, shell_asset_id: str | None, rig: ShellRig) -> ShellRig:
    """Keep the rig for the version's shell now; `revision` must be the kept one's (409 when stale is the caller's)."""
    cur = read_rig(story_dir, pid, vid, shell_asset_id)
    if rig.revision != cur.revision:
        raise ValueError(f"the shell rig is at revision {cur.revision}, not {rig.revision}")
    out = rig.model_copy(update={"schema_version": SHELL_RIG_SCHEMA, "shell_asset_id": shell_asset_id, "revision": cur.revision + 1,
                                 "updated_at": utc_now(), "stale": False})
    p = rig_path(story_dir, pid, vid)
    p.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_json(p, out.model_dump(), indent=None)
    return out


SHELL_WEIGHTS = ("heat_core_cm", "iterations", "reach", "facing_deg", "leg_cm", "transfer_smooth", "hybrid_smooth",
                 "hand_cm", "fold_depth_cm", "fold_hand_depth_cm", "shoe_miss_cm", "foot_per_leg", "point_conf")   # D234 + D236: the rack's
