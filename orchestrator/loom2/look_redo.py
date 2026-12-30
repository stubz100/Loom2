"""proto05 wave 2, step 2g (D295): *Redo in this look* — picked keyframes made again as whole pictures. The keyframe's own picture is image 1,
the look's pictures follow, and the sentence is the author's. It is a new picture like any other (a `t2i` recipe with a reference and a look),
so *More like this* opens it in the making bar; it lands among the keyframe's sketches and is offered beside the one the keyframe shows."""
from __future__ import annotations

import math
import secrets
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, ConfigDict, Field

from . import look
from .cast import CastStore
from .origin import JobOrigin
from .params import p
from .recipes import LookPart, LoraRef, RefImage, T2I
from .sentences import filled

SURFACE = "look-redo"                              # origin.surface; ref = the keyframe, payload: the picture it was made from, the look
SENTENCE = "Make image 1 again as one finished picture: the same people, the same things, the same place, the same poses and exactly the same framing."


class LookRedo(BaseModel):
    """What a keyframe is made again with: the form's fields. The making's own (their labels and help) are the t2i recipe's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str | None = Field(None, json_schema_extra=p("model"), description="The model that makes the new picture; it has to take pictures beside the words. None picked: the making bar's default.")
    sentence: str = Field(SENTENCE, max_length=2000, json_schema_extra=p("sentence"),
        description="What the model is told about the keyframe's picture, which is image 1. {words}: the words that picture was made with. The look's own words and its sentence follow.")
    without: list[LookPart] = Field(default_factory=list, json_schema_extra=p("left out of the look"), description="Parts of the look the new pictures go without.")
    count: int = Field(1, ge=1, le=4, json_schema_extra=p("how many", step=1), description="New pictures for each keyframe, each with its own seed.")
    seed: int = Field(0, ge=0, le=2_147_483_647, json_schema_extra=p("seed", step=1), description="0: another each time. The same seed and settings make the same.")
    max_pixels: int = Field(1_048_576, ge=65_536, le=4_194_304, json_schema_extra=p("largest size", unit="MP", step=0.25, scale=1 / 1_048_576),
        description="The new picture has the size of the old one, down to this many megapixels. At the same size the outlines of who is in it are kept.")
    turbo: bool = Field(False, json_schema_extra=p(same_as="t2i.turbo"))
    turbo_strength: float = Field(1.0, ge=0.0, le=2.0, json_schema_extra=p(same_as="t2i.turbo_strength", more=True))
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p("more LoRA files", more=True), description="In the slots before the look's own.")
    ref_max_px: int = Field(1024, ge=256, le=2048, json_schema_extra=p("picture size", same_as="i2i.ref_max_px", more=True),
        description="The keyframe's picture and the look's are shown to the model no larger than this. Larger keeps more of the keyframe and takes longer.")
    negative: str = Field("", json_schema_extra=p(same_as="t2i.negative", more=True))
    steps: int | None = Field(None, json_schema_extra=p(same_as="t2i.steps", more=True))
    guidance: float | None = Field(None, json_schema_extra=p(same_as="t2i.guidance", more=True))
    cfg: float | None = Field(None, json_schema_extra=p(same_as="t2i.cfg", more=True))
    sampler: str | None = Field(None, json_schema_extra=p(same_as="t2i.sampler", more=True))
    scheduler: str | None = Field(None, json_schema_extra=p(same_as="t2i.scheduler", more=True))
    base_shift: float | None = Field(None, ge=0.0, le=100.0, json_schema_extra=p(same_as="t2i.base_shift", more=True))
    max_shift: float | None = Field(None, ge=0.0, le=100.0, json_schema_extra=p(same_as="t2i.max_shift", more=True))
    weight_dtype: str | None = Field(None, json_schema_extra=p(same_as="t2i.weight_dtype", more=True))
    te_id: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_id", more=True))
    te_device: str | None = Field(None, json_schema_extra=p(same_as="i2i.te_device", more=True))
    tiled_vae: bool = Field(False, json_schema_extra=p(same_as="t2i.tiled_vae", more=True))
    tile_size: int = Field(512, ge=64, le=4096, json_schema_extra=p(same_as="t2i.tile_size", more=True))


# what goes into the recipe as it is
AS_IS = ("turbo", "turbo_strength", "ref_max_px", "negative", "steps", "guidance", "cfg", "sampler", "scheduler", "base_shift", "max_shift", "weight_dtype", "te_id", "te_device",
         "tiled_vae", "tile_size")


@dataclass
class Asked:
    """One keyframe that is to be made again: what goes, or why it cannot."""
    keyframe: str
    picture: str
    look: str | None
    why: str | None = None
    recipe: T2I | None = None
    told: str = ""                                 # all the model is told
    made: dict[str, Any] = field(default_factory=dict)


def model_of(settings: LookRedo, variant: str) -> str:
    """The one picked when it takes pictures beside the words, else the making bar's default, else the first that does."""
    from .models import registry
    ok = [s.id for s in sorted(registry.SPECS.values(), key=lambda s: s.order) if s.recipes.t2i and s.inputs.refs_max > 0 and registry.offered(s, variant)]
    for m in (settings.model_id, registry.default_model("t2i", variant)):
        if m in ok:
            return m
    if not ok:
        raise ValueError("no model here takes pictures beside the words")
    return ok[0]


