# 01 · What loom2 does

Checked against the code at `e7121de0`, 2026-12-27.

loom2 makes storyboards, animatics and finished shots on one Windows machine with a 16 GB graphics card. Everything runs locally. A project
holds the **entities** (characters, props, places), the **story** (shots in an order, with their lines), each shot's **scene** in 3D, its
**clip**, the **finishing** of that clip, and the **cut** they end up in.

## The places

Eight tabs, in the order of the work (D261, D265). Every place has the same right column, **Properties**: tabs for what is picked, and the
Bin as a tree at the end (D217, D268).

| Tab | What it is for |
| --- | --- |
| **World** (Ctrl+1) | Characters, props and places, each with three parts: *Make* (pictures from words), *Edit*, and *Clay* (the 3D: a character's body, shell, skeleton and poses; a prop's model; a place's set). Also the project's *Look* and free *Sketches* |
| **Story** (Ctrl+2) | The shots in order, as a storyboard and as a flow with choices and jumps; each shot's description, lines and voices |
| **Clay** (Ctrl+3) | One shot at a time. *Scene*: figures, props, places, lights and cameras, keyed on a timeline. *Draft*: a node graph, also shown as a stack, that makes the shot's clip |
| **Post** (Ctrl+4) | Finishing that clip in layers, or as a graph; the finished render |
| **Frames** (Ctrl+5) | Repairs frame by frame: paint, clone, hold or replace frames, make a stretch again, correct the mouth; written back where the clip came from |
| **Episode** (Ctrl+6) | The cut: tracks, transitions, captions, sound, colour; the movie; exports for an editing program |
| **Bin** (Ctrl+7) | Every picture, clip, sound and model, filed under what it belongs to |
| **Edit** (Ctrl+8) | The layered image editor, for any picture |

Around them: ☰ (models, settings, commands), *Project ▾* (with *Start…*, a sheet of ways to begin), the command search (Ctrl+K), and a dock
with the queue and the Bin's drawer.

## The ways to each result

More than one way to a result is the design, not an accident (D259, D260).

### A picture

- from words: World › Sketches, or an entity's *Make*;
- from another picture: Edit (fill, remove, extend, change by instruction, refine, enlarge, another angle, paint by hand), variations;
- from the 3D scene: a still of the shot, or a drawn shot key;
- from a clip: a frame opened from Frames.

### An entity ready for Clay

- **A character:** a sheet of words → a hero picture and references → an A-pose picture → a 3D shell with a fitted skeleton. Poses and
  animations come from the library, from poses set by hand, or from the author's own files.
- **A prop:** a picture → a 3D model, or a model file brought in. Slower and truer in shape: four pictures, one a side — from the Bin, from
  *Make* or a quarter turn of the side beside it — cut out and framed alike, then built as one model (D282).
- **A place:** a picture → a set built to match it, or several 3D pieces put together in Clay and kept as one place (D275),
  or a picture all round, from words or painted round a photograph, whose depth becomes a 3D surface (D279). That one looks right from near
  its middle; a button puts the shot's camera there. A place's sky is made in its own tab: a picture all round from words, worn as a dome, or a
  wide one from any picture model, worn as a band; every scene that shows the place shows it (D281). A place is background only: what stands in
  it is a prop or a character (D271).

### A shot

From Story, from Clay's shot rail, from a picture, from several pictures at once (one shot each, in order), or from a clip.

### A scene in 3D

Clay's left column is the toolbox (D272): World's characters, props and places, simple shapes, pictures and lights, dragged onto any
surface. Arranging tools line things up, spread, repeat, snap and group them. Ground with a shape, paths, a sky and scattered things
are scene things too (D276); a path's and a scatter's points are dragged in the view (D285); figures walk with the ground's shape, their feet on it (D286). Any face of a shape takes a colour, a tiled picture, a picture cast from a camera, or a surface painted from words.
A shaped ground and a 3D model take a cast too, along their shape, from as many cameras as needed (D283).

### A shot's clip

Draft offers these ways as tiles. A draft can hold several side by side; the author picks which one counts (D260).

| Way | From | Good for |
| --- | --- | --- |
| *One pass* | the 3D scene | the main road: the scene's movement drives the clip |
| *From a still* | any picture | a picture that should move |
| *From a sketch* | strokes over the scene | drawing what happens |
| *From keys* | several pictures, each at its moment | exact poses, on LTX-2.3, LTX-2.5 or H3; also with the clay's depth between them (LTX-2.3) |
| *From references* | up to nine pictures of who and what it shows, named in the words | a character in a place without a scene or a still; the clip starts on none of the pictures (H3, `full` only) |
| *Layered* | the scene split into layers | each figure performed on its own, then put together |
| *Speaking* (experimental) | a still and a voiced line | a talking figure, one short window, English |
| *Empty* | nothing | building the graph by hand |

More ways: any clip in the Bin that loom2 made can be made a shot's clip; an imported film too — *Make a clip of it…*, or *For a shot ▸*, asks
which stretch, the rate, the frame and the sound, and makes the open shot's clip, a new shot, or a clip in the Bin (D287); and **several shots in one pass** (Episode › *Make in one
pass…*) makes neighbouring shots together from their keys and cuts them apart again.

