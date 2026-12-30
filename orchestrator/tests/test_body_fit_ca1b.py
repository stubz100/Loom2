"""CA1b (D104): a figure's skeleton fitted to its character — the dummy's front view (body.dummy_ratios, kept in step with the frontend's
builders.ts), the reference's proportions from SDPose (reference_ratios), the fit (fit_body), the `keypoints` job (SDPose wholebody on
RT-DETR boxes; its graph compiles against the pinned engine) and the Cast route that queues it; the first animation reference of an
untouched body is fitted by itself."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.body import Body, body_points, dummy_ratios, fit_body, rebase_body, reference_ratios, stance_note  # noqa: E402
from loom2.engine.graphs import compile_recipe  # noqa: E402
from loom2.groups import GroupStore  # noqa: E402
from loom2.recipes import Keypoints  # noqa: E402
from loom2.story import StoryStore, body_fit_origin  # noqa: E402

from fake_comfy import fake_person  # noqa: E402
from test_groups_d34 import _png, _setup  # noqa: E402
from test_lifecycle import Rig  # noqa: E402


def test_the_dummy_front_view():
    d = dummy_ratios(Body())
    # the default adult: the nose 0.18 above the shoulders' midpoint (builders.ts: 0.04·torso + 0.12·neck + 0.02·head, S3) over 1.55 nose → ankles
    assert d["head_neck"] == pytest.approx(0.18 / 1.55, abs=1e-3) and d["leg"] == pytest.approx(0.87 / 1.55, abs=1e-3)
    assert dummy_ratios(Body(neck=2.0))["head_neck"] > d["head_neck"] and dummy_ratios(Body(shoulders=0.8))["shoulders"] < d["shoulders"]
    assert dummy_ratios(Body(hands=0.5))["palm"] == pytest.approx(d["palm"] / 2)


def test_the_fit_finds_the_body_back():
    want = Body(height_m=1.62, build="slim", head=1.1, neck=1.6, torso=1.05, shoulders=0.85, arms=0.95, legs=0.9, hands=0.75, elbow=0.55, knee=0.48, feet=1.15)
    kept = Body(height_m=1.62, build="slim", feet=1.2, figure="male", hand_rest={"preset": "fist", "curl": 0.5})
    body, report = fit_body(dummy_ratios(want), kept, locks=("hips",))
    for k in ("head", "neck", "torso", "shoulders", "arms", "legs", "hands", "elbow", "knee", "feet"):   # the hips held: every factor comes back (S5: the feet too)
        assert getattr(body, k) == pytest.approx(getattr(want, k), abs=0.01), k
    assert (body.height_m, body.build, body.figure, body.hand_rest.preset) == (1.62, "slim", "male", "fist")   # the author's: kept
    assert all(abs(v["reference"] - v["fitted"]) < 1e-3 for v in report.values())
    free, report = fit_body(dummy_ratios(want), kept)                                              # S7: the hips free too — the ratios still met
    assert all(abs(v["reference"] - v["fitted"]) / v["reference"] < 0.01 for v in report.values())
    assert free.head == pytest.approx(want.head, abs=0.1) and free.neck == pytest.approx(want.neck, abs=0.15)   # the loose scale held near an adult
    drift, _ = fit_body({k: v for k, v in dummy_ratios(want).items() if k != "head_w"})            # without the ears the scale is looser still: the ratios met
    assert all(dummy_ratios(drift)[k] == pytest.approx(dummy_ratios(want)[k], abs=2e-3) for k in ("head_neck", "torso", "shoulders", "leg", "arm"))
    wild, _ = fit_body({"head_neck": 0.9, "shoulders": 0.01})                                     # out of reach: held at the bounds
    assert wild.neck == 3.0 and wild.shoulders == 0.6
    locked, _ = fit_body(dummy_ratios(want), Body(neck=1.2), locks=("neck", "hips"))              # CS2's locks: a locked factor is the author's
    assert locked.neck == 1.2


def test_a_body_from_before_cs1_reads_as_an_adult_rig(tmp_path: Path):
    """S3: ×1 an adult — a body stored before CS1 (the 6 cm neck, the pivot 8 cm under the nose) converts on read, every point where it
    was; in a profile record (schema 2 → 3) and in a stage's figure (schema 2 → 3); a body made now is never touched."""
    from loom2.fsio import atomic_write_json
    from loom2.stages import StageStore
    from loom2.story import Profile
    from loom2.workspace import Workspace
    old = {"head": 0.889, "torso": 1.225, "neck": 2.317, "legs": 0.88}
    b = Body.model_validate(rebase_body(old))
    assert b.neck == pytest.approx((2.317 + 0.889) / 2, abs=1e-4)                                   # Mara's ×2.32 is ×1.60
    nose_old = 0.44 * 1.225 + 0.06 * 2.317 + 0.08 * 0.889                                          # rig 1's nose over the spine
    nose_new = 0.44 * b.torso + 0.12 * b.neck + 0.02 * b.head
    top_old, top_new = 0.06 * 2.317 + 0.221 * 0.889, 0.12 * b.neck + 0.161 * b.head                 # and the head's top (bodyDims)
    assert nose_new == pytest.approx(nose_old, abs=1e-4) and top_new == pytest.approx(top_old, abs=1e-4)
    assert rebase_body({}) == {"neck": 1.0} and Body(neck=1.4).neck == 1.4 and Body.model_validate(Body(neck=1.4).model_dump()).neck == 1.4
    v1 = {"id": "v1", "label": "v1", "state": "open", "group_id": "grp_x", "body": old}
    p = Profile.model_validate({"schema_version": 2, "id": "prf_x", "name": "Mara", "cls": "character", "current": "v1", "versions": [v1]})
    assert p.schema_version == 3 and p.version("v1").body.neck == pytest.approx(1.603, abs=1e-3)
    assert Profile.model_validate(p.model_dump()).version("v1").body.neck == pytest.approx(1.603, abs=1e-3)   # read again: not again
    ws = Workspace.create(tmp_path / "p", name="P")
    store = StageStore(ws)
    st = store.create("A1")
    raw = st.model_dump() | {"schema_version": 2, "objects": [{"id": "fig_m", "kind": "mannequin", "name": "Mara", "body": old}]}
    atomic_write_json(store.dir / f"{st.id}.json", raw)
    again = store.get(st.id)
    assert again.schema_version == 5 and again.objects[0].body.neck == pytest.approx(1.603, abs=1e-3)   # U5: the stage reads at 4 (RS8: 5)


