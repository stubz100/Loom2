"""Contract checks between loom2's graph builders and the pinned ComfyUI's `/object_info` (06 §3b, §9).

- `check_graph(object_info, graph)` → list of problems: unknown node class, missing required input, enum value
  not offered, link to a node id that does not exist, link output index out of range.
- `resolve_names(object_info, graph)` → rewrites file-name inputs to the exact enum string the engine lists
  (ComfyUI shows mounted sub-folders with the OS separator, so `t5xxl.safetensors` may be `t5\\t5xxl.safetensors`),
  matching by basename. Returns the substitutions made.

The same functions run offline against the captured fixture (unit tests) and online against the live engine
(rig tests), so a ComfyUI version bump fails in CI, not at the user's first click.
"""
from __future__ import annotations

from pathlib import PurePath
from typing import Any

NAME_INPUTS = {"unet_name", "clip_name", "clip_name1", "clip_name2", "clip_name3", "vae_name", "lora_name", "image",
               "ckpt_name", "control_net_name", "model_name", "upscale_model_name", "style_model_name", "clip_vision_name", "video",
               "bg_removal_name", "audio_encoder_name"}                     # review K87: BiRefNet's and S2V's weights checked too


def _spec_lists(node_info: dict) -> tuple[dict, dict]:
    inp = node_info.get("input", {})
    return inp.get("required", {}) or {}, inp.get("optional", {}) or {}


def _enum(spec: Any) -> list | None:
    """The option list of an enum input: the legacy `[[...options], {...}]` form or the V3 node form `["COMBO", {"options": [...]}]`."""
    if not spec:
        return None
    if isinstance(spec[0], list):
        return spec[0]
    if spec[0] == "COMBO" and len(spec) > 1 and isinstance(spec[1], dict) and isinstance(spec[1].get("options"), list):
        return spec[1]["options"]
    if spec[0] == "COMFY_DYNAMICCOMBO_V3" and len(spec) > 1 and isinstance(spec[1], dict) and isinstance(spec[1].get("options"), list):
        return [o.get("key") for o in spec[1]["options"] if isinstance(o, dict)]       # P18: a V3 dynamic combo — its keys; sub-inputs are `<name>.<key>`
    return None


def _dynamic_sub_spec(req: dict, opt: dict, inputs: dict, key: str) -> Any:
    """The spec of a V3 dynamic combo's sub-input (`sign_mode.qef`): found under the option the node currently selects, or None."""
    if "." not in key:
        return None
    prefix, sub = key.split(".", 1)
    pspec = req.get(prefix) or opt.get(prefix)
    if pspec and pspec[0] == "COMFY_AUTOGROW_V3" and len(pspec) > 1:             # KY7: a growing list (`ref_images.ref_image_0`): each item as the template says
        t = pspec[1].get("template") or {}
        n = sub.removeprefix(t.get("prefix") or "")
        one = next(iter(((t.get("input") or {}).get("required") or {}).values()), None)
        if t.get("names"):                                                     # D305: or each by a name of its own (`images.image_1`)
            return one if sub in t["names"] else None
        return one if sub.startswith(t.get("prefix") or "") and n.isdigit() and int(n) < int(t.get("max") or 0) else None
    if not pspec or pspec[0] != "COMFY_DYNAMICCOMBO_V3" or len(pspec) < 2 or not isinstance(pspec[1], dict):
        return None
    chosen = inputs.get(prefix)
    for o in pspec[1].get("options", []) or []:
        if isinstance(o, dict) and o.get("key") == chosen:
            ins = o.get("inputs", {}) or {}
            r, op = ins.get("required", {}) or {}, ins.get("optional", {}) or {}
            if "." in sub:                                                     # D300: a dynamic combo inside another (`format.mesh_style.bone_vis`)
                return _dynamic_sub_spec(r, op, {k.split(".", 1)[1]: v for k, v in inputs.items() if k.startswith(prefix + ".")}, sub)
            return r.get(sub) or op.get(sub)
    return None


def _may_be_empty(spec: Any) -> bool:
    """D305: a growing list the node takes with nothing in it (TextEncodeQwenImage21's pictures: words alone are enough)."""
    return bool(spec) and spec[0] == "COMFY_AUTOGROW_V3" and len(spec) > 1 and (spec[1].get("template") or {}).get("min") == 0


def _types_meet(want: str, have: str) -> bool:
    """An output feeds an input when their types agree; either side may be a comma-joined union (Save3DAdvanced takes FILE_3D_GLB,FILE_3D_GLTF,…)."""
    if "*" in (want, have):
        return True
    w, h = {t.strip() for t in want.split(",")}, {t.strip() for t in have.split(",")}
    return bool(w & h)


