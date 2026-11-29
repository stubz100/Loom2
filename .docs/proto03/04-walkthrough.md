<!-- markdownlint-disable MD013 -->
# 04 · The four steps, walked, and three tasks with no feature of their own

Written 2026-11-29. The target of [03](03-target.md), walked on *Followed* (the scene of propo02 and E74–E78), so it can be compared with what
was built for it.

## 1. Step 1: prototype the assets (World)

**Nora, a character.** World workspace; the Library shows the project's entities; *＋ Character* makes Nora.

1. **Pictures.** The Properties' *Entity* tab holds her words. *Make* is a small graph under the hood (Words + Look → Picture from words), shown
   as the run form it is today: model tiles, every parameter, the count, the cost. The takes fill the area, and the author gives them roles
   (hero, reference, A-pose front, back, side). The Picture editor opens any of them for painting or the AI tab.
2. **3D.** In the Bench: *Model from picture* (Pixal3D, its node's properties shown) makes the shell from the A-pose. The rig is fitted on the
   shell as today (D187–D196). Her own poses are saved as one-frame actions in her entity.
3. **Done when** the Entity tab's readiness line is complete. This is unchanged from proto02 §4.

**The street, a place.** Today a built street is a generator of its own (D143's box set, the shop-front rows of E76, the kerb of D209). In the
target, **a place's set is a scene of blocks**: boxes with sizes, each face showing a picture, plus image planes. The shop-front rows are
pictures (Picture from words, Fill to smear the joins as in E75c) on block faces. *A street with two pavements* ships as a **starter scene in
the Library** made of those blocks (G1). The author copies it and changes sizes and pictures. The kerb that went missing (E76 → D209) is then just
another block the author can see and select, not a special case in a mesh builder.

## 2. Step 2: block the shot (Clay), then draft it (Draft)

**Clay.** The shot bar's ＋ makes *2 The glance* (shot and scene together, G5), starting from the place *The street* (its set linked, not copied).

1. Drag **Nora** from the Library into the viewport. She is linked: a later change to her shell in World shows here.
2. On the timeline, drag the **Walk** action from the Library onto her row, then **Turn** after it. Her path is an object (C2), and her action strips
   follow it.
3. Key the camera at frame 0 and 60. Type the line *"Wait…"* on the Lines row and pick the voice.
4. Put the street on view layer *Plate* and Nora on *Figures*. That is the whole of today's *Layered* decision, as two settings.

The viewport *is* the clay render. The passes (depth, pose, ids, boxes) are written by the Clay engine when the draft asks for them, as Record
does today.

**Draft.** The Draft workspace opens on the same shot. Its stack is empty, so the area offers the starter graphs (*One pass*, *From a still*,
*Layered*) and the author's own groups. The author picks *Layered*:

```
👁 ▾ Figures
👁     Animate figure (Nora)     owed ▶   Wan Animate · reference Nora hero · window from boxes
👁 ▾ Plate
👁     Clip from depth           owed ▶   LTX-2.3 IC · 5 s
👁     Redraw still              owed ▶   Klein 9B · words from the shot + the place
   Render the owed ▶ ≈ 11 min
```

▶ queues three jobs, one at a time. Each item fills with its take, and the viewer wipes clay ⇄ draft.

## 3. Step 3: finalise (Post)

The Post workspace's stack starts with the draft as its bottom item, read live from Draft and never copied (D204's one-way flow).
The author adds steps over it from *＋ Add*: **Detail** (D206), **Face** on Nora (D208), **Lip-sync** for the line, **Grade**. Each is an item
with an eye, its takes, its cost. Hiding an item reverts to the stack below (D203). Keys on Grade's values or a mask go on the shot's timeline.
*Mark final ✓* pins the shot's best state as *final*.

## 4. Step 4: the episode (Episode)

*Amended to Q5.* On the episode bench (FilmCraft underneath), the author picks *1 The street*, *2 The glance* and *3 The door*. Each becomes a
movie strip. *2 The glance* has been on the bench since its animatic, for a rough cut, so it shows a dot and the author takes *Update to the
shot's newer output ▸* (Q13, Q14 as proposed). The author arranges and trims the strips, lays the music and the room tone, grades the cut, and
renders the episode (CE1–CE5, unchanged underneath).

## 5. A change upstream

The author re-makes Nora's shell in World (a better A-pose). Every shot that uses Nora marks its clay as changed. In each, the Draft stack marks
*Animate figure (Nora)* and everything above it **stale**, while the plate stays ✓. The Episode strips show a small stale dot. In each shot,
*Render the stale ▶* re-runs only Nora's items. Nothing else is re-made, and the old takes stay to compare against. On the episode bench, those
shots' strips offer the update (Q13).

## 6. Three tasks, done with no feature of their own

The tasks the author named. For each: what was built for it, what it is in the target, and what code the target needs.

### 6.1 The crowd

**Built for it:** a place's crowd clip on a face (D173), the walkers layer (D174), E77's crowd on grey, E78's two cards: 140 mentions in
`place_sets.py`, and paths only crowds use.

**In the target:**

- **Clay:** a **Scatter** object, the one general piece. It places instances of entities (here three anonymous passers from World) over an
  area or along a path, by count and seed. Each instance plays an action from a list (Walk, Walk slow) with a random offset and speed. It is
  Blender's particle or geometry-node instancing, kept simple. It scatters trees, cars or market stalls just as well. The scatter goes on
  its own view layer, *Crowd*.
- **Draft:** E77's recipe as the author's own group, *Crowd over plate*:

  ```
  Crowd · pose, depth ─▶ Redraw on grey (Klein, refs: the passers) ─▶ Clip from depth (LTX-2.3) ─▶ Matte (BiRefNet subject) ─▶ Over the plate, by depth
  ```

  E78's *two cards* is a second group beside it. Comparing them is two takes in one stack, A/B in the viewer, with no product change.
- **Saved** to the Library. The next crowded shot drags *Crowd over plate* in as a copy (Q4) and connects its *Crowd* layer.

**Code it needs:** *Scatter* (general), and *Over, by depth* if the compositor lacks it. The models' faults E77–E78 found (people changing at each
anchor, extras smearing) are still the models' faults. **The structure does not make the models better. It makes each attempt a graph the author
edits instead of a product change.**

