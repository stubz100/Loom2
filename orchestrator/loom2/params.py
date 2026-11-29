"""K1 (D210; proto03 11, 03 §9): one declaration per parameter.

A recipe's field is declared once, where it is defined (`recipes.py`): its type, default, range and choices are the field itself; its label,
help, step, choice hints and whether it sits behind the form's *more* are the field's `description` and `json_schema_extra` (`p(...)`).
What a job acts on (STRUCTURAL) and what is not the author's to set (ALLOW, each with its reason) are declared here, once — the exposure
audit reads them from here. `declare(kind)` turns a recipe kind into the parameters a run form draws (`RunField` in
`frontend/src/frame/RunForm.tsx`); a form only says which it shows and in what order.
"""
from __future__ import annotations

import types
import typing
from functools import lru_cache
from typing import Any, Literal

import annotated_types as at
from pydantic import BaseModel, ConfigDict

# what a job acts on, or a seam between jobs — not a setting
STRUCTURAL = {
    "kind", "document_id", "layer_id", "asset_id", "stage_id", "camera_id", "final_id", "clip_id", "timeline_id", "group_id", "profile_id", "version",
    "replace_set_id", "start_asset", "end_asset", "image_blob", "mask_blob", "passes", "items", "mentions", "points", "box", "source", "as_layer", "op",
    "prompt_json", "chain", "frame", "empty", "extend_from", "audio", "bind_refs", "auto_lora", "outpaint", "settings", "voice_id", "step", "scope", "conform",
}

# not the author's to set, each with its reason
ALLOW: dict[str, str] = {
    "EnhanceWords.model_id": "D201 — the video model's spec names its enhancer (recipes.enhancer); the result is shown in the words field before anything runs",
    "EnhanceWords.max_tokens": "D201 — a safety cap; the node stops on its own (E68h: 160–280 words came back)",
    "MatteSequence.mode": "RS6g — the build's (SAM 3 by text under full; BiRefNet's subject matte under open, SAM 3's licence gated)",
    "TTS.speed": "RS4b — each line's own pace (FlowLine.speed, the Lines track's editor) sets it; the job is grouped by voice and pace",
    "LayerPass.model_id": "RS6f — one model per pass, picked by the route (Clean up: Wan 2.2's low-noise expert; Creative: LTX-2.3 with its depth IC-LoRA; Face / Lip-sync: Wan Animate); the Passes form says which",
    "LayerPass.seeds": "RS6f — the Passes form's `seed` (one run, one seed; none: the layer's) — the route's PassBody.seed sets it",
    "LayerPass.prompt_text": "RS6f — the Passes form's `words` (PassBody.words; blank: the pass's own sentence, shown as the field's placeholder)",
    "T2I.style_text": "the Look's words, stamped by the server from style_id at submit (D85) — the author picks the style",
    "ImageToSet.model_id": "one model reads a picture's depth (MoGe-2): the fit's form shows its tile from /capabilities.set; nothing to pick",
    "T2I.size_policy": "how a size off the model's grid is snapped — the panel shows the snapped size (T8), the policy is the server's",
    "I2V.size_policy": "as T2I's",
    "Segment.seeds": "segmentation is deterministic — the field exists for the queue's batch seam",
    "Segment.loras": "no LoRA applies to a segmenter — the queue's shared seam",
    "Upscale.seeds": "one result per upscale — the queue's batch seam (the refine pass's seed is the document's)",
    "Upscale.loras": "the queue's shared seam; the refine pass takes the panel's LoRAs through I2I",
    "Render.seeds": "a render has no seed — the queue's batch seam",
    "AssembleFinal.seeds": "an assembly has no seed — the queue's batch seam",
    "CompRender.seeds": "a render has no seed — the queue's batch seam",
    "MatteSequence.seeds": "a matte has no seed — the queue's batch seam",
    "TTS.seeds": "a voiced line has no seed today — the queue's batch seam",
    "TTS.tier": "the voice's own tier (draft / cloning), set when the voice is made (VoicesBlock)",
    "TTS.language": "the voice's own language, set when the voice is made",
    **{f"TrainLora.{f}": "LoRA training was taken out (D157); its recipe is removed with its leftovers in RS8 (proto02 Q21)"
       for f in ("model_id", "steps", "rank", "resolution", "lr", "seed", "trigger", "name", "setting", "seeds")},
}


def p(label: str, *, step: float | None = None, unit: str | None = None, more: bool = False, keyable: bool = False,
      choices: dict[Any, tuple[str, str | None]] | None = None, placeholder: str | None = None) -> dict[str, Any]:
    """A field's declaration beyond its type: `Field(default, ge=…, description=help, json_schema_extra=p("label", step=…))`.
    `choices` maps a value to its label and its hint; `more` puts it behind the form's *more* (rule 11: forms stay clean)."""
    out: dict[str, Any] = {"label": label}
    for k, v in (("step", step), ("unit", unit), ("placeholder", placeholder)):
        if v is not None:
            out[k] = v
    if more:
        out["more"] = True
    if keyable:
        out["keyable"] = True
    if choices:
        out["choices"] = [{"value": k, "label": lab, "hint": hint} for k, (lab, hint) in choices.items()]
    return {"loom": out}


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: int | float | str | bool
    label: str
    hint: str | None = None


