"""D236 (.docs/racks 00 §3): a stage figure's calculation in racks — Body.motion (declared, the defaults motion/contact.ts' constants,
kept on the body and so on every stage figure), the shell rig's placing values and the fit's stance values (declared, bounded, kept)."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.body import Body, FigureMotion  # noqa: E402
from loom2.params import declare  # noqa: E402
from loom2.shell_rig import ShellRig  # noqa: E402
from loom2.story import FitSettings  # noqa: E402


def test_the_defaults_are_the_constants_and_declared():
    m = FigureMotion()
    assert (m.ease_frames, m.under_mm, m.gaze_yaw, m.gaze_up, m.gaze_down, m.clear_step, m.clear_max, m.clear_margin_cm) == (2, 3.0, 80.0, 35.0, 45.0, 3.0, 45.0, 2.0)
    r = ShellRig()
    assert (r.arm_depth, r.own_hands, r.own_feet, r.cut_cm, r.cuff_cm, r.inset_cm, r.stub_cm, r.hand_cm, r.hand_reach_cm, r.shoe_miss_cm, r.foot_per_leg, r.point_conf) == (True, True, True, 1.0, 5.0, 2.5, 4.0, 18.0, 30.0, 6.0, 0.3, 0.3)
    f = FitSettings()
    assert (f.stance_conf, f.leg_stance_max) == (0.3, 25.0)
    assert all(x.declared for x in declare("figure_motion") if x.role == "setting")
    assert {"arm_depth", "own_hands", "own_feet", "cut_cm", "cuff_cm", "inset_cm", "stub_cm", "hand_cm", "hand_reach_cm", "shoe_miss_cm", "point_conf"} <= {x.key for x in declare("shell_rig") if x.role == "setting"}


def test_the_body_keeps_its_motion():
    b = Body.model_validate({**Body().model_dump(), "motion": {"gaze_yaw": 30, "clear_max": 0}})
    assert b.motion is not None and (b.motion.gaze_yaw, b.motion.clear_max, b.motion.gaze_up) == (30.0, 0.0, 35.0)
    assert Body().motion is None and Body.model_validate(b.model_dump()) == b
    with pytest.raises(ValidationError):
        Body.model_validate({**Body().model_dump(), "motion": {"gaze_yaw": 400}})
