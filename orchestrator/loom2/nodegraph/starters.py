"""K3d (D210, proto03 13): a shot version's draft from a starter — *One pass* (the scene's passes → Redraw → Clip from depth on the scene's
depth sequence) or *From a still* (the version's still → Picture to clip); K5d: *From a sketch* (the scene's sketch pass → Redraw, which
reads it as a sketch (D212) → Picture to clip) — filled from what the version already holds, in this order:

1. what it ran (its recipe's recorded runs — RC0 keeps each job's resolved recipe and its outputs): the nodes' settings are the latest run's
   (K3a: a node rebuilt from a run makes that run's recipe), every run's outputs are kept as the node's takes — the latest run's as made from
   the node as built, the earlier ones as stale —, and the take the version uses (its still, its clip) is held, so the draft gives what the
   version shows;
2. else what the scene rendered for its camera (the stage's passes entry: the still's passes and the depth sequence);
3. else the version's kept forms (`ShotVersion.settings`: the Still's, the stage clip's, Image to video's).

An input nothing provides is left unwired: the draft says so (the plan's problems) until the author wires it. G7: nothing here is named after
a task beyond the two starters the product had."""
from __future__ import annotations

import re
from typing import Any, Literal

from .compile import fingerprints
from .kinds import KINDS, PICTURE_TO_CLIP_EXCLUDED, Ctx, OTHER_PASSES, rel
from .model import Graph, Node, Ref, Take, Value

Starter = Literal["empty", "one_pass", "from_still", "layered", "from_sketch", "from_keys", "from_keys_depth", "from_references", "speaking"]   # D263: speaking; KY7: from_references
STARTER_OF_METHOD: dict[str | None, Starter] = {"one_pass": "one_pass", "start_still": "from_still"}


def performed(f: Any) -> list[Any]:
    """K3e: a final's figures performed (their reference and pose sequence kept, their frames made)."""
    return [x for x in (f.layers if f else []) if x.kind == "figure" and x.status == "done" and x.reference_asset_id and x.guide_asset_id and x.batches]


def ready_figures(f: Any) -> list[Any]:
    """D267: a final's figures ready for an *Animate figure* node — their placed reference and pose video made (performed or not)."""
    return [x for x in (f.layers if f else []) if x.kind == "figure" and x.reference_asset_id and x.guide_asset_id]


def layered_final(ws: Any, shot_id: str | None, v: Any) -> Any:
    """D267: the version's newest final (performed or not) — what Draft's Layered starter builds from and makes the rest of."""
    if not shot_id:
        return None
    from ..finals import FinalStore
    fs = [f for f in FinalStore(ws).list() if f.shot_id == shot_id and (f.shot_version or v.id) == v.id]
    return max(fs, key=lambda f: f.updated_at) if fs else None


def final_of(ws: Any, shot_id: str | None, v: Any) -> Any:
    """K3e: the version's Layered final — the latest made for this shot and version (a final from before D125 names no version: the
    current one's) with a figure performed."""
    if not shot_id:
        return None
    from ..finals import FinalStore
    fs = [f for f in FinalStore(ws).list() if f.shot_id == shot_id and (f.shot_version or v.id) == v.id and performed(f)]
    return max(fs, key=lambda f: f.updated_at) if fs else None


def starter_for(method: str | None, v: Any = None, final: Any = None) -> Starter | None:
    """The starter a version's method maps to; a Layered version (or one with no method) is Layered when it has a final with a figure
    performed (K3e), else what it ran says — its stills and its guided clips One pass, its clips from a picture From a still. Speaking
    stays experimental. None — none yet."""
    if method in STARTER_OF_METHOD:
        return STARTER_OF_METHOD[method]
    if method in (None, "layered") and final is not None and performed(final):
        return "layered"
    if v is None or method == "speaking":
        return None
    clips = _runs(v, "clip", "i2v")
    if _runs(v, "frame", "stage_shot") or any(r.settings.get("guide") for r in clips):
        return "one_pass"
    return "from_still" if clips else None


PASS_ORDER = [f"{x}_pass" for x in ("clay", *OTHER_PASSES)]
PLACES: dict[str, list[float]] = {"sketch_pass": [0.0, 0.0], "still": [260.0, 0.0], "depth_sequence": [260.0, 180.0], "clip_start": [260.0, 260.0], "still_start": [260.0, 340.0],
                                  "clip": [520.0, 0.0], "clip_from_still": [520.0, 200.0]}


