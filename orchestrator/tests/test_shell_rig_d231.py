"""D231 (proto01_rig 02 §9): a character version's shell rig — the way its shell is weighted (the hybrid by default), the weights painted,
the faces removed and the cuts — kept per version against its shell: read back as the default for another shell (stale), written on the
revision read (a write between is refused), changed only on an open version."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.shell_rig import ShellRig, read_rig, rig_path, write_rig  # noqa: E402


def test_the_rig_is_the_hybrid_by_default_and_kept_against_its_shell(tmp_path: Path):
    d = tmp_path / "story"
    r = read_rig(d, "prf_a", "v1", "ast_shell1")
    assert r.method == "sleeves" and r.weights == {} and r.revision == 0 and not r.stale
    painted = r.model_copy(update={"method": "heat", "weights": {"0": {"12": [3, 2, 0, 0, 0.8, 0.2, 0, 0]}}, "removed": {"0": [5, 6]}})
    kept = write_rig(d, "prf_a", "v1", "ast_shell1", painted)
    assert kept.revision == 1 and kept.updated_at and rig_path(d, "prf_a", "v1").is_file()
    again = read_rig(d, "prf_a", "v1", "ast_shell1")
    assert again.method == "heat" and again.weights["0"]["12"][4] == 0.8 and again.removed == {"0": [5, 6]}
    other = read_rig(d, "prf_a", "v1", "ast_shell2")                         # the shell made again: its vertices are not these
    assert other.stale and other.weights == {} and other.removed == {} and other.method == "heat" and other.revision == 1
    with pytest.raises(ValueError):
        write_rig(d, "prf_a", "v1", "ast_shell1", painted)                     # revision 0 read, 1 kept: a write came between
    fresh = write_rig(d, "prf_a", "v1", "ast_shell2", other)                   # the new shell's rig, from the stale read
    assert fresh.shell_asset_id == "ast_shell2" and fresh.revision == 2 and not fresh.stale


def test_the_route_reads_and_keeps_a_versions_rig(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from test_graph_parity_d64 import _pin_review
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        p = cl.post("/story/profiles", json={"name": "Nora", "cls": "character", "appearance": "a woman"}).json()
        url = f"/story/profiles/{p['id']}/versions/v1/shell-rig"
        r = cl.get(url)
        assert r.status_code == 200 and r.json()["method"] == "sleeves" and r.json()["revision"] == 0
        body = {**r.json(), "method": "transfer", "removed": {"0": [1, 2, 3]}, "clean": 0.05, "smooth": 4}
        r = cl.put(url, json=body)
        assert r.status_code == 200 and r.json()["revision"] == 1 and r.json()["method"] == "transfer"
        assert cl.put(url, json=body).status_code == 409                       # the same revision again: stale
        assert cl.get(url).json()["removed"] == {"0": [1, 2, 3]}
        assert cl.get(url).json()["clean"] == 0.05 and cl.get(url).json()["smooth"] == 4       # SB4: the tidying kept
        assert cl.put(url, json={**cl.get(url).json(), "smooth": 99}).status_code == 422       # past its bound
        assert cl.get(f"/story/profiles/{p['id']}/versions/v9/shell-rig").status_code == 404
