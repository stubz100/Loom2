"""proto05 (D295): what the author wrote, as the model is told it — a sentence with places to fill ({who}, {looks} …), and the names in the
words with how each one looks."""
from __future__ import annotations

import re


def _named(names: list[str]) -> re.Pattern[str] | None:
    """@Mara, and @Mara Vey before it where both are in the cast."""
    known = sorted({n for n in names if n}, key=len, reverse=True)
    return re.compile("@(" + "|".join(map(re.escape, known)) + r")(?!\w)") if known else None


def names_in(text: str, names: list[str]) -> set[str]:
    p = _named(names)
    return {x.group(1) for x in p.finditer(text)} if p else set()


def with_looks(text: str, looks: dict[str, str], names: list[str]) -> str:
    """Each look once, after the first @name it can stand behind: "On the left @Mara, a wiry courier, reads". A name that is only there as
    *@Mara's* gets a sentence of its own at the end."""
    left = {n: s for n, s in looks.items() if s.strip(" .,")}
    p = _named(names) if left else None
    if p is None:
        return text
    for n, s in left.items():                                              # "Mara, a wiry courier" is said of Mara: without her name twice
        s = s.strip(" .,")
        left[n] = re.sub(rf"^{re.escape(n)}\b[\s,]*", "", s, flags=re.IGNORECASE) or s
    out, at = "", 0
    for x in p.finditer(text):
        out, at, after = out + text[at:x.end()], x.end(), text[x.end():]
        if x.group(1) in left and not after.startswith(("'", "’")):
            out += f", {left.pop(x.group(1))}" + ("," if after[:1].strip() == "" and after.strip() else "")
    out += text[at:]
    for n, s in left.items():
        if n in names_in(text, names):
            out = f"{out.rstrip()}{'' if out.rstrip()[-1:] in '.!?' else '.'} {n} is {s}."
    return out


def images(first: int, n: int) -> str:
    """'image 2' · 'images 2 and 3' · 'images 2, 3 and 4'."""
    no = [str(first + i) for i in range(n)]
    return "" if not no else f"image {no[0]}" if n == 1 else f"images {', '.join(no[:-1])} and {no[-1]}"


def filled(sentence: str, say: dict[str, str], may_be_empty: tuple[str, ...]) -> str:
    """`say`: a place → its words. One of `may_be_empty` that has nothing to say is left out, the sentence it stands in with it."""
    empty = [k for k in may_be_empty if not say[k]]
    out = " ".join(s for s in re.split(r"(?<=[.!?])\s+", sentence.strip()) if not any(k in s for k in empty))
    for k, v in say.items():
        out = out.replace(k, v)
    return out
