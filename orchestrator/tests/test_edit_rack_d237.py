"""D237 (.docs/racks 00 §4): Edit's retouch calculation is the app's settings (Settings.edit_calc) — the defaults the constants it replaces,
declared, kept by PUT /settings; the Poisson solve, the heal and the paste-back each follow it."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import native, poisson  # noqa: E402
from loom2.config import EditCalc, Settings  # noqa: E402
from loom2.edit_ai import harmonise  # noqa: E402
from loom2.params import declare  # noqa: E402


def test_the_defaults_are_the_constants():
    c = EditCalc()
    assert (c.tol, c.fine_iters, c.fine_omega, c.coarse_iters, c.coarse_omega) == (poisson.TOL, poisson.FINE_ITERS, poisson.FINE_OMEGA, poisson.COARSE_ITERS, poisson.COARSE_OMEGA)
    assert (c.heal_grow, c.heal_ring, c.clone_smooth, c.match_ring) == (2, 1, 2.0, 4)
    assert Settings().edit_calc == c and all(x.declared for x in declare("edit_calc") if x.role == "setting")


def test_the_solve_and_the_paste_back_follow_the_rack():
    rng = np.random.default_rng(0)
    dst = (rng.random((40, 40, 3)) * 255).astype(np.uint8)
    src = np.full((40, 40, 3), 128, np.uint8)
    m = np.zeros((40, 40), bool); m[10:30, 10:30] = True
    base = poisson.seamless_clone(src, dst, m)
    assert np.array_equal(base, poisson.seamless_clone(src, dst, m, calc=EditCalc()))
    rough = poisson.seamless_clone(src, dst, m, calc=EditCalc(fine_iters=1, coarse_iters=10, tol=1e-2))
    assert not np.array_equal(base, rough)
    mask = np.zeros((40, 40), np.uint8); mask[10:30, 10:30] = 255
    a = harmonise(src.copy(), dst, mask, 2, "seamless", False)
    b = harmonise(src.copy(), dst, mask, 2, "seamless", False, EditCalc(clone_smooth=0.0))
    assert not np.array_equal(a, b)


@pytest.mark.skipif(not native.available(), reason="the heal needs the native extension")
def test_the_heal_follows_the_rack():
    from loom2.heal import spot_heal
    rng = np.random.default_rng(1)
    rgba = np.dstack([(rng.random((48, 48, 3)) * 255).astype(np.uint8), np.full((48, 48), 255, np.uint8)])
    cov = np.zeros((48, 48), np.uint8); cov[20:28, 20:28] = 255
    a = spot_heal(rgba, cov, 3)
    assert np.array_equal(a, spot_heal(rgba, cov, 3, EditCalc()))
    wide = spot_heal(rgba, cov, 3, EditCalc(heal_ring=6))                     # blended over a wider ring: pixels outside the default's change
    assert not np.array_equal(a[14:34, 14:34], wide[14:34, 14:34])


def test_the_settings_keep_it(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "m"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        cur = cl.get("/settings").json()
        assert cur["edit_calc"]["heal_grow"] == 2
        r = cl.put("/settings", json={"edit_calc": {**cur["edit_calc"], "heal_grow": 5}})
        assert r.status_code == 200, r.text
        assert cl.get("/settings").json()["edit_calc"]["heal_grow"] == 5