### 6.2 A walk

**Built for it:** the walkers (D174), the in-place walkers of E78, the walk's handling in the tracks.

**In the target:** *Walk* is an **Action** in the Library (from the animation workshop, D182: downloaded CC0 clips made the author's own, or keyed by
hand). It goes on any figure as an action strip. The strip's properties are general: its range, its speed, blend in and out, *in place* (the root
motion held, which is what E78's walkers on the spot needed), follow a path. Wan Animate reads the pose pass the walk produces. The word *walk*
appears nowhere in the code.

**Code it needs:** none new. *In place* is a property of every action strip.

### 6.3 The street

**Built for it:** E74–E76's rows of shop fronts, the built street's generator, the kerb (D209), the late-entrant fix proposed after E76c.

**In the target:** a starter scene of blocks (§1). The shop fronts are pictures on faces, and the cobbles a tiling picture. The late passers-by that
failed in E76c (*the reference placed by frame 0's empty pose*) is a general fault of *Animate figure*: it must read the first frame where the
figure is **in the window**, not frame 0. That fix goes in the node and serves every figure that enters a shot late. It is the kind of fault G7
sends to a general node.

**Code it needs:** blocks with textured faces (the set builder already has them), the starter scene as data, the *Animate figure* fix.

## 7. What this shows

Three tasks that each grew their own code become **one general object (Scatter), one property (in place) and one fix to a general node.** Everything
else is content the author makes, saves, and reuses or throws away, without a D-number.
