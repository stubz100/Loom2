"""D311: a .mov, as a camera or a phone makes it, brought in as the .mp4 the rest of loom2 plays and reads.

What is inside stays as it is when it is H.264 with 8 bits a colour and stands upright: only the box around it changes. Anything else (HEVC, ProRes, ten bits,
a phone held upright) is made anew, upright, in eight bits and in the colours of a screen. Its times stay as they were, and so does its sound."""
from __future__ import annotations

from pathlib import Path
from typing import Any

PLAYED = ("yuv420p", "yuvj420p")                       # what a browser shows of H.264
WIDE = {"smpte2084", "arib-std-b67"}                    # PQ and HLG: brighter than a screen's own range
TURN = {90: ["transpose=cclock"], 270: ["transpose=clock"], 180: ["hflip", "vflip"]}   # a frame's turn, counted against the clock


def _turned(src: Path) -> int:
    """How far the film has to be turned to stand upright, against the clock: 0, 90, 180 or 270."""
    import av
    with av.open(str(src)) as c:
        f = next(c.decode(video=0), None)
        if f is None:
            raise ValueError(f"{src.name} holds no picture that can be read")
        return round(f.rotation / 90) * 90 % 360


def _filters(stream: Any, turned: int) -> Any:
    """The way of a frame that is made anew: upright, even sides, eight bits, a screen's colours."""
    import av.filter
    g = av.filter.Graph()
    trc = str(getattr(stream.codec_context, "color_trc", "") or "").lower()
    wide = getattr(stream.codec_context, "color_trc", None) in (16, 18) or trc in WIDE
    steps = [*TURN.get(turned, []), "scale=trunc(iw/2)*2:trunc(ih/2)*2:out_color_matrix=bt709:out_range=tv" + (":out_primaries=bt709:out_transfer=bt709" if wide else ""), "format=yuv420p"]
    last = g.add_buffer(template=stream)
    for s in steps:
        name, _, args = s.partition("=")
        node = g.add(name, args or None)
        last.link_to(node)
        last = node
    last.link_to(g.add("buffersink"))
    g.configure()
    return g


def to_mp4(src: Path, out: Path, *, crf: int = 14) -> str:
    """`src` written to `out` as an mp4. Returns `kept` when its picture stayed as it was, `anew` when it was made again."""
    import av
    turned = _turned(src)
    with av.open(str(src)) as i, av.open(str(out), "w", format="mp4", options={"movflags": "+faststart"}) as o:
        v, a = i.streams.video[0], next(iter(i.streams.audio), None)
        keep = v.codec_context.name == "h264" and v.codec_context.pix_fmt in PLAYED and not turned
        graph = None
        if keep:
            vo = o.add_stream_from_template(v)
        else:
            graph = _filters(v, turned)
            vo = o.add_stream("libx264", rate=v.average_rate or 25)
            w, h = (v.codec_context.height, v.codec_context.width) if turned in (90, 270) else (v.codec_context.width, v.codec_context.height)
            vo.width, vo.height, vo.pix_fmt, vo.options = w - w % 2, h - h % 2, "yuv420p", {"crf": str(crf), "preset": "veryfast"}
            vo.codec_context.time_base = v.time_base
        ao = pcm = None
        if a is not None:
            if a.codec_context.name == "aac":
                ao = o.add_stream_from_template(a)
            else:
                ao = o.add_stream("aac", rate=a.codec_context.sample_rate)
                pcm = av.AudioResampler(format="fltp", layout=ao.codec_context.layout, rate=ao.codec_context.sample_rate)

        def written(packets: Any) -> None:
            for p in packets:
                o.mux(p)

        def pictures(frames: list[Any]) -> None:
            for f in frames:
                graph.push(f)
                while True:
                    try:
                        g = graph.pull()
                    except (av.BlockingIOError, av.EOFError):
                        break
                    g.pict_type = 0
                    written(vo.encode(g))

        for packet in i.demux([s for s in (v, a) if s is not None]):
            if packet.stream is v and keep or packet.stream is a and pcm is None:
                if packet.dts is not None:                       # the last, empty one of a stream
                    packet.stream = vo if packet.stream is v else ao
                    o.mux(packet)
            elif packet.stream is v:
                pictures(packet.decode())
            else:
                for f in packet.decode():
                    for r in pcm.resample(f):
                        written(ao.encode(r))
        if not keep:
            written(vo.encode(None))
        if pcm is not None:
            for r in pcm.resample(None):
                written(ao.encode(r))
            written(ao.encode(None))
    return "kept" if keep else "anew"
