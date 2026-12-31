"""proto05 (D302): a colour of a member's sheet as the word somebody would use for it. A model that paints pictures now and then paints a
code (#2F7192) as lettering; a word it paints as a colour. The nearest name is taken as the eye sees it (OKLab), not by the numbers."""
from __future__ import annotations

import re
from functools import lru_cache

NAMES: dict[str, str] = {
    "black": "#0B0B0C", "charcoal grey": "#36393D", "dark grey": "#55585C", "grey": "#808285", "light grey": "#B9BBBE", "white": "#FAFAFA",
    "ivory": "#F5EED2", "cream": "#F3E6BF", "beige": "#DCC9A3", "sand": "#C9AE7E", "tan": "#B58B5A", "camel": "#A87238", "light brown": "#8E6A48",
    "brown": "#6B4426", "dark brown": "#3E2616", "chestnut brown": "#7A3B22", "rust": "#A5461E", "terracotta": "#C1623F", "brick red": "#9B3427",
    "burgundy": "#651A2B", "dark red": "#7F1417", "red": "#C8201F", "bright red": "#F0281E", "coral": "#F4745C", "salmon pink": "#F2A08D",
    "pale pink": "#F5D3D6", "pink": "#EE93B1", "hot pink": "#E83E8C", "dusty pink": "#C48A8E", "magenta": "#B71F7B", "plum": "#5F2A55",
    "purple": "#6C3096", "violet": "#7C52C4", "lilac": "#BFA3DB", "lavender": "#D3CBEE", "indigo": "#37307A", "navy blue": "#17264C",
    "dark blue": "#1D3B78", "royal blue": "#2850C4", "blue": "#2B73D2", "steel blue": "#437AA6", "slate blue": "#5B6F8C", "petrol blue": "#1C5468",
    "sky blue": "#6BB3E6", "light blue": "#A9CFE8", "pale blue": "#D3E5EF", "turquoise": "#38CCC6", "teal": "#147A7C", "mint green": "#A8DCC0",
    "sage green": "#93A588", "sea green": "#2F8E68", "emerald green": "#0F8A50", "green": "#2F8F35", "bright green": "#4CC53C", "dark green": "#1B4A2B",
    "moss green": "#64743A", "olive green": "#5A5A26", "khaki": "#A09A6B", "lime green": "#B0D136", "yellow": "#F4D32B", "pale yellow": "#F5EB9E",
    "mustard yellow": "#CC9A22", "golden yellow": "#EDB41F", "ochre": "#B77B26", "orange": "#EE7F1E", "dark orange": "#CB5A14", "peach": "#F6C29B",
}
_CODE = re.compile(r"#([0-9A-Fa-f]{6})(?![0-9A-Fa-f])")


def _lab(code: str) -> tuple[float, float, float]:
    r, g, b = (((c / 255 + 0.055) / 1.055) ** 2.4 if c / 255 > 0.04045 else c / 255 / 12.92 for c in bytes.fromhex(code.lstrip("#")))
    l, m, s = ((0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3), (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3),
               (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3))
    return (0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s,
            0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s)


@lru_cache(maxsize=512)
def name_of(code: str) -> str:
    """'#2F7192' → 'steel blue'. How light it is counts less than which colour it is; a grey is only ever called a grey."""
    at, plain = _lab(code), lambda x: x[1] ** 2 + x[2] ** 2 < 0.02 ** 2
    known = {n: _lab(c) for n, c in NAMES.items()}
    return min((n for n in known if plain(known[n]) == plain(at)), key=lambda n: (at[0] - known[n][0]) ** 2 * 0.3 + (at[1] - known[n][1]) ** 2 + (at[2] - known[n][2]) ** 2)


def in_words(text: str) -> str:
    """Every code in it as its name."""
    return _CODE.sub(lambda m: name_of("#" + m.group(1).upper()), text)
