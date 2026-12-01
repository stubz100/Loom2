"""K3f (D210, proto03 13): Followed's shots rendered through Draft against what Process made — one GPU job at a time, on E76's copy.

Two drafts, built by the starters from what the versions made (K3d / K3e), each GPU node given the seed its recorded job drew, so the
queue makes the very job again:

  v2     Shot v2's One pass draft — the still (Klein, stage_shot job_14ac69ef), the guided clip (LTX-2.3 on the depth sequence, job_a96b485a)
         and the clip from a still (Wan Fun-Camera, job_c733e11e)
  fig    the other shot's Layered draft (fin_f12cbf31) — its figure performed (Wan Animate, one batch, job_898c219c) and matted
         (job_612b5a29), then composed on the CPU

  plan    (no GPU)  the drafts built; each GPU node's recipe against its recorded job's, as the queue parses them
  rig     (GPU)     the drafts run through a private orchestrator on the copy (the engine on 8188, one job at a time; the first failure stops)
  check   (no GPU)  the new takes against the recorded ones: the still's ComfyUI prompt, every output's pixels; the composed shot against
                    the assembly's own frames
  again   (GPU)     the recorded clip jobs sent again as Process sends them, the same day: Draft vs today's Process, today vs November
  alone   (GPU)     Draft's guided clip alone in a fresh engine, against today's Process run
  sheet   (no GPU)  recorded and new side by side

    orchestrator/.venv/Scripts/python.exe engine/spikes/k3f_rig.py plan|rig|check|sheet
Outputs under engine/spikes/out/k3f/ (git-ignored); the drafts are the copy's graphs grf_k3f_v2 / grf_k3f_fig.
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

from k3d_followed import Records  # noqa: E402
from loom2.catalogue import Catalogue  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.finals import FinalStore  # noqa: E402
from loom2.nodegraph import KINDS, Ctx, Graph, load_graph, plan, run, save_graph  # noqa: E402
from loom2.nodegraph.kinds import props_of  # noqa: E402
from loom2.nodegraph.starters import build, final_of  # noqa: E402
from loom2.recipes import parse_recipe  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

PROJ = ROOT / "engine" / "spikes" / "out" / "e76" / "proj"
OUT = ROOT / "engine" / "spikes" / "out" / "k3f"
OUT.mkdir(parents=True, exist_ok=True)
WS = Workspace(PROJ)
QUEUE = {j["id"]: j for j in json.loads(WS.queue_path.read_text(encoding="utf-8"))["jobs"]}

# each draft: (graph id, shot, version, starter, {node: (recorded job, the seed prop)})
DRAFTS = {
    "v2": ("grf_k3f_v2", "sht_9c8ebc78", "v2", "one_pass", {"still": ("job_14ac69ef", "seed"), "clip": ("job_a96b485a", "seed"),
                                                            "clip_from_still": ("job_c733e11e", "seeds")}),
    "fig": ("grf_k3f_fig", "sht_64e72582", "v1", "layered", {"fig_yymjpjkh": ("job_898c219c", "seed"), "fig_yymjpjkh_matte": ("job_612b5a29", None)}),
}


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def record(row: dict) -> None:
    with (OUT / "results.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps(row, ensure_ascii=False) + "\n")


def local() -> Ctx:
    return Ctx(root=PROJ, backend=Records(Catalogue(WS), WS))


def draft(name: str, fresh: bool = False, only: str | None = None) -> Graph:
    """The draft as the starter builds it, each GPU node on its recorded job's drawn seed (a new graph each time `plan` or `rig` asks); `fresh`:
    the nodes under test without their takes, so the run makes them again."""
    gid, sid, vid, starter, seeds = DRAFTS[name]
    s = next(x for x in StoryStore(WS).shots() if x.id == sid)
    v = s.version(vid)
    nodes = build(WS, local(), v, starter, v.words, final_of(WS, sid, v) if starter == "layered" else None)
    g = Graph.model_validate({"id": gid, "name": f"K3f {name}", "nodes": [n.model_dump() for n in nodes]})
    for nid, (jid, prop) in seeds.items():
        if prop:
            seed = int(QUEUE[jid]["seed"])
            g.node(nid).props[prop] = [seed] if prop == "seeds" else seed
        if fresh and (only is None or nid == only):
            g.node(nid).takes, g.node(nid).picked = [], None
    return g


def cmd_plan() -> None:
    for name, (gid, _, _, _, seeds) in DRAFTS.items():
        g = draft(name)
        ctx = local()
        owed = [p.node.id for p in plan(g, ctx) if p.gpu and p.state != "done"]
        log(f"{name}: {len(g.nodes)} nodes; GPU nodes to make: {owed}")
        for nid, (jid, _) in seeds.items():
            n = g.node(nid)
            kind = KINDS[n.kind]
            ins = {}
            for k, r in n.inputs.items():                                    # the inputs as they are now (an asset node's value, a take's outputs)
                up = g.node(r.node)
                ins[k] = up.takes[-1].outputs[r.out] if up.takes else KINDS[up.kind].make(ctx, props_of(up), {}, PROJ)[0][r.out]
            props = props_of(n)
            prepared = kind.prepare(ctx, props, ins, PROJ / "_temp" / "k3f") if n.kind not in ("matte_performance",) else {}
            mine = kind.recipe(props, ins, prepared, "full")
            mine = mine[0] if isinstance(mine, list) else mine
            rec = QUEUE[jid]["recipe"]
            mine_seed = {**mine, "seeds": [int(QUEUE[jid]["seed"])]} if rec.get("kind") != "matte_sequence" else mine
            rec_seed = {**rec, "seeds": [int(QUEUE[jid]["seed"])]} if rec.get("kind") != "matte_sequence" else rec
            if n.kind == "matte_performance":                               # Layered matted the final's layer; Draft mattes the performance's clip
                same = {k: v for k, v in mine.items() if k not in ("clip_id", "final_id", "layer_id", "seeds")} == {k: v for k, v in rec.items() if k in ("kind", "mode", "text", "threshold")}
            else:
                same = parse_recipe(mine_seed).model_dump() == parse_recipe(rec_seed).model_dump()
            row = {"what": f"K3f plan {name}.{nid}", "job": jid, "kind": rec["kind"], "recipe_equal": same, "seed": QUEUE[jid].get("seed")}
            record(row)
            log(f"  {nid}: {rec['kind']} vs {jid} — recipe {'equal' if same else 'DIFFERS'} (seed {QUEUE[jid].get('seed')})")


def cmd_rig() -> None:
    import e28_props as P
    from k0_graph import HttpBackend

    class Backend(HttpBackend):
        def asset_record(self, aid: str) -> dict:
            return self.P.api("GET", f"/assets/{aid}")

        def asset_path(self, aid: str) -> Path:
            return PROJ / self.P.api("GET", f"/assets/{aid}")["path"]

    P.OUT = OUT
    app = P.App(PROJ)
    try:
        for name in DRAFTS:
            g = draft(name, fresh=True)
            save_graph(PROJ, g)
            t0 = time.time()
            rep = run(g, Ctx(root=PROJ, backend=Backend(P)), log=log)
            made = [r for r in rep if r["state"] == "made"]
            row = {"what": f"K3f rig {name}", "s": round(time.time() - t0, 1), "made": [r["node"] for r in made],
                   "jobs": sum(len(r.get("job_ids", [])) for r in made), "gpu_s": round(sum(r["seconds"] for r in made if KINDS[g.node(r["node"]).kind].gpu), 1)}
            record(row)
            log(f"rig {name}: {row}")
    finally:
        app.close()
    cmd_check()


# ---- check ------------------------------------------------------------------------------------------------------------------------------

def diffs(pairs: list[tuple[Path, Path]]) -> dict:
    mx, mean, same = 0, 0.0, 0
    for a, b in pairs:
        x = np.asarray(Image.open(a).convert("RGB"), np.int16)
        y = np.asarray(Image.open(b).convert("RGB"), np.int16)
        if x.shape != y.shape:
            return {"frames": len(pairs), "error": f"sizes differ {x.shape} vs {y.shape}"}
        d = np.abs(x - y)
        mx, mean, same = max(mx, int(d.max())), mean + float(d.mean()), same + int(d.max() == 0)
    return {"frames": len(pairs), "identical": same, "max": mx, "mean": round(mean / max(1, len(pairs)), 4)}


def _prompt(jid: str) -> dict | None:
    p = PROJ / "jobs" / "graphs" / f"{jid}.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else None


def _norm(x):
    import re
    return json.loads(re.sub(r"\b(ast|job|clp)_[0-9a-f]{8}\b", lambda m: f"{m.group(1)}_<id>", json.dumps(x, sort_keys=True)))


def cmd_check() -> None:
    cat, clips = Catalogue(WS), ClipStore(WS)
    out: dict = {"what": "K3f check: Draft's takes vs Process's"}
    for name, (gid, _, _, _, seeds) in DRAFTS.items():
        g = load_graph(PROJ, gid)
        for nid, (jid, _) in seeds.items():
            n = g.node(nid)
            if not n.takes:
                out[f"{name}.{nid}"] = "no take"
                continue
            t, rec = n.takes[-1], QUEUE[jid]
            res = rec.get("result") or {}
            row: dict = {"job": t.job_ids, "recorded": jid, "seconds": t.seconds}
            if n.kind == "redraw":
                a, b = cat.abs_path(cat.get(t.outputs["out"].asset_id)), cat.abs_path(cat.get(res["asset_ids"][0]))
                row["pixels"] = diffs([(a, b)])
                pa, pb = _prompt(t.job_ids[-1]), _prompt(jid)
                row["prompt_equal"] = (_norm(pa) == _norm(pb)) if pa and pb else "not kept"
            elif n.kind in ("clip_from_depth", "picture_to_clip"):
                c = t.outputs["out"].clip_id
                k = min(clips.get(c).frames, clips.get(res["clip_id"]).frames)
                row["pixels"] = diffs([(clips.frame_path(c, i), clips.frame_path(res["clip_id"], i)) for i in range(k)])
            elif n.kind == "animate_figure":
                win = [PROJ / p for p in t.outputs["window"].paths]
                rc = res["clip_id"]
                row["pixels_vs_clip"] = diffs([(w, clips.frame_path(rc, i)) for i, w in enumerate(win)])
                fin = FinalStore(WS)
                f = fin.get("fin_f12cbf31")
                theirs = sorted(fin.frames_dir(f.id, "fig_yymjpjkh").glob("*.png"))
                row["pixels_vs_final"] = diffs(list(zip([PROJ / p for p in t.outputs["out"].paths], theirs)))
            elif n.kind == "matte_performance":
                fin = FinalStore(WS)
                theirs = sorted(fin.matte_dir("fin_f12cbf31", "fig_yymjpjkh").glob("*.png"))
                row["masks_vs_final"] = diffs(list(zip([PROJ / p for p in t.outputs["out"].paths], theirs)))
            out[f"{name}.{nid}"] = row
            log(f"check {name}.{nid}: {row}")
    # the composed shot against the assembly's own frames (CPU)
    g = load_graph(PROJ, "grf_k3f_fig")
    last = [n for n in g.nodes if n.kind == "over"][-1]
    if last.takes:
        from loom2.final_assembly import assemble_frames
        fs = FinalStore(WS)
        tmp = OUT / "assembled"
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)
        assemble_frames(fs, fs.get("fin_f12cbf31"), tmp)
        out["fig.shot"] = diffs(list(zip([PROJ / p for p in last.takes[-1].outputs["out"].paths], sorted(tmp.glob("*.png")))))
        log(f"check fig.shot vs the assembly: {out['fig.shot']}")
    record(out)


AGAIN = {"v2.clip": "job_a96b485a", "v2.clip_from_still": "job_c733e11e", "fig.fig_yymjpjkh": "job_898c219c"}


def cmd_again() -> None:
    """The same day: the recorded jobs' recipes sent again as Process sends them (their drawn seeds named), one at a time; then Draft's takes
    against today's Process — what differs from November is the engine's drift or its nondeterminism, not Draft."""
    import e28_props as P
    from k0_graph import HttpBackend
    P.OUT = OUT
    app = P.App(PROJ)
    made: dict[str, str] = {}
    try:
        be = HttpBackend(P)
        for key, jid in AGAIN.items():
            rec = QUEUE[jid]
            j = be.run_job({**rec["recipe"], "seeds": [int(rec["seed"])]})
            made[key] = j["result"]["clip_id"]
            log(f"again {key}: {jid} sent again as {j['id']} → {made[key]}")
    finally:
        app.close()
    (OUT / "again.json").write_text(json.dumps(made), encoding="utf-8")
    compare_again()


def compare_again() -> None:
    clips = ClipStore(WS)
    made = json.loads((OUT / "again.json").read_text(encoding="utf-8"))
    out: dict = {"what": "K3f again: Draft vs Process the same day, and Process today vs November"}
    for key, today in made.items():
        name, nid = key.split(".")
        t = load_graph(PROJ, DRAFTS[name][0]).node(nid).takes[-1]
        mine = t.outputs["window" if "window" in t.outputs else "out"]
        mine_p = [PROJ / p for p in mine.paths] if not mine.clip_id else [clips.frame_path(mine.clip_id, i) for i in range(clips.get(mine.clip_id).frames)]
        today_p = [clips.frame_path(today, i) for i in range(clips.get(today).frames)]
        nov = QUEUE[AGAIN[key]]["result"]["clip_id"]
        nov_p = [clips.frame_path(nov, i) for i in range(clips.get(nov).frames)]
        out[key] = {"draft_vs_process_today": diffs(list(zip(mine_p, today_p))), "process_today_vs_november": diffs(list(zip(today_p, nov_p)))}
        log(f"again {key}: {out[key]}")
    record(out)


def cmd_alone() -> None:
    """Draft's guided clip made alone in a fresh engine (nothing loaded before it), against today's Process run — K3f's run after Klein
    differed with the very same ComfyUI prompt."""
    import e28_props as P
    from k0_graph import HttpBackend

    class Backend(HttpBackend):
        def asset_record(self, aid: str) -> dict:
            return self.P.api("GET", f"/assets/{aid}")

    P.OUT = OUT
    g = draft("v2", fresh=True, only="clip")
    g.id = "grf_k3f_v2_alone"
    app = P.App(PROJ)
    try:
        save_graph(PROJ, g)
        run(g, Ctx(root=PROJ, backend=Backend(P)), log=log)
    finally:
        app.close()
    clips = ClipStore(WS)
    mine = load_graph(PROJ, g.id).node("clip").takes[-1].outputs["out"].clip_id
    today = json.loads((OUT / "again.json").read_text(encoding="utf-8"))["v2.clip"]
    row = {"what": "K3f alone: Draft's guided clip in a fresh engine vs today's Process", "draft": mine, "process": today,
           "pixels": diffs([(clips.frame_path(mine, i), clips.frame_path(today, i)) for i in range(clips.get(today).frames)])}
    record(row)
    log(f"alone: {row}")


def cmd_warm() -> None:
    """Process's guided clip sent again with the engine's weights warm in the OS cache (a run after the others): if it lands on Draft's
    pixels, Draft and Process are the same job and the two classes are the engine's cold / warm first load (DynamicVRAM)."""
    import e28_props as P
    from k0_graph import HttpBackend
    P.OUT = OUT
    app = P.App(PROJ)
    try:
        rec = QUEUE["job_a96b485a"]
        j = HttpBackend(P).run_job({**rec["recipe"], "seeds": [int(rec["seed"])]})
    finally:
        app.close()
    clips = ClipStore(WS)
    warm = j["result"]["clip_id"]
    draft_alone = load_graph(PROJ, "grf_k3f_v2_alone").node("clip").takes[-1].outputs["out"].clip_id
    cold = json.loads((OUT / "again.json").read_text(encoding="utf-8"))["v2.clip"]
    n = clips.get(warm).frames
    row = {"what": "K3f warm: Process's guided clip with the weights warm", "job": j["id"], "node_times": {k: j.get("node_times", {}).get(k) for k in ("5", "6")},
           "vs_draft": diffs([(clips.frame_path(warm, i), clips.frame_path(draft_alone, i)) for i in range(n)]),
           "vs_process_cold": diffs([(clips.frame_path(warm, i), clips.frame_path(cold, i)) for i in range(n)])}
    record(row)
    log(f"warm: {row}")


