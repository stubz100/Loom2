"""RS8 (D197 G1, Q22): list what the retirement of the preset sets and stand-ins changes in a project — the scenes and the stage templates
that hold one, and the blocks each gets — without writing anything. The change itself happens on read (stage schema 5,
orchestrator/loom2/retired_presets.py) and is stored at the scene's next save.

    orchestrator/.venv/Scripts/python.exe scripts/rs8_sweep.py [PROJECT ...]

With no project, the app's recent projects (.loom2_state/app.json) that still exist.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "orchestrator"))
from loom2.retired_presets import retire  # noqa: E402


def projects(argv: list[str]) -> list[Path]:
    if argv:
        return [Path(a) for a in argv]
    app = ROOT / ".loom2_state" / "app.json"
    recents = json.loads(app.read_text(encoding="utf-8")).get("recents", []) if app.is_file() else []
    return [Path(p) for p in recents if Path(p, "stages").is_dir()]


def sweep(project: Path) -> list[str]:
    lines: list[str] = []
    for f in sorted((project / "stages").glob("stg_*.json")):
        try:
            raw = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError) as e:
            lines.append(f"  {f.name}: unreadable ({e})")
            continue
        _o, _k, notes = retire(list(raw.get("objects") or []), raw.get("keyframes"))
        if notes:
            lines.append(f"  scene {raw.get('name') or f.stem} ({f.stem}):")
            lines += [f"    {n}" for n in notes]
    tf = project / "stages" / "templates.json"
    if tf.is_file():
        for t in json.loads(tf.read_text(encoding="utf-8")).get("templates", []):
            notes = retire(list(t.get("objects") or []))[2]
            if notes:
                lines.append(f"  template {t.get('name')}:")
                lines += [f"    {n}" for n in notes]
    return lines


def main(argv: list[str]) -> int:
    found = projects(argv)
    if not found:
        print("no project to sweep (none given, no recent project on disk)")
        return 0
    for p in found:
        lines = sweep(p)
        print(f"{p}: {'nothing holds a retired set or stand-in' if not lines else f'{sum(1 for x in lines if not x.startswith(chr(32) * 4))} to change'}")
        for x in lines:
            print(x)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