def _runs(v: Any, step: str, kind: str) -> list[Any]:
    s = v.recipe.step(step) if v.recipe else None
    return [r for r in (s.runs if s else []) if r.kind == kind and r.settings]


def _picture(ctx: Ctx, aid: str) -> Value | None:
    try:
        return KINDS["picture_asset"].make(ctx, KINDS["picture_asset"].props.model_validate({"asset_id": aid}), {}, ctx.root)[0]["out"]
    except Exception:  # noqa: BLE001 — an asset gone from the Bin is no take
        return None


def _clip(ctx: Ctx, cid: str, src: Value | None) -> Value | None:
    from ..clips import ClipStore
    from ..workspace import Workspace
    store = ClipStore(Workspace(ctx.root))
    c = store.get(cid)
    if c is None:
        return None
    meta = {**{k: v for k, v in (src.meta if src else {}).items() if k in ("final_id", "stage_id", "camera_id")}, "rate": c.fps, "size": [c.w, c.h], "seed": c.seed}
    return Value(type="clip", clip_id=cid, asset_id=c.asset_id, paths=[rel(ctx, store.frame_path(cid, i)) for i in range(c.frames)], meta=meta)


def _takes(runs: list[Any], make: Any) -> list[tuple[Take, str, bool]]:
    """Every run's outputs as takes (the fingerprint set later): (take, output id, from the latest run)."""
    out: list[tuple[Take, str, bool]] = []
    for i, r in enumerate(runs):
        for oid in r.outputs:
            val = make(oid)
            if val is not None:
                seed = (r.settings.get("seeds") or [None])[0]
                out.append((Take(fingerprint=f"run:{r.job_id or i}", outputs={"out": val}, at=r.at, seconds=r.seconds,
                                 job_ids=[r.job_id] if r.job_id else [], seed=seed if isinstance(seed, int) else None), oid, i == len(runs) - 1))
    return out


def _props(kind: str, values: dict[str, Any]) -> dict[str, Any]:
    """Only the settings the kind has, and none equal to its default (a default is not written — K3c)."""
    model = KINDS[kind].props
    fields = model.model_fields
    out: dict[str, Any] = {}
    for k, v in values.items():
        name = next((n for n, f in fields.items() if n == k or f.alias == k), None)
        if name is None or v is None:
            continue
        f = fields[name]
        if not f.is_required() and f.get_default(call_default_factory=True) == v:
            continue
        out[f.alias or name] = v
    return out                                                                   # a value the node refuses is the plan's problem to name


def _stage_entry(ws: Any, v: Any) -> dict[str, Any] | None:
    if ws is None or not (v.stage_id and v.camera_id):
        return None
    from ..stages import StageStore
    st = StageStore(ws).get(v.stage_id)
    return next((p for p in (st.passes if st else []) if p.get("camera_id") == v.camera_id), None)


