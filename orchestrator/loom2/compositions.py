"""AE1 (proto01_animate 20 §2, D114): the final shot's composition — one per final, an EffectCraft project (`finals/<id>/comp.ecproj`)
beside its record (`comp.json`), written from the final's layers and the assembly's own result (PS5e: the stack order, the contact offsets,
the composition footage the assembly wrote under `comp/`) through the EffectCraft session's commands — never the JSON, except to make the
footage paths relative, so the project directory moves as one (EffectCraft finds relative footage next to the project file; no `..`: the
composition sits at the final's root and its footage below it). An edit is an engine command; each is saved through a copy and an atomic
replace (house rule 4), and the revision counts them. *Make again* writes it from the layers afresh, dropping the edits.
K4d (D210, proto03 14): a final written from a Post graph — a layer per node of the graph's chain, each showing the node's frames where the
graph keeps them (`../../graphs/…`, relative: the project still moves as one; nothing copied); written again, each layer is found by its
node and pointed at the node's take now, its edits kept.
"""
from __future__ import annotations

import functools
import json
import os
import shutil
import time
import uuid
from functools import lru_cache
from pathlib import Path
from typing import Any

from PIL import Image
from pydantic import BaseModel, ConfigDict, Field

from .config import REPO_ROOT
from .effectcraft import EffectCraft
from .finals import Final, FinalStore
from .fsio import atomic_write_json, atomic_write_text, plain_name, read_json, unlink, utc_now
from .tools.outline import outline, resample
from .workspace import Workspace

COMPOSITION_SCHEMA_VERSION = 1
COMP_NAME = "Final"
DRAFT_KINDS = ("plate", "shadows", "figure", "prop", "footage")   # K4e: a final's draft as layers (kept from before it was made a graph)


class CompositionLayer(BaseModel):
    """The lineage: a final layer and what it became in the composition."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str                                        # the final's layer
    kind: str
    name: str
    layer: int                                     # EffectCraft's layer id
    matte: int | None = None                       # a character's matte layer (a luma track matte parented to her)
    offset_px: list[float] = Field(default_factory=lambda: [0.0, 0.0])   # D107: her contact offset, the layer's position from the centre
    size: list[int] | None = None                  # K4d: a step's frames' size as last pointed at (its scale covers the composition)
    fingerprint: str | None = None                 # K4d: the node's take it shows


class AudioLayer(BaseModel):
    """D118 (AE4b): a spoken line as an audio layer of the composition, bound to the character's layer; its timing (in, out, start) lives on
    the layer itself, placed on the lanes like a picture layer. `file` is the WAV copied under the final's folder (the project moves as one)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    layer: int                                     # EffectCraft's layer id
    final_layer: str | None = None                 # the final's layer the line belongs to (the speaker's character), None when no layer matched
    asset_id: str                                  # the Catalogue's audio asset (CN2)
    node_id: str | None = None                     # the Flow's Dialogue node and the line's index, when it came from one
    index: int | None = None
    speaker: str | None = None                     # the profile
    text: str = ""
    duration_s: float | None = None
    file: str = ""                                 # audio/<asset>.wav under the final's folder


