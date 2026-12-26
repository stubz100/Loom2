"""proto04_world PW2c (D273, D269): a block's faces painted from words by Fill — *worn oak*, *asphalt with white lines*. A face is the frame
(PF1's route, as a set's face is, D143): the browser sends each face's picture at its texel, clear where it is to be painted — the whole
face, or only what a cast picture (PW2b) did not reach — and each face is one Fill in the queue. Every setting is the author's, the
sentence around the words too (`SurfacePaint`, kept on the block; its form is Properties' *Paint*).

One writer of a scene: the open page. A landing must not move the scene's revision under it (its next save would be refused and reloaded,
the edits and the undo gone), so a face being painted carries its job (`Surface.paint_job_id`) and that marker becomes the painted
surface wherever it is met — on the page when the job is done, and here at a landing, a read and a save (`settle`). A job that failed or
was cancelled lets its marker go, the face as it was.
"""
from __future__ import annotations

import asyncio
import secrets
from typing import Any, Literal

import numpy as np
from pydantic import BaseModel, ConfigDict, Field

from .origin import JobOrigin
from .params import p
from .recipes import LoraRef, RefImage

PAINT_SURFACE = "surface_paint"                  # origin.surface of a face's paint (inpaint); ref = the stage, payload: the face and its surface
LINEAGE = "surface-paint"
SENTENCE = "A flat, straight-on picture of {what}, filling the whole frame edge to edge: only its surface, evenly lit."
SENTENCE_LEVEL = "A flat plan view of {what}, seen from directly above — no perspective, no horizon, filling the whole frame edge to edge: only its surface, evenly lit."   # D172 (E48): what lies flat
LEVEL = ("top", "bottom")
MIN_PX = 64                                      # a face's shorter side at least this many texels: a Fill reads nothing in a sliver


class SurfacePaint(BaseModel):
    """What a block's faces are painted with — its run form's fields, kept on the block. The Fill's own (their labels and help) are the
    inpaint recipe's declarations."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    model_id: str | None = Field(None, json_schema_extra=p("model"), description="The model that paints; none picked: the Fill default.")
    what: Literal["whole", "unseen"] = Field("whole", json_schema_extra=p("paints", choices={
        "whole": ("the whole face", None), "unseen": ("where the cast did not reach", "a face with a cast picture keeps it and is painted round it; a face with none is painted whole")}),
        description="The whole face from its words, or — on a face a picture was cast onto — only the part the cast did not reach, continued from it.")
    sentence: str = Field(SENTENCE, max_length=1000, json_schema_extra=p("sentence"),
        description="What the model is told, with the face's words in place of {what}. Just {what} sends the words alone.")
    sentence_level: str = Field(SENTENCE_LEVEL, max_length=1000, json_schema_extra=p("sentence, top and bottom"),
        description="The same for a face that lies flat — a floor, a table's top. It asks for the view from straight above: without it a ground is painted as a view across it, its lines meeting far off (D172).")
    seed: int = Field(0, ge=0, le=2_147_483_647, json_schema_extra=p("seed", step=1), description="0: another each time. The same seed and settings paint the same face.")
    texel_m: float = Field(0.004, ge=0.001, le=0.2, json_schema_extra=p("texel cm", unit="cm", step=0.1, scale=100),
        description="A painted pixel's size on the face, in centimetres. A face over 2048 of them across is painted coarser; the engine size below caps what is painted at once.")
    lit: bool = Field(True, json_schema_extra=p("lit"), description="The scene's lights shade the painted face; off, it shows as it was painted.")
    loras: list[LoraRef] = Field(default_factory=list, json_schema_extra=p(same_as="inpaint.loras", more=True))
    refs: list[RefImage] = Field(default_factory=list, json_schema_extra=p(same_as="inpaint.refs"))
    ref_max_px: int = Field(1024, ge=256, le=2048, json_schema_extra=p(same_as="inpaint.ref_max_px", more=True))
    prompt_mode: Literal["image_first", "prompt_first"] = Field("image_first", json_schema_extra=p(same_as="inpaint.prompt_mode", more=True))
    max_pixels: int = Field(1_048_576, ge=65_536, le=4_194_304, json_schema_extra=p(same_as="inpaint.max_pixels", more=True))
    min_size: int = Field(1024, ge=0, le=4096, json_schema_extra=p(same_as="inpaint.min_size", more=True))
    margin_pct: int = Field(25, ge=0, le=200, json_schema_extra=p(same_as="inpaint.margin_pct", more=True))
    expand: int = Field(6, ge=0, le=256, json_schema_extra=p(same_as="inpaint.expand", more=True))
    feather: int = Field(8, ge=0, le=256, json_schema_extra=p(same_as="inpaint.feather", more=True))
    blend: Literal["feather", "seamless"] = Field("feather", json_schema_extra=p(same_as="inpaint.blend", more=True))
    seam_band: int = Field(12, ge=0, le=128, json_schema_extra=p("seam tone band", unit="px", step=1, more=True),
        description="Painting round a cast: the paint's tone is matched to the picture's within this many pixels of the seam (D179). 0: left as painted.")
    te_id: str | None = Field(None, json_schema_extra=p(same_as="inpaint.te_id", more=True))
    te_device: str | None = Field(None, json_schema_extra=p(same_as="inpaint.te_device", more=True))


def sentence_of(paint: SurfacePaint, words: str, face: str = "front") -> str:
    """The prompt: the author's sentence (a level face's own) with the words in place of {what}; a sentence that does not name them has them after it."""
    words, s = words.strip().rstrip("."), (paint.sentence_level if face in LEVEL else paint.sentence).strip()
    return s.replace("{what}", words) if "{what}" in s else f"{s} {words}".strip()


def plan(paint: SurfacePaint, words: str, face: str, document_id: str, seed: int, variant: str) -> dict[str, Any]:
    """The face's Fill as a recipe — every field from the form."""
    from .models import registry
    keep = ("loras", "refs", "ref_max_px", "prompt_mode", "max_pixels", "min_size", "margin_pct", "expand", "feather", "blend", "te_id", "te_device")
    d = paint.model_dump(include=set(keep))
    spec = registry.get(paint.model_id or "")
    model = spec.id if spec is not None and registry.offered(spec, variant) and "fill" in spec.recipes.inpaint else registry.default_model("inpaint", variant)
    return {"kind": "inpaint", "mode": "fill", "model_id": model, "document_id": document_id, "prompt_text": sentence_of(paint, words, face), "seeds": [seed], **d}


