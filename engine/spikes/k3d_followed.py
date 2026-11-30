"""K3d / K3e (D210, proto03 13): Followed's shots migrated to Draft, dry — every shot version of E76's copy of Followed built from its starter (the
version's method; filled from what it ran), validated and planned on the CPU; nothing is written to the project. Says, per version, the
nodes, which take each node holds, and each node's state — a version's own still and clip should come out *made* (held), its draft
runnable as it stands.

    orchestrator/.venv/Scripts/python.exe engine/spikes/k3d_followed.py [--project engine/spikes/out/e76/proj]
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "orchestrator"))

from loom2.catalogue import Catalogue  # noqa: E402
from loom2.nodegraph import Ctx, Graph, plan, validate  # noqa: E402
from loom2.nodegraph.starters import build, final_of, starter_for  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402


class Records:
    """Only what a starter reads: the Catalogue's records and the queue's jobs (K3e: a performance's prompt and seed)."""
    def __init__(self, cat: Catalogue, ws: Workspace) -> None:
        import json
        self.cat = cat
        q = json.loads(ws.queue_path.read_text(encoding="utf-8")) if ws.queue_path.is_file() else {"jobs": []}
        self.jobs = {j["id"]: j for j in q.get("jobs", [])}

    def job_record(self, jid: str) -> dict | None:
        return self.jobs.get(jid)

    def asset_record(self, aid: str) -> dict:
        rec = self.cat.get(aid)
        if rec is None:
            raise KeyError(f"no asset {aid}")
        return rec.model_dump()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", default=str(ROOT / "engine" / "spikes" / "out" / "e76" / "proj"))
    a = ap.parse_args()
    ws = Workspace(Path(a.project))
    ctx = Ctx(root=ws.path, backend=Records(Catalogue(ws), ws))
    bad = 0
    for s in StoryStore(ws).shots():
        for v in s.versions:
            final = final_of(ws, s.id, v)
            kind = starter_for(v.method, v, final)
            runs = sum(len(x.runs) for x in (v.recipe.steps if v.recipe else []))
            head = f"{s.name} {v.id} ({v.method or 'layered'}, {v.state}, {runs} runs)"
            if kind is None:
                print(f"{head}: nothing made yet — no draft by itself")
                continue
            nodes = build(ws, ctx, v, kind, v.words, final)
            g = Graph.model_construct(schema_version=1, id="grf_check", name="check", nodes=nodes, revision=0)
            problems = validate(g)
            print(f"{head}: {kind}{f' from {final.id}' if kind == 'layered' else ''} — {len(nodes)} nodes")
            if problems:
                bad += 1
                print("   problems:", "; ".join(problems))
                continue
            for p in plan(g, ctx):
                n = p.node
                hold = f" holds take {n.picked + 1} of {len(n.takes)}" if n.picked is not None else (f" {len(n.takes)} takes" if n.takes else "")
                print(f"   {n.id:15} {n.kind:16} {p.state:6}{hold}")
            mine = {"still": v.frame_asset_id, "clip": v.clip_id}
            for nid, want in mine.items():
                n = next((x for x in nodes if x.id == nid), None)
                if n is None or not want or n.kind in ("picture_asset",):
                    continue
                got = n.takes[n.picked].outputs["out"] if n.picked is not None else None
                among = any(t.outputs["out"].asset_id == want or t.outputs["out"].clip_id == want for t in n.takes)
                ok = got is not None and (got.asset_id == want or got.clip_id == want)
                print(f"   the version's {nid} ({want}): {'held' if ok else 'NOT held' if among else 'made elsewhere (no run of this draft made it) — nothing to hold'}")
                bad += 1 if among and not ok else 0
    print("faults:", bad)
    return 1 if bad else 0


if __name__ == "__main__":
    raise SystemExit(main())