class Composition(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = COMPOSITION_SCHEMA_VERSION
    final_id: str
    comp: str = COMP_NAME                          # the composition's name in the project
    revision: int = 0                              # edits since it was made
    effectcraft: str                               # the pinned EffectCraft version that wrote it
    assembled_at: str | None = None                # the assembly it was made from
    final_revision: int = 0                        # the final's revision it was made at (any change to the final since makes it stale)
    stale: bool = False                            # computed on read: the final changed since (assembled again, a layer re-made)
    stack: list[str] = Field(default_factory=list) # the actors far to near (the assembly's most common order)
    layers: list[CompositionLayer] = Field(default_factory=list)
    sources: dict[str, str | None] = Field(default_factory=dict)   # D118: per final layer, the take its footage shows (None: the original)
    audio: list[AudioLayer] = Field(default_factory=list)          # D118 (AE4b): the lines as audio layers
    processing: dict[str, int] = Field(default_factory=dict)       # D118 (AE4e): per processing layer (the final's record), its engine layer
    processing_jobs: dict[str, str] = Field(default_factory=dict)  # … and the job whose frames its footage shows (another job: replace)
    processing_stale: dict[str, bool] = Field(default_factory=dict)   # computed on read: the layers below changed since it was rendered
    graph_id: str | None = None                    # K4d: the Post graph it was written from
    copied_from: dict[str, Any] | None = None      # RS7a (D225): the Post whose own work was last copied in — {shot_id, final_id, revision, at}
    graph_behind: list[str] = Field(default_factory=list)   # computed on read: the graph's nodes it no longer shows as they stand (a new take,
                                                   #   a step added or gone, the draft rendered again) — written again, they come in
    size: dict[str, int] | None = None             # D206 (PO3): the Post's size when it grew past the draft's for Detail (None: the draft's)
    scale: float = 1.0                             # … how much the draft's layers were scaled when it grew (about the centre)
    clip_id: str | None = None                     # the finished shot: the last `comp_render` (the final's clip too)
    rendered_revision: int | None = None           # the revision that render saw (edits since: the clip is behind)
    render_job_id: str | None = None
    made_at: str = Field(default_factory=utc_now)
    edited_at: str = Field(default_factory=utc_now)


class CompositionSnapshot(BaseModel):
    """PO2d (D204, proto02 08 S5): the composition kept aside — before a rebuild writes over it (a new draft brought in, the layers made
    again, the composition made again, a restore) or when the author asks. `snapshots/<id>/` holds `comp.ecproj`, `comp.json` and this."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = 1
    id: str
    why: str
    made_at: str = Field(default_factory=utc_now)
    revision: int                                  # the composition's revision kept
    final_revision: int = 0
    draft_rev: int = 0                             # the draft it was made on (PO1)
    layers: int = 0


def detail_size(w: int, h: int, px: int = 901120) -> tuple[int, int]:
    """D206 (PO3, E70): the size the Post grows to for Detail — about `px` pixels (E70: ≈ 0.9 MP, 1280×704 · 1216×704), each side a multiple
    of 64 (the reference is half of it, LTX's latent grid), the draft's frame covering it with the least cropped; never smaller than the
    draft (a draft already that large keeps its size, brought to the grid)."""
    import math
    if w * h >= px:                                                   # already that large: onto the grid, up when it stays within 1.1×
        up = (-(-w // 64) * 64, -(-h // 64) * 64)
        return up if up[0] * up[1] <= px * 1.1 else (max(64, w // 64 * 64), max(64, h // 64 * 64))
    a = w / h
    best: tuple[float, int, int, int] | None = None
    h0 = int(math.sqrt(px / a)) // 64 * 64
    for H in (h0, h0 + 64):
        for W in (int(H * a) // 64 * 64, int(H * a) // 64 * 64 + 64):
            if W < 64 or H < 64 or W * H > px * 1.02:
                continue
            k = max(W / w, H / h)
            waste = (w * k * h * k - W * H) / (W * H)
            key = (round(waste, 4), -W * H, W, H)
            if best is None or key < best:
                best = key
    assert best is not None
    return best[2], best[3]


@lru_cache(maxsize=1)
def pinned_version() -> str:
    p = REPO_ROOT / "engine" / "effectcraft.pin.json"
    try:
        return str(json.loads(p.read_text(encoding="utf-8")).get("version", "?"))
    except (OSError, ValueError):
        return "?"


def relativise(text: str, root: Path, within: Path | None = None) -> str:
    """The project's footage paths under `root` made relative to it (forward slashes), the rest left as they are. K4d: with `within` (the
    project), a path elsewhere in the project too — `../../graphs/…` (EffectCraft folds `..` against the project file's folder)."""
    base = os.path.normcase(str(root.resolve())) + os.sep
    outer = os.path.normcase(str(within.resolve())) + os.sep if within is not None else None
    start = str(root.resolve())

    def rel(s: str) -> str:
        if isinstance(s, str) and os.path.normcase(s).startswith(base):
            return s[len(base):].replace("\\", "/")
        if isinstance(s, str) and outer and os.path.normcase(s).startswith(outer):
            return os.path.relpath(s, start).replace("\\", "/")
        return s

    def walk(v: Any, depth: int) -> Any:
        if isinstance(v, dict):
            out = {}
            for k, x in v.items():
                if k == "path" and depth > 0:
                    out[k] = rel(x)
                elif k == "sequence" and isinstance(x, list):
                    out[k] = [rel(s) for s in x]
                else:
                    out[k] = walk(x, depth + 1)
            return out
        if isinstance(v, list):
            return [walk(x, depth + 1) for x in v]
        return v
    return json.dumps(walk(json.loads(text), 0), indent=1)


def _held(fn: Any) -> Any:
    """Review K42: an operation on the shared EffectCraft session — open the final's project, its commands, the save — holds the session for
    its whole length: routes run in threads, and another final's open between them landed its edit in this project (saved as this one's)."""
    @functools.wraps(fn)
    def run(self: Any, f: Any, ec: Any, *a: Any, **k: Any) -> Any:
        with ec.op_lock:
            return fn(self, f, ec, *a, **k)
    return run


MATCH_EFFECT = "Levels (Individual Controls)"     # PO6b: what a match is written into (EffectCraft 0.12: out = in^(1/gamma), checked 2026-12-10)


def match_levels(src: Any, tgt: Any) -> dict[str, float]:
    """PO6b: per channel (R, G, B), the source's 2nd and 98th percentiles as input black and white, the target's as output black and
    white, and the gamma that carries the source's median onto the target's (Levels: out = in^(1/gamma)) — the Levels values by their
    parameter ids. A channel nearly flat (under 2 % of range) on either side has no blacks, middles and whites to carry: it is left as
    it is (the identity: 0 to 1, gamma 1)."""
    import numpy as np
    out: dict[str, float] = {}
    for c, name in enumerate(("red", "green", "blue")):
        s = np.asarray(src, np.float64)[..., c].ravel() / 255.0
        t = np.asarray(tgt, np.float64)[..., c].ravel() / 255.0
        sb, sm, sw = (float(v) for v in np.percentile(s, [2, 50, 98]))
        tb, tm, tw = (float(v) for v in np.percentile(t, [2, 50, 98]))
        if sw - sb < 0.02 or tw - tb < 0.02:
            out |= {f"{name}/{name}InBlack": 0.0, f"{name}/{name}InWhite": 1.0, f"{name}/{name}Gamma": 1.0,
                    f"{name}/{name}OutBlack": 0.0, f"{name}/{name}OutWhite": 1.0}
            continue
        x = min(0.99, max(0.01, (sm - sb) / (sw - sb)))
        y = min(0.99, max(0.01, (tm - tb) / (tw - tb)))
        g = min(10.0, max(0.1, float(np.log(x) / np.log(y))))
        out |= {f"{name}/{name}InBlack": round(sb, 4), f"{name}/{name}InWhite": round(sw, 4), f"{name}/{name}Gamma": round(g, 4),
                f"{name}/{name}OutBlack": round(tb, 4), f"{name}/{name}OutWhite": round(tw, 4)}
    return out


class CompositionStore:
    def __init__(self, ws: Workspace) -> None:
        self.ws = ws
        self.finals = FinalStore(ws)

    def folder(self, fid: str) -> Path:
        return self.finals.folder(fid)

    def record(self, fid: str) -> Path:
        return self.folder(fid) / "comp.json"

    def ecproj(self, fid: str) -> Path:
        return self.folder(fid) / "comp.ecproj"

    def footage(self, fid: str) -> Path:
        return self.folder(fid) / "comp"

    def get(self, f: Final) -> Composition | None:
        p = self.record(f.id)
        if not p.is_file() or not self.ecproj(f.id).is_file():
            return None
        c = Composition.model_validate(read_json(p))
        c.stale = c.final_revision != f.revision
        if f.from_graph:                                                  # K4d: what of the graph it no longer shows
            c.graph_behind = self.graph_behind(f, c)
        if f.processing:
            try:
                sigs = self.below_signatures(f, [(rec.id, rec.below) for rec in f.processing])
                c.processing_stale = {rec.id: sigs.get(rec.id) != rec.signature for rec in f.processing}
            except (OSError, ValueError, KeyError):
                c.processing_stale = {rec.id: True for rec in f.processing}
        return c

    def save(self, c: Composition) -> None:
        atomic_write_json(self.record(c.final_id), c.model_dump(exclude={"stale", "processing_stale", "graph_behind"}))

    def graph_behind(self, f: Final, c: Composition) -> list[str]:
        """K4d: the chain's nodes the composition does not show as they stand — a take other than the one shown, a node not there yet, a
        layer whose node left the chain; the graph unreadable (its bottom not made): every layer."""
        from .nodegraph.chain import chain
        try:
            now = {x.node: x for x in chain(self.ws.path, f.from_graph or "", above_draft=f.draft_kept)}
        except (OSError, ValueError, KeyError):
            return [cl.id for cl in c.layers if cl.kind == "step"] + self._unmade(f)
        shown = {cl.id: cl for cl in c.layers if cl.kind == "step"}
        out = [nid for nid, x in now.items() if nid not in shown or shown[nid].fingerprint != x.fingerprint or x.state != "done"]
        return out + [nid for nid in shown if nid not in now]

    def _unmade(self, f: Final) -> list[str]:
        """RS7b: the chain's steps never made (owed — copied in from another shot, or added and not run), top first."""
        from .nodegraph.store import GraphStore
        g = GraphStore(self.ws.path).get(f.from_graph or "")
        by = {n.id: n for n in (g.nodes if g else [])}
        out, nid, seen = [], (g.output if g else None), set()
        while nid and nid in by and nid not in seen:
            seen.add(nid)
            n = by[nid]
            if n.kind != "graph_output" and not n.takes:
                out.append(nid)
            ref = n.inputs.get("frames")
            nid = ref.node if ref else None
        return out

    # ---- D118 (AE4e): the stack below a layer, rendered apart; what it looked like ----------------------------------------
    @staticmethod
    def _comp_layers(pj: dict) -> list[dict]:
        """The composition's layer records top to bottom from the project file (the engine's `items[*].kind.layers`, the fake's `comps`)."""
        for it in (pj.get("items") or {}).values():
            kd = it.get("kind") or {}
            if kd.get("type") == "Comp":
                return list(kd.get("layers") or [])
        for comp in (pj.get("comps") or {}).values():
            return list(comp.get("layers") or [])
        return []

    @staticmethod
    def _layer_signature(pj: dict, layers: list[dict], ids: list[int], draft: int = 0) -> str:
        """What the layers `ids` look like, as one hash: each record without its volatile fields, plus its footage item's path; PO1a: and
        the draft they show (a take's frames replaced in place keep their path) — left out at 0, so the signatures made before stay."""
        import hashlib
        by_id = {int(l["id"]): l for l in layers if l.get("id") is not None}
        items = pj.get("items") or {}
        rows = []
        for i in ids:
            l = by_id.get(int(i))
            if l is None:
                rows.append({"id": int(i), "gone": True})
                continue
            rec = {k: v for k, v in l.items() if k not in ("comment", "label", "markers")}
            src = (l.get("source") or {}).get("item") if isinstance(l.get("source"), dict) else l.get("item")
            it = items.get(str(src)) if src is not None else None
            rec["_path"] = (it.get("path") or (it.get("kind") or {}).get("path")) if isinstance(it, dict) else None
            rows.append(rec)
        if draft:
            rows.append({"draft": int(draft)})
        return hashlib.sha256(json.dumps(rows, sort_keys=True, default=str).encode("utf-8")).hexdigest()[:24]

    def below_copy(self, f: Final, point: int, out: Path) -> tuple[list[int], str]:
        """A copy of the project for rendering the stack from the engine layer `point` down: every layer above it has its video switch off.
        Returns the engine layers that stay (top to bottom) and their signature. The copy sits beside the project (its footage paths are
        relative to that folder); the caller renders it and deletes it."""
        pj = read_json(self.ecproj(f.id))
        layers = self._comp_layers(pj)
        pos = next((i for i, l in enumerate(layers) if int(l.get("id", -1)) == int(point)), None)
        if pos is None:
            raise KeyError(f"the composition has no layer {point}")
        for l in layers[:pos]:
            sw = l.setdefault("switches", {})
            sw["video"] = False
        below = [int(l["id"]) for l in layers[pos:]]
        atomic_write_text(out, json.dumps(pj, indent=1))
        return below, self._layer_signature(pj, layers, below, f.draft_rev)

    def below_signatures(self, f: Final, wanted: list[tuple[str, list[int]]]) -> dict[str, str]:
        """The signature of each processing layer's stack as the project file is now (compared with the record's: stale when they differ)."""
        pj = read_json(self.ecproj(f.id))
        layers = self._comp_layers(pj)
        return {pid: self._layer_signature(pj, layers, ids, f.draft_rev) for pid, ids in wanted}

    def set_render(self, fid: str, clip_id: str, revision: int, job_id: str) -> Composition:
        """The finished shot rendered from the composition at `revision` (the `comp_render` job)."""
        p = self.record(fid)
        if not p.is_file():
            raise KeyError(f"the final {fid} has no composition")
        c = Composition.model_validate(read_json(p))
        c.clip_id, c.rendered_revision, c.render_job_id = clip_id, revision, job_id
        self.save(c)
        return c

    # ---- D206 (PO3): the Post grown for Detail ----------------------------------------------------------------------------------------------
    def post_size(self, f: Final, c: Composition) -> tuple[int, int]:
        """The Post's size: grown for Detail, else the draft's."""
        return (int(c.size["w"]), int(c.size["h"])) if c.size else (int(f.size["w"]), int(f.size["h"]))

    @staticmethod
    def _scale_layers(ec: EffectCraft, ids: list[int], k: float, centre: tuple[float, float]) -> None:
        """Layers scaled by `k` about `centre` — their position (about the centre) and their scale, each key too; a layer that refuses a
        property (a light, an audio layer) is left as it is."""
        cx, cy = centre

        def pos(v: Any) -> Any:
            return [cx + (float(v[0]) - cx) * k, cy + (float(v[1]) - cy) * k, *list(v[2:])]

        def scl(v: Any) -> Any:
            return [float(v[0]) * k, float(v[1]) * k, *list(v[2:])]
        for lid in ids:
            for path, fn in (("transform/position", pos), ("transform/scale", scl)):
                try:
                    pr = ec.tool("get_property", {"comp": COMP_NAME, "layer": lid, "path": path})
                except Exception:                                          # noqa: BLE001 — a layer without this property
                    continue
                keys = pr.get("keys") if isinstance(pr.get("keys"), list) else []
                if keys:
                    for key in keys:
                        ec.tool("set_property", {"comp": COMP_NAME, "layer": lid, "path": path, "value": fn(key["value"]), "time": float(key["time"])})
                elif isinstance(pr.get("value"), list):
                    ec.tool("set_property", {"comp": COMP_NAME, "layer": lid, "path": path, "value": fn(pr["value"])})

    def _top_layers(self, ec: EffectCraft, c: Composition, only: set[int] | None = None) -> list[int]:
        """The composition's unparented picture layers (the audio lines left out), or those of `only`."""
        audio = {a.layer for a in c.audio}
        out = []
        for l in ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or []:
            lid = int(l["id"])
            if l.get("parent") is None and lid not in audio and (only is None or lid in only):
                out.append(lid)
        return out

    def _rescale_draft(self, f: Final, ec: EffectCraft, c: Composition, layers: list[int]) -> None:
        """D206: in a Post grown for Detail, the draft's layers after a new draft came in — scaled to cover the Post again when the draft's
        size changed (k now against the draft's new size; the scale they had was against the old one)."""
        if not c.size:
            return
        k = max(c.size["w"] / f.size["w"], c.size["h"] / f.size["h"])
        if abs(k - c.scale) > 1e-6:
            self._scale_layers(ec, self._top_layers(ec, c, set(layers)), k / c.scale, (c.size["w"] / 2, c.size["h"] / 2))
            c.scale = k

    @_held
    def grow(self, f: Final, ec: EffectCraft, size: tuple[int, int]) -> Composition:
        """D206 (PO3): the Post grown to `size` for Detail — a snapshot kept first; the composition resized about its centre (the engine moves
        the unparented layers with it) and every unparented picture layer scaled by k about the new centre (position and scale, their keys),
        so the frame shows what it showed. The draft's layers then show the draft upscaled; the Detail step above them, the detail."""
        c = self._open(f, ec)
        cw, ch = self.post_size(f, c)
        W, H = int(size[0]), int(size[1])
        if (W, H) == (cw, ch):
            return c
        k = max(W / cw, H / ch)
        self.snapshot(f, ec, f"before the Post grew to {W}×{H} for Detail")
        ec.command("comp.settings", {"width": W, "height": H, "anchor": 4})
        self._scale_layers(ec, self._top_layers(ec, c), k, (W / 2, H / 2))
        c.size, c.scale = {"w": W, "h": H}, c.scale * k
        return self._edited(f, ec, c)

    # ---- PO2d (D204, proto02 08 S5): snapshots of the composition --------------------------------------------------------------------------
    SNAPSHOTS_KEPT = 20

    def snapshots_dir(self, fid: str) -> Path:
        return self.folder(fid) / "snapshots"

    def snapshots(self, fid: str) -> list[CompositionSnapshot]:
        """The composition's snapshots, newest first."""
        out = []
        for d in self.snapshots_dir(fid).glob("*"):
            meta = d / "snapshot.json"
            if d.is_dir() and meta.is_file() and (d / "comp.ecproj").is_file():
                try:
                    out.append(CompositionSnapshot.model_validate(read_json(meta)))
                except (OSError, ValueError):
                    continue
        return sorted(out, key=lambda s: s.id, reverse=True)

    @_held
    def snapshot(self, f: Final, ec: EffectCraft, why: str) -> CompositionSnapshot | None:
        """The composition as it is now (its project and its record) kept aside under `snapshots/<id>/` — before a rebuild writes over it,
        or when the author asks; the oldest beyond SNAPSHOTS_KEPT go. None when there is no composition yet. The footage frames are not
        copied: a snapshot keeps the edits, the layers and their order, not the pictures they show."""
        c = self.get(f)
        if c is None:
            return None
        sid = f"{time.time_ns():016x}_{uuid.uuid4().hex[:4]}"           # sorts by when (utc_now() is to the second: two in one second sorted at random)
        d = self.snapshots_dir(f.id) / sid
        d.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(self.ecproj(f.id), d / "comp.ecproj")
        shutil.copyfile(self.record(f.id), d / "comp.json")
        snap = CompositionSnapshot(id=sid, why=why, revision=c.revision, final_revision=c.final_revision, draft_rev=f.draft_rev,
                                   layers=len(self._comp_layers(read_json(d / "comp.ecproj"))))
        atomic_write_json(d / "snapshot.json", snap.model_dump())
        for old in self.snapshots(f.id)[self.SNAPSHOTS_KEPT:]:
            shutil.rmtree(self.snapshots_dir(f.id) / plain_name(old.id), ignore_errors=True)
        return snap

    @_held
    def restore(self, f: Final, ec: EffectCraft, sid: str) -> Composition:
        """The composition as the snapshot kept it — the one there now kept first as a snapshot of its own (a restore is undone by restoring
        that one). Its revision moves on (never back: the viewer's cache is keyed by it); steps made or dropped since come back in line with
        the final's record on the sync; the footage stays as it is now."""
        d = self.snapshots_dir(f.id) / plain_name(sid)
        if not (d / "comp.ecproj").is_file() or not (d / "comp.json").is_file():
            raise KeyError(f"no snapshot {sid}")
        now = self.get(f)
        if now is None:
            raise KeyError(f"the final {f.id} has no composition")
        self.snapshot(f, ec, "before restoring an earlier one")
        ec.project = None                                                 # let go: the file is replaced under the session
        atomic_write_text(self.ecproj(f.id), (d / "comp.ecproj").read_text(encoding="utf-8"))
        c = Composition.model_validate(read_json(d / "comp.json"))
        c.revision, c.edited_at = now.revision + 1, utc_now()
        self.save(c)
        ec.open(self.ecproj(f.id))
        # the draft as it is now (a snapshot from an earlier draft kept that draft's length, rate and size): the composition and the draft's
        # layers brought to it, the Post's grown size kept (e2e 2026-11-19: a restore across a new take rendered the old take's 9 frames of 13)
        c = self.get(f) or c
        W, H = self.post_size(f, c)
        dur = f.frames / float(f.rate)
        ec.command("comp.settings", {"width": W, "height": H, "frameRate": float(f.rate), "duration": dur})
        draft = [x for cl in c.layers if cl.kind != "processing" for x in (cl.layer, cl.matte) if x is not None]
        live = {int(l["id"]) for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        draft = [x for x in draft if x in live]
        if draft:
            ec.command("layer.timing", {"layers": draft, "start": 0.0, "in": 0.0, "out": dur})
        if not f.from_graph:                                              # K4d: a graph's steps have their own sizes (written again, they cover)
            self._rescale_draft(f, ec, c, [cl.layer for cl in c.layers if cl.kind != "processing"])
        c = self._edited(f, ec, c)
        return self._sync_processing(f, ec, c)

    # ---- making ----------------------------------------------------------------------------------
    @_held
    def make(self, f: Final, ec: EffectCraft) -> Composition:
        """The composition from the final's layers through the session: the plate; Stage's shadows as a Multiply layer; each prop with its
        alpha; each character over her matte (luma, parented to her), both moved by her contact offset; the actors in the assembly's order.
        RS6a: a final made from a take — its footage alone, the frame filled. PO2d: made again, the one there is kept as a snapshot first."""
        if self.get(f) is not None:
            self.snapshot(f, ec, "before making the composition again")
        if f.from_graph:                                                  # K4e: before from_clip — a take's final made a graph keeps its clip
            return self._make_from_graph(f, ec)
        if f.from_clip:
            return self._make_from_take(f, ec)
        if not f.assembly or f.assembly.get("stack") is None or not (self.footage(f.id) / "shadow").is_dir():
            raise ValueError("assemble the shot first: the composition is written from the assembly's result")
        w, h, rate = f.size["w"], f.size["h"], f.rate
        root = self.folder(f.id)
        by_id = {x.id: x for x in f.layers}
        offsets = {k: (float(v[0]), float(v[1])) for k, v in (f.assembly.get("offsets_px") or {}).items()}
        ec.new_project()                                              # a fresh project in the session — it holds no file until saved (K14)
        ec.command("comp.new", {"name": COMP_NAME, "width": w, "height": h, "frameRate": rate, "duration": f.frames / rate})

        def imported(first: Path) -> int:
            r = ec.command("file.import", {"paths": [str(first)], "sequence": True, "frameRate": rate})
            if r.get("errors"):
                raise ValueError(f"import {first.name}: {'; '.join(map(str, r['errors']))}")
            return int(r["items"][0])

        def added(item: int, name: str) -> int:
            lid = int(ec.command("layer.addItem", {"item": item, "time": 0})["layer"])
            ec.command("layer.rename", {"layer": lid, "name": name})
            return lid
        layers: list[CompositionLayer] = []
        plate = by_id["plate"]
        layers.append(CompositionLayer(id="plate", kind="plate", name=plate.name, layer=added(imported(FinalStore(self.ws).frames_dir(f.id, "plate") / "0000.png"), plate.name)))
        shadows = by_id["shadows"]
        sid = added(imported(self.footage(f.id) / "shadow" / "0000.png"), shadows.name)
        ec.command("layer.setBlendMode", {"layers": [sid], "mode": "Multiply"})
        layers.append(CompositionLayer(id="shadows", kind="shadows", name=shadows.name, layer=sid))
        for lid in f.assembly["stack"]:                                   # far to near: each new layer goes on top
            x = by_id[lid]
            if x.kind == "prop":
                layers.append(CompositionLayer(id=x.id, kind="prop", name=x.name, layer=added(imported(self.footage(f.id) / x.id / "0000.png"), x.name)))
                continue
            dx, dy = offsets.get(x.id, (0.0, 0.0))
            matte = added(imported(self.footage(f.id) / f"{x.id}_matte" / "0000.png"), f"{x.name} · matte")
            fig = added(imported(FinalStore(self.ws).frames_dir(f.id, x.id) / "0000.png"), x.name)
            ec.command("layer.setTrackMatte", {"layer": fig, "matte": matte, "kind": "luma"})
            for l in (fig, matte):
                ec.tool("set_property", {"layer": l, "path": "transform/position", "value": [w / 2 + dx, h / 2 + dy]})
            ec.command("layer.setParent", {"layers": [matte], "parent": fig})   # drag her and her matte follows
            layers.append(CompositionLayer(id=x.id, kind="figure", name=x.name, layer=fig, matte=matte, offset_px=[dx, dy]))
        c = Composition(final_id=f.id, effectcraft=pinned_version(), assembled_at=f.assembled_at, final_revision=f.revision, stack=list(f.assembly["stack"]),
                        layers=layers, sources={x.id: x.source for x in f.layers})
        self._write(f, ec, c, save_as=True)
        self.save(c)
        return c

    def _make_from_take(self, f: Final, ec: EffectCraft) -> Composition:
        """RS6a (PG12): the composition of a One pass, image-to-video or Speaking take — one footage layer over the whole frame, for the
        passes, the effects, the voice and the output the layered shots have."""
        w, h, rate = f.size["w"], f.size["h"], f.rate
        first = FinalStore(self.ws).frames_dir(f.id, "footage") / "0000.png"
        if not first.is_file():
            raise ValueError("the take's frames are missing from the final")
        ec.new_project()
        ec.command("comp.new", {"name": COMP_NAME, "width": w, "height": h, "frameRate": rate, "duration": f.frames / rate})
        r = ec.command("file.import", {"paths": [str(first)], "sequence": True, "frameRate": rate})
        if r.get("errors"):
            raise ValueError(f"import the take: {'; '.join(map(str, r['errors']))}")
        name = f.layers[0].name if f.layers else "the take"
        lid = int(ec.command("layer.addItem", {"item": int(r["items"][0]), "time": 0})["layer"])
        ec.command("layer.rename", {"layer": lid, "name": name})
        c = Composition(final_id=f.id, effectcraft=pinned_version(), assembled_at=f.assembled_at, final_revision=f.revision, stack=[],
                        layers=[CompositionLayer(id="footage", kind="footage", name=name, layer=lid)], sources={})
        self._write(f, ec, c, save_as=True)
        self.save(c)
        return c

    # ---- K4d (D210): the composition from the Post graph ---------------------------------------------------------------------------------
    def _step_first(self, f: Final, lid: str) -> tuple[Path, tuple[int, int]]:
        """A step layer's first frame where its graph keeps it, and the frames' size."""
        d = FinalStore(self.ws).frames_dir(f.id, lid)
        files = sorted(d.glob("*.png"))
        if not files:
            raise ValueError(f"the frames of {lid} are gone from {d.relative_to(self.ws.path).as_posix()} — run Post again")
        with Image.open(files[0]) as im:
            return files[0], (int(im.size[0]), int(im.size[1]))

    @staticmethod
    def _cover(W: int, H: int, size: tuple[int, int] | list[int]) -> float:
        return max(W / float(size[0]), H / float(size[1]))

    def _step_placed(self, ec: EffectCraft, lid: int, k: float, W: int, H: int, dur: float) -> None:
        """A step's new layer: in the middle, scaled to cover the composition, over its own length."""
        ec.tool("set_property", {"layer": lid, "path": "transform/position", "value": [W / 2, H / 2]})
        if abs(k - 1.0) > 1e-6:
            ec.tool("set_property", {"layer": lid, "path": "transform/scale", "value": [100.0 * k, 100.0 * k]})
        ec.command("layer.timing", {"layers": [lid], "start": 0.0, "in": 0.0, "out": dur})

    def _step_imported(self, ec: EffectCraft, first: Path, rate: int, name: str, index: int | None = None) -> int:
        r = ec.command("file.import", {"paths": [str(first)], "sequence": True, "frameRate": rate})
        if r.get("errors"):
            raise ValueError(f"import {name}: {'; '.join(map(str, r['errors']))}")
        lid = int(ec.command("layer.addItem", {"item": int(r["items"][0]), "time": 0, **({"index": int(index)} if index else {})})["layer"])
        ec.command("layer.rename", {"layer": lid, "name": name})
        return lid

    def _make_from_graph(self, f: Final, ec: EffectCraft) -> Composition:
        """K4d: the composition of a final written from a Post graph — a layer per step, the draft at the bottom, each one's footage its
        node's frames where the graph keeps them; the composition the size of the graph's output (Detail grows it: the layers below are
        scaled to cover it)."""
        if f.draft_kept:
            raise ValueError("this composition's draft is still the layers from before — use the draft graph's output first, then make it again")
        firsts = [(x, *self._step_first(f, x.id)) for x in f.layers]
        W, H = firsts[-1][2]
        rate = f.rate
        ec.new_project()
        ec.command("comp.new", {"name": COMP_NAME, "width": W, "height": H, "frameRate": rate, "duration": f.frames / rate})
        layers: list[CompositionLayer] = []
        for x, first, size in firsts:                                     # bottom first: each new layer goes on top
            lid = self._step_imported(ec, first, rate, x.name)
            self._step_placed(ec, lid, self._cover(W, H, size), W, H, x.frames_done / float(rate))
            layers.append(CompositionLayer(id=x.id, kind="step", name=x.name, layer=lid, size=[size[0], size[1]], fingerprint=None))
        c = Composition(final_id=f.id, effectcraft=pinned_version(), assembled_at=f.assembled_at, final_revision=f.revision, stack=[], layers=layers,
                        sources={}, graph_id=f.from_graph, size={"w": W, "h": H})
        self._fingerprints(f, c)
        self._write(f, ec, c, save_as=True)
        self.save(c)
        c.graph_behind = self.graph_behind(f, c)
        return c

    def _fingerprints(self, f: Final, c: Composition) -> None:
        """The takes the layers show, as the chain names them now (the final was just brought up to it)."""
        from .nodegraph.chain import chain
        try:
            fps = {x.node: x.fingerprint for x in chain(self.ws.path, f.from_graph or "", above_draft=f.draft_kept)}
        except (OSError, ValueError, KeyError):
            return
        for cl in c.layers:
            if cl.kind == "step" and cl.id in fps:
                cl.fingerprint = fps[cl.id]

    @_held
    def regraph(self, f: Final, ec: EffectCraft, rebase: bool = False) -> Composition:
        """K4d: the composition brought up to its Post graph (the final brought up first: FinalStore.set_graph) — each step's layer found by
        its node and its footage pointed at the node's frames now (`replaceFootage` keeps the layer's transforms, masks, effects and keys),
        scaled when its frames' size changed; a step new to the chain added right above the step below it; a layer whose node left the chain
        taken out; the layers added by hand, the processing layers and the lines stay. The composition takes the output's size (everything
        scaled about the centre when it changes) and the draft's rate and length. A snapshot is kept first. K4e: a final whose draft is
        still its layers from before keeps them (a step new to the chain with none below goes right above them); with `rebase` (the final
        already brought up: FinalStore.set_graph) they are taken out and the draft graph's output goes in at the bottom."""
        self.snapshot(f, ec, "before the Post graph came in again" if not rebase else "before the draft graph's output took the old layers' place")
        c = self._open(f, ec)
        rate = f.rate
        dur = f.frames / float(rate)
        if rebase:                                                            # K4e: the draft's layers from before go (a figure's matte with her)
            gone = [x for cl in c.layers if cl.kind in DRAFT_KINDS for x in (cl.layer, cl.matte) if x is not None]
            live = {int(l["id"]) for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
            if [x for x in gone if x in live]:
                ec.command("layer.select", {"layers": [x for x in gone if x in live]})
                ec.command("edit.clear", {})
            c.layers = [cl for cl in c.layers if cl.kind not in DRAFT_KINDS]
            c.sources, c.stack = {}, []
        steps = [x for x in f.layers if x.kind == "step"]
        firsts = {x.id: (x, *self._step_first(f, x.id)) for x in steps}
        cw, ch = self.post_size(f, c)
        W, H = firsts[steps[-1].id][2] if steps and not f.draft_kept else (cw, ch)   # K4e: a kept draft keeps the composition's size
        kc = 1.0
        if (W, H) != (cw, ch):
            kc = max(W / cw, H / ch)
            ec.command("comp.settings", {"width": W, "height": H, "frameRate": float(rate), "duration": dur, "anchor": 4})
            self._scale_layers(ec, self._top_layers(ec, c), kc, (W / 2, H / 2))
        else:
            ec.command("comp.settings", {"frameRate": float(rate), "duration": dur})
        kept: list[CompositionLayer] = []
        for cl in c.layers:
            if cl.kind != "step":
                kept.append(cl)
                continue
            got = firsts.get(cl.id)
            if got is None:                                                   # its node left the chain: its layer goes
                ec.command("layer.select", {"layers": [cl.layer]})
                ec.command("edit.clear", {})
                continue
            x, first, size = got
            item = self.item_of(f, c, cl.id)
            if item is None:
                raise KeyError(f"the composition has no footage for the step {cl.id}")
            ec.command("file.replaceFootage", {"item": item, "path": str(first), "sequence": True})
            ec.command("file.interpretFootage", {"items": [item], "frameRate": float(rate)})
            was = self._cover(cw, ch, cl.size or size) * kc                    # its scale as it covers the composition now
            k = self._cover(W, H, size)
            if abs(k / was - 1.0) > 1e-6:
                self._scale_layers(ec, [cl.layer], k / was, (W / 2, H / 2))
            ec.command("layer.timing", {"layers": [cl.layer], "start": 0.0, "in": 0.0, "out": x.frames_done / float(rate)})
            kept.append(cl.model_copy(update={"name": x.name, "size": [size[0], size[1]]}))
        engine = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        have = {cl.id: cl for cl in kept if cl.kind == "step"}
        order = [x.id for x in steps]
        for i, nid in enumerate(order):                                       # bottom first: a new step goes right above the step below it
            if nid in have:
                continue
            x, first, size = firsts[nid]
            below = next((have[order[j]] for j in range(i - 1, -1, -1) if order[j] in have), None)
            drafts = [engine[cl.layer]["index"] for cl in kept if cl.kind in DRAFT_KINDS and cl.layer in engine and engine[cl.layer].get("index")]
            index = engine.get(below.layer, {}).get("index") if below is not None else min(drafts) if drafts else len(engine) + 1   # none below: over the kept draft, else the bottom
            lid = self._step_imported(ec, first, rate, x.name, int(index) if index else None)
            self._step_placed(ec, lid, self._cover(W, H, size), W, H, x.frames_done / float(rate))
            have[nid] = CompositionLayer(id=nid, kind="step", name=x.name, layer=lid, size=[size[0], size[1]])
            kept.append(have[nid])
            engine = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        c.layers = [cl for cl in kept if cl.kind in DRAFT_KINDS] + [have[nid] for nid in order] + [cl for cl in kept if cl.kind not in DRAFT_KINDS + ("step",)]
        c.size, c.graph_id = {"w": W, "h": H}, f.from_graph
        self._fingerprints(f, c)
        c = self._edited(f, ec, c)
        c.final_revision, c.stale, c.assembled_at = f.revision, False, f.assembled_at
        self.save(c)
        ec.project = None                                                 # read afresh
        ec.open(self.ecproj(f.id))
        c.graph_behind = self.graph_behind(f, c)
        return c

    def _write(self, f: Final, ec: EffectCraft, c: Composition, save_as: bool = False) -> None:
        """The session's project to `comp.ecproj`: a copy to a temp name, its footage paths made relative, then the atomic replace; the
        session then holds the written file."""
        root, final = self.folder(f.id), self.ecproj(f.id)
        tmp = root / f"comp.ecproj.{uuid.uuid4().hex[:8]}.tmp"        # review K42: a name of its own per write
        if save_as:
            ec.tool("save_project", {"path": str(tmp)})
        else:
            ec.save_copy(tmp)
        text = relativise(tmp.read_text(encoding="utf-8"), root, self.ws.path)
        atomic_write_text(final, text)
        unlink(tmp, missing_ok=True)
        if save_as:
            ec.project = None                                             # the session saved the temp name: hold the real file instead
            ec.open(final)

    # ---- D118 (AE4a): the layer's footage swapped for a take ---------------------------------------
    def item_of(self, f: Final, c: Composition, layer_id: str, matte: bool = False) -> int | None:
        """The footage item behind a layer's engine layer (or, with `matte`, behind a character's matte layer), read from the project file's
        composition (its layers name their source item)."""
        cl = next((x for x in c.layers if x.id == layer_id), None)
        if cl is None or (matte and cl.matte is None):
            return None
        want = cl.matte if matte else cl.layer
        try:
            pj = read_json(self.ecproj(f.id))
        except (OSError, ValueError):
            return None
        for it in (pj.get("items") or {}).values():
            kd = it.get("kind") or {}
            if kd.get("type") != "Comp":
                continue
            for l in kd.get("layers") or []:
                if l.get("id") == want and (l.get("source") or {}).get("type") == "Footage":
                    return int(l["source"]["item"])
        for comp in (pj.get("comps") or {}).values():                     # the fake's flat form: a layer names its item
            for l in comp.get("layers") or []:
                if l.get("id") == want and l.get("item") is not None:
                    return int(l["item"])
        return None

    def matte_footage(self, f: Final, layer_id: str, take_id: str | None) -> Path:
        """D118 (AE4c): the composition footage of a character's matte for a source — the take's `matte_comp/` when the pass changed her
        silhouette (the face pass), else the assembly's `comp/<layer>_matte/`."""
        if take_id:
            d = FinalStore(self.ws).pass_dir(f.id, layer_id, f"passes/{take_id}/matte_comp")
            if len(list(d.glob("*.png"))) == f.frames:
                return d
        return self.footage(f.id) / f"{layer_id}_matte"

    @_held
    def set_source(self, f: Final, ec: EffectCraft, layer_id: str, take_id: str | None) -> Composition:
        """The layer's footage item replaced by the take's frames (or its original frames): `file.replaceFootage` keeps the layer's
        transforms, masks, effects and keys; `file.interpretFootage` keeps the rate. One save; the composition stays fresh to the final."""
        c = self._open(f, ec)
        item = self.item_of(f, c, layer_id)
        if item is None:
            raise KeyError(f"the composition has no footage for the layer {layer_id}")
        store = FinalStore(self.ws)
        d = store.pass_dir(f.id, layer_id, f"passes/{take_id}") if take_id else store.pass_dir(f.id, layer_id, "frames")
        first = d / "0000.png"
        if not first.is_file():
            raise ValueError(f"no frames for {layer_id} under {d.name}")
        ec.command("file.replaceFootage", {"item": item, "path": str(first), "sequence": True})
        ec.command("file.interpretFootage", {"items": [item], "frameRate": float(f.rate)})
        mitem = self.item_of(f, c, layer_id, matte=True)
        if mitem is not None:                                             # AE4c: her matte follows the source (the face pass changes her silhouette)
            mfirst = self.matte_footage(f, layer_id, take_id) / "0000.png"
            if mfirst.is_file():
                ec.command("file.replaceFootage", {"item": mitem, "path": str(mfirst), "sequence": True})
                ec.command("file.interpretFootage", {"items": [mitem], "frameRate": float(f.rate)})
        c.sources[layer_id] = take_id
        c = self._edited(f, ec, c)
        c.final_revision = f.revision                                 # the swap is the final's own change: not stale
        c.stale = False
        self.save(c)
        return c

    # ---- PO1a (D204): the draft brought in again ---------------------------------------------------
    @_held
    def redraft(self, f: Final, ec: EffectCraft) -> Composition:
        """A take's composition after its final took the shot's new take (FinalStore.redraft): the composition's size, rate and length the
        new take's (`comp.settings`: the frame resized about its centre), the footage item pointed at the replaced frames (`replaceFootage`
        keeps the layer's transforms, masks, effects and keys), the footage layer stretched over the new length; everything above it stays.
        The session reopens the project, so no frame of the old take is served from its cache."""
        c = self._open(f, ec)                                             # PO2d: the route keeps a snapshot before the frames are swapped
        cl = next((x for x in c.layers if x.id == "footage"), None)
        item = self.item_of(f, c, "footage")
        if cl is None or item is None:
            raise KeyError("the composition has no footage layer")
        dur = f.frames / float(f.rate)
        if c.size:                                                        # D206: a Post grown for Detail keeps its size
            ec.command("comp.settings", {"frameRate": float(f.rate), "duration": dur})
        else:
            ec.command("comp.settings", {"width": int(f.size["w"]), "height": int(f.size["h"]), "frameRate": float(f.rate), "duration": dur})
        first = FinalStore(self.ws).pass_dir(f.id, "footage", "frames") / "0000.png"
        ec.command("file.replaceFootage", {"item": item, "path": str(first), "sequence": True})
        ec.command("file.interpretFootage", {"items": [item], "frameRate": float(f.rate)})
        ec.command("layer.timing", {"layers": [cl.layer], "start": 0.0, "in": 0.0, "out": dur})
        c.sources["footage"] = None
        self._rescale_draft(f, ec, c, [cl.layer])
        c = self._edited(f, ec, c)
        c.final_revision = f.revision
        c.stale = False
        c.assembled_at = f.assembled_at
        self.save(c)
        ec.project = None                                                 # read the project afresh: the old take's frames shared its path
        ec.open(self.ecproj(f.id))
        return c

    @_held
    def relayer(self, f: Final, ec: EffectCraft) -> Composition:
        """PO1b (D204): a layered composition after its build was made again and assembled — every layer's footage pointed at its new
        frames (the plate, the shadows, each prop, each character and her matte; `replaceFootage` keeps the edits on them), a character moved
        by the change of her contact offset (the author's own move kept), a layer of the scene that is new added in the assembly's order, a
        layer gone taken out; the processing layers and the lines stay. The size, rate and length follow the build."""
        if not f.assembled_at or not f.assembly or f.assembly.get("stack") is None or not (self.footage(f.id) / "shadow").is_dir():
            raise ValueError("assemble the shot first: the new build comes in from the assembly's result")
        self.snapshot(f, ec, "before the rebuilt layers came in")
        c = self._open(f, ec)
        store = FinalStore(self.ws)
        w, h, rate = f.size["w"], f.size["h"], f.rate
        dur = f.frames / float(rate)
        if c.size:                                                        # D206: a Post grown for Detail keeps its size
            ec.command("comp.settings", {"frameRate": float(rate), "duration": dur})
        else:
            ec.command("comp.settings", {"width": int(w), "height": int(h), "frameRate": float(rate), "duration": dur})
        k = max(c.size["w"] / w, c.size["h"] / h) if c.size else 1.0        # the draft's layers' scale in the Post (1 unless grown)
        W, H = self.post_size(f, c)
        by_id = {x.id: x for x in f.layers}
        offsets = {k: (float(v[0]), float(v[1])) for k, v in (f.assembly.get("offsets_px") or {}).items()}

        def point(item: int | None, first: Path) -> None:
            if item is None or not first.is_file():
                return
            ec.command("file.replaceFootage", {"item": item, "path": str(first), "sequence": True})
            ec.command("file.interpretFootage", {"items": [item], "frameRate": float(rate)})

        def gone(*layers: int | None) -> None:
            ids = [x for x in layers if x is not None]
            if ids:
                ec.command("layer.select", {"layers": ids})
                ec.command("edit.clear", {})

        kept: list[CompositionLayer] = []
        for cl in c.layers:
            if cl.kind == "processing":
                kept.append(cl)
                continue
            x = by_id.get(cl.id)
            if x is None:                                                     # gone from the scene: its layer (and her matte) goes
                gone(cl.layer, cl.matte)
                continue
            if cl.kind == "plate":
                point(self.item_of(f, c, cl.id), store.frames_dir(f.id, "plate") / "0000.png")
            elif cl.kind == "shadows":
                point(self.item_of(f, c, cl.id), self.footage(f.id) / "shadow" / "0000.png")
            elif cl.kind == "prop":
                point(self.item_of(f, c, cl.id), self.footage(f.id) / cl.id / "0000.png")
            elif cl.kind == "figure":
                point(self.item_of(f, c, cl.id), store.frames_dir(f.id, cl.id) / "0000.png")
                point(self.item_of(f, c, cl.id, matte=True), self.matte_footage(f, cl.id, x.source) / "0000.png")
                nx, ny = offsets.get(cl.id, (0.0, 0.0))
                dx, dy = (nx - cl.offset_px[0]) * k, (ny - cl.offset_px[1]) * k
                if dx or dy:                                                   # her matte is parented to her: it follows
                    ec.command("layer.nudge", {"layers": [cl.layer], "x": dx, "y": dy})
                cl = cl.model_copy(update={"offset_px": [nx, ny], "name": x.name})
            ec.command("layer.timing", {"layers": [cl.layer] + ([cl.matte] if cl.matte is not None else []), "start": 0.0, "in": 0.0, "out": dur})
            c.sources[cl.id] = x.source
            kept.append(cl)
        have = {cl.id for cl in kept}
        self._rescale_draft(f, ec, c, [cl.layer for cl in kept if cl.kind != "processing"])   # D206: before the new ones (placed at the new scale)
        engine = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        stack = list(f.assembly["stack"])

        def imported(first: Path) -> int:
            r = ec.command("file.import", {"paths": [str(first)], "sequence": True, "frameRate": rate})
            if r.get("errors"):
                raise ValueError(f"import {first.name}: {'; '.join(map(str, r['errors']))}")
            return int(r["items"][0])

        def added(item: int, name: str, above: int | None) -> int:
            index = engine.get(above, {}).get("index") if above is not None else None
            lid = int(ec.command("layer.addItem", {"item": item, "time": 0, **({"index": int(index)} if index else {})})["layer"])
            ec.command("layer.rename", {"layer": lid, "name": name})
            return lid
        for k, lid in enumerate(stack):                                       # far to near: a new actor goes right above the nearest one below it
            if lid in have:
                continue
            x = by_id[lid]
            below = next((cl for j in range(k - 1, -1, -1) for cl in kept if cl.id == stack[j]), None) or next((cl for cl in kept if cl.kind == "shadows"), None)
            above = below.layer if below else None
            if x.kind == "prop":
                kept.append(CompositionLayer(id=x.id, kind="prop", name=x.name, layer=added(imported(self.footage(f.id) / x.id / "0000.png"), x.name, above)))
                continue
            dx, dy = offsets.get(x.id, (0.0, 0.0))
            matte = added(imported(self.matte_footage(f, x.id, x.source) / "0000.png"), f"{x.name} · matte", above)
            fig = added(imported(store.frames_dir(f.id, x.id) / "0000.png"), x.name, above)
            ec.command("layer.setTrackMatte", {"layer": fig, "matte": matte, "kind": "luma"})
            for lyr in (fig, matte):
                ec.tool("set_property", {"layer": lyr, "path": "transform/position", "value": [W / 2 + dx * k, H / 2 + dy * k]})
                if k != 1.0:
                    ec.tool("set_property", {"layer": lyr, "path": "transform/scale", "value": [100.0 * k, 100.0 * k]})
            ec.command("layer.setParent", {"layers": [matte], "parent": fig})
            kept.append(CompositionLayer(id=x.id, kind="figure", name=x.name, layer=fig, matte=matte, offset_px=[dx, dy]))
            c.sources[x.id] = x.source
        c.layers, c.stack = kept, stack
        c = self._edited(f, ec, c)
        c.final_revision, c.stale, c.assembled_at = f.revision, False, f.assembled_at
        self.save(c)
        ec.project = None                                                 # read afresh: the new frames share the old ones' paths
        ec.open(self.ecproj(f.id))
        return c

    # ---- D118 (AE4b): the line as an audio layer -------------------------------------------------
    @_held
    def add_audio(self, f: Final, ec: EffectCraft, src: Path, meta: dict[str, Any], t: float, name: str) -> Composition:
        """The line's WAV copied under the final's folder, imported and added as a layer at `t` (its In point), named for the character and
        the line, recorded with what it is; one save."""
        c = self._open(f, ec)
        d = self.folder(f.id) / "audio"
        d.mkdir(parents=True, exist_ok=True)
        dst = d / f"{meta['asset_id']}{src.suffix.lower() or '.wav'}"
        if not dst.is_file():
            shutil.copyfile(src, dst)
        r = ec.command("file.import", {"paths": [str(dst)]})
        if r.get("errors") or not r.get("items"):
            raise ValueError(f"import {dst.name}: {'; '.join(map(str, r.get('errors') or ['no item']))}")
        lid = int(ec.command("layer.addItem", {"item": int(r["items"][0]), "time": float(t)})["layer"])
        ec.command("layer.rename", {"layer": lid, "name": name})
        c.audio.append(AudioLayer(layer=lid, file=f"audio/{dst.name}", **{k: v for k, v in meta.items() if k in ("final_layer", "asset_id", "node_id", "index", "speaker", "text", "duration_s")}))
        return self._edited(f, ec, c)

    @_held
    def add_layer(self, f: Final, ec: EffectCraft, kind: str, above: int | None = None, *, color: str | None = None, name: str | None = None,
                  src: Path | None = None, asset_id: str | None = None, layer: int | None = None) -> tuple[int, Composition]:
        """PO2b (D204, proto02 08 S2 · R4): a layer added by hand — an adjustment layer (its effects colour everything below it), a solid, a
        still or a clip from the Bin (copied under the final's `added/`, so the project moves as one), or a duplicate of a layer — placed
        right above `above` (the top of the stack when none). Not a part of the draft: refreshing the draft never touches it; its own
        layer to hide, mask, key, grade. One save."""
        c = self._open(f, ec)
        engine = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        if above is not None and above not in engine:
            raise KeyError(f"the composition has no layer {above}")
        if above is None and engine:
            above = min(engine, key=lambda x: int(engine[x].get("index") or 0))
        if kind in ("adjustment", "solid"):
            if above is not None:
                ec.command("layer.select", {"layers": [above]})              # the engine inserts a new solid above the selected layer
            params: dict[str, Any] = {"name": name} if name else {}
            if kind == "solid":
                params["color"] = color or "#000000"
            lid = int(ec.command("layer.newAdjustment" if kind == "adjustment" else "layer.newSolid", params)["layer"])
        elif kind == "duplicate":
            if layer is None or layer not in engine:
                raise KeyError(f"the composition has no layer {layer}")
            made = ec.command("edit.duplicate", {"layers": [layer]})
            ids = made if isinstance(made, list) else (made or {}).get("layers") or []
            if not ids:
                raise ValueError("the layer was not duplicated")
            lid = int(ids[0])
        elif kind in ("still", "clip"):
            if src is None or not src.is_file():
                raise ValueError("the picture's file is not there")
            d = self.folder(f.id) / "added"
            d.mkdir(parents=True, exist_ok=True)
            dst = d / f"{plain_name(asset_id or src.stem)}{src.suffix.lower()}"
            if not dst.is_file():
                shutil.copyfile(src, dst)
            r = ec.command("file.import", {"paths": [str(dst)], "sequence": False})
            if r.get("errors") or not r.get("items"):
                raise ValueError(f"import {dst.name}: {'; '.join(map(str, r.get('errors') or ['no item']))}")
            index = engine[above].get("index") if above is not None else None
            lid = int(ec.command("layer.addItem", {"item": int(r["items"][0]), "time": 0, **({"index": int(index)} if index else {})})["layer"])
            if name:
                ec.command("layer.rename", {"layer": lid, "name": name})
        else:
            raise ValueError("a layer by hand is an adjustment layer, a solid, a still, a clip or a duplicate")
        return lid, self._edited(f, ec, c)

    @_held
    def remove_audio(self, f: Final, ec: EffectCraft, layer: int) -> Composition:
        """The audio layer taken out of the composition (selected, cleared) and off the record; the WAV stays for another attach."""
        c = self._open(f, ec)
        if not any(a.layer == layer for a in c.audio):
            raise KeyError(f"the composition has no audio layer {layer}")
        ec.command("layer.select", {"layers": [layer]})
        ec.command("edit.clear", {})
        c.audio = [a for a in c.audio if a.layer != layer]
        return self._edited(f, ec, c)

    def audio_timing(self, f: Final, c: Composition) -> list[dict[str, Any]]:
        """Every audio layer with its In, Out and start in seconds, read from the project file (the engine's ticks, or the fake's seconds):
        the samples from `in - start` to `out - start` of the file play at `in`…`out` of the shot."""
        try:
            pj = read_json(self.ecproj(f.id))
        except (OSError, ValueError):
            return []
        secs = max(1e-6, f.frames / float(f.rate or 16))
        out: list[dict[str, Any]] = []
        comp_layers: dict[int, dict] = {}
        scale = 1.0
        for it in (pj.get("items") or {}).values():
            kd = it.get("kind") or {}
            if kd.get("type") == "Comp":
                scale = float(kd.get("duration") or 0) / secs or 1.0            # ticks per second
                for l in kd.get("layers") or []:
                    comp_layers[int(l["id"])] = {"in": l.get("in_point", 0) / scale, "out": l.get("out_point", 0) / scale, "start": l.get("start_time", 0) / scale}
        if not comp_layers:
            for comp in (pj.get("comps") or {}).values():
                for l in comp.get("layers") or []:
                    comp_layers[int(l["id"])] = {"in": float(l.get("in", 0)), "out": float(l.get("out", 0)), "start": float(l.get("start", 0))}
        for a in c.audio:
            tl = comp_layers.get(a.layer)
            if tl is None:
                continue
            out.append({**a.model_dump(), **tl, "path": str(self.folder(f.id) / a.file)})
        return out

    @_held
    def sync_sources(self, f: Final, ec: EffectCraft) -> Composition:
        """Every layer whose source moved on the final (a pass landed, a take chosen) swapped in the composition; AE4e: the final's
        processing layers brought in (imported and added right above their layer), replaced when run again, taken out when dropped."""
        c = self._open(f, ec)
        for x in f.layers:
            if any(cl.id == x.id for cl in c.layers) and c.sources.get(x.id) != x.source:
                c = self.set_source(f, ec, x.id, x.source)
        return self._sync_processing(f, ec, c)

    def _place_widened(self, f: Final, ec: EffectCraft, c: Composition, lid: int, sides: list[int]) -> None:
        """D224 (PO4b): a Widen step's layer is the grown canvas — its anchor in its middle, placed so the picture it read sits exactly on
        the frame: the room hangs beyond the frame's edges until the layer is moved or scaled."""
        W, H = self.post_size(f, c)
        l, t, r, b = (int(v) for v in sides)
        cw, ch = W + l + r, H + t + b
        ec.tool("set_property", {"comp": COMP_NAME, "layer": lid, "path": "transform/anchor", "value": [cw / 2, ch / 2]})
        ec.tool("set_property", {"comp": COMP_NAME, "layer": lid, "path": "transform/position", "value": [cw / 2 - l, ch / 2 - t]})

    @_held
    def _sync_processing(self, f: Final, ec: EffectCraft, c: Composition) -> Composition:
        from .recipes import LayerPassPreset  # noqa: F401  (the labels below name the presets)
        store = FinalStore(self.ws)
        labels = {"cleanup": "Clean up", "creative": "Creative", "detail": "Detail", "repair": "Repair", "widen": "Widen", "face": "Face", "lipsync": "Lip-sync", "frames": "Frames"}   # D206: Detail; D208: Face; PO5c: Lip-sync; FB0: the Frames bench
        changed = False
        engine = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        for rec in sorted(f.processing, key=lambda p: p.made_at):            # PO2a: the earlier attempts first, the newest lands on top
            first = store.processing_dir(f.id, rec.id) / "frames" / "0000.png"
            if not first.is_file():
                continue
            eid = c.processing.get(rec.id)
            point = next((cl for cl in c.layers if cl.id == rec.above), None)   # PO2a (R3): a step may sit on another step
            if eid is None or eid not in engine:
                if point is None or point.layer not in engine:
                    continue
                r = ec.command("file.import", {"paths": [str(first)], "sequence": True, "frameRate": f.rate})
                if r.get("errors") or not r.get("items"):
                    raise ValueError(f"import {first.parent.name}: {'; '.join(map(str, r.get('errors') or ['no item']))}")
                # PO2a (D204, R1): the earlier attempts on the same point stay — the new one goes above them all, they are switched off
                # (one click shows an earlier one again: the revert is a layer's eye)
                earlier = [c.processing[p.id] for p in f.processing if p.above == rec.above and p.preset == rec.preset and p.id != rec.id   # the same step's attempts
                           and c.processing.get(p.id) in engine]
                others = [c.processing[p.id] for p in f.processing if p.above == rec.above and p.id != rec.id and c.processing.get(p.id) in engine]
                index = min((int(engine[x]["index"]) for x in [point.layer, *others] if engine[x].get("index")), default=None)   # on top of every step there
                lid = int(ec.command("layer.addItem", {"item": int(r["items"][0]), "time": 0, **({"index": index} if index else {})})["layer"])
                pname = point.name.removeprefix("Processed · ").split(" (")[0] if point.kind == "processing" else point.name
                name = f"Processed · {labels.get(rec.preset, rec.preset)}{f' #{len(earlier) + 1}' if earlier else ''} ({pname} down)"
                ec.command("layer.rename", {"layer": lid, "name": name})
                if rec.widen:                                                    # D224 (PO4b): bigger than the frame — the picture lines up
                    self._place_widened(f, ec, c, lid, rec.widen)
                if earlier:
                    ec.command("layer.setSwitch", {"layers": earlier, "switch": "video", "value": False})
                engine = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}   # the indexes moved
                c.processing[rec.id] = lid
                c.processing_jobs[rec.id] = rec.job_id
                c.layers = [cl for cl in c.layers if cl.id != rec.id] + [CompositionLayer(id=rec.id, kind="processing", name=name, layer=lid)]
                changed = True
            elif c.processing_jobs.get(rec.id) != rec.job_id:                 # run again: the footage replaced, the layer kept
                item = self._item_of_engine_layer(f, eid)
                if item is not None:
                    ec.command("file.replaceFootage", {"item": item, "path": str(first), "sequence": True})
                    ec.command("file.interpretFootage", {"items": [item], "frameRate": float(f.rate)})
                    if rec.widen:                                                # D224: the room may have changed — lined up again
                        self._place_widened(f, ec, c, eid, rec.widen)
                    c.processing_jobs[rec.id] = rec.job_id
                    changed = True
        keep = {rec.id for rec in f.processing}
        for pid in [p for p in c.processing if p not in keep]:                # dropped on the final: the layer goes
            eid = c.processing.pop(pid)
            c.processing_jobs.pop(pid, None)
            if eid in engine:
                ec.command("layer.select", {"layers": [eid]})
                ec.command("edit.clear", {})
            c.layers = [cl for cl in c.layers if cl.id != pid]
            changed = True
        if changed:
            c = self._edited(f, ec, c)
            c.final_revision = f.revision
            c.stale = False
            self.save(c)
        return c

    def _item_of_engine_layer(self, f: Final, layer: int) -> int | None:
        """The footage item behind an engine layer, read from the project file."""
        try:
            pj = read_json(self.ecproj(f.id))
        except (OSError, ValueError):
            return None
        for l in self._comp_layers(pj):
            if int(l.get("id", -1)) != int(layer):
                continue
            src = l.get("source")
            if isinstance(src, dict) and src.get("type") == "Footage":
                return int(src["item"])
            if l.get("item") is not None:
                return int(l["item"])
        return None

    # ---- editing ---------------------------------------------------------------------------------
    def _open(self, f: Final, ec: EffectCraft) -> Composition:
        c = self.get(f)
        if c is None:
            raise KeyError(f"the final {f.id} has no composition yet")
        ec.open(self.ecproj(f.id))
        return c

    def _edited(self, f: Final, ec: EffectCraft, c: Composition) -> Composition:
        self._write(f, ec, c)
        c.revision += 1
        c.edited_at = utc_now()
        self.save(c)
        return c

    @_held
    def command(self, f: Final, ec: EffectCraft, cid: str, params: dict | None) -> tuple[Any, Composition]:
        """One engine command on the composition (a blend mode, a mask, a parent, undo …), saved."""
        c = self._open(f, ec)
        result = ec.command(cid, params or {})
        return result, self._edited(f, ec, c)

    @_held
    def set_property(self, f: Final, ec: EffectCraft, args: dict) -> tuple[Any, Composition]:
        """A property set (or keyed, with `time`) on a layer, saved."""
        c = self._open(f, ec)
        result = ec.tool("set_property", args)
        return result, self._edited(f, ec, c)

    @_held
    def batch(self, f: Final, ec: EffectCraft, steps: list[dict]) -> tuple[Any, Composition]:
        """Several engine commands as one edit (`command_batch`, stopping at the first refusal), saved once."""
        c = self._open(f, ec)
        result = ec.tool("command_batch", {"steps": [{"id": s["id"], "params": s.get("params") or {}} for s in steps], "stop_on_error": True})
        return result, self._edited(f, ec, c)

    @_held
    def frame(self, f: Final, ec: EffectCraft, t: float, side: int, before: bool = False, without: list[int] | None = None) -> bytes:
        """A frame of the composition as PNG at the longest side `side` (0: full size). `before` (AE3): every layer's effects off for this
        frame only — one switch, the frame, the switch undone; nothing saved, the revision unmoved. PO2c (D204, S4): `without` — those
        layers' video off for this frame only, the same way (the compare's other picture: the stack without the picked layer)."""
        self._open(f, ec)
        if without:
            live = {int(l["id"]) for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
            gone = [x for x in without if x not in live]
            if gone:
                raise KeyError(f"the composition has no layer {gone[0]}")
            ec.command("layer.setSwitch", {"layers": list(without), "switch": "video", "value": False, "comp": COMP_NAME})
            try:
                return ec.frame(t, side, comp=COMP_NAME)
            finally:
                ec.command("edit.undo", {})
        if not before:
            return ec.frame(t, side, comp=COMP_NAME)
        ids = [int(l["id"]) for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])]
        if not ids:
            return ec.frame(t, side, comp=COMP_NAME)
        ec.command("layer.setSwitch", {"layers": ids, "switch": "fx", "value": False, "comp": COMP_NAME})
        try:
            return ec.frame(t, side, comp=COMP_NAME)
        finally:
            ec.command("edit.undo", {})

    @_held
    def effect_defs(self, f: Final, ec: EffectCraft, names: list[str]) -> list[dict]:
        """AE3: the engine's definitions of these effects (by their names): id, category, GPU, the parameters with their types, defaults,
        ranges and options — what the Effects section shows is what the engine runs (T8)."""
        self._open(f, ec)
        wanted = {n.strip().lower() for n in names if n.strip()}
        items = ec.tool("list_effects", {})
        out = [e for e in (items if isinstance(items, list) else []) if str(e.get("name", "")).lower() in wanted or str(e.get("id", "")).lower() in wanted]
        order = {n.strip().lower(): i for i, n in enumerate(names)}
        return sorted(out, key=lambda e: order.get(str(e.get("name", "")).lower(), order.get(str(e.get("id", "")).lower(), 999)))

    # ---- RS7a (D225): another shot's Post's own work copied in ------------------------------------
    @staticmethod
    def hand_layers(c: Composition, engine: dict[int, dict]) -> list[int]:
        """PO2b's layers by hand: the engine layers that are no draft layer (nor a character's matte), no step and no line — top first."""
        own = {x for cl in c.layers for x in (cl.layer, cl.matte) if x is not None} | set(c.processing.values()) | {a.layer for a in c.audio}
        return [i for i in sorted(engine, key=lambda i: int(engine[i].get("index") or 0)) if i not in own]

    @staticmethod
    def _effects_of(ec: EffectCraft, comp: Any, lid: int) -> int:
        tree = ec.tool("get_layer", {"layer": lid, "comp": comp, "depth": 3}).get("properties") or {}
        g = next((x for x in (tree.get("children") or []) if x.get("path") == "effects"), None)
        return len((g or {}).get("children") or [])

    @staticmethod
    def _footage(pj: dict) -> dict[int, str]:
        """A project file's footage items and their paths (as written: relative to the final's folder)."""
        out = {}
        for k, v in (pj.get("items") or {}).items():
            kind = v.get("kind") if isinstance(v.get("kind"), dict) else {}
            if kind.get("type") == "Footage" and kind.get("path"):
                out[int(k)] = str(kind["path"])
            elif v.get("type") == "Footage" and v.get("path"):              # the test double's own file
                out[int(k)] = str(v["path"])
        return out

    @_held
    def copy_post(self, f: Final, ec: EffectCraft, src: Final, match: dict[str, str], why: str) -> tuple[Composition, list[str]]:
        """RS7a (D225): `src`'s Post's own work into this one, its own replaced — a snapshot kept first. The source's layers by hand go on
        top in their order (with their keys, masks and effects; a picture or clip added from the Bin copied under this final's `added/`);
        each draft layer's effects onto the layer `match` names (source final layer → this final's), the effects there replaced. Through
        the engine itself: the source's project imported (`file.importProject`), copied across (`edit.copy` / `effect.copy` → paste), the
        imported comp deleted and the footage nothing uses swept. Returns the composition and what is listed (not copied, and why)."""
        cs = self.get(src)
        if cs is None:
            raise ValueError("the source shot has no Post composition to copy from")
        listed: list[str] = []
        ec.open(self.ecproj(src.id))
        s_eng = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        s_hand = [int(s_eng[i]["index"]) for i in self.hand_layers(cs, s_eng)]
        s_fx = {cl.id: (int(s_eng[cl.layer]["index"]), self._effects_of(ec, COMP_NAME, cl.layer)) for cl in cs.layers
                if cl.kind in DRAFT_KINDS and cl.layer in s_eng}
        names = {cl.id: cl.name for cl in cs.layers}
        listed += [f"{names[x]}: not in this shot — its {n} effect{'s' if n != 1 else ''} not copied" for x, (_, n) in s_fx.items() if n and x not in match]
        self.snapshot(f, ec, why)
        c = self._open(f, ec)
        t_eng = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        tid = ec.tool("get_comp", {"comp": COMP_NAME}).get("id")
        gone = self.hand_layers(c, t_eng)
        if gone:                                                           # its own layers by hand go: the copied ones replace them
            ec.command("layer.select", {"layers": gone})
            ec.command("edit.clear", {})
        t_layer = {cl.id: cl.layer for cl in c.layers if cl.kind in DRAFT_KINDS}
        for sid_, tl in match.items():                                     # the effects on a matched draft layer are replaced
            if sid_ in s_fx and tl in t_layer:
                for _ in range(self._effects_of(ec, COMP_NAME, t_layer[tl])):
                    ec.command("effect.remove", {"layer": t_layer[tl], "effect": 1})
        r = ec.command("file.importProject", {"path": str(self.ecproj(src.id))})
        imp = int(r.get("primaryComp") or (r.get("comps") or [{}])[0].get("id"))
        try:
            i_eng = {int(l["index"]): int(l["id"]) for l in (ec.tool("get_comp", {"comp": imp}).get("layers") or [])}
            hand = [i_eng[k] for k in s_hand if k in i_eng]
            if hand:
                ec.command("comp.open", {"comp": imp})
                ec.command("edit.copy", {"layers": hand})
                ec.command("comp.open", {"comp": tid})
                ec.command("layer.select", {"layers": []})                 # nothing picked: pasted on top, in their order
                ec.command("edit.paste", {})
            for sid_, (index, n) in s_fx.items():
                tl = match.get(sid_)
                if not n or tl not in t_layer:
                    continue
                ec.command("comp.open", {"comp": imp})
                ec.command("effect.copy", {"layer": i_eng[index], "effects": list(range(1, n + 1))})
                ec.command("comp.open", {"comp": tid})
                ec.command("effect.paste", {"layers": [t_layer[tl]]})
        finally:
            ec.command("comp.open", {"comp": tid})
            ec.command("project.delete", {"items": [imp]})
            ec.command("file.removeUnusedFootage", {})
        c.copied_from = {"shot_id": src.shot_id, "final_id": src.id, "revision": cs.revision, "at": utc_now()}
        c = self._edited(f, ec, c)
        # a picture or clip added by hand in the source lives under its final's folder: copied under this one's `added/` (the project moves as
        # one); a copy of the source's own frames (a duplicate of its draft) is no picture of this shot — its layer goes, listed
        mine, theirs = self.folder(f.id).resolve(), self.folder(src.id).resolve()
        moved, dropped = False, []
        eng = {int(l["id"]): l for l in (ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])}
        for item, rel in self._footage(read_json(self.ecproj(f.id))).items():
            at = (mine / rel).resolve() if not Path(rel).is_absolute() else Path(rel).resolve()
            if at.is_relative_to(mine) or not at.is_relative_to(theirs):
                continue
            if at.is_relative_to(theirs / "added") and at.is_file():
                d = mine / "added"
                d.mkdir(parents=True, exist_ok=True)
                dst = d / at.name
                if not dst.is_file():
                    shutil.copyfile(at, dst)
                ec.command("file.replaceFootage", {"item": item, "path": str(dst), "sequence": False})
                moved = True
            else:
                users = [i for i in eng if self._item_of_engine_layer(f, i) == item]
                dropped += users
                listed += [f"{eng[i]['name']}: a copy of the source shot's own frames, not copied" for i in users]
        if dropped:
            ec.command("layer.select", {"layers": dropped})
            ec.command("edit.clear", {})
        if moved or dropped:
            c = self._edited(f, ec, c)
        return c, listed

    # ---- PO6 (F10): colour at the shot — a match to another shot ------------------------------------

    @_held
    def match_to(self, f: Final, ec: EffectCraft, layer: int, target_png: bytes) -> tuple[dict[str, float], Composition]:
        """PO6b: the shot's middle frame as it is under `layer` (the Colour layer, switched off for the frame) matched to another shot's
        middle frame — a *Levels (Individual Controls)* on that layer (added, or the one there updated) mapping this shot's blacks,
        middles and whites onto the other's, channel by channel (`match_levels`). Returns the values set and the composition."""
        import io
        import numpy as np
        from PIL import Image
        c = self._open(f, ec)
        rate = float(f.rate or 16)
        below = self.frame(f, ec, (f.frames // 2) / rate, 512, without=[layer])
        with Image.open(io.BytesIO(below)) as im:
            src = np.asarray(im.convert("RGB"))
        with Image.open(io.BytesIO(target_png)) as im:
            tgt = np.asarray(im.convert("RGB"))
        values = match_levels(src, tgt)
        got = ec.tool("get_layer", {"layer": layer, "comp": COMP_NAME, "depth": 3})
        tree = got.get("properties") if isinstance(got, dict) else None        # the layer's property tree (as AE3's effectsOf reads it)
        group = next((g for g in (tree.get("children") or []) if g.get("path") == "effects"), None) if isinstance(tree, dict) else None
        path = next((e.get("path") for e in ((group or {}).get("children") or []) if e.get("name") == MATCH_EFFECT and e.get("path")), None)
        if path is None:
            r = ec.command("effect.apply", {"effect": MATCH_EFFECT, "layers": [layer], "comp": COMP_NAME})
            path = (r.get("paths") or [None])[0] if isinstance(r, dict) else None
            if not path:
                raise ValueError("EffectCraft did not add the Levels the match is written into")
        for pid, v in values.items():
            ec.tool("set_property", {"layer": layer, "path": f"{path}/{pid}", "value": v, "comp": COMP_NAME})
        return values, self._edited(f, ec, c)

    # ---- reading (AE2) ---------------------------------------------------------------------------
    @_held
    def layers(self, f: Final, ec: EffectCraft) -> list[dict]:
        """The composition's layers top to bottom as EffectCraft reports them (id, index, name, blend mode, track matte, parent, switches,
        in / out / start)."""
        self._open(f, ec)
        return list(ec.tool("get_comp", {"comp": COMP_NAME}).get("layers") or [])

    @_held
    def layer(self, f: Final, ec: EffectCraft, ref: str | int, flat: bool = True) -> dict:
        """One layer's properties with its header: flat (path, type, value, keys), or the tree (groups with their uids — the masks and
        their mode / inverted, AE2c)."""
        self._open(f, ec)
        return ec.tool("get_layer", {"layer": ref, "comp": COMP_NAME, "flat": True} if flat else {"layer": ref, "comp": COMP_NAME, "depth": 3})

    @_held
    def prop(self, f: Final, ec: EffectCraft, ref: str | int, path: str, t: float | None = None) -> dict:
        """One property: its value (at `t`), whether it is animated, its keyframes (time, value, interpolation)."""
        self._open(f, ec)
        args: dict[str, Any] = {"layer": ref, "path": path, "comp": COMP_NAME}
        if t is not None:
            args["time"] = t
        return ec.tool("get_property", args)

    # ---- D116: a mask from the layer's visible content -----------------------------------------------
    def content_footage(self, f: Final, c: Composition, ref: str | int) -> tuple[CompositionLayer, Path]:
        """The composition layer `ref` names (the engine's id or the name) and the footage that carries its visible content: a character's
        matte (hers or her matte layer's), a prop's RGBA, the shadows' strength. The plate fills the frame: nothing to trace."""
        for l in c.layers:
            if str(l.layer) == str(ref) or l.name == ref or (l.matte is not None and str(l.matte) == str(ref)) or f"{l.name} · matte" == ref:
                if l.kind == "figure":
                    return l, self.matte_footage(f, l.id, c.sources.get(l.id))
                if l.kind == "prop":
                    return l, self.footage(f.id) / l.id
                if l.kind == "processing":
                    raise ValueError("a processed stack fills the frame: nothing to trace into a mask")
                if l.kind == "shadows":
                    return l, self.footage(f.id) / "shadow"
                raise ValueError("the plate fills the frame: nothing to trace into a mask")
        raise KeyError(f"no composition layer {ref!r}")

    @_held
    def mask_from_content(self, f: Final, ec: EffectCraft, ref: str | int, t: float, follow: bool = True, tolerance: float = 1.5,
                          max_points: int = 160) -> tuple[dict, Composition]:
        """A new mask on the layer traced from what is visible on it at the frame under `t` (`tools/outline.py`: the largest region's
        boundary, simplified); with `follow`, its path keyed on every frame of the shot with the same vertex count, so it follows the
        character (or the prop, or the shadow). One save. Returns {mask, points, frames}."""
        c = self._open(f, ec)
        layer, folder = self.content_footage(f, c, ref)
        n, rate = max(1, int(f.frames)), float(f.rate or 16)
        i0 = max(0, min(n - 1, int(round(t * rate))))

        def frame(i: int) -> Image.Image:
            path = folder / f"{i:04d}.png"
            if not path.is_file():
                raise KeyError(f"no footage frame {i} for {layer.name} ({path.name}): assemble the final first")
            with Image.open(path) as im:
                return im.copy()

        first = outline(frame(i0), tolerance=tolerance, max_points=max_points)
        if len(first) < 3:
            raise ValueError(f"nothing visible on {layer.name} at frame {i0}: no outline to trace")
        fixed = max(16, len(first)) if follow and n > 1 else None
        verts = resample(first, fixed) if fixed else first
        target = ref if isinstance(ref, int) or str(ref).isdigit() else layer.layer
        r = ec.command("mask.new", {"layer": target, "vertices": [[round(x, 2), round(y, 2)] for x, y in verts], "closed": True})
        uid = r.get("mask") if isinstance(r, dict) else None
        frames = 1
        if fixed:
            tree = ec.tool("get_layer", {"layer": target, "comp": COMP_NAME, "depth": 3})
            masks = next((g for g in tree["properties"]["children"] if g["path"] == "masks"), {"children": []})["children"]
            m = next((m for m in masks if m.get("uid") == uid), masks[-1] if masks else None)
            if m is not None:
                path = next(ch["path"] for ch in m["children"] if str(ch["path"]).endswith("/path"))
                for i in range(n):
                    pts = verts if i == i0 else outline(frame(i), tolerance=tolerance, max_points=max_points, fixed=fixed)
                    if len(pts) < 3:
                        continue                                           # nothing visible there: no key, the last shape holds
                    value = {"t": "Path", "v": {"closed": True, "vertices": [[round(x, 2), round(y, 2)] for x, y in pts],
                                                "in_tangents": [[0.0, 0.0]] * len(pts), "out_tangents": [[0.0, 0.0]] * len(pts)}}
                    ec.tool("set_property", {"layer": target, "comp": COMP_NAME, "path": path, "value": value, "time": i / rate})
                    frames += int(i != i0)
        return {"mask": uid, "points": len(verts), "frames": frames}, self._edited(f, ec, c)
