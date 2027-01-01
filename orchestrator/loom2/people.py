"""proto05 wave 3, step 3b (D300): the people of a finished picture read as bodies (*Read from the picture*).

SAM 3 finds the people, SAM 3D Body (core nodes) reads each one: a whole skeleton with every bone's turn, in metres, before the camera that took
the picture. The engine writes them as one GLB (`graphs.build_read_people`); what loom2 needs of it is kept with the picture's cast record, so a
picture is read once and used as often as wanted. Nothing is placed here: the client turns a reading into loom2's own poses (`studio/reading.ts`),
through the maths the motion library uses.

The numbers are the engine's: x to the right, y up, z towards the camera, which stands at 0; quaternions as x, y, z, w."""
from __future__ import annotations

import json
import math
import struct
from pathlib import Path
from typing import TYPE_CHECKING, Any

import numpy as np

from .cast import CastStore, PeopleRead, PersonRead
from .fsio import unlink
from .recipes import ReadPeople

if TYPE_CHECKING:
    from .engine.pipeline import Submission
    from .queue import JobQueue, JobRecord

FILM_MM = 36.0                                     # a lens is said for a picture this wide, as the arrangement's camera says it
# The bones of Meta's body (MHR, 127 of them, numbered in the file) that loom2's figure follows
BONES = {"hips": 1, "spineBase": 35, "chest": 37, "neck": 110, "head": 113,
         "l_upper": 75, "l_lower": 76, "l_hand": 78, "r_upper": 39, "r_lower": 40, "r_hand": 42,
         "l_thigh": 2, "l_calf": 3, "l_foot": 4, "l_toe": 8, "r_thigh": 18, "r_calf": 19, "r_foot": 20, "r_toe": 24}


def fov_of(lens_mm: float | None, w: int, h: int) -> float:
    """The picture's angle from top to bottom, in degrees, for a lens; none given: the model's own assumption, a focal length as long as the
    picture's diagonal."""
    focal = math.hypot(w, h) if lens_mm is None else lens_mm / FILM_MM * w
    return math.degrees(2 * math.atan(h / (2 * focal)))


def _matrix(n: dict[str, Any]) -> np.ndarray:
    x, y, z, w = n.get("rotation", [0.0, 0.0, 0.0, 1.0])
    s = n.get("scale", [1.0, 1.0, 1.0])
    m = np.eye(4)
    m[:3, :3] = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
                          [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
                          [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]]) * np.array(s)
    m[:3, 3] = n.get("translation", [0.0, 0.0, 0.0])
    return m


def _seven(m: np.ndarray) -> list[float]:
    """Where a bone is and how it is turned: x, y, z and a quaternion x, y, z, w."""
    r = m[:3, :3] / np.maximum(np.linalg.norm(m[:3, :3], axis=0), 1e-9)
    k = np.array([[r[0, 0] - r[1, 1] - r[2, 2], 0, 0, 0], [r[1, 0] + r[0, 1], r[1, 1] - r[0, 0] - r[2, 2], 0, 0],
                  [r[2, 0] + r[0, 2], r[2, 1] + r[1, 2], r[2, 2] - r[0, 0] - r[1, 1], 0],
                  [r[2, 1] - r[1, 2], r[0, 2] - r[2, 0], r[1, 0] - r[0, 1], r[0, 0] + r[1, 1] + r[2, 2]]]) / 3
    q = np.linalg.eigh(k)[1][:, -1]                                             # exact for a clean turn, the nearest one for a worn one
    q = q if q[3] >= 0 else -q
    return [round(float(v), 5) + 0.0 for v in (*m[:3, 3], *q)]


def skeletons(glb: bytes) -> tuple[dict[str, list[float]], list[dict[str, list[float]]]]:
    """The bones at rest, and of each person as they are in the picture. Raises ValueError for a file that holds no such skeleton."""
    if glb[:4] != b"glTF" or len(glb) < 28:
        raise ValueError("the reading is not a GLB file")
    n = struct.unpack("<I", glb[12:16])[0]
    doc, data = json.loads(glb[20:20 + n]), glb[20 + n + 8:]
    nodes = doc.get("nodes") or []
    parent = {c: i for i, x in enumerate(nodes) for c in x.get("children", [])}

    def world(i: int) -> np.ndarray:
        m = _matrix(nodes[i])
        return m if i not in parent else world(parent[i]) @ m
    rest: dict[str, list[float]] = {}
    people: list[dict[str, list[float]]] = []
    for skin in doc.get("skins") or []:
        joints = skin["joints"]
        if len(joints) <= max(BONES.values()):
            raise ValueError(f"the reading's skeleton has {len(joints)} bones, not the body model's")
        if not rest:                                                            # the same for everybody: how the body model stands before it is posed
            acc = doc["accessors"][skin["inverseBindMatrices"]]
            view = doc["bufferViews"][acc["bufferView"]]
            at = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
            inverse = np.frombuffer(data, "<f4", 16 * len(joints), at).reshape(-1, 4, 4).transpose(0, 2, 1).astype(float)
            rest = {k: _seven(np.linalg.inv(inverse[j])) for k, j in BONES.items()}
        people.append({k: _seven(world(joints[j])) for k, j in BONES.items()})
    return rest, people


def box_in(now: dict[str, list[float]], focal: float, aspect: float) -> list[float] | None:
    """Where somebody is in the picture, as parts of it (left, top, right, bottom), by their bones; none for somebody behind the camera.
    `focal`: the focal length as a part of the picture's width."""
    pts = [(v[0], v[1], -v[2]) for v in now.values()]
    if any(z < 0.05 for _, _, z in pts):
        return None
    xs, ys = [0.5 + focal * x / z for x, _, z in pts], [0.5 - focal * aspect * y / z for _, y, z in pts]
    return [round(v, 4) for v in (min(xs), min(ys), max(xs), max(ys))]


def landed(q: "JobQueue", job: "JobRecord", recipe: ReadPeople, files: list[dict], sub: "Submission") -> None:
    """The picture's people kept with it."""
    from .engine.finishers import output_path
    rec, f = q.catalogue.get(recipe.picture), next((x for x in files if x.get("filename", "").endswith(".glb")), None)
    if rec is None:
        raise ValueError("the picture was deleted while its people were read")
    if f is None:
        raise ValueError("the engine finished but wrote no reading")
    w, h = sub.inputs["size"]
    src: Path = output_path(q, f)
    rest, people = skeletons(src.read_bytes())
    unlink(src, missing_ok=True)                                                # what counts of it is kept; the file is large
    focal = 1 / (2 * math.tan(math.radians(sub.inputs["fov"]) / 2)) * h / w
    read = PeopleRead(model_id=recipe.model_id, lens_mm=round(focal * FILM_MM, 2), rest=rest, people=[PersonRead(box=box_in(p, focal, w / h), now=p) for p in people])
    c = CastStore(q.ws).keep_reading(rec, read)
    q.hub.broadcast("story.changed", {"kind": "cast", "id": rec.id, "revision": c.revision})
    job.result["read"] = len(people)
    job.log_tail.append(f"read: {len(people)} {'person' if len(people) == 1 else 'people'}")


def plainly(recipe: ReadPeople, error: str) -> str:
    """What the engine says when it found nobody, as the author needs it."""
    return f"nobody was found in the picture for “{recipe.words}”: try another word, or accept less sure ones" if "no valid tracks" in error else error
