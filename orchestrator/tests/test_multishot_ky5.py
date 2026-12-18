"""KY5 (D251; proto04_keys 05, 07): a multishot pass — each shot's piece (its first key or its still, its other keys, its length at the
pass's rate), windows of at most `max_shots` shots and `max_seconds` meeting at a cut, the pass's held pictures (later pieces' first keys at
their cuts at full strength, the inner keys at the inner keys' strength kept `last_gap` before the next cut), the screenplay, and the
finished pass cut back into one take per shot (not the one in use)."""
from __future__ import annotations

import hashlib
import io
from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient
from PIL import Image

from loom2.api import create_app
from loom2.config import AppState
from loom2.models import registry
from loom2.multishot import Inner, MultishotSettings, Piece, Window, beats_of, recipe_of, snap_frames, split_pass, windows


def _piece(i: int, frames: int, inner: list[tuple[int, str]] = ()) -> Piece:
    return Piece(shot_id=f"sht_{i}", version="v1", name=f"Shot {i}", start_asset=f"ast_first{i}", start_kind="key", frames=frames,
                 inner=[Inner(frame=f, asset_id=a) for f, a in inner], action=f"she does thing {i}.")


def test_the_windows_and_the_held_pictures(monkeypatch):
    import loom2.multishot as m
    monkeypatch.setattr(m, "screenplay", lambda ws, story, pieces: " ".join(p.action for p in pieces))
    assert snap_frames(240, 8) == 241 and snap_frames(241, 8) == 241 and snap_frames(3, 8) == 9
    pieces = [_piece(1, 80, [(40, "ast_a40"), (79, "ast_a79")]), _piece(2, 80, [(40, "ast_b40")]), _piece(3, 80), _piece(4, 96), _piece(5, 48)]
    s = MultishotSettings(inner_strength=0.0)
    assert MultishotSettings().inner_strength == 0.6                                           # KQ14 (E89)
    ws = windows(None, None, pieces, s, 24, 8)
    assert [[p.shot_id for p in w.pieces] for w in ws] == [["sht_1", "sht_2", "sht_3"], ["sht_4", "sht_5"]]   # 10 s = 240 frames a pass
    assert ws[0].starts == [0, 80, 160] and ws[0].frames == 241 and ws[1].frames == 145
    assert [(b["frame"], b["asset_id"], b["strength"]) for b in beats_of(ws[0], s)] == [(80, "ast_first2", 1.0), (160, "ast_first3", 1.0)]   # KQ8 (b)
    w6 = MultishotSettings(inner_strength=0.6)
    got = [(b["frame"], b["asset_id"], b["strength"]) for b in beats_of(ws[0], w6)]
    assert got == [(40, "ast_a40", 0.6), (75, "ast_a79", 0.6), (80, "ast_first2", 1.0), (120, "ast_b40", 0.6), (160, "ast_first3", 1.0)]   # the last key 4 before the cut
    two = windows(None, None, pieces, MultishotSettings(max_shots=2), 24, 8)
    assert [len(w.pieces) for w in two] == [2, 2, 1]
    long = windows(None, None, [_piece(1, 400, [(300, "ast_x")])], s, 24, 8)
    assert long[0].pieces[0].frames == 240 and long[0].pieces[0].inner == []                    # one shot longer than a pass: cut to it
    bad = windows(None, None, [_piece(1, 80), Piece(shot_id="sht_x", version="v1", name="x", problem="no key"), _piece(3, 80)], s, 24, 8)
    assert [p.shot_id for p in bad[0].pieces] == ["sht_1", "sht_3"]                             # a shot that cannot go in is left out


