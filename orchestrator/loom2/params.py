"""K1 (D210; proto03 11, 03 §9): one declaration per parameter.

A recipe's field is declared once, where it is defined (`recipes.py`): its type, default, range and choices are the field itself; its label,
help, step, choice hints and whether it sits behind the form's *more* are the field's `description` and `json_schema_extra` (`p(...)`).
What a job acts on (STRUCTURAL) and what is not the author's to set (ALLOW, each with its reason) are declared here, once — the exposure
audit reads them from here. `declare(kind)` turns a recipe kind into the parameters a run form draws (`RunField` in
`frontend/src/frame/RunForm.tsx`); a form only says which it shows and in what order. K1c: the settings records a run form keeps on the
thing it makes (the plate's run, a layer's performance, the set's run, the turn test, the matte) are declared the same way (SETTINGS) —
a form may hand in what only it knows at run time (a model's presets, a placeholder with a name in it), never a label, a help or a range.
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
    "replace_set_id", "start_asset", "end_asset", "references", "image_blob", "mask_blob", "passes", "items", "mentions", "points", "box", "source", "as_layer", "op",
    "prompt_json", "chain", "frame", "empty", "extend_from", "audio", "bind_refs", "auto_lora", "outpaint", "settings", "voice_id", "step", "scope", "conform",
    "session_id", "sides", "pictures", "picture", "who", "taken", "aim",
}

# not the author's to set, each with its reason
ALLOW: dict[str, str] = {
    "EnhanceWords.model_id": "D201 — the video model's spec names its enhancer (recipes.enhancer); the result is shown in the words field before anything runs",
    "EnhanceWords.max_tokens": "D201 — a safety cap; the node stops on its own (E68h: 160–280 words came back)",
    "MatteSequence.mode": "RS6g — the build's (SAM 3 by text under full; BiRefNet's subject matte under open, SAM 3's licence gated)",
    "TTS.speed": "RS4b — each line's own pace (FlowLine.speed, the Lines track's editor) sets it; the job is grouped by voice and pace",
    "LayerPass.model_id": "RS6f — one model per pass, picked by the route (Clean up: Wan 2.2's low-noise expert; Creative: LTX-2.3 with its depth IC-LoRA; Face / Lip-sync: Wan Animate); the Passes form says which",
    "LayerPass.seeds": "RS6f — the Passes form's `seed` (one run, one seed; none: the layer's) — the route's PassBody.seed sets it",
    "FramesOpen.seeds": "FB0 — a render has no seed: the queue's batch seam",
    "FilmClip.seeds": "D287 — a film is read as it is: the queue's batch seam",
    "FramesWords.seeds": "FB5 — the aligner draws nothing: the queue's batch seam",
    "LayerPass.frames": "K4c (proto03 14) — the Post graph's frames (a node's input), set by the node, not a setting",
    "LayerPass.rate": "K4c — the frames' own rate, set by the node from its input",
    "LayerPass.depth": "K4c — Creative's depth lock, the node's depth input",
    "LayerPass.into": "K4c — where the result goes: the node's own folder, set by the node",
    "LayerPass.lines": "PO5c (D218) — the speaker's lines as laid on the lanes (the column step) or at Clay's places (the node), read by the route; moved on their lane, not typed",
    "LayerPass.face_lane": "FB5 (D223 b) — the Frames bench's mouth lane as the chart's pictures, frame by frame: set on the lane (shapes by hand, proposed from the words), not typed",
    "LayerPass.prompt_text": "RS6f — the Passes form's `words` (PassBody.words; blank: the pass's own sentence, shown as the field's placeholder)",
    "T2I.style_text": "the Look's words, stamped by the server from style_id at submit (D85) — the author picks the style",
    "T2I.look": "D295 (2g) — what of the look went in, stamped with its words; the author changes the look, or leaves parts of it out (style_without)",
    "ImageToSet.model_id": "one model reads a picture's depth (MoGe-2): the fit's form shows its tile from /capabilities.set; nothing to pick",
    "CountPeople.model_id": "D295 — one model finds things by words (SAM 3); nothing to pick",
    "FrameSides.model_id": "D282 — one cut-out model of a whole object (BiRefNet); nothing to pick",
    "FrameSides.seeds": "D282 — a cut-out draws nothing: the queue's batch seam",
    "ImageToSet.pano": "D279 — a panorama's depth settings: its own form on the place (/capabilities.params.pano_depth), kept on its version",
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
    **{f"Keypoints.{f}": "K1e — the rig's pictures were read with the measured settings (RG1 / E62: the inset, the matte); D230 retired those "
       "pictures and the body fit's model and person box are its run form's (D232)" for f in ("inset", "matte")},
    "Keypoints.crop": "E83 (D228) — the part read closer is the bench's own box round the hand's points (Read the hands closer ▶), not a setting",
    **{f"TrainLora.{f}": "LoRA training was taken out (D157); its recipe is removed with its leftovers in RS8 (proto02 Q21)"
       for f in ("model_id", "steps", "rank", "resolution", "lr", "seed", "trigger", "name", "setting", "seeds")},
}


def p(label: str | None = None, *, step: float | None = None, unit: str | None = None, more: bool = False, keyable: bool = False,
      choices: dict[Any, tuple[str, str | None] | tuple[str, str | None, dict[str, Any]]] | None = None, placeholder: str | None = None, kind: str | None = None,
      none_as: float | None = None, scale: float | None = None, same_as: str | None = None) -> dict[str, Any]:
    """A field's declaration beyond its type: `Field(default, ge=…, description=help, json_schema_extra=p("label", step=…))`.
    `choices` maps a value to its label, its hint and, third, the defaults picking it sets (a pass's strength), in the order a form shows
    them; `more` puts it behind the form's *more* (rule 11: forms stay clean); `kind` names a
    form kind the type does not (a `str` preset whose choices are the model's: "choice"); `none_as` is the number a form shows for None
    (0: read from the picture); `scale` the factor between the stored value and the one shown (metres stored, centimetres shown: 100) —
    `step` and `unit` are the shown value's. `same_as` ("pass.strength") takes what is not given here from another declaration — a recipe
    field that mirrors a settings record's (K1f) says it once."""
    out: dict[str, Any] = {"label": label} if label else {}
    if same_as:
        out["same_as"] = same_as
    for k, v in (("step", step), ("unit", unit), ("placeholder", placeholder), ("kind", kind), ("none_as", none_as), ("scale", scale)):
        if v is not None:
            out[k] = v
    if more:
        out["more"] = True
    if keyable:
        out["keyable"] = True
    if choices:
        out["choices"] = [{"value": k, "label": c[0], "hint": c[1], **({"sets": c[2]} if len(c) > 2 else {})} for k, c in choices.items()]
    return {"loom": out}


class Choice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: int | float | str | bool
    label: str
    hint: str | None = None
    sets: dict[str, Any] | None = None           # picking it sets these defaults (K1d: a pass's own strength)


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
    none_as: float | None = None                 # the number a form shows for None
    scale: float | None = None                   # shown = stored × scale; min and max are the stored value's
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


def settings_models() -> dict[str, tuple[type[BaseModel], tuple[str, ...] | None]]:
    """K1c: the settings records run forms keep on what they make — a name → its model and, for a request body, the fields that are
    settings (the rest are the request's own)."""
    from .finals import MatteSettings, PerformSettings, PlateRun
    from .recipes import RenderSettings
    from .routes.finals import PassBody, RunBody
    from .body import FigureMotion
    from .config import EditCalc
    from .shell_rig import SHELL_WEIGHTS, ShellRig
    from .story import AnimTestSettings, FitSettings, GuideSettings, SetRun
    from .surface_paint import SurfacePaint
    from .look_redo import LookRedo
    from .redo import CastFind, CastRedo
    from .panorama import PanoStand
    from .stages import FromKeyframes
    from .recipes import Clay, CountHow, PanoDepth, PanoRun, ReadHow
    from .story import SkeletonSettings
    return {"perform": (PerformSettings, None), "layer_run": (RunBody, ("seed",)), "plate_run": (PlateRun, None), "matte": (MatteSettings, None),
            "set_run": (SetRun, None), "anim_test": (AnimTestSettings, None), "pass": (PassBody, None), "render_settings": (RenderSettings, None),
            "body_fit": (FitSettings, None),                           # D232: the body fit's run form
            "guide": (GuideSettings, None), "shell_rig": (ShellRig, SHELL_WEIGHTS),   # D234: the guide's and the shell weights' racks
            "surface_paint": (SurfacePaint, None),                    # PW2c (D273): a block's faces painted from words
            "cast_redo": (CastRedo, None), "cast_find": (CastFind, None),   # D295 (2e): somebody painted again; their outline looked for
            "look_redo": (LookRedo, None),                            # D295 (2g): keyframes made again in their look
            "clay": (Clay, ("shows", "way", "sentence", "say_pictures", "strength", "hold", "hold_until", "ground", "behind")), "count": (CountHow, None),   # D295 (2f): the clay behind a picture; its people counted
            "shot_clay": (FromKeyframes, ("line_up", "ease", "others", "walls")),   # D304 (4d): the clay of a shot out of its keyframes'
            "skeleton": (SkeletonSettings, None),                     # S3 (D317): the joints read from a 3D model
            "read": (ReadHow, None),                                  # D300 (3b): the people of a picture read as bodies
            "pano": (PanoRun, None), "pano_depth": (PanoDepth, None), "pano_stand": (PanoStand, None),   # D279: a place all round
            "figure_motion": (FigureMotion, None),                    # D236: the figure in scenes
            "edit_calc": (EditCalc, None)}                            # D237: Edit's retouch calculation


def _model_of(name: str) -> tuple[type[BaseModel], tuple[str, ...] | None]:
    kinds = recipe_models()
    if name in kinds:
        return kinds[name], None
    if name.startswith("node."):                                       # K3a: a node kind's settings (loom2.nodegraph)
        from .nodegraph.kinds import KINDS
        return KINDS[name[5:]].props, None
    return settings_models()[name]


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
    if key == "model_id" or key.endswith("_model_id"):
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
    model, only = _model_of(kind)
    out: list[Param] = []
    for key, f in model.model_fields.items():
        if key == "kind" or (only is not None and key not in only):
            continue
        ann, _ = _unwrap(f.annotation)
        extra = ((f.json_schema_extra or {}) if isinstance(f.json_schema_extra, dict) else {}).get("loom", {})
        lo, hi = _bounds(f.metadata)
        default = None if f.is_required() else f.get_default(call_default_factory=True)
        if key == "seeds" and isinstance(default, list):
            default = default[0] if default else 0
        options = None
        if typing.get_origin(ann) is not Literal and extra.get("kind") == "choice" and extra.get("choices"):    # K1e: a text field's fixed choices
            options = [Choice(value=c["value"], label=c["label"], hint=c.get("hint"), sets=c.get("sets")) for c in extra["choices"]]
        if typing.get_origin(ann) is Literal:
            hints = {c["value"]: c for c in extra.get("choices", [])}
            values = list(typing.get_args(ann))
            values = [v for v in hints if v in values] + [v for v in values if v not in hints]          # the declared order first
            options = [Choice(value=v, label=hints.get(v, {}).get("label") or str(v), hint=hints.get(v, {}).get("hint"), sets=hints.get(v, {}).get("sets"))
                       for v in values]
        lent_kind: str | None = None
        if extra.get("same_as"):                                                            # K1f: what is not given here, from the declaration it mirrors
            other, okey = extra["same_as"].rsplit(".", 1)
            src = next(x for x in (out if other == kind else _declare(other)) if x.key == okey)   # the same kind: a field declared above it
            extra = {"label": src.label, "step": src.step, "unit": src.unit, "none_as": src.none_as, "scale": src.scale, "placeholder": src.placeholder,
                     **{k: v for k, v in extra.items() if v is not None}}
            if options is None and src.options and src.kind == "choice":                # K3a: a text field that is a choice where it is declared
                options, lent_kind = [o.model_copy() for o in src.options], "choice"
            elif options is not None and src.options:
                have = {o.value: o for o in options}
                options = [Choice(value=o.value, label=o.label, hint=o.hint, sets=o.sets) for o in src.options if o.value in have] +                     [o for o in options if o.value not in {x.value for x in src.options}]          # the mirrored order, then the recipe's own extra values
            description = f.description or src.help
        else:
            description = f.description
        recipe = kind in recipe_models()                                                    # K1d: STRUCTURAL is the recipes' (a pass's scope is a setting)
        role = "structural" if recipe and key in STRUCTURAL else "allowed" if f"{model.__name__}.{key}" in ALLOW else "setting"
        out.append(Param(key=key, label=extra.get("label") or _label(key), help=description, kind=extra.get("kind") or lent_kind or _kind_of(key, ann), default=default,
                         options=options, min=lo, max=hi, step=extra.get("step"), unit=extra.get("unit"), placeholder=extra.get("placeholder"),
                         none_as=extra.get("none_as"), scale=extra.get("scale"),
                         more=bool(extra.get("more")), keyable=bool(extra.get("keyable")), role=role, reason=ALLOW.get(f"{model.__name__}.{key}"),
                         declared=role == "setting" and bool(extra.get("label")) and bool(description)))
    return tuple(out)


def declare(kind: str) -> list[Param]:
    """The parameters of a recipe kind or a settings record (SETTINGS), in its order. KeyError for a name that is neither."""
    return [x.model_copy(deep=True) for x in _declare(kind)]


def model_name(kind: str) -> str:
    return _model_of(kind)[0].__name__


def all_params() -> dict[str, list[dict[str, Any]]]:
    """Every recipe kind's and settings record's parameters, as `/capabilities.params` serves them (the settings and the allowed; the
    structural are the server's)."""
    return {k: [x.model_dump(exclude_none=True) for x in _declare(k) if x.role != "structural"] for k in [*recipe_models(), *settings_models()]}
