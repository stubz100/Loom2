<!-- markdownlint-disable MD013 -->
# 09 · Keeping the storyboard consistent

Rewritten thinking after the author's answers (2026-12-28):

> Storyboarding starts with prototyping, where a lot of images are created, but only a few will be kept as "keyframes" … these may be converted to clay, if the multi-image
> animations won't yield useful shots. … we may be able to keep the consistency by creating clay assets from some, then use those clay assets to create new "keyframes". …
> flux.2-dev has proven very consistent in the past just by adding accurate images as basis.

The first version of this study wanted a clay behind every picture, read from it. **That is dropped.** Clay has two jobs now, both on demand: to give the
models accurate pictures of the cast from any side (this page), and to lead a movement when pictures alone do not ([02 §3](02-the-new-workflow.md)).

## 1. What loom2 has measured already

*Face* is a likeness score: about 0.45 and up reads as the same person.

| How the picture is made | Who they are | Where they stand | Time |
| --- | --- | --- | --- |
| **FLUX.2 dev**, two people, six basis pictures, no clay (6 pictures) | **both people in every picture**, face 0.70–0.85 when on their own side; nobody added; in one the two looks mixed | right side in only 4 of 6 | ≈ 4 min |
| Klein 9B, the same two people | weaker: face 0.44 on average, sometimes an extra person | | seconds |
| Klein 9B, one person, one basis picture (2 pictures) | face 0.89 | | seconds |
| Klein 9B over the grey clay (10 scenes) | not the question there | **the same arrangement in 10 of 10**; poses roughly | 12 s |
| **FLUX.2 dev over the grey clay** (one scene, looked at) | coat, scarf and street as asked | **five people for the three placed**, in a line | ≈ 2 min |

From the journal: 2026-10-12 16:59, 10-17 18:03, 10-18 15:41, 11-04 13:56, 11-08 08:53. The two-people test ran before references went in at their own shape (D194), which
raised Klein's face score from 0.66 to 0.89. So today's figures may be better.

**What it says:** the author's memory is right, FLUX.2 dev keeps *who*. Klein over clay keeps *where*. **Nothing here yet keeps both in one step.** That is what has to be solved, and
[§6](#6-the-trial-that-decides) is the test for it.

**The price of basis pictures on FLUX.2 dev:** none ≈ ¾ min, four ≈ 2½ min, six ≈ 4 min, eight to ten large ones ≈ 16 min. Two people, a place and a prop reach six
quickly. So a few accurate pictures beat many. (Measured again in the trial, at 1280 × 720: past five pictures about two to three times slower, [10 §4](10-the-trial.md).)

## 2. The loop

```
 sketches ──keep──▶ keyframe ──pick out──▶ cast member ──▶ basis pictures ──▶ the next keyframes
    ▲                                                          ▲    │
    │ most stay here                                           │    │ not enough: seen from behind, from above,
                                                               │    ▼ in many keyframes, a place from two cameras
                                                  a picture from the side needed ◀── clay asset (body · model · set)
```

**A clay asset is a way to get an accurate picture from a side nobody has drawn yet.** Without it, the model invents the back of the coat, differently each time. With it, the
back is made once, corrected once, and then shown to the model for every keyframe that needs it.

Everything in the loop is started by hand. Each step is one tool with its own model and settings (D269).

## 3. The basis

| | |
| --- | --- |
| **What a good one holds** | a character: the face, the whole figure from the front and from the back, one detail that matters. A prop: one or two sides. A place: one wide picture, without people |
| **Where they come from** | cut out of a keyframe, made on purpose (*Another angle*, a standing pose), brought in from a file, or taken from the clay asset |
| **Which go into a keyframe** | the making bar lists them, with the time they add. loom2 suggests by the side the member is seen from; the author adds and removes |
| **What stays out** | results. A picture *made from* the basis can be added only by hand, and is marked. Copies of copies are how a face drifts |

## 4. Ways to make a consistent keyframe

Several, because no single one is best for every picture. All in the same making bar.

| | Way | Good for | Today |
| --- | --- | --- | --- |
| **A** | words + basis pictures, FLUX.2 dev | the first choice: one or two people, known sides | built |
| **B** | over the grey clay, Klein | many people, exact places; quick | built |
| **C** | over the clay **in its own colours**: the bodies, models and set with their real surfaces, seen by the keyframe's camera | who and where at once: **8 of 8 in the trial**. Steps back from a close picture | the coloured clay was made for the trial, 2026-12-28; the making bar gets it with the cast |
| **D** | the coloured clay picture *refined*: the model starts from it and changes it only so far | who and where at once, and the camera kept: **8 of 8 in the trial**. Keeps the clay's grey where the clay has no room | the same |
| **E** | B first, then *Redo* each person with FLUX.2 dev inside their outline | mending one person in a good picture. Not the safest way it was thought to be: 4 of 8, and about 20 minutes | both parts built, not joined |

## 5. Places

Clay helps places most, and most of it is built. A keyframe's picture is **cast onto the place's set** (D283). Seen by another camera it is still the same wall with the same
stain. What the first picture never saw is filled once and stays. The next keyframe is then drawn over that, by C or D.

The trial showed what happens without it: shown a picture of the bookshop taken from another height and distance, FLUX.2 dev stood the people on its desk, far too small ([10 §2](10-the-trial.md#2-what-goes-wrong-with-each)). So a place's
picture is a good basis from its own side only. Drawing over the place's set has not been tried yet.

## 6. The trial that decides

**T2, before the cast is built**, because its result decides how much the clay is worth there. It needs no new screen: a script and copies of projects that exist.

| | |
| --- | --- |
| **What** | the same 8 keyframes, two characters, one place, one prop; among them one from behind, one from above, one close, one with both people crossing sides |
| **Ways** | A, B, C, D and E, with the same words and the same basis |
| **Measured** | how many people, the right one on the right side, the face score, the pose, the time |
| **Judged** | by the author, on sheets that do not say which way made which row |
| **A way is good enough when** | the right people in the right places in 8 of 8, and at least 6 of 8 are "the same person, the same coat" to the author |
| **Costs** | about two to three hours on the card, one job at a time, worked out from the times above (it took 4 h 49 min) |

**Run 2026-12-28, judged by the author 2026-12-29: the second row.** C and D had the right people in the right places in 8 of 8, and the author named no picture in which somebody looked like another person. A had somebody twice in four of the
eight. Details in [10 · The trial](10-the-trial.md).

| If … | then |
| --- | --- |
| A alone is good enough | clay assets come later, for movement; the cast is basis pictures |
| **C or D is good enough** (it is, D293) | **clay assets become part of the cast**, as the author suggested. C may also make keyframes with many people cheaper; that was not tried |
| only E is | the bar offers the two steps side by side |
| none is | a LoRA trained for each main character is tried next (BQ9) |

## 7. When is clay worth making?

loom2 may say it, never do it. *Side by side* shows a short note when one of these is true:

- a keyframe needs a side that no basis picture shows;
- the member is in three keyframes or more, and their cut-outs differ;
- one place is seen by two cameras;
- the clip made from the keyframes alone was not usable.

A figure seen once, or a close-up of a letter, never needs it.