def test_the_reference_measured():
    r = reference_ratios(fake_person({"head_neck": 0.17, "shoulders": 0.24, "palm": 0.07}))
    assert r["head_w"] == pytest.approx(32 / 400, abs=1e-3)                                       # the fake's ears 32 px apart
    assert r["head_neck"] == pytest.approx(0.17, abs=2e-3) and r["shoulders"] == pytest.approx(0.24, abs=2e-3) and r["palm"] == pytest.approx(0.07, abs=2e-3)
    assert r["elbow_at"] == pytest.approx(0.5, abs=1e-3) and r["knee_at"] == pytest.approx(0.5, abs=1e-3)   # S6: the fake's joints halfway
    assert "toes" not in r                                                                         # no feet found
    f = fake_person()
    f["foot_keypoints_2d"] = [400, 444, 0.8, 410, 446, 0.8, 405, 438, 0.7, 430, 444, 0.8, 442, 446, 0.6, 436, 438, 0.7]
    assert reference_ratios(f)["toes"] == pytest.approx(float(sorted([(10 ** 2 + 2 ** 2) ** 0.5, (12 ** 2 + 2 ** 2) ** 0.5])[1] if False else ((10 ** 2 + 2 ** 2) ** 0.5 + (12 ** 2 + 2 ** 2) ** 0.5) / 2) / 400, abs=1e-4)   # S5: big ↔ small toe, the median of both
    p = fake_person()
    p["pose_keypoints_2d"][10 * 3 + 2] = 0.0                                                      # an ankle not found: not a whole figure
    with pytest.raises(ValueError, match="whole figure"):
        reference_ratios(p)


