"""K3d (D210, proto03 13): a shot version's draft from a starter — *One pass* (the scene's passes → Redraw → Clip from depth on the scene's
depth sequence) or *From a still* (the version's still → Picture to clip) — filled from what the version already holds, in this order:

1. what it ran (its recipe's recorded runs — RC0 keeps each job's resolved recipe and its outputs): the nodes' settings are the latest run's
   (K3a: a node rebuilt from a run makes that run's recipe), every run's outputs are kept as the node's takes — the latest run's as made from
   the node as built, the earlier ones as stale —, and the take the version uses (its still, its clip) is held, so the draft gives what the
   version shows;
2. else what the scene rendered for its camera (the stage's passes entry: the still's passes and the depth sequence);
3. else the version's kept forms (`ShotVersion.settings`: the Still's, the stage clip's, Image to video's).

An input nothing provides is left unwired: the draft says so (the plan's problems) until the author wires it. G7: nothing here is named after
a task beyond the two starters the product had."""
from __future__ import annotations

from typing import Any, Literal

from .compile import fingerprints
from .kinds import KINDS, PICTURE_TO_CLIP_EXCLUDED, Ctx, OTHER_PASSES, rel
from .model import Graph, Node, Ref, Take, Value

Starter = Literal["empty", "one_pass", "from_still", "layered"]
STARTER_OF_METHOD: dict[str | None, Starter] = {"one_pass": "one_pass", "start_still": "from_still"}


