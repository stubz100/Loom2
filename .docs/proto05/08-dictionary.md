<!-- markdownlint-disable MD013 -->
# 08 · The dictionary

What each word means in the new version, on screen, in tooltips and in these documents. The author asked for it (2026-12-28). **One word for one thing, one
thing for one word.** A test refuses the retired words in labels ([03 §1](03-the-rooms.md), rule 7).

Three words are the author's own, taken from how they describe the work: *keyframe*, *basis*, *Bin*.

## 1. Pictures and the story

| Word | Means | Not |
| --- | --- | --- |
| **Picture** | any still image, of any shape and size, with its layers | |
| **Sketch** | a picture that is not on the board. Made fast, many of them, most never used. It owes nothing: no name, no home | a rough drawing only: a finished picture is a sketch too, until it is kept |
| **Keyframe** | a picture **kept for the story**. It has a place on the board, a framing, what happens, its lines, and how long it holds | a mark on an animation track: that is a *key* |
| **Take apart** | a picture, or one layer of it, becomes a group of layers: the place at the bottom with what stood behind everybody painted in, and each person or thing above it (D306) | *Pick a thing*, which finds one outline by a click |
| **Keep** / **Take off** | a sketch becomes a keyframe / goes back to being a sketch. Nothing is lost either way | |
| **Run** | one press of *Make*, or several with the same fields: words, basis pictures, model and settings. Kept as a small picture beside the selector; a click brings the fields back | the pictures it made |
| **Framing** | the part of a keyframe's picture that the film shows, always in the project's format (16:9). Moved and sized by hand | the picture itself, which keeps its own shape |
| **Board** | the keyframes in the order of the story | |
| **Chapter** | a named run of keyframes on the board | |
| **Line** | words spoken in a keyframe, and who speaks them | |

## 2. The cast, and what keeps it the same

| Word | Means | Not |
| --- | --- | --- |
| **Cast** | the characters, props and places of the project | |
| **Character · Prop · Place** | what is alive and moves · a thing · the background only (the author's rule, D271) | |
| **Version** | one state of a member of the cast: *Mara, raincoat* | |
| **Look** | the style of the whole board: words, a picture, LoRA files, a colour grade | the appearance of one character |
| **Basis** | the few **accurate pictures** a member of the cast is drawn from. Chosen by hand | every picture the member is in |
| **Guide** | a picture made from the clay that tells the model where things stand | a *hold* |
| **Hold** | the clay's depth, its poses or the lines drawn over it keep a picture to them while the model paints; the clay itself, its colours and its grey, is not shown to the model (D307) | a *guide*, which the model looks at and paints from freely |
| **Side by side** | one member cut out of every keyframe they are in, in a row | |
| **Redo** | make one member again inside its outline; the rest of the keyframe stays | |
| **Who is in it** | the members of the cast in one picture. Said by the author, or known because the picture was made with their name | what a program guesses |
| **Older** | a picture made from a basis picture that is no longer used, or with words that have changed since. Only a mark: nothing is changed by itself | wrong |

## 3. Clay

| Word | Means | Not |
| --- | --- | --- |
| **Clay** | everything in 3D | a step everybody goes through |
| **Body · Model · Set** | the clay of a character · of a prop · of a place. Together: *clay assets* | |
| **3D body · 3D model** | the same two in full, where *body* or *model* alone could mean something else: a person's body, a model that makes pictures | |
| **Standing picture** | a character's whole figure on a plain ground, from the front, from behind or from the side: what their sizes are read from and their 3D body is made from | a basis picture: that shows a model who they are |
| **Skeleton** | the 52 joints somebody bends by, and what hangs on what. It is read from their own 3D body and corrected by hand (D316) | the 3D body, which is the surface; the *sizes*, which are read from the picture |
| **Surface** | how the cloth and skin of a 3D body follow its joints | |
| **3D view** | the middle of the screen, where clay is looked at and moved | |
| **Cast on** | laid onto clay from where its camera stood, as a projector would: a picture on a set | the *Cast*, who is in the story |
| **Arrangement** | one camera, and where everybody stands and how, for one keyframe. It does not move | |

## 4. Movement and film

| Word | Means | Not |
| --- | --- | --- |
| **Shot** | one or more neighbouring keyframes with time | |
| **Key** | a mark on a track: at this moment, this value. Somebody's key holds the joints that were moved, a part of the body, or everything (D315) | a picture |
| **Track** | one line of the timeline: a camera, a figure, the clip, a finishing step | |
| **Motion** | a recorded or drawn movement of a figure, such as a walk | |
| **Openpose** | the joints of everybody in the clay drawn as coloured lines and dots, body, hands and feet: what the models that follow poses are shown. One look of the same clay, never a skeleton of its own (D313, D315) | a *pose*, which is how somebody in the clay stands |
| **Clip** | moving pictures made for a shot, by a model or from a film | |
| **Take** | one result of making a clip. Takes are kept, one is used | a result of making a picture: that is a sketch |
| **Finishing** | tracks above the clip that change it: face, detail, lip-sync, colour | |
| **Frame** | one single image of a clip | a storyboard picture; the *framing* |
| **Frame fix** | a repair on one frame or a few | |
| **Episode** | the shots in order with sound: the film | |
| **Strip** | one piece on the Episode's timeline | |

## 5. Around it

| Word | Means |
| --- | --- |
| **Room** | Storyboard, Shot, Episode |
| **Bin** | everything the project holds, in one place: pictures, clips, sounds, models |
| **Info** | how one picture or 3D model was made: its words, model, seed, settings and what it was made from |
| **Make** | run a model. The model and the time stand beside the button |
| **Band** | the strip at the foot of the Storyboard room where pictures are made: a selector when folded, three columns when open (D298). In older pages: *the making bar* |
| **Queue** | what waits for the graphics card, one job at a time |

## 6. Words that go

| Retired | Say instead |
| --- | --- |
| panel, still, frame (for a picture), shot key, storyboard card | keyframe |
| try, scrap, candidate, variation, idea | sketch |
| hero, reference, role, reference set | basis |
| entity, profile, asset (on screen) | the thing's own name, or *member of the cast* |
| stage, scene, blocking | clay, arrangement |
| clay pass, depth pass, guide video | guide |
| shell | 3D body |
| animation reference | standing picture |
| bench | 3D view |
| bake (a picture onto a set) | cast on |
| draft, composition, final, output | clip, take, finishing |
| performance, process, Post, Frames | finishing, frame fix |
| World, Flow | Storyboard, Cast |

Inside the code and the files on disk the old names stay where changing them would only cost time. The dictionary is for what a person reads.

**Two words to watch.** Other programs, EffectCraft and FilmCraft among them, say *keyframe* for a mark on a track. Here that is always a *key*. And today's app uses *Sketches* for a
page and for a drawing over the 3D scene; the drawing is called *drawing* from now on.
