"""D263 rig: Clay's Process's last own methods as Draft nodes, through the app's own routes, alone on the GPU, on the scratch copy of
stubz001 (the rigs' copy, never the author's project).

- Speaking: a picture of the copy becomes a new shot (D259's *A new shot from it*); a line is written on its node and voiced (Kokoro, the
  draft tier); Draft's *Speaking* starter; the draft run — one S2V job.
- Extend: *＋ Add a way ▸ From a still* beside it (Picture to clip on the build's i2v model, 33 frames), an *Extend* node after that clip; the
  draft run again — the clip, then its extension (two jobs, one after the other).

Bars (journal, set before the run):

- Speaking: the node is made; its clip is the S2V model's, on its 4k+1 grid and no longer than one window, and it carries the line's voice
  (the clip's audio is the line's asset).
- Extend: the node is made; its clip's recipe continues the source clip (`extend_from.clip_id`, the model's lead), at the source's rate and
  size.

    orchestrator/.venv/Scripts/python.exe scripts/d263_rig.py --project <scratch project> --state <scratch state>
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]
PORT, TOKEN = 8799, "devtoken"
OUT = ROOT / "engine" / "spikes" / "out" / "d263"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT):
        raise SystemExit("the engine's or the orchestrator's port is busy — one GPU job at a time (rule 10)")
    OUT.mkdir(parents=True, exist_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": []}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)

    def save() -> None:
        (OUT / "results.json").write_text(json.dumps(results, indent=1), encoding="utf-8")

    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (OUT / "orchestrator.log").open("a", encoding="utf-8")
    orch = subprocess.Popen([str(ROOT / "orchestrator" / ".venv" / "Scripts" / "python.exe"), "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN}, stdout=log, stderr=subprocess.STDOUT)

    def run_draft(gid: str, limit: float) -> dict:
        """The draft run to its end (or its error); the run state."""
        t0 = time.time()
        api.post(f"/graphs/{gid}/run").raise_for_status()
        st: dict = {}
        while time.time() - t0 < limit:
            st = api.get(f"/graphs/{gid}/run").json()
            if not st.get("running"):
                break
            time.sleep(5)
        st["seconds"] = round(time.time() - t0)
        return st

    def node(gid: str, nid: str) -> dict:
        return next(n for n in api.get(f"/graphs/{gid}").json()["nodes"] if n["id"] == nid)

    try:
        for _ in range(120):
            try:
                api.get("/project").raise_for_status()
                break
            except Exception:  # noqa: BLE001
                time.sleep(1)
        profiles = api.get("/story/profiles").json()["items"]             # a face: a character's hero (S2V speaks a head)
        pic = next((v["hero_asset_id"] for p in profiles if p["cls"] == "character" for v in p["versions"] if v.get("hero_asset_id")), None)
        if not pic:
            raise SystemExit("the copy has no character with a hero picture to start from")
        made = api.post("/story/flow/shots/from", json={"items": [{"kind": "image", "id": pic}]})
        made.raise_for_status()
        nd = made.json()["items"][0]
        sid = nd["shot_id"]
        results["shot"], results["picture"] = sid, pic
        # a line, voiced on the draft tier
        voices = api.get("/story/voices").json()["items"]
        draft_voice = next((x for x in voices if x["tier"] == "draft"), None)
        if draft_voice is None:
            made_voice = api.post("/story/voices", json={"name": "Rig", "tier": "draft", "voice": "af_heart", "language": "English"})
            if made_voice.status_code != 200:
                raise SystemExit(f"the draft voice: {made_voice.status_code} {made_voice.text[:300]}")
            draft_voice = made_voice.json()
        api.patch(f"/story/flow/nodes/{nd['id']}", json={"lines": [{"speaker": None, "text": "The ferry is late again, and nobody seems to mind."}]}).raise_for_status()
        q = api.post(f"/story/flow/nodes/{nd['id']}/lines/0/voice", json={"voice_id": draft_voice["id"]})
        q.raise_for_status()
        t0 = time.time()
        audio = None
        while time.time() - t0 < 600:
            ln = api.get("/story/flow").json()
            here = next(n for n in ln["nodes"] if n["id"] == nd["id"])
            audio = here["lines"][0].get("audio_asset_id")
            if audio:
                break
            time.sleep(3)
        check(bool(audio), f"the line is voiced ({round(time.time() - t0)} s)")
        if not audio:
            return 1
        # Speaking
        r = api.post(f"/story/shots/{sid}/versions/v1/draft", json={"starter": "speaking"})
        check(r.status_code == 200, f"the Speaking starter: {r.status_code} {r.text[:200] if r.status_code != 200 else ''}")
        gid = r.json()["versions"][0]["draft_graph_id"]
        st = run_draft(gid, 3600)
        results["speaking_run"] = st
        save()
        sp = node(gid, "clip")
        take = sp["takes"][-1] if sp["takes"] else None
        check(take is not None and not st.get("error"), f"Speaking made its clip in {st['seconds']} s ({st.get('error') or 'no error'})")
        if take is None:
            return 1
        clip_id = take["outputs"]["out"]["clip_id"]
        c = api.get(f"/clips/{clip_id}").json()
        results["speaking_clip"] = {k: c.get(k) for k in ("id", "model_id", "frames", "fps", "w", "h", "audio_asset_id")}
        check(c["frames"] % 4 == 1 and c["frames"] <= 77, f"its clip: {c['frames']} frames at {c['fps']} fps, {c['w']}×{c['h']} ({c['model_id']})")
        check(c.get("audio_asset_id") == audio, f"it carries the line's voice ({c.get('audio_asset_id')} == {audio})")
        save()
        # Extend: a From a still way beside it, then Extend after that clip
        r = api.post(f"/story/shots/{sid}/versions/v1/draft", json={"starter": "from_still", "add": True})
        check(r.status_code == 200, f"From a still added beside it: {r.status_code}")
        g = api.get(f"/graphs/{gid}").json()
        new = [n for n in g["nodes"] if n["kind"] == "picture_to_clip"][-1]
        new["props"]["frames"] = 33
        g["nodes"].append({"id": "extended", "kind": "extend", "label": "extended", "props": {}, "inputs": {"clip": {"node": new["id"], "out": "out"}},
                           "takes": [], "at": [520.0, (new.get("at") or [0, 0])[1]]})
        api.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}).raise_for_status()
        st = run_draft(gid, 3600)
        results["extend_run"] = st
        save()
        src, ext = node(gid, new["id"]), node(gid, "extended")
        check(bool(src["takes"]) and bool(ext["takes"]) and not st.get("error"), f"the clip and its extension made in {st['seconds']} s ({st.get('error') or 'no error'})")
        if ext["takes"] and src["takes"]:
            sc = api.get(f"/clips/{src['takes'][-1]['outputs']['out']['clip_id']}").json()
            ec = api.get(f"/clips/{ext['takes'][-1]['outputs']['out']['clip_id']}").json()
            rec = (ec.get("params") or {}).get("recipe") or {}
            results["extend_clip"] = {"source": {k: sc.get(k) for k in ("id", "model_id", "frames", "fps", "w", "h")},
                                      "extension": {k: ec.get(k) for k in ("id", "model_id", "frames", "fps", "w", "h")}, "extend_from": rec.get("extend_from")}
            check((rec.get("extend_from") or {}).get("clip_id") == sc["id"], f"the extension continues {sc['id']} (lead {(rec.get('extend_from') or {}).get('lead')})")
            check((ec["fps"], ec["w"], ec["h"], ec["model_id"]) == (sc["fps"], sc["w"], sc["h"], sc["model_id"]), "at the source's model, rate and size")
    finally:
        try:
            api.post("/engine/stop")
        except Exception:  # noqa: BLE001
            pass
        try:
            orch.terminate()
            orch.wait(timeout=30)
        except Exception:  # noqa: BLE001
            orch.kill()
        log.close()
        save()
    return 0 if not results["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
