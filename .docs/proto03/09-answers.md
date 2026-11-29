<!-- markdownlint-disable MD013 -->
# 09 · The author's answers

Answered 2026-11-29, the same day as [08](08-questions.md). Recorded as **D210** in [proto01 13](../proto01/13-decision-log-and-open-questions.md).
The documents were amended the same day. Q3 came back as a new proposal and Q6 as a request to explain: both are answered in
[10](10-nodes-on-every-level.md), with the follow-up questions they raise.

| # | Question | The author's answer | What it settles |
| --- | --- | --- | --- |
| **Q1** | host, partner or model | **"yes — take blender's structure into loom2 (C)"** | the direction; D210 |
| **Q2** | G7 now, task features paused | **yes** | G7 holds from today; no new task feature while K0–K4 run |
| **Q3** | the workspace names | **a new proposal**: *"I really like blender's node based architecture and I'm wondering if we should also implement a node editor into loom2 — which would be extending on Story significantly — so story wouldn't be only just hosting a web of shots, but all nodes on all levels. This seems a bit like how comfyui is built — what do you think about this approach?"* | answered in [10](10-nodes-on-every-level.md) §1; follow-ups Q3a, Q3b |
| **Q4** | append or link | **"no, copy only — no link"** | a group or a graph goes into a shot as a **copy** that remembers its source (proto02 Q6). No linked groups. Entities are unchanged: a shot uses World's Nora, as D197 / G6 decided, since Q4 was about graphs |
| **Q5** | the route as the cut | **"no — selected shots create movie strips that would be arranged and processed in a filmcraft-like bench to render a full episode"** | the Story does **not** set the cut. Episode is a FilmCraft bench: the author picks shots, each becomes a **movie strip**, and the strips are arranged and processed there. Follow-ups Q13, Q14 |
| **Q6** | stack and graph | **"elaborate here?"** | explained in [10](10-nodes-on-every-level.md) §2; the choice is asked again as Q6 there |
| **Q7** | GPU nodes only on ▶ | **yes** | as 03 §4 |
| **Q8** | K0 first | **yes** | K0 is the go / no-go for the rest |
| **Q9** | the street as blocks | **yes** | the built-street generator becomes a starter scene (K8) |
| **Q10** | two stacks | **"two — as per your suggestion"** | Draft and Post are two graphs; Post reads Draft's output; one-way (D204) |
| **Q11** | a sketch layer | **"I would do that sooner than K7, but not now"** | its own wave, **K5**, right after Post (07) |
| **Q12** | free workspaces | *"I like blender's workspace, but I fear this would be a lot of effort for something that is not the actual priority at the moment — let's find a suitable spot for this in the plan"* | the rail keeps fixed layouts until the last wave. Rearrangeable areas and saved workspaces become **K11**, the last wave, optional. The Properties editor's tabs, the command search and *adjust last* (**K9**) stay before it, since they serve G2 |

## The second round (2026-11-29, on [10](10-nodes-on-every-level.md) §3) → D211

| # | Question | The author's answer | What it settles |
| --- | --- | --- | --- |
| **Q3a** | one node editor on every level | *"I like the Houdini approach, I think it would be great if we could get there in loom2 — I agree with you on the levels, episode is at the top…"* | one node editor with levels **Episode ▸ Shot ▸ Draft / Post ▸ Group**, on 10 §1.2's three conditions (K6). The top level is the episode: a project is one episode (proto02 Q11), so its graph holds the shots, choices and sequences, and the breadcrumb starts with the episode's name. The Episode workspace (the FilmCraft bench, Q5) is the same episode seen as its cut |
| **Q3b** | the rail's names | *"whichever approach suits you and the development process the best"* | **renamed as the waves go**: each wave renames only the place it rebuilds, in the same change as its tests (Process → Draft in K3, Shots → Story in K6, Bin → Library in K8). There is no big rename that touches every e2e selector at once |
| **Q6** | the stack and the graph | *"both at once sounds like a great idea"* | **c**: the stack as a narrow panel beside the viewer, the node editor in the bottom area (switchable with the timeline), one selection shared (K3) |
| — | K0 | *"Let's continue with K0"* | K0 started the same day |