def prepare(q: Any, stage: Any, obj: Any, face: str, image: Any, words: str, texel_m: float, paint: SurfacePaint, base_seed: int) -> tuple[dict, JobOrigin]:
    """One face's document (its picture, grey where it is painted; the selection that part) and its recipe and origin. Pixel work — a thread's."""
    from PIL import Image

    from .place_sets import face_seed
    if q.documents is None:
        raise ValueError("the Edit documents are not open")
    with Image.open(image) as im:
        rgba = np.asarray(im.convert("RGBA")).copy()
    mask = rgba[..., 3] < 255
    if not mask.any():
        raise ValueError(f"the {face} is covered by its cast picture: nothing is left to paint — paint the whole face instead")
    rgba[mask, :3] = 128
    rgba[..., 3] = 255
    s = obj.surfaces.get(face)
    source = s.source_asset_id if s is not None and not mask.all() else None
    od = q.documents.create(f"{obj.name} · {face}", int(rgba.shape[1]), int(rgba.shape[0]), "transparent", source, rgba)
    od.selection = np.where(mask, 255, 0).astype(np.uint8)
    od.doc.has_selection = True
    od.dirty = True
    od.save()
    recipe = plan(paint, words, face, od.doc.id, face_seed(base_seed, face), q.app.settings.variant)
    origin = JobOrigin(suite="stage", surface=PAINT_SURFACE, ref=stage.id,
                       payload={"object_id": obj.id, "face": face, "words": words, "lit": paint.lit, "texel_m": texel_m, "seam_band": paint.seam_band, "document_id": od.doc.id})
    return recipe, origin


