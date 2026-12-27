"""proto04_world D277, D279 (after E-W1): a place all round — a 2:1 equirectangular picture made from words, or painted round a photograph that
is kept; its seam (or any band) painted again; the picture turned; its depth read into a closed surface; and that surface stood in the place
as one of its pieces (D275), its size from the eye height over the ground it read.

Each is the author's own step with its own settings (D269), all kept on the place's version (`ProfileVersion.pano`). Here: that record, the
picture and mesh maths (no engine, tested on their own), and what each landing puts on the version. The recipe is `recipes.Panorama`, the depth
is `ImageToSet` with `pano`; the graphs are in `engine/graphs.py`, the uploads in `engine/pipeline.py`, the routes in `routes/panorama.py`.

Directions, in degrees: heading 0 is the picture's middle and grows to the right, ±180 the join of its two ends; tilt grows upwards.
"""
from __future__ import annotations

import json
import math
import struct
from pathlib import Path
from typing import Any

import numpy as np
from PIL import Image, ImageFilter
from pydantic import BaseModel, ConfigDict, Field

from .origin import JobOrigin
from .params import p
from .recipes import PanoDepth, PanoRun, Panorama

PANO_SURFACE = "panorama"                        # origin.surface of a panorama's painting (panorama); ref = the place, payload: version, step
PANO_DEPTH_SURFACE = "panorama_depth"            # … of its depth (image_to_set with `pano`)
PANO_LENS_SURFACE = "panorama_lens"              # … of a photograph's lens being read (image_to_set; the relief is not kept)
LINEAGE = "panorama"
PIECE_NAME = "All round"
STEPS = ("words", "around", "seam", "sky")          # sky (D281): `words` with words and settings of its own, for a sky
SKY_LEAD = "Equirectangular 360 panorama of an open sky over bare, level land, the horizon low and straight, {words}"
FLAT = 127.0                                     # what is laid where nothing is yet (E-W1)
LYING = math.sqrt(0.5)                           # a face within 45° of level lies, a steeper one stands
DOWN = 0.5                                       # the ground under the camera is read from rays more than 30° down (sin 30°)


class PanoStand(BaseModel):
    """D279: how the surface stands in the place."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    eye_m: float = Field(1.6, ge=0.1, le=100.0, json_schema_extra=p("eye height", unit="m", step=0.1),
        description="How high the panorama's camera stood over its ground. The surface has no size of its own: it is scaled so that the ground lies this far under the eye.")
    turn_deg: float = Field(0.0, ge=-180.0, le=180.0, json_schema_extra=p("turn °", step=1), description="0: the picture's middle lies ahead (−Z, where a new scene's camera looks). The surface is turned by this much to the right.")
    scale: float | None = Field(None, gt=0.0, le=1000.0, json_schema_extra=p("scale", step=0.1, none_as=0, more=True),
        description="The surface's scale. 0: from the eye height and the ground read; type one when no ground was read (a view from a roof, open water).")


class PlacePano(BaseModel):
    """A place version's panorama: what it is made of and each step's settings. The pictures are Bin things (none of them is the place's until
    it is stood): `photo_asset_id` the photograph painted round, `picture_asset_id` the panorama the seam, the turn and the depth work on,
    `relief_asset_id` its surface and `relief_from` the panorama it was read from (another picture marks it stale), `piece_id` where it stands."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    photo_asset_id: str | None = None
    picture_asset_id: str | None = None
    relief_asset_id: str | None = None
    relief_from: str | None = None
    piece_id: str | None = None
    sky_asset_id: str | None = None                                              # D281: the picture picked for its sky — all round, or a wide one
    words: PanoRun = Field(default_factory=PanoRun)
    around: PanoRun = Field(default_factory=lambda: PanoRun(source_ref=True))
    seam: PanoRun = Field(default_factory=PanoRun)
    sky: PanoRun = Field(default_factory=lambda: PanoRun(lead=SKY_LEAD))
    depth: PanoDepth = Field(default_factory=PanoDepth)
    stand: PanoStand = Field(default_factory=PanoStand)