def _layered(ws: Any, ctx: Ctx, final: Any, words: dict[str, str] | None = None) -> tuple[list[Node], dict[str, list[tuple[Take, str, bool]]]]:
    """K3e: a Layered final as nodes — its plate's frames, and each figure performed: its placed reference and pose sequence into Animate
    figure (the settings its batches ran with), the final's stitched frames kept as the take (made from the node as built). K3e-2: composed
    as the assembly composes it — the plate shaded by the shadows' ratio (left as it is where the actors are), each figure matted (its matte
    the take), laid over on its silhouette (the matte inside it grown 36 px, softened, its feet on its figure's) far to near."""
    from ..finals import FinalStore, MatteSettings, PerformSettings
    from ..recipes import matte_mode
    store = FinalStore(ws)
    nodes: list[Node] = []
    takes: dict[str, list[tuple[Take, str, bool]]] = {}
    sp = lambda nid, layer, name, label, at: Node(id=nid, kind="scene_pass", label=label, props={"final_id": final.id, "layer": layer, "pass": name}, at=at)   # noqa: E731
    plate = next((x for x in final.layers if x.id == "plate" and x.status == "done"), None)
    shadows = next((x for x in final.layers if x.kind == "shadows" and x.passes.get("clay")), None)
    if plate is not None:
        nodes.append(sp("plate", "plate", "beauty", "the plate", [520.0, -480.0]))
        if plate.passes.get("depth"):
            nodes.append(sp("plate_depth", "plate", "depth", "the plate's depth", [520.0, -400.0]))
        if plate.passes.get("clay") and shadows is not None:
            nodes.append(sp("plate_clay", "plate", "clay", "the bare set's clay", [520.0, -320.0]))
            nodes.append(sp("shadow", shadows.id, "clay", "the lit clay", [520.0, -240.0]))
    job = getattr(ctx.backend, "job_record", None)
    w, h = final.size["w"], final.size["h"]
    ids = figure_node_ids(ready_figures(final))                                 # D267: performed or only prepared — a node not made yet performs it
    for i, lay in enumerate(ready_figures(final)):
        first = job(lay.batches[0]["job_id"]) if job and lay.batches else None
        r0 = (first or {}).get("recipe") or {}
        if not r0.get("prompt_text") and words and words.get(lay.id):            # D267: not performed yet — the run's words for it
            r0 = {**r0, "prompt_text": words[lay.id]}
        s = lay.perform or PerformSettings()
        y = 220.0 * i
        nid = ids[lay.id]
        nodes.append(Node(id=f"{nid}_ref", kind="picture_asset", label=f"{lay.name}'s reference", props={"asset_id": lay.reference_asset_id}, at=[0.0, y]))
        nodes.append(Node(id=f"{nid}_pose", kind="sequence_asset", label=f"{lay.name}'s pose", props={"asset_id": lay.guide_asset_id}, at=[0.0, y + 90]))
        nodes.append(Node(id=nid, kind="animate_figure", label=lay.name, at=[260.0, y], inputs={"reference": Ref(node=f"{nid}_ref"), "guide": Ref(node=f"{nid}_pose")},
                          props=_props("animate_figure", {"prompt": r0.get("prompt_text") or "", "preset": s.preset, "pose_strength": s.pose_strength, "seed": lay.seed,
                                                          "window": lay.window or None, "frame_size": [w, h] if lay.window else None,
                                                          "start": getattr(lay, "start", 0) or None})))   # JF3 (J9, D216): a late entrant's start; its guide is a video
        out = sorted(store.frames_dir(final.id, lay.id).glob("*.png")) if lay.status == "done" and lay.batches else []   # D267: a take only once performed
        win = sorted(store.pass_dir(final.id, lay.id, "window/frames").glob("*.png")) if lay.window else out
        if out:
            meta = {"final_id": final.id, "stage_id": final.stage_id, "camera_id": final.camera_id, "layer": lay.id, "rate": final.rate,
                    "seed": (first or {}).get("seed"), "clips": [b.get("clip_id") for b in lay.batches]}
            gw, gh = (r0.get("width") or w, r0.get("height") or h)
            t = Take(fingerprint="", at=final.updated_at, job_ids=[b["job_id"] for b in lay.batches if b.get("job_id")], seed=(first or {}).get("seed"),
                     outputs={"out": Value(type="frames", paths=[rel(ctx, x) for x in out], meta={**meta, "size": [w, h]}),
                              "window": Value(type="frames", paths=[rel(ctx, x) for x in win], meta={**meta, "size": [gw, gh],
                                              **({"window_boxes": lay.window, "frame_size": [w, h]} if lay.window else {})})})
            takes[nid] = [(t, "performance", True)]
    _compose(store, ctx, final, nodes, takes, MatteSettings, matte_mode, ids)
    return nodes, takes


_FIXED_IDS = frozenset({"plate", "plate_depth", "plate_clay", "shadow", "shaded"})


def figure_node_ids(layers: list[Any]) -> dict[str, str]:
    """JF3 (review J7): each performed layer's id as a node id. `Node.id` is `[A-Za-z0-9_]{1,40}` but a Scatter instance's layer is
    `obj_x~3`: the other characters become `_`, the id is cut so the longest suffix (`_silhouette`) still fits, and two that come out
    alike are told apart. The layer itself is named in the node's take (`meta.layer`), never by the node id."""
    out: dict[str, str] = {}
    taken = set(_FIXED_IDS)
    for lay in layers:
        base = re.sub(r"[^A-Za-z0-9_]", "_", lay.id)[:28] or "figure"
        nid, k = base, 2
        while nid in taken:
            nid = f"{base[:25]}_{k}"
            k += 1
        taken.add(nid)
        out[lay.id] = nid
    return out


