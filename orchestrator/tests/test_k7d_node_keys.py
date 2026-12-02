"""K7d (proto03 17 §2.3): keys on a node's declared properties — only where its kind can vary them over the frames (`keyable`), refused
elsewhere; fingerprinted when there are any (a node without keys fingerprints as before); applied per frame by the compositing nodes."""
from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image

from loom2.nodegraph import KINDS, Ctx, Graph, Value, fingerprints, validate
from loom2.nodegraph.kinds import at_frame, keyable_props, value_at, with_keys
from loom2.nodegraph.model import Node, NodeKey
from loom2.params import declare


def _png(p: Path, arr: np.ndarray, mode: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode).save(p)


def _k(frame: int, value: float, ease: str = "linear") -> NodeKey:
    return NodeKey(frame=frame, value=value, ease=ease)


def test_the_keyable_are_declared_and_read_between_keys():
    assert keyable_props(KINDS["over"]) == ["soft", "grow", "edge"]
    assert keyable_props(KINDS["mask_from_depth"]) == ["grow"]
    assert keyable_props(KINDS["redraw"]) == [] and keyable_props(KINDS["scene_pass"]) == []        # an AI node: not until its model takes it per frame
    assert {p.key for p in declare("node.over") if p.keyable} == {"soft", "grow", "edge"}            # what the Inspector draws its ◇ from
    keys = [_k(0, 0), _k(10, 10)]
    assert value_at(keys, 5) == 5 and value_at(keys, -3) == 0 and value_at(keys, 30) == 10
    assert value_at([_k(0, 0), _k(10, 10, "ease")], 5) == 5 and value_at([_k(0, 0), _k(10, 10, "ease")], 2) < 2
    assert value_at([_k(0, 0), _k(10, 10, "hold")], 9) == 0 and value_at([_k(0, 0), _k(10, 10, "hold")], 10) == 10
    p = with_keys(KINDS["mask_from_depth"].props(grow=1), {"grow": [_k(0, 0), _k(4, 3)]})
    assert at_frame(p, 2).grow == 2 and isinstance(at_frame(p, 3).grow, int) and at_frame(p, 9).grow == 3   # a whole number stays whole
    assert at_frame(KINDS["mask_from_depth"].props(grow=1), 5).grow == 1                                  # no keys: the value


def _g(keys: dict | None = None, kind: str = "mask_from_depth", props: dict | None = None) -> Graph:
    src = Node(id="d", kind="sequence_asset", props={"asset_id": "ast_depth"})
    m = Node(id="m", kind=kind, props=props or {}, inputs={"depth": {"node": "d"}} if kind == "mask_from_depth" else {}, keys=keys or {})
    return Graph(id="grf_k7d", name="k", nodes=[src, m])


def test_keys_are_checked_and_fingerprinted(tmp_path):
    assert validate(_g({"grow": [_k(0, 0), _k(24, 8)]})) == []
    bad = validate(_g({"eps": [_k(0, 0.1)]}))
    assert bad and "cannot be keyed" in bad[0] and "grow" in bad[0]                                     # says which can
    assert "two keys at frame 3" in validate(_g({"grow": [_k(3, 1), _k(3, 2)]}))[0]
    assert "grow" in validate(_g({"grow": [_k(0, 0), _k(9, 900)]}))[0]                                  # out of the declared range
    assert "no keys" in validate(_g({"grow": []}))[0]
    ctx = Ctx(root=tmp_path)
    plain = fingerprints(_g(), ctx)["m"]
    assert fingerprints(_g({}), ctx)["m"] == plain                                                      # no keys: as before (takes made before K7d match)
    one = fingerprints(_g({"grow": [_k(0, 0), _k(24, 8)]}), ctx)["m"]
    assert one != plain and fingerprints(_g({"grow": [_k(24, 8), _k(0, 0)]}), ctx)["m"] == one          # the order written does not matter
    assert fingerprints(_g({"grow": [_k(0, 0), _k(24, 9)]}), ctx)["m"] != one


def test_mask_and_over_apply_their_keys_per_frame(tmp_path):
    root, ctx = tmp_path, Ctx(root=tmp_path)
    depth = np.zeros((20, 30)); depth[8:12, 10:14] = 3
    for i in range(3):
        _png(root / f"d/{i:04d}.png", depth, "L")
        _png(root / f"m/{i:04d}.png", np.full((20, 30), 255), "L")
        _png(root / f"bg/{i:04d}.png", np.full((20, 30, 3), 10), "RGB")
        _png(root / f"fg/{i:04d}.png", np.full((20, 30, 3), 200), "RGB")
    seq = lambda t, d: Value(type=t, paths=[f"{d}/{i:04d}.png" for i in range(3)])
    kind = KINDS["mask_from_depth"]
    mask, _ = kind.make(ctx, with_keys(kind.props(), {"grow": [_k(0, 0), _k(2, 2)]}), {"depth": seq("frames", "d")}, root / "w1")
    areas = [int(np.asarray(Image.open(root / p)).sum() // 255) for p in mask["out"].paths]
    assert areas == [16, 6 * 6, 8 * 8]                                                                   # grown 0, 1, 2 over the frames
    over = KINDS["over"]
    out, _ = over.make(ctx, with_keys(over.props(), {"grow": [_k(0, 0), _k(2, 2)]}), {"fg": seq("frames", "fg"), "bg": seq("frames", "bg"),
                                                                                       "matte": seq("mask", "m"), "region": mask["out"]}, root / "w2")
    lit = [int((np.asarray(Image.open(root / p))[..., 0] > 100).sum()) for p in out["out"].paths]
    assert lit == [16, 8 * 8, 12 * 12]                                                                   # the region (grown per frame) grown again per frame