class Param(BaseModel):
    """One parameter as a run form draws it (the shape of `RunField`, plus what the form and the audit need to know)."""
    model_config = ConfigDict(extra="forbid")
    key: str
    label: str
    help: str | None = None
    kind: Literal["choice", "number", "text", "toggle", "seed", "model", "list", "object"]
    default: Any = None
    options: list[Choice] | None = None
    min: float | None = None
    max: float | None = None
    step: float | None = None
    unit: str | None = None
    placeholder: str | None = None
    more: bool = False
    keyable: bool = False
    role: Literal["setting", "structural", "allowed"] = "setting"
    reason: str | None = None                    # an allowed field's: why the author does not set it
    declared: bool = False                       # a setting with its label and help written (the audit's ratchet counts the rest)


def recipe_models() -> dict[str, type[BaseModel]]:
    """Every recipe kind → its model (the union the queue parses)."""
    from . import recipes
    out = {}
    for m in typing.get_args(recipes.AnyRecipe):
        kind = typing.get_args(m.model_fields["kind"].annotation)[0]
        out[kind] = m
    return out


def _unwrap(ann: Any) -> tuple[Any, bool]:
    """The annotation without `| None`, and whether None was allowed."""
    if typing.get_origin(ann) in (typing.Union, types.UnionType):
        args = [a for a in typing.get_args(ann) if a is not type(None)]
        if len(args) == 1:
            return args[0], True
    return ann, False


def _kind_of(key: str, ann: Any) -> str:
    if key == "seeds" or key == "seed":
        return "seed"
    if key == "model_id":
        return "model"
    if typing.get_origin(ann) is Literal:
        return "choice"
    if ann is bool:
        return "toggle"
    if ann in (int, float):
        return "number"
    if ann is str:
        return "text"
    if typing.get_origin(ann) in (list, tuple):
        return "list"
    return "object"


def _bounds(meta: list[Any]) -> tuple[float | None, float | None]:
    lo = hi = None
    for m in meta:
        if isinstance(m, at.Ge):
            lo = m.ge
        elif isinstance(m, at.Gt):
            lo = m.gt
        elif isinstance(m, at.Le):
            hi = m.le
        elif isinstance(m, at.Lt):
            hi = m.lt
    return lo, hi


def _label(key: str) -> str:
    return key.replace("_", " ")


@lru_cache(maxsize=None)
def _declare(kind: str) -> tuple[Param, ...]:
    model = recipe_models()[kind]
    out: list[Param] = []
    for key, f in model.model_fields.items():
        if key == "kind":
            continue
        ann, _ = _unwrap(f.annotation)
        extra = ((f.json_schema_extra or {}) if isinstance(f.json_schema_extra, dict) else {}).get("loom", {})
        lo, hi = _bounds(f.metadata)
        default = None if f.is_required() else f.get_default(call_default_factory=True)
        if key == "seeds" and isinstance(default, list):
            default = default[0] if default else 0
        options = None
        if typing.get_origin(ann) is Literal:
            hints = {c["value"]: c for c in extra.get("choices", [])}
            options = [Choice(value=v, label=hints.get(v, {}).get("label") or str(v), hint=hints.get(v, {}).get("hint")) for v in typing.get_args(ann)]
        role = "structural" if key in STRUCTURAL else "allowed" if f"{model.__name__}.{key}" in ALLOW else "setting"
        out.append(Param(key=key, label=extra.get("label") or _label(key), help=f.description, kind=_kind_of(key, ann), default=default,
                         options=options, min=lo, max=hi, step=extra.get("step"), unit=extra.get("unit"), placeholder=extra.get("placeholder"),
                         more=bool(extra.get("more")), keyable=bool(extra.get("keyable")), role=role, reason=ALLOW.get(f"{model.__name__}.{key}"),
                         declared=role == "setting" and bool(extra.get("label")) and bool(f.description)))
    return tuple(out)


def declare(kind: str) -> list[Param]:
    """The parameters of a recipe kind, in the recipe's order. KeyError for a kind that is not one."""
    return [x.model_copy(deep=True) for x in _declare(kind)]


def model_name(kind: str) -> str:
    return recipe_models()[kind].__name__


def all_params() -> dict[str, list[dict[str, Any]]]:
    """Every kind's parameters, as `/capabilities.params` serves them (the settings and the allowed; the structural are the server's)."""
    return {k: [x.model_dump(exclude_none=True) for x in _declare(k) if x.role != "structural"] for k in recipe_models()}
