<!-- markdownlint-disable MD013 -->
# 02 · Blender's structure: what the article shows, and what lies beneath it

Written 2026-11-29. The article (XDA, *This open-source tool combines Photoshop, Premiere Pro and After Effects*, 2026-11-27) was read in full. §2
is from Blender's own design, from knowledge and not from the article. Version details are left out on purpose: the structure has been stable since
Blender 2.8 (2019).

## 1. What the article describes

The author of the article replaced three Adobe apps with three of Blender's **workspaces**:

| Replaces | Blender workspace | How the article puts it |
| --- | --- | --- |
| Photoshop | **Compositing** | node-based, not layer-based: *"each effect creates its own node, and you can stack them however you like between the image and the output view"*; colour, keying, masks, alpha, Z depth; *"not non-destructive like"* the UV editor, so Compositing is the choice |
| Premiere Pro | **Video Editing** (the sequencer, VSE) | *"media on the top-left, timeline at the bottom, viewer in the middle, and effects on the right"*; cuts, transitions, text, masks; adjustments keyframed; it *"integrates with the other workspaces"*, a 3D render can be put in the edit |
| After Effects | **Geometry Nodes** (+ the compositor) | procedural motion graphics: *"I can control all my elements with a few sliders"*, keyframed, rendered as video |

**Its claims:** one app; **one keyframe system** across image, video and motion; non-destructive nodes give *"a little more control"*.
**Its caveats:** *"a learning curve, especially if you're used to layer-based editing"*; nodes *"take some getting used to"*; Z depth needs setting
up by hand. The article says nothing about speed or stability.

What makes this work is not the three workspaces. It is that **they are three views of one file with one data model**: the edit can hold the 3D
scene, the compositor reads the render, and the keys behave the same everywhere.

## 2. Beneath the workspaces

### 2.1 Data-blocks

Everything in a `.blend` is a **data-block** of a known kind: Scene, Object, Mesh, Armature, Action, Material, Image, Movie Clip, Sound, Text, Node
Tree, Collection, Camera, Light, World, Workspace. A data-block has a name and a **user count**. An object *uses* a mesh, a scene *uses* objects, a
strip *uses* a scene. Two objects can share one mesh (an edit to it shows in both). A block nobody uses is let go. Data is kept once and referred to
everywhere.

**Linking** brings a block in from another file *by reference* (it changes when its source changes). **Appending** copies it. A **library override**
lets a linked thing be changed locally without breaking the link. The **Asset Browser** is a library of blocks (objects, materials, poses, node
groups, worlds) marked as assets and dragged in.

### 2.2 Editors and areas

The window is split into **areas**. Each area shows one **editor** chosen from a menu in its own header: 3D Viewport, Image Editor, Node Editor
(shader / geometry / compositor), Video Sequencer, Movie Clip Editor, Dope Sheet, Timeline, Graph Editor, NLA, Outliner, Properties, File / Asset
Browser, Text Editor, Spreadsheet. An editor is **a view onto a kind of data**, not a task. The Image Editor shows any image, whether a render, a
texture or a photo.

### 2.3 Workspaces

A **workspace** is a saved arrangement of areas, shown as tabs along the top: Layout, Modeling, Sculpting, Shading, Animation, Rendering,
Compositing, Geometry Nodes, Video Editing, and any the user makes. **Switching workspace changes the view, never the data.** The tabs are a
suggested order of work, not a wizard.

### 2.4 Properties: one definition, everywhere

Every setting is a typed **property** declared once (type, range, default, unit, tooltip). The UI draws it, undo records it, Python reads it, and
**any property can be keyframed** (right-click → *Insert Keyframe*) or **driven** by another (*Add Driver*). The **Properties editor** shows the
settings of the active thing in context tabs: Render, Output, Scene, World, Object, Modifiers, Particles, Physics, Constraints, Data, Material.

### 2.5 Operators

Every action is an **operator** with parameters. It acts on the selection and the context, not on one named thing. Every operator is in a menu
(the menus list them with their shortcuts), and **operator search** finds any one by name. After it runs, the **Adjust Last Operation** panel shows
its parameters and re-runs it when one changes: the result can be corrected without undo-and-redo.

### 2.6 Non-destructive: stacks and node trees

- **Modifiers**: an ordered stack on an object (mirror, subdivide, array, a geometry-node tree …). Each one can be shown, hidden or reordered,
  and is applied only when asked. The original stays.
- **Node trees**: shaders, geometry and the compositor are graphs. A **node group** packs a graph into one node with chosen inputs. Marked as an
  asset, it appears in the *Add* menu like a built-in node. **This is how Blender users build their own tools without code.**
- **Strip modifiers** on the sequencer (colour balance, curves, masks) are the same idea on a clip.

### 2.7 Render engines, view layers, passes

A scene is rendered by a **render engine** picked in Render properties: Workbench (the flat preview), EEVEE, Cycles, or one an add-on registers.
**View layers** split the scene into parts rendered apart (foreground, background). **Passes** (depth, normals, object index, cryptomatte, shadow)
are the extra images each render writes. The **compositor** reads those passes as nodes. A scene's render is not a file copied somewhere. It is the
compositor's input, re-made when the scene changes.

### 2.8 Animation

**Actions** are reusable keyed motion (a walk). The **NLA** lays actions on an object as strips (walk 0–48, then turn, blended). The **Dope Sheet**
shows keys, the **Graph Editor** their curves. **Pose libraries** keep poses as assets. One timeline is shared by the 3D scene, the compositor and
the sequencer.

### 2.9 The sequencer

The VSE's strips are movies, images, sounds, colours, text, adjustment layers, effects, meta strips, and **scene strips**: another scene of the same
file, shown through its camera as either the quick viewport preview or the full render. A film can be cut **from the first animatic onwards**, and
each strip gets better as its scene does, without re-importing anything.

### 2.10 Grease Pencil

Not in the article, but relevant to a storyboard tool: 2D strokes that live **in the 3D scene**, keyed on the timeline. Studios board in Blender with
it, drawing over blocked-in 3D and then keeping the camera.

## 3. What not to copy

| Blender's weakness | Why it matters to loom2 |
| --- | --- |
| **Keyboard first.** Much is fastest by key, and many tools assume it | D32 and rule 3: loom2 copies the *menus* (every operator listed) and right-click, not the key culture |
| **Everything is exposed at once** (hundreds of panels) | rule 11 and the author's clean forms: loom2 shows the active thing's settings only, help behind a ? |
| **Nodes are a learning curve** (the article's main caveat) | the author likes layers (D203, D204). loom2 makes a **stack** the everyday face and the **graph** the same data opened when needed ([03](03-target.md) §5) |
| **One `.blend` file** | rule 4 stays: a project is a folder of records, written atomically; the folder is the `.blend` |
| **No idea of cost or a queue**: a render blocks the app | loom2's queue, its measured costs and one-GPU-job (rule 10) stay. A generation is a queued job and shows its minutes |
| **No idea of story**: no shot list or branching | loom2's Flow stays as an editor of its own; Blender has nothing like it |
