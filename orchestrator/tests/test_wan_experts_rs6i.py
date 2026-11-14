"""RS6i (D197 G2, proto02 05 B13): Wan 2.2's preset values the panel used to hide — the step the low-noise expert takes over at, its CFG,
the Lightning LoRA on each expert — are the author's to change on an I2V recipe; none: the preset's (the split scaled with the steps, as
before). The graph runs them and the summary's label says what was changed."""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from loom2.engine import graphs
from loom2.recipes import I2V

from test_animate_m6 import START, _nodes, _roster


def test_the_presets_values_are_the_defaults():
    d = graphs.i2v_params(I2V(start_asset="a"))
    assert (d["steps"], d["split"], d["cfg_high"], d["cfg_low"], d["lora_high"], d["lora_low"]) == (4, 2, 1.0, 1.0, True, True) and "changed" not in d["label"]
    q = graphs.i2v_params(I2V(start_asset="a", preset="quality", steps=10))
    assert q["split"] == 5                                                                       # the preset's 10 / 20, scaled


def test_the_author_changes_split_cfg_low_and_the_lightning_loras(tmp_path, object_info):
    r = I2V(start_asset="a", preset="draft", steps=6, split=4, cfg_low=1.5, lora_low=False, prompt_text="she turns")
    p = graphs.i2v_params(r)
    assert (p["steps"], p["split"], p["cfg_low"], p["lora_high"], p["lora_low"]) == (6, 4, 1.5, True, False)
    assert p["label"].endswith("split, cfg_low, lora_low changed")
    assert graphs.i2v_params(I2V(start_asset="a", steps=4, split=9))["split"] == 3                # kept inside the steps
    c = graphs.compile_recipe(r, _roster(tmp_path), object_info, 7, "loom2/j1", inputs={"start": START})
    assert not c.problems, c.problems
    hi, lo = _nodes(c, "KSamplerAdvanced")
    assert (hi["inputs"]["end_at_step"], lo["inputs"]["start_at_step"], lo["inputs"]["cfg"]) == (4, 4, 1.5)
    assert len(_nodes(c, "LoraLoaderModelOnly")) == 1                                            # the high expert's only
    with pytest.raises(ValidationError):
        I2V(start_asset="a", split=0)
    with pytest.raises(ValidationError):
        I2V(start_asset="a", cfg_low=40)
