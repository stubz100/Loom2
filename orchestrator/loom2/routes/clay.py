"""proto05 wave 2, step 2f (D295): the picture of the clay that goes behind a new one, or into somebody's basis. The browser draws it (from an
arrangement's camera, or one member's clay from the side the author turned to); here it is kept, the same picture only once."""
from __future__ import annotations

import asyncio
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..catalogue import AssetRecord
from ..fsio import new_id
from ..origin import JobOrigin
from ..recipes import ClayFrom, ClayWho
from ..stages import StageStore
from .deps import Svc

router = APIRouter(tags=["clay"])


class ClayPictureBody(BaseModel):
    blob: str = Field(pattern=r"^[0-9a-f]{64}$")   # a PNG put through `PUT /blobs/{sha}` first
    taken: ClayFrom
    who: list[ClayWho] = Field(default_factory=list)
    ground: str = Field("#b8b8b8", pattern=r"^#[0-9a-fA-F]{6}$")
    behind: bool = False
    shows: Literal["clay", "both", "lines", "depth", "pose"] = "clay"   # 4e: with what is drawn over it by hand, or that alone; D307: what holds a picture to it
    name: str = Field("", max_length=200)          # the arrangement or the member, for the Bin


@router.post("/clay/pictures", response_model=AssetRecord)
async def clay_picture_keep(svc: Svc, body: ClayPictureBody):
    """A picture of the clay in its own colours becomes an asset (lineage `clay-view`), on its arrangement's page when it has one."""
    ws, cat, _ = svc.require_project()
    groups = svc.require_groups()
    src = ws.temp_dir / "blobs" / body.blob

    def work() -> tuple[AssetRecord, str | None, bool]:
        aid = f"ast_clay{body.blob[:16]}"
        have = cat.get(aid)
        if have is not None and have.trashed_at is None:
            return have, None, False
        if not src.is_file():
            raise ValueError(f"blob {body.blob[:12]}… was not uploaded (PUT /blobs/{{sha}} first)")
        st = StageStore(ws).get(body.taken.stage_id) if body.taken.stage_id else None
        rec = cat.make_thumbs(cat.ingest_file(
            src, id=aid if have is None else new_id("ast"), kind="image", move=False, suite="stage", lineage_kind="clay-view", prompt_text=f"{body.name} · clay".strip(" ·"),
            origin=JobOrigin(suite="stage", surface="clay-picture", ref=body.taken.stage_id or body.taken.member),
            params={"taken": body.taken.model_dump(exclude_none=True), "who": [w.model_dump() for w in body.who], "ground": body.ground, "behind": body.behind, **({"shows": body.shows} if body.shows != "clay" else {})}))
        page = st.group_id if st is not None and st.group_id in groups.groups else None
        if page:
            groups.move([("asset", rec.id)], page)
        return rec, page, True
    try:
        rec, page, new = await asyncio.to_thread(work)
    except ValueError as e:
        raise HTTPException(422, str(e)) from e
    if new:
        svc.hub.broadcast("asset.created", rec.model_dump())
    if page:
        svc.group_changed([page])
    return rec.model_dump()
