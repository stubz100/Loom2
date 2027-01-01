"""D305 (T6): a picture that goes on from one made with the same seed. Qwen-Image-2.1 burns it: harder edges and colours with every step, because the same
noise is laid over it twice, its fast way too. Four in a row stayed clean once each had a seed of its own, and so did one with the same seed at another size,
where the noise is another. The forms say it before anything is made; nothing is refused."""
from __future__ import annotations

from typing import Any

from .engine.graphs import kept_refs
from .fsio import StateError
from .models import registry
from .recipes import I2I, T2I, Inpaint, Instruct


def same_seed(recipe: Any, model_id: str | None, catalogue: Any, documents: Any = None) -> list[int] | None:
    """Which pictures the recipe goes on from were made with one of its seeds on the same kind of model: 0 the picture that was opened, else the number the
    words call a basis picture by. None: this model does not mind. The layers over an open picture are the form's to look at: it has them as they are now."""
    spec, seeds = registry.get(model_id or ""), {s for s in getattr(recipe, "seeds", None) or [] if s}     # 0: taken at random when it is made
    if spec is None or not spec.inputs.own_seed or not isinstance(recipe, (T2I, I2I, Inpaint, Instruct)):
        return None
    if not seeds:
        return []

    size = (recipe.width, recipe.height) if isinstance(recipe, T2I) else None                         # a change goes on at the size of the open picture

    def made(asset_id: str | None) -> bool:
        a = catalogue.get(asset_id) if asset_id and catalogue else None
        of = registry.get(a.model_id or "") if a is not None and a.seed in seeds else None
        if of is None or of.graph != spec.graph:
            return False
        w, h = (a.params or {}).get("width"), (a.params or {}).get("height")                          # as it was made, which is where the noise came from …
        w, h = (w, h) if isinstance(w, int) and isinstance(h, int) else (a.w, a.h)
        return not (size and w and h and max(abs(w - size[0]), abs(h - size[1])) >= 32)              # … and sides are of 32: less is the same size, only fitted
    out = []
    if not isinstance(recipe, T2I) and documents is not None:
        try:
            out += [0] if made(documents.get(recipe.document_id).doc.source_asset_id) else []
        except StateError:
            pass                                                          # closed or deleted: the run will say so
    first = 2 if isinstance(recipe, Instruct) else 1                      # a change by words: the open picture is image 1
    return out + [first + i for i, r in enumerate(kept_refs(recipe, spec)) if made(r.asset_id)]
