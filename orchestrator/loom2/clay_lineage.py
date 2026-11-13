"""RS6c (D197 G4, proto02 01 §5.5): every clip a shot makes starts from the shot's clay. A picture is the shot's clay when it — or one of its
ancestors, through the catalogue's lineage (an edit, a redraw, a frame harvested from a take) — was made from the shot's scene: its origin is
the scene's (`suite == "stage"`, `ref == the scene`): a pass, a still rendered in Clay, the animatic, a guide. A picture made *for* the shot by
another way (a text-to-image frame, a picture from World or the Bin) is not: free image to video is World › Sketches'.

Checked where a shot's clip is asked for: an image-to-video job for a shot (`origin.surface == "for_shot"`) — its start and end — and the
Speaking take (the version's still). A version with no scene (a shot made before RS3) is not checked."""
from __future__ import annotations

from typing import Any

MAX_WALK = 256                                     # ancestors read at most (a long edit chain is still a short walk)


def made_from_clay(cat: Any, asset_id: str, stage_id: str) -> bool:
    """True when the picture or one of its ancestors was made from the scene `stage_id`."""
    seen: set[str] = set()
    todo = [asset_id]
    while todo and len(seen) < MAX_WALK:
        aid = todo.pop()
        if aid in seen:
            continue
        seen.add(aid)
        rec = cat.get(aid)
        if rec is None:
            continue
        o = rec.origin
        if o is not None and o.suite == "stage" and o.ref == stage_id:
            return True
        todo.extend(rec.parents)
    return False


def refused_start(cat: Any, story: Any, payload: dict[str, Any] | None, assets: dict[str, str | None]) -> str | None:
    """The reason a shot's clip may not start from these pictures (`assets`: what each is → its id), or None. Only a version with a scene."""
    if not isinstance(payload, dict) or not payload.get("shot_id"):
        return None
    s = story.shot(str(payload["shot_id"]))
    v = s.version(payload.get("version") or s.current) if s else None
    if v is None or not v.stage_id:
        return None
    for what, aid in assets.items():
        if aid and not made_from_clay(cat, aid, v.stage_id):
            return (f"the {what} is not from {s.name}'s clay — a shot's clips start from its scene (a still rendered in Clay, the animatic, "
                    "or a picture edited from them); a clip from any picture is made in World › Sketches")
    return None
