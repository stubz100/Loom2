"""RS3 (D197, proto02 03; Q2, Q2b, Q10): a shot is its scene — the migration of a project's records, a dry run unless --write.

What it does, project by project (rule 4: every write through the stores, temp → fsync → replace):

1. **Shared scenes split.** A shot's scene is the stage its current version looks at. A stage that is the scene of several shots (D157's
   coverage) stays the first shot's (by the Flow's order); each other shot's open versions are pointed at a copy of it with the same camera
   (`StoryStore.own_stage`: the set, props, lights, figures, cameras, keys and blocks; not the rendered passes). A final version keeps the
   stage it was made from (its finals pin that revision) — listed, untouched.
2. **A shot's range becomes its scene's.** A shot's own range (the shot header's, RC2a) is copied onto its scene's range and cleared from the
   version, so every render of the shot reads one timeline. The keys stay where they are (the scene's range may start past 0). A final version
   keeps its range — listed, untouched.
3. **Scenes no shot uses.** An empty one (nothing on it) is deleted; one with things on it is given a shot of its own, named after it, outside
   the route (the Flow places it to be linked).
4. **Shots with no scene** (none, or one that is gone) get an empty scene at the project's format.
5. **The Flow's scene groups** (Q10: *sequences*) no longer name a stage: their `stage_id` is cleared.

Benches, the line-up and the animation bench (a stage's `purpose`) are not scenes and are left alone.

    orchestrator/.venv/Scripts/python.exe scripts/rs3_migrate.py F:/loom2-projects/stubz002 F:/loom2-projects/propo02-followed [--write]

Close the app on the project first (its orchestrator would be writing the same files).
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "orchestrator"))

from loom2.stages import StageStore  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402


def plan(ws: Workspace) -> list[dict[str, Any]]:
    story, stages = StoryStore(ws), StageStore(ws)
    shots = story.shots()
    graph = story.flow_graph()
    order = {p.id: i for i, p in enumerate(sorted(graph.nodes, key=lambda p: (p.y, p.x)))}
    shots.sort(key=lambda s: (order.get(s.owner_node or "", 1 << 30), s.created_at if hasattr(s, "created_at") else ""))
    all_stages = {s.id: s for s in stages.list()}
    scenes = {sid: st for sid, st in all_stages.items() if (st.purpose or "stage") == "stage"}
    out: list[dict[str, Any]] = []

    def cur(s: Any) -> Any:
        return next((v for v in s.versions if v.id == s.current), s.versions[0] if s.versions else None)

    # 1. shared scenes
    owner: dict[str, str] = {}
    for s in shots:
        v = cur(s)
        if v is None or not v.stage_id or v.stage_id not in scenes:
            continue
        if v.stage_id not in owner:
            owner[v.stage_id] = s.id
            continue
        opens = [x.id for x in s.versions if x.stage_id == v.stage_id and x.state == "open"]
        finals = [x.id for x in s.versions if x.stage_id == v.stage_id and x.state != "open"]
        first = next(x for x in shots if x.id == owner[v.stage_id])
        out.append({"do": "split", "shot": s.id, "name": s.name, "stage": v.stage_id, "versions": opens, "finals_kept": finals,
                    "say": f"'{s.name}' shares the scene '{scenes[v.stage_id].name}' with '{first.name}': its open versions {opens or '—'} get a copy"
                           + (f"; its final versions {finals} keep the shared one" if finals else "")})
    # 2. ranges
    for s in shots:
        v = cur(s)
        if v is None or not v.stage_id or v.stage_id not in scenes or v.range is None:
            continue
        st = scenes[v.stage_id]
        r0, r1 = (v.range["start"], v.range["end"]) if isinstance(v.range, dict) else (v.range.start, v.range.end)
        if v.state != "open":
            out.append({"do": "keep-final-range", "shot": s.id, "version": v.id, "say": f"'{s.name}' {v.id} is final with its own range {r0}–{r1}: kept"})
        elif (r0, r1) == (st.range.start, st.range.end):
            out.append({"do": "clear-range", "shot": s.id, "version": v.id, "say": f"'{s.name}' {v.id}: its range is its scene's already — the field cleared"})
        elif v.state != "open":
            out.append({"do": "keep-final-range", "shot": s.id, "version": v.id, "say": f"'{s.name}' {v.id} is final with its own range {r0}–{r1}: kept"})
        else:
            out.append({"do": "range", "shot": s.id, "version": v.id, "start": r0, "end": r1,
                        "say": f"'{s.name}' {v.id}: its scene's range {st.range.start}–{st.range.end} becomes the shot's {r0}–{r1}"})
    # 3. scenes no shot uses
    named = {v.stage_id for s in shots for v in s.versions if v.stage_id}
    for sid, st in scenes.items():
        if sid in named:
            continue
        if not st.objects:
            out.append({"do": "delete-stage", "stage": sid, "say": f"the scene '{st.name}' ({sid}) is empty and no shot uses it: deleted"})
        else:
            out.append({"do": "give-shot", "stage": sid, "camera": st.active_camera or (st.cameras[0].id if st.cameras else None),
                        "say": f"the scene '{st.name}' ({sid}, {len(st.objects)} thing{'s' if len(st.objects) != 1 else ''} on it) has no shot: a shot '{st.name}' is made for it, outside the route"})
    # 4. shots with no scene
    for s in shots:
        v = cur(s)
        if v is None:
            continue
        if not v.stage_id or v.stage_id not in all_stages:
            out.append({"do": "give-scene", "shot": s.id, "version": v.id,
                        "say": f"'{s.name}' {v.id} has {'no scene' if not v.stage_id else f'a scene that is gone ({v.stage_id})'}: an empty scene is made for it"})
    # 5. the Flow's groups
    for sc in story.scene_book().scenes:
        if sc.stage_id:
            out.append({"do": "unlink-group", "group": sc.id, "say": f"the Flow's group '{sc.name}' no longer names a stage ({sc.stage_id}) — a sequence groups shots"})
    return out


def apply(ws: Workspace, actions: list[dict[str, Any]]) -> None:
    story, stages = StoryStore(ws), StageStore(ws)
    for a in actions:
        if a["do"] == "split":
            for vid in a["versions"]:
                story.own_stage(a["shot"], vid)
        elif a["do"] in ("range", "clear-range"):
            s = story.shot(a["shot"])
            v = s.version(a["version"])
            if a["do"] == "range":
                st = stages.get(v.stage_id)
                stages.put(st.id, {"revision": st.revision, "range": {"start": a["start"], "end": a["end"]}, "length": max(st.length or 0, a["end"] + 1)})
            story.patch_shot(s.id, {"revision": s.revision, "versions": [{"id": v.id, "range": None}]})
        elif a["do"] == "delete-stage":
            stages.delete(a["stage"])
        elif a["do"] == "give-shot":
            st = stages.get(a["stage"])
            story.create_shot(st.name, stage_id=st.id, camera_id=a["camera"])
        elif a["do"] == "give-scene":
            s = story.shot(a["shot"])
            st = stages.create(s.name or "Scene")
            story.set_source(s.id, a["version"], st.id, st.cameras[0].id, st.revision)
        elif a["do"] == "unlink-group":
            story._scene_stage(a["group"], None)                       # noqa: SLF001 — the store's own setter; no route clears it
        else:
            continue
        print(f"  done: {a['say']}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("projects", nargs="+")
    ap.add_argument("--write", action="store_true", help="apply the plan (otherwise a dry run)")
    a = ap.parse_args()
    for p in a.projects:
        ws = Workspace(Path(p))
        acts = plan(ws)
        print(f"\n== {ws.path.name} — {len(acts)} change{'s' if len(acts) != 1 else ''}{' (dry run)' if not a.write else ''}")
        for x in acts:
            print(f"  - {x['say']}")
        if a.write and acts:
            apply(ws, acts)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