def _draft_clip_recipe() -> dict:
    g, ctx = draft("v2"), local()
    n = g.node("clip")
    kind = KINDS[n.kind]
    ins = {k: KINDS[g.node(r.node).kind].make(ctx, props_of(g.node(r.node)), {}, PROJ)[0][r.out] for k, r in n.inputs.items()}
    p = props_of(n)
    return kind.recipe(p, ins, kind.prepare(ctx, p, ins, PROJ / "_temp" / "k3f"), "full")


def cmd_files() -> None:
    """Draft's guided-clip recipe, then Process's, in one engine session; the engine's input files copied after each — do the inputs differ,
    and does the picture follow the submission within one session?"""
    import hashlib
    import shutil
    import e28_props as P
    from k0_graph import HttpBackend
    P.OUT = OUT
    rec = QUEUE["job_a96b485a"]
    sends = {"draft": _draft_clip_recipe(), "process": {**rec["recipe"], "seeds": [int(rec["seed"])]}}
    (OUT / "files").mkdir(exist_ok=True)
    (OUT / "files" / "sent.json").write_text(json.dumps(sends, indent=1, sort_keys=True), encoding="utf-8")
    app = P.App(PROJ)
    made, hashes = {}, {}
    try:
        engine_in = app.tmp / "state" / "engine_in"
        for label, r in sends.items():
            j = HttpBackend(P).run_job(r)
            made[label] = j["result"]["clip_id"]
            keep = OUT / "files" / label
            shutil.rmtree(keep, ignore_errors=True)
            shutil.copytree(engine_in, keep)
            hashes[label] = {str(f.relative_to(keep)): hashlib.md5(f.read_bytes()).hexdigest()[:12] for f in keep.rglob("*") if f.is_file()}
            log(f"files {label}: {j['id']} → {made[label]}, node 5 {j.get('node_times', {}).get('5')} s, inputs {hashes[label]}")
    finally:
        app.close()
    clips = ClipStore(WS)
    n = clips.get(made["draft"]).frames
    row = {"what": "K3f files: Draft's then Process's guided clip in one session", "made": made, "inputs": hashes,
           "draft_vs_process": diffs([(clips.frame_path(made["draft"], i), clips.frame_path(made["process"], i)) for i in range(n)]),
           "process_vs_november": diffs([(clips.frame_path(made["process"], i), clips.frame_path(rec["result"]["clip_id"], i)) for i in range(n)])}
    record(row)
    log(f"files: {row}")


