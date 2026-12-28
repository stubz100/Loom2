"""The same tests in parts that run side by side, beside the commands in CLAUDE.md (which stay as they are).

    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py server            every offline test, whole files shared out over processes
    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py everyday          the offline tests that take under a second (says what it left out)
    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py browser           every browser scenario, in groups (needs `npm run build:e2e`, 1420 free)

    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py unit              Vitest; an unhandled error fails it, in words
    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py all               server, unit and browser, one after the other
    orchestrator/.venv/Scripts/python.exe scripts/tests_fast.py failures          every failure kept, the newest last

    -n N        how many parts            --record    write the measured times back to scripts/test_times.json
    --shuffle N…  browser: the scenarios dealt at random into the groups, once per number (the same number deals alike) — one that needs another's
                leftovers fails; before a release
    --test TEXT --cause TEXT   failures: note why the kept failures of the tests whose name holds TEXT failed

Nothing is dropped quietly: each run counts the tests first and fails when the parts did not run exactly that many, each once.
Nothing is tried again (D280): a failed test stays failed. Its log, trace and the load at the time are kept in .tests/failures (never in git), and
the run says whether the same test failed before, and why if that is known. After a hang the rest of the part still runs, and the run fails.
A browser group is a run of neighbouring scenarios in the file's order, with an orchestrator, fake engine and project of its own; the groups
share one preview server. They draw on the processor (SwiftShader), never on the graphics card, so side by side keeps D97 (rule 10);
`npm run test:e2e` remains the run on the card.
"""
from __future__ import annotations

import argparse
import ctypes
import json
import os
import random
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
FRONTEND = REPO / "frontend"
TIMES = REPO / "scripts" / "test_times.json"
SLOW = 1.0                                              # s: `everyday` leaves out what takes longer
UNKNOWN = {"server": 0.3, "browser": 4.0}               # s: a test without a measured time
KEPT = REPO / ".tests" / "failures"                     # D280 (F5): the evidence; list.jsonl beside the folders
HANGS = 3                                               # a part that hangs more often than this is given up


def cpu_times() -> tuple[int, int]:
    """(idle, all) processor time so far; Windows only — elsewhere the load is not said."""
    if os.name != "nt":
        return 0, 0
    a, b, c = ctypes.c_ulonglong(), ctypes.c_ulonglong(), ctypes.c_ulonglong()
    ctypes.windll.kernel32.GetSystemTimes(ctypes.byref(a), ctypes.byref(b), ctypes.byref(c))
    return a.value, b.value + c.value                    # the kernel time holds the idle time


def load_since(was: tuple[int, int]) -> int | None:
    idle, total = cpu_times()
    return round(100 * (1 - (idle - was[0]) / (total - was[1]))) if total > was[1] else None


def kept() -> list[dict]:
    f = KEPT / "list.jsonl"
    return [json.loads(x) for x in f.read_text(encoding="utf-8").splitlines() if x.strip()] if f.exists() else []


def keep(kind: str, failures: list[tuple[str, str, list[Path]]], load: int | None) -> None:
    """Each failure's files copied where they stay, one line for each in list.jsonl, and what is known of it said."""
    if not failures:
        return
    before, stamp = kept(), time.strftime("%Y-%m-%d_%H%M%S")
    head = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=REPO, capture_output=True, text=True).stdout.strip()
    KEPT.mkdir(parents=True, exist_ok=True)
    with (KEPT / "list.jsonl").open("a", encoding="utf-8", newline="\n") as f:
        for n, (test, why, files) in enumerate(failures):
            d = KEPT / f"{stamp}-{kind}-{n}"
            d.mkdir()
            for src in files:
                if src.is_dir():
                    shutil.copytree(src, d / src.name, dirs_exist_ok=True)
                elif src.exists():
                    shutil.copy2(src, d / src.name)
            why = re.sub(r"\x1b\[[0-9;]*m", "", why).strip()
            f.write(json.dumps({"when": stamp, "suite": kind, "test": test, "why": why[:600], "load": load, "commit": head, "kept": d.name}, ensure_ascii=False) + "\n")
            old = [x for x in before if x["test"] == test]
            cause = next((x["cause"] for x in reversed(old) if x.get("cause")), None)
            print(f"FAILED  {test}\n        {' '.join(why.split())[:220]}\n        " + (f"seen {len(old)} time(s) before, last {old[-1]['when'][:10]}; cause: {cause or 'not known yet'}" if old else "not seen before")
                  + f" · kept in .tests/failures/{d.name}")