def test_the_keypoints_graph_compiles(tmp_path: Path, object_info: dict):
    from loom2.roster import Roster
    roster = Roster(tmp_path, [], "full")
    for rid, folder, name in (("sdpose-wholebody", "checkpoints", "sdpose_wholebody_fp16.safetensors"), ("rtdetr-v4", "diffusion_models", "rt_detr_v4-x-hgnet_fp16.safetensors")):
        (tmp_path / folder).mkdir(exist_ok=True); (tmp_path / folder / name).write_bytes(b"x")
    roster.scan()
    c = compile_recipe(Keypoints(asset_id="a"), roster, object_info, 0, "loom2/j", inputs={"image": "0000.png"})
    assert c.problems == [] and [n["class_type"] for n in c.graph.values()] == ["CheckpointLoaderSimple", "UNETLoader", "LoadImage", "RTDETR_detect",
                                                                                   "SDPoseKeypointExtractor", "PreviewAny"]


@pytest.mark.asyncio
async def test_a_reference_fits_the_body(tmp_path: Path, object_info: dict):
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Ines", "character", groups, appearance="Ines")
        rig.fake.people = [fake_person({"head_neck": 0.167, "shoulders": 0.234, "torso": 0.334, "leg": 0.499, "arm": 0.344, "palm": 0.06})]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1"))[0]
        done = await rig.wait(job.id)
        assert done.status == "done", done.error
        assert len(done.result["people"]) == 1 and done.result["fit"]["head_neck"]["fitted"] == pytest.approx(0.167, abs=0.002)
        v = st.profile(p.id).version("v1")
        assert v.body_fit_from == ref and v.body.neck > 1.4 and v.body.shoulders < 0.95 and v.body.height_m == 1.75   # ×1 an adult's neck (S3): the fake's long one
        assert len(v.body_points["pose"]) == 18 and len(v.body_points["hand_left"]) == 21 and v.body_points["canvas"]   # CS1: the points kept
        assert v.anim_ref_note is None                                                               # the fake stands in the A-pose (S8)
        assert done.result.get("asset_ids") is None                                                  # nothing new in the Catalogue
    finally:
        await rig.close()


@pytest.mark.asyncio
async def test_an_untouched_body_starts_from_the_sheet(tmp_path: Path, object_info: dict):
    """D168 (M9): the fit of a body nobody set starts from the sheet's words — Bram, "a heavy-set man", is fitted as a man, heavy, 1.78 m
    (the market walk's every body was "female · 1.75 m · average")."""
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Bram", "character", groups, appearance="a heavy-set man in his fifties, a bald head, a thick grey beard")
        rig.fake.people = [fake_person({"head_neck": 0.167, "shoulders": 0.234, "torso": 0.334, "leg": 0.499, "arm": 0.344, "palm": 0.06})]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1"))[0]
        done = await rig.wait(job.id)
        assert done.status == "done", done.error
        b = st.profile(p.id).version("v1").body
        assert (b.figure, b.build, b.height_m) == ("male", "heavy", 1.78) and b.neck > 1.4          # seeded, then fitted
    finally:
        await rig.close()


@pytest.mark.asyncio
async def test_an_arms_down_picture_fits_nothing(tmp_path: Path, object_info: dict):
    """D140: the body is fitted only on an A-pose — a read that finds the arms against the body fails the job with the way out, keeps the
    note, and leaves the body, its points and its picture as they were; the route then refuses until the reference is drawn again."""
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Mara", "character", groups, appearance="Mara")
        down = fake_person()
        b = down["pose_keypoints_2d"]
        b[4 * 3], b[7 * 3] = b[8 * 3], b[11 * 3]                                                  # the wrists at the hips: the arms down
        rig.fake.people = [down]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1"))[0]
        done = await rig.wait(job.id)
        assert done.status == "failed" and "only on an A-pose" in (done.error or "")
        v = st.profile(p.id).version("v1")
        assert v.anim_ref_note == "arms_close" and v.body is None and v.body_points is None and v.body_fit_from is None
    finally:
        await rig.close()


