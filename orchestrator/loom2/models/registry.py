"""D65: the model registry — every `specs/*.toml` (and any folder listed in `LOOM2_MODEL_SPECS`, os.pathsep-separated), validated at
import against the roster. A spec for a weight the roster does not list carries a `weight` table (the roster fields: name, folder,
repo, file, license, variants, approx_gb) and is added to the roster, so a new model is data only (P1's acceptance).

Lookups the builders, recipes, estimates and `/capabilities` use instead of model-id literals live here.
"""
from __future__ import annotations

import os
import tomllib
from pathlib import Path
from typing import Any

from ..roster import ROSTER, ROSTER_BY_ID, RosterEntry
from .spec import ModelSpec

SPEC_DIR = Path(__file__).parent / "specs"
FLUX_GRAPHS = ("flux2", "klein")                    # the FLUX.2 family: the only graphs with Edit (inpaint, tiled refine), Angle, Stage, references
BASIS_GRAPHS = FLUX_GRAPHS + ("qwen21",)            # D305: the graphs whose pictures from words take basis pictures and a fast LoRA
IMAGE_GRAPHS = BASIS_GRAPHS + ("krea2", "zimage", "chroma", "sd3", "lumina2")   # D89: Generate (T2I) and Refine (I2I) models; D91: Lumina 2
CHECKPOINT_GRAPHS = ("sd3", "lumina2")              # one checkpoint carries the encoders and the VAE (no roles.te / roles.vae)


class RegistryError(ValueError):
    pass


SPECS: dict[str, ModelSpec] = {}


def _spec_files() -> list[Path]:
    files = sorted(SPEC_DIR.glob("*.toml"))
    for d in filter(None, os.environ.get("LOOM2_MODEL_SPECS", "").split(os.pathsep)):
        files += sorted(Path(d).glob("*.toml"))
    return files


def _check(spec: ModelSpec) -> None:
    def known(rid: str, what: str) -> None:
        e = ROSTER_BY_ID.get(rid)
        if e is None:
            raise RegistryError(f"{spec.id}: {what} {rid!r} is not in the roster")
        if e.retired:
            raise RegistryError(f"{spec.id}: {what} {rid!r} is retired ({e.retired})")
    known(spec.id, "model")
    if ROSTER_BY_ID[spec.id].family != spec.family:
        raise RegistryError(f"{spec.id}: family {spec.family!r} differs from the roster's {ROSTER_BY_ID[spec.id].family!r}")
    if spec.roles.te:
        for t in [spec.roles.te.default, *spec.roles.te.alternates]:
            known(t, "text encoder")
    if spec.roles.vae:
        known(spec.roles.vae, "VAE")
    for k, rid in spec.roles.extra.items():
        known(rid, k)
    if spec.sampling.turbo:
        known(spec.sampling.turbo.lora, "Turbo LoRA")
    if spec.recipes.control:
        known(spec.recipes.control, "control model")
    if spec.recipes.angles:
        known(spec.recipes.angles, "angles LoRA")
    if spec.graph in IMAGE_GRAPHS and spec.graph not in FLUX_GRAPHS:
        r = spec.recipes
        if r.inpaint_hero or r.icm_default or r.stage or (r.reangle and not r.angles) or r.train or (r.inpaint and not r.control):
            raise RegistryError(f"{spec.id}: graph {spec.graph!r} runs t2i and i2i only (D89) — inpaint without a control model, Stage, Angle and training are FLUX.2-family graphs")
        if r.control and (spec.graph not in BASIS_GRAPHS or set(r.inpaint) - {"fill", "outpaint"}):
            raise RegistryError(f"{spec.id}: a control model paints Fill and Outpaint on a graph with its own basis pictures (D305)")
        if spec.graph not in BASIS_GRAPHS and (spec.inputs.refs_max or spec.sampling.turbo):
            raise RegistryError(f"{spec.id}: graph {spec.graph!r} takes no references and no Turbo LoRA (D89, D305)")
        if spec.graph in CHECKPOINT_GRAPHS and (spec.roles.te or spec.roles.vae):
            raise RegistryError(f"{spec.id}: a {spec.graph!r} checkpoint carries its encoders and VAE — no roles.te / roles.vae")
        if spec.graph not in CHECKPOINT_GRAPHS and not (spec.roles.te and spec.roles.vae):
            raise RegistryError(f"{spec.id}: graph {spec.graph!r} needs roles.te and roles.vae")
    if spec.recipes.sample and not spec.recipes.t2i:
        raise RegistryError(f"{spec.id}: a sample model renders t2i — recipes.sample needs recipes.t2i (D91)")
    if "swatch" in spec.recipes.default_for and not spec.recipes.sample:
        raise RegistryError(f"{spec.id}: the default swatch model must be a sample model (recipes.sample, D91)")
    if (spec.recipes.i2v or spec.recipes.animate or spec.recipes.lipsync or spec.recipes.references or spec.recipes.follows) and spec.video is None:
        raise RegistryError(f"{spec.id}: an i2v model needs a [model.video] block (negative, presets)")