def cmd_sheet() -> None:
    from PIL import ImageDraw
    cat, clips = Catalogue(WS), ClipStore(WS)
    rows = []
    g = load_graph(PROJ, "grf_k3f_v2")
    for nid, (jid, _) in DRAFTS["v2"][4].items():
        n = g.node(nid)
        if not n.takes:
            continue
        res = QUEUE[jid].get("result") or {}
        if n.kind == "redraw":
            a, b = cat.abs_path(cat.get(res["asset_ids"][0])), cat.abs_path(cat.get(n.takes[-1].outputs["out"].asset_id))
        else:
            c, rc = n.takes[-1].outputs["out"].clip_id, res["clip_id"]
            i = clips.get(rc).frames // 2
            a, b = clips.frame_path(rc, i), clips.frame_path(c, i)
        rows.append((nid, Image.open(a).convert("RGB"), Image.open(b).convert("RGB")))
    gf = load_graph(PROJ, "grf_k3f_fig")
    last = [n for n in gf.nodes if n.kind == "over"][-1]
    if last.takes:
        mid = len(last.takes[-1].outputs["out"].paths) // 2
        tmp = OUT / "assembled"
        theirs = sorted(tmp.glob("*.png"))
        if theirs:
            rows.append(("the Layered shot", Image.open(theirs[mid]).convert("RGB"), Image.open(PROJ / last.takes[-1].outputs["out"].paths[mid]).convert("RGB")))
    w = 640
    def fit(im: Image.Image) -> Image.Image:
        return im.resize((w, round(im.height * w / im.width)))
    rows = [(t, fit(a), fit(b)) for t, a, b in rows]
    H = sum(max(a.height, b.height) + 28 for _, a, b in rows)
    sheet = Image.new("RGB", (2 * w + 12, H + 8), (30, 30, 30))
    d = ImageDraw.Draw(sheet)
    y = 4
    for t, a, b in rows:
        d.text((6, y + 4), f"{t}: Process (recorded) | Draft (K3f)", fill=(230, 230, 230))
        sheet.paste(a, (0, y + 24))
        sheet.paste(b, (w + 12, y + 24))
        y += max(a.height, b.height) + 28
    sheet.save(OUT / "k3f-sheet.png")
    log(f"sheet: {OUT / 'k3f-sheet.png'}")


if __name__ == "__main__":
    {"plan": cmd_plan, "rig": cmd_rig, "check": cmd_check, "again": cmd_again, "alone": cmd_alone, "warm": cmd_warm, "files": cmd_files, "compare": compare_again, "sheet": cmd_sheet}[sys.argv[1]]()
