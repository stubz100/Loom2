"""proto05 wave 1 (D288, D289, D292): the storyboard — the board and its keyframes.

A **picture** is any still of the project (an asset, in its own shape). A **sketch** is a picture no keyframe shows; it needs no record. *Keep*
makes a **keyframe** of a picture: what happens in it, its lines, how long it holds, and its **framing** — the part of the picture the film
shows, always in the project's format, wherever the picture's own edges are. The **board** is the order of the keyframes, their chapters and
how large each is drawn. *Take off* takes a keyframe from the board and loses nothing: its words stay in its record, and keeping the same
picture again (or *Put back*) brings them back.

Files are truth: `board.json` and `keyframes/<id>.json`, written through fsio with a schema version and a revision (409 when stale)."""
from __future__ import annotations

import io
import threading
from pathlib import Path
from typing import TYPE_CHECKING, Any, Callable, Literal

from PIL import Image, ImageDraw, ImageFont
from pydantic import BaseModel, ConfigDict, Field, field_validator

from .fsio import StateError, atomic_write_json, new_id, plain_name, read_json, utc_now

if TYPE_CHECKING:
    from .workspace import Workspace

BOARD_SCHEMA_VERSION = 1
KEYFRAME_SCHEMA_VERSION = 1
SECONDS_DEFAULT = 3.0
SECONDS_MAX = 120.0
FRAMING_MIN = 0.02                                 # the smallest framing, a part of the picture's width
FRAMING_MAX = 8.0                                  # the widest: the picture an eighth of what the film shows
_LOCK = threading.RLock()                          # held from the read to the write of every change (as K32's)

BoardSize = Literal["small", "normal", "large"]


class StaleBoard(Exception):
    """The record moved on since it was read (409)."""


class Framing(BaseModel):
    """The part of the picture the film shows. `x`, `y` (its top left) and `width` are parts of the picture's own width and height, so a
    larger version of the same picture keeps the framing; the height follows from the project's format. It may reach past the picture: what
    is missing there is `bars` until the picture is extended."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    x: float = Field(0.0, ge=-FRAMING_MAX, le=FRAMING_MAX, allow_inf_nan=False)
    y: float = Field(0.0, ge=-FRAMING_MAX * 4, le=FRAMING_MAX * 4, allow_inf_nan=False)
    width: float = Field(1.0, ge=FRAMING_MIN, le=FRAMING_MAX, allow_inf_nan=False)
    bars: str = Field("#000000", pattern=r"^#[0-9a-fA-F]{6}$")


class Line(BaseModel):
    """Words spoken in a keyframe, and who speaks them (a name; a member of the cast once there is one)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    who: str = Field("", max_length=80)
    text: str = Field("", max_length=1000)


class Keyframe(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = KEYFRAME_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("kfr"))
    happens: str = Field("", max_length=4000)      # what happens in it
    lines: list[Line] = Field(default_factory=list, max_length=60)
    seconds: float = Field(SECONDS_DEFAULT, ge=0.1, le=SECONDS_MAX, allow_inf_nan=False)
    notes: str = Field("", max_length=4000)
    picture: str                                   # the asset shown
    framing: Framing = Field(default_factory=Framing)
    cast: dict[str, str] = Field(default_factory=dict)   # D295: a member of the cast → the version asked for here (only where it was said)
    look: str | None = Field(None, max_length=80)  # D295 (2g): the look it has instead of the board's (a style's id), or "none"
    graded: list[str] = Field(default_factory=list)     # D295 (2g): pictures of it with the grade in them already: the board lays none over these
    passed: list[str] = Field(default_factory=list)     # pictures made again in its look that are no longer offered beside it (they stay sketches)
    sketches: list[str] = Field(default_factory=list)   # other pictures made for it, newest first (what it showed before among them)
    arrangement: str | None = None                 # D300: its clay — a stage of purpose `keyframe`, this keyframe's alone (arrangement.py); its picture is what the active camera sees
    off_at: str | None = None                      # taken off the board (its words stay)
    revision: int = 0
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


