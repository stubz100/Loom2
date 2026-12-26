"""RS8 (D197 G1, proto02 05 §B B20, Q22): the stage's preset sets (room · street · deck · empty) and stand-ins (crate · stool · table ·
pole) are retired — fixed geometry nothing in loom2 can model. The scene's own simple geometry is the **block**, a unit box whose scale is
its size in metres. A scene (or a stage template) that holds a retired kind gets blocks of its bounds where it stood:

- a stand-in becomes a block in place (its id kept, its scale the stand-in's size times its own; its keys follow); what hangs under it keeps
  its place (its local position and scale divided by the size — exact unless the child is turned off the axes under a non-uniform size);
- a preset set gives each of its pieces (floor, walls, rails, mast) as a block where it stood, in the set's frame (its position, rotation
  and scale applied, its parent kept); what hung under the set moves to the set's parent, its transform and its keys composed with the
  set's; the set's own keys are dropped (the pieces stand at its base place) and said so.

`retire(objects, keyframes)` is pure: the objects and keys after, and one line per change (what the dry run lists, `scripts/rs8_sweep.py`).
"""
from __future__ import annotations

import copy
import math
from typing import Any

# (w, h, d) — the stand-ins' bounds (builders.ts before RS8: a crate 0.6 box, a stool r 0.2 × 0.48, a table 1.4 × 0.8 top at 0.775, a pole r 0.06 × 3)
PROP_SIZES: dict[str, tuple[float, float, float]] = {
    "crate": (0.6, 0.6, 0.6), "stool": (0.4, 0.48, 0.4), "table": (1.4, 0.775, 0.8), "pole": (0.12, 3.0, 0.12),
}
# each set's pieces: (name, size w h d, centre x y z) in the set's frame (builders.ts before RS8; the deck's mast its bounding box)
SET_PIECES: dict[str, list[tuple[str, tuple[float, float, float], tuple[float, float, float]]]] = {
    "room": [("floor", (9, 0.02, 9), (0, -0.01, 0)), ("back wall", (9, 3.2, 0.2), (0, 1.6, -3.2)), ("side wall", (0.2, 3.2, 9), (-4, 1.6, 0))],
    "street": [("road", (9, 0.02, 30), (0, -0.01, -5)), ("left façade", (0.3, 5, 30), (-3.6, 2.5, -5)), ("right façade", (0.3, 5, 30), (3.6, 2.5, -5))],
    "deck": [("deck", (12, 0.06, 6), (0, -0.03, 0)), ("rail", (12, 0.08, 0.08), (0, 1.0, -2.6)), ("rail", (12, 0.08, 0.08), (0, 1.0, 2.6)),
             ("mast", (0.3, 7, 0.3), (2.6, 3.5, -1))],
    "empty": [("floor", (12, 0.02, 12), (0, -0.01, 0))],
}
KEPT_SET_PRESETS = ("image", "built", "lineup", "sky")   # PW4: a sky (D276);  # a picture's set (SC3), a place's set (CW6), the line-up wall (CW5): the server's own


def retired(o: dict[str, Any]) -> bool:
    """A stand-in or a preset set (a set with no preset read as `empty`, as the viewport drew it)."""
    if o.get("kind") == "prop":
        return o.get("preset") in PROP_SIZES
    return o.get("kind") == "set" and o.get("preset") not in KEPT_SET_PRESETS


# ---- rotations: Euler XYZ in degrees (three.js's default order: R = Rx · Ry · Rz)
Mat = list[list[float]]


def _rot(e: list[float]) -> Mat:
    x, y, z = (math.radians(float(a)) for a in e)
    cx, sx, cy, sy, cz, sz = math.cos(x), math.sin(x), math.cos(y), math.sin(y), math.cos(z), math.sin(z)
    return [[cy * cz, -cy * sz, sy],
            [cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy],
            [sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy]]


def _euler(m: Mat) -> list[float]:
    y = math.asin(max(-1.0, min(1.0, m[0][2])))
    if abs(m[0][2]) < 0.9999999:
        x, z = math.atan2(-m[1][2], m[2][2]), math.atan2(-m[0][1], m[0][0])
    else:
        x, z = math.atan2(m[2][1], m[1][1]), 0.0
    return [round(math.degrees(a), 4) + 0.0 for a in (x, y, z)]


def _mul(a: Mat, b: Mat) -> Mat:
    return [[sum(a[i][k] * b[k][j] for k in range(3)) for j in range(3)] for i in range(3)]


def _apply(m: Mat, v: list[float]) -> list[float]:
    return [sum(m[i][k] * v[k] for k in range(3)) for i in range(3)]


def _tf(t: dict[str, Any] | None) -> dict[str, list[float]]:
    t = t or {}
    return {"pos": [float(v) for v in t.get("pos", [0, 0, 0])], "rot": [float(v) for v in t.get("rot", [0, 0, 0])],
            "scale": [float(v) for v in t.get("scale", [1, 1, 1])]}


