"""proto05 wave 2, step 2e (D295): somebody painted again inside their outline, from their basis pictures — in the picked keyframes
(*Redo in the picked keyframes*: each on a working copy, the new picture one of the keyframe's sketches) or in the open picture (*Make this
one …*: a layer like any other change there) — and *Find them*: their outline looked for in the keyframes, by words or inside the one there is.

Every setting is the author's, the sentence too (`CastRedo`, `CastFind`; their forms are drawn from `/capabilities.params`). `ask` says what a
keyframe will be given before anything runs, and the run takes the same. A redone picture never goes to the board by itself. The working copy
of a keyframe goes when its result has landed; one whose job failed goes with the next request (`sweep`).
"""
from __future__ import annotations

import re
import secrets
from dataclasses import dataclass, field
from typing import Any, Literal

import numpy as np
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .cast import CastStore, InPicture, box_of, words_of
from .fsio import new_id
from .mentions import shown
from .origin import JobOrigin
from .params import p
from .recipes import LoraRef, Mention, RefImage

REDO_SURFACE = "cast-redo"                       # origin.surface of a keyframe's redo; ref = the keyframe, payload: whom, from what, in which picture
FIND_SURFACE = "cast-find"                       # … of a look for somebody's outline; ref = the picture
SENTENCE = "{who}: {looks}. Exactly as {who} looks in {pictures}. The same pose, the same size and the same place as before, in the light of the picture around."
FILLS = ("fill", "fill_hero")


class CastRedo(BaseModel):
    """What somebody is painted again with: the form's fields. The painting's own (their labels and help) are the inpaint recipe's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str | None = Field(None, json_schema_extra=p("model"), description="The model that paints; none picked: the Fill default.")
    sentence: str = Field(SENTENCE, max_length=2000, json_schema_extra=p("sentence"),
        description="What the model is told. {who}: the name. {looks}: the words about them. {pictures}: which images are their basis (the picture itself is image 1). "
        "A sentence whose {looks} or {pictures} has nothing to say is left out.")
    count: int = Field(1, ge=1, le=4, json_schema_extra=p("how many", step=1), description="New pictures for each keyframe, each with its own seed.")
    seed: int = Field(0, ge=0, le=2_147_483_647, json_schema_extra=p("seed", step=1), description="0: another each time. The same seed and settings paint the same.")
    expand: int = Field(16, ge=0, le=256, json_schema_extra=p(same_as="inpaint.expand"))
    look_after: bool = Field(True, json_schema_extra=p("find the new outline"),
        description="After each new picture the outline is looked for again inside the painted place (SAM 3): a longer coat needs a larger one. Off, the old outline stays.")
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p(same_as="inpaint.loras", more=True))
    ref_max_px: int = Field(1024, ge=256, le=2048, json_schema_extra=p("basis size", same_as="inpaint.ref_max_px", more=True))
    prompt_mode: Literal["image_first", "prompt_first"] = Field("image_first", json_schema_extra=p(same_as="inpaint.prompt_mode", more=True))
    max_pixels: int = Field(1_048_576, ge=65_536, le=4_194_304, json_schema_extra=p(same_as="inpaint.max_pixels", more=True))
    min_size: int = Field(1024, ge=0, le=4096, json_schema_extra=p(same_as="inpaint.min_size", more=True))
    margin_pct: int = Field(25, ge=0, le=200, json_schema_extra=p(same_as="inpaint.margin_pct", more=True))
    feather: int = Field(8, ge=0, le=256, json_schema_extra=p(same_as="inpaint.feather", more=True))
    blend: Literal["feather", "seamless"] = Field("feather", json_schema_extra=p(same_as="inpaint.blend", more=True))
    te_id: str | None = Field(None, json_schema_extra=p(same_as="inpaint.te_id", more=True))
    te_device: str | None = Field(None, json_schema_extra=p(same_as="inpaint.te_device", more=True))


class CastFind(BaseModel):
    """How somebody's outline is looked for."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    words: str = Field("", max_length=200, json_schema_extra=p("look for"), description="What SAM 3 looks for where there is no outline yet: a few plain words (woman in a black raincoat). "
        "Blank: person, or the thing's name.")
    grow: int = Field(24, ge=0, le=512, json_schema_extra=p("look around", unit="px", step=1), description="Where there is an outline already it is looked for inside it, and this far around it.")
    threshold: float = Field(0.5, ge=0.0, le=1.0, json_schema_extra=p(same_as="segment.threshold", more=True))
    refine_iterations: int = Field(1, ge=0, le=5, json_schema_extra=p(same_as="segment.refine_iterations", more=True))
    max_size: int = Field(1024, ge=256, le=2048, json_schema_extra=p(same_as="segment.max_size", more=True))
    expand: int = Field(0, ge=-256, le=256, json_schema_extra=p(same_as="segment.expand", more=True))
    feather: int = Field(0, ge=0, le=256, json_schema_extra=p(same_as="segment.feather", more=True))