def performed(f: Any) -> list[Any]:
    """K3e: a final's figures performed (their reference and pose sequence kept, their frames made)."""
    return [x for x in (f.layers if f else []) if x.kind == "figure" and x.status == "done" and x.reference_asset_id and x.guide_asset_id and x.batches]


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
PLACES: dict[str, list[float]] = {"still": [260.0, 0.0], "depth_sequence": [260.0, 180.0], "clip_start": [260.0, 260.0], "still_start": [260.0, 340.0],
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
    if not (v.stage_id and v.camera_id):
        return None
    from ..stages import StageStore
    st = StageStore(ws).get(v.stage_id)
    return next((p for p in (st.passes if st else []) if p.get("camera_id") == v.camera_id), None)


def _layered(ws: Any, ctx: Ctx, final: Any) -> tuple[list[Node], dict[str, list[tuple[Take, str, bool]]]]:
    """K3e: a Layered final as nodes — its plate's frames, and each figure performed: its placed reference and pose sequence into Animate
    figure (the settings its batches ran with), the final's stitched frames kept as the take (made from the node as built)."""
    from ..finals import FinalStore, PerformSettings
    store = FinalStore(ws)
    nodes: list[Node] = []
    takes: dict[str, list[tuple[Take, str, bool]]] = {}
    plate = next((x for x in final.layers if x.id == "plate" and x.status == "done"), None)
    if plate is not None:
        nodes.append(Node(id="plate", kind="scene_pass", label="the plate", props={"final_id": final.id, "layer": "plate", "pass": "beauty"}, at=[520.0, -160.0]))
    job = getattr(ctx.backend, "job_record", None)
    w, h = final.size["w"], final.size["h"]
    for i, lay in enumerate(performed(final)):
        first = job(lay.batches[0]["job_id"]) if job else None
        r0 = (first or {}).get("recipe") or {}
        s = lay.perform or PerformSettings()
        y = 220.0 * i
        nodes.append(Node(id=f"{lay.id}_ref", kind="picture_asset", label=f"{lay.name}'s reference", props={"asset_id": lay.reference_asset_id}, at=[0.0, y]))
        nodes.append(Node(id=f"{lay.id}_pose", kind="sequence_asset", label=f"{lay.name}'s pose", props={"asset_id": lay.guide_asset_id}, at=[0.0, y + 90]))
        nodes.append(Node(id=lay.id, kind="animate_figure", label=lay.name, at=[260.0, y], inputs={"reference": Ref(node=f"{lay.id}_ref"), "guide": Ref(node=f"{lay.id}_pose")},
                          props=_props("animate_figure", {"prompt": r0.get("prompt_text") or "", "preset": s.preset, "pose_strength": s.pose_strength, "seed": lay.seed,
                                                          "window": lay.window or None, "frame_size": [w, h] if lay.window else None})))
        out = sorted(store.frames_dir(final.id, lay.id).glob("*.png"))
        win = sorted(store.pass_dir(final.id, lay.id, "window/frames").glob("*.png")) if lay.window else out
        if out:
            meta = {"final_id": final.id, "stage_id": final.stage_id, "camera_id": final.camera_id, "layer": lay.id, "rate": final.rate,
                    "seed": (first or {}).get("seed"), "clips": [b.get("clip_id") for b in lay.batches]}
            gw, gh = (r0.get("width") or w, r0.get("height") or h)
            t = Take(fingerprint="", at=final.updated_at, job_ids=[b["job_id"] for b in lay.batches if b.get("job_id")], seed=(first or {}).get("seed"),
                     outputs={"out": Value(type="frames", paths=[rel(ctx, x) for x in out], meta={**meta, "size": [w, h]}),
                              "window": Value(type="frames", paths=[rel(ctx, x) for x in win], meta={**meta, "size": [gw, gh]})})
            takes[lay.id] = [(t, "performance", True)]
    return nodes, takes


def build(ws: Any, ctx: Ctx, v: Any, starter: Starter, words: str = "", final: Any = None) -> list[Node]:
    """The starter's nodes for version `v`, filled as the module says; takes carry their fingerprints and the version's own take is held."""
    if starter == "empty":
        return []
    if starter == "layered":
        if final is None:
            raise ValueError("no final with a figure performed for this version — perform it first")
        nodes, takes = _layered(ws, ctx, final)
        return _fingerprinted(ctx, nodes, takes, {})
    nodes: list[Node] = []
    takes: dict[str, list[tuple[Take, str, bool]]] = {}
    held: dict[str, str] = {}                                                    # node → the output id it holds
    entry = _stage_entry(ws, v)
    settings = v.settings
    clip_runs = _runs(v, "clip", "i2v")

    def outs(nid: str) -> set[str]:
        return {oid for _, oid, _ in takes.get(nid, [])}

    def start_node(aid: str, own: str) -> str:
        """The node a clip starts from: the still's take it was made from (held — one take per node), else a picture of its own."""
        if aid in outs("still") and held.get("still") in (None, aid):
            held["still"] = aid
            return "still"
        if not any(n.id == own for n in nodes):
            nodes.append(Node(id=own, kind="picture_asset", label="the picture it starts from", props={"asset_id": aid}))
        return own

    if starter == "one_pass":
        frame_runs = _runs(v, "frame", "stage_shot")
        last = frame_runs[-1].settings if frame_runs else None
        passes = dict(last.get("passes") or {}) if last else dict((entry or {}).get("assets") or {})
        for name in ("clay", *OTHER_PASSES):
            if isinstance(passes.get(name), str) and passes[name].startswith("ast_"):
                nodes.append(Node(id=f"{name}_pass", kind="picture_asset", label=f"the {name} pass", props={"asset_id": passes[name]}))
        if last:
            red = {"prompt": last.get("prompt_text") or "", "refs": last.get("refs") or [], "mentions": last.get("mentions") or [], "width": last.get("width"),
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
        nodes.append(Node(id="clip", kind="clip_from_depth", label="the clip", props=_props("clip_from_depth", cl), inputs=cin))
        takes["clip"] = _takes(guided, lambda cid: _clip(ctx, cid, None))
        plain = [r for r in clip_runs if not r.settings.get("guide")]
        if plain:                                                                # clips made from a picture too: a From a still branch beside it
            last_p = plain[-1].settings
            pin = {"start": Ref(node=start_node(last_p["start_asset"], "still_start"))} if last_p.get("start_asset") else {}
            nodes.append(Node(id="clip_from_still", kind="picture_to_clip", label="the clip from a still",
                              props=_props("picture_to_clip", {k: x for k, x in last_p.items() if k not in PICTURE_TO_CLIP_EXCLUDED}), inputs=pin))
            takes["clip_from_still"] = _takes(plain, lambda cid: _clip(ctx, cid, None))
    else:                                                                        # from a still
        plain = [r for r in clip_runs if not r.settings.get("guide")]
        last = plain[-1].settings if plain else None
        start = (last or {}).get("start_asset") or v.frame_asset_id
        if start:
            nodes.append(Node(id="still", kind="picture_asset", label="the still", props={"asset_id": start}))
        if last:
            ptc = {k: x for k, x in last.items() if k not in PICTURE_TO_CLIP_EXCLUDED}
        else:
            i = settings.i2v if settings and settings.i2v else None
            ptc = {"prompt_text": (i.prompt if i else "") or words, **({"negative": i.negative} if i and i.use_negative and i.negative else {}),
                   **({k: getattr(i, k) for k in ("model_id", "preset", "steps", "cfg", "shift", "split", "cfg_low", "lora_high", "lora_low", "width", "height", "frames", "fps")
                       if getattr(i, k) not in (None, "")} if i else {}),
                   **({"camera": i.camera.model_dump()} if i and i.camera else {}), **({"loras": [x.model_dump() for x in i.loras]} if i and i.loras else {})}
        nodes.append(Node(id="clip", kind="picture_to_clip", label="the clip", props=_props("picture_to_clip", ptc), inputs={"start": Ref(node="still")} if start else {}))
        takes["clip"] = _takes(plain, lambda cid: _clip(ctx, cid, None))
    for nid in ("clip", "clip_from_still"):
        if v.clip_id and v.clip_id in outs(nid):
            held[nid] = v.clip_id                                                # the version's clip: what the draft gives
    for n in nodes:                                                              # the editor's places: inputs on the left, the clips on the right
        n.at = PLACES.get(n.id) or ([0.0, 70.0 * PASS_ORDER.index(n.id)] if n.id in PASS_ORDER else None)
    return _fingerprinted(ctx, nodes, takes, held)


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
