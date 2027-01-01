"""Catalogue assets: query, tag, trash and purge, duplicate, files and thumbnails, lineage, import, index rebuild (08, 06 §6).

Order matters: the literal `/assets/...` paths are registered before `/assets/{asset_id}` (tests/test_routes_d37.py checks it).
"""
from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel

from ..cast import CastStore
from ..catalogue import AssetPage, AssetQuery, AssetRecord, Catalogue, GroupHeader
from ..schemas import AssetList, Deleted, IdsReply, Lineage, LineageTree, Purged, RebuildReply, Restored, TagList, Trashed
from ..tools.pngmeta import parse_image_metadata
from ..fsio import new_id, unlink
from .deps import Svc

router = APIRouter(tags=["assets"])

IMPORTABLE = (".png", ".jpg", ".jpeg", ".webp", ".mp4", ".webm", ".mov", ".wav", ".flac", ".glb")   # CN2: a recorded reference clip; D128: a 3D model (GLB); D311: a camera's or a phone's film
IMMUTABLE = {"Cache-Control": "private, max-age=31536000, immutable"}


class AssetPatch(BaseModel):
    tags: list[str] | None = None                 # D122: no state / rating


class ImportRequest(BaseModel):
    paths: list[str]
    suite: str = "import"
    to: str | None = None                          # B1 (D159, R9): the Bin home (or a page) the files go to; none — Imports (no page)


class IdList(BaseModel):
    ids: list[str]


class BulkPatch(BaseModel):
    ids: list[str]
    changes: dict[str, Any]


class PurgeRequest(BaseModel):
    ids: list[str] | None = None
    older_than_days: int | None = None


@router.get("/assets", response_model=AssetPage)
async def assets_list(svc: Svc, q: Annotated[AssetQuery, Query()]):
    _, cat, _ = svc.require_project()
    if q.home_id:                                                     # U8: a Bin home and every home under it (the Dock's drawer)
        from ..bins import subtree_pages
        ids, loose = await asyncio.to_thread(subtree_pages, svc.require_groups(), q.home_id)
        q = q.model_copy(update={"home_id": None, "group_ids": ids or ["-"], "unplaced_too": loose})
    return await asyncio.to_thread(cat.list, q)


@router.get("/assets/groups", response_model=list[GroupHeader])
async def assets_groups(svc: Svc, q: Annotated[AssetQuery, Query()]):
    _, cat, _ = svc.require_project()
    return await asyncio.to_thread(cat.groups, q)


@router.get("/assets/counts", response_model=dict[str, int])
async def assets_counts(svc: Svc):
    _, cat, _ = svc.require_project()
    return await asyncio.to_thread(cat.counts)


@router.get("/assets/tags", response_model=TagList)
async def assets_tags(svc: Svc):
    _, cat, _ = svc.require_project()
    return {"items": await asyncio.to_thread(cat.tags)}


@router.patch("/assets/bulk", response_model=AssetList)
async def assets_bulk(svc: Svc, body: BulkPatch):
    _, cat, _ = svc.require_project()
    recs = await asyncio.to_thread(cat.patch_many, body.ids, body.changes)
    for r in recs:
        svc.hub.broadcast("asset.updated", r.model_dump())
    return {"items": [r.model_dump() for r in recs]}


@router.post("/assets/trash", response_model=Trashed)
async def assets_trash(svc: Svc, body: IdList):
    _, cat, _ = svc.require_project()
    recs = await asyncio.to_thread(cat.trash, body.ids)
    for r in recs:
        svc.hub.broadcast("asset.updated", r.model_dump())
    return {"trashed": [r.id for r in recs]}


@router.post("/assets/restore", response_model=Restored)
async def assets_restore(svc: Svc, body: IdList):
    _, cat, _ = svc.require_project()
    recs = await asyncio.to_thread(cat.restore, body.ids)
    for r in recs:
        svc.hub.broadcast("asset.updated", r.model_dump())
    return {"restored": [r.id for r in recs]}


@router.post("/assets/purge", response_model=Purged)
async def assets_purge(svc: Svc, body: PurgeRequest):
    _, cat, _ = svc.require_project()
    failed: list[str] = []
    gone = await asyncio.to_thread(cat.purge, body.ids, body.older_than_days, failed)   # V4: a held file keeps its asset, the rest go
    if gone and (changed := await asyncio.to_thread(svc.require_groups().forget_assets, gone)):
        svc.group_changed(changed)
    await asyncio.to_thread(CastStore(svc.ws).forget, gone)   # D295: who was in them
    if len(gone) > 50:                                # emptying a 10k trash: one event, the clients reload (not 10k frames)
        svc.hub.broadcast("catalogue.changed", {"purged": len(gone)})
    else:
        for i in gone:
            svc.hub.broadcast("asset.deleted", {"id": i})
    return {"purged": len(gone), "ids": gone if len(gone) <= 50 else [], "failed": len(failed)}