# ---- what the model is told -------------------------------------------------------------------------------------------------------------------

def images(first: int, n: int) -> str:
    """'image 2' · 'images 2 and 3' · 'images 2, 3 and 4'."""
    no = [str(first + i) for i in range(n)]
    return "" if not no else f"image {no[0]}" if n == 1 else f"images {', '.join(no[:-1])} and {no[-1]}"


def told(sentence: str, name: str, looks: str, pictures: int, before: int = 1) -> str:
    """The sentence as it is sent. `before`: how many images come before the basis (the picture itself). What has nothing to say is left out,
    the sentence it stands in with it."""
    say = {"{who}": name.strip(), "{looks}": looks.strip().rstrip("."), "{pictures}": images(before + 1, pictures)}
    empty = [k for k in ("{looks}", "{pictures}") if not say[k]]
    out = " ".join(s for s in re.split(r"(?<=[.!?])\s+", sentence.strip()) if not any(k in s for k in empty))
    for k, v in say.items():
        out = out.replace(k, v)
    return out


def looked_for(words: str, member: Any) -> str:
    return words.strip() or ("person" if member.cls == "character" else member.name.strip())


# ---- what one keyframe is given ----------------------------------------------------------------------------------------------------------------

@dataclass
class Asked:
    """One picture somebody is to be painted again in: what goes, or why it cannot."""
    keyframe: str | None
    picture: str
    version: str
    why: str | None = None
    basis: list[str] = field(default_factory=list)      # the pictures that go, in order
    no_room: list[str] = field(default_factory=list)    # … and those the model takes no more of
    words: str = ""
    who: InPicture | None = None


def model_of(settings: CastRedo, variant: str) -> str:
    """The model that paints: the one picked when this build runs Fill on it, else the default."""
    from .models import registry
    spec = registry.get(settings.model_id or "")
    ok = spec is not None and registry.offered(spec, variant) and ("fill" in spec.recipes.inpaint or spec.recipes.inpaint_hero)
    return spec.id if ok else registry.default_model("inpaint", variant)      # type: ignore[union-attr]


def ask(q: Any, profile: Any, version: Any, picture: Any, keyframe: str | None, settings: CastRedo, without: list[str], outline: bool, who: InPicture | None) -> Asked:
    """What this picture will be given. `outline`: there is one to paint in."""
    from .models import registry
    out = Asked(keyframe=keyframe, picture=picture.id, version=version.id, who=who)
    spec = registry.get(model_of(settings, q.app.settings.variant))
    room = spec.inputs.refs_max if spec else 0
    ids = shown(version, q.groups, q.catalogue, without)[0]
    out.basis, out.no_room = ids[:room], ids[room:]
    out.words = told(settings.sentence, profile.name, words_of(profile, version), len(out.basis))
    out.why = None if outline else f"nobody has said where {profile.name} is in it yet" if keyframe else "nothing is picked in the picture"
    if out.why is None and not out.basis and not out.words.strip():
        out.why = f"{profile.name} has no basis pictures in this version, and the sentence says nothing"
    return out


def recipe_of(q: Any, a: Asked, profile: Any, version: Any, settings: CastRedo, document_id: str, seeds: list[int]) -> dict[str, Any]:
    """The painting as a recipe, every field from the form. The member is stamped on it: *made with an older one* reads that."""
    from .models import registry
    model = model_of(settings, q.app.settings.variant)
    keep = ("loras", "ref_max_px", "prompt_mode", "max_pixels", "min_size", "margin_pct", "expand", "feather", "blend", "te_id", "te_device")
    spec = registry.get(model)
    who = Mention(group_id=version.group_id, name=profile.name, profile_id=profile.id, version=version.id, asset_ids=a.basis,
                  revision=q.groups.groups[version.group_id].revision if version.group_id in q.groups.groups else 0,
                  skipped=len(a.no_room), sheet=words_of(profile, version))
    return {"kind": "inpaint", "mode": "fill_hero" if spec is not None and spec.recipes.inpaint_hero else "fill", "model_id": model, "document_id": document_id, "prompt_text": a.words,
            "seeds": seeds, "refs": [RefImage(asset_id=x, mention=version.group_id).model_dump() for x in a.basis], "mentions": [who.model_dump()], **settings.model_dump(include=set(keep))}


