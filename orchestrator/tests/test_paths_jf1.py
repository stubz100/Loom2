"""JF1 (proto03_rev 03; review J1, J2): nothing a request or a recipe names reaches outside its folder.

J1 — a pass over frames empties its `into` before writing: only a graph node's folder (`graphs/grf_…/<node>/…`) is accepted, by the recipe
and again by the finisher; the frames and depth it reads are inside the project. J2 — the graph and Library stores' paths are plain names,
and the Library route's body ids have their own shape."""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from loom2.api import create_app
from loom2.config import AppState
from loom2.engine.finishers import finish_frames_pass
from loom2.fsio import StateError
from loom2.nodegraph import kinds as K
from loom2.nodegraph.library import GroupLibrary
from loom2.nodegraph.model import Value
from loom2.nodegraph.run import graph_path
from loom2.nodegraph.store import GraphStore
from loom2.recipes import LayerPass, inside_project, node_folder, parse_recipe

BS = chr(92)
BASE = {"kind": "layer_pass", "preset": "cleanup", "model_id": "m", "frames": ["graphs/grf_a/src/0000.png"], "rate": 16, "into": "graphs/grf_a/n/fp/out"}


@pytest.mark.parametrize("into", [".", "assets", "graphs", "graphs/grf_a", "graphs/grf_a/n", "graphs/library/a/b", "graphs/g/n/out",
                                  "graphs/grf_a/n/../../..", "graphs/grf_a//out", "C:/graphs/grf_a/n/out", "/graphs/grf_a/n/out",
                                  f"graphs{BS}grf_a{BS}n{BS}out"])
def test_a_pass_writes_only_into_a_node_folder(into: str):
    assert not node_folder(into)
    with pytest.raises(ValidationError):
        LayerPass.model_validate({**BASE, "into": into})


def test_a_pass_over_frames_must_name_where_it_goes():
    with pytest.raises(ValidationError, match="folder its result goes to"):
        LayerPass.model_validate({k: v for k, v in BASE.items() if k != "into"})
    assert LayerPass.model_validate(BASE).into == "graphs/grf_a/n/fp/out"


@pytest.mark.parametrize("bad", ["C:/x.png", "/etc/x.png", "../x.png", "a/../../x.png", f"a{BS}b.png", ""])
def test_a_pass_reads_only_inside_the_project(bad: str):
    assert not inside_project(bad)
    with pytest.raises(ValidationError, match="inside the project"):
        LayerPass.model_validate({**BASE, "frames": [*BASE["frames"], bad]})
    with pytest.raises(ValidationError, match="inside the project"):
        LayerPass.model_validate({**BASE, "preset": "creative", "depth": [bad]})


def test_the_plans_stand_in_is_a_node_folder():
    """A plan's cost parses the pass's recipe with placeholders; their `into` must pass the rule (or every plan with a pass would fail)."""
    assert node_folder(K.PLAN_INTO)
    ins = {"frames": Value(type="frames", paths=[""] * 9, meta={"rate": 16})}
    props = K.VideoPassProps(preset="cleanup")
    for r in K.video_pass_recipes(props, ins, K._pass_placeholders(props, ins)):
        assert parse_recipe(r).into == K.PLAN_INTO


async def test_the_finisher_never_empties_the_project(tmp_path: Path):
    """A recipe that skipped the model's rule (an old queue file) is refused before the finisher's rmtree — the project stays whole."""
    proj = tmp_path / "proj"
    (proj / "graphs" / "grf_a" / "src").mkdir(parents=True)
    (proj / "project.json").write_text("{}", encoding="utf-8")
    (proj / "assets").mkdir()
    (proj / "assets" / "keep.png").write_bytes(b"x")
    frames = []
    for i in range(3):
        Image.fromarray(np.zeros((8, 8, 3), np.uint8)).save(proj / "graphs" / "grf_a" / "src" / f"{i:04d}.png")
        frames.append(f"graphs/grf_a/src/{i:04d}.png")
    q = SimpleNamespace(ws=SimpleNamespace(path=proj))
    sub = SimpleNamespace(compiled=SimpleNamespace(summary={}))
    for into in (None, "", ".", "assets", "graphs", "graphs/grf_a", "graphs/library/x/y"):
        recipe = LayerPass.model_construct(**{**BASE, "frames": frames, "into": into})
        with pytest.raises(ValueError, match="node's folder"):
            await finish_frames_pass(SimpleNamespace(id="job_x"), recipe, [proj / f for f in frames], sub, q)  # type: ignore[arg-type]
    assert (proj / "project.json").is_file() and (proj / "assets" / "keep.png").is_file() and (proj / "graphs" / "grf_a" / "src").is_dir()


@pytest.mark.parametrize("bad", [f"..{BS}project", "../project", "C:x", ".", ".."])
def test_the_graph_stores_paths_are_plain_names(tmp_path: Path, bad: str):
    for path in (GraphStore(tmp_path).path, GroupLibrary(tmp_path).path, lambda x: graph_path(tmp_path, x)):
        with pytest.raises(StateError):
            path(bad)
    assert GraphStore(tmp_path).path("grf_a") == tmp_path / "graphs" / "grf_a.json"


def test_the_librarys_body_ids_have_their_shape(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing-python.exe"), "health_timeout_s": 1},
                                     "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as client:
        assert client.post("/project", json={"path": str(tmp_path / "proj"), "name": "Guard", "size_cap_gb": 10}, headers=H).status_code == 200
        project_json = tmp_path / "proj" / "project.json"
        ok = {"graph_id": "grf_a", "node": "grp", "name": "A group"}
        for body in ({**ok, "item": f"..{BS}..{BS}project"}, {**ok, "item": "lib_../x"}, {**ok, "graph_id": f"..{BS}project"}):
            assert client.post("/graphs/library", json=body, headers=H).status_code == 422, body
        assert client.post("/graphs/library", json=ok, headers=H).status_code == 404          # well formed, no such graph
        for url in ("/graphs/..%5Cproject", "/graphs/library/..%5C..%5Cproject"):              # U0's guard at the door
            assert client.delete(url, headers=H).status_code == 400, url
        assert project_json.is_file()
