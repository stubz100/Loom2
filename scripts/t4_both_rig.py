"""T4 (.docs/proto05/06-how-to-build-it.md §3): do the picture editor and the clay's 3D view work in one window?

A visible Edge window (WebGPU is not presented in a headless one) on the dev server: the new version with a 1920 × 1080 picture of ten layers open, and
the clay of the trial's keyframe 1 (two people with their shells and textures) in the right half of its place. On a scratch copy; the engine never starts.
The graphics card draws, so nothing else may run on it (rule 10).

Passes when (fixed 2026-12-28, before the first run):
  * the clay turned for 5 s beside the open picture: 30 pictures a second or more, and 95 of 100 frames within 33.3 ms — each frame waited for on the card,
    the browser free of the display's rate (the author's 4K display shows 29 or 60 a second, which would hide the answer);
  * the brush with the clay there: from the mouse's move to the picture on the card, middle and 95 of 100, at most 10 % or 1 ms (the larger) over the same
    window without the clay — three strokes each, in turns, the middle one counts;
  * no error in the page, and both still drawn after the clay was put away and brought back five times.
Also written down, not judged: the editor alone at full width, the brush while the clay turns, the display's own rate, the card's memory.

    cd frontend; npx vite --host 127.0.0.1 --port 1420 --strictPort        (another window)
    orchestrator/.venv/Scripts/python.exe scripts/t4_both_rig.py --project <scratch copy> --stage <id> --camera <id> --picture <file>
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "scripts")]
import edit_headed_check as h  # noqa: E402

OUT = ROOT / "engine/spikes/out/t4"
W, H = 1920, 1080
M = "window.__t4"


class Page(h.CDP):
    def eval(self, expr: str, timeout: float = 120.0):
        """The helper's, but an error in the page stops the run with its text instead of coming back as an empty value."""
        r = self.call("Runtime.evaluate", timeout=timeout, expression=expr, returnByValue=True, awaitPromise=True)
        if x := r.get("exceptionDetails"):
            raise RuntimeError(f"{expr[:90]} → {(x.get('exception') or {}).get('description') or x.get('text')}"[:600])
        return r.get("result", {}).get("value")


def document(picture: Path, tmp: Path) -> tuple[str, str]:
    """The picture at 1920 × 1080, six layers over it with blends, a masked one, an adjustment and an empty one to paint on: ten."""
    big = tmp / "t4_picture.png"
    Image.open(picture).convert("RGB").resize((W, H), Image.Resampling.LANCZOS).save(big)
    aid = h.api("POST", "/assets/import", {"paths": [str(big)]})["items"][0]["id"]
    d = h.api("POST", "/documents", {"from_asset": aid, "name": "T4 ten layers"}); did = d["id"]
    blends = ["multiply", "screen", "overlay", "soft-light", "normal", "color-dodge", "normal", "normal"]
    for i, b in enumerate(blends):
        d["layers"].append({"id": f"lyr_t4{i}", "kind": "raster", "name": "paint here" if i == 7 else f"T4 {b} {i}", "x": 0, "y": 0, "w": W, "h": H, "visible": True, "locked": False,
                            "opacity": 1.0 if i == 7 else 0.5, "fill": 1.0, "blend": b, "clip": False, "mask": None, "passthrough": True, "children": None, "type": None, "params": None})
    d["layers"].append({"id": "adj_t4", "kind": "adjustment", "name": "T4 levels", "x": 0, "y": 0, "w": W, "h": H, "visible": True, "locked": False, "opacity": 1.0, "fill": 1.0, "blend": "normal",
                        "clip": False, "mask": None, "passthrough": True, "children": None, "type": "brightness_contrast", "params": {"brightness": 5, "contrast": 10}})
    photo, *added = d["layers"]; d["layers"] = added[::-1][1:2] + added[::-1][:1] + added[::-1][2:] + [photo]          # the first is the top one: the empty layer, the adjustment, the seven, the picture
    h.api("PUT", f"/documents/{did}", d)
    rng = np.random.default_rng(4); yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    for i in range(8):
        px = np.zeros((H, W, 4), np.uint8)
        if i < 7:
            cx, cy, r = rng.uniform(.2, .8) * W, rng.uniform(.2, .8) * H, rng.uniform(300, 700)
            px[..., :3] = (rng.integers(40, 255, 3) * (0.7 + 0.3 * rng.random((H, W, 1)))).astype(np.uint8)
            px[..., 3] = (np.clip(1.4 - np.hypot(xx - cx, yy - cy) / r, 0, 1) * 255).astype(np.uint8)
        q = urllib.request.Request(f"http://127.0.0.1:{h.PORT}/documents/{did}/layers/lyr_t4{i}/pixels?w={W}&h={H}", data=px.tobytes(), method="PUT",
                                   headers={"X-Loom-Token": h.TOKEN, "Content-Type": "application/octet-stream"})
        urllib.request.urlopen(q, timeout=120).read()
    h.api("POST", f"/documents/{did}/save")
    return aid, did


