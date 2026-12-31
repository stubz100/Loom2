"""proto05 wave 2, step 2f (D295): the clay behind a new picture — what the model is told about it, and where it stands among the pictures the
model is shown. The record is `recipes.Clay`; the trial that decided on its two ways is `.docs/proto05/10-the-trial.md` (D293)."""
from __future__ import annotations

from typing import TYPE_CHECKING

from .recipes import CLAY, CLAY_PENDING, CLAY_SENTENCES, Clay, RefImage, T2I
from .sentences import filled

if TYPE_CHECKING:
    from .models.spec import ModelSpec

TURNED = {"front": "", "side": ", seen from the side", "behind": ", seen from behind", None: ""}


def sentence_of(clay: Clay, spec: "ModelSpec | None" = None) -> str:
    """Which of the sentences speaks of it, unless the author writes one: by its way, and as a guide by what is shown of it and by what the model makes of the word *lines*."""
    key = clay.shows if clay.way == "guide" and clay.shows != "clay" else clay.way
    return CLAY_SENTENCES["both_outline" if key == "both" and spec is not None and spec.inputs.clay_drawn == "outline" else key]


def told(clay: Clay, said: dict[str, str] | None = None, spec: "ModelSpec | None" = None) -> str:
    """The sentence about the clay as the model gets it. `said`: what a name is called instead (D302)."""
    names = "; ".join(f"{(said or {}).get(w.name.strip(), w.name.strip())}{TURNED[w.turned]}" for w in clay.who if w.name.strip())
    return filled(sentence_of(clay, spec) if clay.sentence is None else clay.sentence, {"{who}": names}, ("{who}",))


def says_pictures(clay: Clay | None) -> bool:
    """Whether what each basis picture shows is said after the words."""
    return clay is None or (clay.way == "guide" if clay.say_pictures is None else clay.say_pictures)


def cannot(clay: Clay, spec: "ModelSpec") -> str | None:
    """Why this model cannot be given the clay this way."""
    name = spec.short or spec.label
    if clay.way == "guide" and spec.inputs.refs_max < 1:
        return f"{name} takes no pictures beside the words: the clay can only be painted over, or pick another model"
    if clay.way == "over" and not spec.recipes.i2i:
        return f"{name} cannot start from a picture: use the clay as a guide, or pick another model"
    return None


def without_clay(recipe: T2I) -> T2I:
    """The recipe with only the pictures the author and the names gave it (a resolved one is resolved again when it is run again)."""
    refs = [r for r in recipe.refs if r.mention != CLAY]
    return recipe if len(refs) == len(recipe.refs) else recipe.model_copy(update={"refs": refs})


def with_clay(recipe: T2I) -> T2I:
    """A guide goes first among the pictures the model is shown."""
    if recipe.clay is None or recipe.clay.way != "guide":
        return recipe
    return recipe.model_copy(update={"refs": [RefImage(asset_id=recipe.clay.asset_id or CLAY_PENDING, mention=CLAY), *recipe.refs]})
