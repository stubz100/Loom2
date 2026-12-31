"""D245 (WG1, proto04_keys 06 §3): the words of each gap joined into what the model reads, and kept in the clip's recipe."""
from loom2.nodegraph.kinds import PictureToClipProps, join_gap_words, picture_to_clip_recipe
from loom2.params import declare

CASES = [
    ("A woman in a raincoat.", ["she rises slowly", "", "she points."], "A woman in a raincoat. First, she rises slowly. Then, she points."),
    ("", ["She waves"], "She waves."),
    ("x", [], "x"),
    ("x", ["", "  "], "x"),
    ("Calm movement", ["she rises", "she points"], "Calm movement. First, she rises. Then, she points."),
    ("Rain!", ["she rises"], "Rain! She rises."),
    ("Rain.", ["She Steps forward", "stops", "waves her arm"], "Rain. First, she Steps forward. Then, stops. Finally, waves her arm."),
]


def test_join_gap_words() -> None:
    for prompt, words, want in CASES:
        assert join_gap_words(prompt, words) == want


def test_recipe_reads_the_joined_words() -> None:
    p = PictureToClipProps(prompt_text="A woman.", frames=97, gap_words=["she rises", "she points"])
    r = picture_to_clip_recipe(p, {}, {"start": "ast_a", "end": None, "keys": {48: "ast_b"}})
    assert r["prompt_text"] == "A woman. First, she rises. Then, she points."
    assert "gap_words" not in r and [b["frame"] for b in r["beats"]] == [48]
    assert picture_to_clip_recipe(PictureToClipProps(prompt_text="A woman."), {}, {"start": "ast_a"})["prompt_text"] == "A woman."


def test_declared_as_a_setting() -> None:
    d = next(x for x in declare("node.picture_to_clip") if x.key == "gap_words")
    assert d.kind == "list" and d.label == "words for each gap" and d.declared
