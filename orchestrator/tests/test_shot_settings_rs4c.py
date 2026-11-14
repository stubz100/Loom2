"""RS4c (D197, proto02 01 §5.4; PG9): a shot version keeps the forms it is made with — the Still's, the stage clip's and Image to video's —
part by part (a part given replaces that part, null clears it, a part left out is kept), checked field by field (unknown fields refused),
carried into a new version, and locked on a final version."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402


def test_a_versions_forms_are_kept_part_by_part(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        n = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()
        sid = n["shot_id"]
        url = f"/story/shots/{sid}/versions/v1/settings"
        assert cl.get(f"/story/shots/{sid}").json()["versions"][0]["settings"] is None                       # nothing kept: the forms' defaults
        still = {"method": "clay", "model_id": "klein_9b", "prompt_text": "a lantern by the gate", "refs": [{"asset_id": "ast_a", "note": "her coat"}], "count": 2, "tier": "draft", "use_as_is": False}
        s = cl.put(url, json={"still": still}).json()
        assert s["versions"][0]["settings"]["still"] == {**still, "te_id": None} and s["versions"][0]["settings"]["clip"] is None   # RS6j: the encoder, none given
        s = cl.put(url, json={"clip": {"method": "animate", "guide": "pose", "start": "ast_s"}}).json()      # another part: the first kept
        got = s["versions"][0]["settings"]
        assert got["still"]["prompt_text"] == "a lantern by the gate" and got["clip"] == {"method": "animate", "guide": "pose", "start": "ast_s", "preset": "draft", "strength": 1.0, "seed": 0}   # RS6g: the clip's run, defaults
        i2v = cl.put(url, json={"i2v": {"prompt": "she turns", "model_id": "wan22_i2v", "frames": 49, "beats": [{"frame": 20, "asset_id": "ast_b", "strength": 0.6}], "camera": {"move": "zoom_in", "speed": 1}}}).json()
        assert i2v["versions"][0]["settings"]["i2v"]["frames"] == 49 and i2v["versions"][0]["settings"]["i2v"]["width"] == 832   # the rest: the panel's defaults
        # checked: unknown parts and fields, values out of bounds
        assert cl.put(url, json={"words": {}}).status_code == 422
        assert cl.put(url, json={"still": {**still, "colour": "red"}}).status_code == 422
        assert cl.put(url, json={"still": {**still, "count": 99}}).status_code == 422
        assert cl.put(url, json={"clip": {"method": "dance"}}).status_code == 422
        assert cl.put(f"/story/shots/{sid}/versions/v9/settings", json={"still": still}).status_code == 404
        # null clears a part; all cleared: none kept
        s = cl.put(url, json={"clip": None}).json()
        assert s["versions"][0]["settings"]["clip"] is None and s["versions"][0]["settings"]["still"] is not None
        # a new version carries them; a final version keeps its own
        st = StoryStore(Workspace(tmp_path / "p"))
        v2 = st.new_shot_version(sid)
        assert v2.version("v2").settings.still.prompt_text == "a lantern by the gate"
        assert st.set_shot_settings(sid, "v2", {"still": None, "i2v": None}).version("v2").settings is None
        part = st._holder(sid)
        st._change_part(sid, lambda p, _r: p.model_copy(update={"versions": [x.model_copy(update={"state": "final"}) if x.id == "v1" else x for x in p.versions]}))
        assert part is not None
        r = cl.put(url, json={"still": still})
        assert r.status_code == 422 and "final" in r.json()["detail"]