### A finished shot

Post works on the draft without changing it. Steps lie over it as layers, and hiding one takes it back: *Face*, *Lip-sync*, *Detail*, *Repair*,
*Widen*, *Clean up*, *Creative*, plus adjustment layers, masks and keys. When Clay's draft changes, the bottom layers are refreshed and the
steps above are kept (D204).

### The movie

Episode assembles a cut from the story's order or from clips dragged in, then renders an MP4 or writes EDL, FCPXML and subtitle files, or a
package for DaVinci Resolve. Sound has tracks with gain, effects (VST3), width, volume and pan, and one loudness target (D127).

## The new version, beside today's

*New version* in the top bar opens it on the same project; *File › Back to today's loom2* leads back (D288). It will have three rooms, **Storyboard · Shot · Episode**, with the
Bin beside them; the Storyboard is built, the Shot room is being built, the Episode leads to today's place.

- **Sketches**: every picture of the project in its own shape, newest first, in piles if wanted. Nothing is asked of a picture. Files are brought in by a command or dropped from the Explorer: pictures, and films as .mp4, .webm or .mov.
- **Board**: the few that are kept, as **keyframes** in the order of the story, in chapters and three sizes. Each has what happens, its lines, how long it holds, notes, and a **framing**: the
  part of the picture the film sees, in the project's shape. A keyframe taken off the board keeps all of it. The board goes on paper as a PDF or as pictures.
- **Cast**: everyone and everything in the story, the same characters, props and places as today's World. One of them is seen in every keyframe they are in, side by side, above their **basis**: the few pictures the
  models are shown, in order, each with what it shows. Versions, words, colours and voice beside it. A keyframe says who is in it, and marks a member made with an older basis or older words.
- **An open picture**: the whole layered editor, with the framing over it and the board under it. Saving gives the keyframe the new picture; the old one stays among its sketches.
- **Pick a thing** in an open picture: a click, a box dragged around it or words find its outline; words find the likeliest one, or as many as are set beside them. A bar at the foot of the picture then says who it is, adds it to the cast (somebody new, a version, one more basis picture; cut out or
  with its surroundings), opens the settings for changing it or taking it out, makes it into somebody of the cast, or puts it on a layer of its own. The lasso, the brush and the quick mask lead to the same bar.
- **Redo in the picked keyframes**: a member in another version, or after a change to their basis, made again in as many keyframes as are picked, inside their outline and nowhere else. The new picture stands beside the old one until it is used.
  *Find them* looks for the outlines by words. The model, the sentence, the basis pictures and every setting of the painting are in one form.
- **The clay behind a picture**: an arrangement of today's *Clay*, through one of its cameras and in its own colours, goes along with the words as a guide or is painted over. The form says who is in it and who the words do not name yet.
  Where somebody is seen from the side or from behind, it says how many of their basis pictures show another side; one click leaves those out, another takes a picture from that very side out of their own clay. The same choice stands in the menu of a name and in *Redo*, without any clay.
  In the *Cast* somebody's own clay is turned to any side, for their basis or behind a new picture. The clay shows a model with its own hands and feet as they were made (D296). Once its joints were read from the 3D body, its own fingers, wrists and toes bend; without them they stay stiff.
- **The clay as a hold** (D307), the third way beside *a guide* and *painted over*, on a model that has a control model (Qwen-Image 2.1): its depth, its poses or the lines drawn over it keep the new picture to them, how strongly and for how much of the steps as set. The clay itself is not shown to the model, so its
  colours and its grey do not come through; who people are comes from the words and the basis pictures. Lines begin softer than the other two, so that a rough drawing becomes a photograph and not a drawing.
- **The same seed twice** (D305): where a new picture goes on from one that was made with the same seed at the same size, and the model would burn it (Qwen-Image 2.1), a line beside *Make* names that picture, with *another seed* in one click. In the changes of an open picture too.
- **A keyframe's own clay** (D300): an open keyframe has a switch, *Picture · Clay · Both*. The clay begins in one of several ways: *Read from the picture* finds everybody in it with their pose, where they stand and the camera, and lets the
  author say who is who before anything is made; *Who is in the picture* goes by the outlines; or a copy of another keyframe's, a place's set, a scene of today's Clay, or empty. People, things, ground, sky and lights are then moved in the room itself, and
  *Both* lays the picture over what the clay's camera sees. *Pose from the picture* gives one figure one person's pose. *Draw over it…* puts it behind the next picture, and the words and the model the keyframe was made with come back with a click. Neither changes the other by itself.
