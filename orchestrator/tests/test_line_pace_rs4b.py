"""RS4b (D197 Q19, proto02 05 A41): a line's pace is its own — `FlowLine.speed` (0.5–2, none: 1.0) kept on the record, the voice jobs grouped by
voice and pace (the body's pace stands in where a line has none), the draft tier's stamp of the pace it spoke at, and a line whose pace changed
since it was spoken is owed again (as one whose words changed)."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.routes.story import lines_to_voice  # noqa: E402
from loom2.shot_graph import line_stale as graph_stale  # noqa: E402
from loom2.story import FlowLine, StoryStore, line_stale  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

TESTS = Path(__file__).resolve().parent
FAKE = TESTS / "fake_tts.py"


def test_a_lines_pace_is_kept_grouped_and_stamped(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [],
                                     "variant": "full", "voices": {"python": sys.executable, "run": str(FAKE)}, "hf_home": str(state / "hf")})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        narrator = cl.post("/story/voices", json={"name": "Narrator", "voice": "af_heart"}).json()["id"]
        src = tmp_path / "hero.png"
        Image.new("RGB", (64, 64), (200, 100, 50)).save(src)
        hero = cl.post("/assets/import", json={"paths": [str(src)], "suite": "import"}).json()["items"][0]["id"]
        mara = cl.post("/story/profiles", json={"name": "Mara", "cls": "character", "hero_asset_id": hero}).json()
        cl.patch(f"/story/profiles/{mara['id']}", json={"revision": mara["revision"], "voice_id": narrator})
        n = cl.post("/story/flow/nodes", json={"type": "shot", "title": "Gate", "x": 0, "y": 0}).json()
        bad = cl.patch(f"/story/flow/nodes/{n['id']}", json={"revision": n["revision"], "lines": [{"speaker": mara["id"], "text": "Hi.", "speed": 3}]})
        assert bad.status_code == 422                                                              # past the API's 0.5–2
        n = cl.patch(f"/story/flow/nodes/{n['id']}", json={"revision": n["revision"], "lines": [
            {"speaker": mara["id"], "text": "Hi there.", "speed": 1.25}, {"speaker": mara["id"], "text": "Come in."}, {"speaker": mara["id"], "text": "Sit.", "speed": 1.25}]}).json()
        assert [ln["speed"] for ln in n["lines"]] == [1.25, None, 1.25]                            # kept on the record
        r = cl.post(f"/story/flow/nodes/{n['id']}/voice", json={"speed": 0.9, "stage": True}).json()
        jobs = {j["id"]: j for j in cl.get("/jobs").json()["items"]}
        got = sorted((jobs[i]["recipe"]["speed"], [it["index"] for it in jobs[i]["recipe"]["items"]]) for i in r["job_ids"])
        assert got == [(0.9, [1]), (1.25, [0, 2])] and r["voice_ids"] == [narrator] and r["lines"] == 3   # one voice, two paces: two jobs
        # the draft tier's stamp; a pace changed since is owed again, as changed words are
        st = StoryStore(ws)
        st.set_line_audio(n["id"], 0, "ast_a", "Hi there.", 1.25)
        st.set_line_audio(n["id"], 1, "ast_b", "Come in.", 1.0)
        st.set_line_audio(n["id"], 2, "ast_c", "Sit.", None)                                       # the cloning tier: its own pace, not compared
        node = st.flow_node(n["id"])
        assert [ln.audio_speed for ln in node.lines] == [1.25, 1.0, None] and lines_to_voice(node) == []
        cur = st.flow_node(n["id"]).model_dump(mode="json")
        lines = [{**ln, "speed": 1.5} if i in (0, 2) else ln for i, ln in enumerate(cur["lines"])]
        node2 = cl.patch(f"/story/flow/nodes/{n['id']}", json={"revision": cur["revision"], "lines": lines}).json()
        assert lines_to_voice(st.flow_node(n["id"])) == [0]                                         # line 0's pace changed; line 2's voice keeps its own
        assert node2["lines"][0]["audio_asset_id"] == "ast_a"                                       # the stamp kept, now stale


def test_staleness_in_both_places():
    for f in (line_stale, graph_stale):
        assert not f(FlowLine(text="Hi"))                                                          # never voiced: owed, not stale
        assert not f(FlowLine(text="Hi", audio_asset_id="a", audio_text="Hi"))                     # an older line: no pace stamped
        assert f(FlowLine(text="Hi you", audio_asset_id="a", audio_text="Hi"))
        assert not f(FlowLine(text="Hi", audio_asset_id="a", audio_text="Hi", audio_speed=1.0))     # none means 1.0
        assert f(FlowLine(text="Hi", speed=1.2, audio_asset_id="a", audio_text="Hi", audio_speed=1.0))
