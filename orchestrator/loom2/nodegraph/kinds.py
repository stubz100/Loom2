"""The node kinds K0 needs (proto03 03 §4): each is one capability, named for what it does to its input (G7). A GPU kind makes exactly one
recipe of today's kinds and runs it through the queue; its `recipe` is a pure function, so the parity with what the product queued can be
checked offline (07 §3). A CPU kind writes its frames into the take's own folder, so a take is never overwritten."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from contextvars import ContextVar
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Callable, ClassVar, Literal, Protocol

import numpy as np
from PIL import Image
from pydantic import BaseModel, ConfigDict, Field, PrivateAttr

from ..params import p as decl
from ..recipes import LoraRef

from .model import Node, Socket, Value


class Backend(Protocol):
    """Where a GPU node's job runs and where files become assets. K0's is the orchestrator's HTTP API (`engine/spikes/k0_graph.py`)."""
    def import_file(self, path: Path) -> dict[str, Any]: ...
    def run_job(self, recipe: dict[str, Any]) -> dict[str, Any]: ...   # the finished job record (+ `vram_peak_gb`); raises on a failure
    def asset_path(self, asset_id: str) -> Path: ...
    def asset_record(self, asset_id: str) -> dict[str, Any]: ...      # K3a: the Catalogue's record (kind, size, frames, fps, params)


@dataclass
class Ctx:
    root: Path                                   # the project folder
    backend: Backend | None = None               # None: nothing can run on the GPU (a plan, a CPU-only run)
    variant: str = "full"
    estimate: Callable[[dict[str, Any]], dict[str, Any]] | None = None   # K2c: a recipe's cost (the queue's estimate: seconds, vram_gb)


Outputs = dict[str, Value]
Info = dict[str, Any]                            # job_ids, seed, vram_peak_gb


@dataclass(frozen=True)
class NodeKind:
    name: str
    label: str
    inputs: dict[str, Socket]
    outputs: dict[str, Socket]
    props: type[BaseModel]
    gpu: bool = False
    optional: frozenset[str] = frozenset()
    keyed: Socket | None = None                  # inputs named `key:<frame>` of this type (a picture held at a frame)
    salt: Callable[[Ctx, Any], str] | None = None             # what the fingerprint must also see (a pass's files)
    make: Callable[..., tuple[Outputs, Info]] | None = None   # CPU: (ctx, props, inputs, here) → outputs
    prepare: Callable[..., dict[str, Any]] | None = None      # GPU: (ctx, props, inputs, here) → the assets the recipe names
    recipe: Callable[..., dict[str, Any]] | None = None       # GPU: (props, inputs, prepared, variant) → the recipe (pure)
    land: Callable[..., tuple[Outputs, Info]] | None = None   # GPU: (ctx, props, inputs, job, here) → outputs
    dry: Callable[..., Outputs] | None = None    # K2c: (ctx, props, inputs) → the outputs as they will be — no file made, no job queued
    placeholders: Callable[..., dict[str, Any]] = lambda p, i: {}   # K2c: GPU — the assets `prepare` would make, for an estimate
    told: Callable[..., dict[str, Any]] | None = None   # D278 (KY6): (props, recipe) → what the plan says of the run — `runs` and `notes`; raises what the model refuses
    says: Callable[..., dict[str, Any]] | None = None   # proto05 4c: as `told`, from (ctx, props, inputs): what only the project knows (a film's length)
    settle: Callable[..., tuple[Any, dict[str, Value]]] | None = None   # proto05 4b: (props, inputs) → both as the node runs them, once its inputs are known (a clip as long as its shot)
    perform: Callable[..., tuple[Outputs, Info]] | None = None   # K3e: GPU of several jobs — (ctx, props, inputs, here) → outputs; `recipe` then lists them
    offered: bool = True                         # FB6: in the editor's Add menu (a Frames bench node is placed by the bench's Write back, not by hand)


def rel(ctx: Ctx, p: Path) -> str:
    return Path(p).resolve().relative_to(ctx.root.resolve()).as_posix()


def files(ctx: Ctx, v: Value) -> list[Path]:
    return [ctx.root / p for p in v.paths]


def seq_len(v: Value) -> int:
    """A sequence's frames: its files, or — a sequence that is one asset (a video) — its frame count."""
    return len(v.paths) or int(v.meta.get("frames") or 0)


_FILE_HASH: dict[tuple[str, int, int], str] = {}                # K2c: a file's content hash, kept while its size and time stand


def _file_hash(p: Path) -> str:
    st = p.stat()
    key = (str(p), st.st_size, st.st_mtime_ns)
    if key not in _FILE_HASH:
        _FILE_HASH[key] = hashlib.sha256(p.read_bytes()).hexdigest()
    return _FILE_HASH[key]


def content_hash(paths: list[Path]) -> str:
    """The files' contents (a plan asks often: each file is read once while it stands, a copied project is not stale)."""
    h = hashlib.sha256()
    for p in paths:
        h.update(p.name.encode())
        h.update(_file_hash(p).encode())
    return h.hexdigest()


class _Props(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)
    _keys: dict[str, list[Any]] = PrivateAttr(default_factory=dict)      # K7d: the node's keys, set by the run (`with_keys`), read per frame (`at_frame`)
    # JF3: settings a kind gained after nodes of it were made — left out of the fingerprint while at their default (props_key), so a node
    # made before keeps its take instead of turning stale (and asking for its GPU jobs again)
    added_later: ClassVar[frozenset[str]] = frozenset()


# ---- K7d (proto03 17 §2.3): keys on a node's settings --------------------------------------------------------------------------------
# A setting is keyable where its kind can vary it over the frames — declared on the field (`decl(..., keyable=True)`, T8: the Inspector's
# key button is drawn from it). The compositing nodes make their frames one by one on the CPU, so they read their settings per frame; an AI
# node's settings become keyable when its model takes them per frame.

def keyable_props(kind: "NodeKind") -> list[str]:
    """The settings of a kind that take keys, in its order."""
    def loom(f: Any) -> dict[str, Any]:
        x = f.json_schema_extra if isinstance(f.json_schema_extra, dict) else {}
        return x.get("loom") or {}
    return [name for name, f in kind.props.model_fields.items() if loom(f).get("keyable")]


def value_at(keys: list[Any], frame: int) -> float | None:
    """A setting's value at a frame from its keys (Clay's `valueAt`): the first before them, the last after; between two, eased by the later
    key's ease — `hold` keeps the earlier value until the later key."""
    ks = sorted(keys, key=lambda k: k.frame)
    if not ks:
        return None
    if frame <= ks[0].frame:
        return ks[0].value
    if frame >= ks[-1].frame:
        return ks[-1].value
    for a, b in zip(ks, ks[1:]):
        if a.frame <= frame < b.frame:
            if b.ease == "hold":
                return a.value
            t = (frame - a.frame) / (b.frame - a.frame)
            if b.ease == "ease":
                t = t * t * (3 - 2 * t)
            return a.value + (b.value - a.value) * t
    return ks[-1].value


def with_keys(p: BaseModel, keys: dict[str, list[Any]]) -> BaseModel:
    """The settings carrying the node's keys (what `at_frame` reads)."""
    p._keys = {k: list(v) for k, v in keys.items() if v}                  # type: ignore[attr-defined]
    return p


def at_frame(p: BaseModel, i: int) -> BaseModel:
    """The settings at frame `i` of the sequence: each keyed one its keys' value there (a whole-number setting rounded)."""
    keys = getattr(p, "_keys", None)
    if not keys:
        return p
    upd = {}
    for name, ks in keys.items():
        v = value_at(ks, i)
        if v is not None:
            upd[name] = round(v) if type(p).model_fields[name].annotation in (int, "int") else float(v)
    return p.model_copy(update=upd)


# ---- Scene pass (CPU): a render the clay made — the lit beauty or one of its passes ---------------------------------------------------

class ScenePassProps(_Props):
    final_id: str = Field(description="The final whose passes are read (K0: the passes Clay rendered for a final).", json_schema_extra=decl("final"))
    layer: str = Field(description="The final's layer: the plate, a figure, a prop.", json_schema_extra=decl("layer"))
    name: Literal["beauty", "clay", "depth", "pose", "mask", "sketch"] = Field("beauty", alias="pass", description="Which render: the lit picture, the clay, the depth, the pose, the masks or the sketch (the plate's strokes, black on white — K5d).",
                                                                    json_schema_extra=decl("pass"))


def _pass_dir(ctx: Ctx, p: ScenePassProps) -> tuple[Any, list[Path]]:
    from ..finals import FinalStore
    from ..workspace import Workspace
    store = FinalStore(Workspace(ctx.root))
    f = store.get(p.final_id)
    if f is None:
        raise ValueError(f"no final {p.final_id}")
    d = store.frames_dir(f.id, p.layer) if p.name == "beauty" else store.pass_dir(f.id, p.layer, p.name)
    got = sorted(d.glob("*.png"))
    if len(got) != f.frames:
        raise ValueError(f"{p.final_id} › {p.layer} › {p.name}: {len(got)} frames, the final has {f.frames} — render it first")
    return f, got


def _scene_pass_salt(ctx: Ctx, p: ScenePassProps) -> str:
    return content_hash(_pass_dir(ctx, p)[1])