- **The clay of the cast** (D300): a member of the cast has a switch, *Pictures · Clay*. With *Clay* their 3D stands in the middle and its parts at the right, in the order they are made: a character's standing pictures, sizes, 3D body, skeleton and poses (the skeleton is read from the 3D body itself, right after it is made or when asked, and corrected by hand in two views, fingers and feet too: D316); a prop's 3D model, from one picture,
  from its four sides or from a file; a place's set, from a picture or laid out of blocks, the picture all round it, and its sky. Every part says what it has or needs, each button starts one job, and its settings are folded beside it. The records are the ones today's World uses.
- **A picture on its place** (D300): with a place picked in a keyframe's clay, *Cast a picture on it* lays the keyframe's picture, or another one, on the walls, the ground, the blocks and the pieces, as that camera sees them. Whoever stands in it is left out. It is kept with the place, listed in the *Cast*, and can be
  taken off again; what was under it comes back. A place, a prop or a person, as any camera sees them, can be taken into their basis in one click, so another side of a place is drawn from the same walls. The form of the clay behind a picture says how much of what the camera sees has no picture on it yet, because a model can paint that grey as it is;
  a button opens the place as that camera sees it with its grey picked, ready to be painted and cast back. *Select the plain grey* does the same in any open picture (D311).
- **The look**: words, pictures, LoRA files and a grade under one name, in the *Cast* under the people; as many as wanted, one of them the board's. New pictures get its words and its LoRA files, and each part can be left out of one picture. Its pictures are for the author; a tick shows them to the models too, which then often take the place in them along with the light (D297).
  The grade is the editor's own adjustments and lies over the board without changing a picture. A keyframe can have another look, or none. *Redo in this look* makes the picked keyframes again as whole pictures, beside the old ones until they are used.
- **Count the people**: a picture that shows more people than its words name gets a small note, for picked pictures or for every new one. In the *Image* menu and on a picture's right click. Nothing is changed by it.
- **Runs** (D302): every press of *Make* with other fields stays as one small picture beside the selector, for each of the four kinds. A click brings all fields back as they were; it can be named, kept in front or taken off the row, and *All of them* shows every one with its words, model and time.
- **What the model is told for a name** (D302): the name, *the place in image 3*, or words of one's own, and colours as words or as codes, chosen at the name. A place starts without its name, because models painted it as a sign. *With its picture's seed* sets the seed, model and shape a place's picture was made with, and the place stays as it is there.
  The words about somebody can be left out of one picture, their name and pictures kept (D311). In a change by words, *with image 1's seed* keeps what the words do not speak of where it is, on a model that does not burn on the same seed.
- **Making**: a band at the foot. Folded, it is a selector: *Picture, Place, Character, Prop*. Open, it has three columns of one height that scroll by themselves: the prompt; the model with its sampling, the size and how many; and everything else in parts
  that fold (basis pictures above a small Bin, the look, the clay behind it). Each of the four keeps its own words, basis pictures, shape and settings. The camera, the light and the style are fields of the *Tree* prompt. `@` in the words names
  somebody of the cast: a row at the basis pictures shows the version and which of theirs go along, each can be left out. When the pictures are too many for the card, the band says so and offers to read them smaller.