def _compose(store: Any, ctx: Ctx, final: Any, nodes: list[Node], takes: dict[str, list[tuple[Take, str, bool]]], MatteSettings: Any, matte_mode: Any,
             ids: dict[str, str]) -> None:
    """K3e-2: the figures matted and laid over the shaded plate, far to near (each one's median depth on its silhouette at the first frame).
    `ids`: each figure's node id (figure_node_ids) — the layer's own id stays in the scene pass's props, where it names the layer."""
    have = {n.id for n in nodes}
    if not {"plate", "plate_depth"} <= have:
        return
    figs = [lay for lay in ready_figures(final) if ids.get(lay.id) in have and lay.passes.get("depth")]
    sil: dict[str, str] = {}
    for i, lay in enumerate(figs):
        y = 220.0 * i
        nid = ids[lay.id]
        nodes.append(Node(id=f"{nid}_depth", kind="scene_pass", label=f"{lay.name}'s depth", props={"final_id": final.id, "layer": lay.id, "pass": "depth"}, at=[520.0, y + 110]))
        nodes.append(Node(id=f"{nid}_silhouette", kind="depth_difference", label=f"{lay.name}'s silhouette", at=[780.0, y + 60],
                          inputs={"depth": Ref(node=f"{nid}_depth"), "bare": Ref(node="plate_depth")}))
        sil[lay.id] = f"{nid}_silhouette"
        ms = lay.matte or MatteSettings()
        nodes.append(Node(id=f"{nid}_matte", kind="matte_performance", label=f"{lay.name}'s matte", at=[520.0, y],
                          props=_props("matte_performance", {"mode": matte_mode(ctx.variant), "text": ms.text, "threshold": ms.threshold}),
                          inputs={"figure": Ref(node=nid, out="window")}))
        got = sorted(store.matte_dir(final.id, lay.id).glob("*.png"))
        if len(got) == final.frames:                                    # the matte the assembly read: the take
            m = [j for b in lay.job_ids for j in [b] if j not in {x.get("job_id") for x in lay.batches}][-1:]
            takes[f"{nid}_matte"] = [(Take(fingerprint="", at=final.updated_at, job_ids=m, outputs={"out": Value(
                type="mask", paths=[rel(ctx, x) for x in got], meta={"final_id": final.id, "layer": lay.id, "size": [final.size["w"], final.size["h"]]})}), "matte", True)]
    if not figs:
        return
    base = "plate"
    if "shadow" in have:
        actors = sil[figs[0].id]
        for k, lay in enumerate(figs[1:], 1):                            # every actor's silhouette, one mask
            nodes.append(Node(id=f"actors_{k}", kind="mask_union", label="the actors", at=[1040.0, -480.0 + 80 * k], inputs={"a": Ref(node=actors), "b": Ref(node=sil[lay.id])}))
            actors = f"actors_{k}"
        nodes.append(Node(id="shaded", kind="shade", label="the plate in its shadows", at=[780.0, -360.0],
                          inputs={"picture": Ref(node="plate"), "lit": Ref(node="shadow"), "unlit": Ref(node="plate_clay"), "actors": Ref(node=actors)}))
        base = "shaded"
    for k, lay in enumerate(sorted(figs, key=lambda x: _nearness(store, final, x.id))):   # far to near: the depth pass is brighter nearer
        fid = ids[lay.id]
        nid = f"{fid}_over"
        nodes.append(Node(id=nid, kind="over", label="the shot" if k == len(figs) - 1 else f"with {lay.name}", at=[1300.0, 220.0 * k],
                          props={"grow": 36, "soft": 1.2, "edge": 3, "contact": True},
                          inputs={"bg": Ref(node=base), "fg": Ref(node=fid), "matte": Ref(node=f"{fid}_matte"), "region": Ref(node=sil[lay.id])}))
        base = nid


def _nearness(store: Any, final: Any, lid: str) -> float:
    """A figure's median depth on its silhouette at the first frame (0 when nothing shows)."""
    import numpy as np
    from ..final_assembly import DEPTH_EPS, gray
    a = sorted(store.pass_dir(final.id, lid, "depth").glob("*.png"))
    b = sorted(store.pass_dir(final.id, "plate", "depth").glob("*.png"))
    if not a or not b:
        return 0.0
    dep = gray(a[0])
    m = np.abs(dep - gray(b[0])) > DEPTH_EPS
    return float(np.median(dep[m])) if m.any() else 0.0