class Chapter(BaseModel):
    """A named run of keyframes: from `first` up to the next chapter's."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: str = Field(default_factory=lambda: new_id("cha"))
    name: str = Field(..., min_length=1, max_length=120)
    first: str                                     # the keyframe it starts with

    @field_validator("name")
    @classmethod
    def _name(cls, v: str) -> str:
        if not v.strip():
            raise ValueError("a chapter needs a name")
        return v.strip()


class Board(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    schema_version: int = BOARD_SCHEMA_VERSION
    order: list[str] = Field(default_factory=list)
    chapters: list[Chapter] = Field(default_factory=list)
    sizes: dict[str, BoardSize] = Field(default_factory=dict)   # only what is not `normal`
    revision: int = 0
    updated_at: str = Field(default_factory=utc_now)


KEYFRAME_CHANGES = {"happens", "lines", "seconds", "notes", "picture", "framing", "sketches", "cast", "look", "graded", "passed", "arrangement"}
SKETCHES_KEPT = 200


def format_aspect(ws: "Workspace") -> float:
    f = ws.load().format
    return f.width / f.height


def framing_height(f: Framing, w: int, h: int, aspect: float) -> float:
    """The framing's height, a part of the picture's height."""
    return f.width * w / aspect / h


def whole_framing(w: int | None, h: int | None, aspect: float, fit: Literal["inside", "around"] = "inside", bars: str = "#000000") -> Framing:
    """The largest framing inside a picture, centred — or (`around`) the smallest that holds all of it."""
    if not w or not h:
        return Framing(bars=bars)
    wide = w / h >= aspect                         # wider than the film: the whole height fits inside, the whole width needs bars above and below
    width = (h * aspect / w) if wide == (fit == "inside") else 1.0
    f = Framing(width=min(FRAMING_MAX, max(FRAMING_MIN, width)), bars=bars)
    return f.model_copy(update={"x": (1 - f.width) / 2, "y": (1 - framing_height(f, w, h, aspect)) / 2})


def framing_box(f: Framing, w: int, h: int, aspect: float) -> tuple[float, float, float, float]:
    """Its left, top, right and bottom in the picture's pixels (past the edges when it reaches there)."""
    fh = framing_height(f, w, h, aspect)
    return f.x * w, f.y * h, (f.x + f.width) * w, (f.y + fh) * h


def framed(img: Image.Image, f: Framing, size: tuple[int, int]) -> Image.Image:
    """What the film sees, at `size`: the framing cut from the picture, `bars` where the picture ends."""
    aspect = size[0] / size[1]
    img = img.convert("RGBA")
    l, t, r, b = framing_box(f, img.width, img.height, aspect)
    out = Image.new("RGB", size, f.bars)
    k = size[0] / (r - l)
    il, it, ir, ib = max(0.0, l), max(0.0, t), min(float(img.width), r), min(float(img.height), b)
    if ir - il < 1e-6 or ib - it < 1e-6:
        return out
    dl, dt, dr, db = round((il - l) * k), round((it - t) * k), round((ir - l) * k), round((ib - t) * k)
    if dr <= dl or db <= dt:
        return out
    part = img.resize((dr - dl, db - dt), Image.Resampling.LANCZOS, box=(il, it, ir, ib))
    out.paste(part.convert("RGB"), (dl, dt), part.getchannel("A"))
    return out