def failures(test: str | None, cause: str | None) -> int:
    rows = kept()
    if test and cause:
        hit = [x for x in rows if test in x["test"]]
        hit = [x for x in hit if not x.get("cause")] or hit      # an older failure of the same test keeps its own cause
        for x in hit:
            x["cause"] = cause
        (KEPT / "list.jsonl").write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in rows), encoding="utf-8", newline="\n")
        print(f"noted on {len(hit)} failure(s)")
        return 0 if hit else 1
    for x in rows:
        if not test or test in x["test"]:
            print(f"{x['when'][:15]}  {x['suite']}  {x['test'][:110]}\n    {' '.join(x['why'].split())[:180]}\n    cause: {x.get('cause') or 'NOT KNOWN'} · load {x['load']} % · {x['commit']} · {x['kept']}")
    print(f"{len(rows)} kept, {sum(not x.get('cause') for x in rows)} without a cause")
    return 0


def load_times() -> dict[str, dict[str, float]]:
    return json.loads(TIMES.read_text(encoding="utf-8")) if TIMES.exists() else {"server": {}, "browser": {}}


def record(kind: str, seen: dict[str, float]) -> None:
    t = load_times()
    t[kind] = {k: round(v, 2) for k, v in sorted(seen.items())}
    TIMES.write_text(json.dumps(t, indent=0, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print(f"recorded {len(seen)} times in {TIMES.relative_to(REPO)}")


def verdict(kind: str, want: list[str], got: list[str], failed: list, codes: list[int], t0: float) -> int:
    w, g = Counter(want), Counter(got)
    missing, extra = list((w - g).elements()), list((g - w).elements())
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
    base = "orchestrator/" if not ids[0].startswith("orchestrator/") else ""        # node ids are relative to pytest's rootdir

    def part(k: int) -> tuple[list[dict], list[str], int]:
        """One part's files in a process; after a hang (the process is gone, its last test never ended) the tests left in a fresh one."""
        done, hung, code = [], [], 0
        for turn in range(1 + HANGS):
            prog, skips = root / f"{k}.{turn}.progress", root / f"{k}.{turn}.skip"
            skips.write_text("\n".join([*skip, *[d["test"] for d in done], *hung]), encoding="utf-8")
            with (root / f"{k}.{turn}.log").open("w", encoding="utf-8") as log:
                code = subprocess.run([*py, "-p", "tests_plugin", "-q", "--timeout", "180", "--basetemp", str(root / f"t{k}.{turn}"), *[base + f for f in parts[k][1]]],
                                      cwd=REPO, env={**env, "LOOM2_TESTS_SKIP": str(skips), "LOOM2_TESTS_PROGRESS": str(prog)}, stdout=log, stderr=subprocess.STDOUT).returncode
            rows = [json.loads(x) for x in prog.read_text(encoding="utf-8").splitlines()] if prog.exists() else []
            ended = [x for x in rows if "test" in x]
            done += [{**x, "at": f"{k}.{turn}"} for x in ended]
            open_ = [x["start"] for x in rows if "start" in x and x["start"] not in {e["test"] for e in ended}]
            if not open_:
                break
            hung.append(open_[-1])
            done.append({"test": open_[-1], "s": 180.0, "failed": "the test hung, or its process ended under it: what it was waiting for is in the .stuck.txt", "at": f"{k}.{turn}"})
        return done, hung, 0 if hung and code in (0, 1, 5) and all(not d["failed"] or d["test"] in hung for d in done) else code

    was = cpu_times()
    with ThreadPoolExecutor(len(parts)) as pool:
        out = list(pool.map(part, range(len(parts))))
    codes, got, failed, seen = [c for _, _, c in out], [], [], {}
    for done, _, _ in out:
        for d in done:
            got.append(d["test"])
            seen[d["test"]] = d["s"]
            if d["failed"]:
                failed.append((d["test"], d["failed"], [root / f"{d['at']}{x}" for x in (".log", ".progress.stuck.txt")]))
    keep("server", failed, load_since(was))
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


def browser(n: int, rec: bool, seed: int | None = None) -> int:
    t0, was, cli = time.time(), cpu_times(), ["node", str(FRONTEND / "node_modules/@playwright/test/cli.js"), "test", "--config", "playwright.groups.config.ts"]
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
    if seed is not None:                                                        # D280 (F7): other neighbours; each group still in the file's order
        rnd, dealt, sums, groups = random.Random(seed), list(zip(specs, cost)), [0.0] * n, [[] for _ in range(n)]
        rnd.shuffle(dealt)
        for s, w in dealt:
            k = sums.index(min(sums))
            groups[k].append(s)
            sums[k] += w
        groups = [sorted(g, key=lambda x: x[1]) for g in groups]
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
                files = {Path(a["path"]).parent for a in res[-1].get("attachments", []) if a.get("path")}
                failed.append((s["title"], f"line {s['line']} in group {k}{'' if seed is None else f' of deal {seed}'}: " + " ".join(e.get("message", "") for e in res[-1].get("errors", []))[:500],
                               [*files, out / f"{k}.log", out / f"{k}-logs"]))
    print(f"groups of {[len(g) for g in groups]} took {ends} s · logs, traces: {out.relative_to(REPO)}")
    keep("browser", failed, load_since(was))
    rc = verdict("browser" if seed is None else f"browser, deal {seed}", [t for t, _ in specs], got, failed, codes, t0)
    if rec and rc == 0:
        record("browser", seen)
    return rc


def unit() -> int:
    """Vitest as it is, and its verdict in words: `0 failed` beside an unhandled error is a failed run (2026-12-27: read as a clean one)."""
    t0, was, root = time.time(), cpu_times(), Path(tempfile.mkdtemp(prefix="loom2-unit-"))
    log = root / "vitest.log"
    with log.open("w", encoding="utf-8") as f:
        code = subprocess.run(["node", str(FRONTEND / "node_modules/vitest/vitest.mjs"), "run", "--reporter=default", "--reporter=json", f"--outputFile.json={root / 'r.json'}"],
                              cwd=FRONTEND, env={**os.environ, "NO_COLOR": "1"}, stdout=f, stderr=subprocess.STDOUT).returncode
    text = log.read_text(encoding="utf-8", errors="replace")
    r = json.loads((root / "r.json").read_text(encoding="utf-8")) if (root / "r.json").exists() else {"testResults": [], "numPassedTests": 0, "numTotalTests": 0}
    failed = [(f"{Path(t['name']).relative_to(FRONTEND).as_posix()} > {a['fullName']}", " ".join(a.get("failureMessages") or []), [log]) for t in r["testResults"] for a in t["assertionResults"] if a["status"] == "failed"]
    failed += [(Path(t["name"]).relative_to(FRONTEND).as_posix(), t.get("message") or "the file could not be run", [log]) for t in r["testResults"] if t["status"] == "failed" and not any(a["status"] == "failed" for a in t["assertionResults"])]
    for m in re.finditer(r"Unhandled (?:Rejection|Error) ⎯+\s*(.+?)\n(?:.*?originated in \"([^\"]+)\")?", text, re.S):
        failed.append((f"{m[2] or 'Vitest'} > an unhandled error", m[1], [log]))
    if code and not failed:
        failed.append(("Vitest", f"ended with code {code}", [log]))
    keep("unit", failed, load_since(was))
    print(f"{'NOT OK' if failed or code else 'ok'} · unit: {r['numPassedTests']} passed, {len(failed)} failure(s), {r['numTotalTests'] - r['numPassedTests']} failed or skipped of {r['numTotalTests']} · exit code {code} · {time.time() - t0:.0f} s")
    shutil.rmtree(root, ignore_errors=True)
    return 1 if failed or code else 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("what", choices=["server", "everyday", "unit", "browser", "all", "failures"])
    ap.add_argument("-n", type=int, default=0)
    ap.add_argument("--record", action="store_true")
    ap.add_argument("--shuffle", type=int, nargs="+", default=[])
    ap.add_argument("--test")
    ap.add_argument("--cause")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")                                                      # type: ignore[union-attr]
    if a.what == "failures":
        return failures(a.test, a.cause)
    if a.what == "unit":
        return unit()
    if a.what == "browser":                                                              # four groups: what CLAUDE.md and the journal measured
        return max(browser(a.n or 4, False, k) for k in a.shuffle) if a.shuffle else browser(a.n or 4, a.record)
    if a.what == "all":
        return max([server(8, False, a.record), unit(), browser(4, a.record)])           # one after the other: side by side they time each other out
    return server(a.n or 8, a.what == "everyday", a.record)


if __name__ == "__main__":
    raise SystemExit(main())