async def queue(q: Any, stage: Any, obj: Any, faces: list[tuple[str, Any, str, float]], paint: SurfacePaint) -> dict[str, str]:
    """The faces' Fills, one job each in the order given (the queue runs one at a time, D97) → face → job id."""
    seed = paint.seed or secrets.randbelow(2**31 - 2) + 1
    out: dict[str, str] = {}
    for face, image, words, texel in faces:
        recipe, origin = await asyncio.to_thread(prepare, q, stage, obj, face, image, words, texel, paint, seed)
        job = q.submit(recipe, origin=origin)[0]
        if job.status == "failed":
            raise ValueError(job.error or "the Fill was refused")
        out[face] = job.id
    return out


def painted(asset_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """The surface a landed paint gives its face."""
    return {"kind": "painted", "colour": "#ffffff", "asset_id": asset_id, "tile_m": [1.0, 1.0], "offset_m": [0.0, 0.0], "rotation_deg": 0.0,
            "lit": bool(payload.get("lit", True)), "source_asset_id": None, "camera": None, "texel_m": payload.get("texel_m"),
            "words": str(payload.get("words") or ""), "paint_job_id": None}


def settle(objects: list[Any], catalogue: Any, live: Any) -> bool:
    """Every marker of a job that is over becomes its painted surface, or is let go (failed, cancelled, its picture deleted); one whose job
    is still ahead or running stays. `objects` are dicts, changed in place. True when any was."""
    from .catalogue import AssetQuery
    changed = False
    for o in objects:
        faces = o.get("surfaces") if isinstance(o, dict) else None
        for face, s in list((faces or {}).items()):
            jid = s.get("paint_job_id") if isinstance(s, dict) else None
            if not jid or live(jid):
                continue
            rec = next((a for a in catalogue.list(AssetQuery(folder="all", job_id=jid)).items if a.lineage_kind == LINEAGE), None)
            if rec is not None:
                faces[face] = painted(rec.id, rec.params or {})
            elif s.get("kind") == "painted" and not s.get("asset_id"):
                del faces[face]
            else:
                faces[face] = {**s, "paint_job_id": None}
            changed = True
    return changed


def landed(q: Any, job: Any, od: Any) -> None:
    """A face's paint landed on its document: flattened, a Bin picture in the scene's home; the scene's file takes it where its face still
    waits for this job (no new revision — the open page takes it itself)."""
    from PIL import Image

    from .bins import stage_home
    from .fsio import new_id
    from .place_sets import SEAM_FILLED, seam_match
    from .stages import StageStore
    payload = job.origin.payload or {}
    st_id = str(job.origin.ref or "")
    merged = od.flatten()
    rgb = np.ascontiguousarray(merged[..., :3])
    if od.selection is not None and od.selection.shape == rgb.shape[:2]:
        rgb = seam_match(rgb, od.selection > 0, int(payload.get("seam_band") or 0), SEAM_FILLED)
    path = q.ws.temp_dir / "surface_paints" / f"{new_id('spaint')}.png"
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(rgb).save(path, "PNG")
    params = {"stage_id": st_id, **{k: payload.get(k) for k in ("object_id", "face", "words", "lit", "texel_m")}}
    rec = q.catalogue.ingest_file(path, kind="image", move=True, job_id=job.id, suite="stage", lineage_kind=LINEAGE,
                                  parents=[od.doc.source_asset_id] if od.doc.source_asset_id else [], params=params, origin=job.origin, prompt_text=str(payload.get("words") or ""))
    rec = q.catalogue.make_thumbs(rec)
    q.hub.broadcast("asset.created", rec.model_dump())
    job.result["asset_ids"] = [rec.id]
    job.result["surface"] = painted(rec.id, payload)
    store = StageStore(q.ws)
    try:
        with store.lock(st_id):
            st = store.get(st_id)
            o = next((x for x in st.objects if x.id == payload.get("object_id")), None) if st is not None else None
            s = o.surfaces.get(str(payload.get("face"))) if o is not None else None
            if s is not None and s.paint_job_id == job.id:
                o.surfaces[str(payload["face"])] = type(s).model_validate(job.result["surface"])
                store.save(st)
        if st is not None and q.groups is not None:
            q.groups.move([("asset", rec.id)], stage_home(q.groups, q.ws, st).id)
    except Exception as e:  # noqa: BLE001 — the picture is in the Bin; the scene takes it when it is next read
        job.log_tail.append(f"the {payload.get('face')}: painted ({rec.id}); {e}")
    if q.documents is not None:
        q.documents.close(od.doc.id)