def of(v: Any) -> PlacePano:
    """The version's panorama record, the defaults when it has none."""
    return getattr(v, "pano", None) or PlacePano()


def default_kind(step: str) -> str:
    """The registry's kind a step's default model is looked up by: round a photograph the base model, whose 20 steps continue it (E-W1)."""
    return "panorama_around" if step == "around" else "panorama"


def model_of(run: PanoRun, step: str, variant: str) -> str:
    from .models import registry
    spec = registry.get(run.model_id or "")
    return spec.id if spec is not None and spec.recipes.panorama_lora and registry.offered(spec, variant) else registry.default_model(default_kind(step), variant)


def recipe_of(run: PanoRun, step: str, asset_id: str | None, words: str, seed: int, variant: str) -> dict[str, Any]:
    """The step's recipe — every field from its form; the place's own words where it names none."""
    d = run.model_dump(exclude={"model_id", "seed"})
    return {**d, "kind": "panorama", "step": "words" if step == "sky" else step, "asset_id": asset_id, "model_id": model_of(run, step, variant), "prompt_text": run.prompt_text.strip() or words, "seeds": [seed]}


def prompt_of(recipe: Panorama) -> str:
    """The sentence with the words in place of {words}; a sentence that does not name them has them after it."""
    words, s = recipe.prompt_text.strip(), recipe.lead.strip()
    return s.replace("{words}", words) if "{words}" in s else f"{s} {words}".strip()


def origin(surface: str, pid: str, vid: str, **payload: Any) -> JobOrigin:
    return JobOrigin(suite="story", surface=surface, ref=pid, payload={"version": vid, **payload})


# ---- the picture ----------------------------------------------------------------------------------------------------------------------
def turned(pano: np.ndarray, heading_deg: float) -> np.ndarray:
    """The panorama turned so that `heading_deg` comes to its middle — whole pixels, so turning back gives the same picture."""
    return np.roll(pano, -round(heading_deg / 360 * pano.shape[1]), axis=1)