def size_of(w: int, h: int, most: int) -> tuple[int, int]:
    """The old picture's size, or as much of it as `most` pixels hold in the same shape."""
    k = min(1.0, math.sqrt(most / (w * h)))
    return max(64, round(w * k)), max(64, round(h * k))


def ask(q: Any, kid: str, rec: Any, style: Any, settings: LookRedo, words: str, seeds: list[int]) -> Asked:
    """What this keyframe will be given: the recipe as it will run, resolved with its look."""
    from .engine.graphs import serialize_prompt
    out = Asked(keyframe=kid, picture=rec.id, look=style.id if style else None)
    if style is None:
        out.why = "it has no look"
        return out
    w, h = size_of(rec.w, rec.h, settings.max_pixels)
    r = T2I(model_id=model_of(settings, q.app.settings.variant), prompt_mode="text", prompt_text=filled(settings.sentence, {"{words}": words.strip()}, ("{words}",)),
            width=w, height=h, seeds=seeds, refs=[RefImage(asset_id=rec.id)], loras=settings.loras, style_id=style.id, style_without=settings.without,
            **settings.model_dump(include=set(AS_IS)))
    out.recipe = r = q.resolve_mentions(r)
    out.told = serialize_prompt(r)[0]
    if not (r.style_text or r.look and (r.look.pictures or r.look.loras)):
        out.why = f"nothing of {style.name} goes into it"
    return out


def seeds_of(settings: LookRedo) -> list[int]:
    s = settings.seed or secrets.randbelow(2**31 - 8) + 1
    return [s + i for i in range(settings.count)]


def origin_of(a: Asked, group_id: str | None) -> JobOrigin:
    return JobOrigin(suite="generate", surface=SURFACE, ref=a.keyframe, payload={"keyframe_id": a.keyframe, "picture": a.picture, "look": a.look, "group_id": group_id})


def landed(q: Any, job: Any, made: list[Any]) -> None:
    """The new pictures know who is in them, outlines too where the size is the same (the finisher has put them among the sketches)."""
    old = q.catalogue.get(str((job.origin.payload or {}).get("picture") or ""))
    if old is None:
        return
    for rec in made:
        c = CastStore(q.ws).carry(old, rec)
        if c is not None:
            q.hub.broadcast("story.changed", {"kind": "cast", "id": rec.id, "revision": c.revision})


def offered(k: Any, sketches: list[Any]) -> list[Any]:
    """The keyframe's sketches that were made again from the picture it shows now, the newest first, without those passed over."""
    return [r for r in sketches if r.trashed_at is None and r.id not in k.passed and r.origin is not None and r.origin.surface == SURFACE
            and (r.origin.payload or {}).get("picture") == k.picture]