def _scene_pass(ctx: Ctx, p: ScenePassProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    f, got = _pass_dir(ctx, p)
    meta = {"final_id": f.id, "stage_id": f.stage_id, "camera_id": f.camera_id, "rate": f.rate, "size": [f.size["w"], f.size["h"]],
            "layer": p.layer, "pass": p.name}
    return {"out": Value(type="frames", paths=[rel(ctx, x) for x in got], meta=meta)}, {}


# ---- Frame (CPU): one frame of a sequence, as a picture -----------------------------------------------------------------------------

class FrameProps(_Props):
    index: int = Field(0, ge=0, description="Which frame of the sequence, counted from 0.", json_schema_extra=decl("frame", step=1))


def _frame(ctx: Ctx, p: FrameProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    v = inputs["frames"]
    if p.index >= len(v.paths):
        raise ValueError(f"frame {p.index} of a sequence of {len(v.paths)}")
    return {"out": Value(type="picture", paths=[v.paths[p.index]], meta={**v.meta, "frame": p.index})}, {}


# ---- Redraw (GPU, stage_shot): a clay picture of a scene drawn as a finished still ------------------------------------------------------

class RedrawProps(_Props):
    prompt: str = Field(json_schema_extra=decl(same_as="stage_shot.prompt_text"))
    people: Literal["clay", "none"] = Field("clay", description="Draw the people the clay shows, or none — the clay's figures are other layers.",
                                            json_schema_extra=decl("people", choices={"clay": ("as the clay shows", None), "none": ("none", "an empty place")}))
    refs: list[dict[str, Any]] = Field(default_factory=list, json_schema_extra=decl(same_as="stage_shot.refs"))
    mentions: list[dict[str, Any]] = Field(default_factory=list, description="The scene's figures bound to their characters, in screen order (D93).",
                                           json_schema_extra=decl("figures"))
    width: int | None = Field(None, json_schema_extra=decl(same_as="stage_shot.width"))       # None: 720 on the short side at the picture's aspect
    height: int | None = Field(None, json_schema_extra=decl(same_as="stage_shot.height"))
    seed: int = Field(0, json_schema_extra=decl(same_as="stage_shot.seeds"))                   # 0: a new seed each run (the take records it)
    model_id: str | None = Field(None, json_schema_extra=decl(same_as="stage_shot.model_id"))  # None: the clay method's measured default (D186)
    te_id: str | None = Field(None, json_schema_extra=decl(same_as="stage_shot.te_id"))
    stage_id: str | None = Field(None, description="The scene drawn, when the picture does not say (a picture from elsewhere its run named the scene for — K3f).",
                                 json_schema_extra=decl("scene", more=True))
    camera_id: str | None = Field(None, description="The camera of that scene, when the picture does not say.", json_schema_extra=decl("camera", more=True))


def still_size(w: int, h: int) -> tuple[int, int]:
    if w >= h:
        return max(64, round(720 * w / h / 16) * 16), 720
    return 720, max(64, round(720 * h / w / 16) * 16)


def _asset_of(ctx: Ctx, v: Value) -> str:
    if v.asset_id:
        return v.asset_id
    if ctx.backend is None:
        raise ValueError("no backend to make the picture an asset")
    return ctx.backend.import_file(files(ctx, v)[0])["id"]


OTHER_PASSES = ("depth", "normal", "mask", "pose")              # K3a: the scene's other passes a still may be told of (image 1 is the clay)


def _redraw_prepare(ctx: Ctx, p: RedrawProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    clay = _asset_of(ctx, inputs["picture"])
    return {"picture": clay, "passes": {"clay": clay, **{k: _asset_of(ctx, inputs[k]) for k in OTHER_PASSES if k in inputs}}}


def sketch_model(model_id: str | None, variant: str = "full") -> str:
    """K5d (D212): the model a sketch is read by — the clay method's measured one (Klein 9B; E81: the sticks kept in place and size, the fewest
    strokes left as lines). FLUX.2 dev drew the people larger and nearer (E81), so a pick of another model is refused by name."""
    from ..recipes import stage_spec
    spec = stage_spec("clay", variant)
    if spec is None:
        raise ValueError("no model in this build reads a sketch")
    if model_id and model_id != spec.id:
        raise ValueError(f"a sketch is read by {spec.short or spec.label} (D212, E81) — {model_id!r} is not offered for it")
    return spec.id


def sketch_recipe(p: RedrawProps, picture: str, w: int, h: int, variant: str = "full") -> dict[str, Any]:
    """K5d (D212): E81's Klein job — t2i, the sketch as image 1 (the first reference), the sketch lead then the words, the deck after it."""
    from ..engine.graphs import STAGE_SKETCH_LEAD
    if p.people != "clay" or p.mentions:                                        # T8: nothing set that the job would not run
        raise ValueError("a sketch is read as drawn — its people and figures are the clay's settings: clear them (D212)")
    words = p.prompt.strip()
    return {"kind": "t2i", "model_id": sketch_model(p.model_id, variant), "prompt_mode": "text", "prompt_text": f"{STAGE_SKETCH_LEAD} {words}" if words else STAGE_SKETCH_LEAD,
            "width": w, "height": h, "seeds": [p.seed], "refs": [{"asset_id": picture}, *p.refs], **({"te_id": p.te_id} if p.te_id else {})}


def redraw_recipe(p: RedrawProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    meta = inputs["picture"].meta
    st, cam = meta.get("stage_id") or p.stage_id, meta.get("camera_id") or p.camera_id
    if not (st and cam):
        raise ValueError("Redraw draws a picture of a scene — feed it a frame of a scene pass, or name the scene (G4)")
    if (p.stage_id and meta.get("stage_id") and p.stage_id != meta["stage_id"]) or (p.camera_id and meta.get("camera_id") and p.camera_id != meta["camera_id"]):
        raise ValueError("the picture is of another scene than the one named (G4)")
    w, h = (p.width, p.height) if p.width and p.height else still_size(*meta.get("size", [1280, 720]))
    if meta.get("pass") == "sketch":                                            # K5d: the picture says it is a sketch — read as E81 read it (D212)
        return sketch_recipe(p, prepared["picture"], w, h, variant)
    return {"kind": "stage_shot", "stage_id": st, "camera_id": cam, "passes": prepared.get("passes") or {"clay": prepared["picture"]},
            "method": "clay", "empty": p.people == "none", "prompt_text": p.prompt, "refs": list(p.refs), "mentions": list(p.mentions),
            "seeds": [p.seed], "width": w, "height": h, "model_id": p.model_id, "te_id": p.te_id}


def _redraw_land(ctx: Ctx, p: RedrawProps, inputs: dict[str, Value], job: dict[str, Any], here: Path) -> tuple[Outputs, Info]:
    aid = job["result"]["asset_ids"][0]
    path = ctx.backend.asset_path(aid) if ctx.backend else None
    meta = {**{k: v for k, v in inputs["picture"].meta.items() if k != "pass"}, "seed": job["seed"]}   # K5d: a still, no longer the pass it was drawn from
    return {"out": Value(type="picture", asset_id=aid, paths=[rel(ctx, path)] if path else [], meta=meta)}, {}


# ---- Clip from depth (GPU, i2v with a depth guide): a clip from a start picture along a depth sequence, pictures held at frames ---------

# S3b: the settings each family of models has, beside steps, size and seed
STRENGTHS = ("lora_high_strength", "lora_low_strength")
WAN_SETS = ("negative", "cfg", "shift", "split", "cfg_low", "lora_high", "lora_low", "lora_high_strength", "lora_low_strength")
ANIMATE_SETS = ("negative", "cfg", "shift", "turbo_strength", "start_fit")


class ClipFromDepthProps(_Props):
    prompt: str = Field(json_schema_extra=decl(same_as="i2v.prompt_text"))
    model_id: str | None = Field(None, description="The model that follows the sequence; blank: the first that follows one of its kind (depth: LTX-2.3; poses: Wan Fun Control).", json_schema_extra=decl("model"))
    frames: int | None = Field(None, description="The clip's length; blank: the guide's, on the model's 8k + 1 grid.", json_schema_extra=decl("frames", step=1))
    fps: int | None = Field(None, description="The clip's rate; blank: the guide's.", json_schema_extra=decl("fps", step=1))
    width: int | None = Field(None, description="The clip's width; blank: the model's height at the guide's aspect, on the guide's grid.", json_schema_extra=decl("width", unit="px", step=64))
    height: int | None = Field(None, description="The clip's height; blank: the model's.", json_schema_extra=decl("height", unit="px", step=64))
    preset: str = Field("draft", json_schema_extra=decl(same_as="i2v.preset"))
    strength: float = Field(1.0, ge=0.0, le=1.0, description="How hard the depth sequence holds the clip (1 as every guided clip; LTX only, the others take none).", json_schema_extra=decl("depth", step=0.05))
    key_strength: float = Field(1.0, ge=0.0, le=1.0, description="How hard a picture held at its frame holds the clip.", json_schema_extra=decl("held pictures", step=0.05))
    seed: int = Field(0, json_schema_extra=decl(same_as="i2v.seeds"))
    gap_words: list[str] = Field(default_factory=list, max_length=24, description="What happens between each picture and the next, one line a gap — joined in "
                                 "order after the clip's words (D245, as Picture to clip's).", json_schema_extra=decl("words for each gap"))
    hold: Literal["all", "first"] = Field("all", description="Which of the pictures it holds: each at its moment, or only the one it begins with and from there on the sequence alone.",
                                          json_schema_extra=decl("pictures held", choices={"all": ("each at its moment", None), "first": ("only the first", None)}))
    steps: int | None = Field(None, ge=1, le=60, json_schema_extra=decl(same_as="i2v.steps"))
    # S3b (D315, D269): what the models that follow a drawing can be told besides — each only what it has (`_its_settings`)
    negative: str | None = Field(None, json_schema_extra=decl(same_as="i2v.negative"))
    cfg: float | None = Field(None, ge=1.0, le=12.0, json_schema_extra=decl(same_as="i2v.cfg"))
    shift: float | None = Field(None, ge=0.5, le=12.0, json_schema_extra=decl(same_as="i2v.shift"))
    split: int | None = Field(None, ge=1, le=59, json_schema_extra=decl(same_as="i2v.split"))
    cfg_low: float | None = Field(None, ge=1.0, le=12.0, json_schema_extra=decl(same_as="i2v.cfg_low"))
    lora_high: bool | None = Field(None, json_schema_extra=decl(same_as="i2v.lora_high"))
    lora_low: bool | None = Field(None, json_schema_extra=decl(same_as="i2v.lora_low"))
    lora_high_strength: float | None = Field(None, ge=0.0, le=1.5, json_schema_extra=decl(same_as="i2v.lora_high_strength"))
    lora_low_strength: float | None = Field(None, ge=0.0, le=1.5, json_schema_extra=decl(same_as="i2v.lora_low_strength"))
    turbo_strength: float | None = Field(None, ge=0.0, le=1.5, json_schema_extra=decl(same_as="i2v.turbo_strength"))
    start_fit: Literal["border", "crop"] | None = Field(None, json_schema_extra=decl(same_as="i2v.start_fit"))
    loras: list[LoraRef] = Field([], json_schema_extra=decl(same_as="i2v.loras"))   # a plain default: `added_later` compares with it
    added_later: ClassVar[frozenset[str]] = frozenset({"gap_words", "hold", "steps", "loras", *WAN_SETS, *ANIMATE_SETS})      # KY3: a draft made before keeps its takes


def followed(guide: Value | None) -> str:
    """What of the clay a drawing shows: its depth, or everybody's poses."""
    return "pose" if guide is not None and str(guide.meta.get("pass") or "").startswith("pose") else "depth"


def guided_spec(model_id: str | None, variant: str, kind: str = "depth"):
    from ..engine.graphs import FOLLOWED
    from ..models import registry
    can = [s for s in registry.following_specs(kind) if registry.offered(s, variant)]
    specs = [s for s in can if s.id == model_id] if model_id else can
    if specs:
        return specs[0]
    named = registry.get(model_id) if model_id else None
    if named is not None and can:
        raise ValueError(f"{named.short or named.label} does not follow the clay's {FOLLOWED[kind]}: pick one that does ({', '.join(s.short or s.label for s in can)})")
    raise ValueError(f"no video model that follows the clay's {FOLLOWED[kind]}{f' named {model_id}' if model_id else ''} in this build")


def guided_size(w: int, h: int, height: int, mult: int) -> tuple[int, int]:
    """The model's short side on the guide's short side, on the guided clip's grid (as `finals.plate_path_size`)."""
    short = max(128, height - height % mult)
    if w >= h:
        return max(128, round(short * w / h / mult) * mult), short
    return short, max(128, round(short * h / w / mult) * mult)


def _clip_geometry(p: ClipFromDepthProps, guide: Value, variant: str) -> tuple[Any, int, int, int, int]:
    spec = guided_spec(p.model_id, variant, followed(guide))
    n = seq_len(guide)
    gw, gh = guide.meta.get("size") or [1024, 576]
    if p.width and p.height:
        w, h = p.width, p.height
    else:
        w, h = guided_size(gw, gh, (spec.geometry.size or [1024, 576])[1], spec.recipes.guide_size_mult or spec.geometry.size_mult)
    frames = p.frames or n + (-(n - spec.geometry.frame_base) % (spec.geometry.frame_step or 1))
    fps = p.fps or int(guide.meta.get("rate") or 16)
    return spec, w, h, frames, fps


def _keys(inputs: dict[str, Value]) -> list[tuple[int, Value]]:
    return sorted((int(k.split(":", 1)[1]), v) for k, v in inputs.items() if k.startswith("key:"))


KEYS_INPUTS = ("keys", "more_keys")                                 # D250 (KY4): the sources of held pictures a clip node takes
KEY_RANK = {"shot": 0, "board": 0, "sketch": 1}                                 # a shot key wins a frame two sources share


def held_keys(inputs: dict[str, Value]) -> tuple[dict[int, str], list[str]]:
    """D250: every picture held at a frame — the `keys` sources merged (a shot key wins a frame two share, said in the notes), then a
    picture wired to `key:<frame>` by hand over them. Frames counted from the clip's first; 0 is the start."""
    got: dict[int, tuple[int, str, str]] = {}
    notes: list[str] = []
    for name in KEYS_INPUTS:
        v = inputs.get(name)
        for e in (v.meta.get("keys") or []) if v is not None else []:
            f, aid, src = int(e["frame"]), str(e["asset_id"]), str(e.get("source") or "other")
            rank = KEY_RANK.get(src, 9)
            if f in got and got[f][2] != src:
                keep = got[f] if got[f][0] <= rank else (rank, aid, src)
                notes.append(f"frame {f}: the {keep[2]} key is held (a {src if keep[2] != src else got[f][2]} key shares the frame)")
                got[f] = keep
            elif f not in got or rank < got[f][0]:
                got[f] = (rank, aid, src)
    out = {f: aid for f, (_, aid, _) in got.items()}
    for f, v in _keys(inputs):
        out[f] = v.asset_id or out.get(f, "")
    return dict(sorted(out.items())), notes


def held_strengths(inputs: dict[str, Value], held: dict[int, str]) -> dict[int, float]:
    """D252: the strength each held key carries of its own (the merged winner's; a picture wired by hand has none)."""
    out: dict[int, float] = {}
    hand = {f for f, _ in _keys(inputs)}
    for name in KEYS_INPUTS:
        v = inputs.get(name)
        for e in (v.meta.get("keys") or []) if v is not None else []:
            f = int(e["frame"])
            if f not in hand and held.get(f) == str(e["asset_id"]) and e.get("strength") is not None and f not in out:
                out[f] = float(e["strength"])
    return out


def _start_of(ctx: Ctx | None, inputs: dict[str, Value], held: dict[int, str]) -> str:
    """The clip's first picture: the `start` input, else the key on frame 0."""
    if "start" in inputs:
        return _asset_of(ctx, inputs["start"]) if ctx is not None else (inputs["start"].asset_id or "")
    if 0 not in held:
        raise ValueError("the clip starts on its first frame: wire a start picture, or keys with one on the first frame")
    return held[0]


def _source_meta(inputs: dict[str, Value]) -> dict[str, Any]:
    """The scene a clip came from: its start's, else its keys'."""
    src = inputs.get("start") or next((inputs[n] for n in KEYS_INPUTS if n in inputs), None)
    return dict(src.meta) if src is not None else {}


class ShotKeysProps(_Props):
    """D250 (KY4a): no settings — the node reads the keys of the shot whose draft (or Post) this graph is."""


def _graph_shot(ctx: Ctx, here: Path | None) -> tuple[Any, Any]:
    from ..shot_lines import shot_of_graph
    from ..workspace import Workspace
    gid = _graph_of(ctx, here)
    found = shot_of_graph(Workspace(ctx.root), gid) if gid else None
    if found is None:
        raise ValueError("Shot keys reads a shot's keys: this graph is no shot's draft")
    return found


def _shot_keys_entries(ctx: Ctx, here: Path | None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """The shot's keys in its range — each at its frame counted from the range's start, its picture in use (else its sketch, else its clay)
    and what that picture is; and the meta a clip reads (the scene, the camera)."""
    from ..workspace import Workspace
    from .starters import key_picture, keys_in_range
    shot, v = _graph_shot(ctx, here)
    keys, r0, r1 = keys_in_range(Workspace(ctx.root), v)
    rows = []
    for k in keys:
        aid = key_picture(k)
        if not aid:
            continue
        what = next((p.kind for p in k.pictures if p.asset_id == k.picture), None) if k.picture else ("sketch" if k.source == "sketch" else "clay")
        rows.append({"frame": k.frame - r0, "asset_id": aid, "source": "shot", "picture": what, "key_id": k.id, "scene_frame": k.frame,
                     "strength": k.strength})                         # D252: its own, else the clip's key strength
    meta = {"stage_id": v.stage_id, "camera_id": v.camera_id, "shot_id": shot.id, "range": [r0, r1]}
    return rows, meta


def _shot_keys(ctx: Ctx, p: ShotKeysProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    rows, meta = _shot_keys_entries(ctx, here)
    if not rows:
        raise ValueError("the shot has no keys in its range — take them in Clay (Shot key, on the timeline)")
    clay = [r["scene_frame"] for r in rows if r["picture"] == "clay"]
    notes = [f"{len(rows)} key{'s' if len(rows) != 1 else ''}: " + ", ".join(f"{r['scene_frame']} ({r['picture']})" for r in rows)]
    if clay:
        notes.append(f"still clay at {', '.join(map(str, clay))} — drawn keys hold a picture closer to the shot (Draw the keys)")
    return {"out": Value(type="keys", meta={**meta, "keys": rows, "notes": notes})}, {}


class KeyframesProps(_Props):
    """proto05 4b (D304): no settings — the node reads the keyframes of the shot whose graph this is, each at its moment."""


def _keyframe_rows(ctx: Ctx, here: Path | None) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Each keyframe of the shot at its frame: its picture, the part of it the film shows, how strongly it is held; and the shot's length and rate."""
    from ..storyboard import BoardStore
    from ..workspace import Workspace
    try:
        shot, v = _graph_shot(ctx, here)
    except ValueError:
        shot = v = None
    if v is None or v.time is None:
        raise ValueError("Keyframes reads a shot made from keyframes: this graph belongs to none")
    board, rows = BoardStore(Workspace(ctx.root)), []
    for m in v.time.moments:
        try:
            k = board.keyframe(m.keyframe)
        except KeyError:
            raise ValueError(f"the keyframe at {m.frame / v.time.fps:.2f} s is gone") from None
        f = k.framing
        rows.append({"frame": m.frame, "keyframe": k.id, "picture": k.picture, "framing": [round(f.x, 5), round(f.y, 5), round(f.width, 5), f.bars], "strength": m.strength})
    return rows, {"shot_id": shot.id, "time": {"frames": v.time.frames, "fps": v.time.fps}}


FRAMING_WIDE = 1920                                 # a framing is cut at the picture's own pixels, up to this width; the engine brings it to the clip's size


def _framing_cut(rec: dict[str, Any], row: dict[str, Any], aspect: float) -> tuple[Any, tuple[int, int]] | None:
    """The framing and the size it is cut at; None: it is the whole picture, which is then given as it is."""
    from ..storyboard import Framing, framing_box
    x, y, width, bars = row["framing"]
    f, w, h = Framing(x=x, y=y, width=width, bars=bars), int(rec.get("w") or 0), int(rec.get("h") or 0)
    if not w or not h:
        raise ValueError(f"the size of the picture {row['picture']} is not known")
    l, t, r, b = framing_box(f, w, h, aspect)
    if abs(l) <= 1 and abs(t) <= 1 and abs(r - w) <= 1 and abs(b - h) <= 1:
        return None
    cw = max(256, min(FRAMING_WIDE, int((r - l) // 2 * 2)))
    return f, (cw, max(2, round(cw / aspect / 2) * 2))


class _Cuts:
    """What a keyframe's framing shows, as a picture of its own (the picture itself is never cut). A cut made once is used again:
    `graphs/<id>/framed.json`. `dry`: nothing is made, a stand-in is named."""

    def __init__(self, ctx: Ctx, here: Path, dry: bool) -> None:
        from ..fsio import read_json
        from ..storyboard import format_aspect
        from ..workspace import Workspace
        if ctx.backend is None:
            raise ValueError("a keyframe's picture is read through the project")
        self.ctx, self.here, self.dry, self.aspect = ctx, here, dry, format_aspect(Workspace(ctx.root))
        self.book = ctx.root / "graphs" / (_graph_of(ctx, here) or "none") / "framed.json"
        self.had: dict[str, str] = {} if dry or not self.book.is_file() else read_json(self.book)
        self.kept = dict(self.had)

    def of(self, r: dict[str, Any]) -> str:
        from ..storyboard import framed
        try:
            rec = self.ctx.backend.asset_record(r["picture"])
        except KeyError:
            raise ValueError(f"the picture of the keyframe at frame {r['frame']} is gone") from None
        cut = _framing_cut(rec, r, self.aspect)
        if cut is None:
            return r["picture"]
        if self.dry:
            return PLAN_ASSET
        f, size = cut
        key = json.dumps([r["picture"], r["framing"], size])
        aid = self.had.get(key) or ""
        try:
            gone = not aid or bool(self.ctx.backend.asset_record(aid).get("trashed_at"))
        except KeyError:
            gone = True
        if gone:
            self.here.mkdir(parents=True, exist_ok=True)
            file = self.here / f"keyframe_{r['frame']:05d}.png"
            with Image.open(self.ctx.backend.asset_path(r["picture"])) as im:
                framed(im, f, size).save(file)
            aid = self.kept[key] = self.ctx.backend.import_file(file)["id"]
        return aid

    def keep(self) -> None:
        from ..fsio import atomic_write_json
        if self.kept != self.had:
            atomic_write_json(self.book, self.kept)


def _keyframes(ctx: Ctx, p: KeyframesProps, inputs: dict[str, Value], here: Path, dry: bool = False) -> tuple[Outputs, Info]:
    """The pictures a clip holds: each keyframe's framing at its moment."""
    rows, meta = _keyframe_rows(ctx, here)
    cuts = _Cuts(ctx, here, dry)
    out = [{"frame": r["frame"], "asset_id": cuts.of(r), "source": "board", "picture": "keyframe", "keyframe": r["keyframe"], "strength": r["strength"]} for r in rows]
    cuts.keep()
    return {"out": Value(type="keys", meta={**meta, "keys": out, "notes": []})}, {}


def _keyframes_salt(ctx: Ctx, p: KeyframesProps) -> str:
    """The keyframes as they stand: another picture, framing, moment, strength, length or rate, and a clip was made before it."""
    try:
        rows, meta = _keyframe_rows(ctx, None)
    except (ValueError, OSError):
        return "keyframes:none"
    return "keyframes:" + hashlib.sha256(json.dumps([meta["time"], rows], sort_keys=True).encode("utf-8")).hexdigest()[:16]


class ShotTimeProps(_Props):
    """proto05 4c (D304): no settings — the length and the rate of the shot whose graph this is, for a clip that reads none of its keyframes."""


def _shot_time(ctx: Ctx, here: Path | None) -> tuple[Any, dict[str, Any]]:
    try:
        shot, v = _graph_shot(ctx, here)
    except ValueError:
        shot = v = None
    if v is None or v.time is None:
        raise ValueError("this reads a shot made from keyframes: this graph belongs to none")
    return v, {"shot_id": shot.id, "time": {"frames": v.time.frames, "fps": v.time.fps}}


def _shot_time_node(ctx: Ctx, p: ShotTimeProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    return {"out": Value(type="keys", meta={**_shot_time(ctx, here)[1], "keys": [], "notes": []})}, {}


def _shot_time_salt(ctx: Ctx, p: ShotTimeProps) -> str:
    try:
        t = _shot_time(ctx, None)[1]["time"]
    except (ValueError, OSError):
        return "shot_time:none"
    return f"shot_time:{t['frames']}@{t['fps']}"


class KeyframeProps(_Props):
    keyframe: str = Field("", description="Which keyframe of the board; blank: the shot's first.", json_schema_extra=decl("keyframe"))


def _one_keyframe(ctx: Ctx, p: KeyframeProps, here: Path | None) -> tuple[dict[str, Any], dict[str, Any]]:
    from ..storyboard import BoardStore
    from ..workspace import Workspace
    v, meta = _shot_time(ctx, here)
    kid = p.keyframe or v.time.moments[0].keyframe
    try:
        k = BoardStore(Workspace(ctx.root)).keyframe(kid)
    except KeyError:
        raise ValueError("this keyframe is gone: pick another one") from None
    f = k.framing
    return {"frame": next((m.frame for m in v.time.moments if m.keyframe == kid), 0), "keyframe": k.id, "picture": k.picture,
            "framing": [round(f.x, 5), round(f.y, 5), round(f.width, 5), f.bars]}, meta


def _keyframe(ctx: Ctx, p: KeyframeProps, inputs: dict[str, Value], here: Path, dry: bool = False) -> tuple[Outputs, Info]:
    """One keyframe, as it is framed, and the time of the shot it is used in."""
    row, meta = _one_keyframe(ctx, p, here)
    cuts = _Cuts(ctx, here, dry)
    aid = cuts.of(row)
    cuts.keep()
    return {"out": Value(type="picture", asset_id=aid, meta={**meta, "keyframe": row["keyframe"]})}, {}


def _keyframe_salt(ctx: Ctx, p: KeyframeProps) -> str:
    try:
        row, meta = _one_keyframe(ctx, p, None)
    except (ValueError, OSError):
        return "keyframe:none"
    return "keyframe:" + hashlib.sha256(json.dumps([meta["time"], row["picture"], row["framing"]], sort_keys=True).encode("utf-8")).hexdigest()[:16]


CLIP_MOST = 257                                     # the longest clip that may be asked for (I2V.frames)


def shot_length(time: dict[str, Any], spec: Any, asked: int | None = None) -> tuple[int, int]:
    """How many frames, and at which rate, a clip as long as a shot has on a model: made up to the model's next length, so nothing of the
    shot is left without a picture. The rate is the model's where that is fixed; what was asked for; the shot's, on a model that is told it
    (halved above 48); else the one the model was made for — a faster one there would only hurry what moves."""
    frames, fps, geo = int(time["frames"]), int(time["fps"]), spec.geometry
    own = fps if fps <= 48 else round(fps / 2)
    rate = geo.fps if geo.fps and geo.fps_fixed else asked or (own if geo.fps_told or not geo.fps else geo.fps)
    step, base = geo.frame_step or 1, geo.frame_base
    want = max(9, round(frames * rate / fps))
    most = geo.frames_most or base + (CLIP_MOST - base) // step * step
    if want > most:
        raise ValueError(f"the shot is {frames / fps:.1f} s long, and {spec.short or spec.label} makes up to {most / rate:.1f} s at once: shorten it, or make two shots of it")
    return base + -(-(want - base) // step) * step, int(rate)


def _time_in(inputs: dict[str, Value]) -> dict[str, Any] | None:
    """The length and the rate of the shot whose keyframes feed this clip."""
    return next((v.meta["time"] for n in ("start", *KEYS_INPUTS) if (v := inputs.get(n)) is not None and v.meta.get("time")), None)


def _as_the_shot(p: Any, inputs: dict[str, Value]) -> tuple[Any, dict[str, Value]]:
    """proto05 4b: a clip whose pictures bring a shot's time (Keyframes, Keyframe) is as long as that shot; the moments follow its rate.
    The node's own frames rest, and its fps too, unless it was set."""
    from ..models import registry
    time = _time_in(inputs)
    spec = registry.get(p.model_id) if p.model_id else next(iter(registry.following_specs(followed(inputs.get("guide")))), None)
    if time is None or spec is None:
        return p, inputs
    run, rate = shot_length(time, spec, p.fps if "fps" in p.model_fields_set else None)
    k = rate / int(time["fps"])

    def moved(v: Value) -> Value:
        if not v.meta.get("time"):
            return v
        return v.model_copy(update={"meta": {**v.meta, "keys": [{**e, "frame": min(run - 1, round(int(e["frame"]) * k))} for e in v.meta.get("keys") or []]}})
    return p.model_copy(update={"frames": run, "fps": rate}), {n: moved(v) if n in KEYS_INPUTS else v for n, v in inputs.items()}


def _along_the_shot(p: ClipFromDepthProps, inputs: dict[str, Value]) -> tuple[Any, dict[str, Value]]:
    """proto05 4e: as `_as_the_shot`; with only the first picture held, the later ones rest — on a model that holds no other, always."""
    from ..models import registry
    q, ins = _as_the_shot(p, inputs)
    spec = registry.get(p.model_id) if p.model_id else next(iter(registry.following_specs(followed(inputs.get("guide")))), None)
    if p.hold == "all" and (spec is None or spec.recipes.beats or _time_in(inputs) is None):
        return q, ins
    begins = "start" not in ins                                             # nothing else to begin with: the one on the first frame

    def first(v: Value) -> Value:
        return v.model_copy(update={"meta": {**v.meta, "keys": [e for e in v.meta.get("keys") or [] if begins and int(e["frame"]) == 0]}})
    return q, {n: first(v) if n in KEYS_INPUTS else v for n, v in ins.items() if not n.startswith("key:")}


class SketchKeysProps(_Props):
    """D250 (KY4b): the sketch layer whose keys it reads (its id in the shot's scene)."""
    layer: str = Field("", description="The sketch layer whose keys the clip holds — each key's drawing through the shot's camera, at its frame.",
                       json_schema_extra=decl("sketch layer"))


def _sketch_keys_entries(ctx: Ctx, p: SketchKeysProps, here: Path | None) -> tuple[list[dict[str, Any]], list[int], dict[str, Any]]:
    """The layer's keys in the shot's range — each at its frame counted from the range's start, its drawing as the page rendered it through
    the shot's camera — and the keys not drawn yet or redrawn since (their strokes changed)."""
    from ..stages import StageStore, sketch_strokes
    from ..workspace import Workspace
    from .starters import keys_in_range
    if not p.layer:
        raise ValueError("pick the sketch layer this node reads")
    shot, v = _graph_shot(ctx, here)
    ws = Workspace(ctx.root)
    st = StageStore(ws).get(v.stage_id) if v.stage_id else None
    lay = next((x for x in (st.sketch if st else []) if x.id == p.layer), None)
    if st is None or lay is None:
        raise ValueError(f"the shot's scene has no sketch layer {p.layer!r}")
    _, r0, r1 = keys_in_range(ws, v)
    entry = next((e for e in st.passes if e.get("camera_id") == v.camera_id), None) or {}
    drawn = ((entry.get("sketch_keys") or {}).get(p.layer) or {})
    rows, owed = [], []
    for k in lay.keys:
        if not r0 <= k.frame <= r1 or not k.strokes:
            continue
        r = drawn.get(str(k.frame))
        if r is None or r.get("strokes") != sketch_strokes(st, p.layer, k.frame):
            owed.append(k.frame)
            continue
        rows.append({"frame": k.frame - r0, "asset_id": r["asset_id"], "source": "sketch", "picture": "sketch", "scene_frame": k.frame})
    return rows, owed, {"stage_id": v.stage_id, "camera_id": v.camera_id, "shot_id": shot.id, "range": [r0, r1], "layer": lay.name}


def _sketch_keys(ctx: Ctx, p: SketchKeysProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    rows, owed, meta = _sketch_keys_entries(ctx, p, here)
    if owed:
        raise ValueError(f"{meta['layer']}'s keys at {', '.join(map(str, owed))} are not drawn through the shot's camera since they changed — "
                         "draw them in Clay (the sketch lane's right-click › Draw its keys for the clip)")
    if not rows:
        raise ValueError(f"{meta['layer']} has no keys in the shot's range")
    notes = [f"{meta['layer']}: {len(rows)} key{'s' if len(rows) != 1 else ''} at " + ", ".join(str(r["scene_frame"]) for r in rows)]
    return {"out": Value(type="keys", meta={**meta, "keys": rows, "notes": notes})}, {}


def _sketch_keys_salt(ctx: Ctx, p: SketchKeysProps) -> str:
    """D250 (KY4b): the layer's keys as drawn — a key redrawn, added, removed or drawn again through the camera changes it."""
    try:
        rows, owed, meta = _sketch_keys_entries(ctx, p, None)
    except (ValueError, OSError):
        return "sketch:none"
    return "sketch:" + hashlib.sha256(json.dumps([meta.get("range"), [[r["frame"], r["asset_id"]] for r in rows], owed]).encode("utf-8")).hexdigest()[:16]


class SceneSequenceProps(_Props):
    """D250 (KY4c): which of the scene's sequences it reads for the shot's camera."""
    sequence: Literal["depth", "pose"] = Field("depth", description="The scene's depth or pose sequence through the shot's camera, as last rendered in Clay.",
                                               json_schema_extra=decl("sequence", choices={"depth": ("depth", None), "pose": ("pose", None)}))


def _scene_sequence_entry(ctx: Ctx, p: SceneSequenceProps, here: Path | None) -> tuple[dict[str, Any] | None, list[str], dict[str, Any]]:
    """The shot's camera's sequence as last rendered, the parts of the blocking that changed since (the camera, the set, a figure or a
    thing — `shot_graph.stage_stamps`; none known for a sequence rendered before the stamps were kept) and the scene's meta."""
    from ..shot_graph import stage_stamps
    from ..stages import StageStore
    from ..workspace import Workspace
    shot, v = _graph_shot(ctx, here)
    st = StageStore(Workspace(ctx.root)).get(v.stage_id) if v.stage_id else None
    if st is None or not v.camera_id:
        raise ValueError("the shot has no scene and camera to read a sequence from")
    cam = _seen_through(v, st)
    entry = next((e for e in st.passes if e.get("camera_id") == cam), None) or {}
    g = (entry.get("guides") or {}).get(p.sequence)
    changed: list[str] = []
    if g and g.get("stamps"):
        was = g["stamps"]
        now = stage_stamps(st, cam, every="every" in was)
        changed = sorted({k for k in set(now) | set(was) if now.get(k) != was.get(k)})
    names = {f"{part}:{o.id}": o.name for o in st.objects for part in ("object", "keys")}
    return g, sorted({names.get(c, c) for c in changed}), {"stage_id": v.stage_id, "camera_id": cam, "shot_id": shot.id}


def _seen_through(v: Any, st: Any) -> str:
    """The camera a shot is seen through: the one it names; of a shot made from keyframes the one its clay is seen through now, as in the
    Shot room and in the film recorded of it (4e)."""
    return st.active_camera if v.time is not None and any(c.id == st.active_camera for c in st.cameras) else v.camera_id


def _timed(ctx: Ctx, here: Path | None) -> tuple[Any, Any] | None:
    """proto05 4e: the shot made from keyframes whose graph this is, with the scene of its clay; None: another shot, or one without clay."""
    from ..stages import StageStore
    from ..workspace import Workspace
    try:
        _, v = _graph_shot(ctx, here)
    except ValueError:
        return None
    st = StageStore(Workspace(ctx.root)).get(v.stage_id) if v.time is not None and v.stage_id and v.camera_id else None
    return (v, st) if st is not None else None


NOT_DRAWN = "the clay's movement is not drawn as this clip runs: draw it first"


def drawing_owed(entry: dict[str, Any] | None, changed: list[str], frames: int, fps: int, size: tuple[int, int]) -> str | None:
    """proto05 4e: why the clay has to be drawn before a clip of `frames` at `fps` can follow it; None: it is drawn as it is."""
    if not entry:
        return "never"
    if changed or not entry.get("stamps"):
        return "changed"
    s = entry.get("size") or {}
    if int(entry.get("frames") or 0) != frames or int(entry.get("fps") or 0) != fps:
        return "length"
    return None if (int(s.get("w") or 0), int(s.get("h") or 0)) == size else "size"


def _drawing_size(spec: Any, st: Any, short: int) -> tuple[int, int]:
    """In the shape of the scene. LTX reads its guide at half the clip's size, so it is drawn at the model's small one, whatever the clip's own
    is; the others read it as large as the clip (`short`: its short side)."""
    return guided_size(int(st.size["w"]), int(st.size["h"]), (spec.geometry.size or [1024, 576])[1] if spec.recipes.guide_lora else short, spec.recipes.guide_size_mult or spec.geometry.size_mult)


def _scene_sequence(ctx: Ctx, p: SceneSequenceProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    g, changed, meta = _scene_sequence_entry(ctx, p, here)
    if _timed(ctx, here) and (not g or changed):
        raise ValueError(NOT_DRAWN)
    if not g:
        raise ValueError(f"the scene has no {p.sequence} sequence for the shot's camera — render it in Clay (Render the stale renders it first)")
    if changed:
        raise ValueError(f"the blocking changed since the {p.sequence} sequence was rendered ({', '.join(changed)}) — render it again in Clay "
                         "(Render the stale renders it first)")
    size = g.get("size") or {}
    return {"out": Value(type="frames", asset_id=g["asset_id"], meta={**meta, "pass": f"{p.sequence}-sequence", "frames": int(g.get("frames") or 0),
                                                                     "rate": int(g.get("fps") or 16), "size": [int(size.get("w") or 0), int(size.get("h") or 0)],
                                                                     "notes": [] if g.get("stamps") else ["rendered before its blocking was kept with it — cannot tell whether it is current"]})}, {}


def _dry_sequence(ctx: Ctx, p: SceneSequenceProps, inputs: dict[str, Value]) -> Outputs:
    """What the plan knows of it. proto05 4e: a shot's clay that is not drawn yet, or changed since, still says how long it is — the clip
    after it can then say what it will run, and the page draws the clay for it."""
    try:
        return _scene_sequence(ctx, p, inputs, ctx.root)[0]
    except ValueError as e:
        t = _timed(ctx, None)
        if t is None:
            raise
        v, st = t
        return {"out": Value(type="frames", meta={"stage_id": v.stage_id, "camera_id": _seen_through(v, st), "pass": f"{p.sequence}-sequence", "frames": v.time.frames, "rate": v.time.fps,
                                                  "size": [int(st.size["w"]), int(st.size["h"])], "owed": str(e), "notes": []})}


def _scene_sequence_salt(ctx: Ctx, p: SceneSequenceProps) -> str:
    """D250 (KY4c): the sequence as rendered and the blocking now — a camera, set, figure or thing changed makes the clip stale. proto05 4e:
    of a shot's clay only the blocking counts: drawn once more, at another length, it shows the same."""
    if (t := _timed(ctx, None)) is not None:
        from ..shot_graph import stage_stamps
        return "clay:" + hashlib.sha256(json.dumps(stage_stamps(t[1], _seen_through(*t), every=True), sort_keys=True).encode("utf-8")).hexdigest()[:16]
    try:
        g, changed, _ = _scene_sequence_entry(ctx, p, None)
    except (ValueError, OSError):
        return "sequence:none"
    return "sequence:" + hashlib.sha256(json.dumps([(g or {}).get("asset_id"), changed]).encode("utf-8")).hexdigest()[:16]


def _shot_keys_salt(ctx: Ctx, p: ShotKeysProps) -> str:
    """D250: what the node's fingerprint sees — every key's frame, picture and source in the shot's range (a key drawn, edited, moved,
    added or removed makes the clip stale)."""
    try:
        rows, meta = _shot_keys_entries(ctx, None)
    except (ValueError, OSError):
        return "keys:none"
    return "keys:" + hashlib.sha256(json.dumps([meta.get("range"), [[r["frame"], r["asset_id"]] + ([r["strength"]] if r.get("strength") is not None else [])
                                                                    for r in rows]]).encode("utf-8")).hexdigest()[:16]


def _clip_prepare(ctx: Ctx, p: ClipFromDepthProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    from ..finals import plate_path_guide
    guide = inputs["guide"]
    if (drawn := _drawn(ctx, p, inputs, here)) is not None:           # proto05 4e: the shot's clay as it is drawn now, never an earlier drawing
        gid, owed = drawn["asset"], drawn["owed"]
        if owed:
            raise ValueError(NOT_DRAWN)
    elif guide.asset_id and not guide.paths:                          # K3a: the scene's sequence as rendered (One pass: the client's depth sequence)
        gid = guide.asset_id
    else:
        _, w, h, frames, fps = _clip_geometry(p, guide, ctx.variant)
        out = here / "guide.mp4"
        out.parent.mkdir(parents=True, exist_ok=True)
        plate_path_guide(files(ctx, guide), w, h, frames, out, fps)
        gid = ctx.backend.import_file(out)["id"]
    held, _ = held_keys(inputs)
    hand = {f: _asset_of(ctx, v) for f, v in _keys(inputs)}
    return {"start": _start_of(ctx, inputs, held), "guide": gid, "keys": {**{f: a for f, a in held.items() if f > 0}, **hand},
            "strengths": {f: s for f, s in held_strengths(inputs, held).items() if f > 0}}


def _drawn(ctx: Ctx, p: ClipFromDepthProps, inputs: dict[str, Value], here: Path | None) -> dict[str, Any] | None:
    """proto05 4e: the shot's clay behind this clip — the drawing it has, why it needs another one, and how that is to be drawn: as many
    images as the clip has, at its rate. None: the guide is something else."""
    guide, t = inputs["guide"], _timed(ctx, here)
    if t is None or _time_in(inputs) is None or guide.meta.get("stage_id") != t[0].stage_id or not str(guide.meta.get("pass") or "").endswith("-sequence"):
        return None
    kind = str(guide.meta["pass"]).removesuffix("-sequence")
    entry, changed, _ = _scene_sequence_entry(ctx, SceneSequenceProps(sequence=kind), here)
    spec, cw, ch, frames, fps = _clip_geometry(p, guide, ctx.variant)
    w, h = _drawing_size(spec, t[1], min(cw, ch))
    return {"asset": (entry or {}).get("asset_id"), "owed": drawing_owed(entry, changed, frames, fps, (w, h)), "kind": kind, "frames": frames, "fps": fps, "width": w, "height": h}


def _along_says(ctx: Ctx, p: ClipFromDepthProps, inputs: dict[str, Value]) -> dict[str, Any]:
    """proto05 4e: what a clip along a shot's clay runs at, and the drawing it needs. Of a clip that follows anything else nothing is said."""
    drawn = _drawn(ctx, p, inputs, None)
    if drawn is None:
        return {}
    r = clip_from_depth_recipe(p, inputs, {"start": PLAN_ASSET, "guide": PLAN_ASSET, "keys": {f: PLAN_ASSET for f in held_keys(inputs)[0] if f > 0}}, ctx.variant)
    said = clip_told(p.model_copy(update={"width": r["width"], "height": r["height"]}), r)
    people = len([o for o in _timed(ctx, None)[1].objects if o.kind == "mannequin" and o.visible])   # type: ignore[index]
    return {"runs": {**said["runs"], "drawn": drawn}, "notes": [*said["notes"], *([f"{people} people: how well a model follows the poses of more than two was not tried"] if drawn["kind"] == "pose" and people > 2 else [])]}


def _its_settings(p: ClipFromDepthProps, spec: Any) -> dict[str, Any]:
    """S3b: of the settings set by hand those this model has; the others wait for the model that has them (the form shows only these)."""
    own = WAN_SETS if spec.graph == "wan22" else ANIMATE_SETS if spec.graph == "wan_animate" else ("negative",)
    r = {k: v for k in own if (v := getattr(p, k)) is not None}
    if spec.graph == "wan_animate":
        r.setdefault("start_fit", "crop")                                 # the first keyframe is the clip's whole first picture
    if spec.graph == "wan22" and p.loras:
        r["loras"] = [x.model_dump() for x in p.loras]
    return r


def clip_from_depth_recipe(p: ClipFromDepthProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    spec, w, h, frames, fps = _clip_geometry(p, inputs["guide"], variant)
    r: dict[str, Any] = {"kind": "i2v", "model_id": spec.id, "start_asset": prepared["start"], "prompt_text": join_gap_words(p.prompt, p.gap_words), "frames": frames,
                         "fps": fps, "width": w, "height": h, "preset": p.preset, "seeds": [p.seed],
                         "guide": {"asset_id": prepared["guide"], "kind": followed(inputs["guide"]), "strength": p.strength if spec.recipes.guide_lora else 1.0}, **_its_settings(p, spec)}
    if p.steps:
        r["steps"] = p.steps
    n = seq_len(inputs["guide"])
    keys = [(f, a) for f, a in sorted(prepared["keys"].items()) if 0 < f < n]
    if keys:
        own = prepared.get("strengths") or {}
        r["beats"] = [{"frame": min(frames - 1, f), "asset_id": a, "strength": own.get(f, own.get(str(f), p.key_strength))} for f, a in keys]   # D252
    return r


def _clip_made(ctx: Ctx, clip_id: str) -> tuple[list[Path], int, list[int]]:
    """A clip's frames, and its rate and size as it was made — not as asked: a model runs at its own (KY7: H3's 24 fps was handed on as the
    rate asked)."""
    from ..clips import ClipStore
    from ..workspace import Workspace
    store = ClipStore(Workspace(ctx.root))
    c = store.get(clip_id)
    if c is None:
        raise ValueError(f"no clip {clip_id}")
    return [store.frame_path(clip_id, i) for i in range(c.frames)], int(c.fps), [int(c.w), int(c.h)]


def _clip_files(ctx: Ctx, clip_id: str) -> list[Path]:
    return _clip_made(ctx, clip_id)[0]


def _clip_land_from(ctx: Ctx, p: Any, inputs: dict[str, Value], job: dict[str, Any], here: Path) -> tuple[Outputs, Info]:
    """A clip landed: its frames, its rate and size as the job ran, the scene it came from (the guide's, else the start picture's)."""
    cid = job["result"]["clip_id"]
    frames, rate, size = _clip_made(ctx, cid)
    src_meta = inputs["guide"].meta if "guide" in inputs else _source_meta(inputs)
    meta = {**{k: v for k, v in src_meta.items() if k in ("final_id", "stage_id", "camera_id")}, "rate": rate, "size": size, "seed": job["seed"]}
    aid = (job["result"].get("asset_ids") or [None])[0]                   # K3b: the clip's video asset — what Draft's viewer plays
    return {"out": Value(type="clip", clip_id=cid, asset_id=aid, paths=[rel(ctx, x) for x in frames], meta=meta)}, {}


def _clip_land(ctx: Ctx, p: ClipFromDepthProps, inputs: dict[str, Value], job: dict[str, Any], here: Path) -> tuple[Outputs, Info]:
    return _clip_land_from(ctx, p, inputs, job, here)


# ---- Animate figure (GPU, i2v on a pose guide, chained): a character performed on its pose, in its window — K3e -------------------------
# Layered's performance as one node (finals.character_recipe, E23a W1, D163): the placed reference and the figure's pose sequence in; the
# frames in Wan Animate's batches, each after the first continuing the one before (`chain`); the batches stitched (the carried frames
# dropped); a figure performed in its window laid back into the frame.

class AnimateFigureProps(_Props):
    prompt: str = Field("", description="The words it is performed with — the character's sheet and what the take is told.", json_schema_extra=decl("words"))
    model_id: str | None = Field(None, description="The pose-driven video model; blank: this build's (Wan Animate).", json_schema_extra=decl("model"))
    preset: str = Field("draft", json_schema_extra=decl(same_as="perform.preset"))
    pose_strength: float = Field(1.0, ge=0.2, le=2.0, json_schema_extra=decl(same_as="perform.pose_strength"))
    seed: int = Field(0, json_schema_extra=decl(same_as="i2v.seeds"))
    frames: int | None = Field(None, ge=9, description="How many frames are performed; blank: the pose sequence's.", json_schema_extra=decl("frames", step=1))
    window: list[list[float]] | None = Field(None, description="Per frame, the window [x0, y0, scale] the figure is performed in (D163); blank: at the frame's size.",
                                             json_schema_extra=decl("windows", more=True))
    frame_size: list[int] | None = Field(None, min_length=2, max_length=2, description="The frame a figure performed in a window is laid back into (w, h).",
                                         json_schema_extra=decl("frame size", unit="px", more=True))
    start: int | None = Field(None, ge=0, description="The first frame the figure is whole in view (D216): performed from there, empty before; "
                              "blank: read from a pose guide of frames (0 for a video).", json_schema_extra=decl("starts at", unit="frame", step=1, more=True))
    added_later: ClassVar[frozenset[str]] = frozenset({"start"})          # JF3 (J9): the figures made before keep their takes


def figure_start(p: AnimateFigureProps, ctx: Ctx | None, guide: Value) -> int:
    """JF3 (review J9): where the figure's performance begins — the node's own `start` (the Layered starter sets the final layer's, D216),
    else the guide's first posed frame when the guide is frames; a video guide (Layered's sequence asset) has none to read."""
    if p.start is not None:
        return p.start
    return pose_start(files(ctx, guide)) if ctx is not None and guide.paths else 0


def animate_spec(model_id: str | None, variant: str):
    from ..models import registry
    specs = [s for s in registry.animate_specs() if registry.offered(s, variant)]
    if model_id:
        specs = [s for s in specs if s.id == model_id]
    if not specs:
        raise ValueError(f"no pose-driven video model{f' named {model_id}' if model_id else ''} in this build")
    return specs[0]


def figure_batches(p: AnimateFigureProps, guide: Value, start: int = 0) -> list[dict[str, int]]:
    from ..finals import plan_batches
    return plan_batches(p.frames or seq_len(guide), start)


def pose_start(paths: list[Path]) -> int:
    """D216 (E76c): the first frame of a pose guide with a pose drawn on it — before it the figure is out of view (its guide black), and a
    performance from frame 0 would run on no pose. 0 when the guide is a video (no frames to read) or posed from the start."""
    for i, q in enumerate(paths):
        with Image.open(q) as im:
            if int(np.asarray(im.convert("L")).max()) > 32:
                return i
    return 0


def figure_recipe(p: AnimateFigureProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str, batch: dict[str, int], clip_id: str | None) -> dict[str, Any]:
    """One batch, as finals.character_recipe makes it (the guide's size: the window's, or the frame's). D263: a whole frame's pose guide
    larger than the model's measured size (a Scene sequence at the scene's 1024×576 — Process's Animate method rendered it at Wan's
    480p) runs at the model's short side on its grid, as the stage clip did; a window's guide is already the figure's."""
    from ..finals import CARRY
    guide = inputs["guide"]
    spec = animate_spec(p.model_id, variant)
    gw, gh = guide.meta.get("size") or [848, 480]
    msize = list(spec.geometry.size or [])
    if not p.window and len(msize) == 2 and min(gw, gh) > min(msize):
        gw, gh = guided_size(int(gw), int(gh), int(min(msize)), int(spec.geometry.size_mult or 16))
    return {"kind": "i2v", "model_id": spec.id, "start_asset": prepared["reference"], "prompt_text": p.prompt,
            "frames": batch["frames"], "fps": int(guide.meta.get("rate") or 16), "width": int(gw), "height": int(gh), "preset": p.preset, "seeds": [p.seed],
            "guide": {"asset_id": prepared["guide"], "kind": "pose", "strength": p.pose_strength},
            "chain": {"clip_id": clip_id, "carry": CARRY, "offset": batch["offset"]}}


def animate_figure_recipes(p: AnimateFigureProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> list[dict[str, Any]]:
    """Every batch's recipe (a later batch names the one before it: PLAN_CLIP until it is made — the plan's estimate)."""
    bs = figure_batches(p, inputs["guide"], p.start or 0)               # JF3 (J9): a late entrant's batches from its start
    return [figure_recipe(p, inputs, prepared, variant, b, None if k == 0 else PLAN_CLIP) for k, b in enumerate(bs)]


def _figure_prepare(ctx: Ctx, p: AnimateFigureProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    guide = inputs["guide"]
    if guide.asset_id:
        gid = guide.asset_id
    else:                                                                # a pose sequence of frames: encoded as the guide video, as Layered does
        from ..stages import encode_guide
        out = here / "pose.mp4"
        out.parent.mkdir(parents=True, exist_ok=True)
        encode_guide(files(ctx, guide), out, int(guide.meta.get("rate") or 16))
        gid = ctx.backend.import_file(out)["id"]
    return {"reference": _asset_of(ctx, inputs["reference"]), "guide": gid}


def _figure_perform(ctx: Ctx, p: AnimateFigureProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..finals import paste_back, stitch
    prepared = _figure_prepare(ctx, p, inputs, here)
    guide = inputs["guide"]
    start = figure_start(p, ctx, guide)                                  # D216: a figure coming in late is performed from its first frame in view
    bs = figure_batches(p, guide, start)
    clips: list[str] = []
    jobs: list[str] = []
    seed = None
    for b in bs:                                                         # one at a time (rule 10): each batch continues the one before
        job = ctx.backend.run_job(figure_recipe(p, inputs, prepared, ctx.variant, b, clips[-1] if clips else None))
        clips.append(job["result"]["clip_id"])
        jobs.append(job["id"])
        seed = job.get("seed") if seed is None else seed
    n = p.frames or seq_len(guide)
    got = stitch([_clip_files(ctx, c) for c in clips], n - start)
    win_dir, out_dir = here / "window", here / "out"
    for d in (win_dir, out_dir):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    wp, op = [], []
    gw, gh = guide.meta.get("size") or [848, 480]
    fw, fh = (p.frame_size or [gw, gh]) if p.window else (gw, gh)
    if start:                                                            # D216: the frames before it came in — empty
        blank = here / "blank.png"
        Image.new("RGB", (int(gw), int(gh)), (128, 128, 128)).save(blank)
        got = [blank] * start + got
    for i, src in enumerate(got):
        shutil.copyfile(src, win_dir / f"{i:04d}.png")
        wp.append(rel(ctx, win_dir / f"{i:04d}.png"))
        if p.window:                                                     # D163: the window back into the frame
            with Image.open(src) as im:
                paste_back(im.convert("RGB"), p.window[min(i, len(p.window) - 1)], fw, fh, (128, 128, 128)).save(out_dir / f"{i:04d}.png")
            op.append(rel(ctx, out_dir / f"{i:04d}.png"))
    meta = {**{k: v for k, v in guide.meta.items() if k in ("final_id", "stage_id", "camera_id", "layer")}, "rate": int(guide.meta.get("rate") or 16), "seed": seed, "clips": clips,
            "start": start}                                              # JF3 (J8): where its clips begin — a matte of them is stitched from there
    lay = {"window_boxes": p.window, "frame_size": [fw, fh]} if p.window else {}     # K3e-2: what a matte of it needs to lay it back
    return ({"out": Value(type="frames", paths=op or wp, meta={**meta, "size": [fw, fh]}), "window": Value(type="frames", paths=wp, meta={**meta, "size": [gw, gh], **lay})},
            {"job_ids": jobs, "seed": seed})


def _dry_figure(ctx: Ctx, p: AnimateFigureProps, inputs: dict[str, Value]) -> Outputs:
    guide = inputs["guide"]
    n = p.frames or seq_len(guide)
    gw, gh = guide.meta.get("size") or [848, 480]
    fw, fh = (p.frame_size or [gw, gh]) if p.window else (gw, gh)
    meta = {**{k: v for k, v in guide.meta.items() if k in ("final_id", "stage_id", "camera_id", "layer")}, "start": p.start or 0}
    lay = {"window_boxes": p.window, "frame_size": [fw, fh]} if p.window else {}
    return {"out": Value(type="frames", paths=[""] * n, meta={**meta, "size": [fw, fh]}), "window": Value(type="frames", paths=[""] * n, meta={**meta, "size": [gw, gh], **lay})}


# ---- Matte (GPU, matte_sequence): what is in front, on every frame of a clip --------------------------------------------------------------

class MatteProps(_Props):
    mode: Literal["subject", "text"] = Field("subject", description="BiRefNet's subject matte — everything in front —, or SAM 3 by words (full only).",
                                             json_schema_extra=decl("matte", choices={"subject": ("the subject", "everything in front"), "text": ("by words", "SAM 3")}))
    text: str = Field("person", json_schema_extra=decl(same_as="matte.text"))
    threshold: float = Field(0.4, ge=0.05, le=0.95, json_schema_extra=decl(same_as="matte.threshold"))


def _matte_prepare(ctx: Ctx, p: MatteProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    return {}


def matte_recipe(p: MatteProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    clip = inputs["clip"]
    if not clip.clip_id:
        raise ValueError("Matte runs over a clip the engine made")
    return {"kind": "matte_sequence", "clip_id": clip.clip_id, "mode": p.mode, "text": p.text, "threshold": p.threshold}


def _matte_land(ctx: Ctx, p: MatteProps, inputs: dict[str, Value], job: dict[str, Any], here: Path) -> tuple[Outputs, Info]:
    from ..clips import ClipStore
    from ..workspace import Workspace
    src = sorted((ClipStore(Workspace(ctx.root)).dir(inputs["clip"].clip_id) / "matte").glob("*.png"))
    if not src:
        raise ValueError("the matte job wrote no masks")
    out = here / "out"                                   # the clip's matte/ is written again by the next matte: the take keeps its own
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    for s in src:
        shutil.copyfile(s, out / s.name)
    got = sorted(out.glob("*.png"))
    return {"out": Value(type="mask", paths=[rel(ctx, x) for x in got], meta={**inputs["clip"].meta})}, {}


# ---- Matte a performance (GPU, matte_sequence per batch): what is in front on every frame of a performance — K3e-2 -------------------
# A performance is its batches' clips (Animate figure's `window` output names them): each clip matted (the engine's matte_sequence over a
# clip), the masks stitched as the frames were, laid back into the frame where the figure was performed in a window (D163, fill 0).

def _matte_perform(ctx: Ctx, p: MatteProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..clips import ClipStore
    from ..finals import paste_back, stitch
    from ..workspace import Workspace
    fig = inputs["figure"]
    clips = list(fig.meta.get("clips") or [])
    if not clips:
        raise ValueError("Matte a performance runs over a performance the engine made (its batches' clips)")
    store = ClipStore(Workspace(ctx.root))
    seqs, jobs = [], []
    for k, cid in enumerate(clips):                                      # one at a time (rule 10)
        job = ctx.backend.run_job({"kind": "matte_sequence", "clip_id": cid, "mode": p.mode, "text": p.text, "threshold": p.threshold})
        jobs.append(job["id"])
        keep = here / f"batch{k}"                                       # the clip's matte/ is written again by the next matte: the take keeps its own
        shutil.rmtree(keep, ignore_errors=True)
        keep.mkdir(parents=True)
        for s in sorted((store.dir(cid) / "matte").glob("*.png")):
            shutil.copyfile(s, keep / s.name)
        seqs.append(sorted(keep.glob("*.png")))
    start = int(fig.meta.get("start") or 0)                              # JF3 (review J8, D216): the clips cover the frames from the figure's start
    got = stitch(seqs, len(fig.paths) - start)
    if start:                                                            # before it came in — nobody there: empty masks
        with Image.open(got[0]) as im:
            blank = here / "blank.png"
            Image.new("L", im.size, 0).save(blank)
        got = [blank] * start + got
    out = here / "out"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    boxes, size = fig.meta.get("window_boxes"), fig.meta.get("frame_size")
    paths = []
    for i, src in enumerate(got):
        with Image.open(src) as im:
            m = im.convert("L")
            (paste_back(m, boxes[min(i, len(boxes) - 1)], int(size[0]), int(size[1]), 0) if boxes and size else m).save(out / f"{i:04d}.png")
        paths.append(rel(ctx, out / f"{i:04d}.png"))
    meta = {k: v for k, v in fig.meta.items() if k in ("final_id", "stage_id", "camera_id", "layer", "rate")}
    return {"out": Value(type="mask", paths=paths, meta={**meta, "size": list(size) if boxes and size else fig.meta.get("size")})}, {"job_ids": jobs}


def matte_performance_recipes(p: MatteProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> list[dict[str, Any]]:
    clips = list(inputs["figure"].meta.get("clips") or []) or [PLAN_CLIP]
    return [{"kind": "matte_sequence", "clip_id": c, "mode": p.mode, "text": p.text, "threshold": p.threshold} for c in clips]


def _dry_matte_performance(ctx: Ctx, p: MatteProps, inputs: dict[str, Value]) -> Outputs:
    fig = inputs["figure"]
    return {"out": Value(type="mask", paths=[""] * len(fig.paths), meta={**fig.meta, "size": fig.meta.get("frame_size") or fig.meta.get("size")})}


# ---- Where the depth differs (CPU): a thing's silhouette — its depth pass against the bare place's (E23b) — K3e-2 ---------------------

class DepthDifferenceProps(_Props):
    eps: float = Field(0.5 / 255, ge=0.0, le=1.0, description="How far the two depths must differ to count.", json_schema_extra=decl("differs by", step=0.001, more=True))
    grow: int = Field(0, ge=0, le=200, description="The mask grown by this many pixels.", json_schema_extra=decl("grow", unit="px", step=1, keyable=True))


def _depth_difference(ctx: Ctx, p: DepthDifferenceProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..final_assembly import dilate, gray
    a, b = files(ctx, inputs["depth"]), files(ctx, inputs["bare"])
    out = here / "out"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    paths = []
    for i in range(min(len(a), len(b))):
        q = at_frame(p, i)
        m = dilate(np.abs(gray(a[i]) - gray(b[i])) > q.eps, q.grow)
        Image.fromarray(m.astype(np.uint8) * 255, "L").save(out / f"{i:04d}.png")
        paths.append(rel(ctx, out / f"{i:04d}.png"))
    return {"out": Value(type="mask", paths=paths, meta=dict(inputs["depth"].meta))}, {}


def _dry_two(name: str, kind: str, a: str, b: str):
    return lambda ctx, p, inputs: {"out": Value(type=kind, paths=[""] * min(len(inputs[a].paths), len(inputs[b].paths)), meta=dict(inputs[a].meta))}


# ---- Union of masks (CPU) -------------------------------------------------------------------------------------------------------------

class NoProps(_Props):
    pass


def _mask_union(ctx: Ctx, p: NoProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..final_assembly import gray
    a, b = files(ctx, inputs["a"]), files(ctx, inputs["b"])
    out = here / "out"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    paths = []
    for i in range(min(len(a), len(b))):
        Image.fromarray((np.maximum(gray(a[i]), gray(b[i])) * 255 + 0.5).astype(np.uint8), "L").save(out / f"{i:04d}.png")
        paths.append(rel(ctx, out / f"{i:04d}.png"))
    return {"out": Value(type="mask", paths=paths, meta=dict(inputs["a"].meta))}, {}


# ---- Shade (CPU): a picture darkened by lit over unlit — the shadows' ratio (D106) — K3e-2 ---------------------------------------------

class ShadeProps(_Props):
    floor: float = Field(8 / 255, ge=1 / 255, le=1.0, description="The unlit's least brightness the ratio divides by (dark corners stay put).",
                         json_schema_extra=decl("floor", step=0.001, more=True))
    keep: int = Field(2, ge=0, le=50, description="Where the actors are, grown by this, the picture is left as it is.", json_schema_extra=decl("keep around", unit="px", step=1, keyable=True))


def _shade(ctx: Ctx, p: ShadeProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..final_assembly import dilate, gray, rgb
    pic, lit, unlit = files(ctx, inputs["picture"]), files(ctx, inputs["lit"]), files(ctx, inputs["unlit"])
    actors = files(ctx, inputs["actors"]) if "actors" in inputs else None
    out = here / "out"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    paths = []
    for i in range(min(len(pic), len(lit), len(unlit))):
        ratio = np.clip(gray(lit[i]) / np.maximum(p.floor, gray(unlit[i])), 0.0, 1.0)
        if actors is not None:
            ratio[dilate(gray(actors[min(i, len(actors) - 1)]) > 0.5, at_frame(p, i).keep)] = 1.0
        Image.fromarray(np.clip(rgb(pic[i]) * ratio[..., None] + 0.5, 0, 255).astype(np.uint8)).save(out / f"{i:04d}.png")
        paths.append(rel(ctx, out / f"{i:04d}.png"))
    return {"out": Value(type="frames", paths=paths, meta=dict(inputs["picture"].meta))}, {}


# ---- Mask from depth (CPU): where a depth pass has something, grown -----------------------------------------------------------------

DEPTH_EPS = 0.5 / 255                            # final_assembly's: anything nearer than the background's 0


class MaskFromDepthProps(_Props):
    eps: float = Field(DEPTH_EPS, ge=0.0, le=1.0, description="How far in front of the background counts as something.", json_schema_extra=decl("depth over", step=0.001, more=True))
    grow: int = Field(0, ge=0, le=200, description="The mask grown by this many pixels.", json_schema_extra=decl("grow", unit="px", step=1, keyable=True))


def _mask_from_depth(ctx: Ctx, p: MaskFromDepthProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..final_assembly import dilate, gray
    out = here / "out"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    paths = []
    for i, src in enumerate(files(ctx, inputs["depth"])):
        q = at_frame(p, i)
        m = dilate(gray(src) > q.eps, q.grow)
        Image.fromarray(m.astype(np.uint8) * 255, "L").save(out / f"{i:04d}.png")
        paths.append(rel(ctx, out / f"{i:04d}.png"))
    return {"out": Value(type="mask", paths=paths, meta=dict(inputs["depth"].meta))}, {}


# ---- Over (CPU): a sequence laid over another through a matte, kept inside a region ----------------------------------------------------

class OverProps(_Props):
    soft: float = Field(0.0, ge=0.0, le=20.0, description="The matte's edge softened by this Gaussian radius.", json_schema_extra=decl("soft edge", unit="px", step=0.1, keyable=True))
    grow: int = Field(0, ge=0, le=200, description="The region grown by this many pixels before it holds the matte (Layered: 36, E23b).", json_schema_extra=decl("region grown", unit="px", step=1, keyable=True))
    edge: int = Field(0, ge=0, le=20, description="The softened matte kept within the hard matte grown by this (Layered: 3).", json_schema_extra=decl("edge kept", unit="px", step=1, more=True, keyable=True))
    contact: bool = Field(False, description="Set the top's feet on the region's: one move over the shot, the median where both show (D107).", json_schema_extra=decl("feet on the region"))


def _over(ctx: Ctx, p: OverProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    from ..final_assembly import contact_offset, dilate, gray, rgb, shift, soft
    bg, fg, mt = files(ctx, inputs["bg"]), files(ctx, inputs["fg"]), files(ctx, inputs["matte"])
    region = files(ctx, inputs["region"]) if "region" in inputs else None
    n = min(len(bg), len(fg))
    out, cut = here / "out", here / "cut"
    for d in (out, cut):
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir(parents=True)
    po, pc = [], []
    def matte(i: int, w: int, h: int) -> tuple[np.ndarray, np.ndarray | None]:
        with Image.open(mt[min(i, len(mt) - 1)]) as im:
            a = np.asarray(im.convert("L").resize((w, h), Image.BILINEAR), np.float32) / 255.0
        r = None
        if region is not None:
            r = gray(region[min(i, len(region) - 1)]) > 0.5
            g = at_frame(p, i).grow                                        # K7d: keyed, per frame
            a = a * (dilate(r, g) if g else r)
        return a, r

    dx = dy = 0.0
    if p.contact and region is not None and n:                            # D107: the top's soles on the region's, one move over the shot
        h0, w0 = rgb(bg[0]).shape[:2]
        step = max(1, n // 24)
        pairs = [matte(i, w0, h0) for i in range(0, n, step)]
        dx, dy = contact_offset([r for _, r in pairs], [a for a, _ in pairs], h0)
    for i in range(n):
        base = rgb(bg[i])
        h, w = base.shape[:2]
        a, _ = matte(i, w, h)
        hard, q = a, at_frame(p, i)
        if q.soft > 0:
            a = soft(a, q.soft)
        if q.edge:
            a = a * dilate(hard > 0.5, q.edge)
        with Image.open(fg[i]) as im:
            im = im.convert("RGB")
            top = np.asarray(im if im.size == (w, h) else im.resize((w, h), Image.LANCZOS), np.float32)
        if dx or dy:
            top, a = shift(top, dx, dy), np.clip(shift(a, dx, dy), 0, 1)
        comp = base * (1 - a[..., None]) + top * a[..., None]
        Image.fromarray(np.clip(comp + 0.5, 0, 255).astype(np.uint8)).save(out / f"{i:04d}.png")
        Image.fromarray(np.clip(np.dstack([top, a * 255]) + 0.5, 0, 255).astype(np.uint8), "RGBA").save(cut / f"{i:04d}.png")
        po.append(rel(ctx, out / f"{i:04d}.png"))
        pc.append(rel(ctx, cut / f"{i:04d}.png"))
    meta = dict(inputs["bg"].meta)
    return {"out": Value(type="frames", paths=po, meta={**meta, **({"offset": [round(dx, 1), round(dy, 1)]} if dx or dy else {})}),
            "cut": Value(type="frames", paths=pc, meta=meta)}, {}


# ---- Picture / Sequence from the Bin (CPU): an asset as an input — K3a ---------------------------------------------------------------

class AssetProps(_Props):
    asset_id: str = Field(pattern=r"^ast_[A-Za-z0-9_]+$", description="The picture or sequence from the Bin.", json_schema_extra=decl("from the Bin"))


def _asset_record(ctx: Ctx, aid: str) -> tuple[dict[str, Any], dict[str, Any]]:
    """The asset's record and what a later node reads of it — the scene it came from (a stage pass and a still keep their stage and camera),
    its size, its rate and length."""
    if ctx.backend is None or not hasattr(ctx.backend, "asset_record"):
        raise ValueError("an asset is read through the project")
    rec = ctx.backend.asset_record(aid)
    params = rec.get("params") or {}
    meta = {k: params[k] for k in ("stage_id", "camera_id", "final_id", "pass") if params.get(k) is not None}
    if rec.get("w") and rec.get("h"):
        meta["size"] = [int(rec["w"]), int(rec["h"])]
    return rec, meta


def _picture_asset(ctx: Ctx, p: AssetProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    rec, meta = _asset_record(ctx, p.asset_id)
    if rec.get("kind") != "image":
        raise ValueError(f"{p.asset_id} is a {rec.get('kind')}, not a picture")
    return {"out": Value(type="picture", asset_id=p.asset_id, paths=[rec["path"]] if rec.get("path") else [], meta=meta)}, {}


def _sequence_asset(ctx: Ctx, p: AssetProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    rec, meta = _asset_record(ctx, p.asset_id)
    if rec.get("kind") != "video":
        raise ValueError(f"{p.asset_id} is a {rec.get('kind')}, not a sequence")
    meta.update({"frames": int(rec.get("frames") or 0), "rate": int(round(float(rec.get("fps") or 16)))})
    return {"out": Value(type="frames", asset_id=p.asset_id, meta=meta)}, {}


# ---- Picture to clip (GPU, i2v from a picture): a clip from a start picture, an end picture or pictures held at frames — K3a ------------
# Its settings are the I2V recipe's own (one definition: the same fields, the same declarations — K1); the pictures are its inputs.

PICTURE_TO_CLIP_EXCLUDED = {"kind", "start_asset", "end_asset", "beats", "guide", "extend_from", "audio", "chain", "size_policy", "references", "reference_size", "turbo_strength", "start_fit"}   # size_policy: the server's (params.ALLOW); the last two: a model this node does not offer


def _picture_to_clip_props() -> type[BaseModel]:
    from pydantic import create_model

    from ..recipes import I2V
    fields = {k: (f.annotation, f) for k, f in I2V.model_fields.items() if k not in PICTURE_TO_CLIP_EXCLUDED}
    fields["key_strength"] = (float, Field(1.0, ge=0.0, le=1.0, description="How hard a picture held at its frame holds the clip (LTX; H3 holds each in full).",
                                           json_schema_extra={"loom": {"label": "held pictures", "step": 0.05}}))
    fields["gap_words"] = (list[str], Field(default_factory=list, max_length=GAP_WORDS_MAX,
                                           description="What happens between each picture and the next, one line a gap (the start, each held picture, the "
                                                       "clip's end): joined in order after the clip's words — the model reads \"First, … Then, … Finally, …\". "
                                                       "Without words between them the model jumps from one picture to the next (E69).",
                                           json_schema_extra={"loom": {"label": "words for each gap"}}))
    made = create_model("PictureToClipProps", __config__=ConfigDict(extra="forbid"), **fields)
    made.added_later = frozenset(STRENGTHS)                                # S3b: a clip made before keeps its fingerprint
    return made


GAP_WORDS_MAX = 24


def join_gap_words(prompt: str, words: list[str]) -> str:
    """D245 (WG1, E86's W1): the clip's words followed by each gap's line in order — "First, …", "Then, …", the last of three or more
    "Finally, …"; an empty gap adds nothing, no line at all leaves the words as they were. Words that end without a stop get one, or they
    would run into the first line ("calm natural movement First, …")."""
    lines = [w.strip().rstrip(".").strip() for w in words if w and w.strip()]
    if not lines:
        return prompt
    said = []
    for i, w in enumerate(lines):
        lead = "First" if i == 0 else "Finally" if i == len(lines) - 1 and len(lines) > 2 else "Then"
        said.append(f"{lead}, {w[0].lower()}{w[1:]}." if len(lines) > 1 else f"{w[0].upper()}{w[1:]}.")
    base = (prompt or "").strip()
    if base and base[-1].isalnum():
        base += "."
    return f"{base} {' '.join(said)}".strip()


PictureToClipProps = _picture_to_clip_props()


def _to_clip_prepare(ctx: Ctx, p: Any, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    held, _ = held_keys(inputs)
    hand = {f: _asset_of(ctx, v) for f, v in _keys(inputs)}
    return {"start": _start_of(ctx, inputs, held), "end": _asset_of(ctx, inputs["end"]) if "end" in inputs else None,
            "keys": {**{f: a for f, a in held.items() if f > 0}, **hand}, "strengths": {f: s for f, s in held_strengths(inputs, held).items() if f > 0}}


def clip_frames(p: Any, keys: list[int]) -> int:
    """D278 (KY6): the length asked, or the model's next one up when the length it would snap down to ends before the last held picture — the
    picture would be pulled onto the clip's last frame, earlier than its key (a 121-frame shot on H3: 107, its last key 13 frames early)."""
    from ..models import registry
    from ..recipes import I2V
    spec = registry.get(p.model_id)
    if spec is None or not keys:
        return p.frames
    step, base = spec.geometry.frame_step or 1, spec.geometry.frame_base
    down = base + max(0, (p.frames - base) // step) * step
    most = next(m.le for m in I2V.model_fields["frames"].metadata if hasattr(m, "le"))
    return down + step if max(keys) >= down and down + step <= most else p.frames


def clip_told(p: Any, r: dict[str, Any]) -> dict[str, Any]:
    """D278 (KY6, T8): what this clip runs at on its model — the size, the frames and the rate after the model's rules — and a note for
    each of them that is not what was asked, for strengths the model does not use, and for a length it was measured to do worse at."""
    from ..engine.graphs import i2v_params
    from ..models import registry
    from ..recipes import I2V
    rec = I2V.model_validate(r)
    spec = registry.get(rec.model_id)
    if spec is None:
        raise ValueError(f"unknown model id {rec.model_id!r}")
    name, geo = spec.short or spec.label, spec.geometry
    if rec.beats and not spec.recipes.beats:
        holds = ", ".join(s.short or s.label for s in sorted(registry.video_specs(), key=lambda s: s.order) if s.recipes.beats)
        raise ValueError(f"{name} holds no pictures at frames — pick a model that does ({holds})")
    if rec.end_asset and not (spec.recipes.flf or spec.recipes.beats):                # proto05 4c: said before the press
        ends = ", ".join(s.short or s.label for s in sorted(registry.video_specs(), key=lambda s: s.order) if s.recipes.flf or s.recipes.beats)
        raise ValueError(f"{name} does not end on a picture — pick a model that does ({ends})")
    ep = i2v_params(rec)
    notes = []
    if ep["frames"] != p.frames:
        notes.append(f"{ep['frames']} frames ({p.frames} asked): {name} makes {geo.frame_step}n + {geo.frame_base}")
    if ep["fps"] != getattr(p, "fps", ep["fps"]):                                    # KY7: a node whose model has one rate asks for none
        notes.append(f"{ep['fps']} fps ({p.fps} asked): {name} runs at its own rate")
    if (ep["width"], ep["height"]) != (p.width, p.height):
        notes.append(f"{ep['width']}×{ep['height']} ({p.width}×{p.height} asked): {name} works in steps of {geo.size_mult}")
    if rec.beats and not spec.recipes.beat_strength:
        notes.append(f"{name} holds every picture in full: strengths are not used")
    if geo.long_note and geo.frames and ep["frames"] > geo.frames:
        notes.append(f"{name}: {geo.long_note}")
    return {"runs": {"model": name, "width": ep["width"], "height": ep["height"], "frames": ep["frames"], "fps": ep["fps"],
                     "seconds": round(ep["frames"] / ep["fps"], 2), "steps": ep.get("steps")}, "notes": notes}


def picture_to_clip_recipe(p: Any, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    from ..models import registry
    r = p.model_dump(exclude={"key_strength", "gap_words"})
    r.update({"kind": "i2v", "start_asset": prepared["start"], "end_asset": prepared.get("end")})
    for k in STRENGTHS:                                                                 # S3b: only what is set, and only on a model that has the LoRA
        if r.get(k) is None or getattr(registry.get(p.model_id), "graph", None) != "wan22":
            r.pop(k, None)
    r["prompt_text"] = join_gap_words(r.get("prompt_text") or "", p.gap_words)          # D245: the words of each gap, as the model reads them
    keys = [(f, a) for f, a in sorted((prepared.get("keys") or {}).items()) if 0 < f < p.frames]
    if keys:
        from ..models import registry
        spec = registry.get(p.model_id)
        full = spec is not None and not spec.recipes.beat_strength                       # D278: held in full, and recorded so
        own = {} if full else prepared.get("strengths") or {}
        r["beats"] = [{"frame": f, "asset_id": a, "strength": 1.0 if full else own.get(f, own.get(str(f), p.key_strength))} for f, a in keys]   # D252
        r["frames"] = clip_frames(p, [f for f, _ in keys])
    return r


# ---- K2c: what each kind will give, before it runs (for the plan's costs) ---------------------------------------------------------------

PLAN_ASSET, PLAN_CLIP = "ast_plan", "clp_plan"


def _dry_redraw(ctx: Ctx, p: RedrawProps, inputs: dict[str, Value]) -> Outputs:
    meta = {k: v for k, v in inputs["picture"].meta.items() if k != "pass"}
    w, h = (p.width, p.height) if p.width and p.height else still_size(*meta.get("size", [1280, 720]))
    return {"out": Value(type="picture", asset_id=PLAN_ASSET, meta={**meta, "size": [w, h]})}


def _dry_asset(make: Callable[..., tuple[Outputs, Info]]) -> Callable[..., Outputs]:
    return lambda ctx, p, inputs: make(ctx, p, inputs, ctx.root)[0]


def _dry_to_clip(ctx: Ctx, p: Any, inputs: dict[str, Value]) -> Outputs:
    meta = {k: v for k, v in _source_meta(inputs).items() if k in ("final_id", "stage_id", "camera_id")}
    held = {f: PLAN_ASSET for f in held_keys(inputs)[0] if f > 0}
    runs = clip_told(p, picture_to_clip_recipe(p, inputs, {"start": PLAN_ASSET, "end": PLAN_ASSET if "end" in inputs else None, "keys": held}))["runs"]   # D278: as it will run
    return {"out": Value(type="clip", clip_id=PLAN_CLIP, paths=[""] * runs["frames"], meta={**meta, "rate": runs["fps"], "size": [runs["width"], runs["height"]]})}


def _dry_clip(ctx: Ctx, p: ClipFromDepthProps, inputs: dict[str, Value]) -> Outputs:
    _, w, h, frames, fps = _clip_geometry(p, inputs["guide"], ctx.variant)
    meta = {k: v for k, v in inputs["guide"].meta.items() if k in ("final_id", "stage_id", "camera_id")}
    return {"out": Value(type="clip", clip_id=PLAN_CLIP, paths=[""] * frames, meta={**meta, "rate": fps, "size": [w, h]})}


def _dry_matte(ctx: Ctx, p: MatteProps, inputs: dict[str, Value]) -> Outputs:
    return {"out": Value(type="mask", paths=[""] * len(inputs["clip"].paths), meta=dict(inputs["clip"].meta))}


def _dry_mask(ctx: Ctx, p: MaskFromDepthProps, inputs: dict[str, Value]) -> Outputs:
    return {"out": Value(type="mask", paths=[""] * len(inputs["depth"].paths), meta=dict(inputs["depth"].meta))}


def _dry_over(ctx: Ctx, p: OverProps, inputs: dict[str, Value]) -> Outputs:
    n = min(len(inputs["bg"].paths), len(inputs["fg"].paths))
    meta = dict(inputs["bg"].meta)
    return {"out": Value(type="frames", paths=[""] * n, meta=meta), "cut": Value(type="frames", paths=[""] * n, meta=meta)}


def _cheap(make: Callable[..., tuple[Outputs, Info]]) -> Callable[..., Outputs]:
    """A CPU kind that writes nothing (a pass read, a frame picked) is its own dry run."""
    return lambda ctx, p, inputs: make(ctx, p, inputs, ctx.root)[0]


# ---- A pass over frames (GPU, layer_pass over a node's frames): Post's steps as a node — K4c ------------------------------------------------
# Detail, Repair, Clean up and Creative over a sequence (D206, D207, D118): the engine's own pass (`layer_pass` with `frames`), its model the
# route's for the preset; Detail first brings the frames to the detail size (as Post grows its composition), Repair paints its area out
# of them, Creative is locked to the depth given. Face came with K4c-2; Lip-sync with PO5c-2 (D218): the shot's lines at Clay's places.

GRAPH_ID: ContextVar[str | None] = ContextVar("loom2_graph_fingerprinted", default=None)   # PO5c-2: the graph whose fingerprints are drawn (a salt reads its shot)


class VideoPassProps(_Props):
    preset: Literal["cleanup", "creative", "detail", "repair", "face", "lipsync"] = Field("detail", json_schema_extra=decl(same_as="pass.preset"))
    strength: float = Field(0.10, ge=0.02, le=0.9, json_schema_extra=decl(same_as="pass.strength"))
    words: str | None = Field(None, max_length=1000, json_schema_extra=decl(same_as="pass.words"))
    area: list[float] | None = Field(None, min_length=4, max_length=4, json_schema_extra=decl(same_as="pass.area"))
    pick: list[float] | None = Field(None, min_length=3, max_length=3, json_schema_extra=decl(same_as="pass.pick"))       # K4c-2: Face's person [x, y, frame]
    ref_asset: str | None = Field(None, json_schema_extra=decl(same_as="pass.ref_asset"))                                 # K4c-2: … made from this picture
    seed: int = Field(0, json_schema_extra=decl(same_as="i2v.seeds"))
    speaker: str | None = Field(None, max_length=80, description="Lip-sync: whose lines move the mouth — a character's name (blank: the only one "
                                "with a voiced line). The lines are the shot's, at their places on Clay's Lines lane (each as long as its voice, one after "
                                "another): a line moved on Post's lanes is not followed here — the composition's Lip-sync step follows those.",
                                json_schema_extra=decl("the lines of", placeholder="the only speaker"))   # PO5c-2 (D218)
    mouth: Literal["head", "model"] = Field("head", json_schema_extra=decl(same_as="pass.mouth"))                       # PO5c-2: AE4d's switch
    added_later: ClassVar[frozenset[str]] = frozenset({"speaker", "mouth"})   # JF3: the passes made before PO5c-2 keep their takes


def pass_model(preset: str, variant: str):
    """The pass's model, as Post's route picks it (routes/finals.py final_layer_pass) — for Face, its first step's: the pose reader (D208)."""
    from ..models import registry
    if preset in ("face", "lipsync"):                                     # PO5c-2: Lip-sync's chain starts with the same read
        spec = next((s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector") and registry.offered(s, variant)), None)
        if spec is None or not any(registry.offered(s, variant) for s in registry.animate_specs()):
            raise ValueError(f"the {'face' if preset == 'face' else 'lip-sync'} over frames needs SDPose and Wan Animate in this build")
        return spec
    if preset == "detail":
        spec = next((s for s in registry.SPECS.values() if s.recipes.detail and registry.offered(s, variant)), None)
    elif preset == "repair":
        spec = next((s for s in registry.SPECS.values() if s.recipes.repair and registry.offered(s, variant)), None)
    else:
        graph = "wan22" if preset == "cleanup" else "ltx23"
        spec = next((s for s in registry.video_specs() if s.graph == graph and registry.offered(s, variant) and (graph != "ltx23" or s.recipes.guide_lora)), None)
    if spec is None:
        raise ValueError(f"the {preset} pass's model is not in this build")
    return spec


def _frames_size(ctx: Ctx, v: Value) -> tuple[int, int]:
    size = v.meta.get("size")
    if size:
        return int(size[0]), int(size[1])
    with Image.open(files(ctx, v)[0]) as im:
        return im.size


def _pass_prepare(ctx: Ctx, p: VideoPassProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    v = inputs["frames"]
    paths = list(v.paths)
    if p.preset == "detail":                                             # the frames at the detail size (D206: Post grows to it first)
        from ..compositions import detail_size
        spec = pass_model("detail", ctx.variant)
        w, h = _frames_size(ctx, v)
        size = detail_size(w, h, int(spec.recipes.detail_px or 901120))
        if (w, h) != size:
            out = here / "in"
            shutil.rmtree(out, ignore_errors=True)
            out.mkdir(parents=True)
            paths = []
            for i, src in enumerate(files(ctx, v)):
                with Image.open(src) as im:
                    sw, sh = size
                    k = max(sw / im.width, sh / im.height)            # cover the detail frame, the least cropped (as the composition's grow)
                    big = im.convert("RGB").resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
                    x, y = (big.width - sw) // 2, (big.height - sh) // 2
                    big.crop((x, y, x + sw, y + sh)).save(out / f"{i:04d}.png")
                paths.append(rel(ctx, out / f"{i:04d}.png"))
    lines: dict[str, Any] = {}
    if p.preset in ("face", "lipsync"):                                  # D208: the person picked by a click on their head
        w, h = _frames_size(ctx, v)
        if not p.pick or not (0 <= p.pick[0] < w and 0 <= p.pick[1] < h and 0 <= p.pick[2] < max(1, len(v.paths))):
            raise ValueError("pick the person first: click their head on the frame")
    if p.preset == "lipsync":                                            # PO5c-2 (D218): the shot's lines at Clay's places
        lines = _lipsync_lines(ctx, p, here)
    if p.preset == "repair":
        w, h = _frames_size(ctx, v)
        x, y, aw, ah = p.area or (0.0, 0.0, 0.0, 0.0)
        if min(aw, w - x) < 8 or min(ah, h - y) < 8 or x < 0 or y < 0:
            raise ValueError("draw the area to repair first (at least 8 px a side, inside the picture)")
    depth = list(inputs["depth"].paths) if "depth" in inputs else None
    return {"frames": paths, "depth": depth, "rate": int(v.meta.get("rate") or 16), "into": rel(ctx, here / "out") if here.is_relative_to(ctx.root) else PLAN_INTO,
            **lines}


def _graph_of(ctx: Ctx, here: Path | None) -> str | None:
    """The graph a node belongs to: its folder's (`graphs/<gid>/<node>/`), else the backend's, else the one being fingerprinted."""
    if here is not None:
        try:
            parts = Path(here).resolve().relative_to(ctx.root.resolve()).parts
            if len(parts) >= 2 and parts[0] == "graphs":
                return parts[1]
        except ValueError:
            pass
    return getattr(ctx.backend, "gid", None) or GRAPH_ID.get()


def _lipsync_lines(ctx: Ctx, p: VideoPassProps, here: Path | None) -> dict[str, Any]:
    """PO5c-2 (D218): the speaker's voiced lines of the node's shot at Clay's places (shot_lines), their audio and length the Bin's."""
    from ..models import registry
    from ..shot_lines import speaker_lines
    from ..workspace import Workspace
    if ctx.backend is None:
        raise ValueError("Lip-sync reads the lines' voices from the Bin: run it from the app")
    if p.mouth == "head" and not any(registry.offered(s, ctx.variant) for s in registry.lipsync_specs()):
        raise ValueError("Lip-sync needs the talking-head model (S2V) in this build")
    gid = _graph_of(ctx, here)
    if not gid:
        raise ValueError("Lip-sync over frames speaks a shot's lines: this graph is no shot's")
    be = ctx.backend

    def seconds_of(aid: str) -> float | None:
        try:
            d = be.asset_record(aid).get("duration_s")
        except KeyError:
            return None
        return float(d) if d else None
    speaker, lines, left = speaker_lines(Workspace(ctx.root), gid, p.speaker, seconds_of, be.asset_path)
    return {"lines": lines, "speaker": speaker, "unvoiced": left}


def _pass_salt(ctx: Ctx, p: VideoPassProps) -> str:
    """PO5c-2: Lip-sync's fingerprint sees its shot's lines (shot_lines.salt) — the other presets none (their fingerprints as before)."""
    if p.preset != "lipsync":
        return ""
    from ..shot_lines import salt
    from ..workspace import Workspace
    return salt(Workspace(ctx.root), _graph_of(ctx, None))


def video_pass_recipe(p: VideoPassProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    spec = pass_model(p.preset, variant)
    strength = float(spec.recipes.detail_strength or 0.5) if p.preset == "detail" else p.strength   # Detail's IC-LoRA strength is its own (D206)
    r: dict[str, Any] = {"kind": "layer_pass", "preset": p.preset, "strength": strength, "model_id": spec.id, "seeds": [p.seed],
                         "scope": "below" if p.preset in ("detail", "repair") else "layer", "frames": prepared["frames"], "rate": prepared["rate"],
                         "into": prepared.get("into") or PLAN_INTO}
    if p.preset == "repair":
        r["area"] = list(p.area or [])
    if p.preset == "creative":
        r["depth"] = prepared.get("depth")
    if p.preset in ("face", "lipsync"):                                  # D208 (PO5b): the read first; its finisher queues the head batches, then the paste
        r |= {"scope": "below", "strength": 0.10, "step": {"take_id": "take_node", "stage": "read", "k": 0},
              "pick": [float(p.pick[0]), float(p.pick[1]), int(p.pick[2])] if p.pick else None, "ref_asset": p.ref_asset}
    if p.preset == "lipsync":                                            # PO5c-2 (D218): the lines the chain speaks, the mouth
        r |= {"lines": prepared.get("lines"), "speaker": prepared.get("speaker"), "mouth": p.mouth}
    if p.words and p.words.strip():
        r["prompt_text"] = p.words.strip()
    return r


def video_pass_recipes(p: VideoPassProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> list[dict[str, Any]]:
    """Every job the pass makes, for the plan's cost: one; Face's read and its head batches (finals.plan_batches); Lip-sync's read, a talking
    head per line (S2V) or the lip-sync model's mouth after the heads (PO5c-2)."""
    first = video_pass_recipe(p, inputs, prepared, variant)
    if p.preset not in ("face", "lipsync"):
        return [first]
    from ..finals import plan_batches
    animate = animate_spec(None, variant)
    n = len(prepared.get("frames") or [])
    heads = [{**first, "model_id": animate.id, "step": {"take_id": "take_node", "stage": "head", "k": k}} for k in range(len(plan_batches(max(1, n))))]
    if p.preset == "face":
        return [first, *heads]
    if p.mouth == "model":
        return [first, *heads, {**first, "model_id": animate.id, "step": {"take_id": "take_node", "stage": "mouth", "k": 0}}]
    from ..models import registry
    s2v = next((s for s in registry.lipsync_specs() if registry.offered(s, variant)), None)
    talk = [{**first, "model_id": s2v.id, "step": {"take_id": "take_node", "stage": "face_video", "k": k}} for k in range(len(prepared.get("lines") or []))] if s2v else []
    return [first, *talk, *heads]


def _pass_perform(ctx: Ctx, p: VideoPassProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    """The pass's first job, then — Face — each step its finisher queued (`next_job_id`), awaited in turn, one at a time; the last one's
    frames taken."""
    prepared = _pass_prepare(ctx, p, inputs, here)
    job = ctx.backend.run_job(video_pass_recipe(p, inputs, prepared, ctx.variant))
    jobs = [job["id"]]
    while (job.get("result") or {}).get("next_job_id"):
        job = ctx.backend.wait_job(job["result"]["next_job_id"])
        jobs.append(job["id"])
    outputs, _ = _pass_land(ctx, p, inputs, job, here)
    return outputs, {"job_ids": jobs, "seed": job.get("seed")}


def _pass_land(ctx: Ctx, p: VideoPassProps, inputs: dict[str, Value], job: dict[str, Any], here: Path) -> tuple[Outputs, Info]:
    paths = list(job["result"].get("frames") or [])                     # written into the node's own folder by the engine (`into`)
    if not paths or not all((ctx.root / x).is_file() for x in paths):
        raise ValueError("the pass left no frames")
    meta = {**{k: x for k, x in inputs["frames"].meta.items() if k in ("final_id", "stage_id", "camera_id", "layer", "rate")},
            "size": job["result"].get("size") or inputs["frames"].meta.get("size"), "seed": job.get("seed")}
    return {"out": Value(type="frames", paths=paths, meta=meta)}, {}


def _dry_pass(ctx: Ctx, p: VideoPassProps, inputs: dict[str, Value]) -> Outputs:
    v = inputs["frames"]
    meta = dict(v.meta)
    if p.preset == "detail" and v.meta.get("size"):
        from ..compositions import detail_size
        meta["size"] = list(detail_size(int(v.meta["size"][0]), int(v.meta["size"][1])))
    return {"out": Value(type="frames", paths=[""] * len(v.paths), meta=meta)}


PLAN_INTO = "graphs/grf_plan/plan/out"     # JF1 (review J1): the plan's stand-in for a node's folder, in a node folder's shape (recipes.node_folder)


def _pass_placeholders(p: VideoPassProps, inputs: dict[str, Value]) -> dict[str, Any]:
    n = len(inputs["frames"].paths)
    return {"frames": [f"plan/{i:04d}.png" for i in range(n)], "depth": [f"plan/d{i:04d}.png" for i in range(n)] if "depth" in inputs else None,
            "rate": int(inputs["frames"].meta.get("rate") or 16), "into": PLAN_INTO,
            **({"lines": [{"path": "plan/line.wav", "t_in": 0.0, "t_out": 1.0}], "speaker": p.speaker} if p.preset == "lipsync" else {})}   # PO5c-2: a line stands in


# ---- From another graph (CPU): a node's output in another graph, read where it is — K4a ---------------------------------------------------
# Post reads its shot's Draft (D204: one way, Clay → Post). Nothing is copied: the value is the other node's take, its files where they are.
# The fingerprint is that node's fingerprint now, so a change on the other side marks this one and all it feeds stale at once — before the
# other graph is rendered again; then the node says the other side is not made as it stands.

class GraphOutputProps(_Props):
    graph_id: str = Field(pattern=r"^grf_[A-Za-z0-9_]{1,40}$", description="The graph read — a shot's draft.", json_schema_extra=decl("graph"))
    node: str | None = Field(None, min_length=1, max_length=200, description="Its node whose output is read (inside a group: group/inner); blank: the graph's output.",
                             json_schema_extra=decl("node"))
    out: str = Field("out", min_length=1, max_length=40, description="Which of the node's outputs.", json_schema_extra=decl("output", more=True))


_READING: ContextVar[tuple[str, ...]] = ContextVar("loom2_graphs_reading", default=())
# the graphs being read now, outermost first — a ring of graphs reading each other is named. JF3 (review J4): per context, not per module —
# each plan and run is its own `to_thread` worker (its own copy of the context), and two reading the same draft at once saw each other's entry


def _other(ctx: Ctx, p: GraphOutputProps) -> tuple[Node, str, Any]:
    from .compile import flatten, fingerprints, held
    from .run import load_graph
    reading = _READING.get()
    if p.graph_id in reading:
        raise ValueError(f"graphs read each other in a ring: {' → '.join([*reading, p.graph_id])}")
    token = _READING.set((*reading, p.graph_id))
    try:
        try:
            g = load_graph(ctx.root, p.graph_id)
        except Exception as e:  # noqa: BLE001 — a graph gone is said, by name
            raise ValueError(f"no graph {p.graph_id}") from e
        flat = flatten(g)
        if not (p.node or g.output):                                       # a draft from before K4b names none: the starters' rule
            from .starters import output_of
            nid = output_of(flat.nodes)
        else:
            nid = p.node or g.output
        if not nid:
            raise ValueError(f"{p.graph_id} names no output — pick its node, or name the graph's output")
        n = next((x for x in flat.nodes if x.id == nid), None)
        if n is None:
            raise ValueError(f"{p.graph_id} has no node {nid}")
        fp = fingerprints(g, ctx)[nid]
    finally:
        _READING.reset(token)
    take = held(n) or next((t for t in reversed(n.takes) if t.fingerprint == fp), None)
    return n, fp, take


def _graph_output(ctx: Ctx, p: GraphOutputProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    n, _, take = _other(ctx, p)
    if take is None:
        raise ValueError(f"{n.id} of {p.graph_id} is not made as it stands — render that graph first")
    if p.out not in take.outputs:
        raise ValueError(f"{n.id} of {p.graph_id} gives no {p.out!r} (it gives {', '.join(take.outputs)})")
    v = take.outputs[p.out]
    outs: Outputs = {v.type: v}
    if v.type == "clip":                                               # a clip is also its frames
        outs["frames"] = Value(type="frames", paths=list(v.paths), meta=dict(v.meta))
    return outs, {}


def _graph_output_salt(ctx: Ctx, p: GraphOutputProps) -> str:
    return _other(ctx, p)[1]


# ---- Frames bench (CPU): a node's frames as the Frames bench made them — FB6 (D222, proto03_frames 02 §5) -----------------------------

class FramesBenchProps(_Props):
    session_id: str = Field(pattern=r"^frs_[0-9a-f]{8}$", description="The Frames bench session whose frames this node is.",
                            json_schema_extra=decl("the session"))


def _bench_session(root: Path, sid: str) -> Any:
    from types import SimpleNamespace
    from ..frames_bench import FrameStore
    s = FrameStore(SimpleNamespace(path=Path(root))).get(sid)
    if s is None:
        raise ValueError(f"the Frames session {sid} is gone")
    return s


def _frames_bench_salt(ctx: Ctx, p: FramesBenchProps) -> str:
    """The session's writes: written again, the node is stale and makes a new take."""
    try:
        s = _bench_session(ctx.root, p.session_id)
    except ValueError:
        return "frames:gone"
    return f"frames:{s.id}:{s.writes}:{s.written_at}"


def _frames_bench(ctx: Ctx, p: FramesBenchProps, inputs: dict[str, Value], here: Path) -> tuple[Outputs, Info]:
    """The session's frames as last written (its `out/`, the edit list applied), copied into the node's folder."""
    s = _bench_session(ctx.root, p.session_id)
    if not s.writes:
        raise ValueError("the bench has not written its frames back yet")
    src = Path(ctx.root) / "frames" / s.id / "out"
    out = here / "out"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    paths = []
    for i in range(s.frames):
        shutil.copy2(src / f"{i:04d}.png", out / f"{i:04d}.png")
        paths.append(rel(ctx, out / f"{i:04d}.png"))
    meta = {**{k: v for k, v in inputs["frames"].meta.items() if k in ("final_id", "stage_id", "camera_id", "layer")}, "size": list(s.size), "rate": s.rate}
    return {"out": Value(type="frames", paths=paths, meta=meta)}, {}


# ---- the catalogue ---------------------------------------------------------------------------------------------------------------------

# ---- D263 (proto04_UI UQ5): Speaking and Extend — Clay's Process's last own methods, as Draft nodes ------------------------------------
# Speaking (D88 XL, experimental): a talking clip of a picture speaking one of the shot's voiced lines (Wan 2.2 S2V, one window ≤ 4.8 s at
# 16 fps, English only — E18), the recipe Process's *Speaking* sent (routes/story.shot_lipsync). Extend (D88 XE, experimental): a clip
# continued on its own model, rate and size — its last frame the start, its last `extend_lead` frames the lead-in (LTX 9; Wan 1 = the
# start alone), as Process's *Extend ▶* (routes/clips.clip_extend). Both land as clips, the draft's like any other.

SPEAKING_WORDS = "the character speaks the line to the camera, calm, natural head motion, steady camera, soft light"


class SpeakingProps(_Props):
    line: int = Field(1, ge=1, le=64, description="Which of the shot's voiced lines it speaks, in the order Clay's Lines lane shows them (1 the first).",
                      json_schema_extra=decl("line", step=1))
    prompt_text: str = Field(SPEAKING_WORDS, description="What the picture is told besides the line it speaks.", json_schema_extra=decl("words"))
    preset: Literal["draft", "fast"] = Field("draft", description="The talking model's preset (draft: its own steps; fast: fewer).", json_schema_extra=decl("quality"))


def _speaking_spec(variant: str) -> Any:
    from ..models import registry
    spec = next((s for s in registry.lipsync_specs() if registry.offered(s, variant)), None)
    if spec is None:
        raise ValueError("Speaking needs the talking-head model (S2V) in this build")
    return spec


def _speaking_salt(ctx: Ctx, p: SpeakingProps) -> str:
    """Its fingerprint sees the shot's lines (a line voiced again, added or removed makes it stale) — as Lip-sync's (shot_lines.salt)."""
    from ..shot_lines import salt
    from ..workspace import Workspace
    return salt(Workspace(ctx.root), _graph_of(ctx, None))


def _speaking_prepare(ctx: Ctx, p: SpeakingProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    from ..story import StoryStore
    from ..workspace import Workspace
    shot, _v = _graph_shot(ctx, here)
    node = StoryStore(Workspace(ctx.root)).flow_node(shot.owner_node) if shot.owner_node else None
    voiced = [ln for ln in (node.lines if node else []) if (ln.text or "").strip() and ln.audio_asset_id]
    if not voiced:
        raise ValueError("no line of this shot is voiced yet — voice it in Clay's Lines lane first")
    if p.line > len(voiced):
        raise ValueError(f"the shot has {len(voiced)} voiced line{'s' if len(voiced) != 1 else ''}, not {p.line}")
    audio = voiced[p.line - 1].audio_asset_id
    secs = None
    if ctx.backend is not None:
        try:
            secs = float(ctx.backend.asset_record(audio).get("duration_s") or 0) or None
        except KeyError:
            raise ValueError("the line's voice is gone from the Bin — voice it again") from None
    return {"start": _asset_of(ctx, inputs["start"]), "audio": audio, "secs": secs}


def speaking_recipe(p: SpeakingProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    import math
    spec = _speaking_spec(variant)
    fps, cap = int(spec.geometry.fps or 16), int(spec.geometry.frames or 77)
    secs = float(prepared.get("secs") or 0)
    frames = min(cap, 4 * math.ceil(max(1.0, secs * fps - 1) / 4) + 1) if secs else cap
    w, h = (spec.geometry.size or [832, 480])[:2]
    return {"kind": "i2v", "model_id": spec.id, "start_asset": prepared["start"], "prompt_text": p.prompt_text, "frames": frames, "fps": fps,
            "width": w, "height": h, "preset": p.preset, "audio": {"asset_id": prepared["audio"]}}


def _dry_speaking(ctx: Ctx, p: SpeakingProps, inputs: dict[str, Value]) -> Outputs:
    spec = _speaking_spec(ctx.variant)
    meta = {k: v for k, v in _source_meta(inputs).items() if k in ("final_id", "stage_id", "camera_id")}
    w, h = (spec.geometry.size or [832, 480])[:2]
    n = int(spec.geometry.frames or 77)
    return {"out": Value(type="clip", clip_id=PLAN_CLIP, paths=[""] * n, meta={**meta, "rate": int(spec.geometry.fps or 16), "size": [w, h]})}


# ---- KY7 (D278): Clip from references — a clip of who and what some pictures show, no start picture (MiniMax H3's reference model, E91) ----
# Its settings are the I2V recipe's own where it has them. The words count the pictures (`<Picture 1>` …, the model's own way); a picture with a
# name the words do not call is told in a line before them, so what the model reads is what the plan shows (T8).

class ReferencePicture(BaseModel):
    model_config = ConfigDict(extra="forbid")
    asset_id: str
    name: str = Field("", max_length=160)


def reference_tag(i: int) -> str:
    return f"<Picture {i}>"


REFERENCE_TAG = re.compile(r"<\s*picture\s+(\d+)\s*>", re.I)
REFERENCES_MAX = 9


class ClipFromReferencesProps(_Props):
    pictures: list[ReferencePicture] = Field(default_factory=list, max_length=REFERENCES_MAX, json_schema_extra=decl(same_as="i2v.references"))
    prompt_text: str = Field("", description="What happens, where, and how the camera sees it. Name a picture where it belongs — “the woman from <Picture 1>” — "
                             "or give it a name in the list above: it is then told before the words.", json_schema_extra=decl("prompt"))
    frames: int = Field(124, ge=9, le=257, json_schema_extra=decl(same_as="i2v.frames"))
    width: int = Field(864, ge=128, le=1920, json_schema_extra=decl(same_as="i2v.width"))
    height: int = Field(480, ge=128, le=1920, json_schema_extra=decl(same_as="i2v.height"))
    reference_size: Literal["match", "max"] = Field("match", json_schema_extra=decl(same_as="i2v.reference_size"))
    steps: int | None = Field(None, ge=1, le=60, json_schema_extra=decl(same_as="i2v.steps"))
    turbo_strength: float | None = Field(None, ge=0.0, le=1.5, json_schema_extra=decl(same_as="i2v.turbo_strength"))
    seed: int = Field(0, json_schema_extra=decl(same_as="i2v.seeds"))


def _references_spec(variant: str) -> Any:
    from ..models import registry
    spec = next((s for s in registry.reference_specs() if registry.offered(s, variant)), None)
    if spec is None:
        raise ValueError("no model in this build makes a clip from reference pictures")
    return spec


def reference_words(words: str, pictures: list[Any]) -> tuple[str, list[str]]:
    """What the model reads — a line for each named picture the words do not call, then the words with the pictures' tags in the model's own
    spelling — and a note for each picture nothing is said of. A number past the last picture is refused."""
    text = REFERENCE_TAG.sub(lambda m: reference_tag(int(m.group(1))), (words or "").strip())
    called = {int(m.group(1)) for m in REFERENCE_TAG.finditer(text)}
    past = sorted(n for n in called if not 1 <= n <= len(pictures))
    if past:
        raise ValueError(f"the words call {reference_tag(past[0])}, there {'is' if len(pictures) == 1 else 'are'} {len(pictures) or 'no'} picture{'' if len(pictures) == 1 else 's'}")
    told, notes = [], []
    for i, x in enumerate(pictures, 1):
        name = x.name.strip().rstrip(".")
        if i in called:
            continue
        if name:
            told.append(f"{reference_tag(i)} shows {name}.")
        else:
            notes.append(f"picture {i} has no name and the words do not call it — the model decides what to take from it")
    return " ".join([*told, text]).strip(), notes


def clip_from_references_recipe(p: ClipFromReferencesProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    spec = _references_spec(variant)
    if not p.pictures:
        raise ValueError("pick the pictures it is made from — a person, a thing, a place")
    words, _ = reference_words(p.prompt_text, p.pictures)
    return {"kind": "i2v", "model_id": spec.id, "references": [x.model_dump() for x in p.pictures], "reference_size": p.reference_size, "prompt_text": words,
            "frames": p.frames, "fps": int(spec.geometry.fps or 24), "width": p.width, "height": p.height, "preset": "draft", "steps": p.steps,
            "turbo_strength": p.turbo_strength, "seeds": [p.seed]}


def references_told(p: ClipFromReferencesProps, r: dict[str, Any]) -> dict[str, Any]:
    said = clip_told(p, r)
    said["runs"]["words"] = r["prompt_text"]
    said["notes"] += reference_words(p.prompt_text, p.pictures)[1]
    if not r["prompt_text"].strip():
        said["notes"].append("no words yet — say what happens")
    if p.turbo_strength == 0 and (p.steps or 0) < 12:
        said["notes"].append(f"without the turbo LoRA {said['runs']['steps']} steps are few")
    return said


def _references_prepare(ctx: Ctx, p: ClipFromReferencesProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    for i, x in enumerate(p.pictures, 1):
        rec, _ = _asset_record(ctx, x.asset_id)
        if rec.get("kind") != "image":
            raise ValueError(f"picture {i} is a {rec.get('kind')}, not a picture")
    return {}


def _dry_references(ctx: Ctx, p: ClipFromReferencesProps, inputs: dict[str, Value]) -> Outputs:
    runs = references_told(p, clip_from_references_recipe(p, inputs, {}, ctx.variant))["runs"]
    return {"out": Value(type="clip", clip_id=PLAN_CLIP, paths=[""] * runs["frames"], meta={"rate": runs["fps"], "size": [runs["width"], runs["height"]]})}


def _references_as_the_shot(p: ClipFromReferencesProps, inputs: dict[str, Value]) -> tuple[Any, dict[str, Value]]:
    """proto05 4c: as long as the shot, where one is wired."""
    from ..models import registry
    time = inputs["shot"].meta.get("time") if "shot" in inputs else None
    spec = next(iter(registry.reference_specs()), None)
    if time is None or spec is None:
        return p, inputs
    return p.model_copy(update={"frames": shot_length(time, spec)[0]}), inputs


class FilmProps(_Props):
    """proto05 4c (D304): a film of the Bin as this shot's clip (D287's reader). The processor's work."""
    asset_id: str = Field("", description="The film, brought into the project.", json_schema_extra=decl("film"))
    start_s: float = Field(0.0, ge=0.0, le=36000.0, json_schema_extra=decl(same_as="film_clip.start_s"))
    whole: bool = Field(False, description="All of it from there on, however long it is; else as much as the shot is long.", json_schema_extra=decl("to its end"))
    fps: int | None = Field(None, ge=1, le=60, description="The clip's rate; blank: the shot's. The film's speed stays.", json_schema_extra=decl("rate", step=1, unit="fps"))
    size: Literal["own", "fill", "fit"] = Field("own", json_schema_extra=decl(same_as="film_clip.size"))
    w: int = Field(1920, ge=64, le=4096, json_schema_extra=decl(same_as="film_clip.w"))
    h: int = Field(1080, ge=64, le=4096, json_schema_extra=decl(same_as="film_clip.h"))
    sound: bool = Field(True, json_schema_extra=decl(same_as="film_clip.sound"))


def film_recipe(p: FilmProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    if not p.asset_id:
        raise ValueError("pick a film first")
    time = (inputs["shot"].meta.get("time") if "shot" in inputs else None) or {"frames": 120, "fps": 24}
    long = int(time["frames"]) / int(time["fps"])
    return {"kind": "film_clip", "asset_id": p.asset_id, "start_s": p.start_s, "end_s": 0.0 if p.whole else round(p.start_s + long, 4), "fps": p.fps or min(60, int(time["fps"])),
            "size": p.size, "w": p.w, "h": p.h, "sound": p.sound}


def _film_runs(ctx: Ctx, p: FilmProps, inputs: dict[str, Value]) -> tuple[dict[str, Any], list[str]]:
    """What the clip will be, from what is known of the film."""
    from ..film_clip import frame_count, frame_size
    from ..recipes import FilmClip
    r = FilmClip.model_validate(film_recipe(p, inputs, {}))
    rec, _ = _asset_record(ctx, p.asset_id)
    if rec.get("kind") != "video":
        raise ValueError("this is not a film")
    long = rec.get("duration_s") or (rec["frames"] / rec["fps"] if rec.get("frames") and rec.get("fps") else None)
    if long is not None and r.start_s >= long:
        raise ValueError(f"the film is {long:.1f} s long: it cannot begin at {r.start_s:g} s")
    asked = round((r.end_s - r.start_s) * r.fps) if r.end_s else None
    n = frame_count(r, long) or asked or r.fps
    w, h = frame_size((int(rec.get("w") or p.w), int(rec.get("h") or p.h)), r)
    notes = [f"the film ends before the shot does: {n / r.fps:.1f} s of it from there on"] if asked is not None and n < asked - 1 else []
    return {"model": "", "width": w, "height": h, "frames": n, "fps": r.fps, "seconds": round(n / r.fps, 2), "steps": None}, notes


def _dry_film(ctx: Ctx, p: FilmProps, inputs: dict[str, Value]) -> Outputs:
    r, _ = _film_runs(ctx, p, inputs)
    return {"out": Value(type="clip", clip_id=PLAN_CLIP, paths=[""] * r["frames"], meta={"rate": r["fps"], "size": [r["width"], r["height"]]})}


def _film_says(ctx: Ctx, p: FilmProps, inputs: dict[str, Value]) -> dict[str, Any]:
    runs, notes = _film_runs(ctx, p, inputs)
    return {"runs": runs, "notes": notes}


class ExtendProps(_Props):
    prompt_text: str = Field("", description="What happens next; blank: the clip's own words.", json_schema_extra=decl("words"))


def _extend_clip(ctx: Ctx, v: Value) -> Any:
    from ..clips import ClipStore
    from ..workspace import Workspace
    if not v.clip_id:
        raise ValueError("Extend continues a clip: wire a clip into it")
    c = ClipStore(Workspace(ctx.root)).get(v.clip_id)
    if c is None:
        raise ValueError(f"no clip {v.clip_id}")
    return c


def _extend_prepare(ctx: Ctx, p: ExtendProps, inputs: dict[str, Value], here: Path) -> dict[str, Any]:
    from ..models import registry
    c = _extend_clip(ctx, inputs["clip"])
    spec = registry.get(c.model_id)
    if spec is None or not spec.recipes.extend_lead:
        raise ValueError(f"{spec.label if spec else c.model_id} does not continue clips")
    if ctx.backend is None:
        raise ValueError("Extend makes the clip's last frame a picture: run it from the app")
    last = files(ctx, inputs["clip"])[-1]
    start = ctx.backend.import_file(last)["id"]
    prev = dict((c.params or {}).get("recipe") or {})
    return {"start": start, "clip_id": c.id, "model_id": c.model_id, "lead": int(spec.recipes.extend_lead), "prompt": c.prompt or "", "fps": c.fps,
            "frames": int(prev.get("frames") or c.frames), "width": int(prev.get("width") or c.w), "height": int(prev.get("height") or c.h),
            "preset": c.preset, "extra": {k: prev[k] for k in ("negative", "steps", "cfg", "shift", "size_policy") if prev.get(k) is not None}}


def extend_recipe(p: ExtendProps, inputs: dict[str, Value], prepared: dict[str, Any], variant: str = "full") -> dict[str, Any]:
    r = {"kind": "i2v", "model_id": prepared["model_id"], "start_asset": prepared["start"], "prompt_text": p.prompt_text or prepared.get("prompt") or "",
         "frames": prepared["frames"], "fps": prepared["fps"], "width": prepared["width"], "height": prepared["height"], "preset": prepared["preset"],
         "extend_from": {"clip_id": prepared["clip_id"], "lead": prepared["lead"]}}
    r.update(prepared.get("extra") or {})
    return r


def _extend_placeholders(p: ExtendProps, inputs: dict[str, Value]) -> dict[str, Any]:
    """K2c: the estimate's stand-ins — the clip's own rate, size and length from its meta; its model is read when it runs."""
    v = inputs.get("clip")
    size = (v.meta.get("size") if v is not None else None) or [832, 480]
    from ..models import registry
    i2v = registry.default_model("i2v")                                    # the build's image-to-video model stands in for the clip's own
    return {"start": PLAN_ASSET, "clip_id": PLAN_CLIP, "model_id": i2v, "lead": 1, "fps": int((v.meta.get("rate") if v else None) or 16),
            "frames": max(1, len(v.paths)) if v is not None else 33, "width": int(size[0]), "height": int(size[1]), "preset": "draft"}


def _dry_extend(ctx: Ctx, p: ExtendProps, inputs: dict[str, Value]) -> Outputs:
    v = inputs["clip"]
    return {"out": Value(type="clip", clip_id=PLAN_CLIP, paths=[""] * max(1, len(v.paths)), meta=dict(v.meta))}



KINDS: dict[str, NodeKind] = {k.name: k for k in [
    NodeKind("picture_asset", "Picture from the Bin", {}, {"out": "picture"}, AssetProps, make=_picture_asset, dry=_dry_asset(_picture_asset)),
    NodeKind("sequence_asset", "Sequence from the Bin", {}, {"out": "frames"}, AssetProps, make=_sequence_asset, dry=_dry_asset(_sequence_asset)),
    NodeKind("frames_bench", "Frames bench", {"frames": "frames"}, {"out": "frames"}, FramesBenchProps, salt=_frames_bench_salt, make=_frames_bench,
             dry=lambda ctx, p, inputs: {"out": Value(type="frames", meta=dict(inputs["frames"].meta))}, offered=False),   # FB6
    NodeKind("picture_to_clip", "Picture to clip", {"start": "picture", "end": "picture", "keys": "keys", "more_keys": "keys"}, {"out": "clip"}, PictureToClipProps, gpu=True,
             optional=frozenset({"start", "end", "keys", "more_keys"}), keyed="picture", prepare=_to_clip_prepare, recipe=picture_to_clip_recipe, land=lambda *a: _clip_land_from(*a),
             dry=_dry_to_clip, told=clip_told, placeholders=lambda p, i: {"start": PLAN_ASSET, "end": PLAN_ASSET if "end" in i else None, "keys": {f: PLAN_ASSET for f in held_keys(i)[0] if f > 0}},
             settle=_as_the_shot),
    NodeKind("keyframes", "Keyframes", {}, {"out": "keys"}, KeyframesProps, salt=_keyframes_salt, make=_keyframes,   # proto05 4b (D304)
             dry=lambda ctx, p, i: _keyframes(ctx, p, i, ctx.root, dry=True)[0]),
    NodeKind("keyframe", "Keyframe", {}, {"out": "picture"}, KeyframeProps, salt=_keyframe_salt, make=_keyframe,   # proto05 4c (D304)
             dry=lambda ctx, p, i: _keyframe(ctx, p, i, ctx.root, dry=True)[0]),
    NodeKind("shot_time", "The shot's length", {}, {"out": "keys"}, ShotTimeProps, salt=_shot_time_salt, make=_shot_time_node, dry=_cheap(_shot_time_node)),
    NodeKind("film", "A film of one's own", {"shot": "keys"}, {"out": "clip"}, FilmProps, gpu=True, optional=frozenset({"shot"}), prepare=lambda *a: {},
             recipe=film_recipe, land=lambda *a: _clip_land_from(*a), dry=_dry_film, says=_film_says),
    NodeKind("shot_keys", "Shot keys", {}, {"out": "keys"}, ShotKeysProps, salt=_shot_keys_salt, make=_shot_keys, dry=_cheap(_shot_keys)),   # D250 (KY4a)
    NodeKind("sketch_keys", "Sketch keys", {}, {"out": "keys"}, SketchKeysProps, salt=_sketch_keys_salt, make=_sketch_keys, dry=_cheap(_sketch_keys)),   # D250 (KY4b)
    NodeKind("scene_sequence", "Scene sequence", {}, {"out": "frames"}, SceneSequenceProps, salt=_scene_sequence_salt, make=_scene_sequence,
             dry=_dry_sequence),   # D250 (KY4c)
    NodeKind("scene_pass", "Scene pass", {}, {"out": "frames"}, ScenePassProps, salt=_scene_pass_salt, make=_scene_pass, dry=_cheap(_scene_pass)),
    NodeKind("frame", "Frame", {"frames": "frames"}, {"out": "picture"}, FrameProps, make=_frame, dry=_cheap(_frame)),
    NodeKind("redraw", "Redraw", {"picture": "picture", **{k: "picture" for k in OTHER_PASSES}}, {"out": "picture"}, RedrawProps, gpu=True,
             optional=frozenset(OTHER_PASSES),
             prepare=_redraw_prepare, recipe=redraw_recipe, land=_redraw_land, dry=_dry_redraw, placeholders=lambda p, i: {"picture": PLAN_ASSET}),
    NodeKind("clip_from_depth", "Clip from depth", {"start": "picture", "guide": "frames", "keys": "keys", "more_keys": "keys"}, {"out": "clip"}, ClipFromDepthProps, gpu=True,
             optional=frozenset({"start", "keys", "more_keys"}), keyed="picture", prepare=_clip_prepare, recipe=clip_from_depth_recipe, land=_clip_land, dry=_dry_clip, settle=_along_the_shot, says=_along_says,
             placeholders=lambda p, i: {"start": PLAN_ASSET, "guide": PLAN_ASSET, "keys": {f: PLAN_ASSET for f in held_keys(i)[0] if f > 0}}),
    NodeKind("animate_figure", "Animate figure", {"reference": "picture", "guide": "frames"}, {"out": "frames", "window": "frames"}, AnimateFigureProps, gpu=True,
             prepare=_figure_prepare, recipe=animate_figure_recipes, perform=_figure_perform, dry=_dry_figure,
             placeholders=lambda p, i: {"reference": PLAN_ASSET, "guide": PLAN_ASSET}),
    NodeKind("matte", "Matte", {"clip": "clip"}, {"out": "mask"}, MatteProps, gpu=True, prepare=_matte_prepare, recipe=matte_recipe,
             land=_matte_land, dry=_dry_matte),
    NodeKind("matte_performance", "Matte a performance", {"figure": "frames"}, {"out": "mask"}, MatteProps, gpu=True, prepare=_matte_prepare,
             recipe=matte_performance_recipes, perform=_matte_perform, dry=_dry_matte_performance),
    NodeKind("depth_difference", "Where the depth differs", {"depth": "frames", "bare": "frames"}, {"out": "mask"}, DepthDifferenceProps,
             make=_depth_difference, dry=_dry_two("depth_difference", "mask", "depth", "bare")),
    NodeKind("mask_union", "Union of masks", {"a": "mask", "b": "mask"}, {"out": "mask"}, NoProps, make=_mask_union, dry=_dry_two("mask_union", "mask", "a", "b")),
    NodeKind("shade", "Shade (lit over unlit)", {"picture": "frames", "lit": "frames", "unlit": "frames", "actors": "mask"}, {"out": "frames"}, ShadeProps,
             optional=frozenset({"actors"}), make=_shade, dry=lambda ctx, p, i: {"out": Value(type="frames", paths=[""] * len(i["picture"].paths), meta=dict(i["picture"].meta))}),
    NodeKind("video_pass", "A pass over frames", {"frames": "frames", "depth": "frames"}, {"out": "frames"}, VideoPassProps, gpu=True, optional=frozenset({"depth"}),
             salt=_pass_salt, prepare=_pass_prepare, recipe=video_pass_recipes, land=_pass_land, perform=_pass_perform, dry=_dry_pass, placeholders=_pass_placeholders),
    NodeKind("graph_output", "From another graph", {}, {"picture": "picture", "clip": "clip", "frames": "frames", "mask": "mask"}, GraphOutputProps,
             salt=_graph_output_salt, make=_graph_output, dry=_cheap(_graph_output)),
    NodeKind("mask_from_depth", "Mask from depth", {"depth": "frames"}, {"out": "mask"}, MaskFromDepthProps, make=_mask_from_depth, dry=_dry_mask),
    NodeKind("speaking", "Speaking (experimental)", {"start": "picture"}, {"out": "clip"}, SpeakingProps, gpu=True, salt=_speaking_salt,   # D263
             prepare=_speaking_prepare, recipe=speaking_recipe, land=lambda *a: _clip_land_from(*a), dry=_dry_speaking,
             placeholders=lambda p, i: {"start": PLAN_ASSET, "audio": PLAN_ASSET, "secs": None}),
    NodeKind("clip_from_references", "Clip from references", {"shot": "keys"}, {"out": "clip"}, ClipFromReferencesProps, gpu=True, prepare=_references_prepare,   # KY7 (D278)
             optional=frozenset({"shot"}), settle=_references_as_the_shot,
             recipe=clip_from_references_recipe, land=lambda *a: _clip_land_from(*a), dry=_dry_references, told=references_told),
    NodeKind("extend", "Extend a clip (experimental)", {"clip": "clip"}, {"out": "clip"}, ExtendProps, gpu=True,   # D263
             prepare=_extend_prepare, recipe=extend_recipe, land=lambda *a: _clip_land_from(*a), dry=_dry_extend, placeholders=_extend_placeholders),
    NodeKind("over", "Over", {"fg": "frames", "bg": "frames", "matte": "mask", "region": "mask"}, {"out": "frames", "cut": "frames"}, OverProps,
             optional=frozenset({"region"}), make=_over, dry=_dry_over),
]}


def props_of(node: Node) -> BaseModel:
    return KINDS[node.kind].props.model_validate(node.props)


def props_key(node: Node) -> str:
    """The properties as the fingerprint sees them: validated, defaults filled, so an omitted default and a written one fingerprint alike;
    a setting the kind gained later (`added_later`) only once it is set."""
    p = props_of(node)
    d = p.model_dump(by_alias=True)
    for k in getattr(type(p), "added_later", ()):                       # a kind's settings may be any model (the tests' own kinds)
        if d.get(k) == type(p).model_fields[k].default:
            d.pop(k, None)
    return json.dumps(d, sort_keys=True)


__all__ = ["KINDS", "Backend", "Ctx", "NodeKind", "animate_figure_recipes", "at_frame", "keyable_props", "value_at", "with_keys", "clip_from_depth_recipe", "figure_recipe", "guided_size", "matte_recipe", "props_of", "props_key",
           "redraw_recipe", "still_size", "picture_to_clip_recipe", "seq_len", "join_gap_words"]