def seeds_of(settings: CastRedo) -> list[int]:
    s = settings.seed or secrets.randbelow(2**31 - 8) + 1
    return [s + i for i in range(settings.count)]


# ---- the working copies ------------------------------------------------------------------------------------------------------------------------

def working_copy(q: Any, picture: Any, name: str, mask: np.ndarray | None) -> Any:
    """A document of this picture alone, its selection the outline. Pixel work: a thread's."""
    with Image.open(q.catalogue.abs_path(picture)) as im:
        rgba = np.asarray(im.convert("RGBA")).copy()
    if mask is not None and mask.shape != rgba.shape[:2]:
        raise ValueError(f"the outline is {mask.shape[1]} × {mask.shape[0]}, the picture {rgba.shape[1]} × {rgba.shape[0]}")
    od = q.documents.create(name, int(rgba.shape[1]), int(rgba.shape[0]), "transparent", picture.id, rgba)
    if mask is not None:
        od.selection = mask.copy()
        od.doc.has_selection = True
        od.dirty = True
        od.save()
    return od


def sweep(q: Any) -> int:
    """Working copies whose job failed or was cancelled go."""
    n = 0
    for j in list(q.jobs.values()):
        if j.origin is not None and j.origin.surface in (REDO_SURFACE, FIND_SURFACE) and j.status in ("failed", "cancelled"):
            did = str((j.recipe or {}).get("document_id") or "")
            if did and q.documents is not None and (j.origin.payload or {}).get("copy") and q.documents.delete(did):
                n += 1
    return n


def redo_origin(a: Asked, profile: Any, group_id: str | None, look: CastFind | None) -> JobOrigin:
    return JobOrigin(suite="story", surface=REDO_SURFACE, ref=a.keyframe, payload={"copy": True, "picture": a.picture, "member": profile.id, "version": a.version, "who": a.who.id if a.who else None,
                                                                                 "group_id": group_id, "find": look.model_dump() if look else None})


def find_recipe(document_id: str, profile: Any, how: CastFind, box: list[int] | None, w: int, h: int) -> dict[str, Any]:
    """A look for the outline: inside the box there is (grown), else by words over the whole picture."""
    d = {"kind": "segment", "document_id": document_id, "op": "replace", "threshold": how.threshold, "refine_iterations": how.refine_iterations, "max_size": how.max_size,
         "expand": how.expand, "feather": how.feather}
    if box is None:
        return {**d, "mode": "text", "text": looked_for(how.words, profile)}
    g = how.grow
    return {**d, "mode": "box", "box": [max(0, box[0] - g), max(0, box[1] - g), min(w, box[2] + g), min(h, box[3] + g)]}


def find_origin(picture: str, who: str) -> JobOrigin:
    return JobOrigin(suite="story", surface=FIND_SURFACE, ref=picture, payload={"copy": True, "who": who})


# ---- landings ----------------------------------------------------------------------------------------------------------------------------------