def output_of(nodes: list[Node]) -> str | None:
    """K4b: the starter's result — the composed shot (Layered's last Over), else the clip, else the last figure or picture made."""
    by = {n.id: n for n in nodes}
    overs = [n.id for n in nodes if n.kind == "over"]
    if overs:
        return overs[-1]
    if "clip" in by:
        return "clip"
    made = [n.id for n in nodes if n.kind in ("animate_figure", "redraw", "picture_to_clip", "clip_from_depth")]
    return made[-1] if made else None


def build(ws: Any, ctx: Ctx, v: Any, starter: Starter, words: str = "", final: Any = None, figure_words: dict[str, str] | None = None) -> list[Node]:
    """The starter's nodes for version `v`, filled as the module says; takes carry their fingerprints and the version's own take is held.
    D267: Layered builds from the version's final with its plate made and its figures prepared (`figure_words`: an unperformed figure's)."""
    if starter == "empty":
        return []
    if starter == "layered":
        if final is None:
            raise ValueError("no final shot's layers for this version yet — make them (the Layered tile: the scene's layers)")
        if not any(x.id == "plate" and x.status == "done" for x in final.layers):
            raise ValueError("the final's plate is not made yet — make it (the Layered tile: the plate)")
        if not ready_figures(final) and any(x.kind == "figure" for x in final.layers):
            raise ValueError("no figure of the final is prepared yet — bind each to a character with an animation reference")
        nodes, takes = _layered(ws, ctx, final, figure_words)
        return _fingerprinted(ctx, nodes, takes, {})
    nodes: list[Node] = []
    takes: dict[str, list[tuple[Take, str, bool]]] = {}
    held: dict[str, str] = {}                                                    # node → the output id it holds
    entry = _stage_entry(ws, v)
    settings = v.settings
    clip_runs = _runs(v, "clip", "i2v")

    def outs(nid: str) -> set[str]:
        return {oid for _, oid, _ in takes.get(nid, [])}

    def held_at(run: dict[str, Any] | None, clip: str, props: dict[str, Any]) -> dict[str, Ref]:
        """K3f: the pictures a run held at frames (its `beats`) as `key:<frame>` inputs, each a picture node of its own; their strength the
        clip's `key_strength` (one for all — the product sends one)."""
        ins: dict[str, Ref] = {}
        for b in (run or {}).get("beats") or []:
            nid = f"{clip}_at_{int(b['frame'])}"
            if not any(n.id == nid for n in nodes):
                nodes.append(Node(id=nid, kind="picture_asset", label=f"held at frame {int(b['frame'])}", props={"asset_id": b["asset_id"]}))
            ins[f"key:{int(b['frame'])}"] = Ref(node=nid)
            props["key_strength"] = b.get("strength", 1.0)
        return ins

    def start_node(aid: str, own: str) -> str:
        """The node a clip starts from: the still's take it was made from (held — one take per node), else a picture of its own."""
        if aid in outs("still") and held.get("still") in (None, aid):
            held["still"] = aid
            return "still"
        if not any(n.id == own for n in nodes):
            nodes.append(Node(id=own, kind="picture_asset", label="the picture it starts from", props={"asset_id": aid}))
        return own

    if starter == "speaking":                                                    # D263 (proto04_UI UQ5): Process's Speaking as nodes
        if not v.frame_asset_id:
            raise ValueError("the shot has no still to speak — make one (Clay › Still) or give it one from the Bin")
        nodes.append(Node(id="still", kind="picture_asset", label="the still", props={"asset_id": v.frame_asset_id}, at=[0.0, 0.0]))
        nodes.append(Node(id="clip", kind="speaking", label="the shot speaking", props={"line": 1}, inputs={"start": Ref(node="still")}, at=[260.0, 0.0]))
        return _fingerprinted(ctx, nodes, takes, held)
    if starter == "from_references":                                             # KY7 (D278): the shot's words; its pictures are the author's to pick
        nodes.append(Node(id="clip", kind="clip_from_references", label="the clip from pictures", props=_props("clip_from_references", {"prompt_text": words}), at=[0.0, 0.0]))
        return _fingerprinted(ctx, nodes, takes, held)
    if starter in ("from_keys", "from_keys_depth"):                              # KY3 (D246, D241): a clip made from the shot's keys
        nodes.extend(_from_keys(ws, ctx, v, settings, words, entry, depth=starter == "from_keys_depth"))
        return _fingerprinted(ctx, nodes, takes, held)
    if starter == "from_sketch":                                                 # K5d (proto03 15): the strokes read as a picture, then a clip
        aid = ((entry or {}).get("assets") or {}).get("sketch")
        if not aid:
            raise ValueError("the scene has no sketch pass for this camera — draw on the scene in Clay (Draw) and render its passes")
        nodes.append(Node(id="sketch_pass", kind="picture_asset", label="the sketch pass", props={"asset_id": aid}))
        s = settings.still if settings and settings.still else None
        red = {"prompt": (s.prompt_text if s else "") or words, "refs": [r.model_dump() for r in s.refs] if s else [], "te_id": s.te_id if s else None}
        nodes.append(Node(id="still", kind="redraw", label="the still", props=_props("redraw", red), inputs={"picture": Ref(node="sketch_pass")}))
        nodes.append(Node(id="clip", kind="picture_to_clip", label="the clip", props=_props("picture_to_clip", _kept_i2v(settings, red["prompt"])),
                          inputs={"start": Ref(node="still")}))
    elif starter == "one_pass":
        frame_runs = _runs(v, "frame", "stage_shot")
        last = frame_runs[-1].settings if frame_runs else None
        passes = dict(last.get("passes") or {}) if last else dict((entry or {}).get("assets") or {})
        for name in ("clay", *OTHER_PASSES):
            if isinstance(passes.get(name), str) and passes[name].startswith("ast_"):
                nodes.append(Node(id=f"{name}_pass", kind="picture_asset", label=f"the {name} pass", props={"asset_id": passes[name]}))
        if last:
            clay_meta = (_picture(ctx, passes["clay"]) or Value(type="picture")).meta if isinstance(passes.get("clay"), str) else {}
            named = {} if clay_meta.get("stage_id") else {"stage_id": last.get("stage_id"), "camera_id": last.get("camera_id")}   # K3f: a pass from elsewhere — the run named the scene
            red = {**named, "prompt": last.get("prompt_text") or "", "refs": last.get("refs") or [], "mentions": last.get("mentions") or [], "width": last.get("width"),
                   "height": last.get("height"), "model_id": last.get("model_id"), "te_id": last.get("te_id"), "people": "none" if last.get("empty") else "clay",
                   "seed": ((last.get("seeds") or [0])[0] or 0) if len(last.get("seeds") or []) == 1 else 0}
        else:
            s = settings.still if settings and settings.still else None
            red = {"prompt": (s.prompt_text if s else "") or words, "refs": [r.model_dump() for r in s.refs] if s else [], "model_id": s.model_id if s else None,
                   "te_id": s.te_id if s else None}
        ins = {("picture" if n.id == "clay_pass" else n.id.removesuffix("_pass")): Ref(node=n.id) for n in nodes}
        nodes.append(Node(id="still", kind="redraw", label="the still", props=_props("redraw", red), inputs=ins))
        takes["still"] = _takes(frame_runs, lambda aid: _picture(ctx, aid))
        guided = [r for r in clip_runs if r.settings.get("guide")]
        g = guided[-1].settings if guided else None
        guide_aid = (g["guide"].get("asset_id") if g else None) or (((entry or {}).get("guides") or {}).get("depth") or {}).get("asset_id")
        if guide_aid:
            nodes.append(Node(id="depth_sequence", kind="sequence_asset", label="the depth sequence", props={"asset_id": guide_aid}))
        if g:
            cl = {"prompt": g.get("prompt_text") or "", "model_id": g.get("model_id"), "frames": g.get("frames"), "fps": g.get("fps"), "width": g.get("width"),
                  "height": g.get("height"), "preset": g.get("preset"), "strength": (g.get("guide") or {}).get("strength"), "seed": (g.get("seeds") or [0])[0] or 0}
        else:
            c = settings.clip if settings and settings.clip else None
            cl = {"prompt": red.get("prompt", ""), "preset": c.preset if c else None, "strength": min(1.0, c.strength) if c else None, "seed": c.seed if c else 0}
        cin = {"start": Ref(node="still")} | ({"guide": Ref(node="depth_sequence")} if guide_aid else {})
        if g and g.get("start_asset"):                                          # the clip starts on the still it was made from
            cin["start"] = Ref(node=start_node(g["start_asset"], "clip_start"))
        elif v.frame_asset_id and v.frame_asset_id in outs("still"):
            held["still"] = v.frame_asset_id
        cin.update(held_at(g, "clip", cl))                                       # K3f: the stills it held at frames (D184's beats)
        nodes.append(Node(id="clip", kind="clip_from_depth", label="the clip", props=_props("clip_from_depth", cl), inputs=cin))
        takes["clip"] = _takes(guided, lambda cid: _clip(ctx, cid, None))
        plain = [r for r in clip_runs if not r.settings.get("guide")]
        if plain:                                                                # clips made from a picture too: a From a still branch beside it
            last_p = plain[-1].settings
            pin = {"start": Ref(node=start_node(last_p["start_asset"], "still_start"))} if last_p.get("start_asset") else {}
            pp = {k: x for k, x in last_p.items() if k not in PICTURE_TO_CLIP_EXCLUDED}
            pin.update(held_at(last_p, "clip_from_still", pp))
            nodes.append(Node(id="clip_from_still", kind="picture_to_clip", label="the clip from a still", props=_props("picture_to_clip", pp), inputs=pin))
            takes["clip_from_still"] = _takes(plain, lambda cid: _clip(ctx, cid, None))
    else:                                                                        # from a still
        plain = [r for r in clip_runs if not r.settings.get("guide")]
        last = plain[-1].settings if plain else None
        start = (last or {}).get("start_asset") or v.frame_asset_id
        if start:
            nodes.append(Node(id="still", kind="picture_asset", label="the still", props={"asset_id": start}))
        ptc = {k: x for k, x in last.items() if k not in PICTURE_TO_CLIP_EXCLUDED} if last else _kept_i2v(settings, words)
        cin2 = ({"start": Ref(node="still")} if start else {}) | (held_at(last, "clip", ptc) if last else {})
        nodes.append(Node(id="clip", kind="picture_to_clip", label="the clip", props=_props("picture_to_clip", ptc), inputs=cin2))
        takes["clip"] = _takes(plain, lambda cid: _clip(ctx, cid, None))
    for nid in ("clip", "clip_from_still"):
        if v.clip_id and v.clip_id in outs(nid):
            held[nid] = v.clip_id                                                # the version's clip: what the draft gives
    for n in nodes:                                                              # the editor's places: inputs on the left, the clips on the right
        n.at = PLACES.get(n.id) or ([0.0, 70.0 * PASS_ORDER.index(n.id)] if n.id in PASS_ORDER else None)
    return _fingerprinted(ctx, nodes, takes, held)


