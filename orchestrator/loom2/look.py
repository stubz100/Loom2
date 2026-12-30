"""proto05 wave 2, step 2g (D295): the look — one light, one palette, one texture for every keyframe.

A look is a style of the world (`story.StoryStyle`): words that follow the prompt, pictures of what it looks like, LoRA files with their
strengths, and a grade. The models are shown its pictures only where the author says so (`shown`, D297: a model takes the place in them along
with the light). The style with the star is the board's; a keyframe can have another, or none. This module
says what of a look goes into a new picture and what stays behind and why (`resolve`), draws the grade over a picture without changing it
(`graded`), and tells what a keyframe's picture was made with (`made_in`, `state`).

Every part is the author's, and each can be left out of one picture (`T2I.style_without`); loom2 comes with no looks (D269)."""
from __future__ import annotations

import hashlib
import json
from typing import TYPE_CHECKING, Any, Callable, Literal

import numpy as np
from PIL import Image

from .recipes import LOOK, LookLora, LookUsed, RefImage, T2I
from .sentences import filled, images

if TYPE_CHECKING:
    from .catalogue import AssetRecord, Catalogue
    from .models.spec import ModelSpec
    from .roster import Roster
    from .story import GradeStep, StoryStyle, World
    from .storyboard import Keyframe

NONE = "none"                                      # Keyframe.look: this one has no look, whatever the board's is
LINEAGE = 24                                       # how far back a changed picture is followed to the one it was made as


# ---- what goes into a new picture ---------------------------------------------------------------------------------------------------------------

def live_pictures(style: "StoryStyle", cat: "Catalogue | None") -> list[str]:
    """Its pictures that go to a model, in order: none unless the author switched it on (D297), nor one that is gone."""
    if cat is None or not style.shown or not style.pictures:
        return []
    live = {r.id for r in cat.get_many(style.pictures) if r.trashed_at is None and r.kind == "image"}
    return [a for a in dict.fromkeys(style.pictures) if a in live]


def takes(recipe: T2I, style: "StoryStyle | None", spec: "ModelSpec | None", cat: "Catalogue | None") -> int:
    """How many places among the pictures the look's own need: kept free before the basis pictures are dealt out. What the author gave by hand
    and the clay's place come first."""
    if style is None or "pictures" in recipe.style_without:
        return 0
    given = len(recipe.refs) + (1 if recipe.clay is not None and recipe.clay.way == "guide" else 0)
    return min(len(live_pictures(style, cat)), max(0, (spec.inputs.refs_max if spec else 0) - given))


def without_look(recipe: T2I) -> T2I:
    """The recipe as the author gave it, where its look is to be read again (`style_text` is None): the look's pictures and LoRA files it
    carried from the last time go. One that keeps its `style_text` runs with what it had."""
    if recipe.style_text is not None:
        return recipe
    refs = [r for r in recipe.refs if r.mention != LOOK]
    own = {x.model_id for x in recipe.look.loras} if recipe.look is not None else set()
    if recipe.look is None and len(refs) == len(recipe.refs):
        return recipe
    return recipe.model_copy(update={"refs": refs, "loras": [x for x in recipe.loras if x.model_id not in own], "look": None})


def resolve(recipe: T2I, style: "StoryStyle", spec: "ModelSpec | None", cat: "Catalogue | None", roster: "Roster | None", variant: str | None = "full") -> T2I:
    """The recipe with its look in it, stamped: the words (`style_text`), its pictures last among the references, its LoRA files in the free
    slots. What the model cannot take stays behind and says why."""
    if recipe.style_text is not None:
        return recipe
    left = set(recipe.style_without)
    name = (spec.short or spec.label) if spec else recipe.model_id
    used = LookUsed(name=style.name, sentence=style.told())
    refs = list(recipe.refs)
    if "pictures" not in left and (pics := live_pictures(style, cat)):
        have = {r.asset_id for r in refs}
        used.given = [a for a in pics if a in have]
        fresh = [a for a in pics if a not in have]
        room = max(0, (spec.inputs.refs_max if spec else 0) - len(refs))
        used.pictures, used.no_room = fresh[:room], fresh[room:]
        if spec is not None and spec.inputs.refs_max < 1:
            used.why = f"{name} takes no pictures beside the words"
        refs += [RefImage(asset_id=a, mention=LOOK) for a in used.pictures]
    loras = list(recipe.loras)
    if "loras" not in left and roster is not None:
        from .loras import check_loras
        for x in style.loras:
            if any(y.model_id == x.model_id for y in loras):
                used.loras_out.append(LookLora(model_id=x.model_id, why="in a slot already"))
                continue
            try:
                check_loras(roster, [*loras, x], recipe.model_id, variant)
            except (ValueError, FileNotFoundError) as e:
                used.loras_out.append(LookLora(model_id=x.model_id, why=str(e)))
                continue
            loras.append(x)
            used.loras.append(x)
    whole = LookUsed(name=style.name, sentence=used.sentence)
    return recipe.model_copy(update={"style_text": "" if "words" in left else style.fragment.strip(), "refs": refs, "loras": loras,
                                     "look": used if used != whole else None})