def test_the_fit_route(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from test_graph_parity_d64 import _pin_review
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "open"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ref = app.state.services.catalogue.ingest_file(_png(tmp_path / "r.png")).id
        p = cl.post("/story/profiles", json={"name": "Ines", "cls": "character", "appearance": "Ines"}).json()
        assert cl.post(f"/story/profiles/{p['id']}/versions/v1/body/fit").status_code == 422             # no reference to fit to yet
        cl.put(f"/story/profiles/{p['id']}/versions/v1/anim-ref", json={"side": "front", "asset_id": ref})
        r = cl.post(f"/story/profiles/{p['id']}/versions/v1/body/fit")
        assert r.status_code == 200, r.text                                                             # under `open` too: MIT / Apache weights
        j = next(x for x in cl.get("/jobs").json()["items"] if x["id"] == r.json()["job_id"])
        assert j["recipe"] == {"kind": "keypoints", "asset_id": ref, "model_id": "sdpose-wholebody", "boxes": True, "box_threshold": 0.4, "max_people": 6, "crop_px": 768, "inset": 1.0, "matte": False, "crop": None} and j["origin"]["surface"] == "body_fit"   # RG1: the boxes, as before
        assert cl.post(f"/story/profiles/{p['id']}/versions/v9/body/fit").status_code == 404
        prop = cl.post("/story/profiles", json={"name": "Box", "cls": "prop"}).json()
        assert cl.post(f"/story/profiles/{prop['id']}/versions/v1/body/fit").status_code == 422
        # D300 (3d): picked alone, nothing is queued; the fit asked for alone says so to its finisher
        q = cl.post("/story/profiles", json={"name": "Olga", "cls": "character", "appearance": "Olga"}).json()
        before = len(cl.get("/jobs").json()["items"])
        assert cl.put(f"/story/profiles/{q['id']}/versions/v1/anim-ref", json={"side": "front", "asset_id": ref, "alone": True}).json()["versions"][0]["anim_ref_asset_id"] == ref
        assert len(cl.get("/jobs").json()["items"]) == before
        jid = cl.post(f"/story/profiles/{q['id']}/versions/v1/body/fit?alone=true").json()["job_id"]
        assert next(x for x in cl.get("/jobs").json()["items"] if x["id"] == jid)["origin"]["payload"]["alone"] is True


@pytest.mark.asyncio
async def test_the_picked_front_fits_an_untouched_body(tmp_path: Path, object_info: dict):
    from loom2.models import registry
    from loom2.origin import JobOrigin
    from loom2.story import fit_if_untouched, plan_anim_ref
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        p = st.create_profile("Mara", "character", groups, appearance="Mara")
        p, gid, _ = st.ensure_candidates(p.id, "v1", groups)
        rig.queue.load()
        await rig.queue.start()
        mid = next(i for i, sp in registry.SPECS.items() if sp.recipes.t2i and rig.roster.resolve(i).path)
        r, o = plan_anim_ref(p, p.version(), "front", "full", width=64, height=64, count=1, group_id=gid)[0]
        done = await rig.wait(rig.queue.submit({**r, "model_id": mid}, origin=JobOrigin.model_validate(o))[0].id)
        assert done.status == "done", done.error
        assert not any(j.origin and j.origin.surface == "body_fit" for j in rig.queue.jobs.values())   # D161: a make picks nothing, fits nothing
        pick = done.result["asset_ids"][0]
        p = st.set_anim_ref(p.id, "v1", "front", pick)                                              # the author's pick (PUT …/anim-ref)
        assert fit_if_untouched(rig.queue, p, "v1", pick)
        fit = next(j for j in rig.queue.jobs.values() if j.origin and j.origin.surface == "body_fit")
        assert (await rig.wait(fit.id)).status == "done"
        v = st.profile(p.id).version("v1")
        assert v.body_fit_from == v.anim_ref_asset_id and v.body is not None and v.body.neck != 1.0
    finally:
        await rig.close()


def test_the_stance_check():
    """S8: a reference whose wrists sit at the hips (A1's two: arms down, hands on the coat) is noted; the A-pose is not."""
    assert stance_note(fake_person()) is None                                                      # 22° out: the wrists well clear
    down = fake_person()
    b = down["pose_keypoints_2d"]
    for w, hp in ((4, 8), (7, 11)):                                                                # the wrists over the hips
        b[w * 3] = b[hp * 3] + (6 if w == 4 else -6)
    assert stance_note(down) == "arms_close"
    pts = body_points(down, [832, 480])
    assert pts["canvas"] == [832, 480] and len(pts["pose"]) == 18 and pts["pose"][4][0] == round(b[12], 2) and pts["feet"] == []


@pytest.mark.asyncio
async def test_a_cut_figure_says_so_on_the_version(tmp_path: Path, object_info: dict):
    """W9: a reference with no whole figure (Make's 16:9 A-pose cut Ines at the thighs) fails the fit by name, and the version keeps the note,
    so Build's slot and the readiness line say why the body is owed; the fit is refused until another reference is picked."""
    from loom2.story import NOT_WHOLE, fit_blocked
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Ines", "character", groups, appearance="Ines")
        st.set_anim_ref(p.id, "v1", "front", ref)
        cut = fake_person({"head_neck": 0.167, "shoulders": 0.234, "torso": 0.334, "leg": 0.499, "arm": 0.344, "palm": 0.06})
        for k in (10, 13):                                                                           # COCO-18's ankles: cut at the thighs
            cut["pose_keypoints_2d"][3 * k + 2] = 0.0
        rig.fake.people = [cut]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1"))[0]
        done = await rig.wait(job.id)
        assert done.status == "failed" and done.error.startswith("Ines's body fit: the animation reference does not show the whole figure")
        v = st.profile(p.id).version("v1")
        assert v.anim_ref_note == "not_whole" and v.body_fit_from is None and fit_blocked(v) == NOT_WHOLE
    finally:
        await rig.close()


def test_a_t_pose_and_several_figures_are_read():
    """W11: Klein's A-poses held the arms level (a T-pose) or drew three Ines side by side, and nothing said so. A T-pose is fitted but
    noted; a second comparable figure is counted (a faint one is not)."""
    from loom2.body import figures_in, stance_note
    a_pose = fake_person()
    assert stance_note(a_pose) is None
    t = fake_person()
    b = t["pose_keypoints_2d"]
    for s, e, w in ((2, 3, 4), (5, 6, 7)):                                                          # the arms straight out, level
        sx, sy = b[3 * s], b[3 * s + 1]
        d = -1 if s == 2 else 1
        b[3 * e], b[3 * e + 1], b[3 * w], b[3 * w + 1] = sx + d * 60, sy + 2, sx + d * 130, sy + 4
    assert stance_note(t) == "t_pose"
    faint = fake_person(cx=700)
    faint["pose_keypoints_2d"] = [v * (0.2 if i % 3 == 2 else 1) for i, v in enumerate(faint["pose_keypoints_2d"])]
    assert figures_in([a_pose]) == 1 and figures_in([a_pose, fake_person(cx=200), fake_person(cx=640)]) == 3 and figures_in([a_pose, faint]) == 1


@pytest.mark.asyncio
async def test_several_figures_say_so_on_the_version(tmp_path: Path, object_info: dict):
    """W11: a reference with three comparable figures fails the fit by name and keeps the note (Build's slot, the readiness line)."""
    from loom2.story import SEVERAL, fit_blocked
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Ines", "character", groups, appearance="Ines")
        st.set_anim_ref(p.id, "v1", "front", ref)
        rig.fake.people = [fake_person(cx=200), fake_person(cx=416), fake_person(cx=640)]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1"))[0]
        done = await rig.wait(job.id)
        assert done.status == "failed" and "more than one figure" in done.error and "3 found" in done.error
        v = st.profile(p.id).version("v1")
        assert v.anim_ref_note == "several" and v.body_fit_from is None and fit_blocked(v) == SEVERAL
    finally:
        await rig.close()


def test_the_joints_placed_by_hand_on_the_body():
    """D183 (C2c): a joint placed on the shell by hand is an offset on the body — a joint or an end of the figure's tree, three numbers of
    at most 0.6, a zero offset dropped, anything else refused."""
    b = Body(joint_offsets={"r_elbow": [0.05, -0.04, 0.03], "l_wrist": [0, 0, 0], "head": [0.123456, 0, 0]})
    assert b.joint_offsets == {"r_elbow": [0.05, -0.04, 0.03], "head": [0.1235, 0, 0]}
    assert Body().joint_offsets == {} and Body.model_validate(rebase_body({"neck": 1.0, "head": 1.0})).joint_offsets == {}
    for bad in ({"tail": [0, 0.1, 0]}, {"r_elbow": [0.1, 0]}, {"r_elbow": [0.7, 0, 0]}, {f"k{i}": [0.1, 0, 0] for i in range(17)}):
        with pytest.raises(ValueError):
            Body(joint_offsets=bad)


@pytest.mark.asyncio
async def test_a_landed_fit_queues_the_shell_by_itself(tmp_path: Path, object_info: dict):
    """D183 (C2c): a character in Clay is its shell, always — so the body fit's landing queues the version's shell (image → 3D of the
    reference, origin `shell`) when it has none; a version that has one, or whose reference is no A-pose, gets none."""
    from loom2.story import SHELL_SURFACE, shell_after_fit
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Ines", "character", groups, appearance="a dancer")
        st.set_anim_ref(p.id, "v1", "front", ref)
        rig.fake.people = [fake_person({"head_neck": 0.167, "shoulders": 0.234, "torso": 0.334, "leg": 0.499, "arm": 0.344, "palm": 0.06})]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1"))[0]
        done = await rig.wait(job.id)
        assert done.status == "done", done.error
        shells = [j for j in rig.queue.jobs.values() if j.kind == "image_to_mesh" and j.origin and j.origin.surface == SHELL_SURFACE and j.origin.ref == p.id]
        assert len(shells) == 1 and shells[0].origin.payload["version"] == "v1" and "the shell queued (D183)" in done.log_tail
        # a version with a shell already, or no A-pose fit, queues none
        assert not shell_after_fit(rig.queue, st.profile(p.id).model_copy(update={"versions": [st.profile(p.id).version("v1").model_copy(update={"shell_asset_id": "ast_x"})]}), "v1", "full")
        q = st.create_profile("Nobody", "character", groups, appearance="a courier")
        assert not shell_after_fit(rig.queue, st.profile(q.id), "v1", "full")                     # no reference, no fit
        assert len([j for j in rig.queue.jobs.values() if j.kind == "image_to_mesh"]) == 1
    finally:
        await rig.close()


@pytest.mark.asyncio
async def test_a_fit_asked_for_alone_queues_nothing_after_it(tmp_path: Path, object_info: dict):
    """D300 (3d): the new version has a button for each job (D269): the fit lands, and the character's 3D body waits for its own."""
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Ines", "character", groups, appearance="a dancer")
        st.set_anim_ref(p.id, "v1", "front", ref)
        rig.fake.people = [fake_person({"head_neck": 0.167, "shoulders": 0.234, "torso": 0.334, "leg": 0.499, "arm": 0.344, "palm": 0.06})]
        rig.queue.load()
        await rig.queue.start()
        done = await rig.wait(rig.queue.submit({"kind": "keypoints", "asset_id": ref}, origin=body_fit_origin(p.id, "v1", alone=True))[0].id)
        assert done.status == "done", done.error
        assert st.profile(p.id).version("v1").body_fit_from == ref                                 # it was fitted …
        assert not [j for j in rig.queue.jobs.values() if j.kind == "image_to_mesh"]                # … and that is all
    finally:
        await rig.close()
