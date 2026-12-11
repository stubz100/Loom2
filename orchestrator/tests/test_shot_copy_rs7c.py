"""RS7c (D225, proto02 08 §7.21): *Copy to other shots…*, the Draft graph — copied into each picked shot's version in use and bound to it:
the scene's passes read the target's final on the matching layer, a character's nodes go onto the same character's figure (its reference,
its pose, its window and start the target's; its node ids and labels the target's), a character the target lacks left out with its nodes
(what read its Over reads what was under it, the union of actors the other side), a pass of the source's scene the target's of the same name,
the source's own still left out and listed, a picture from the Bin kept, Redraw on the target's scene with only the characters it has, a
pass over frames owed; no takes. The target's own draft kept as a graph of its own and replaced in place (its Post graph still reads it),
a version with no draft given one, a final version left as it was; the copy remembers its source, through the author's edits."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.finals import Final, FinalLayer, FinalStore  # noqa: E402
from loom2.nodegraph import Graph, Node, Take, Value  # noqa: E402
from loom2.nodegraph.store import GraphStore  # noqa: E402
from loom2.stages import StageStore  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _png(p: Path) -> Path:
    p.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.zeros((8, 8, 3), np.uint8)).save(p)
    return p


def _fig(lid: str, name: str, profile: str, ref: str | None, pose: str | None, **kw) -> FinalLayer:
    return FinalLayer(id=lid, kind="figure", name=name, method="generated", profile_id=profile, status="done", reference_asset_id=ref, guide_asset_id=pose,
                      batches=[{"k": 0, "job_id": "job_x", "clip_id": "clp_x"}], **kw)


def _final(shot: str, v: str, stage: str, cam: str, figs: list[FinalLayer]) -> Final:
    plate = FinalLayer(id="plate", kind="plate", name="the plate", method="projected", status="done")
    shadows = FinalLayer(id="shadows", kind="shadows", name="the shadows", method="rendered", status="done", passes={"clay": 5})
    return Final(stage_id=stage, camera_id=cam, stage_revision=1, range={"start": 0, "end": 10}, size={"w": 832, "h": 480}, frames=5,
                 shot_id=shot, shot_version=v, layers=[plate, shadows, *figs])


def _sp(nid: str, layer: str, name: str, fid: str) -> Node:
    return Node(id=nid, kind="scene_pass", label=nid, props={"final_id": fid, "layer": layer, "pass": name})


def _source_draft(fid: str, clay: str, sheet: str, still: str) -> list[Node]:
    take = Take(fingerprint="f", at="2026-12-11T10:00:00Z", outputs={"out": Value(type="frames", paths=["x.png"])})
    nodes = [_sp("plate", "plate", "beauty", fid), _sp("plate_depth", "plate", "depth", fid), _sp("plate_clay", "plate", "clay", fid),
             _sp("shadow", "shadows", "clay", fid)]
    for nid, name in (("fig_n", "Nora"), ("fig_m", "Man")):
        nodes += [Node(id=f"{nid}_ref", kind="picture_asset", label=f"{name}'s reference", props={"asset_id": f"ast_{nid}_ref"}),
                  Node(id=f"{nid}_pose", kind="sequence_asset", label=f"{name}'s pose", props={"asset_id": f"ast_{nid}_pose"}),
                  Node(id=nid, kind="animate_figure", label=name, props={"prompt": f"{name} walks", "seed": 5, "window": [[0, 0, 1]], "frame_size": [832, 480]},
                       inputs={"reference": {"node": f"{nid}_ref"}, "guide": {"node": f"{nid}_pose"}}, takes=[take], picked=0),
                  _sp(f"{nid}_depth", nid, "depth", fid),
                  Node(id=f"{nid}_silhouette", kind="depth_difference", label=f"{name}'s silhouette", inputs={"depth": {"node": f"{nid}_depth"}, "bare": {"node": "plate_depth"}}),
                  Node(id=f"{nid}_matte", kind="matte_performance", label=f"{name}'s matte", inputs={"figure": {"node": nid, "out": "window"}})]
    nodes += [Node(id="actors_1", kind="mask_union", label="the actors", inputs={"a": {"node": "fig_n_silhouette"}, "b": {"node": "fig_m_silhouette"}}),
              Node(id="shaded", kind="shade", label="the plate in its shadows",
                   inputs={"picture": {"node": "plate"}, "lit": {"node": "shadow"}, "unlit": {"node": "plate_clay"}, "actors": {"node": "actors_1"}}),
              Node(id="fig_n_over", kind="over", label="with Nora", props={"grow": 36},
                   inputs={"bg": {"node": "shaded"}, "fg": {"node": "fig_n"}, "matte": {"node": "fig_n_matte"}, "region": {"node": "fig_n_silhouette"}}),
              Node(id="fig_m_over", kind="over", label="the shot", props={"grow": 36},
                   inputs={"bg": {"node": "fig_n_over"}, "fg": {"node": "fig_m"}, "matte": {"node": "fig_m_matte"}, "region": {"node": "fig_m_silhouette"}}),
              Node(id="repair", kind="video_pass", label="Repair", props={"preset": "repair", "strength": 0.3, "area": [1, 2, 30, 40]},
                   inputs={"frames": {"node": "fig_m_over"}}),
              # a still branch: the scene's clay pass, a character sheet from the Bin, the shot's own still held
              Node(id="clay_pass", kind="picture_asset", label="the clay pass", props={"asset_id": clay}),
              Node(id="sheet", kind="picture_asset", label="Nora's sheet", props={"asset_id": sheet}),
              Node(id="held", kind="picture_asset", label="the still", props={"asset_id": still}),
              Node(id="redraw", kind="redraw", label="the still drawn", inputs={"picture": {"node": "clay_pass"}},
                   props={"prompt": "a quay at dusk", "mentions": [{"group_id": "g1", "name": "Nora", "profile_id": "prf_nora"},
                                                                    {"group_id": "g2", "name": "Man", "profile_id": "prf_man"}], "stage_id": "x", "camera_id": "y"})]
    return nodes


def test_the_draft_graph_is_copied_bound_to_each_shot(tmp_path: Path):
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st, store, gs, cat = StoryStore(ws), FinalStore(ws), GraphStore(ws.path), app.state.services.catalogue
        a, b, c, d = (cl.post("/story/flow/shots", json={"title": t, "scene": "new"}).json()["shot_id"] for t in ("Gate", "Quay", "Pier", "Done"))
        va, vb = st.shot(a).version("v1"), st.shot(b).version("v1")
        assert va.stage_id and va.camera_id and vb.stage_id and (va.stage_id, va.camera_id) != (vb.stage_id, vb.camera_id)
        clay = cat.ingest_file(_png(tmp_path / "c.png"), params={"stage_id": va.stage_id, "camera_id": va.camera_id, "pass": "clay"}).id
        sheet = cat.ingest_file(_png(tmp_path / "s.png")).id
        still = cat.ingest_file(_png(tmp_path / "st.png"), params={"stage_id": va.stage_id, "camera_id": va.camera_id}).id
        StageStore(ws).set_passes(vb.stage_id, {"camera_id": vb.camera_id, "assets": {"clay": "ast_bclay"}}, None)
        fa = _final(a, "v1", va.stage_id, va.camera_id, [_fig("fig_n", "Nora", "prf_nora", "ast_fig_n_ref", "ast_fig_n_pose"),
                                                         _fig("fig_m", "Man", "prf_man", "ast_fig_m_ref", "ast_fig_m_pose")])
        fb = _final(b, "v1", vb.stage_id, vb.camera_id, [_fig("fig_q", "Nora (coat)", "prf_nora", "ast_q_ref", "ast_q_pose", window=[[10, 0, 0.5]], start=4)])
        for f in (fa, fb):
            store.save(f)
        src = gs.create(Graph(id="grf_src", name="Gate · draft", nodes=_source_draft(fa.id, clay, sheet, still), output="repair"))
        st.set_shot_draft(a, "v1", src.id)
        # Quay's own draft and its Post graph reading it; Done's version final with a draft of its own
        assert cl.post(f"/story/shots/{b}/versions/v1/draft", json={"starter": "empty"}).status_code == 200
        own_b = st.shot(b).version("v1").draft_graph_id
        assert cl.post(f"/story/shots/{b}/versions/v1/post", json={}).status_code == 200
        assert cl.post(f"/story/shots/{d}/versions/v1/draft", json={"starter": "empty"}).status_code == 200
        st._change_part(d, lambda part, _r: part.model_copy(update={"versions": [x.model_copy(update={"state": "final"}) for x in part.versions]}))

        r = cl.post(f"/story/shots/{a}/copy", json={"to": [b, c, d], "draft": True, "post": False})
        assert r.status_code == 200, r.text
        rep = {x["shot_id"]: x for x in r.json()["items"]}
        assert rep[b]["copied"] and not rep[b]["skipped"]
        assert "final" in rep[d]["skipped"] and gs.get(st.shot(d).version("v1").draft_graph_id).nodes == []   # a final version keeps its draft
        listed = rep[b]["listed"]
        assert listed[0].startswith("Man: not in this shot")                       # the unmatched first
        assert "Repair: draw its area again" in listed and any(x.startswith("the still: Gate's own picture") for x in listed)
        assert any("Man not in this shot" in x for x in listed)                      # Redraw keeps only the characters Quay has

        vb2 = st.shot(b).version("v1")
        assert vb2.draft_graph_id == own_b                                           # replaced in place: Quay's Post graph still reads it
        g = gs.get(own_b)
        by = {n.id: n for n in g.nodes}
        assert not any(n.takes or n.picked is not None for n in g.nodes)            # no takes: every node to make
        assert not any(x.startswith("fig_m") or x == "fig_n" for x in by)            # the Man's nodes left out; Nora's renamed to Quay's figure
        assert {"fig_q", "fig_q_ref", "fig_q_pose", "fig_q_depth", "fig_q_matte", "fig_q_over"} <= set(by)
        assert by["fig_q"].label == "Nora (coat)" and by["fig_q_ref"].props["asset_id"] == "ast_q_ref" and by["fig_q_pose"].props["asset_id"] == "ast_q_pose"
        assert by["fig_q"].props["window"] == [[10, 0, 0.5]] and by["fig_q"].props["start"] == 4 and by["fig_q"].props["prompt"] == "Nora walks"
        assert all(n.props["final_id"] == fb.id for n in g.nodes if n.kind == "scene_pass") and by["fig_q_depth"].props["layer"] == "fig_q"
        assert "actors_1" not in by and by["shaded"].inputs["actors"].node == "fig_q_silhouette"   # the union of one: that side
        assert by["repair"].inputs["frames"].node == "fig_q_over" and g.output == "repair"        # the Man's Over: what was under it
        assert "area" not in by["repair"].props and by["repair"].props["strength"] == 0.3
        assert by["clay_pass"].props["asset_id"] == "ast_bclay" and by["sheet"].props["asset_id"] == sheet and "held" not in by
        assert by["redraw"].props["stage_id"] == vb.stage_id and by["redraw"].props["camera_id"] == vb.camera_id
        assert [m["profile_id"] for m in by["redraw"].props["mentions"]] == ["prf_nora"]
        kept = gs.get(g.copied_from["kept"])
        assert kept.name.endswith("before a copy from Gate") and kept.nodes == []    # Quay's own draft kept first
        assert g.copied_from["shot_id"] == a and g.copied_from["graph_id"] == src.id
        post = gs.get(vb2.post_graph_id)
        assert post.nodes[0].props["graph_id"] == own_b
        # the author's edit keeps the lineage
        put = cl.put(f"/graphs/{own_b}", json={"graph": {**g.model_dump(mode="json", exclude={"copied_from"}), "name": "edited"}, "base": g.revision})
        assert put.status_code == 200, put.text
        assert gs.get(own_b).name == "edited" and gs.get(own_b).copied_from["shot_id"] == a

        # Pier had no draft: one made and named, its scene passes listed (no final), no figures for it
        vc = st.shot(c).version("v1")
        assert rep[c]["copied"] and vc.draft_graph_id
        gc = gs.get(vc.draft_graph_id)
        assert gc.name == "Pier · draft" and gc.copied_from["shot_id"] == a and "kept" not in gc.copied_from
        assert not any(n.kind == "scene_pass" for n in gc.nodes) and any("render its scene" in x for x in rep[c]["listed"])
        assert any(x.startswith("Nora: not in this shot") for x in rep[c]["listed"])


def test_nothing_ticked_or_no_draft_is_refused(tmp_path: Path):
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        a, b = (cl.post("/story/flow/shots", json={"title": t, "scene": "new"}).json()["shot_id"] for t in ("Gate", "Quay"))
        r = cl.post(f"/story/shots/{a}/copy", json={"to": [b], "draft": False, "post": False})
        assert r.status_code == 422 and "tick what to copy" in r.json()["detail"]
        r = cl.post(f"/story/shots/{a}/copy", json={"to": [b], "draft": True, "post": False})
        assert r.status_code == 422 and "no Draft graph" in r.json()["detail"]
