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


PICTURES = "{pictures}"
_IN_PICTURES = re.compile(r"\s*\b(?:as\s+)?(?:shown\s+)?(?:in|on|of|from)\s+\{pictures\}|\s*\{pictures\}")


def called(words: str, name: str, at: list[int]) -> str:
    """D302: what stands in the words for a name: "the place in {pictures}" with the numbers its pictures have. Without a picture there is
    nothing to point at, and the name is said."""
    words = words.strip()
    if not words or (PICTURES in words and not at):
        return name
    return words.replace(PICTURES, numbered(at))


def called_alone(words: str | None, name: str) -> str:
    """The same where the picture is spoken of already: "Image 3 shows the place"."""
    return " ".join(_IN_PICTURES.sub(" ", words or "").split()) or name


def renamed(text: str, names: dict[str, str]) -> str:
    """Every @name as what is said for it. "the @Bakery" does not become "the the place in image 3", and what begins a sentence is capital."""
    p = _named(list(names))
    if p is None:
        return text
    out, at = "", 0
    for x in p.finditer(text):
        before, said = text[at:x.start()], names[x.group(1)]
        if said != x.group(1):
            if re.match(r"(?i)(the|a|an)\s", said):
                before = re.sub(r"(?i)(^|(?<=\W))(the|a|an)\s+$", "", before)
            if not (out + before).strip() or re.search(r"[.!?]\s*$", out + before):
                said = said[:1].upper() + said[1:]
        out, at = out + before + said, x.end()
    return out + text[at:]


def with_looks(text: str, looks: dict[str, str], names: list[str], said: dict[str, str] | None = None) -> str:
    """Each look once, after the first @name it can stand behind: "On the left @Mara, a wiry courier, reads". A name that is only there as
    *@Mara's* gets a sentence of its own at the end. `said`: what a name is called instead (D302)."""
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
            out = f"{out.rstrip()}{'' if out.rstrip()[-1:] in '.!?' else '.'} {who[:1].upper() + who[1:] if (who := (said or {}).get(n, n)) != n else n} is {s}."
    return out


def numbered(at: list[int]) -> str:
    """'image 2' · 'images 2 and 3' · 'images 2, 3 and 4'."""
    no = [str(i) for i in at]
    return "" if not no else f"image {no[0]}" if len(no) == 1 else f"images {', '.join(no[:-1])} and {no[-1]}"


def images(first: int, n: int) -> str:
    return numbered(list(range(first, first + n)))


def filled(sentence: str, say: dict[str, str], may_be_empty: tuple[str, ...]) -> str:
    """`say`: a place → its words. One of `may_be_empty` that has nothing to say is left out, the sentence it stands in with it."""
    empty = [k for k in may_be_empty if not say[k]]
    out = " ".join(s for s in re.split(r"(?<=[.!?])\s+", sentence.strip()) if not any(k in s for k in empty))
    for k, v in say.items():
        out = out.replace(k, v)
    return out