def load() -> dict[str, ModelSpec]:
    """(Re)read every spec file into SPECS (in place: modules holding the dict see the new contents)."""
    found: dict[str, ModelSpec] = {}
    for f in _spec_files():
        try:
            data = tomllib.loads(f.read_text(encoding="utf-8"))
        except tomllib.TOMLDecodeError as e:
            raise RegistryError(f"{f.name}: {e}") from e
        for raw in data.get("model", []):
            raw = dict(raw)
            weight: dict[str, Any] | None = raw.pop("weight", None)
            spec = ModelSpec.model_validate(raw)
            if spec.id in found:
                raise RegistryError(f"{f.name}: model {spec.id!r} is defined twice")
            if weight is not None and spec.id not in ROSTER_BY_ID:
                entry = RosterEntry(id=spec.id, family=spec.family, **weight)
                ROSTER.append(entry)
                ROSTER_BY_ID[spec.id] = entry
            _check(spec)
            found[spec.id] = spec
    for spec in found.values():                    # D201: a video model's enhancer is a spec that enhances
        e = spec.recipes.enhancer
        if e is not None and not (e in found and found[e].recipes.enhance):
            raise RegistryError(f"{spec.id}: recipes.enhancer {e!r} is not a model with recipes.enhance (D201)")
    SPECS.clear()
    SPECS.update(found)
    return SPECS


# ---- lookups --------------------------------------------------------------------------------------------------------------------
def get(model_id: str | None) -> ModelSpec | None:
    return SPECS.get(model_id or "")


RUNS = {"t2i": lambda s: s.recipes.t2i, "i2i": lambda s: s.recipes.i2i, "inpaint": lambda s: bool(s.recipes.inpaint),
        "upscale": lambda s: s.recipes.upscale_factor is not None, "segment": lambda s: bool(s.recipes.segment), "i2v": lambda s: s.recipes.i2v,
        "mesh": lambda s: s.recipes.mesh, "frame_sides": lambda s: "subject" in (s.recipes.segment or []), "panorama": lambda s: bool(s.recipes.panorama_lora), "panorama_around": lambda s: bool(s.recipes.panorama_lora), "swatch": lambda s: s.recipes.sample, "keypoints": lambda s: s.recipes.keypoints,
        "set": lambda s: s.recipes.set, "instruct": lambda s: s.recipes.instruct, "take_apart": lambda s: s.recipes.apart, "enhance_words": lambda s: s.recipes.enhance, "count_people": lambda s: "text" in (s.recipes.segment or []), "read_people": lambda s: s.recipes.people}   # D90 (02 §6.3): the preset swatch pack is a t2i job; D91: on a sample model; D151: instruct


def offered(spec: ModelSpec, variant: str | None) -> bool:
    """Under the open variant only Apache/MIT weights are offered (D26) — the roster entry says which."""
    return variant != "open" or "open" in ROSTER_BY_ID[spec.id].variants


def video_names() -> str:
    """Review K85: the image-to-video models by their labels, for a refusal's words (they were kept by hand in two places)."""
    names = list(dict.fromkeys(s.label.split(" · ")[0].split(" — ")[0].strip() for s in video_specs()))
    return ", ".join(names[:-1]) + (" or " if len(names) > 1 else "") + names[-1] if names else "none in this build"


def unconfirmed(spec: ModelSpec, settings: Any) -> list[str]:
    """D193: the Settings flags this model's weights wait for (the roster's `confirm`: H3's licence confirmation, D17 / D192) that are not
    set — empty when the model may be offered and run."""
    flags = {ROSTER_BY_ID[x].confirm for x in spec.weights() if x in ROSTER_BY_ID and ROSTER_BY_ID[x].confirm}
    from ..config import licence_given                                       # D290: given until the alpha
    return sorted(f for f in flags if f and not licence_given(settings, f))