def keys_in_range(ws: Any, v: Any) -> tuple[list[Any], int, int]:
    """KY3: the version's shot keys inside its range (the scene's frames it covers), in frame order, and that range."""
    r0, r1 = (v.range or {}).get("start"), (v.range or {}).get("end")
    if r0 is None or r1 is None:
        from ..stages import StageStore
        st = StageStore(ws).get(v.stage_id) if ws is not None and v.stage_id else None
        r0 = st.range.start if st and r0 is None else (r0 or 0)
        r1 = st.range.end if st and r1 is None else (r1 if r1 is not None else 0)
    return [k for k in sorted(v.keys, key=lambda k: k.frame) if r0 <= k.frame <= r1], int(r0), int(r1)


def key_picture(k: Any) -> str | None:
    """KY2: what a key gives a clip — its picture in use, else its sketch (a key drawn from a sketch, KQ5), else its clay pass."""
    return k.picture or (k.passes.get("sketch") if k.source == "sketch" else None) or k.passes.get("clay")


def holding_pictures(variant: str) -> list[Any]:
    """The video models of this build that hold pictures at their frames, the default first; one behind a licence to confirm last (D278)."""
    from ..models import registry
    return sorted((s for s in registry.video_specs() if s.recipes.i2v and s.recipes.beats and registry.offered(s, variant)),
                  key=lambda s: (bool(registry.unconfirmed(s, None)), s.order))