class BoardStore:
    def __init__(self, ws: "Workspace") -> None:
        self.ws = ws
        self.board_path = ws.path / "board.json"
        self.dir = ws.path / "keyframes"

    # ---- read ---------------------------------------------------------------------------------------
    def board(self) -> Board:
        if not self.board_path.exists():
            return Board()
        try:
            return Board.model_validate(read_json(self.board_path))
        except ValueError as e:
            raise StateError(f"invalid board.json: {e}") from e

    def _path(self, kid: str) -> Path:
        return self.dir / f"{plain_name(kid)}.json"

    def keyframe(self, kid: str) -> Keyframe:
        path = self._path(kid)
        if not path.is_file():
            raise KeyError(f"no keyframe {kid!r}")
        try:
            return Keyframe.model_validate(read_json(path))
        except ValueError as e:
            raise StateError(f"invalid keyframe {kid}: {e}") from e

    def keyframes(self, off: bool = False) -> list[Keyframe]:
        """The board's keyframes in the order of the story; `off`: those taken off, the last one first."""
        if not off:
            return [self.keyframe(k) for k in self.board().order]
        on = set(self.board().order)
        files = self.dir.glob("kfr_*.json") if self.dir.is_dir() else []
        return sorted((k for k in (self.keyframe(p.stem) for p in files) if k.id not in on), key=lambda k: (k.off_at or k.updated_at, k.id), reverse=True)

    # ---- write --------------------------------------------------------------------------------------
    def _write(self, k: Keyframe) -> Keyframe:
        k = k.model_copy(update={"revision": k.revision + 1, "updated_at": utc_now()})
        atomic_write_json(self._path(k.id), k.model_dump())
        return k

    def _write_board(self, b: Board) -> Board:
        on = set(b.order)
        b = b.model_copy(update={"revision": b.revision + 1, "updated_at": utc_now(), "sizes": {k: s for k, s in b.sizes.items() if k in on and s != "normal"}})
        atomic_write_json(self.board_path, b.model_dump())
        return b

    @staticmethod
    def _at(order: list[str], after: str | None, first: bool) -> int:
        if first:
            return 0
        if after is None:
            return len(order)
        if after not in order:
            raise KeyError(f"no keyframe {after!r} on the board")
        return order.index(after) + 1

    def keep(self, pictures: list[tuple[str, int | None, int | None]], after: str | None = None, first: bool = False, again: bool = False) -> tuple[Board, list[Keyframe]]:
        """Each picture (its id and size) becomes a keyframe, in that order, after `after` (else at the end; `first`: at the start). A
        picture that was on the board before comes back with its words, unless one more keyframe is asked for (`again`)."""
        with _LOCK:
            b = self.board()
            at = self._at(b.order, after, first)
            aspect = format_aspect(self.ws)
            was = {} if again else {k.picture: k for k in reversed(self.keyframes(off=True))}   # the one taken off last wins
            made = []
            for aid, w, h in pictures:
                old = was.pop(aid, None)
                k = old.model_copy(update={"off_at": None}) if old else Keyframe(picture=aid, framing=whole_framing(w, h, aspect))
                made.append(self._write(k))
            order = [*b.order[:at], *(k.id for k in made), *b.order[at:]]
            return self._write_board(b.model_copy(update={"order": order})), made

    def put_back(self, kid: str, after: str | None = None, first: bool = False) -> tuple[Board, Keyframe]:
        with _LOCK:
            b, k = self.board(), self.keyframe(kid)
            if kid in b.order:
                return b, k
            at = self._at(b.order, after, first)
            k = self._write(k.model_copy(update={"off_at": None}))
            return self._write_board(b.model_copy(update={"order": [*b.order[:at], kid, *b.order[at:]]})), k

    def take_off(self, ids: list[str]) -> Board:
        """Off the board; the records keep their words. A chapter that began with one begins with the next keyframe that stays in it."""
        with _LOCK:
            b = self.board()
            gone = set(ids)
            if missing := gone - set(b.order):
                raise KeyError(f"not on the board: {', '.join(sorted(missing))}")
            starts = {c.first for c in b.chapters}
            chapters = []
            for c in b.chapters:
                first = c.first
                while first in gone:
                    i = b.order.index(first) + 1
                    first = b.order[i] if i < len(b.order) and b.order[i] not in starts else ""
                if first:
                    chapters.append(c.model_copy(update={"first": first}))
            order = [k for k in b.order if k not in gone]
            for kid in b.order:
                if kid in gone:
                    self._write(self.keyframe(kid).model_copy(update={"off_at": utc_now()}))
            return self._write_board(b.model_copy(update={"order": order, "chapters": chapters}))

    def patch(self, kid: str, changes: dict[str, Any], revision: int | None, size: Callable[[str], tuple[int | None, int | None]] | None = None) -> Keyframe:
        """The words, the time, the framing, the picture. A new picture of another shape gets a framing of its own; the one it replaces
        joins the keyframe's sketches. `size` reads a picture's width and height."""
        if unknown := set(changes) - KEYFRAME_CHANGES:
            raise ValueError(f"not a keyframe's: {', '.join(sorted(unknown))}")
        with _LOCK:
            k = self.keyframe(kid)
            if revision is not None and revision != k.revision:
                raise StaleBoard(f"{kid} moved on (revision {k.revision}, sent {revision})")
            new = Keyframe.model_validate({**k.model_dump(), **changes})
            if new.arrangement and new.arrangement != k.arrangement:
                self._its_own(kid, new.arrangement)
            if new.picture != k.picture:
                new.sketches = [x for x in dict.fromkeys([k.picture, *new.sketches]) if x != new.picture][:SKETCHES_KEPT]
                if "framing" not in changes and size is not None:
                    (w, h), (w0, h0) = size(new.picture), size(k.picture)
                    if not (w and h and w0 and h0) or abs(w / h - w0 / h0) > 0.01:
                        new.framing = whole_framing(w, h, format_aspect(self.ws), bars=k.framing.bars)
            return self._write(new)

    def _its_own(self, kid: str, st_id: str) -> None:
        """D300: an arrangement belongs to one keyframe, on the board or off it."""
        from .stages import StageStore
        st = StageStore(self.ws).get(st_id)
        if st is None or st.purpose != "keyframe":
            raise ValueError(f"{st_id} is not a keyframe's clay")
        if any(o.arrangement == st_id for o in [*self.keyframes(), *self.keyframes(True)] if o.id != kid):
            raise ValueError("that clay is another keyframe's: copy it")

    def add_sketches(self, kid: str, ids: list[str]) -> Keyframe:
        """Pictures made for a keyframe join its sketches, the newest first; the one it shows stays."""
        with _LOCK:
            k = self.keyframe(kid)
            return self._write(k.model_copy(update={"sketches": [x for x in dict.fromkeys([*ids, *k.sketches]) if x != k.picture][:SKETCHES_KEPT]}))

    def arrange(self, order: list[str] | None, chapters: list[Chapter] | None, sizes: dict[str, BoardSize] | None, revision: int | None) -> Board:
        """The order (the same keyframes, moved), the chapters, the sizes."""
        with _LOCK:
            b = self.board()
            if revision is not None and revision != b.revision:
                raise StaleBoard(f"the board moved on (revision {b.revision}, sent {revision})")
            order = b.order if order is None else order
            if sorted(order) != sorted(b.order):
                raise ValueError("the order names other keyframes than the board holds")
            chapters = b.chapters if chapters is None else chapters
            on = set(order)
            if bad := [c.name for c in chapters if c.first not in on]:
                raise ValueError(f"a chapter starts with a keyframe that is not on the board: {', '.join(bad)}")
            if len({c.first for c in chapters}) != len(chapters):
                raise ValueError("two chapters start with the same keyframe")
            chapters = sorted(chapters, key=lambda c: order.index(c.first))
            return self._write_board(b.model_copy(update={"order": order, "chapters": chapters, "sizes": b.sizes if sizes is None else sizes}))

    def numbers(self) -> dict[str, list[int]]:
        """A picture's numbers on the board (one picture may be several keyframes)."""
        out: dict[str, list[int]] = {}
        for i, k in enumerate(self.keyframes()):
            out.setdefault(k.picture, []).append(i + 1)
        return out


