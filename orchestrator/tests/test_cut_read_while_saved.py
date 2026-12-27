"""A cut read while FilmCraft saves it (2026-12-27, from the browser groups): Windows refuses the read for a moment — read again, not an error;
one that stays refused, or a broken file, is still said."""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from loom2 import cuts


def test_a_read_refused_for_a_moment_is_made_again(tmp_path: Path, monkeypatch):
    p = tmp_path / "cut.fcproj"
    p.write_text(json.dumps({"format": cuts.FORMAT, "project": {"items": {}}}), encoding="utf-8")
    monkeypatch.setattr(cuts.time, "sleep", lambda s: None)
    real, left = Path.read_text, [2]

    def read_text(self, *a, **k):
        if self == p and left[0]:
            left[0] -= 1
            raise PermissionError(13, "being replaced")
        return real(self, *a, **k)
    monkeypatch.setattr(Path, "read_text", read_text)
    assert cuts.read(p)["project"] == {"items": {}}
    left[0] = 99
    with pytest.raises(cuts.CutError, match="cannot be read"):
        cuts.read(p)
    left[0] = 0
    p.write_text('{"format": ', encoding="utf-8")
    with pytest.raises(cuts.CutError, match="cannot be read"):
        cuts.read(p)