@router.post("/assets/import", response_model=AssetList)
async def assets_import(svc: Svc, body: ImportRequest):
    _, cat, _ = svc.require_project()
    files = await asyncio.to_thread(_import_files, body.paths)
    out = []
    for src in files:
        rec = await asyncio.to_thread(_ingest_import, cat, src, body.suite)
        svc.hub.broadcast("asset.created", rec.model_dump())
        out.append(rec.model_dump())
    if out:                                                          # B1: an entity's or a shot's current version; B3: a page; B4 (D159): else Imports
        from ..bins import home, home_of, settle
        ws, _, _ = svc.require_project()
        groups = svc.require_groups()
        to = groups.groups.get(body.to or "")
        if to is not None and to.kind == "album" and home_of(groups, to.id) is not None:
            dest = to
        else:
            dest = await asyncio.to_thread(settle, groups, ws, body.to) if to is not None else None
        dest = dest or await asyncio.to_thread(home, groups, "imports")
        changed = await asyncio.to_thread(groups.move, [("asset", r["id"]) for r in out], dest.id)
        svc.group_changed(changed)
    return {"items": out}


@router.post("/assets/duplicate", response_model=IdsReply)
async def assets_duplicate(svc: Svc, body: IdList):
    st = svc.require_groups()
    new = await asyncio.to_thread(st.duplicate_assets, body.ids)
    for aid in new:
        if (rec := await asyncio.to_thread(svc.catalogue.get, aid)) is not None:
            svc.hub.broadcast("asset.created", rec.model_dump())
    svc.group_changed({st.parent[("asset", a)] for a in new if ("asset", a) in st.parent})
    return {"ids": new}


@router.get("/assets/{asset_id}", response_model=AssetRecord)
async def asset_get(svc: Svc, asset_id: str):
    _, cat, _ = svc.require_project()
    rec = await asyncio.to_thread(cat.get, asset_id)
    if not rec:
        raise HTTPException(404, "asset not found")
    return rec.model_dump()


@router.patch("/assets/{asset_id}", response_model=AssetRecord)
async def asset_patch(svc: Svc, asset_id: str, body: AssetPatch):
    _, cat, _ = svc.require_project()
    rec = await asyncio.to_thread(cat.patch, asset_id, body.model_dump(exclude_none=True))
    if not rec:
        raise HTTPException(404, "asset not found")
    svc.hub.broadcast("asset.updated", rec.model_dump())
    return rec.model_dump()


@router.delete("/assets/{asset_id}", response_model=Deleted)
async def asset_delete(svc: Svc, asset_id: str):
    _, cat, _ = svc.require_project()
    if not await asyncio.to_thread(cat.delete, asset_id):
        raise HTTPException(404, "asset not found")
    if changed := await asyncio.to_thread(svc.require_groups().forget_assets, [asset_id]):
        svc.group_changed(changed)
    await asyncio.to_thread(CastStore(svc.ws).forget, [asset_id])
    svc.hub.broadcast("asset.deleted", {"id": asset_id})
    return {"deleted": asset_id}


@router.get("/assets/{asset_id}/file")
async def asset_file(svc: Svc, asset_id: str):
    _, cat, _ = svc.require_project()
    rec = await asyncio.to_thread(cat.get, asset_id)
    if not rec:
        raise HTTPException(404, "asset not found")
    media = "model/gltf-binary" if rec.path.lower().endswith(".glb") else None       # P18: a mesh asset is a GLB (the browser's loader needs the type)
    return FileResponse(cat.abs_path(rec), media_type=media, headers={**IMMUTABLE, "ETag": f'"{rec.sha256}"'})


@router.put("/assets/{asset_id}/thumbnail", response_model=AssetRecord)
async def asset_thumbnail(svc: Svc, asset_id: str, request: Request):
    """P18 (D84): a view rendered by the client becomes the asset's thumbnails — the Stage renders a mesh with a camera fitted to its bounding
    sphere, which the engine's RenderMesh (its camera inside some props) cannot. A PNG body, ≤ 8 MB; the record notes `thumb_source: client`."""
    ws, cat, _ = svc.require_project()
    rec = await asyncio.to_thread(cat.get, asset_id)
    if not rec:
        raise HTTPException(404, "asset not found")
    data = await request.body()
    if len(data) > 8 * 2**20:
        raise HTTPException(413, "a thumbnail is at most 8 MB")
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(400, "a PNG is expected")
    tmp = ws.temp_dir / "thumbs" / f"{asset_id}.png"
    tmp.parent.mkdir(parents=True, exist_ok=True)
    await asyncio.to_thread(tmp.write_bytes, data)
    rec.params = {**rec.params, "thumb_source": "client"}              # make_thumbs writes the manifest and the index with it
    rec = await asyncio.to_thread(cat.make_thumbs, rec, tmp)
    await asyncio.to_thread(unlink, tmp, True)                            # V9: nothing sweeps _temp/thumbs
    svc.hub.broadcast("asset.updated", rec.model_dump())
    return rec


