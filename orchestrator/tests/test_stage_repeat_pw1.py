"""PW1 (D272, D269): a thing's Repeat is kept with the scene — every setting the author's, its limits checked; a figure, a light or a
scatter is not repeated (a Scatter places figures). The copies are the client's (repeat.ts), never stored."""
import pytest
from pydantic import ValidationError

from loom2.stages import RepeatSpec, StageObject


def test_repeat_defaults_and_round_trip() -> None:
    o = StageObject(id="shelf", kind="prop", name="Shelf", repeat={"count": 6, "step": [0.9, 0, 0], "rows": 2, "row_step": [0, 0, -1.5], "turn": 5})
    assert o.repeat is not None and o.repeat.count == 6 and o.repeat.rows == 2
    back = StageObject.model_validate(o.model_dump(mode="json"))
    assert back.repeat == o.repeat
    assert StageObject(id="b", kind="prop", name="B").repeat is None


@pytest.mark.parametrize("kind", ["mannequin", "light", "scatter"])
def test_not_repeated(kind: str) -> None:
    with pytest.raises(ValidationError, match="not repeated"):
        StageObject(id="x", kind=kind, name="X", repeat={})


@pytest.mark.parametrize("bad", [
    {"count": 0}, {"count": 101}, {"rows": 51}, {"step": [1, 0]}, {"step": [200, 0, 0]}, {"jitter": -1}, {"jitter_turn": 200},
    {"count": 100, "rows": 6},                     # 600 copies: over the 500 cap
])
def test_limits(bad: dict) -> None:
    with pytest.raises(ValidationError):
        RepeatSpec(**bad)


@pytest.mark.parametrize("kind", ["set", "prop", "mesh", "plane"])
def test_repeatable_kinds(kind: str) -> None:
    assert StageObject(id="x", kind=kind, name="X", repeat={"count": 2}).repeat is not None
