<!-- markdownlint-disable MD013 -->
# 12 · K2: graphs, takes and the cache, in the product

Written 2026-11-30 at `13859e5`, after K1 closed. **K2a–K2c done the same day** (journal 14:46). **Next: K3.** The wave of [07](07-plan.md): *the graph record, nested from the start (a node may hold a
graph: groups, a shot's Draft and Post, Q3); schema-versioned, fsio; node takes; fingerprints; stale spreading; the compiler to the queue;
costs summed.* K0 built the record, seven kinds, fingerprints and a runner that talked to the orchestrator over HTTP from a spike. K2 makes
it a part of the orchestrator.

## 1. Moved to K3

K2's line in 07 also asked that *a graph compiles to the jobs today's builders make, byte for byte, for every starter*. The starters are
Process's three methods, and two of them are built in the frontend today (*One pass*, *From a still* — `stageStore`) and one on the server
(*Layered* — `finals.plate_path_recipe`, `character_recipe`). Their nodes and their parity are written with the starters themselves, in K3,
where Process is replaced. K0 already showed the method on E77: equal recipes, equal prompts, equal pixels.

## 2. The waves

| Wave | What | Done when |
| --- | --- | --- |
| **K2a · groups** ✓ | a node of kind `group` holds a graph (`Node.graph`); inside it `group_input` gives the group's inputs (its ports and their types) and `group_output` takes its outputs; the compiler flattens a graph — a group's nodes take ids `group/inner`, its ports are rewired to what feeds the group and what it feeds — before it validates, fingerprints, plans and runs, so a node inside a group keeps its own takes; groups nest | offline tests: a group validates like its inside; a change inside a group marks it and what reads it stale, nothing else; a run makes the inside's takes on the inside's nodes; a group in a group |
| **K2b · in the product** ✓ | `GraphStore` (the project's `graphs/<id>.json`, schema-versioned, a revision guarding a PUT, fsio); routes: list, get, create / put, delete, the plan, run, stop; the in-process backend — a file made an asset through the Catalogue, a GPU node a job on the project's queue (one at a time, rule 10) awaited on the loop, the first failure stopping the run; the run in the background, a `graph.updated` event after each take | route tests on a fake engine: a graph made, planned, run to its takes, run again without a job, a failure stops it and says so |
| **K2c · the plan** ✓ | each node's state (done · stale · owed · waits · running) and, for a GPU node, its cost — the queue's own estimate of its recipe (seconds, VRAM) — and the run's sum | the plan of E77's graph lists five GPU nodes with their estimates; a done node costs nothing |

The node editor and the stack (K3) read the plan and the takes and send the edits through these routes.