def _from_keys(ws: Any, ctx: Ctx, v: Any, settings: Any, words: str, entry: dict[str, Any] | None, depth: bool) -> list[Node]:
    """KY3 (D246, D241): *From keys* — the shot's keys (D250: one live *Shot keys* node, read as they are when the graph runs) into the clip:
    the first key its start (it must sit on the range's first frame: the clip's frame 0), each later one held at its frame counted from the
    range's start. Without the clay's depth: *Picture to clip* on a model that holds pictures at frames (LTX-2.3's beats; LTX-2.5 or H3 picked on the node);
    with it (D241: a switch of LTX-2.3's form): *Clip from depth* on the scene's depth sequence. The words of each gap stay the author's to
    write on the node (D245)."""
    from ..models import registry
    keys, r0, r1 = keys_in_range(ws, v)
    if not keys:
        raise ValueError("the shot has no keys in its range — take them in Clay (Shot key, on the timeline)")
    if keys[0].frame != r0:
        raise ValueError(f"the first key is at frame {keys[0].frame}, the shot starts at {r0} — take a key on the shot's first frame (the clip starts on it)")
    for k in keys:
        if not key_picture(k):
            raise ValueError(f"the key at frame {k.frame} has no picture and no clay pass — take it again")
    # D250 (KY4a): one live node reads the shot's keys as they are — a key drawn, edited, moved, added or removed makes the clip stale
    out: list[Node] = [Node(id="keys", kind="shot_keys", label="the shot's keys", at=[0.0, 0.0])]
    ins: dict[str, Ref] = {"keys": Ref(node="keys")}
    n = r1 - r0 + 1
    from ..stages import StageStore
    st = StageStore(ws).get(v.stage_id) if ws is not None and v.stage_id else None
    fps = int((st.size or {}).get("fps") or 24) if st else 24
    kept = _kept_i2v(settings, words)
    if depth:
        guide = (((entry or {}).get("guides") or {}).get("depth") or {}).get("asset_id")
        if not guide:
            raise ValueError("the scene has no depth sequence for this camera — render it in Clay (Process › the depth) first")
        out.append(Node(id="depth_sequence", kind="scene_sequence", label="the scene's depth", props={}, at=[260.0, 0.0]))   # D250 (KY4c): read live
        props = {"prompt": kept.get("prompt_text") or words, "seed": 0}
        out.append(Node(id="clip", kind="clip_from_depth", label="the clip from the keys", props=_props("clip_from_depth", props),
                        inputs={**ins, "guide": Ref(node="depth_sequence")}, at=[520.0, 0.0]))
        return out
    # by their order, a model behind a licence confirmation last (D278: H3 is picked on the node, never the default)
    held = holding_pictures(ctx.variant)
    if not held:
        raise ValueError("no video model in this build holds pictures at frames")
    model = kept.get("model_id") if any(s.id == kept.get("model_id") for s in held) else held[0].id
    props = {**{k: x for k, x in kept.items() if k not in PICTURE_TO_CLIP_EXCLUDED}, "model_id": model, "frames": min(257, n), "fps": fps}
    out.append(Node(id="clip", kind="picture_to_clip", label="the clip from the keys", props=_props("picture_to_clip", props), inputs=ins, at=[520.0, 0.0]))
    return out


