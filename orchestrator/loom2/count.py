"""proto05 wave 2, step 2f (D295): the people in a picture counted, for the note that somebody stands in it twice.

SAM 3 gives one box to each whole figure it finds (`graphs.build_count`); who is much smaller than the tallest one does not count. The number is
kept with the picture's cast record and held against how many characters its words name (`routes/cast.py` shows both). It is a note: nothing is
mended, and *That is right* takes it away."""
from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

from .cast import CastStore, Counted
from .origin import JobOrigin
from .recipes import CountHow, CountPeople, T2I

if TYPE_CHECKING:
    from .queue import JobQueue, JobRecord

COUNT_SURFACE = "count-people"                    # origin.surface of a count that follows new pictures


def figures(answer: Any, w: int, h: int, least: float) -> list[list[float]]:
    """The whole figures in one picture's answer, as parts of the picture (left, top, right, bottom), from left to right."""
    boxes = answer[0] if isinstance(answer, list) and answer and isinstance(answer[0], list) else answer or []
    tall = max((b["height"] for b in boxes), default=0)
    out = [[b["x"] / w, b["y"] / h, (b["x"] + b["width"]) / w, (b["y"] + b["height"]) / h] for b in boxes if b["height"] >= least * tall]
    return [[round(x, 4) for x in b] for b in sorted(out)]


def landed(q: "JobQueue", job: "JobRecord", recipe: CountPeople, files: list[dict], sizes: list[list[int]]) -> None:
    """Each picture's count kept with it; one deleted meanwhile is passed over."""
    answers = {f["node"]: json.loads(f["text"]) for f in files if "text" in f and str(f.get("node", "")).startswith("d")}
    counts: dict[str, int] = {}
    store = CastStore(q.ws)
    for i, aid in enumerate(recipe.pictures):
        rec = q.catalogue.get(aid)
        if rec is None or f"d{i}" not in answers:
            continue
        found = figures(answers[f"d{i}"], *sizes[i], recipe.least)
        c = store.count(rec, Counted(n=len(found), words=recipe.words.strip(), boxes=found))
        counts[aid] = len(found)
        q.hub.broadcast("story.changed", {"kind": "cast", "id": aid, "revision": c.revision})
    if not counts:
        raise ValueError("the engine finished but counted nothing")
    job.result["counts"] = counts
    job.log_tail.append(f"{len(counts)} picture{'s' if len(counts) != 1 else ''} counted: " + ", ".join(str(n) for n in counts.values()))


def follow(q: "JobQueue", job: "JobRecord", recipe: T2I) -> dict[str, Any] | None:
    """The count that follows new pictures, when the author switched it on: one for all the pictures made in one go, after the last of them."""
    if recipe.count_after is None:
        return None
    mine = [j for j in q.jobs.values() if j.batch_id == job.batch_id] if job.batch_id else [job]
    if any(j.id != job.id and j.status in ("staged", "queued", "running") for j in mine):
        return None
    pictures = [a for j in mine for a in j.result.get("asset_ids") or []]
    if not pictures:
        return None
    return {"recipe": CountPeople(**CountHow.model_validate(recipe.count_after.model_dump()).model_dump(), pictures=pictures[:64]).model_dump(),
            "origin": JobOrigin(suite="generate", surface=COUNT_SURFACE)}
