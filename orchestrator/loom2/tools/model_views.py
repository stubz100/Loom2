"""S3 (D316, .docs/proto05/20 §5): a 3D model drawn from sides that are known to the last digit, without the graphics card, so a picture reader can
say where its joints are and the sides can be put together again. Everything here speaks the **model's own frame**: shares of the model's
height, the floor at y 0, x and z from the middle of its box; it faces +z and its left is at +x, as image → 3D makes it.

A view looks at `at` from `yaw` (0 from the front, 90 from the model's left) and `pitch` (from above +), `span` of the frame wide and high."""
from __future__ import annotations

import io
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import numpy as np

from ..relief import accessor, glb_read
from .upright import quat_to_matrix

GROUND = 190                                               # the plain grey behind the model
SIZES = (2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96, 128, 192, 256, 512, 1024, 2048)


@dataclass
class Model:
    tri: np.ndarray                                        # triangles × 3 corners × xyz, in the model's own frame
    uv: np.ndarray | None                                  # triangles × 3 corners × uv
    picture: np.ndarray | None                             # the model's own colours (rows × columns × rgb)
    height: float                                          # of the file's own units


@dataclass
class View:
    name: str
    yaw: float
    pitch: float
    at: tuple[float, float, float]
    span: float


def axes(yaw: float, pitch: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """To the picture's right, up, and towards whoever looks."""
    y, p = np.radians(yaw), np.radians(pitch)
    f = np.array([np.sin(y) * np.cos(p), np.sin(p), np.cos(y) * np.cos(p)])
    r = np.array([np.cos(y), 0.0, -np.sin(y)])
    return r, np.cross(f, r), f


def _matrix(nd: dict) -> np.ndarray:
    if "matrix" in nd:
        return np.array(nd["matrix"], float).reshape(4, 4).T
    m = np.eye(4)
    m[:3, :3] = quat_to_matrix(nd.get("rotation", [0, 0, 0, 1])) * np.array(nd.get("scale", [1, 1, 1]))
    m[:3, 3] = nd.get("translation", [0, 0, 0])
    return m


def read(path: Path) -> Model:
    """The model out of its GLB: every mesh where its nodes put it, the first picture of its colours."""
    from PIL import Image
    doc, binary = glb_read(path)
    nodes, tris, uvs, pic = doc.get("nodes", []), [], [], None
    roots = (doc.get("scenes") or [{}])[doc.get("scene", 0)].get("nodes") or [i for i in range(len(nodes)) if all(i not in n.get("children", []) for n in nodes)]

    def walk(i: int, above: np.ndarray) -> None:
        nonlocal pic
        nd = nodes[i]
        m = above @ _matrix(nd)
        for prim in doc["meshes"][nd["mesh"]]["primitives"] if "mesh" in nd else []:
            pos = accessor(doc, binary, prim["attributes"]["POSITION"]).astype(np.float64)
            pos = pos @ m[:3, :3].T + m[:3, 3]
            idx = accessor(doc, binary, prim["indices"]).reshape(-1, 3).astype(np.int64) if "indices" in prim else np.arange(len(pos)).reshape(-1, 3)
            tris.append(pos[idx])
            uv = accessor(doc, binary, prim["attributes"]["TEXCOORD_0"]).astype(np.float64) if "TEXCOORD_0" in prim["attributes"] else None
            uvs.append(uv[idx] if uv is not None else np.zeros((len(idx), 3, 2)))
            mat = doc["materials"][prim["material"]] if "material" in prim and doc.get("materials") else {}
            tex = (mat.get("pbrMetallicRoughness") or {}).get("baseColorTexture")
            if pic is None and tex is not None and uv is not None:
                t = doc["textures"][tex["index"]]
                src = t.get("source", ((t.get("extensions") or {}).get("EXT_texture_webp") or {}).get("source"))
                bv = doc["bufferViews"][doc["images"][src]["bufferView"]] if src is not None else None
                if bv is not None:
                    with Image.open(io.BytesIO(binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]])) as im:
                        pic = np.asarray(im.convert("RGB"))
        for c in nd.get("children", []):
            walk(c, m)
    for r in roots:
        walk(r, np.eye(4))
    if not tris:
        raise ValueError("there is no mesh in the 3D model")
    tri = np.concatenate(tris)
    lo, hi = tri.reshape(-1, 3).min(0), tri.reshape(-1, 3).max(0)
    h = float(hi[1] - lo[1])
    if h < 1e-6:
        raise ValueError("the 3D model has no height")
    return Model((tri - np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])) / h, np.concatenate(uvs) if pic is not None else None, pic, h)


