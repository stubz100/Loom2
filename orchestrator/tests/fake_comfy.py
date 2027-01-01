"""A fake ComfyUI for offline lifecycle tests (06 §9 "integration without GPU"): the REST surface the orchestrator
drives (`/system_stats`, `/object_info`, `/upload/image`, `/prompt`, `/history/{id}`, `/interrupt`, `/free`) and the
`/ws` event stream. Served by uvicorn on an ephemeral loopback port in a thread; the supervisor adopts it because it
already listens on the configured port.

Behaviours: "success" (writes a PNG under `<output_dir>/loom2/` and streams executing → progress → execution_success),
"silent" (accepts the prompt and never speaks again: the stall watchdog's case), "error" (execution_error), "fault" (execution_error with
ROCm's words for a faulted GPU — the queue must halt).
The output image takes the size of the last uploaded `image.png` so inpaint paste-back gets the engine size it asked for.
"""
from __future__ import annotations

import asyncio
import io
import json
import threading
import time
import uuid
from pathlib import Path
from typing import Any

import uvicorn
from fastapi import FastAPI, Form, Request, UploadFile, WebSocket, WebSocketDisconnect
from PIL import Image


def fake_person(ratios: dict[str, float] | None = None, h: float = 400.0, cx: float = 416.0, top: float = 40.0) -> dict:
    """CA1b: one SDPose person (OpenPose-18 body + 21-point hands) standing in the A-pose, drawn from proportions given as fractions of the
    nose → ankles height — what the fake engine's keypoints graph returns."""
    import math
    r = {"head_neck": 0.16, "torso": 0.33, "shoulders": 0.23, "hips": 0.14, "leg": 0.5, "arm": 0.34, "palm": 0.06} | (ratios or {})
    neck_y = top + r["head_neck"] * h
    hip_y = neck_y + r["torso"] * h
    ank_y = top + h
    sh, hp = r["shoulders"] * h / 2, r["hips"] * h / 2
    ax, ay = math.sin(math.radians(22)), math.cos(math.radians(22))
    arm = r["arm"] * h
    leg_drop = ank_y - hip_y
    leg_dx = math.sqrt(max(0.0, (r["leg"] * h) ** 2 - leg_drop ** 2))      # the legs apart, so each is as long as the ratio says
    pts = {0: (cx, top), 1: (cx, neck_y)}
    for s, (i_s, i_e, i_w, i_h, i_k, i_a) in ((-1, (2, 3, 4, 8, 9, 10)), (1, (5, 6, 7, 11, 12, 13))):
        pts[i_s] = (cx + s * sh, neck_y)
        pts[i_e] = (cx + s * (sh + ax * arm / 2), neck_y + ay * arm / 2)
        pts[i_w] = (cx + s * (sh + ax * arm), neck_y + ay * arm)
        pts[i_h] = (cx + s * hp, hip_y)
        pts[i_k] = (cx + s * (hp + leg_dx / 2), (hip_y + ank_y) / 2)
        pts[i_a] = (cx + s * (hp + leg_dx), ank_y)
    for i, (dx, dy) in {14: (-8, -6), 15: (8, -6), 16: (-16, 0), 17: (16, 0)}.items():
        pts[i] = (cx + dx, top + dy)
    body = [c for i in range(18) for c in (*pts[i], 0.9)]

    def hand(i_w: int, s: int) -> list[float]:
        wx, wy = pts[i_w]
        out = []
        for k in range(21):
            t = 0 if k == 0 else 4 if k == 9 else (k - 1) % 4 + 1        # 9: the middle finger's base, a palm's length from the wrist
            out += [wx + s * ax * r["palm"] * h * t / 4, wy + ay * r["palm"] * h * t / 4, 0.9]
        return out
    # SDPose names the hands as the picture shows them (E36: `hand_left` at the r_wrist, the picture's left)
    return {"pose_keypoints_2d": body, "hand_left_keypoints_2d": hand(4, -1), "hand_right_keypoints_2d": hand(7, 1), "foot_keypoints_2d": [], "face_keypoints_2d": []}