@router.get("/thumbs/{asset_id}/{size}")
async def thumb(svc: Svc, asset_id: str, size: int):
    ws, cat, _ = svc.require_project()
    if size not in cat.thumb_sizes:                                    # review K92: an unknown size re-made every thumbnail on each request
        raise HTTPException(404, f"thumbnails are {', '.join(map(str, cat.thumb_sizes))} px")
    p = ws.thumb_path(asset_id, size)
    if not p.is_file():
        rec = await asyncio.to_thread(cat.get, asset_id)
        if not rec:
            raise HTTPException(404, "asset not found")
        await asyncio.to_thread(cat.make_thumbs, rec)
        if not p.is_file():
            raise HTTPException(404, "no thumbnail")
    return FileResponse(p, media_type="image/webp", headers=IMMUTABLE)


@router.get("/lineage/tree/{root_id}", response_model=LineageTree)
async def lineage_tree(svc: Svc, root_id: str):
    _, cat, _ = svc.require_project()
    groups = svc.require_groups()

    def build() -> dict:
        tree = cat.lineage_tree(root_id)
        tree["locations"] = groups.where([i["id"] for i in tree["items"]])       # where each one lives (D34)
        return tree
    return await asyncio.to_thread(build)


@router.get("/lineage/{asset_id}", response_model=Lineage)
async def lineage(svc: Svc, asset_id: str):
    _, cat, _ = svc.require_project()
    return await asyncio.to_thread(cat.lineage, asset_id)


@router.post("/catalogue/rebuild", response_model=RebuildReply)
async def catalogue_rebuild(svc: Svc):
    _, cat, _ = svc.require_project()
    n = await asyncio.to_thread(cat.rebuild)
    return {"indexed": n}


def _import_files(paths: list[str]) -> list[Path]:
    files: list[Path] = []
    for p in paths:
        src = Path(p)
        if src.is_dir():
            files += sorted(x for x in src.iterdir() if x.suffix.lower() in IMPORTABLE)
        elif src.is_file():
            files.append(src)
        else:
            raise HTTPException(400, f"not a file or folder: {p}")
    return files


def _ingest_import(cat: Catalogue, src: Path, suite: str):
    """One imported file → asset with the generation metadata its PNG carries (ComfyUI / A1111), then thumbnails."""
    meta = parse_image_metadata(src) if src.suffix.lower() in (".png", ".jpg", ".jpeg", ".webp") else {}
    suffix = src.suffix.lower()
    if suffix == ".mov":
        return _ingest_mov(cat, src, suite)
    kind = "video" if suffix in (".mp4", ".webm") else "audio" if suffix in (".wav", ".flac") else "mesh" if suffix == ".glb" else "image"
    if kind == "mesh":
        check_glb(src)
    rec = cat.ingest_file(src, kind=kind, move=False, suite=suite, prompt_text=meta.get("prompt_text"),
                          prompt_json=meta.get("prompt_json"), seed=meta.get("seed") if isinstance(meta.get("seed"), int) else None,
                          params={"imported_from": str(src), **({"format": "glb"} if kind == "mesh" else {}),
                                  **{k: v for k, v in meta.items() if k not in ("prompt_text", "prompt_json", "seed", "w", "h")}})
    return rec if kind == "mesh" else cat.make_thumbs(rec)          # D128: a mesh's thumbnail is drawn by the client's 3D view (P18)


def _ingest_mov(cat: Catalogue, src: Path, suite: str):
    """D311: a .mov becomes the .mp4 loom2 plays; what was done with it stands in its record."""
    from av import FFmpegError

    from ..films import to_mp4
    made = cat.ws.temp_dir / "films" / f"{new_id('mov')}.mp4"
    made.parent.mkdir(parents=True, exist_ok=True)
    try:
        how = to_mp4(src, made)
        return cat.make_thumbs(cat.ingest_file(made, kind="video", move=True, suite=suite, params={"imported_from": str(src), "film": how}))
    except (FFmpegError, ValueError, IndexError) as e:
        raise HTTPException(422, f"{src.name} is not a film loom2 can read") from e
    finally:
        unlink(made, missing_ok=True)


def check_glb(src: Path) -> None:
    """D128: a binary glTF (`glTF` magic, version 2) — anything else is refused before it reaches the Catalogue."""
    with src.open("rb") as f:
        head = f.read(12)
    if len(head) < 12 or head[:4] != b"glTF" or int.from_bytes(head[4:8], "little") != 2:
        raise HTTPException(422, f"{src.name} is not a binary glTF 2.0 (.glb) file")
