"""proto04_world D277, D282: a prop's model from its sides — the four pictures a version keeps (the front, the left, the back and the right, a
quarter turn apart), and the framing the multi-view model needs: cut out, on black, square, one scale (E-W2's `frame_views`). The picture maths
is here, tested on its own; the cut-out is the engine's (`recipes.FrameSides`); no step starts another (D269)."""
from __future__ import annotations

from typing import Any

import numpy as np
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .recipes import MESH_SIDES, FrameFields

FRAME_SURFACE = "prop_sides"                       # origin.surface of a framing job; ref = the prop, payload: version, from {side: the slot's picture}
LINEAGE = "prop-side"
SIZE = 1024                                        # the model reads each picture at 1024 square, whatever it is given


class SidePicture(BaseModel):
    """One side's picture; `from_asset_id` the picture it was framed from (None: picked as it is, not framed here)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    asset_id: str
    from_asset_id: str | None = None


class PropSides(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    front: SidePicture | None = None
    left: SidePicture | None = None
    back: SidePicture | None = None
    right: SidePicture | None = None
    framing: FrameFields = Field(default_factory=FrameFields)

    def pictures(self) -> dict[str, SidePicture]:
        return {k: s for k in MESH_SIDES if (s := getattr(self, k)) is not None}


def of(v: Any) -> PropSides:
    return getattr(v, "sides", None) or PropSides()


def built_from(v: Any) -> dict[str, str]:
    """The pictures a build reads now, by side. ValueError with what is missing: a front and at least one other side."""
    got = {k: s.asset_id for k, s in of(v).pictures().items()}
    if "front" not in got:
        raise ValueError("pick the front picture first (Clay › Four sides)")
    if len(got) < 2:
        raise ValueError("pick at least one other side: the left, the back or the right (Clay › Four sides)")
    return got


def not_square(sizes: dict[str, tuple[int | None, int | None]]) -> list[str]:
    """The sides whose pictures are not square — the model would stretch them."""
    return [k for k, (w, h) in sizes.items() if not w or not h or abs(w / h - 1) > 0.01]


def _box(m: np.ndarray) -> tuple[int, int, int, int] | None:
    ys, xs = np.nonzero(m)
    return (int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1) if len(xs) else None


def framed(raw: dict[str, tuple[Image.Image, Image.Image]], f: FrameFields, size: int = SIZE) -> dict[str, Image.Image]:
    """{side: (picture, its cut-out)} → each object centred on black in a square, its widest side in any picture reaching size / pad. ValueError
    names a side whose cut-out holds nothing."""
    cuts = {}
    for k, (im, matte) in raw.items():
        im = im.convert("RGB")
        m = np.asarray(matte.convert("L").resize(im.size, Image.BILINEAR), np.float32) / 255
        box = _box(m >= f.cut)
        if box is None:
            raise ValueError(f"nothing was found on the {k} picture: lower the cut-out value, or pick a plainer picture")
        cuts[k] = (im, np.where(m >= f.cut, m, 0) if f.edge == "hard" else m, box)
    room = size / f.pad
    if f.scale == "height":                              # one height for all, the widest one inside the room too
        tall = room / max(1.0, max((b[2] - b[0]) / (b[3] - b[1]) for _, _, b in cuts.values()))
        zoom = {k: tall / (b[3] - b[1]) for k, (_, _, b) in cuts.items()}
    else:                                                # one zoom for all, a picture's own size measured by its height
        most = max(max(b[2] - b[0], b[3] - b[1]) / im.height for im, _, b in cuts.values())
        zoom = {k: room / most / im.height for k, (im, _, _) in cuts.items()}
    out = {}
    for k, (im, m, b) in cuts.items():
        on_black = Image.new("RGB", im.size)
        on_black.paste(im, (0, 0), Image.fromarray((m * 255).round().astype(np.uint8)))
        w, h = max(1, round((b[2] - b[0]) * zoom[k])), max(1, round((b[3] - b[1]) * zoom[k]))
        sheet = Image.new("RGB", (size, size))
        sheet.paste(on_black.crop(b).resize((w, h), Image.LANCZOS), ((size - w) // 2, (size - h) // 2))
        out[k] = sheet
    return out


def landed(q: Any, job: Any, made: dict[str, str], sources: dict[str, str]) -> None:
    """The framed pictures take their slots, each keeping what it was framed from — not a slot whose picture was changed meanwhile. Never the
    job's failure: the pictures are in the Bin either way."""
    from .story import StoryStore
    payload = job.origin.payload or {}
    was = payload.get("from") or {}
    left: list[str] = []

    def put(s: PropSides) -> PropSides:
        now = s.pictures()
        upd = {}
        for k, aid in made.items():
            if k in now and now[k].asset_id == was.get(k):
                upd[k] = SidePicture(asset_id=aid, from_asset_id=sources[k])
            else:
                left.append(k)
        return s.model_copy(update=upd)
    try:
        p = StoryStore(q.ws).change_sides(str(job.origin.ref or ""), str(payload.get("version") or ""), put)
        q.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        if left:
            job.log_tail.append(f"changed meanwhile, left as they are: {', '.join(left)} (the framed pictures are in the Bin)")
    except Exception as e:  # noqa: BLE001
        job.log_tail.append(f"in the Bin; not put on the prop: {e}")