class FakeComfy:
    def __init__(self, object_info: dict, output_dir: Path, *, behaviour: str = "success", color=(255, 0, 255, 255),
                 object_info_delay: float = 0.0) -> None:
        self.object_info = json.loads(json.dumps(object_info))          # private copy: LoadImage's enum grows with uploads
        self.output_dir = Path(output_dir)
        self.behaviour = behaviour
        self.color = color
        self.object_info_delay = object_info_delay
        self.models_root: Path | None = None                              # LT2: the tree whose loras/ the enum follows (the standalone's --models-root)
        self.vram_free_gb = 12.0                                         # D69: tests set it low to see the engine.vram_pressure event
        self.read_sides = None                                           # S3: what the pose model says of a graph's pictures (graph -> frames | None: `people`)
        self.glb_for = None                                              # SC3d: a test's own GLB for a graph (graph -> bytes | None; None: the minimal one)
        self.uploads: list[tuple[str, bytes]] = []
        self.prompts: list[dict] = []
        self.histories: dict[str, dict] = {}
        self.interrupts = 0
        self.frees: list[dict] = []
        self.object_info_calls = 0
        self._clients: set[WebSocket] = set()
        self._server: uvicorn.Server | None = None
        self._thread: threading.Thread | None = None
        self.port = 0
        self.app = self._build()

    # ---- lifecycle --------------------------------------------------------------------------------
    def start(self) -> int:
        cfg = uvicorn.Config(self.app, host="127.0.0.1", port=0, log_level="warning", lifespan="off")
        self._server = uvicorn.Server(cfg)
        self._thread = threading.Thread(target=self._serve, name="fake-comfy", daemon=True)
        self._thread.start()
        t0 = time.time()
        while not self._server.started:
            if time.time() - t0 > 10:
                raise RuntimeError("fake ComfyUI did not start")
            time.sleep(0.02)
        self.port = self._server.servers[0].sockets[0].getsockname()[1]
        return self.port

    def _serve(self) -> None:
        """uvicorn's run. At shutdown uvicorn closes each websocket it holds, and one the engine client is already closing raises
        websockets' InvalidState ("connection is closing") in this thread: a race of the harness shutting down, not a fault any test looks
        for. It showed as an intermittent PytestUnhandledThreadExceptionWarning on about half the offline runs (2026-12-02), so it is
        swallowed here once a stop was asked for; anything else still raises."""
        from websockets.exceptions import InvalidState
        try:
            self._server.run()
        except InvalidState:
            if not self._server.should_exit:
                raise

    def stop(self) -> None:
        if self._server:
            self._server.should_exit = True
        if self._thread:
            self._thread.join(timeout=10)

    # ---- helpers ----------------------------------------------------------------------------------
    def uploaded(self, name: str) -> list[bytes]:
        return [b for n, b in self.uploads if n == name]

    def _output_size(self) -> tuple[int, int]:
        for name, data in reversed(self.uploads):
            if name == "image.png":
                with Image.open(io.BytesIO(data)) as im:
                    return im.size
        return (64, 64)

    async def _send(self, msg: dict) -> None:
        for ws in list(self._clients):
            try:
                await ws.send_text(json.dumps(msg))
            except Exception:
                self._clients.discard(ws)

    def _sam_video(self, graph: dict) -> tuple[int, int, int] | None:
        """D111 (PS5d): a SAM3_Detect graph reading a LoadVideo — the uploaded video's size and frame count, else None."""
        if not any(n.get("class_type") in ("SAM3_Detect", "RemoveBackground") for n in graph.values()):
            return None
        lv = next((n for n in graph.values() if n.get("class_type") == "LoadVideo"), None)
        data = self.uploaded(lv["inputs"].get("file", "")) if lv else []
        if not data:
            return None
        import io
        import av
        with av.open(io.BytesIO(data[-1])) as c:
            frames = [f for f in c.decode(video=0)]
        return (frames[0].width, frames[0].height, len(frames)) if frames else None

    def _panorama(self, graph: dict) -> tuple[int, int] | None:
        """D279: a graph painting a 2:1 panorama — an empty latent twice as wide as high, or a masked canvas of that shape — its size, else None."""
        for n in graph.values():
            i = n.get("inputs", {})
            if str(n.get("class_type", "")).startswith("Empty") and i.get("width") and i.get("width") == 2 * (i.get("height") or 0):
                return int(i["width"]), int(i["height"])
        if any(n.get("class_type") == "SetLatentNoiseMask" for n in graph.values()):
            data = self.uploaded(graph_image_name(graph) or "")
            if data:
                with Image.open(io.BytesIO(data[-1])) as im:
                    return im.size if im.width == 2 * im.height else None
        return None

    def _pointed(self, graph: dict) -> Image.Image | None:
        """D295 (2c): SAM 3 on clicked points answers with what was clicked: a standing thing a fifth of the picture wide around the points
        taken, without the part around those left out. 2e: inside a box, what fills four fifths of it; by words, somebody standing in the
        middle (nobody, when the words name one). None for any other graph."""
        det = next((n for n in graph.values() if n.get("class_type") == "SAM3_Detect"), None)
        data = self.uploaded(graph_image_name(graph) or "") if det else []
        if not data:
            return None
        with Image.open(io.BytesIO(data[-1])) as im:
            w, h = im.size
        out = Image.new("RGB", (w, h), (0, 0, 0))
        if "bboxes" in det["inputs"]:
            [b] = json.loads(graph[det["inputs"]["bboxes"][0]]["inputs"]["bboxes"])
            out.paste((255, 255, 255), (b["x"] + b["width"] // 10, b["y"] + b["height"] // 10, b["x"] + b["width"] - b["width"] // 10, b["y"] + b["height"] - b["height"] // 10))
            return out
        if "positive_coords" not in det["inputs"]:
            if "nobody" not in str(graph[det["inputs"]["conditioning"][0]]["inputs"]["text"]):
                out.paste((255, 255, 255), (w * 2 // 5, h // 5, w * 3 // 5, h * 9 // 10))
            return out
        pos, neg = json.loads(det["inputs"]["positive_coords"]), json.loads(det["inputs"].get("negative_coords", "[]"))
        out.paste((255, 255, 255), (max(0, min(p["x"] for p in pos) - w // 10), max(0, min(p["y"] for p in pos) - h // 4),
                                    min(w, max(p["x"] for p in pos) + w // 10), min(h, max(p["y"] for p in pos) + h // 4)))
        for p in neg:
            out.paste((0, 0, 0), (max(0, p["x"] - w // 20), max(0, p["y"] - h // 20), min(w, p["x"] + w // 20), min(h, p["y"] + h // 20)))
        return out

    def _side_cutouts(self, graph: dict) -> dict[str, tuple[str, tuple[int, int]]]:
        """D282: a framing's graph — {save node: (its prefix, the uploaded picture's size)}, empty for any other."""
        out = {}
        for k, n in graph.items():
            prefix = str(n.get("inputs", {}).get("filename_prefix", "")) if n.get("class_type") == "SaveImage" else ""
            if prefix.rpartition("_")[2] not in ("front", "left", "back", "right"):
                continue
            cut = graph[graph[n["inputs"]["images"][0]]["inputs"]["mask"][0]]
            data = self.uploaded(graph[cut["inputs"]["image"][0]]["inputs"]["image"])
            with Image.open(io.BytesIO(data[-1])) as im:
                out[k] = (prefix, im.size)
        return out

    def _loaded_video(self, graph: dict) -> tuple[int, int, int] | None:
        """D118: a graph that VAE-encodes a LoadVideo (the layer passes) — the uploaded video's size and frame count, else None."""
        if not any(n.get("class_type") in ("VAEEncode", "WanVaceToVideo", "SDPoseDrawKeypoints") for n in graph.values()):   # D207: VACE encodes its control video itself; D208: the take's pose drawn
            return None
        lv = next((n for n in graph.values() if n.get("class_type") == "LoadVideo"), None)
        data = self.uploaded(lv["inputs"].get("file", "")) if lv else []
        if not data:
            return None
        import io
        import av
        with av.open(io.BytesIO(data[-1])) as c:
            frames = [f for f in c.decode(video=0)]
        return (frames[0].width, frames[0].height, len(frames)) if frames else None

    async def _execute(self, pid: str, graph: dict) -> None:
        await asyncio.sleep(0.05)
        save = next((n for n in graph.values() if n.get("class_type") == "SaveImage"), None)
        prefix = (save or {}).get("inputs", {}).get("filename_prefix", "loom2/out")
        subfolder, _, base = prefix.rpartition("/")
        await self._send({"type": "execution_start", "data": {"prompt_id": pid}})
        await self._send({"type": "executing", "data": {"prompt_id": pid, "node": "1"}})
        if self.behaviour == "silent":
            return
        if self.behaviour in ("error", "fault"):            # fault: what ROCm reported on 2026-11-17 when the GPU itself faulted
            msg = (getattr(self, "says", None) or "fake failure") if self.behaviour == "error" else "aimdo memory compile error"
            tb = ["boom"] if self.behaviour == "error" else ["torch.AcceleratorError: CUDA error: unspecified launch failure",
                                                              "Search for `hipErrorLaunchFailure' in https://rocm.docs.amd.com/"]
            err = {"prompt_id": pid, "node_type": "TextGenerateLTX2Prompt" if self.behaviour == "fault" else "KSampler", "exception_message": msg, "traceback": tb}
            self.histories[pid] = {"outputs": {}, "status": {"completed": True, "status_str": "error", "messages": [["execution_error", err]]}}   # as ComfyUI keeps them
            await self._send({"type": "execution_error", "data": err})
            return
        for v in (1, 2):
            await self._send({"type": "progress", "data": {"prompt_id": pid, "value": v, "max": 2, "node": "1"}})
        vid = next((n for n in graph.values() if n.get("class_type") in ("WanImageToVideo", "WanFirstLastFrameToVideo", "LTXVImgToVideo", "WanAnimateToVideo", "WanSoundImageToVideo",
                                                                          "MiniMaxH3ImageToVideo", "MiniMaxH3ReferenceToVideo", "Wan22FunControlToVideo")), None)   # D193: H3; S3b: Fun Control
        sam_video = self._sam_video(graph)
        apart = None
        if vid:                                                  # M6: a video graph decodes `length` frames; SaveImage writes one PNG each
            w, h, count = int(vid["inputs"].get("width", 64)), int(vid["inputs"].get("height", 64)), int(vid["inputs"].get("length", 1))
        elif sam_video:                                          # D111 (PS5d): SAM 3 over an uploaded video answers one mask per frame
            w, h, count = sam_video
        elif (loaded := self._loaded_video(graph)):              # D118 (AE4a): a pass over an uploaded clip answers one frame per frame
            w, h, count = loaded
        elif (apart := next((n["inputs"] for n in graph.values() if n.get("class_type") == "EmptyQwenImageLayeredLatentImage"), None)):   # D306: a picture for each layer
            w, h, count = int(apart["width"]), int(apart["height"]), int(apart["layers"])
        elif (allround := self._panorama(graph)):                # D279: a picture all round comes as wide as it was asked for
            (w, h), count = allround, 1
        else:
            (w, h), count = self._output_size(), 1
        pointed = None if sam_video else self._pointed(graph)
        out_dir = self.output_dir / subfolder if subfolder else self.output_dir
        out_dir.mkdir(parents=True, exist_ok=True)
        n0 = sum(1 for p in out_dir.glob(f"{base}_*"))
        images = []
        for i in range(count):
            fname = f"{base}_{n0 + i + 1:05d}_.png"
            if sam_video:                                        # a white figure in the middle on black: what a matte looks like
                im = Image.new("RGB", (w, h), (0, 0, 0))
                im.paste((255, 255, 255), (w * 2 // 5, h // 5, w * 3 // 5, h * 9 // 10))
                im.save(out_dir / fname)
            elif pointed is not None:
                pointed.save(out_dir / fname)
            elif apart:                                          # the place whole, then somebody in a column of their own; clear is not quite clear, as the model's
                im = Image.new("RGBA", (w, h), (90, 90, 90, 255) if i == 0 else (0, 0, 0, 5))
                if 0 < i < getattr(self, "stand_out", 99) + 1:
                    im.paste((200, 40 * i, 60, 255), (w * (2 * i - 1) // 10, h // 4, w * (2 * i + 1) // 10, h))
                im.save(out_dir / fname)
            elif getattr(self, "matte", None) is not None and any(n.get("class_type") == "RemoveBackground" for n in graph.values()):
                self.matte.save(out_dir / fname)                 # RG1: the subject matte a test drew (a hand, a foot)
            else:
                col = self.color if not vid else (self.color[0], (i * 29) % 256, self.color[2], 255)      # frames differ, so the proxy encode is real work
                Image.new("RGBA", (w, h), col).save(out_dir / fname)
            images.append({"filename": fname, "subfolder": subfolder, "type": "output"})
        outputs: dict = {"99": {"images": images}}
        if (cuts := self._side_cutouts(graph)):                         # D282: one cut-out a side, each under its own name
            for i in images:
                (out_dir / i["filename"]).unlink()
            outputs = {}
            for k, (cprefix, (cw, ch)) in cuts.items():
                csub, _, cbase = cprefix.rpartition("/")
                cut = Image.new("RGB", (cw, ch), (0, 0, 0))
                cut.paste((255, 255, 255), (cw // 4, ch // 8, cw * 3 // 4, ch * 7 // 8))
                cname = f"{cbase}_00001_.png"
                cut.save(self.output_dir / csub / cname)
                outputs[k] = {"images": [{"filename": cname, "subfolder": csub, "type": "output"}]}
        save3d = next((k for k, n in graph.items() if n.get("class_type") in ("Save3DAdvanced", "SaveGLB")), None)   # SC3: the relief's SaveGLB too
        if save3d:                                                      # P18: a mesh graph writes one GLB (a real, minimal one — the browser's loader reads it)
            gprefix = graph[save3d]["inputs"].get("filename_prefix", "loom2/mesh")
            gsub, _, gbase = gprefix.rpartition("/")
            gdir = self.output_dir / gsub if gsub else self.output_dir
            gdir.mkdir(parents=True, exist_ok=True)
            gname = f"{gbase}_{sum(1 for p in gdir.glob(f'{gbase}_*.glb')) + 1:05d}_.glb"
            (gdir / gname).write_bytes((self.glb_for(graph) if self.glb_for else None)
                                         or (people_glb(getattr(self, "read_people", None)) if graph[save3d]["class_type"] == "SaveGLB" and any(n.get("class_type") == "BuildPoseFile" for n in graph.values()) else None)
                                         or (room_glb() if any(n.get("class_type") == "MoGePanoramaInference" for n in graph.values()) else minimal_glb()))
            outputs[save3d] = {"3d": [{"filename": gname, "subfolder": gsub, "type": "output"}]}
        save_audio = next((k for k, n in graph.items() if n.get("class_type") == "SaveAudio"), None)
        if save_audio:                                                  # D193: H3's sound — a stereo FLAC as long as the frames at 24 fps
            import numpy as np
            import soundfile as sf
            aprefix = graph[save_audio]["inputs"].get("filename_prefix", "loom2/audio")
            asub, _, abase = aprefix.rpartition("/")
            adir = self.output_dir / asub if asub else self.output_dir
            adir.mkdir(parents=True, exist_ok=True)
            aname = f"{abase}_{sum(1 for p in adir.glob(f'{abase}_*.flac')) + 1:05d}_.flac"
            sr = 32000
            t = np.arange(int(sr * count / 24)) / sr
            sf.write(str(adir / aname), np.stack([0.1 * np.sin(2 * np.pi * 220 * t), 0.1 * np.sin(2 * np.pi * 330 * t)], axis=1).astype(np.float32), sr)
            outputs[save_audio] = {"audio": [{"filename": aname, "subfolder": asub, "type": "output"}]}
        preview = next((k for k, n in graph.items() if n.get("class_type") == "PreviewAny"), None)
        gen = next((n for n in graph.values() if n.get("class_type") == "TextGenerateLTX2Prompt"), None)
        if preview and gen:                                                                    # D201: the enhancer answers with text only
            words = gen["inputs"].get("prompt", "")
            outputs = {preview: {"text": [getattr(self, "enhanced", None) or f"A medium shot: {words}, rain on the cobbles, a steady camera."]}}
        if preview and any(n.get("class_type") == "SDPoseDrawKeypoints" for n in graph.values()):   # D208 (PO5b): the take's read — a person a frame, walking
            pr = {k: n for k, n in graph.items() if n.get("class_type") == "PreviewAny"}
            fr = [{"people": [fake_person(h=h * 0.7, cx=w * (0.3 + 0.2 * i / max(1, count - 1)), top=h * 0.15)], "canvas_width": w, "canvas_height": h} for i in range(count)]
            outputs = {"99": {"images": images}, "8": {"text": [json.dumps(fr)]}}
            if "23" in pr:                                                                    # the character's picture read beside it
                outputs["23"] = {"text": [json.dumps([{"people": [fake_person()], "canvas_width": 832, "canvas_height": 480}])]}
        elif preview and any(n.get("class_type") == "SDPoseKeypointExtractor" for n in graph.values()):
            people = getattr(self, "people", None) or [fake_person()]                       # CA1b: the keypoints graph answers with text only
            outputs = {preview: {"text": [json.dumps(self.read_sides(graph) if self.read_sides else [{"people": people, "canvas_width": 832, "canvas_height": 480}])]},
                       **({"99": {"images": images}} if any(n.get("class_type") == "RemoveBackground" for n in graph.values()) else {})}   # RG1: the matte beside
        elif preview and any(n.get("class_type") == "SAM3_Detect" for n in graph.values()):      # D295 (2f): the people counted — `figures` whole ones in each picture
            found = getattr(self, "figures", None) or [2]
            asked = sorted((k for k, n in graph.items() if n.get("class_type") == "PreviewAny"), key=lambda k: int(k[1:]))
            whole = lambda n: [{"x": 10 + 40 * j, "y": 20, "width": 30, "height": 100} for j in range(n)]
            outputs = {k: {"text": [json.dumps([[*whole(found[i % len(found)]), {"x": 0, "y": 0, "width": 4, "height": 9}]])]} for i, k in enumerate(asked)}   # and a tiny one far away
        self.histories[pid] = {"outputs": outputs, "status": {"completed": True, "status_str": "success"}}
        await self._send({"type": "executing", "data": {"prompt_id": pid, "node": None}})
        await self._send({"type": "execution_success", "data": {"prompt_id": pid}})

    # ---- routes -----------------------------------------------------------------------------------
    def _build(self) -> FastAPI:
        app = FastAPI()
        fake = self

        @app.get("/system_stats")
        async def system_stats():
            return {"system": {"comfyui_version": "fake-0.38.2", "python_version": "3.13"},
                    "devices": [{"name": "fake", "vram_total": 16 * 2**30, "vram_free": int(self.vram_free_gb * 2**30)}]}

        @app.get("/object_info")
        async def object_info():
            fake.object_info_calls += 1
            if fake.object_info_delay:
                await asyncio.sleep(fake.object_info_delay)
            if fake.models_root is not None:                                 # LT2: ComfyUI rescans its folders on every /object_info — a LoRA cached since then appears
                list_loras(fake.object_info, fake.models_root)
            return fake.object_info

        @app.post("/upload/image")
        async def upload(image: UploadFile, subfolder: str = Form(""), overwrite: str = Form("true"), type: str = Form("input")):
            data = await image.read()
            name = image.filename or "upload.png"
            fake.uploads.append((name, data))
            enum = fake.object_info["LoadImage"]["input"]["required"]["image"][0]
            if name not in enum:
                enum.append(name)
            menum = fake.object_info.get("LoadImageMask", {}).get("input", {}).get("required", {}).get("image", [[]])[0]
            if isinstance(menum, list) and name not in menum:
                menum.append(name)
            if name.lower().endswith((".mp4", ".webm", ".mov")):                # ST4: a guide video shows up in LoadVideo's enum
                vspec = fake.object_info.get("LoadVideo", {}).get("input", {}).get("required", {}).get("file")
                if isinstance(vspec, list) and vspec:
                    if isinstance(vspec[0], str) and len(vspec) > 1 and isinstance(vspec[1], dict):     # V3 dynamic combo: ["COMBO", {"options": [...]}]
                        opts = vspec[1].setdefault("options", [])
                        if name not in opts:
                            opts.append(name)
                    elif isinstance(vspec[0], list) and name not in vspec[0]:
                        vspec[0].append(name)
            if name.lower().endswith((".wav", ".flac", ".mp3")):                # D88 XL: a line shows up in LoadAudio's enum, as ComfyUI lists the input folder
                aspec = fake.object_info.get("LoadAudio", {}).get("input", {}).get("required", {}).get("audio")
                if isinstance(aspec, list) and aspec:
                    if isinstance(aspec[0], str) and len(aspec) > 1 and isinstance(aspec[1], dict):
                        opts = aspec[1].setdefault("options", [])
                        if name not in opts:
                            opts.append(name)
                    elif isinstance(aspec[0], list) and name not in aspec[0]:
                        aspec[0].append(name)
            return {"name": name, "subfolder": subfolder, "type": type}

        @app.post("/prompt")
        async def prompt(request: Request):
            body = await request.json()
            pid = uuid.uuid4().hex
            fake.prompts.append({"prompt_id": pid, "graph": body["prompt"], "client_id": body.get("client_id")})
            asyncio.get_running_loop().create_task(fake._execute(pid, body["prompt"]))
            return {"prompt_id": pid, "number": len(fake.prompts), "node_errors": {}}

        @app.get("/history/{pid}")
        async def history(pid: str):
            return {pid: fake.histories[pid]} if pid in fake.histories else {}

        @app.post("/interrupt")
        async def interrupt():
            fake.interrupts += 1
            return {}

        @app.post("/queue")
        async def queue_edit(request: Request):                      # K86: the pending queue's delete (the fake runs at once: a note only)
            fake.queue_deletes = getattr(fake, "queue_deletes", []) + list((await request.json()).get("delete") or [])
            return {}

        @app.post("/free")
        async def free(request: Request):
            fake.frees.append(await request.json())
            return {}

        @app.websocket("/ws")
        async def ws(sock: WebSocket):
            await sock.accept()
            fake._clients.add(sock)
            try:
                await sock.send_text(json.dumps({"type": "status", "data": {"status": {"exec_info": {"queue_remaining": 0}}}}))
                while True:
                    await sock.receive_text()
            except WebSocketDisconnect:
                pass
            finally:
                fake._clients.discard(sock)

        return app


def graph_image_name(graph: dict, class_type: str = "LoadImage") -> str | None:
    n = next((n for n in graph.values() if n.get("class_type") == class_type), None)
    return (n or {}).get("inputs", {}).get("image")


def main(argv: list[str] | None = None) -> int:
    """Standalone fake engine for the frontend end-to-end run (D68, P6): serves until killed. The orchestrator adopts it because it
    already listens on the configured engine port; `--output-dir` must be the orchestrator's `<state>/engine_out`."""
    import argparse
    import sys

    ap = argparse.ArgumentParser(prog="fake_comfy")
    ap.add_argument("--port", type=int, required=True)
    ap.add_argument("--mode", choices=("success", "silent", "error"), default="success")
    ap.add_argument("--object-info", default=str(Path(__file__).resolve().parent / "fixtures" / "object_info.json"))
    ap.add_argument("--output-dir", required=True, help="the orchestrator's <state>/engine_out")
    ap.add_argument("--models-root", default=None, help="LT1: list this tree's loras/ in LoraLoaderModelOnly's enum, as ComfyUI does (subfolders with the OS separator)")
    ap.add_argument("--parent-pid", type=int, default=None, help="V54: exit when this process is gone (the e2e runner has no job object)")
    a = ap.parse_args(argv)
    if a.parent_pid:
        def watch(pid: int) -> None:
            import os
            import ctypes
            while True:
                time.sleep(1.0)
                if os.name == "nt":
                    k32 = ctypes.windll.kernel32  # type: ignore[attr-defined]
                    h = k32.OpenProcess(0x1000, False, pid)                                    # PROCESS_QUERY_LIMITED_INFORMATION
                    code = ctypes.c_ulong()
                    alive = bool(h) and bool(k32.GetExitCodeProcess(h, ctypes.byref(code))) and code.value == 259   # STILL_ACTIVE
                    if h:
                        k32.CloseHandle(h)
                else:
                    try:
                        os.kill(pid, 0)
                        alive = True
                    except OSError:
                        alive = False
                if not alive:
                    os._exit(0)
        threading.Thread(target=watch, args=(a.parent_pid,), name="fake-comfy-parent-watch", daemon=True).start()
    data = json.loads(Path(a.object_info).read_text(encoding="utf-8"))
    fake = FakeComfy(data.get("object_info", data), Path(a.output_dir), behaviour=a.mode)
    if a.models_root:
        fake.models_root = Path(a.models_root)
        list_loras(fake.object_info, fake.models_root)
    def sides_or_people(graph: dict) -> list[dict]:                            # S3: the sides of a 3D model come as one video
        from seen_person import every_side
        return every_side() if any(n.get("class_type") == "LoadVideo" for n in graph.values()) else [{"people": [fake_person()], "canvas_width": 832, "canvas_height": 480}]
    fake.read_sides = sides_or_people
    sys.stdout.write(f"fake ComfyUI ({a.mode}) starting on 127.0.0.1:{a.port}, outputs in {a.output_dir}\n")   # callers poll /system_stats
    sys.stdout.flush()
    uvicorn.run(fake.app, host="127.0.0.1", port=a.port, log_level="warning", lifespan="off")
    return 0

def list_loras(object_info: dict, models_root: Path) -> list[str]:
    """LT1: ComfyUI's loras enum for a tree — every .safetensors under loras/, subfolders joined with the OS separator (E16: `e16\\x.safetensors`)."""
    import os
    folder = models_root / "loras"
    try:
        enum = object_info["LoraLoaderModelOnly"]["input"]["required"]["lora_name"][0]
    except (KeyError, TypeError, IndexError):
        return []
    added = []
    if folder.is_dir():
        for p in sorted(folder.rglob("*.safetensors")):
            rel = os.sep.join(p.relative_to(folder).parts)
            if rel not in enum:
                enum.append(rel)
                added.append(rel)
    return added


def minimal_glb() -> bytes:
    """A valid glTF 2.0 binary with one triangle (positions only): what the fake engine 'generates' for a mesh job."""
    import struct
    positions = struct.pack("<9f", 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0)
    gltf = {"asset": {"version": "2.0", "generator": "loom2 fake engine"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
            "meshes": [{"primitives": [{"attributes": {"POSITION": 0}}]}],
            "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3", "min": [0.0, 0.0, 0.0], "max": [1.0, 1.0, 0.0]}],
            "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(positions)}], "buffers": [{"byteLength": len(positions)}]}
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    binc = positions + b"\x00" * ((4 - len(positions) % 4) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(binc), 0x004E4942) + binc
    return struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body


def people_glb(read: dict | None = None) -> bytes:
    """What SAM 3D Body's writer gives for the people of a picture (D300): of each a skeleton of 127 bones, as it is and, in the skin, at rest.
    Without `read`: the reading kept in fixtures/people_read.json. Only the bones loom2 follows are where they belong."""
    import struct

    import numpy as np
    from loom2.people import BONES, _matrix
    read = read or json.loads((Path(__file__).resolve().parent / "fixtures" / "people_read.json").read_text(encoding="utf-8"))
    at = {j: k for k, j in BONES.items()}
    inverse = np.stack([np.linalg.inv(_matrix({"translation": read["rest"][at[j]][:3], "rotation": read["rest"][at[j]][3:]})).T if j in at else np.eye(4) for j in range(127)]).astype("<f4").tobytes()
    nodes: list[dict] = []
    skins, roots = [], []
    for p in read["people"]:
        first = len(nodes) + 1
        roots.append(len(nodes))
        nodes.append({"name": f"track{len(roots) - 1:02d}", "children": list(range(first, first + 127))})
        nodes += [{"name": f"bone_{j:03d}", **({"translation": p["now"][at[j]][:3], "rotation": p["now"][at[j]][3:]} if j in at else {})} for j in range(127)]
        skins.append({"joints": list(range(first, first + 127)), "inverseBindMatrices": 0})
    gltf = {"asset": {"version": "2.0", "generator": "loom2 fake engine"}, "scene": 0, "scenes": [{"nodes": roots}], "nodes": nodes, "skins": skins,
            "accessors": [{"bufferView": 0, "componentType": 5126, "count": 127, "type": "MAT4"}],
            "bufferViews": [{"buffer": 0, "byteOffset": 0, "byteLength": len(inverse)}], "buffers": [{"byteLength": len(inverse)}]}
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(inverse), 0x004E4942) + inverse
    return struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body


def room_glb(w: int = 48, h: int = 24, drop: float = 0.8, radius: float = 2.0, top: float = 1.4) -> bytes:
    """What MoGePanoramaInference + MoGePointMapToMesh give for a round room seen from inside (D279): a grid over the panorama, its first and
    last column at the picture's edges and not joined; the picture's middle at −Z, its right at +X (the node's own turn to glTF)."""
    import struct

    import numpy as np
    u, v = np.meshgrid(np.arange(w) / (w - 1), np.arange(h) / (h - 1))
    th, ph = (1 - (u * (w - 1) + 0.5) / w) * 2 * np.pi, (v * (h - 1) + 0.5) / h * np.pi
    x, y, z = np.sin(ph) * np.sin(th), np.cos(ph), np.sin(ph) * np.cos(th)
    side = radius / np.maximum(np.sin(ph), 1e-6)
    r = np.minimum(side, np.where(y < 0, drop / np.maximum(-y, 1e-6), top / np.maximum(y, 1e-6)))
    pos = np.stack([x * r, y * r, z * r], -1).reshape(-1, 3).astype("<f4")
    uv = np.stack([u, v], -1).reshape(-1, 2).astype("<f4")
    k = np.arange(w * h).reshape(h, w)
    a, b, c, d = k[:-1, :-1].ravel(), k[:-1, 1:].ravel(), k[1:, 1:].ravel(), k[1:, :-1].ravel()
    idx = np.concatenate([np.stack([a, b, c], 1), np.stack([a, c, d], 1)]).astype("<u4")
    parts = [pos.tobytes(), uv.tobytes(), idx.tobytes()]
    offs = [0, len(parts[0]), len(parts[0]) + len(parts[1])]
    doc = {"asset": {"version": "2.0", "generator": "loom2 fake engine"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
           "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "indices": 2}]}], "buffers": [{"byteLength": sum(map(len, parts))}],
           "bufferViews": [{"buffer": 0, "byteOffset": o, "byteLength": len(q)} for o, q in zip(offs, parts)],
           "accessors": [{"bufferView": 0, "componentType": 5126, "count": w * h, "type": "VEC3", "min": pos.min(0).tolist(), "max": pos.max(0).tolist()},
                         {"bufferView": 1, "componentType": 5126, "count": w * h, "type": "VEC2"}, {"bufferView": 2, "componentType": 5125, "count": int(idx.size), "type": "SCALAR"}]}
    js = json.dumps(doc).encode()
    js += b" " * (-len(js) % 4)
    body = struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", sum(map(len, parts)), 0x004E4942) + b"".join(parts)
    return struct.pack("<III", 0x46546C67, 2, 12 + len(body)) + body


if __name__ == "__main__":
    raise SystemExit(main())