def _is_link(v: Any) -> bool:
    return isinstance(v, list) and len(v) == 2 and isinstance(v[0], str) and isinstance(v[1], int)


def resolve_names(object_info: dict, graph: dict) -> list[str]:
    notes: list[str] = []
    for nid, node in graph.items():
        info = object_info.get(node.get("class_type", ""))
        if not info:
            continue
        req, opt = _spec_lists(info)
        for key, val in list(node.get("inputs", {}).items()):
            if key not in NAME_INPUTS or not isinstance(val, str):
                continue
            spec = req.get(key) or opt.get(key)
            options = _enum(spec)
            if options is None:
                continue
            if val in options:
                continue
            base = PurePath(val).name
            matches = [o for o in options if isinstance(o, str) and PurePath(o).name == base]
            if len(matches) == 1:
                node["inputs"][key] = matches[0]
                notes.append(f"{nid}.{key}: {val!r} → {matches[0]!r}")
    return notes


def check_graph(object_info: dict, graph: dict) -> list[str]:
    problems: list[str] = []
    for nid, node in graph.items():
        cls = node.get("class_type")
        info = object_info.get(cls or "")
        if info is None:
            problems.append(f"{nid}: unknown node class {cls!r}")
            continue
        req, opt = _spec_lists(info)
        inputs = node.get("inputs", {})
        for key, spec in req.items():
            if key not in inputs and not _may_be_empty(spec):
                problems.append(f"{nid} ({cls}): required '{key}' missing")
        for key, val in inputs.items():
            spec = req.get(key) or opt.get(key) or _dynamic_sub_spec(req, opt, inputs, key)
            if spec is None:
                if key not in ("hidden",):
                    problems.append(f"{nid} ({cls}): input '{key}' not accepted")
                continue
            if _is_link(val):
                src_id, out_idx = val
                src = graph.get(src_id)
                if src is None:
                    problems.append(f"{nid} ({cls}): '{key}' links to missing node {src_id!r}")
                    continue
                src_info = object_info.get(src.get("class_type", ""))
                outs = (src_info or {}).get("output", [])
                if src_info and out_idx >= len(outs):
                    problems.append(f"{nid} ({cls}): '{key}' links to output {out_idx} of {src['class_type']} which has {len(outs)}")
                elif src_info:
                    want, have = spec[0], outs[out_idx]                           # C9: the output's type must be the input's
                    if isinstance(want, str) and isinstance(have, str) and not _types_meet(want, have):
                        problems.append(f"{nid} ({cls}): '{key}' takes {want}, but {src['class_type']} output {out_idx} is {have}")
                continue
            kind = spec[0]
            options = _enum(spec)
            if options is not None:
                if val not in options:
                    shown = ", ".join(repr(k) for k in options[:6]) + (" …" if len(options) > 6 else "")
                    problems.append(f"{nid} ({cls}): '{key}'={val!r} not in enum [{shown}]")
            elif kind == "INT" and not (isinstance(val, int) and not isinstance(val, bool)):
                problems.append(f"{nid} ({cls}): '{key}' expects INT, got {type(val).__name__}")
            elif kind == "FLOAT" and not isinstance(val, (int, float)):
                problems.append(f"{nid} ({cls}): '{key}' expects FLOAT, got {type(val).__name__}")
            elif kind == "STRING" and not isinstance(val, str):
                problems.append(f"{nid} ({cls}): '{key}' expects STRING, got {type(val).__name__}")
            elif kind == "BOOLEAN" and not isinstance(val, bool):
                problems.append(f"{nid} ({cls}): '{key}' expects BOOLEAN, got {type(val).__name__}")
    return problems


def node_signature(object_info: dict, cls: str) -> str:
    info = object_info.get(cls)
    if not info:
        return f"{cls}: <unknown>"
    req, opt = _spec_lists(info)

    def fmt(spec: list) -> str:
        kind = spec[0]
        if isinstance(kind, list):
            return f"enum[{len(kind)}]"
        d = (spec[1] or {}).get("default") if len(spec) > 1 and isinstance(spec[1], dict) else None
        return f"{kind}" + (f"={d!r}" if d is not None else "")

    r = ", ".join(f"{k}:{fmt(v)}" for k, v in req.items())
    o = ", ".join(f"{k}:{fmt(v)}" for k, v in opt.items())
    return f"{cls}  REQ[{r}]  OPT[{o}] -> {info.get('output')}"