- **The Shot room** (D304): keyframes that stand side by side on the board are made into a shot. Each stands at its moment on a timeline and is moved there with the mouse or by its seconds; the shot has a length and a rate, and is played with each keyframe held for its time. The board and the shot do not change each other by themselves.
  *From the keyframes* is the first way to a clip: each keyframe is held at its moment, as strongly as wanted, and the model makes what happens between them, with words for the whole clip and for the time after each keyframe, on any of the models that hold pictures. Every clip stays among the shot's *takes* with the settings it was made with; one can be picked for the shot, and one made before a keyframe was changed says so.
  *From one keyframe* begins with one and can end on another picture, or make a camera move on the model that has them; *From pictures of the cast* holds no keyframe and is given pictures of who is in it; *A film of one's own* needs no model. A frame of a clip can be kept as a picture.
  The shot can have a clay that moves: one scene as long as the shot, begun out of its keyframes' clay or empty. What each keyframe's clay has stands at its moment as keys, somebody who is in several is one figure, and everything goes from one to the next. Keys, curves, motions, ways to walk, posing and the camera are worked on under the same timeline, with one Undo for the clay and the times. A keyframe's clay changed later is said and taken in again by a click. A moment of it can stand behind a new picture, and it can be recorded as a film.
  The timeline plays forwards and backwards, at full, half and quarter speed, and goes one frame on or back; the clay, the keyframes or the clip follow the playhead where they stand, there is no second player (D313). Somebody in the clay is moved by 52 joints, collarbones, wrists, every finger, ankles and the balls of the feet among them, and a key holds only the joints that were moved, the part of the body they are in, or everything, as chosen beside *Key* (D315): an arm raised half way leaves the walk of the rest alone. The parts that have keys get rows of their own under somebody's, and a part's keys are moved, copied and taken away by themselves. A joint's three curves say what they do, *up and down*, *forward and back*, *twist* for a shoulder, and the joint goes where they go (*Calm curves*, D318); a handle stops at how far the joint goes, a limit that is pulled, typed or switched off. Somebody who was moved before goes as they did until it is ticked for them. Motions lie over one another in rows (D315, S4): somebody walks as a file has it, an arm and then a hand are moved over that by motions with keys of their own, and the upper row wins on the joints it moves. What a motion moves, in the place of what is below or on top of it, how strongly, its ways in and out and its row stand in *Motions* once its bar is clicked; a joint turned while the playhead is on a motion becomes that motion's key. Keys become a motion and a motion keys, and the free motions bring their fingers when asked. The *openpose* of everybody in the clay can be shown live, over the clay, on black or over the keyframe's picture: it is what a model that follows poses is given. A keyframe's own clay has it too.
  *From the clay's movement* makes a clip that follows the depth or the poses of that clay: on Wan Fun Control, Wan Animate, LTX-2.3 or LTX-2.5 for the poses, on LTX-2.3 or Wan Fun Control for the depth, each with all its settings. The LTX models can hold every keyframe at its moment, as strongly as wanted; the Wan models know the first only, and the form says so. It shows the first keyframe under the clay's openpose before anything is made, for a model keeps to its first picture; *Move the clay* and *A picture in this pose…* stand below it. What a finished clip followed can stand beside it at the same moment, and the openpose can lie over the clip (S3b). Lines drawn over the clay by hand can stand behind a new picture too, alone or with the clay.
  *Open as a graph* shows the shot's ways as the steps they are made of. Steps can be added, joined, made one at a time and taken out again: a clip can begin with one image of another, or go on from its end.
- **Walls seen from behind** are left out of a place in a clay from the start, so that a camera outside looks into the room; each place has it as a setting (D308).
- **Info** (D303): a tab at the right on the Sketches, the board, in the Cast and in an open picture says how the picked picture or 3D model was made: its words as they were typed and as the model got them, the model, the seed, the size, the pictures it was made from
  and who they show, its look, the clay behind it, and in one fold every other setting with the value that ran. What loom2 did not make says where it came from. The words and the seed can be copied, a picture it was made from gone to and back, and *More like this* fills the band.
- **A picture looked at large**: a small icon in its corner, in the Bin too, opens it over the room, with zoom, moving, the one before and after, and its *Info*; or in a window of its own.
- **A picture edited**: the pencil beside that icon, a double click, or *Edit* in the large look opens it with its tools at the left, all of them as icons, its layers, and the form for changing a part with a model; that form takes its basis pictures from the same small Bin as the band (D301).
- **Take apart** (D306), among the changes of an open picture: the picture, or one layer of it, becomes a group of layers, the place at the bottom with what stood behind everybody painted in, and each person or thing above it. They have the picture's own size and sharpness. How many, the size the model works at, words, steps, guidance, seeds and
  how the edges are taken are all in the form. In today's Edit too.
- **Another angle, any side** (D305): beside the quarter turns, a ring of twelve directions and four heights, or a close-up, with a model that has them. For people and things; a whole place comes out as another place. In an open picture, *Angle* is a kind of change like the others (D314): it takes the picture as it shows, all its layers together, saves it first, and makes a picture of its own.
- **Several results of one change** stand side by side as small pictures over the open one (D314). A click shows another; the one that shows counts, the others stay hidden in the layers. Nothing has to be chosen; they can be closed, called back (*Make*, *What was made*), or all but one taken out.
- **Refine with every setting** (D305): steps, guidance, what should not be in it, the fast way, sampler and scheduler, for every model that refines. An empty field shows the model's own value.
- **The menu bar** holds every command; one that cannot be used now is grey and says why.
- **Weights that are missing** are a small icon with their number at the right end of the top line; a click shows them (D312). A bar under it is only for what needs something done now: a fault, a paused queue, a full drive.

## What it does not do

- No cloud: no picture or word leaves the machine.
- No ready-made scenes or one-click results (D269): tools, with their settings in reach.
- No training on screen: the server can still train a LoRA, but the interface lost its door to it with the new shell (D157). LoRA files can be used.