def edge(tmp: Path, name: str, url: str, free: bool):
    flags = ["--disable-gpu-vsync", "--disable-frame-rate-limit"] if free else []
    p = subprocess.Popen([h.EDGE, f"--remote-debugging-port={h.DBG}", f"--user-data-dir={tmp / name}", "--no-first-run", "--no-default-browser-check", "--start-maximized",
                          "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows",
                          "--disable-features=CalculateNativeWinOcclusion", *flags, "--new-window", url], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    t0 = time.time()
    while time.time() - t0 < 40:
        try:
            for t in json.load(urllib.request.urlopen(f"http://127.0.0.1:{h.DBG}/json", timeout=3)):
                if t.get("type") == "page" and f"127.0.0.1:{h.DEV}" in t.get("url", ""):
                    c = Page(t["webSocketDebuggerUrl"])
                    for m in ("Page", "Runtime", "Log"):
                        c.call(f"{m}.enable")
                    return p, c
        except Exception:
            pass
        time.sleep(0.5)
    raise SystemExit("no page in Edge")


def main() -> int:
    ap = argparse.ArgumentParser(); [ap.add_argument(f"--{x}", required=True) for x in ("project", "stage", "camera", "picture")]
    a = ap.parse_args(); OUT.mkdir(parents=True, exist_ok=True)
    tmp = Path(tempfile.mkdtemp(prefix="loom2-t4-")); fails: list[str] = []; got: dict = {}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            fails.append(text)

    orch = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(h.PORT), "--state", str(tmp / "state"), "--project", a.project], cwd=str(ROOT / "orchestrator"),
                            env={**os.environ, "LOOM2_TOKEN": h.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=open(OUT / "server.log", "w"), stderr=subprocess.STDOUT)
    p = c = None
    try:
        for _ in range(200):
            try:
                h.api("GET", "/health"); break
            except Exception:
                time.sleep(0.3)
        aid, did = document(Path(a.picture), tmp)
        url = f"http://127.0.0.1:{h.DEV}/?token={h.TOKEN}&port={h.PORT}&next=1"
        for free in (True, False):
            key = "free" if free else "display"; row = got[key] = {}
            p, c = edge(tmp, f"edge-{key}", url, free)
            c.wait_for("document.readyState === 'complete' && !!document.querySelector('.st-room')", timeout=90, settle=4.0)
            c.call("Page.reload"); c.wait_for("document.readyState === 'complete' && !!document.querySelector('.st-room')", timeout=90, settle=2.0)
            c.eval(f"import('/src/studio/actions.ts').then((m) => m.openPicture('{aid}')).then(() => 1)")
            c.wait_for("!!(window.__loom2App && window.__loom2Editor.getState().doc)", timeout=60, settle=1.0)
            c.eval(f"import('/src/spikes/t4Both.tsx').then((m) => {{ {M} = m; return 1 }})")
            ok = c.wait_for(f"window.__loom2Editor.getState().doc?.id === '{did}' && window.__loom2Editor.getState().doc.layers.length === 10 && !window.__loom2Editor.getState().loading", timeout=90, settle=2.0)
            check(ok, f"{key}: the picture with ten layers is open ({c.eval(f'JSON.stringify({M}.things())')})")
            c.eval("(() => { const s = window.__loom2Editor.getState(); s.setActive?.('lyr_t47'); s.setTool('brush'); s.setBrush({ size: 40, hardness: 0.6, opacity: 1, flow: 1 }); return 1 })()")
            j = lambda e, t=200.0: json.loads(c.eval(f"{M}.{e}.then((x) => JSON.stringify(x))", timeout=t))  # noqa: E731, B023
            row["active"] = c.eval("window.__loom2Editor.getState().activeId")
            row["idle_hz"] = j("idle()")
            j("stroke(20)")                                                                         # warm
            row["full_width"] = [j("stroke()") for _ in range(3)]
            row["mb_editor"] = h.gpu_dedicated_mb(p.pid)
            row["without"], row["with"] = [], []
            for i in range(3):                                                                      # in turns: without, with, without, with …
                c.eval(f"{M}.without(); {M}.half(true); 1"); time.sleep(1.5); row["without"].append(j("stroke()"))
                c.eval(f"{M}.withClay('{a.stage}', '{a.camera}').then(() => 1)")
                c.wait_for("document.querySelector('canvas.stage-canvas') && (window.__t4.things().drawn.length > 0)", timeout=60, settle=8.0 if i == 0 else 4.0)
                see = json.loads(c.eval(f"JSON.stringify({M}.things().seen)"))
                if not (see["editor"] and see["clay"] and see["editor"]["top"] and see["clay"]["top"] and see["editor"]["to"] <= 0.52 and see["clay"]["from"] >= 0.48):
                    c.shot(OUT / "not_side_by_side.png"); raise SystemExit(f"the two are not side by side, nothing measured: {see}")
                row["with"].append(j("stroke()"))
            row["things"] = json.loads(c.eval(f"JSON.stringify({M}.things())"))
            row["mb_both"] = h.gpu_dedicated_mb(p.pid)
            c.shot(OUT / f"{key}.png")
            row["turn"] = [j("turn()") for _ in range(3)]
            row["brush_while_turning"] = j("stroke(60, true)")
            c.shot(OUT / f"{key}_turned.png")
            if free:
                for _ in range(5):
                    c.eval(f"{M}.without(); 1"); time.sleep(0.8); c.eval(f"{M}.withClay('{a.stage}', '{a.camera}').then(() => 1)"); time.sleep(2.5)
                row["after_five"] = json.loads(c.eval(f"JSON.stringify({M}.things())")); row["turn_after"] = j("turn(2000)")
                c.shot(OUT / "after_five.png")
                lost = c.eval("[...document.querySelectorAll('canvas')].filter((x) => { const g = x.classList.contains('stage-canvas') && x.getContext('webgl2'); return g && g.isContextLost() }).length")
                check(lost == 0 and len(row["after_five"]["drawn"]) == len(row["things"]["drawn"]), f"both still drawn after five times away and back (lost: {lost})")
            errs = c.page_errors(); check(not errs, f"{key}: no error in the page" + "".join("\n       " + e for e in errs))
            (OUT / "t4.json").write_text(json.dumps(got, indent=1), encoding="utf-8")
            try:
                c.call("Browser.close")
            except Exception:
                pass
            p = c = None; time.sleep(3)
        f = got["free"]; mid = lambda rows, q: sorted(r["lag"][q] for r in rows)[1]  # noqa: E731
        t = sorted(f["turn"], key=lambda r: r["per_second"])[1]
        check(t["per_second"] >= 30 and t["gap"]["p95"] <= 33.3, f"the clay turns at {t['per_second']} pictures a second beside the picture; 95 of 100 within {t['gap']['p95']} ms (at least 30, at most 33.3 ms)")
        for q in ("p50", "p95"):
            x, y = mid(f["without"], q), mid(f["with"], q); check(y <= x + max(0.1 * x, 1.0), f"brush {q}: {x} ms without the clay, {y} ms with it")
        print(f"     full width alone {mid(f['full_width'], 'p50')} / {mid(f['full_width'], 'p95')} ms; while the clay turns {f['brush_while_turning']['lag']}; card {f['mb_editor']:.0f} MB → {f['mb_both']:.0f} MB")
        print(f"     display: {got['display']['idle_hz']} Hz, the clay at {[r['per_second'] for r in got['display']['turn']]} a second")
    finally:
        if c:
            try:
                c.call("Browser.close")
            except Exception:
                pass
        if p and p.poll() is None:
            p.terminate()
        orch.terminate()
    print(f"\nT4: {'passed' if not fails else str(len(fails)) + ' failed'}")
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