def default_model(kind: str, variant: str | None = None) -> str:
    """The spec named the default for `kind` (recipes.default_for); when the variant does not offer it, the first offered spec (by
    order) that runs the kind — Klein 4B for t2i / inpaint and Klein 4B base for refine under open."""
    for s in SPECS.values():
        if kind in s.recipes.default_for and offered(s, variant):
            return s.id
    runs = RUNS.get(kind, lambda s: False)
    for s in sorted(SPECS.values(), key=lambda x: x.order):
        if runs(s) and offered(s, variant):
            return s.id
    raise RegistryError(f"no spec is the default for {kind!r}")


def sample_specs(variant: str | None = None) -> list[ModelSpec]:
    """D91: the models Settings › Samples may pick for the style samples and the preset swatches — the variant's default swatch model
    first, then the other offered sample models by `order`."""
    default = default_model("swatch", variant)
    rest = sorted((s for s in SPECS.values() if s.recipes.sample and offered(s, variant) and s.id != default), key=lambda s: s.order)
    return [SPECS[default], *rest]


def sample_model(model_id: str | None, variant: str | None = None) -> ModelSpec:
    """D91: the sample model a job runs — the setting's when it names a sample model this variant offers, else the default swatch model."""
    spec = SPECS.get(model_id or "")
    if spec is not None and spec.recipes.sample and offered(spec, variant):
        return spec
    return SPECS[default_model("swatch", variant)]


def reangle_specs() -> list[ModelSpec]:
    """P14 (D82): the specs that implement an angles method, by `order` — `auto` takes the first one listing the move."""
    return sorted((s for s in SPECS.values() if s.recipes.reangle), key=lambda s: s.order)


def instruct_specs() -> list[ModelSpec]:
    """D151: the specs that edit by instruction, by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.instruct), key=lambda s: s.order)


def apart_specs() -> list[ModelSpec]:
    """D306: the specs that take a picture apart into layers, by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.apart), key=lambda s: s.order)


def mesh_specs() -> list[ModelSpec]:
    """P18 (D84): the specs that make a mesh from an image, by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.mesh), key=lambda s: s.order)


def stage_specs() -> list[ModelSpec]:
    """P13 ST3 (D78): the specs that implement a Stage → image method, by `order` — the first offered one per method runs."""
    return sorted((s for s in SPECS.values() if s.recipes.stage), key=lambda s: s.order)


def image_specs() -> list[ModelSpec]:
    return [s for s in SPECS.values() if s.graph in IMAGE_GRAPHS]


def video_specs() -> list[ModelSpec]:
    return [s for s in SPECS.values() if s.recipes.i2v]


def multishot_specs() -> list[ModelSpec]:
    """D251 (KY5): the models that make several consecutive shots in one pass (E68h, E85 e, E88), by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.multishot), key=lambda s: s.order)


def lipsync_specs() -> list[ModelSpec]:
    """D88 XL (experimental): the talking-clip models, by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.lipsync), key=lambda s: s.order)


def reference_specs() -> list[ModelSpec]:
    """D278 (KY7): the models that make a clip from reference pictures and no start picture, by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.references), key=lambda s: s.order)


def following_specs(kind: str | None = None) -> list[ModelSpec]:
    """D315 (S3b): the models whose clip follows a clay's movement drawn as a film — its depth or its poses —, the one offered first at the head."""
    found = [s for s in SPECS.values() if (kind in s.recipes.follows if kind else s.recipes.follows)]
    return sorted(found, key=lambda s: (s.recipes.follows[kind] if kind else s.order, s.order))   # type: ignore[index]


def animate_specs() -> list[ModelSpec]:
    """CN4 (D87): the pose-driven clip models (the Stage's `animate` method), by `order`."""
    return sorted((s for s in SPECS.values() if s.recipes.animate), key=lambda s: s.order)


def hero_model() -> str:
    for s in SPECS.values():
        if s.recipes.inpaint_hero:
            return s.id
    raise RegistryError("no spec runs Fill Hero")


def icm_model(variant: str) -> str:
    """The model Fill-Match and Remove fall back to when the panel named one that cannot run ICM (a base model)."""
    for s in SPECS.values():
        if variant in s.recipes.icm_default:
            return s.id
    raise RegistryError(f"no ICM fallback for the {variant!r} variant")


def segment_model(mode: str) -> str:
    for s in SPECS.values():
        if mode in s.recipes.segment:
            return s.id
    raise RegistryError(f"no spec runs AI Select mode {mode!r}")


load()
