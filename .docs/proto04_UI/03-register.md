<!-- markdownlint-disable MD013 MD033 -->
# 03 · The register: WF1–WF26

Each item: **where**, what happens, **why it matters for workflows**, **fix** (the wave in [04](04-proposal.md) §4). Ranked: **high** — a route to a
result is broken, hidden or missing; **medium** — a route works but is hard to find or misleads; **low** — friction.

## High

**WF1 · No starting point.** An empty project opens on World with *No character yet ▾* and *Pick or make one in the header*; every other place says
*Pick a shot on the rail*, *No session yet*, *no cut open*, *Nothing here* ([00-empty-*](img/)). The first things a person would do are in four
places: a picture from words (World › Sketches, the pen icon at the foot of World's rail, unlabelled), bringing files in (Bin › the upload icon),
a new shot (Story's *＋ New shot*, Clay's rail ＋), a new entity (World's header icon). *Why:* the more ways there are, the more a person needs
to see them; today the first screen shows none. *Fix:* a **Start** surface — WD3.

**WF2 · Routes into a hidden mode, and one dead end.** Process is hidden unless Settings › Clay › *show Process* is ticked (K3d; the author's
default). Still pointing at it: the Bin drawer's *Set as the start frame (Clay › Process)*, *Use as the end frame (Clay › Process)*, a video's
*Play in Clay › Process* (`ui2/bin/verbs.ts`); Story's *Make clip in Animate*, *Make clip on the stage (Animate)*, *Open in Performance*, *To
Performance ▸*, *To Final ▸*, *Perform the owed layers ▶*; Episode's *No shot has an output yet — Clay › Process makes them* and *No clips …
— Clay › Process makes them*; Post's *no draft yet — Clay › Process makes it*. With Process hidden `shownMode` lands them on Draft
(`clayStore.ts:140, 264`) and the start frame they set is not on screen. *Animate from an image* (search) opens the Bin and says *Set as the
start frame in its right-click menu* — the Bin layer's menu has no such entry ([71](img/71-bin-tile-menu.png)); from World it did not leave World
([57](img/57-animate-from-an-image-lands.png)). *Why:* the image-to-video route looks absent. *Fix:* re-point every one to Draft's *From a
still* with the picture set as the still, rename — WD0; decide Process's end — UQ5.

**WF3 · *Make frame in Image* lands on the wrong screen.** Story's shot and Flow menus, from a Clay shot: World opens at what it last showed (here
Mara › Clay › Bench), toast *Generate for Quay at dusk · v1 — the results come back as its takes*, no make column in sight
([55](img/55-story-make-frame-lands.png)). `makeFrameFor` (`suites/story/makeFor.ts:108`) navigates to the `generate` suite, which World maps
to its layer without choosing a rail or a mode. *Why:* it is the one built picture-first route into a shot. *Fix:* open a make column for the
shot (Sketches' column with the shot's context, or the shot's own Render › Still with a "words only" model card), name it *Make the shot's still
from words* — WD0.

**WF4 · A thing's verbs depend on where it is clicked.** One picture: Bin layer 16 entries ([71](img/71-bin-tile-menu.png)); an entity's bin 11, none
of *Upscale*, *New angle*, *Make a 3D prop*, *Variations*, *Open in Frames* ([12](img/12-world-tile-menu.png)); Sketches 4 — *Prototype a
character / prop / place*, *Trash* — not even *Open in Edit* ([22](img/22-world-sketches-tile-menu.png)); the Dock's drawer inside Clay 22, with
*Open in Edit* twice ([87](img/87-dock-bin-tile-menu.png)). Story's storyboard card has 5 verbs, the Flow node of the same shot 19, the Clay rail's
chip 4. *Why:* a route learnt in one place is not there in the next; diversity becomes luck. *Fix:* **one menu per kind of thing** (picture, clip,
3D model, entity, shot, take), the place's likely verb first, the rest the same everywhere — WD1.

**WF5 · A picture cannot start a shot.** Missing doors: a Bin picture → *the still of ‹shot›*, → *a key of ‹shot› at the playhead*, → *a new shot
from it*; several pictures → *shots from these, in order* (a storyboard from drawings). A key's pictures are only drawn from its clay or edited
(`StageParts.tsx:1328`); D197 §4 says every clip in a shot starts from its clay. The code bends that already: *Make frame in Image* (WF3), Process's
*Use as the shot's clip* / *Make a shot from this clip…*, Episode's lanes take any clip. *Why:* the picture-first and storyboard-first workflows,
the most common in pre-production, have no door. *Fix:* UQ2, then WD2.

## Medium

**WF6 · Names of places that no longer exist.** 20 commands: *Make frame in Image* ×2, *Make clip in Animate* ×2, *Make clip on the stage
(Animate)*, *The final shot (Animate)*, *Open in Performance*, *To Performance ▸*, *To Final ▸*, *Animate*, *The stage's clip (Performance · Stage
clip)*, *The final shot (Performance · Final shot)*, *Apply in Image*, *Expand in Image…*, *Use as a subject in Image*, *Use in Image*, *Play the
test in Animate*, *Delete the LoRA*, *Delete profile*, *Animate from an image*. Visible text: Story's shot header *performance · Layered · no take
yet [takes ▸] · final … [Post ▸] · animatic* ([50](img/50-story.png)); the storyboard dots' tooltip *Clay · Performance · Final*; Episode's Finals
tooltip *… open it in Story* (it opens Post). *Fix:* today's names (Draft, Post, World › Make), and a check that fails on a retired place name in a
label or a visible string (as J26's `var()` check) — WD0.

**WF7 · The tabs are not in the order of the work.** World · Clay · Post · Frames · Story · Episode · Bin; keys Ctrl+1 2 3 7 4 5 6. Story — where
shots are created, ordered, given lines and a place — is fifth, after Post. A writer or storyboard artist starts in the fifth tab. *Fix:* UQ1, WD3.

**WF8 · One shot, three benches, three headers.** A shot's Draft opens in Clay › Draft and in Story › (double-click) › Draft; its Post graph in Post ›
Graph and Story › Post. Clay's header: *1 · Quay at dusk ▾ · Scene · Process · Draft · Post ▸*; Story's: *description · lines · scene · cast ·
performance · final · animatic* with *Open in Clay ▸*; Post's: *◂ Clay · Composition · Graph*. Many doors are good; each door shows a different
room. *Fix:* one shot header component wherever a shot is open; Story's inside view keeps the crumbs and *Open in Clay ▸* — WD1.

**WF9 · Five names for a shot's result.** *draft*, *final* (*Final — no final for this shot yet*), *composition* (*No composition open*), *Post
graph*, *output* (Story's shot level), *Finals* (Episode). Post's column says *DRAFT · No draft here yet* while the shot has a Draft graph (not yet
run) ([40](img/40-post.png)). *Fix:* a word sheet — Draft (Clay's clip), Post (the finishing), the shot's **output** (what Episode takes) — and
Post's empty state naming what is missing ("the draft is not made yet — *Render the stale ▶* in Clay › Draft") — WD0.

**WF10 · Frames cannot start anything.** The tab shows *Sessions · No session yet · No session open* ([45](img/45-frames.png)); a session starts only
from a Bin clip, a Draft node or a Post layer (*Open in Frames*). *Fix:* *Open a clip…* in Frames (the shots' drafts and outputs, the Bin's clips) —
WD4.

**WF11 · A second way into a draft is built by hand.** *(Reworded 2026-12-18 after the author's question.)* A shot's Draft is one graph, and
that graph already holds alternatives: branches side by side, every take of a node kept with *Pick this take*, and *Use as the graph's output*
choosing which branch Post reads. The gap is only the door. The starters show only while the shot has no draft (`clayCommands.ts:56–73`,
`when: !draft_graph_id`), and *From keys* replaces the draft (the old graph stays among the project's graphs). So adding *From keys* beside an
existing *One pass* means placing its nodes one by one. *Why:* trying a second way is the heart of workflow diversity. *Fix:* UQ3, then WD2.

**WF12 · The starters are a sentence of buttons.** *No draft yet — make one: One pass · From a still · From a sketch · From keys · From keys, with
the clay's depth · Layered · Empty* ([36](img/36-clay-shot-draft-none.png)); what each needs and gives is only in its tooltip; *From keys* and *…with
the clay's depth* are greyed with no reason on screen (they need shot keys). *Fix:* starter tiles, each with its needs as ✓ / ✗ chips (*a scene ✓ ·
keys ✗ — Shot key on the timeline*), the cost, and a ▶ — WD2.

**WF13 · Four names for "an entity from a picture".** Bin *Make an entity from it ▸* / *Add to World ▸*; Sketches *Prototype a character*; a Clay
figure *Prototype ▸ a draft entity*; a Clay set *Make it a World place…*. D255 renamed the Bin's, the rest kept theirs. *Fix:* one name — WD0.

**WF14 · Name collisions.** *Another angle* (a new shot on a copy of the scene) and *New angle…* (a new view of a picture); *Mark final* ×3 (an entity
version, a shot in Story, a shot in Post); 4 commands labelled *Clay*, 3 *Post*, 2 *Process*; *Open in Edit* twice in the Dock drawer's menu. *Fix:*
*Another angle* → *A shot from another camera*; *New angle…* → *The picture from another angle…*; one *Mark the shot final* — WD0.

**WF15 · The command search finds only what this place reaches.** Typing *make* in World finds *Make the Post graph* and *Make it a graph…* — not
*New shot*, *Make sketches*, *Give Mara a look*, *New entity* ([81](img/81-palette-make.png)). *Why:* the search is the natural "do anything from
anywhere" door. *Fix:* a second group *in other places* whose entries go there and run — WD4.

**WF16 · Clay with no shot open.** Clay opens on *No shot open* even when the project has shots, and its Properties column falls into a 48 px strip
in the bottom-left corner (*Pro… / Nothin selecte*) ([00-empty-clay](img/00-empty-clay.png)). *Fix:* open the first shot of the route (or the last one opened); give Properties its column — WD0.

## Low

**WF17 · Story's shot ledger.** Properties shows the shot twice (*Shot · The ferry horn* … then again *Shot · The ferry horn · The shot · open*), the
source as *camera cam_0b3f0d4c · rev 0*; the header's *Copy to…* and *Open in Clay ▸* wrap at 1600 px ([50](img/50-story.png)). *Fix:* WD0.

**WF18 · Four status vocabularies.** Flow nodes: chips *frame · stage · clip · approved*; storyboard cards: three dots; World: ✓ ○ –; Episode's
Finals: ✓ ○ ! ◐; Story's shot level: *made · stale · not made · none*. *Fix:* one set of states and marks (made ✓, stale !, owed ○, running ◐,
optional –) — WD0.

**WF19 · A shot's place does not reach its scene.** *Quay at dusk* is set *where: The quay*; Clay opens it on *Empty stage — add a set …*
([32](img/32-clay-shot-scene.png)) with no *Lay The quay's set* (or *Build The quay's set in World ▸* while it has none). *Fix:* the empty stage
offers the shot's place first — WD2.

**WF20 · Leftovers in World's entity menu.** *Use as a subject in Image*, *Expand in Image…*, *Use in Image*, *Delete the LoRA* (D157 took LoRA
training out), *Delete profile* beside *New entity…* ([11](img/11-world-entity-menu.png)). *Fix:* WD0.

**WF21 · The beats have no place.** `story.world.addBeat`, *Make a Flow node from this beat*, *Make the Flow from the spine…* are registered and
mounted nowhere since D255 removed Story's world panel; *Notes…* keeps only the synopsis. *Fix:* the beats as a list in Project ▾ › *Notes…*
with *Make the Flow from the beats ▶* — WD3 (or retire the commands; UQ6).

**WF22 · Sketches is the last place without Properties.** Its right column is its own `aside` (*Pick a sketch*); the make column showed a scene
link to *The quay v1* that was not set in Sketches (from another make context; not traced) ([21](img/21-world-sketches.png)). *Fix:* WD1.

**WF23 · The image editor has no door of its own.** A 159-command editor is World's *Edit* mode on an entity's picture, or a free Edit reached by
☰ › *New document…* or a Bin tile's *Open in Edit*. Fine for a picture of an entity, hidden for a free one. *Fix:* UQ7.

**WF24 · Text blocks as empty states (rule 11).** Process: *set a start frame (a picture's Set as the start frame in the Bin, or drop it on the start
slot in Process › From the still), write the motion, Animate ▶* ([56](img/56-story-make-clip-lands.png)); Clay's library header *your animations,
the project's, the downloaded clips*; Episode's three *open a cut first* lines. *Fix:* a few words and a ? — WD0.

**WF25 · Sizes that disagree on screen.** After *One pass*: *Passes rendered for Camera 1 at 1280×720* and *Depth sequence rendered: 113 frames at
1024×576* while the shot says 1920×1080 and 0–119 ([37](img/37-clay-shot-draft-made.png)). They are the Draft tier (D18), not errors; the toasts
do not say so. *Fix:* "at the draft size 1280×720" — WD0.

**WF26 · The queue does not say what is being made.** A row reads *kind · model id · seed* ([80](img/80-dock.png)); the shot or entity, a thumbnail
of the result and the place are behind *Go to origin*. *Fix:* "Mara · a look · Klein 9B" with the result's thumbnail — WD4.

## Counts

5 high, 11 medium, 10 low. Routes broken, hidden or without a door: WF2, WF3, WF5, WF10, WF21. Two need the author before they are built:
WF5 (UQ2) and WF11 (UQ3).
