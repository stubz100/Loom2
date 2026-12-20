# proto04_world · Places, props and scene assembly — a workflow review

Written 2026-12-20, at 20a080a9 (D268). **Status: review and proposal; nothing built, nothing decided.**

The author (2026-12-20): *"We were focusing on characters and ignored the place and prop creation parts of world — place is kind of empty.
Why do we have a full scene assembly in World (Bench)? I'd like to have tools to assemble clay scenes — as currently it isn't that
straightforward (… doing it as some right-click menu panel's option is quite hidden from my perspective). Can we review World/place
thoroughly from a UI/workflow perspective? How can you create a scene — both image/clay (3d), how can you texture 3D objects with images?
What would be the easiest way to create complex scenes (like bookshop, desert, parking lot, park bench, etc…)?"*

How it was done: the code of World's place and prop pages, the set builder, Clay's Scene section, the stage's commands and menus, and the
decisions behind them (D108–D110, D120, D123, D128, D142, D143, D171, D180, D213, D215, D226) read; the test build driven by a throwaway
Playwright walk (a place empty, a starter laid, a set fitted to a picture, a prop, a shot's scene assembled) — 21 screenshots in `img/`;
two searches for the open models a "scene from a picture or a panorama" and "texture from pictures" could stand on today.

| File | What |
| --- | --- |
| [01-today.md](01-today.md) | what World's places and props and Clay's scene tools are today, with screenshots |
| [02-routes.md](02-routes.md) | every way to a scene today (picture and 3D), then four scenes walked: a bookshop, a desert, a parking lot, a park bench |
| [03-register.md](03-register.md) | the findings WP1–WP20 |
| [04-proposal.md](04-proposal.md) | the proposal: a place's own 3D view, the bench as a look, assembly tools in sight, kits, materials and pictures on any surface, ground and sky, a place furnished; waves PW0–PW6 and two spikes |
| [05-questions.md](05-questions.md) | the decisions only the author can make (PQ1–PQ8) |

## In one paragraph

loom2 can make a place from a picture (a MoGe relief, or a room, corridor, street or open ground fitted to a set picture and painted by
Fill), make a prop as a real 3D model from its picture, and lay both in a shot's scene. What it lacks is a place you can *see and furnish*:
the place's Set tab leaves its big centre empty while the set builder is squeezed into the right column, the only 3D view of a place is
the *Bench* — Clay's whole scene editor opened on it, which is why it reads as a second scene assembly — and a place cannot hold
furniture. In Clay, assembly works but hides: things come from eleven ＋ panels in a long column, a block is a grey box with no material,
nothing but a built set's faces can carry a picture, *Stand it here* and *Duplicate* live in right-click menus, and there is no ground
shape, no sky and no scatter of props. The proposal gives a place its own 3D view with the set builder beside it, turns the bench into a
quiet look, puts an always-visible **Assemble** strip over the viewport (a library of things to drag in, drop onto whatever surface is under
the mouse, align, repeat), adds **kits** (shelves, counters, benches, cars …) made of blocks, a **material** on any face — a Bin picture,
words painted by Fill, or a picture projected from the camera — ground and sky, and lets a place keep its dressing so it arrives furnished.