def _kept_i2v(settings: Any, words: str) -> dict[str, Any]:
    """Picture to clip's settings from the version's kept Image to video form (its words, else `words`)."""
    i = settings.i2v if settings and settings.i2v else None
    return {"prompt_text": (i.prompt if i else "") or words, **({"negative": i.negative} if i and i.use_negative and i.negative else {}),
            **({k: getattr(i, k) for k in ("model_id", "preset", "steps", "cfg", "shift", "split", "cfg_low", "lora_high", "lora_low", "width", "height", "frames", "fps")
                if getattr(i, k) not in (None, "")} if i else {}),
            **({"camera": i.camera.model_dump()} if i and i.camera else {}), **({"loras": [x.model_dump() for x in i.loras]} if i and i.loras else {})}


def _fingerprinted(ctx: Ctx, nodes: list[Node], takes: dict[str, list[tuple[Take, str, bool]]], held: dict[str, str]) -> list[Node]:
    """The takes placed, held, and the latest run's fingerprinted as made from the node as built (K3a's parity)."""
    by = {n.id: n for n in nodes}
    for nid, ts in takes.items():
        by[nid].takes = [t for t, _, _ in ts]
        if nid in held:
            idx = next((i for i, (_, oid, _) in enumerate(ts) if oid == held[nid]), None)
            by[nid].picked = idx
    g = Graph.model_construct(schema_version=1, id="grf_starter", name="starter", nodes=nodes, revision=0)
    for nid in [n.id for n in nodes]:                                            # in order: a held take upstream changes what is below it
        if nid not in takes:
            continue
        n, keep = by[nid], by[nid].picked
        n.picked = None                                                          # the node as built — its hold aside
        fp = fingerprints(g, ctx).get(nid)
        n.picked = keep
        for (t, _, latest) in takes[nid]:
            if latest and fp:
                t.fingerprint = fp
    return nodes
