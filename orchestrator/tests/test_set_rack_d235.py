"""D235 (.docs/racks 00 §2): a place's set jobs calculate with the version's rack (SetRun) — the defaults the constants they replace, and
each group changes what runs: the fit (a street's width, the height not seen, the street's length), the bake's texel, what the Fill takes
and the seam, the letterbox, the things' clean, distance, thin parts and shadows."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import place_sets as PS, place_things as PT, relief, set_fit as SF, set_things as ST  # noqa: E402
from loom2.params import declare  # noqa: E402
from loom2.story import SET_RACK_FIELDS, SetRun  # noqa: E402
from loom2.set_fit import fit_set  # noqa: E402
from test_set_fit_cw6 import cast  # noqa: E402


def test_the_defaults_are_the_constants():
    r = SetRun()
    want = {"wall_share": SF.WALL_MIN_SHARE, "wall_far_m": SF.WALL_MAX_M, "wall_top_m": SF.WALL_MIN_TOP_M, "floor_drop_m": SF.FLOOR_MIN_DROP_M,
            "snap_deg": SF.SNAP_DEG, "street_width_m": SF.STREET_MIN_WIDTH, "corridor_width_m": SF.CORRIDOR_MAX_WIDTH,
            "room_height_m": SF.DEFAULT_HEIGHT["room"], "corridor_height_m": SF.DEFAULT_HEIGHT["corridor"], "street_height_m": SF.DEFAULT_HEIGHT["street"],
            "street_length_m": SF.DEFAULT_STREET_LENGTH, "pavement_m": SF.DEFAULT_PAVEMENT, "level_max_deg": relief.LEVEL_MAX_DEG,
            "texel_room": PS.TEXEL_BY_KIND["room"], "texel_corridor": PS.TEXEL_BY_KIND["corridor"], "texel_street": PS.TEXEL_BY_KIND["street"],
            "texel_ground": PS.TEXEL_BY_KIND["ground"], "unseen_cos": PS.UNSEEN_COS, "facade_cos": PS.FACADE_COS, "ground_cos": PS.GROUND_COS,
            "coarse_texels": PS.COARSE_TEXELS, "fill_min": PS.FILL_MIN, "seam_band": PS.SEAM_BAND, "seam_min": PS.SEAM_FILLED[0], "seam_max": PS.SEAM_FILLED[1],
            "bar_min": PS.LETTERBOX_MIN, "bar_max": PS.LETTERBOX_MAX, "bar_step": PS.EDGE_STEP, "bar_share": PS.EDGE_SHARE, "clean_grow": PT.CLEAN_GROW,
            "shadow_ratio": ST.SHADOW_RATIO, "shadow_side": ST.SHADOW_SIDE, "shadow_reach": ST.SHADOW_REACH, "shadow_scale": ST.SHADOW_SCALE,
            "shadow_chroma": ST.SHADOW_CHROMA, "far_m": PT.FAR_M, "clean_same": PT.CLEAN_SAME, "thin_step": PT.THIN_STEP, "thin_reach": PT.THIN_REACH}
    assert set(want) == set(SET_RACK_FIELDS) and {k: getattr(r, k) for k in want} == want
    assert all(x.declared for x in declare("set_run") if x.key in SET_RACK_FIELDS)


def test_the_fit_follows_the_rack():
    street = {"x0": -6.0, "x1": 6.0, "z0": -60.0, "z1": 10.0, "height": 9.0, "open": ("ceiling", "back", "front")}
    pos, uv = cast(street, (1.0, 1.7, 0.0), yaw=0.0, pitch=2.0)
    a = fit_set(pos, uv, 60.0)
    b = fit_set(pos, uv, 60.0, run=SetRun(street_length_m=80.0, pavement_m=3.5))
    assert a["kind"] == b["kind"] == "street" and (b["sizes"]["length"], b["sizes"]["pavement"]) == (80.0, 3.5) and a["sizes"]["length"] == 30.0
    c = fit_set(pos, uv, 60.0, run=SetRun(street_width_m=20.0, corridor_width_m=15.0))   # 12 m apart: no longer a street
    assert c["kind"] != "street"
    with pytest.raises(ValueError, match="too little floor"):                  # the floor's least drop past the camera's height
        fit_set(pos, uv, 60.0, run=SetRun(floor_drop_m=5.0))


def test_the_bake_fill_and_letterbox_follow_the_rack():
    run = SetRun(unseen_cos=0.5, facade_cos=0.9, ground_cos=0.6, texel_street=0.08, coarse_texels=1.0)
    assert PS.unseen_cos("wall_left", "room", run) == 0.5 and PS.unseen_cos("facade_left", "street", run) == 0.9
    assert PS.unseen_cos("road", "street", run) == 0.6 and PS.unseen_cos("wall_left") == PS.UNSEEN_COS and PS.texel_of("street", run) == 0.08
    cov = np.zeros((2, 2, 3), np.uint8); cov[..., 0] = 100; cov[..., 1] = 40          # cos 0.39; a pixel 1.25 texels wide
    assert not PS.fill_mask(cov).any() and PS.fill_mask(cov, 0.5).all() and PS.fill_mask(cov, 0.05, 1.0).all()
    rgb = np.full((40, 40, 3), 120, np.uint8); filled = np.zeros((40, 40), bool); filled[:, 20:] = True; rgb[filled] = 200
    assert not np.array_equal(PS.seam_match(rgb, filled), rgb) and np.array_equal(PS.seam_match(rgb, filled, 0), rgb)
    pic = np.full((100, 60, 3), 150, np.uint8); pic[:12] = 0; pic[-12:] = 0                # 12 % bars, black
    assert PS.letterbox(pic) == (12, 12) and PS.letterbox(pic, SetRun(bar_min=0.2, bar_max=0.4)) == (0, 0)


def test_the_things_follow_the_rack():
    from loom2.stages import SourceCamera
    mask = np.zeros((60, 80), bool); mask[10:20, 30:40] = True                         # a thing in the sky: above the horizon
    cam = SourceCamera(pos=[0.0, 1.6, 0.0], target=[0.0, 1.6, -1.0])
    far, near = PT.stand(cam, mask), PT.stand(cam, mask, 10.0)
    assert abs(near["base"][2]) < abs(far["base"][2]) and abs(far["base"][2]) == pytest.approx(PT.FAR_M, rel=0.05)
    rgb = np.full((60, 80, 3), 128, np.uint8); rgb[5:10, 34:36] = 200                   # a thin bright mast over the thing
    assert PT.thin_parts(rgb, mask).sum() > mask.sum() and PT.thin_parts(rgb, mask, SetRun(thin_step=250.0)).sum() == mask.sum()
    floor = np.full((60, 80, 3), 180, np.uint8); floor[20:40, 40:60] = 100              # a dark patch beside the thing: its shadow
    m = np.zeros((60, 80), bool); m[10:20, 30:40] = True
    assert ST.shadows_of(floor, [m])[0].sum() >= ST.shadows_of(floor, [m], SetRun(shadow_ratio=0.2))[0].sum()