# ---- the board on paper -------------------------------------------------------------------------------------------------------------------

PAPER_MM: dict[str, tuple[float, float]] = {"A4": (297.0, 210.0), "A3": (420.0, 297.0), "Letter": (279.4, 215.9)}   # lying; standing swaps them


class BoardPrint(BaseModel):
    """How the board is laid out on pages. Every value is the author's (D269)."""
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    paper: Literal["A4", "A3", "Letter"] = "A4"
    standing: bool = False                         # portrait
    columns: int = Field(3, ge=1, le=6)
    margin_mm: float = Field(10.0, ge=0.0, le=40.0)
    gap_mm: float = Field(6.0, ge=0.0, le=30.0)
    dpi: int = Field(150, ge=72, le=300)
    text_mm: float = Field(3.2, ge=1.5, le=8.0)    # the height of the letters
    whole_picture: bool = False                    # the picture in its own shape instead of its framing
    show_happens: bool = True
    show_lines: bool = True
    show_seconds: bool = True
    show_notes: bool = False
    grade: bool = True                             # with the look's grade over the pictures (D295, 2g)
    chapters_on_new_pages: bool = False


def _font(px: int) -> Any:
    for name in ("segoeui.ttf", "arial.ttf", "DejaVuSans.ttf"):
        try:
            return ImageFont.truetype(name, px)
        except OSError:
            continue
    return ImageFont.load_default(px)


def _wrap(draw: ImageDraw.ImageDraw, text: str, font: Any, width: int) -> list[str]:
    out: list[str] = []
    for para in text.splitlines() or [""]:
        line = ""
        for word in para.split():
            while draw.textlength(word, font=font) > width and len(word) > 1:      # a word longer than the column is cut
                if line:
                    out.append(line)
                    line = ""
                n = len(word) - 1
                while n > 1 and draw.textlength(word[:n], font=font) > width:
                    n -= 1
                out.append(word[:n])
                word = word[n:]
            grown = f"{line} {word}".strip()
            if draw.textlength(grown, font=font) > width and line:
                out.append(line)
                grown = word
            line = grown
        out.append(line)
    return out


def _seconds(s: float) -> str:
    return f"{s:g} s"