def test_the_recipe_is_an_i2v_on_the_multishot_model():
    spec = registry.multishot_specs()[0]
    assert spec.recipes.multishot and spec.recipes.i2v and spec.recipes.beats
    w = Window(pieces=[_piece(1, 80), _piece(2, 80)], starts=[0, 80], frames=161, seconds=6.71, screenplay="2 shots. Shot 1: a. Cut to shot 2: b.")
    r = recipe_of(w, MultishotSettings(seed=7, inner_strength=0.0), spec)
    assert r["kind"] == "i2v" and r["model_id"] == spec.id and r["start_asset"] == "ast_first1" and r["frames"] == 161 and r["fps"] == 24
    assert (r["width"], r["height"]) == tuple(spec.geometry.tiers["draft"]) and r["seeds"] == [7]
    assert r["beats"] == [{"frame": 80, "asset_id": "ast_first2", "strength": 1.0}] and r["prompt_text"] == w.screenplay
    from loom2.recipes import I2V
    I2V.model_validate(r)                                                                       # the panels' recipe, as it is


def _png(rgb=(40, 40, 48)) -> tuple[bytes, str]:
    buf = io.BytesIO()
    Image.new("RGB", (64, 36), rgb).save(buf, format="PNG")
    data = buf.getvalue()
    return data, hashlib.sha256(data).hexdigest()


def test_the_plan_and_the_pass_cut_back(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "M", "size_cap_gb": 10}, headers=H)
        made = []
        for n, title in enumerate(("One", "Two", "Three")):
            sid = cl.post("/story/flow/shots", json={"title": title, "scene": "new"}, headers=H).json()["shot_id"]
            v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
            stage = cl.get(f"/stages/{v['stage_id']}", headers=H).json()
            cam = v["camera_id"] or stage["active_camera"]
            r0 = (v.get("range") or {}).get("start", stage["range"]["start"])
            if n < 2:                                                                            # the third shot has no key and no still
                for f in (r0, r0 + 40):
                    data, sha = _png((40 + n * 30 + f % 7, 40, 48))
                    assert cl.put(f"/blobs/{sha}", content=data, headers=H).status_code == 200
                    take = {"frame": f, "camera_id": cam, "revision": stage["revision"], "size": {"w": 64, "h": 36}, "passes": {"clay": sha}, "stamp": f"s{f}"}
                    assert cl.post(f"/story/shots/{sid}/versions/{v['id']}/keys", json=take, headers=H).status_code == 200
            made.append((sid, v["id"]))
        r = cl.post("/story/multishot/plan", json={"shot_ids": [s for s, _ in made], "settings": {"inner_strength": 0.6}}, headers=H)
        assert r.status_code == 200, r.text
        plan = r.json()
        assert plan["model_id"] == registry.multishot_specs()[0].id and plan["fps"] == 24
        assert [p["shot_id"] for p in plan["skipped"]] == [made[2][0]] and "no key on its first frame" in plan["skipped"][0]["problem"]
        (one,) = plan["passes"]
        w = one["window"]
        assert [p["shot_id"] for p in w["pieces"]] == [made[0][0], made[1][0]] and all(p["start_kind"] == "key" for p in w["pieces"])
        assert w["screenplay"].startswith("2 shots.") and "Cut to shot 2, medium shot:" in w["screenplay"]   # D253: its framing (a new scene: no figure, the lens)
        n0 = w["pieces"][0]["frames"]
        assert one["recipe"]["start_asset"] == w["pieces"][0]["start_asset"]
        assert [(b["frame"], b["strength"]) for b in one["recipe"]["beats"]][:2] == [(w["pieces"][0]["inner"][0]["frame"], 0.6), (n0, 1.0)]
        assert one["origin_payload"]["pieces"][1]["start"] == n0

        # the finished pass cut back: one clip per piece, a take of its shot (not the one in use), the pass and its first key its parents
        svc = app.state.services
        q = svc.queue
        from loom2.clips import ClipStore
        tmp = tmp_path / "frames"
        tmp.mkdir()
        total = one["recipe"]["frames"]
        paths = []
        cut = n0 - 2                                                                             # the model cuts ≈ 2 frames early (E88)
        for i in range(total):
            p = tmp / f"{i:06d}.png"
            Image.new("RGB", (64, 36), (i % 50, 0 if i < cut else 200, 0)).save(p)
            paths.append(p)
        clips = ClipStore(q.ws)
        rec = clips.create(paths, model_id=one["recipe"]["model_id"], preset="draft", prompt="pass", seed=3, fps=24, start_asset_id=one["recipe"]["start_asset"])
        rec = clips.encode_proxy(rec)
        pass_asset = q.catalogue.ingest_file(q.ws.path / rec.proxy_path, kind="video", in_place=True, suite="story", model_id=rec.model_id,
                                             params={"clip_id": rec.id}, frames=rec.frames, w=rec.w, h=rec.h)
        rec.asset_id = pass_asset.id
        clips.save(rec)
        job = SimpleNamespace(id="job_ms", batch_id=None, log_tail=[])
        ids = split_pass(q, job, rec.id, pass_asset.id, one["origin_payload"])
        assert len(ids) == 2 and job.log_tail == []
        first, second = clips.get(ids[0]), clips.get(ids[1])
        assert first.frames == cut and second.params["multishot"] == rec.id and second.params["piece"] == 2   # split where the picture cuts
        assert second.params["start"] == cut and second.params["asked_start"] == n0
        with Image.open(clips.frame_path(second.id, 0)) as im:
            assert im.getpixel((0, 0))[:2] == (cut % 50, 200)                                    # the piece starts at the real cut
        a = cl.get(f"/assets/{second.asset_id}", headers=H).json()
        assert a["lineage_kind"] == "multishot" and pass_asset.id in a["parents"]
        for (sid, vid), cid in zip(made, ids):
            v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
            assert any(t["kind"] == "clip" and t["id"] == cid for t in v["takes"]) and v["clip_id"] != cid   # a take, not the one in use


