# proto05 / 13 — Runs, and what the model is told for a name

D302, 2026-12-30. From the author's first days in the new version: four observations, of which the fourth (changing pictures) became D301.

## 1. The runs

Making pictures is trying words. What stood in the fields when *Make* was pressed is a **run**, and every run stays as one small picture beside
*Picture · Place · Character · Prop*, however many pictures it made. The runs of the picked kind only, the newest first.

- **A click** fills the fields exactly as they were: words, names, basis pictures, model, settings, shape, look, clay.
- **Change something and press *Make***: a new run beside the old one. Press *Make* without a change: the same run, with more pictures.
- **Right-click**: fill the fields · look at its pictures · name it · keep it in front · take it off the row · all that was made before.
- **All of them** (the clock with their number): over the room above the band, each with its words, model and time, also those whose
  pictures lie in the Trash and those taken off the row.
- The run that stands in the fields has a coloured frame, so the line *n settings changed* is gone. Under the model stands *First*: every
  setting as the model has it.

Nothing is written when a picture is made: every picture carries its recipe, and a run is read from there. So all pictures made before
this are on the row too. Only a name, *in front* and *off the row* are kept (`runs.json`), with a copy of the recipe where a run has a name or
stands in front, so it outlives its pictures.

## 2. What the model is told for a name

In the words of the author `@BlockEntrance` is a name. The model read it as a word it was to paint: in all six pictures made with that place
the name stands on a wall as a sign, once with the colour code of the track suite below it.

So the words the model gets say something else than the words on the screen:

| | on the screen | what the model is told |
| --- | --- | --- |
| a place | `@BlockEntrance` | *the place in image 3* |
| a person, a prop | `@Peter` | the name, as before |
| colours of the cast | #2F7192 | *steel blue* |

It is a choice at the name (its menu, *What the model is told*): the name, the words above, or words of one's own; colours as words or as
codes. Below a place stands what it is told as. A picture made earlier comes back with what it was told then: the name and the codes.

## 3. Why a place changes, and the trial

The author asked whether the place's seed could hold it. A seed is only the noise a picture starts from. Before the trial I expected that
with other words and other basis pictures the same noise would end elsewhere, and that only painting into the place's picture, or its set in
the 3D view (step 3e), would hold it. **The trial says otherwise: the author's idea was right** (results below).

The trial measures it on a copy of the author's project: their own words, their own seeds, FLUX.2 dev with Turbo at 960 × 544.

| way | pictures |
| --- | --- |
| **as it was** — name and codes in the words | the author's six; one made again, to see that a seed gives the same picture |
| **told** — *the place in image n*, colours as words, the same seeds | 6 |
| **seed** — the same, with the seed of the place's own picture | 3, one for each text |
| **into** — painted into the place's own picture, beside its pillar (*Inpaint*, FLUX.2 dev, with Peter's basis picture) | 4 |

**Marks, written before the first picture:**

1. *Lettering.* No name and no code is painted: 0 of 6 told, 0 of 3 seed, 0 of 4 into. One is one too many: then the words are chosen anew.
2. *The place.* Six things of its picture are looked for: the two pillars in front, the row of pillars behind the left one, the double door
   with the glass beside it, the brick wall with the window at the right, the drain in the asphalt, the block of flats with the cars at the
   left. A way **holds the place** when every one of its pictures has at least five of them where the place's picture has them.
3. *The person.* Peter stands there once, with his face and his track suite.
4. *What follows.* *Told* stays the default when it has no lettering and its places are no worse than *as it was*. The place's seed becomes a
   button only if it holds the place in 3 of 3. If only *into* holds it, that is what loom2 offers for a place that must not change, and 3e is
   the way to other sides of it.

### How it came out (2026-12-30 23:42 to 2026-12-31 00:30; 14 pictures, one at a time, no fault on the card)

The reading is mine, by eye, against the marks above; the sheet went to the author.

| way | lettering | holds the place | Peter | seconds a picture |
| --- | --- | --- | --- | --- |
| **as it was** | in 6 of 6, once with the colour code | 1 of 6 | twice in one picture | |
| **told** | 0 of 6 | 0 of 6 | once, right face and suit | 80 to 120 |
| **seed** | 0 of 3 | **3 of 3**, with all six things | once, right face and suit | 80 to 120 |
| **into** | 0 of 4 | **4 of 4** | once, right face and suit | 488 to 494 |

- **The same seed gives the same picture**: the author's fourth, made again, is the same.
- ***Told* takes the sign away and stays the default.** Its places are not clearly as good as before: none of six has five of the six
  things, before it was one of six. In four of them the camera came closer, so less of the place is in the picture. The mark said *no worse*,
  and by the count it is one picture worse. It stays because the sign was a fault in every picture and the next line holds the place better than either.
- **The place's seed holds the place**, and costs nothing. What was the same in all three: the seed, the model, the shape and the sampling of the
  place's own picture. The seed alone, with another shape or model, is another noise, so all of them go together.
- **Painting into it holds it too**, at four to six times the time, and says exactly where somebody stands.

**Built from it:** beside a place's name over the basis pictures stands *with its picture's seed*, and the same in the name's menu. One click sets
the model, shape, sampling and seed that picture was made with, for one picture, with Undo. Nothing sets it by itself. A place whose picture was
not made in loom2 has no seed; it says so. The camera stays about where that picture has it; for another side of a place there is its set (3e).

**The same trick empties a picture** (2026-12-31, 3f): the picture as its own basis, its own seed, and words that say what is to be different.
Everything else stayed where it was. *Change it with words* could take the picture's seed for this: a proposal in [05-open](../current/05-open.md).
