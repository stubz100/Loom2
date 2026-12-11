"""RS7a / RS7b (D225) on the real EffectCraft (CPU, no GPU job): test_shot_copy_rs7a's scenario — a grade with a look, a blurred footage, a
duplicate of the source's own frames, the target's own layer by hand and effect replaced, a Post made from a take — run against the real
engine instead of the test double."""
from __future__ import annotations

import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "orchestrator" / "tests")]

import test_shot_copy_rs7a as T  # noqa: E402
import test_shot_copy_rs7b as T2  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402


def real_app(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": []})
    return create_app(state)


if __name__ == "__main__":
    T._app = T2._app = real_app
    T.test_the_posts_own_work_is_copied_into_other_shots(Path(tempfile.mkdtemp(prefix="rs7a-")))
    print("RS7a on the real EffectCraft: every check of test_shot_copy_rs7a held")
    T2.test_the_steps_come_in_owed(Path(tempfile.mkdtemp(prefix="rs7b-")))
    print("RS7b on the real EffectCraft: every check of test_shot_copy_rs7b's route held")