def test_a_keys_own_strength(monkeypatch):
    """D252: a key's own strength over the pass's; a key with one is held even when the pass holds none; the first keys at 1."""
    import loom2.multishot as m
    monkeypatch.setattr(m, "screenplay", lambda ws, story, pieces: "")
    a = _piece(1, 80, [(30, "ast_a30"), (60, "ast_a60")])
    a.inner[0].strength = 1.0
    b = _piece(2, 80, [(40, "ast_b40")])
    b.inner[0].strength = 0.3
    (w,) = windows(None, None, [a, b], MultishotSettings(), 24, 8)
    assert [(x["frame"], x["strength"]) for x in beats_of(w, MultishotSettings())] == [(30, 1.0), (60, 0.6), (80, 1.0), (120, 0.3)]
    assert [(x["frame"], x["strength"]) for x in beats_of(w, MultishotSettings(inner_strength=0.0))] == [(30, 1.0), (80, 1.0), (120, 0.3)]


def test_the_clip_nodes_hold_each_keys_strength():
    """D252: Picture to clip and Clip from depth hold a key at its own strength, else the node's key strength; a picture wired by hand has none."""
    from loom2.nodegraph import KINDS, Value
    from loom2.nodegraph.kinds import held_keys, held_strengths
    shot = Value(type="keys", meta={"keys": [{"frame": 0, "asset_id": "ast_k0", "source": "shot", "strength": 0.5},
                                             {"frame": 40, "asset_id": "ast_k40", "source": "shot", "strength": 0.4},
                                             {"frame": 80, "asset_id": "ast_k80", "source": "shot", "strength": None}]})
    ins = {"keys": shot, "key:90": Value(type="picture", asset_id="ast_hand")}
    held, _ = held_keys(ins)
    assert held_strengths(ins, held) == {0: 0.5, 40: 0.4}
    k = KINDS["picture_to_clip"]
    p = k.props.model_validate({"frames": 113})
    prepared = {"start": "ast_k0", "end": None, "keys": {40: "ast_k40", 80: "ast_k80", 90: "ast_hand"}, "strengths": {40: 0.4}}
    r = k.recipe(p, ins, prepared, "full")
    assert [(b["frame"], b["strength"]) for b in r["beats"]] == [(40, 0.4), (80, p.key_strength), (90, p.key_strength)]