def compose(parent: dict[str, Any] | None, child: dict[str, Any] | None) -> dict[str, list[float]]:
    """The child's transform in its parent's frame, moved to the frame the parent itself is in (exact for a uniform parent scale or a child
    on the parent's axes; otherwise the scale is taken per axis)."""
    p, c = _tf(parent), _tf(child)
    r = _rot(p["rot"])
    off = _apply(r, [p["scale"][i] * c["pos"][i] for i in range(3)])
    return {"pos": [round(p["pos"][i] + off[i], 5) + 0.0 for i in range(3)], "rot": _euler(_mul(r, _rot(c["rot"]))),
            "scale": [round(p["scale"][i] * c["scale"][i], 5) + 0.0 for i in range(3)]}


def _unsized(t: dict[str, Any] | None, size: tuple[float, float, float]) -> dict[str, list[float]]:
    """A child's transform under a stand-in that became a block of `size`: the parent's frame grew by `size`, so its place shrinks by it."""
    c = _tf(t)
    return {**c, "pos": [round(c["pos"][i] / size[i], 5) for i in range(3)], "scale": [round(c["scale"][i] / size[i], 5) for i in range(3)]}


def _sized(t: dict[str, Any] | None, size: tuple[float, float, float]) -> dict[str, list[float]]:
    c = _tf(t)
    return {**c, "scale": [round(c["scale"][i] * size[i], 5) for i in range(3)]}


def retire(objects: list[dict[str, Any]], keyframes: dict[str, Any] | None = None) -> tuple[list[dict[str, Any]], dict[str, Any], list[str]]:
    """The objects and keys with every retired kind made blocks; the lines say what changed (none: nothing held a retired kind)."""
    objs = [copy.deepcopy(o) for o in objects if isinstance(o, dict)]
    keys = copy.deepcopy(keyframes) if isinstance(keyframes, dict) else {"camera": {}, "objects": {}}
    okeys: dict[str, list[dict[str, Any]]] = keys.setdefault("objects", {}) or {}
    keys["objects"] = okeys
    notes: list[str] = []
    if not any(retired(o) for o in objs):
        return objs, keys, notes
    ids = {str(o.get("id")) for o in objs}
    used = {int(o.get("colour_id") or 0) for o in objs}

    def held_under(pid: str) -> list[dict[str, Any]]:
        return [c for c in objs if c.get("parent") == pid and not c.get("parent_joint")]

    out: list[dict[str, Any]] = []
    for o in objs:
        oid, name = str(o.get("id")), str(o.get("name") or o.get("kind"))
        if o.get("kind") == "prop" and o.get("preset") in PROP_SIZES:                       # a stand-in: a block in place
            size = PROP_SIZES[o["preset"]]
            o["transform"] = _sized(o.get("transform"), size)
            for k in okeys.get(oid) or []:
                if isinstance(k, dict) and "transform" in k:
                    k["transform"] = _sized(k["transform"], size)
            for c in held_under(oid):
                c["transform"] = _unsized(c.get("transform"), size)
                for k in okeys.get(str(c.get("id"))) or []:
                    if isinstance(k, dict) and "transform" in k:
                        k["transform"] = _unsized(k["transform"], size)
            notes.append(f"{name}: the {o['preset']} stand-in became a block of {size[0]:g} × {size[1]:g} × {size[2]:g} m in its place")
            o["preset"] = "block"
            out.append(o)
            continue
        if not retired(o):
            out.append(o)
            continue
        preset = o.get("preset") if o.get("preset") in SET_PIECES else "empty"                # a set: its pieces as blocks where they stood
        base = _tf(o.get("transform"))
        made = []
        for n, (piece, size, centre) in enumerate(SET_PIECES[preset], 1):
            colour = next(c for c in range(1, 256) if c not in used)
            used.add(colour)
            bid = f"prop_{oid}_{n}"
            while bid in ids:
                bid += "_"
            ids.add(bid)
            foot = [centre[0], centre[1] - size[1] / 2, centre[2]]
            made.append({"id": bid, "kind": "prop", "name": f"{name} · {piece}", "preset": "block",
                         "transform": compose(base, {"pos": foot, "rot": [0, 0, 0], "scale": list(size)}),
                         "parent": o.get("parent"), "parent_joint": None, "locked": bool(o.get("locked", False)),
                         "visible": bool(o.get("visible", True)), "colour_id": colour,
                         **({"view_layer": o["view_layer"]} if o.get("view_layer") else {})})
        out.extend(made)
        moved = held_under(oid)
        for c in moved:
            c["parent"] = o.get("parent")
            c["transform"] = compose(base, c.get("transform"))
            for k in okeys.get(str(c.get("id"))) or []:
                if isinstance(k, dict) and "transform" in k:
                    k["transform"] = compose(base, k["transform"])
        dropped = bool(okeys.pop(oid, None))
        notes.append(f"{name}: the {o.get('preset') or 'empty'} set became {len(made)} block{'s' if len(made) != 1 else ''} ("
                     + ", ".join(p for p, _s, _c in SET_PIECES[preset]) + ")"
                     + (f"; {', '.join(str(c.get('name')) for c in moved)} no longer under it, where {'they were' if len(moved) > 1 else 'it was'}" if moved else "")
                     + ("; its keys dropped (the blocks stand at its first place)" if dropped else ""))
    return out, keys, notes
