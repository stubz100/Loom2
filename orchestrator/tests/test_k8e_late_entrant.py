"""D216 (K8e, E76c): a figure that comes into view after the shot's first frame is performed from its first frame in view — the batches
planned over the frames from there (their pose guide read from it), its reference placed by that frame's pose, the layer empty before it;
the Animate figure node starts at its guide's first posed frame."""
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from loom2.finals import first_in_view, plan_batches, whole_in_view  # noqa: E402
from loom2.nodegraph.kinds import pose_start  # noqa: E402
from test_facing_d158 import _kp  # noqa: E402

EMPTY = [[0.0, 0.0, 0.0] for _ in range(18)]


def test_the_batches_begin_where_the_figure_comes_in():
    assert plan_batches(161) == [{"frames": 77, "offset": 0}, {"frames": 77, "offset": 77}, {"frames": 17, "offset": 149}]   # as before
    assert plan_batches(161, 82) == [{"frames": 77, "offset": 82}, {"frames": 9, "offset": 159}]                          # E76c's woman: from 82
    assert plan_batches(81, 0) == plan_batches(81)
    assert sum(b["frames"] for b in plan_batches(40, 30)) >= 10 and plan_batches(40, 30)[0]["offset"] == 30


def test_the_first_frame_in_view_is_the_first_whole_figure():
    half = _kp(False)
    half[10][2] = half[13][2] = 0.0                                                     # its ankles not seen yet: not whole
    assert not whole_in_view(EMPTY, 128, 128) and not whole_in_view(half, 128, 128) and whole_in_view(_kp(False), 128, 128)
    assert first_in_view([EMPTY] * 5 + [half] * 2 + [_kp(False)] * 3, 128, 128) == 7
    assert first_in_view([_kp(False)] * 3, 128, 128) == 0 and first_in_view([EMPTY] * 3, 128, 128) is None


def test_a_guide_starts_at_its_first_posed_frame(tmp_path: Path):
    paths = []
    for i in range(6):
        a = np.zeros((32, 32, 3), np.uint8)
        if i >= 4:
            a[10:20, 15] = (255, 0, 0)                                                   # a limb drawn from frame 4
        paths.append(tmp_path / f"{i:04d}.png")
        Image.fromarray(a).save(paths[-1])
    assert pose_start(paths) == 4 and pose_start(paths[4:]) == 0 and pose_start([]) == 0


def test_a_late_layer_is_performed_from_its_first_frame_in_view(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.catalogue import Catalogue
    from loom2.config import AppState
    from loom2.finals import FinalStore
    from loom2.groups import GroupStore
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    from test_finals_d111 import _figure_ref
    from test_graph_parity_d64 import _pin_review
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        ws = Workspace(tmp_path / "proj")
        cat = Catalogue(ws, [32], session_id="t")
        front = cat.ingest_file(_figure_ref(tmp_path / "front.png"), kind="image", move=False, suite="stage")
        st = StoryStore(ws)
        p = st.create_profile("Ines", "character", GroupStore(ws, cat), appearance="a young woman in a red raincoat")
        st.set_anim_ref(p.id, "v1", "front", front.id)
        stage = cl.post("/stages", json={"name": "Street"}, headers=H).json()
        png = ws.temp_dir / "p.png"
        png.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (128, 128), (128, 128, 128)).save(png)
        n = 20
        data = {"name": "Shot", "stage_id": stage["id"], "camera_id": stage["cameras"][0]["id"], "stage_revision": 0, "range": {"start": 0, "end": 19}, "rate": 16,
                "size": {"w": 128, "h": 128}, "frames": n,
                "layers": [{"id": "plate", "kind": "plate", "name": "Street", "method": "projected"}, {"id": "fig", "kind": "figure", "name": "Ines", "object_id": "fig_1", "method": "move", "profile_id": p.id},
                           {"id": "shadows", "kind": "shadows", "name": "Shadows", "method": "stage"}]}
        f = FinalStore(ws).create(data, {"plate": {"depth": [png] * n, "clay": [png] * n}, "fig": {"pose": [png] * n, "depth": [png] * n}, "shadows": {"clay": [png] * n}},
                                  {"fig": [EMPTY] * 8 + [_kp(False)] * 12})       # out of view for its first 8 frames
        r = cl.post(f"/finals/{f.id}/layers/fig/run", json={}, headers=H)
        assert r.status_code == 200, r.text
        assert r.json()["start"] == 8 and r.json()["placed"]                              # placed by frame 8's pose, not frame 0's empty one
        job = next(j for j in cl.get("/jobs", headers=H).json()["items"] if j["id"] == r.json()["job_id"])
        assert job["recipe"]["chain"]["offset"] == 8                                      # the guide read from frame 8
        lay = next(x for x in FinalStore(ws).get(f.id).layers if x.id == "fig")
        assert lay.start == 8

        # K8e's rig: a small figure walking in is windowed from the frame it is whole in the frame — not earlier, when its window (held
        # from that frame) would cut it at its edge
        from test_window_d163 import _figure
        half = [_figure(-20 + 2 * i, 60, 40) for i in range(10)]                         # crossing the frame's left edge, cut by it
        whole = [_figure(4 + 2 * i, 60, 40) for i in range(10)]                          # then whole, small
        f2 = FinalStore(ws).create({**data, "name": "Late"}, {"plate": {"depth": [png] * n, "clay": [png] * n}, "fig": {"pose": [png] * n, "depth": [png] * n},
                                                             "shadows": {"clay": [png] * n}}, {"fig": [EMPTY] * 0 + half + whole})
        r = cl.post(f"/finals/{f2.id}/layers/fig/run", json={}, headers=H)
        assert r.status_code == 200, r.text
        lay = next(x for x in FinalStore(ws).get(f2.id).layers if x.id == "fig")
        assert lay.window and r.json()["window"] and r.json()["start"] == next(i for i, k in enumerate(half + whole) if whole_in_view(k, 128, 128))


def test_a_late_figures_window_is_judged_from_its_first_frame_in_view():
    """K8e's rig: E76c's man was passed close by the camera before he came in (his points huge), so D163's rule — at least the frame's pixels
    on every frame — gave him no window and he was performed full frame, 60 px tall (Wan drew a second, close man in the empty frame). Judged
    from his first frame in view, he gets one; the frames before it hold that frame's window."""
    from test_window_d163 import H, W, _figure
    from loom2.finals import first_in_view, layer_window
    close = [_figure(420, -300, 1400) for _ in range(6)]                                # passed close by: no window would hold him small
    small = [_figure(80 + i, 300, 50) for i in range(14)]                               # then whole, small, at the frame's left
    kps = close + small
    assert layer_window(kps, 20) == []                                                  # the rule over every frame, as before
    wins = layer_window(kps, 20, (W, H))
    s = first_in_view(kps, W, H)
    assert s == 6 and len(wins) == 20 and min(w[2] for w in wins[s:]) > 4 and wins[:s] == [wins[s]] * s
    standing = [_figure(400, 200, 120)] * 20                                            # in view from the first frame: the window as before
    assert layer_window(standing, 20, (W, H)) == layer_window(standing, 20)