def told(recipe: T2I, kept: list[Any]) -> str:
    """The sentence about the look's pictures as the model gets it; nothing where none of them goes."""
    no = [i + 1 for i, r in enumerate(kept) if r.mention == LOOK]
    if not no or recipe.look is None:
        return ""
    return filled(recipe.look.sentence, {"{pictures}": images(no[0], len(no))}, ("{pictures}",))   # they stand together, at the end


# ---- which look a keyframe has, and what its picture was made with ------------------------------------------------------------------------------

def of_keyframe(k: "Keyframe", world: "World") -> "StoryStyle | None":
    """Its own look, none, or the board's (one that has been deleted since: the board's)."""
    if k.look == NONE:
        return None
    by_id = {s.id: s for s in world.styles}
    return by_id.get(k.look or "") or by_id.get(world.default_style or "")


def made_in(rec: "AssetRecord | None", get: Callable[[str], "AssetRecord | None"]) -> dict[str, Any] | None:
    """The recipe the picture was first made with: a changed, extended or saved one is followed back to it. None: it was brought in, or drawn."""
    seen: set[str] = set()
    while rec is not None and rec.id not in seen and len(seen) < LINEAGE:
        seen.add(rec.id)
        r = (rec.params or {}).get("recipe")
        if isinstance(r, dict) and r.get("kind") == "t2i":
            return r
        rec = get(rec.parents[0]) if rec.parents else None
    return None


State = Literal["this", "older", "other", "without"]


def state(recipe: dict[str, Any] | None, style: "StoryStyle | None", live: list[str]) -> State:
    """What a picture was made with, beside the look its keyframe has now (`live`: that one's pictures that go to a model now): this one, an older
    state of it, another one, or without any. A part left out on purpose does not make it older, nor a part the model could not take."""
    sid = (recipe or {}).get("style_id")
    if recipe is None or not sid:
        return "without"
    if style is None or sid != style.id:
        return "other"
    left = set(recipe.get("style_without") or [])
    look = recipe.get("look") or {}
    if "words" not in left and (recipe.get("style_text") or "") != style.fragment.strip():
        return "older"
    if "pictures" not in left:
        if {a for part in ("pictures", "no_room", "given") for a in look.get(part) or []} != set(live):
            return "older"
        if look.get("pictures") and look.get("sentence") != style.told():
            return "older"
    if "loras" not in left:
        taken = {x["model_id"]: float(x.get("strength", 1.0)) for x in look.get("loras") or []}
        out = {x["model_id"] for x in look.get("loras_out") or []}
        now = {x.model_id: float(x.strength) for x in style.loras}
        if set(taken) | out != set(now) or any(now[k] != v for k, v in taken.items()):
            return "older"
    return "this"


# ---- the grade ----------------------------------------------------------------------------------------------------------------------------------

def grade_nodes(grade: "list[GradeStep]", on: str) -> list[dict[str, Any]]:
    """The grade as the picture editor's own adjustment layers over the picture `on` (the first step lies on the picture, the last on top; a
    stack is written top first): the same code draws both."""
    steps = [{"id": f"grade{i}", "kind": "adjustment", "type": g.type, "params": g.params, "visible": True, "opacity": g.opacity, "blend": "normal"} for i, g in enumerate(grade) if g.on]
    return [*reversed(steps), {"id": on, "kind": "raster", "x": 0, "y": 0, "visible": True, "opacity": 1.0, "blend": "normal"}]


def graded(img: Image.Image, grade: "list[GradeStep]") -> Image.Image:
    """The picture with the grade over it. Nothing to do: the picture itself."""
    if not any(g.on for g in grade):
        return img
    from .compose import Renderer
    clear = img.mode in ("RGBA", "LA") or "transparency" in img.info
    px = np.asarray(img.convert("RGBA"))
    out = Renderer(px.shape[1], px.shape[0], {"picture": px}, {}, "transparent").flatten_u8(grade_nodes(grade, "picture"))
    return Image.fromarray(np.ascontiguousarray(out if clear else out[..., :3]))


def grade_key(grade: "list[GradeStep]") -> str:
    """Names this very grade, for the address of a graded picture; "" where there is nothing to draw."""
    on = [g.model_dump(include={"type", "params", "opacity"}) for g in grade if g.on]
    return hashlib.sha256(json.dumps(on, sort_keys=True).encode()).hexdigest()[:12] if on else ""


def check_grade(grade: "list[GradeStep]") -> None:
    """A grade whose numbers cannot be drawn is refused as it is saved, not on every picture of the board."""
    try:
        graded(Image.new("RGB", (4, 4), "#808080"), [g.model_copy(update={"on": True}) for g in grade])
    except (TypeError, ValueError, KeyError, IndexError, AttributeError) as e:
        raise ValueError(f"the grade cannot be drawn: {e}") from e