def test_the_framing_words(monkeypatch):
    """D253: each shot's framing as its camera sees its main figure — the size from the frame's height it fills, the side against its
    facing (+Z at yaw 0, its right −X), a high angle; the figure named, no pronoun; no figure: the lens."""
    import loom2.stages as stages
    from loom2.multishot import framing_of
    from loom2.stages import StageCamera, StageObject, Transform

    def stage(cam, objs):
        return SimpleNamespace(cameras=[cam], objects=objs, size={"w": 1920, "h": 1080})
    fig = lambda yaw=0.0: StageObject(id="o1", kind="mannequin", name="Fig", profile_id="prf_1", transform=Transform(rot=[yaw, 0, 0]))
    cases = [
        (StageCamera(id="c", pos=[0, 1.4, 5.2], target=[0, 0.95, 0], focal_mm=35), [fig()], "wide shot, from the front"),
        (StageCamera(id="c", pos=[-2.6, 1.5, 3.2], target=[0, 1.05, 0], focal_mm=45), [fig()], "full shot, three-quarter on Nora's right"),
        (StageCamera(id="c", pos=[3.0, 1.4, 0.0], target=[0, 1.2, 0], focal_mm=85), [fig()], "close shot, from Nora's left side"),
        (StageCamera(id="c", pos=[0, 1.4, -3.0], target=[0, 1.0, 0], focal_mm=50), [fig()], "medium shot, from behind Nora"),
        (StageCamera(id="c", pos=[0, 6.0, 2.0], target=[0, 0.5, 0], focal_mm=24), [fig()], "wide shot, from the front from above"),
        (StageCamera(id="c", pos=[0, 1.4, 5.2], target=[0, 0.95, 0], focal_mm=85), [], "close shot"),
    ]
    for cam, objs, want in cases:
        monkeypatch.setattr(stages, "StageStore", lambda ws, _s=stage(cam, objs): SimpleNamespace(get=lambda sid: _s))
        v = SimpleNamespace(stage_id="stg_1", camera_id="c")
        story = SimpleNamespace(shot=lambda sid: SimpleNamespace(version=lambda vid: v), profile=lambda pid: SimpleNamespace(name="Nora"))
        assert framing_of(object(), story, "sht_1", "v1") == want, (cam, want)


def test_a_later_pass_is_led_in(monkeypatch):
    """D256 (E90): a pass after the first starts `lead` frames in — its first shot's first key held at its cut, the words naming the
    previous pass's last shot first — and its payload asks the split to trim the lead."""
    import loom2.multishot as m
    from loom2.multishot import led, origin_payload
    monkeypatch.setattr(m, "screenplay", lambda ws, story, pieces: " | ".join(p.name for p in pieces))
    ws_ = windows(None, None, [_piece(1, 120), _piece(2, 120), _piece(3, 120, [(56, "ast_c56")])], MultishotSettings(), 24, 8)
    assert [len(w.pieces) for w in ws_] == [2, 1] and ws_[1].starts == [0]
    w = led(None, None, ws_[1], ws_[0], 9, 8, 24)
    assert w.lead == 9 and w.starts == [9] and w.frames == 129 and w.screenplay == "Shot 2 | Shot 3"
    assert [(b["frame"], b["asset_id"], b["strength"]) for b in beats_of(w, MultishotSettings())] == [(9, "ast_first3", 1.0), (65, "ast_c56", 0.6)]
    assert origin_payload(w)["lead"] == 9 and origin_payload(w)["pieces"][0]["start"] == 9


