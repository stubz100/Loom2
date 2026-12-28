<!-- markdownlint-disable MD013 -->
# 01 · The app today, seen from a first storyboard

Written before the [dictionary](08-dictionary.md): *panel* here is what the new version calls a *keyframe*.

## 1. What the author's own project shows

`stubz001`, made between 11 and 20 December, read without changing it:

| It holds | Count |
| --- | --- |
| Pictures of a character standing in an A-pose, front or back | 7 |
| Pictures tried for a place | 5 |
| Painted faces of a place's 3D set | 10 |
| 3D models: a character's shell and a set | 2 |
| Shots | 1, named "Shot 1", with no picture and no scene |
| Storyboard pictures, clips, finished shots, cuts | **0** |

Everything made so far is a part of something. Nothing made so far is the story. That is what the app asks for first.

## 2. A walk: "I want to draw my first storyboard panel"

An empty project, the shortest way there is.

| Step | What the person sees | What goes wrong |
| --- | --- | --- |
| 1 | *Start*, a sheet with ten tiles ([picture](img/e1-empty-start.png)) | none of them says storyboard. *A picture from words*, *A character*, *A place*, *A prop*, four kinds of shot |
| 2 | *A picture from words* opens World › Sketches ([picture](img/e2-picture-from-words.png)) | 50 controls in sight, 114 with scrolling: a prompt as a tree, ten reference slots, a look. The page is for free sketches, apart from the story |
| 3 | Four pictures arrive ([picture](img/e6-sketch-menu.png)) | what to do next is in a right-click menu of 20 entries. The first three ask whether it is a character, a prop or a place. The storyboard is entry 15, *For a shot ▸ A new shot from it* |
| 4 | The person lands in **Clay › Draft** ([picture](img/e7-lands-in-draft.png)) | they asked for a panel and got nine ways to make a video |
| 5 | They look for it and open *Story* ([picture](img/e8-story-one-shot.png)) | the panel is a small tile in a strip. The room is given to a node canvas, variables and shot templates |

The shot was given a 3D scene, a draft marked *Layered*, a line for Post and one for an animatic. The person asked for none of them.
For the second panel they go back to World, to Sketches, and start over: three places for each panel.

![A new shot lands on nine ways to make a clip](img/e7-lands-in-draft.png)

## 3. Why people get lost

Each finding has a number so that later work can name it.

| # | Finding | Seen in |
| --- | --- | --- |
| **B1** | **There is no storyboard.** The word is used for a strip 120 pixels high above a node canvas. No screen shows the pictures of the story large and in order | [Story](img/t2-story.png) |
| **B2** | **The order of work is upside down.** World comes first: a character needs a picture, references, an A-pose, a body and a shell. Its list reads "5 to go" before any picture of the story exists | [World › Clay](img/t1c-world-clay.png) |
| **B3** | **Every picture must belong to something.** A picture is a hero, a reference, a candidate, a set picture, a shot's still or a sketch. There is no place for trying things, where most of them are thrown away | the menu in step 3 |
| **B4** | **A picture cannot be taken apart.** One can be *made into* a character as a whole. Nothing says "this woman, here, in this picture is Mara". The selecting tools exist, in Edit, and do not lead to World | |
| **B5** | **The rooms are the tools, not the work.** Eight tabs: World, Story, Clay, Post, Frames, Episode, Bin, Edit. One shot is spread over Story, Clay › Scene, Clay › Draft, Post and Frames, each with its own columns, and three timelines (Clay, Post, Frames) for the same seconds | the tabs |
| **B6** | **The image editor is the last tab and stands apart.** With nothing open it still shows 85 controls, the brush's twice. The story, the cast and the clay are not in it | [Edit](img/t8-edit.png) |
| **B7** | **The way on is in right-click menus.** Of 717 commands 477 are in one, and 45 only there. A figure's menu in Clay has 31 entries, 14 of them grey. There is no menu bar to read through | [the menu](img/t3c-clay-menu.png) |
| **B8** | **Too many words for one thing.** Still, frame, key, picture, sketch, candidate, hero, reference; draft, take, clip, composition, final, output | everywhere |
| **B9** | **Consistency is work the person must remember.** The app knows which character a figure is bound to. It cannot show all pictures of Mara side by side, or say which were made before she changed | |
| **B10** | **Clay is a road, not a companion.** It was the only way to a shot (D197), then the main one (D259). It starts empty, so it is work before there is a picture. As a still *behind* a picture it would be help | [Clay](img/t3-clay-scene.png) |

**Why the last review did not cure this.** proto04_UI (WF1–WF26, all built) asked how each result can be reached and opened more doors. It
kept the eight places and the order in which they expect the work. More doors into the wrong first room do not help a person who is lost.

## 4. What is good and stays

- **The tools themselves.** Picture models, the layered editor, the 3D scene, clips from keys, Post's steps, frame repairs and the cut all work and
  are tested. 1311 server tests, 1123 interface tests and 165 scenarios guard them.
- **Everything is a command**, so a menu bar can be filled from the list there is.
- **Every setting is declared once** and can be shown wherever it is needed (D210, D269).
- **How a thing was made is written when it is made.** Consistency can be built on that.
- **Shot keys (D246)**: pictures held at moments of a shot. They are nearly what a panel needs to be.

## 5. What the three neighbours do that loom2 does not

| | PhotoCraft | EffectCraft | FilmCraft |
| --- | --- | --- | --- |
| The middle | the picture, nearly the whole screen | the frame above its timeline | the frame above its timeline |
| The left edge | one narrow column of tools | what the project holds | what the project holds |
| Above the picture | the chosen tool's options, one line | the tools | places to work: Import, Edit, Export |
| The right edge | what is picked, then the layers | what is picked | what is picked |
| Everything else | a menu bar with plain names | a menu bar | a menu bar |

All three keep one thing in the middle and gather the tools around it. Storyboard programs do the same with the board itself:

- Toon Boom's Storyboard Pro: "A scene is composed of one or several panels", and
  [in live action such a scene is called a shot](https://docs.toonboom.com/help/storyboard-pro-22/storyboard/structure/about-storyboard-structure.html).
- LTX Studio, by a competitor's review (not tried here): its Elements system
  ["extracts recurring characters, objects, and locations from the generated storyboard frames"](https://lumalabs.ai/news/ltx-studio-review)
  and they become reusable.

So the author's order, pictures first and the cast out of them, is a known way in this trade. loom2's own part would be the clay behind each picture,
and doing all of it on one's own machine.