def draw(m: Model, v: View, px: int, lift: float = 0.38) -> np.ndarray:
    """One side of the model, its own colours under a light that comes from whoever looks; `lift` brings up the darks (0: as they are), for a
    reader finds no arm in a black coat."""
    r, u, f = axes(v.yaw, v.pitch)
    p = m.tri - np.array(v.at)
    x, y, z = ((p @ r) / v.span + 0.5) * px, (0.5 - (p @ u) / v.span) * px, p @ f
    keep = np.flatnonzero((x.max(1) > 0) & (x.min(1) < px) & (y.max(1) > 0) & (y.min(1) < px))
    x, y, z = x[keep], y[keep], z[keep]
    area = (x[:, 1] - x[:, 0]) * (y[:, 2] - y[:, 0]) - (x[:, 2] - x[:, 0]) * (y[:, 1] - y[:, 0])
    x0, y0 = np.floor(x.min(1)).astype(np.int64), np.floor(y.min(1)).astype(np.int64)
    size = np.maximum(np.ceil(x.max(1)) - x0, np.ceil(y.max(1)) - y0).astype(np.int64)
    near = np.full(px * px, -np.inf)
    who = np.full(px * px, -1, np.int64)
    bary = np.zeros((px * px, 2))
    lo = 0
    for n in SIZES:                                                              # triangles of about one size together, each over a square that holds it
        of = np.flatnonzero((size > lo) & (size <= n) & (abs(area) > 1e-9))
        lo = n
        gy, gx = (a.ravel() for a in np.mgrid[0:n, 0:n])
        for part in np.array_split(of, max(1, len(of) * n * n // 1_500_000 + 1)) if len(of) else ():
            cx, cy = x0[part, None] + gx, y0[part, None] + gy
            dx, dy, a = cx + 0.5 - x[part, 0, None], cy + 0.5 - y[part, 0, None], area[part, None]
            b = (dx * (y[part, 2] - y[part, 0])[:, None] - dy * (x[part, 2] - x[part, 0])[:, None]) / a
            c = (dy * (x[part, 1] - x[part, 0])[:, None] - dx * (y[part, 1] - y[part, 0])[:, None]) / a
            on = np.nonzero((b >= -1e-6) & (c >= -1e-6) & (b + c <= 1 + 1e-6) & (cx >= 0) & (cy >= 0) & (cx < px) & (cy < px))
            if not len(on[0]):
                continue
            t, cell, bb, cc = part[on[0]], cy[on] * px + cx[on], b[on], c[on]
            d = z[t, 0] + bb * (z[t, 1] - z[t, 0]) + cc * (z[t, 2] - z[t, 0])
            o = np.argsort(d, kind="stable")                                       # the nearest is written last and stays
            o = o[d[o] > near[cell[o]]]
            near[cell[o]], who[cell[o]] = d[o], t[o]
            bary[cell[o], 0], bary[cell[o], 1] = bb[o], cc[o]
    img = np.full((px * px, 3), GROUND, np.uint8)
    hit = np.flatnonzero(who >= 0)
    t = keep[who[hit]]
    e1, e2 = m.tri[t, 1] - m.tri[t, 0], m.tri[t, 2] - m.tri[t, 0]
    nrm = np.cross(e1, e2)
    shade = (0.5 + 0.5 * abs(nrm @ f) / (np.linalg.norm(nrm, axis=1) + 1e-12))[:, None]
    if m.uv is not None and m.picture is not None:
        q = m.uv[t, 0] + bary[hit, 0, None] * (m.uv[t, 1] - m.uv[t, 0]) + bary[hit, 1, None] * (m.uv[t, 2] - m.uv[t, 0])
        h, w = m.picture.shape[:2]
        col = 255 * (m.picture[np.floor(q[:, 1] * h).astype(np.int64) % h, np.floor(q[:, 0] * w).astype(np.int64) % w] / 255.0) ** (1 - lift)
    else:
        col = np.full((len(hit), 3), 170.0)
    img[hit] = np.clip(col * shade + 68 * lift * shade ** 3, 0, 255)
    return img.reshape(px, px, 3)


def draw_all(m: Model, views: list[View], folder: Path, px: int, lift: float, check=lambda: None) -> list[Path]:
    """Every side into a folder, numbered as they are given; four at a time. `check` is called between them (a cancelled job stops here)."""
    from PIL import Image
    folder.mkdir(parents=True, exist_ok=True)

    def one(k: int) -> Path:
        check()
        out = folder / f"{k:04d}.png"
        Image.fromarray(draw(m, views[k], px, lift)).save(out, "PNG", compress_level=1)
        return out
    with ThreadPoolExecutor(4) as ex:
        return list(ex.map(one, range(len(views))))