def test_the_chain_queues_the_next_pass(tmp_path: Path):
    """D256: a led pass trimmed at its real cut; when a pass lands with more to come, the next is queued as an extension of it."""
    from loom2.clips import ClipStore
    from loom2.multishot import queue_next
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "C", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "C", "scene": "new"}, headers=H).json()["shot_id"]
        vid = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]["id"]
        q = app.state.services.queue
        spec = registry.multishot_specs()[0]
        tmp = tmp_path / "f"; tmp.mkdir()
        paths = []
        for i in range(30):
            p = tmp / f"{i:06d}.png"
            Image.new("RGB", (64, 36), (0, 0 if i < 10 else 200, i)).save(p)       # the lead's frames, the cut at 10
            paths.append(p)
        clips = ClipStore(q.ws)
        rec = clips.encode_proxy(clips.create(paths, model_id=spec.id, preset="draft", prompt="pass", seed=1, fps=24, start_asset_id=""))
        a = q.catalogue.ingest_file(q.ws.path / rec.proxy_path, kind="video", in_place=True, suite="story", model_id=rec.model_id,
                                    params={"clip_id": rec.id}, frames=rec.frames, w=rec.w, h=rec.h)
        rec.asset_id = a.id; clips.save(rec)
        job = SimpleNamespace(id="job_c", batch_id=None, log_tail=[])
        payload = {"lead": 9, "pieces": [{"shot_id": sid, "version": vid, "name": "C", "start": 9, "frames": 20, "start_asset": None}]}
        (pid,) = split_pass(q, job, rec.id, a.id, payload)
        piece = clips.get(pid)
        assert piece.params["start"] == 10 and piece.frames == 19                     # the lead trimmed at its real cut
        nxt = {"recipe": {"kind": "i2v", "model_id": spec.id, "start_asset": "ast_placeholder", "prompt_text": "next", "frames": 41, "fps": 24,
                          "width": 1024, "height": 576, "preset": "draft", "beats": [], "seeds": [3]},
               "origin_payload": {"lead": 9, "pieces": []}}
        jid = queue_next(q, job, rec.id, {**payload, "next": [nxt, {"recipe": {}, "origin_payload": {}}]})
        j = cl.get(f"/jobs/{jid}", headers=H).json()
        assert j["recipe"]["extend_from"] == {"clip_id": rec.id, "lead": 9} and j["recipe"]["start_asset"] != "ast_placeholder"
        assert j["origin"]["surface"] == "multishot" and len(j["origin"]["payload"]["next"]) == 1     # the rest of the chain rides on
        assert cl.get(f"/assets/{j['recipe']['start_asset']}", headers=H).json()["params"]["frame_index"] == 29   # the pass's last frame
        assert queue_next(q, job, rec.id, payload) is None                           # the chain's end


def test_a_swing_at_a_cut_is_dropped(tmp_path: Path):
    """D258: frames changing far past the pass's usual next to a cut are one move — one frame a hard cut, a short run a swing dropped
    from both pieces, a run too long to be a swing left where it is (the cut at its largest change)."""
    from loom2.multishot import cut_spans

    def clip(name: str, colour) -> list[Path]:
        d = tmp_path / name; d.mkdir()
        out = []
        for i in range(60):
            p = d / f"{i:06d}.png"
            Image.new("RGB", (32, 18), colour(i)).save(p)
            out.append(p)
        return out
    grain = lambda i: i % 3                                                     # the pass's usual small change
    hard = clip("hard", lambda i: (grain(i), 0 if i < 30 else 200, 0))
    swing = clip("swing", lambda i: (grain(i), 0 if i < 27 else 200 if i >= 33 else 40 * (i - 26), 0))   # 27 … 32 move
    long = clip("long", lambda i: (grain(i), 0 if i < 10 else 200 if i >= 50 else 5 * (i - 9), 0))       # a 40-frame move
    assert cut_spans(lambda n: hard[n], 60, [30]) == [(30, 30)]
    assert cut_spans(lambda n: swing[n], 60, [30]) == [(27, 33)]                  # the earlier piece ends at 26, the later starts at 33
    (span,) = cut_spans(lambda n: long[n], 60, [30])
    assert span[0] == span[1]                                                     # not a swing: a plain cut