def landed(q: Any, job: Any, od: Any) -> dict[str, Any] | None:
    """A keyframe's redo landed on its working copy: flattened, a picture of its own among the keyframe's sketches, noted with whom it was
    made again and from what; everybody else in it goes along. Returns the look for the new outline to queue, if one is wanted."""
    from .story import StoryStore
    from .storyboard import BoardStore
    pay = job.origin.payload or {}
    old = q.catalogue.get(str(pay.get("picture") or ""))
    recipe = job.recipe or {}
    said = next((m for m in recipe.get("mentions") or [] if m.get("profile_id") == pay.get("member")), None) or {}
    outline = od.selection.copy()
    merged = od.flatten()
    clear = bool((merged[..., 3] < 255).any())
    path = q.ws.temp_dir / "cast" / f"{new_id('redo')}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.ascontiguousarray(merged if clear else merged[..., :3])).save(path, "PNG")
    rec = q.catalogue.ingest_file(path, kind="image", move=True, job_id=job.id, suite="edit", parents=[old.id] if old else [], model_id=recipe.get("model_id"), seed=job.seed,
                                  prompt_text=old.prompt_text if old else None, params={"recipe": {**recipe, "seed": job.seed}}, origin=job.origin)
    rec = q.catalogue.make_thumbs(rec)
    q.hub.broadcast("asset.created", rec.model_dump())
    job.result["asset_ids"] = [rec.id]
    eid = str(pay.get("who") or new_id("who"))
    c = CastStore(q.ws).carry(old, rec, [(InPicture(id=eid, member=str(pay["member"]), version=str(pay["version"]), how="redone", basis=list(said.get("asset_ids") or []), words=said.get("sheet")),
                                          outline)]) if old else None
    if pay.get("group_id") and q.groups is not None:
        try:
            q.groups.move([("asset", rec.id)], str(pay["group_id"]))
            q.hub.broadcast("group.changed", {"ids": [str(pay["group_id"])]})
        except Exception as e:  # noqa: BLE001 — a locked or deleted page: it stays in Unprocessed
            job.log_tail.append(f"not placed on its page: {e}")
    try:
        k = BoardStore(q.ws).add_sketches(str(job.origin.ref), [rec.id])
        q.hub.broadcast("story.changed", {"kind": "keyframe", "id": k.id, "revision": k.revision})
    except (KeyError, ValueError, OSError) as e:                                # taken off the board meanwhile: the picture is a sketch like any other
        job.log_tail.append(f"not among the sketches of its keyframe: {e}")
    if c is not None:
        q.hub.broadcast("story.changed", {"kind": "cast", "id": rec.id, "revision": c.revision})
    p_ = StoryStore(q.ws).profile(str(pay.get("member")))
    if pay.get("find") and c is not None and p_ is not None:
        how = CastFind.model_validate(pay["find"])
        return {"recipe": find_recipe(od.doc.id, p_, how, box_of(outline), od.doc.w, od.doc.h), "origin": find_origin(rec.id, eid)}
    q.documents.delete(od.doc.id)
    return None


def found(q: Any, job: Any, od: Any) -> None:
    """A look for somebody's outline has ended: kept with the picture when something was found; the working copy goes either way."""
    rec, eid = q.catalogue.get(str(job.origin.ref)), str((job.origin.payload or {}).get("who") or "")
    sel = od.selection
    job.result["found"] = False
    try:
        if rec is not None and sel is not None and (sel > 0).any():
            c = CastStore(q.ws).set_outline(rec, eid, sel)
            job.result["found"] = True
            q.hub.broadcast("story.changed", {"kind": "cast", "id": rec.id, "revision": c.revision})
    except (KeyError, ValueError) as e:                                         # taken out of the picture meanwhile
        job.log_tail.append(f"the outline is not kept: {e}")
    if (job.origin.payload or {}).get("copy"):
        q.documents.delete(od.doc.id)


# ---- made again on the open picture --------------------------------------------------------------------------------------------------------------

def made_here(od: Any) -> tuple[list[tuple[InPicture, np.ndarray]], list[str]]:
    """Whom the open picture's visible layers made again, each with the place it was painted in, and the ids of those layers. A layer counts
    once: what the author says about the saved picture afterwards stands."""
    from .documents import RasterLayer
    done, out, ids = set(od.doc.meta.get("cast_layers") or []), [], []

    def walk(nodes: list[Any], seen: bool) -> None:
        for n in nodes:
            on = seen and n.visible
            if not isinstance(n, RasterLayer):
                walk(getattr(n, "children", None) or [], on)
                continue
            r = n.recipe or {}
            m = od.masks.get(n.id)
            if not on or n.id in done or r.get("kind") != "inpaint" or r.get("mode") not in FILLS or m is None:
                continue
            for w in r.get("mentions") or []:
                if w.get("profile_id") and w.get("version") and w.get("revision") is not None:
                    place = np.zeros((od.doc.h, od.doc.w), np.uint8)
                    x0, y0 = max(0, n.x), max(0, n.y)
                    x1, y1 = min(od.doc.w, n.x + m.shape[1]), min(od.doc.h, n.y + m.shape[0])
                    if x1 <= x0 or y1 <= y0:
                        continue
                    place[y0:y1, x0:x1] = m[y0 - n.y:y1 - n.y, x0 - n.x:x1 - n.x]
                    if (place > 0).any():
                        out.append((InPicture(member=w["profile_id"], version=w["version"], how="redone", basis=list(w.get("asset_ids") or []), words=w.get("sheet")), place))
                        ids.append(n.id)
    walk(od.doc.layers, True)
    return out, ids