def print_pages(title: str, board: Board, keyframes: list[Keyframe], picture: Callable[[Keyframe], Image.Image | None], aspect: float, how: BoardPrint) -> list[Image.Image]:
    """The board as page pictures: rows of keyframes in the order of the story, each with its number and the words asked for. A row that
    does not fit goes to the next page; words longer than a page are cut there, and end in …"""
    mm = how.dpi / 25.4
    pw, ph = (round(x * mm) for x in (PAPER_MM[how.paper][::-1] if how.standing else PAPER_MM[how.paper]))
    margin, gap = round(how.margin_mm * mm), round(how.gap_mm * mm)
    font, small, head = _font(round(how.text_mm * mm)), _font(round(how.text_mm * mm * 0.85)), _font(round(how.text_mm * mm * 1.5))
    step = round(how.text_mm * mm * 1.35)
    col = (pw - 2 * margin - (how.columns - 1) * gap) // how.columns
    if col < 24:
        raise ValueError("the columns are too narrow for the page: fewer columns or smaller margins")
    pic_h = round(col / aspect)
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    names = {c.first: c.name for c in board.chapters}
    pages: list[Image.Image] = []
    draw: ImageDraw.ImageDraw = probe
    y = 0
    bottom = ph - margin - step

    def new_page() -> None:
        nonlocal draw, y
        page = Image.new("RGB", (pw, ph), "white")
        pages.append(page)
        draw = ImageDraw.Draw(page)
        y = margin
        if len(pages) == 1 and title:
            draw.text((margin, y), title, fill="black", font=head)
            y += round(step * 1.8)

    def words_of(k: Keyframe) -> list[tuple[str, str]]:
        w: list[tuple[str, str]] = []
        if how.show_happens and k.happens.strip():
            w += [(t, "#111111") for t in _wrap(probe, k.happens.strip(), font, col)]
        if how.show_lines:
            for ln in k.lines:
                if ln.text.strip():
                    w += [(t, "#1d4e89") for t in _wrap(probe, f"{ln.who.strip()}: {ln.text.strip()}" if ln.who.strip() else f"“{ln.text.strip()}”", font, col)]
        if how.show_notes and k.notes.strip():
            w += [(t, "#777777") for t in _wrap(probe, k.notes.strip(), font, col)]
        return w

    rows: list[tuple[str | None, list[tuple[int, Keyframe]]]] = []
    for i, k in enumerate(keyframes):
        if k.id in names:
            rows.append((names[k.id], []))
        elif not rows or len(rows[-1][1]) >= how.columns:
            rows.append((None, []))
        rows[-1][1].append((i + 1, k))
    new_page()
    for name, row in rows:
        words = [words_of(k) for _, k in row]
        need = (round(step * 1.9) if name else 0) + pic_h + step + step * max((len(w) for w in words), default=0)
        fresh = len(pages) == 1 and y <= margin + round(step * 1.8) or y == margin
        if not fresh and (y + need > bottom or (name and how.chapters_on_new_pages)):
            new_page()
        if name:
            draw.text((margin, y), name, fill="black", font=head)
            y += round(step * 1.9)
        fits = max(0, (bottom - y - pic_h - step) // step)
        for j, ((n, k), w) in enumerate(zip(row, words)):
            x = margin + j * (col + gap)
            img = picture(k)
            box = Image.new("RGB", (col, pic_h), "#e8e8e8")
            if img is not None:
                if how.whole_picture:
                    s = min(col / img.width, pic_h / img.height)
                    part = img.convert("RGBA").resize((max(1, round(img.width * s)), max(1, round(img.height * s))), Image.Resampling.LANCZOS)
                    box.paste(part.convert("RGB"), ((col - part.width) // 2, (pic_h - part.height) // 2), part.getchannel("A"))
                else:
                    box = framed(img, k.framing, (col, pic_h))
            pages[-1].paste(box, (x, y))
            draw.rectangle((x, y, x + col - 1, y + pic_h - 1), outline="#444444")
            ty = y + pic_h + round(step * 0.15)
            draw.text((x, ty), str(n), fill="black", font=font)
            if how.show_seconds:
                t = _seconds(k.seconds)
                draw.text((x + col - draw.textlength(t, font=small), ty), t, fill="#777777", font=small)
            shown = w if len(w) <= fits else [*w[:max(0, fits - 1)], ("…", "#111111")] if fits else []
            for m, (text, colour) in enumerate(shown):
                draw.text((x, ty + step * (m + 1)), text, fill=colour, font=font)
        y += pic_h + step + step * min(fits, max((len(w) for w in words), default=0)) + gap
    for i, page in enumerate(pages):
        d = ImageDraw.Draw(page)
        t = f"{i + 1} / {len(pages)}"
        d.text((pw - margin - d.textlength(t, font=small), ph - margin - step), t, fill="#777777", font=small)
    return pages


def pdf_bytes(pages: list[Image.Image], dpi: int) -> bytes:
    out = io.BytesIO()
    pages[0].save(out, "PDF", save_all=True, append_images=pages[1:], resolution=dpi)
    return out.getvalue()
