"""PO5c-2 (D218): a shot's lines at Clay's places — the Post graph's Lip-sync node reads them where Clay's Lines lane shows them.

Clay's lane is derived, not stored (RS4b; `frontend/src/suites/stage/tracks.ts` `lineSpans`): the shot's lines one after another from the
shot's start, each as long as its voice (an unvoiced line by its words at 2.6 a second), six frames of breath between, at the scene's rate.
`clay_places` is the same rule, counted from the shot's first frame. A line moved on Post's lanes is not seen here — the node says so.

The node finds its shot through its graph: the shot version whose Post (or draft) graph it is."""
from __future__ import annotations

import hashlib
import json
import math
from pathlib import Path
from typing import Any, Callable

LINE_GAP_FRAMES = 6                          # tracks.ts: the breath between two lines
WORDS_PER_SECOND = 2.6                       # tracks.ts: an unvoiced line's pace


def _round(x: float) -> int:
    return int(math.floor(x + 0.5))          # JavaScript's Math.round (Python's round() rounds a half to even)


def clay_places(lines: list[Any], secs: dict[str, float | None], fps: int) -> list[dict[str, Any]]:
    """Each spoken line's place from the shot's start (seconds): `index`, `t_in`, `seconds` (its voice's length, or the words' estimate),
    `speaker`, `text`, `audio_asset_id`, `voiced`. A line without words takes no place (as Clay's lane)."""
    out: list[dict[str, Any]] = []
    at = 0
    for index, ln in enumerate(lines):
        text = (ln.text or "").strip()
        if not text:
            continue
        voiced = secs.get(ln.audio_asset_id) if ln.audio_asset_id else None
        seconds = float(voiced) if voiced else max(0.8, len(text.split()) / WORDS_PER_SECOND)
        n = max(1, _round(seconds * fps))
        out.append({"index": index, "t_in": at / fps, "seconds": seconds, "speaker": ln.speaker, "text": text, "audio_asset_id": ln.audio_asset_id,
                    "voiced": bool(voiced)})
        at += n + LINE_GAP_FRAMES
    return out


def shot_of_graph(ws: Any, gid: str) -> tuple[Any, Any] | None:
    """The shot and its version whose Post (or draft) graph `gid` is; None for a graph of no shot."""
    from .story import StoryStore
    for s in StoryStore(ws).shots():
        for v in s.versions:
            if gid in (v.post_graph_id, v.draft_graph_id):
                return s, v
    return None


def _scene(ws: Any, gid: str) -> tuple[Any, Any, Any, int]:
    from .stages import StageStore
    from .story import StoryStore
    found = shot_of_graph(ws, gid)
    if found is None:
        raise ValueError("Lip-sync over frames speaks a shot's lines: this graph is no shot's")
    shot, v = found
    node = StoryStore(ws).flow_node(shot.owner_node) if shot.owner_node else None
    st = StageStore(ws).get(v.stage_id) if v.stage_id else None
    fps = max(1, int((st.size if st else {}).get("fps", 24)))
    return shot, v, node, fps


def salt(ws: Any, gid: str | None) -> str:
    """What the node's fingerprint must see: the shot's lines (their order, words, speakers, voices) and the scene's rate — a line voiced
    again, added, removed or moved in the Flow makes the node stale. A voice's length is its asset's: a new voice is a new asset."""
    if not gid:
        return "lines:none"
    try:
        _, _, node, fps = _scene(ws, gid)
    except (ValueError, OSError):
        return "lines:none"
    rows = [[ln.speaker, (ln.text or "").strip(), ln.audio_asset_id] for ln in (node.lines if node else [])]
    return "lines:" + hashlib.sha256(json.dumps([fps, rows]).encode("utf-8")).hexdigest()[:16]


def speaker_lines(ws: Any, gid: str, speaker: str | None, seconds_of: Callable[[str], float | None], path_of: Callable[[str], Path]) -> tuple[str, list[dict[str, Any]], list[str]]:
    """The speaker's voiced lines at Clay's places as `LayerPass.lines` (project-relative paths). `speaker`: a profile id or a character's
    name (blank: the only speaker with a voiced line). Returns the speaker's id, the lines, and what was left out (a line not voiced yet)."""
    from .story import StoryStore
    _, _, node, fps = _scene(ws, gid)
    lines = list(node.lines) if node else []
    secs = {ln.audio_asset_id: seconds_of(ln.audio_asset_id) for ln in lines if ln.audio_asset_id}
    places = clay_places(lines, secs, fps)
    if not places:
        raise ValueError("the shot has no line — write and voice one in Clay's Lines lane first")
    who = sorted({p_["speaker"] for p_ in places if p_["speaker"] and p_["voiced"]})
    if speaker:
        want = speaker.strip()
        if want not in who:
            names = {p.id: p.name for p in StoryStore(ws).profiles()}
            match = [pid for pid in who if names.get(pid, "").casefold() == want.casefold()]
            if not match:
                said = ", ".join(names.get(pid, pid) for pid in who) or "nobody"
                raise ValueError(f"{want!r} has no voiced line in this shot (voiced: {said})")
            want = match[0]
    else:
        if len(who) != 1:
            raise ValueError(f"say whose lines move the mouth: {len(who)} speakers have voiced lines" if who else "no line of this shot is voiced yet — voice it in Clay first")
        want = who[0]
    root = Path(ws.path).resolve()
    out, left = [], []
    for p_ in places:
        if p_["speaker"] != want:
            continue
        if not p_["voiced"]:
            left.append(p_["text"])
            continue
        src = Path(path_of(p_["audio_asset_id"])).resolve()
        out.append({"path": src.relative_to(root).as_posix(), "t_in": round(p_["t_in"], 4), "t_out": round(p_["t_in"] + p_["seconds"], 4), "start": 0.0,
                    "text": p_["text"], "asset_id": p_["audio_asset_id"]})
    if not out:
        raise ValueError("that character's lines in this shot are not voiced yet — voice them in Clay first")
    return want, out, left