def soft(mask: np.ndarray, px: int) -> np.ndarray:
    """A mask (0…1) blurred by `px`, round the join of the two ends too."""
    if px <= 0:
        return mask.astype(np.float32)
    pad = min(mask.shape[1], px + 1)
    wide = np.concatenate([mask[:, -pad:], mask, mask[:, :pad]], axis=1)
    out = np.asarray(Image.fromarray((np.clip(wide, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(px)), np.float32) / 255
    return out[:, pad:-pad]


def lay_in(pic: Image.Image, w: int, lens_deg: float, heading_deg: float = 0.0, tilt_deg: float = 0.0) -> tuple[np.ndarray, np.ndarray]:
    """The photograph laid into an empty w × w/2 panorama as its camera saw it, through its lens, at a heading and a tilt; and where it is
    (1), 0 elsewhere."""
    h = w // 2
    pic = pic.convert("RGB")
    across = w * lens_deg / 360                                                   # about as many of the panorama's pixels as the photograph spans
    if pic.width > across * 1.5:                                                 # shrunk first: sampled as it is it would alias
        k = across * 1.5 / pic.width
        pic = pic.resize((max(8, round(pic.width * k)), max(8, round(pic.height * k))), Image.LANCZOS)
    lon, lat = np.meshgrid(((np.arange(w) + 0.5) / w - 0.5) * 2 * np.pi, (0.5 - (np.arange(h) + 0.5) / h) * np.pi)
    dx, dy, dz = np.cos(lat) * np.sin(lon), np.sin(lat), np.cos(lat) * np.cos(lon)
    a, t = math.radians(heading_deg), math.radians(tilt_deg)
    x, z1 = dx * math.cos(a) - dz * math.sin(a), dx * math.sin(a) + dz * math.cos(a)
    y, z = dy * math.cos(t) - z1 * math.sin(t), dy * math.sin(t) + z1 * math.cos(t)
    f = 0.5 * pic.width / math.tan(math.radians(lens_deg) / 2)
    ahead = z > 1e-3
    q = np.where(ahead, z, 1.0)
    u, v = f * x / q + pic.width / 2 - 0.5, pic.height / 2 - f * y / q - 0.5
    there = ahead & (u >= -0.5) & (u <= pic.width - 0.5) & (v >= -0.5) & (v <= pic.height - 0.5)
    src = np.asarray(pic, np.float32)
    uu, vv = np.clip(u[there], 0, pic.width - 1), np.clip(v[there], 0, pic.height - 1)
    u0, v0 = np.floor(uu).astype(int), np.floor(vv).astype(int)
    u1, v1 = np.minimum(u0 + 1, pic.width - 1), np.minimum(v0 + 1, pic.height - 1)
    fu, fv = (uu - u0)[:, None], (vv - v0)[:, None]
    out = np.full((h, w, 3), FLAT, np.float32)
    out[there] = (src[v0, u0] * (1 - fu) + src[v0, u1] * fu) * (1 - fv) + (src[v1, u0] * (1 - fu) + src[v1, u1] * fu) * fv
    return out, there.astype(np.float32)


def around_mask(there: np.ndarray, edge_px: int) -> np.ndarray:
    """What is painted (1) round a photograph laid in: all but its inside, fading inside its own edge — where it was laid nothing of it is
    left half-seen outside."""
    return np.clip(soft(1 - there, edge_px) * 2, 0, 1)


def band_mask(w: int, h: int, band_px: int, soft_px: int) -> np.ndarray:
    """The band in the middle of a turned panorama (1), its edges fading."""
    m = np.zeros((h, w), np.float32)
    half = min(band_px, w) / 2
    m[:, round(w / 2 - half): round(w / 2 + half)] = 1
    return soft(m, soft_px)


def paste(under: np.ndarray, over: np.ndarray, mask: np.ndarray) -> np.ndarray:
    m = mask[..., None]
    return under * (1 - m) + over * m


def closes(pano: np.ndarray) -> float:
    """The step from the last column to the first against the usual step between neighbours — near 1 the picture closes (E-W1: up to 2)."""
    s = pano.astype(np.float32).mean(-1)
    return round(float(np.abs(s[:, 0] - s[:, -1]).mean() / max(1e-6, float(np.median(np.abs(np.diff(s, axis=1)).mean(0))))), 2)


def horizon_of(im: Image.Image) -> float | None:
    """D281: where a wide picture's horizon is, as a part of its height — in every column the strongest step from light above to dark below, where
    the columns agree on it (E-D281: 0.86 and 0.96 where the words asked for 0.75). None where they do not: a room, a street, clouds alone."""
    w = 512
    g = np.asarray(im.convert("L").resize((w, max(40, round(w * im.height / im.width)))), np.float32)
    h, k = g.shape[0], max(3, g.shape[0] // 40)
    c = np.cumsum(np.vstack([np.zeros((1, w), np.float32), g]), 0)
    rows = np.arange(max(k, h // 5), h - k)
    step = (2 * c[rows] - c[rows - k] - c[rows + k]) / k
    at = rows[step.argmax(0)]
    mid = float(np.median(at))
    if float((np.abs(at - mid) <= 0.03 * h).mean()) < 0.8 or float(np.median(step.max(0))) < 12:
        return None
    return round(mid / h, 3)


def prepared(recipe: Panorama, src: Path) -> dict[str, Any]:
    """What the painting works on: the canvas and the mask at the recipe's size, and — for the seam — the whole picture turned, so the band
    can be laid back into it at its own size."""
    w = recipe.width
    with Image.open(src) as im:
        pic = im.convert("RGB")
    if recipe.step == "around":
        canvas, there = lay_in(pic, w, float(recipe.lens_deg or 60.0), recipe.heading_deg, recipe.tilt_deg)
        return {"canvas": canvas, "mask": around_mask(there, recipe.edge_px)}
    whole = turned(np.asarray(pic, np.float32), recipe.band_at_deg)
    canvas = np.asarray(Image.fromarray(whole.astype(np.uint8)).resize((w, w // 2), Image.LANCZOS), np.float32) if whole.shape[1] != w or whole.shape[0] != w // 2 else whole
    return {"canvas": canvas, "mask": band_mask(w, w // 2, recipe.band_px, recipe.band_soft_px), "whole": whole}


def finished(recipe: Panorama, got: np.ndarray, inputs: dict[str, Any]) -> np.ndarray:
    """The painted picture with what is kept laid back over it: the photograph's inside, or everything but the band — turned back."""
    if recipe.step == "words" or "canvas" not in inputs:
        return got
    under = inputs.get("whole") if recipe.step == "seam" else inputs["canvas"]
    h, w = under.shape[:2]
    mask = inputs["mask"]
    if got.shape[:2] != (h, w):
        got = np.asarray(Image.fromarray(got.clip(0, 255).astype(np.uint8)).resize((w, h), Image.LANCZOS), np.float32)
    if mask.shape != (h, w):
        mask = np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).resize((w, h), Image.BILINEAR), np.float32) / 255
    out = paste(under, got, mask)
    return turned(out, -recipe.band_at_deg) if recipe.step == "seam" else out


# ---- the surface ------------------------------------------------------------------------------------------------------------------------
def ground_of(pos: np.ndarray, idx: np.ndarray, eye_m: float = 1.6) -> dict | None:
    """The ground under the camera (rays more than 30° down): how far below the eye it lies in the surface's own unit (`drop`), its slope,
    and how far it lies from its plane at that eye height (`flat_cm`). Only faces that lie more than they stand: walls close by the camera
    reach that far down too (an alley's did). None when too little of it is there."""
    t = pos[idx.astype(int).reshape(-1, 3)]
    q, n = t.mean(1), np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    r = np.linalg.norm(q, axis=1)
    q = q[np.isfinite(r) & (q[:, 1] < -DOWN * r) & (np.abs(n[:, 1]) > LYING * np.linalg.norm(n, axis=1))]
    if len(q) < 16:
        return None
    A = np.c_[q[:, 0], q[:, 2], np.ones(len(q))]
    keep = np.ones(len(q), bool)
    for _ in range(4):
        sol, *_ = np.linalg.lstsq(A[keep], q[keep, 1], rcond=None)
        d = np.abs(A @ sol - q[:, 1])
        keep = d <= max(1e-9, 2.5 * float(np.median(d)))
        if keep.sum() < 8:
            return None
    drop = -float(sol[2])
    if not drop > 1e-4:
        return None
    return {"drop": round(drop, 4), "slope_deg": round(math.degrees(math.atan(math.hypot(sol[0], sol[1]))), 2), "flat_cm": round(float(np.median(d)) / drop * eye_m * 100, 2)}


def close_arrays(pos: np.ndarray, uv: np.ndarray, idx: np.ndarray, cut_at: float | None = None) -> tuple[np.ndarray, np.ndarray, np.ndarray, int]:
    """The strip the triangulation leaves out: the grid's last column joined to its first (`MoGePointMapToMesh` stops at the picture's edge).
    The joining vertices are the first column's again with u one whole turn on, so the picture runs on. Rows either end lost (a cut
    surface) stay open, and `cut_at` leaves a jump in depth open there as the cut does elsewhere. (…, the quads added)."""
    none = (pos, uv, idx, 0)
    if len(pos) < 4 or idx is None or not len(idx):
        return none
    us = np.unique(np.round(uv[:, 0], 6))
    vs = np.unique(np.round(uv[:, 1], 6))
    if len(us) < 3 or len(vs) < 2:
        return none
    tol = 0.25 * float(np.median(np.diff(us)))
    first, last = np.flatnonzero(np.abs(uv[:, 0] - us[0]) < tol), np.flatnonzero(np.abs(uv[:, 0] - us[-1]) < tol)
    if us[0] > 2.5 * (us[1] - us[0]) or 1 - us[-1] > 2.5 * (us[1] - us[0]):
        return none                                                              # neither end reaches the picture's edge: nothing to join
    row = {float(v): i for i, v in enumerate(vs)}
    a, b = np.full(len(vs), -1), np.full(len(vs), -1)
    for i in last:
        a[row[float(np.round(uv[i, 1], 6))]] = i
    for i in first:
        b[row[float(np.round(uv[i, 1], 6))]] = i
    ok = (a >= 0) & (b >= 0)
    if cut_at:
        ra, rb = np.linalg.norm(pos[a], axis=1), np.linalg.norm(pos[b], axis=1)
        ok &= np.abs(ra - rb) <= cut_at * np.maximum(np.minimum(ra, rb), 1e-6)
    both = np.flatnonzero(ok[:-1] & ok[1:])
    if not len(both):
        return none
    extra = np.arange(len(vs)) + len(pos)
    xpos, xuv = pos[np.maximum(b, 0)], uv[np.maximum(b, 0)].copy()
    xuv[:, 0] += 1.0
    a0, a1, b0, b1 = a[both], a[both + 1], extra[both], extra[both + 1]
    tri = np.concatenate([np.stack([a0, a1, b0], 1), np.stack([b0, a1, b1], 1)])
    flip = _winding(pos, uv, idx) < 0
    if flip:
        tri = tri[:, ::-1]
    return np.concatenate([pos, xpos]).astype(np.float32), np.concatenate([uv, xuv]).astype(np.float32), np.concatenate([idx.astype(np.uint32), tri.astype(np.uint32)]), len(both)


def _winding(pos: np.ndarray, uv: np.ndarray, idx: np.ndarray) -> float:
    """+1 when the surface's triangles run (upper left, lower left, upper right) in the picture, −1 the other way."""
    t = uv[idx[: min(len(idx), 200)].astype(int)]
    e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]
    return -float(np.sign(np.median(e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0])) or 1.0)


def glb_write(path: Path, pos: np.ndarray, uv: np.ndarray, idx: np.ndarray, picture: bytes | None, mime: str = "image/png") -> None:
    """A plain one-primitive GLB: the surface with its picture as an unlit-ready base colour."""
    from .fsio import replace
    chunks = [pos.astype("<f4").tobytes(), uv.astype("<f4").tobytes(), idx.astype("<u4").tobytes()]
    if picture is not None:
        chunks.append(picture + b"\0" * (-len(picture) % 4))
    sizes = [len(x) for x in chunks[:3]] + ([len(picture)] if picture is not None else [])
    views, off = [], 0
    for ch, size in zip(chunks, sizes):
        views.append({"buffer": 0, "byteOffset": off, "byteLength": size})
        off += len(ch)
    mat: dict[str, Any] = {"pbrMetallicRoughness": {"metallicFactor": 0.0, "roughnessFactor": 1.0}, "doubleSided": True}
    doc: dict[str, Any] = {"asset": {"version": "2.0", "generator": "loom2"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
                           "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "indices": 2, "material": 0}]}], "materials": [mat],
                           "buffers": [{"byteLength": off}], "bufferViews": views,
                           "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(pos), "type": "VEC3", "min": pos.min(0).astype(float).tolist(), "max": pos.max(0).astype(float).tolist()},
                                         {"bufferView": 1, "componentType": 5126, "count": len(uv), "type": "VEC2"},
                                         {"bufferView": 2, "componentType": 5125, "count": int(idx.size), "type": "SCALAR"}]}
    if picture is not None:
        mat["pbrMetallicRoughness"]["baseColorTexture"] = {"index": 0}
        doc |= {"textures": [{"source": 0, "sampler": 0}], "samplers": [{"wrapS": 10497, "wrapT": 33071}], "images": [{"bufferView": 3, "mimeType": mime}]}
    js = json.dumps(doc).encode()
    js += b" " * (-len(js) % 4)
    body = b"".join(chunks)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(body)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(body), 0x004E4942) + body)
    replace(tmp, path)


def surface_of(path: Path, depth: PanoDepth) -> dict[str, Any]:
    """The engine's GLB closed all round, in place, and what it says of itself: its size, the ground under the camera, where the picture's
    middle looks (`front_deg`, from −Z to the right) and whether it closes. A file that is not such a surface is left as it is."""
    from .relief import glb_read, mesh_arrays
    doc, binary = glb_read(path)
    pos, uv, idx = mesh_arrays(doc, binary)
    if uv is None or idx is None:
        return {"all_round": True, "vertices": int(len(pos)), "faces": int(len(idx)) if idx is not None else 0, "closed": False}
    p2, u2, i2, quads = close_arrays(pos, uv, idx, depth.cut_at if depth.relief == "cut" else None)
    if quads:
        im = (doc.get("images") or [None])[0]
        pic = None
        if im is not None and "bufferView" in im:
            bv = doc["bufferViews"][im["bufferView"]]
            pic = binary[bv.get("byteOffset", 0): bv.get("byteOffset", 0) + bv["byteLength"]]
        glb_write(path, p2, u2, i2, pic, (im or {}).get("mimeType", "image/png"))
    mid = np.flatnonzero((np.abs(uv[:, 0] - 0.5) < 0.02) & (np.abs(uv[:, 1] - 0.5) < 0.1) & np.isfinite(pos).all(1))
    front = pos[mid].mean(0) if len(mid) else np.array([0.0, 0.0, -1.0])
    ok = np.isfinite(pos).all(1)
    return {"all_round": True, "vertices": int(len(p2)), "faces": int(len(i2)), "closed": bool(quads), "front_deg": round(math.degrees(math.atan2(float(front[0]), -float(front[2]))), 2),
            "low": round(float(np.percentile(pos[ok, 1], 2)), 4), **(ground_of(pos, idx) or {})}


def piece(relief: dict[str, Any], asset_id: str, stand: PanoStand, piece_id: str, name: str = PIECE_NAME) -> Any:
    """The surface as a piece of its place: its ground on the floor, the eye at its height over the origin, the picture's middle ahead."""
    from .stages import StageObject, Transform
    drop = relief.get("drop")
    if drop is None and stand.scale is None:
        raise ValueError("no ground was read under this panorama's camera: type the scale it stands at (Stand it › more)")
    k = float(stand.scale) if stand.scale is not None else stand.eye_m / float(drop)
    floor = -float(drop) if drop is not None else min(-1e-3, float(relief.get("low") or -1.0))
    return StageObject(id=piece_id, kind="set", name=name, preset="image", asset_id=asset_id, floor_y=round(floor, 4),
                       transform=Transform(pos=[0.0, 0.0, 0.0], rot=[0.0, _wrap(float(relief.get("front_deg") or 0.0) - stand.turn_deg), 0.0], scale=[round(k, 5)] * 3))


def _wrap(deg: float) -> float:
    return round((deg + 180) % 360 - 180, 3) + 0.0


# ---- what lands ---------------------------------------------------------------------------------------------------------------------------
def landed(q: Any, job: Any, **upd: Any) -> None:
    """A picture or a surface landed: it is the place's now (an earlier one is a click away in its row). Never the job's failure — the thing
    is in the Bin either way."""
    from .story import StoryStore
    pid, payload = str(job.origin.ref or ""), job.origin.payload or {}
    try:
        pr = StoryStore(q.ws).change_pano(pid, str(payload.get("version") or ""), lambda pano: pano.model_copy(update=upd))
        q.hub.broadcast("story.changed", {"kind": "profile", "id": pr.id, "revision": pr.revision})
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"in the Bin; not put on the place: {e}")


def lens_landed(q: Any, job: Any, lens_deg: float) -> None:
    """The photograph's lens was read: written into *round a photograph*, unless another photograph was picked meanwhile."""
    from .story import StoryStore
    pid, payload = str(job.origin.ref or ""), job.origin.payload or {}

    def put(pano: PlacePano) -> PlacePano:
        if pano.photo_asset_id != payload.get("from"):
            raise ValueError("another photograph was picked while its lens was being read")
        return pano.model_copy(update={"around": pano.around.model_copy(update={"lens_deg": round(lens_deg, 1)})})
    try:
        pr = StoryStore(q.ws).change_pano(pid, str(payload.get("version") or ""), put)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": pr.id, "revision": pr.revision})
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"the lens ({lens_deg:.1f}°) was read and not kept: {e}")
