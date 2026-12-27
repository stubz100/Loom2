"""The same tests in parts that run side by side, beside the commands in CLAUDE.md (which stay as they are).

    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py server            every offline test, whole files shared out over processes
    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py everyday          the offline tests that take under a second (says what it left out)
    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py browser           every browser scenario, in groups (needs `npm run build:e2e`, 1420 free)

    -n N        how many parts            --record    write the measured times back to scripts/test_times.json

Nothing is dropped quietly: each run counts the tests first and fails when the parts did not run exactly that many, each once.
A browser group is a run of neighbouring scenarios in the file's order, with an orchestrator, fake engine and project of its own; the groups
share one preview server. They draw on the processor (SwiftShader), never on the graphics card, so side by side keeps D97 (rule 10);
`npm run test:e2e` remains the run on the card.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
FRONTEND = REPO / "frontend"
TIMES = REPO / "scripts" / "test_times.json"
SLOW = 1.0                                              # s: `everyday` leaves out what takes longer
UNKNOWN = {"server": 0.3, "browser": 4.0}               # s: a test without a measured time


def load_times() -> dict[str, dict[str, float]]:
    return json.loads(TIMES.read_text(encoding="utf-8")) if TIMES.exists() else {"server": {}, "browser": {}}


def record(kind: str, seen: dict[str, float]) -> None:
    t = load_times()
    t[kind] = {k: round(v, 2) for k, v in sorted(seen.items())}
    TIMES.write_text(json.dumps(t, indent=0, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"recorded {len(seen)} times in {TIMES.relative_to(REPO)}")


def verdict(kind: str, want: list[str], got: list[str], failed: list[str], codes: list[int], t0: float) -> int:
    w, g = Counter(want), Counter(got)
    missing, extra = list((w - g).elements()), list((g - w).elements())
    for f in failed:
        print(f"FAILED  {f}")
    for m in missing[:20]:
        print(f"DID NOT RUN  {m}")
    for m in extra[:20]:
        print(f"RAN TWICE OR UNKNOWN  {m}")
    ok = not failed and not missing and not extra and not any(codes)
    print(f"{'ok' if ok else 'NOT OK'} · {kind}: {len(got) - len(failed)} passed or skipped, {len(failed)} failed of {len(want)} · part exit codes {codes} · {time.time() - t0:.0f} s")
    return 0 if ok else 1


def server(n: int, everyday: bool, rec: bool) -> int:
    t0, py = time.time(), [sys.executable, "-m", "pytest", "-p", "no:cacheprovider"]
    env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONPATH": os.pathsep.join([str(REPO / "scripts"), os.environ.get("PYTHONPATH", "")])}
    env.pop("LOOM2_TESTS_SKIP", None)
    c = subprocess.run([*py, "orchestrator", "--collect-only", "-q"], cwd=REPO, env=env, capture_output=True, text=True, encoding="utf-8")
    ids = [x.strip() for x in c.stdout.splitlines() if "::" in x and not x.startswith(("ERROR", "FAILED"))]
    if c.returncode or not ids:
        print(c.stdout[-3000:], c.stderr[-2000:])
        return 1
    times = load_times()["server"]
    skip = [i for i in ids if everyday and times.get(i, 0) > SLOW]
    want = [i for i in ids if i not in set(skip)]
    files: dict[str, float] = {}
    for i in want:
        files[i.split("::")[0]] = files.get(i.split("::")[0], 0) + times.get(i, UNKNOWN["server"]) + 0.02
    parts: list[tuple[float, list[str]]] = [(0.0, []) for _ in range(min(n, len(files)))]
    for f, s in sorted(files.items(), key=lambda x: -x[1]):                    # the longest file first, to the emptiest part
        k = min(range(len(parts)), key=lambda j: parts[j][0])
        parts[k] = (parts[k][0] + s, [*parts[k][1], f])
    root = Path(tempfile.mkdtemp(prefix="loom2-tests-"))
    (root / "skip.txt").write_text("\n".join(skip), encoding="utf-8")
    if skip:
        env["LOOM2_TESTS_SKIP"] = str(root / "skip.txt")
    procs = []
    base = "orchestrator/" if not ids[0].startswith("orchestrator/") else ""        # node ids are relative to pytest's rootdir
    for k, (_, fs) in enumerate(parts):
        log = (root / f"{k}.log").open("w", encoding="utf-8")
        procs.append(subprocess.Popen([*py, "-p", "tests_plugin", "-q", "--timeout", "180", "--basetemp", str(root / f"t{k}"), "--junitxml", str(root / f"{k}.xml"),
                                       "-o", "junit_family=xunit1", *[base + f for f in fs]], cwd=REPO, env=env, stdout=log, stderr=subprocess.STDOUT))
    codes = [p.wait() for p in procs]
    got, failed, seen = [], [], {}
    for k in range(len(parts)):
        if not (root / f"{k}.xml").exists():
            continue
        for case in ET.parse(root / f"{k}.xml").iter("testcase"):
            f = (case.get("file") or "").replace("\\", "/")
            cls = (case.get("classname") or "").split(Path(f).stem, 1)[-1].strip(".")
            i = "::".join([f, *([c for c in cls.split(".") if c]), case.get("name") or ""])
            got.append(i)
            seen[i] = float(case.get("time") or 0)
            if case.find("failure") is not None or case.find("error") is not None:
                failed.append(f"{i}   ({root / f'{k}.log'})")
    if skip:
        print(f"everyday: left out {len(skip)} tests over {SLOW:.0f} s ({sum(times[i] for i in skip):.0f} s of test time) — `server` runs them")
    rc = verdict("everyday" if everyday else "server", want, got, failed, codes, t0)
    if rec and rc == 0 and not everyday:
        record("server", seen)
    if rc == 0:
        shutil.rmtree(root, ignore_errors=True)
    else:
        print(f"logs: {root}")
    return rc


def browser(n: int, rec: bool) -> int:
    t0, cli = time.time(), ["node", str(FRONTEND / "node_modules/@playwright/test/cli.js"), "test", "--config", "playwright.groups.config.ts"]
    c = subprocess.run([*cli, "--list", "--reporter=json"], cwd=FRONTEND, capture_output=True, text=True, encoding="utf-8")
    try:
        specs = [(s["title"], s["line"]) for s in json.loads(c.stdout[c.stdout.index("{"):])["suites"][0]["specs"]]
    except (ValueError, KeyError, IndexError):
        print(c.stdout[-2000:], c.stderr[-2000:])
        return 1
    times = load_times()["browser"]
    cost = [times.get(t, UNKNOWN["browser"]) for t, _ in specs]
    groups: list[list[tuple[str, int]]] = [[] for _ in range(n)]
    run = 0.0
    for s, w in zip(specs, cost):                                              # neighbours stay together, in the file's order
        groups[min(n - 1, int((run + w / 2) / (sum(cost) / n)))].append(s)
        run += w
    groups = [g for g in groups if g]
    out = FRONTEND / "node_modules" / ".e2e" / "groups"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir(parents=True)
    preview = subprocess.Popen(["node", str(FRONTEND / "node_modules/vite/bin/vite.js"), "preview", "--outDir", "dist-e2e", "--host", "127.0.0.1", "--port", "1420", "--strictPort"],
                               cwd=FRONTEND, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        for _ in range(100):
            if preview.poll() is not None:
                print("the preview server did not start: is port 1420 in use?")
                return 1
            try:
                urllib.request.urlopen("http://127.0.0.1:1420/", timeout=1).close()
                break
            except OSError:
                time.sleep(0.2)
        procs = []
        for k, g in enumerate(groups):
            env = {**os.environ, "LOOM2_E2E_GROUP": str(k), "PLAYWRIGHT_JSON_OUTPUT_NAME": str(out / f"{k}.json")}
            log = (out / f"{k}.log").open("w", encoding="utf-8")
            procs.append(subprocess.Popen([*cli, "--reporter=list,json", *[f"smoke.spec.ts:{line}" for _, line in g]], cwd=FRONTEND, env=env, stdout=log, stderr=subprocess.STDOUT))
        codes = [p.wait() for p in procs]
    finally:
        preview.terminate()
    got, failed, seen, ends = [], [], {}, []
    for k in range(len(groups)):
        if not (out / f"{k}.json").exists():
            continue
        r = json.loads((out / f"{k}.json").read_text(encoding="utf-8"))
        ends.append(round(r["stats"]["duration"] / 1000))
        for s in (r["suites"][0]["specs"] if r["suites"] else []):
            res = s["tests"][0]["results"]
            if not res:
                continue
            got.append(s["title"])
            seen[s["title"]] = res[-1]["duration"] / 1000
            if not s["ok"]:
                failed.append(f"group {k} · line {s['line']} · {s['title'][:140]}")
    print(f"groups of {[len(g) for g in groups]} took {ends} s · logs, traces: {out.relative_to(REPO)}")
    rc = verdict("browser", [t for t, _ in specs], got, failed, codes, t0)
    if rec and rc == 0:
        record("browser", seen)
    return rc


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["server", "everyday", "browser"])
    ap.add_argument("-n", type=int, default=0)
    ap.add_argument("--record", action="store_true")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")                                                      # type: ignore[union-attr]
    if a.what == "browser":
        return browser(a.n or 2, a.record)
    return server(a.n or 8, a.what == "everyday", a.record)


if __name__ == "__main__":
    raise SystemExit(main())
