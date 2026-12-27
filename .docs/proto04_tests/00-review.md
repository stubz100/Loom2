# The tests reviewed: why they fail at random, and what to do

2026-12-27, asked for by the author: "I'm a bit worried about these tests, they keep failing with unknown reasons. Can we do a complete review?"
The review itself changed nothing. The fixes were built the same day (D280): [what was done](#what-was-done).

## The answer

- **The server tests are steady.** Ten full runs under heavy load were clean. One hang the same afternoon has no known cause.
- **Vitest and the browser tests fail at random for causes that can now be named**, all but one of them easy to fix.
- **Some failures were loom2's own faults.** They were written down as "passes alone" and came back for weeks.
- **We kept no evidence.** A failure's log was thrown away, so nobody could tell a known cause from a new one. This is the first thing to change.

## What was run

| Suite | Runs | Result |
| --- | --- | --- |
| Server, 1267 tests | 10, two at a time beside Vitest | 10 clean |
| Server, the test that hung, on its own | 470 repeats in twelve processes | all passed |
| Vitest, 1055 tests | 36 beside the server runs | 26 clean; 10 ended with an unhandled error, every test passing |
| Vitest | 15, three at a time | 10 with the unhandled error; 3 with one test over its time limit |
| Browser, 156 scenarios | 3, dealt into random groups | 1 clean; 3 failures in 2 scenarios |
| Browser | 1, in the usual groups, every network port counted | clean |

Random groups run each scenario after different neighbours, so one that needs another's leftovers shows itself.

## What fails, and why

| | What is seen | Cause | Whose fault | Sure? |
| --- | --- | --- | --- | --- |
| **T1** | *A place's set*: the clean never lands (twice in three random runs) | The scenario takes the project's newest picture. Another scenario had left a solid magenta one, the colour the stand-in engine paints, so the clean changed nothing and loom2 rightly refused it. 39 of the 156 scenarios take the newest picture | the test | yes, read in the trace |
| **T2** | *A final shot*: an effect stays listed after its Remove | The effect was removed. One of the reload's requests was refused by Windows (`ERR_NO_BUFFER_SPACE`), and loom2 kept the old list. The error is noted, but the next preview frame clears it | Windows, and loom2 for breaking on it | yes, read in the trace |
| **T3** | Vitest: "unhandled error", every test passing | `session.test.ts` (10 of 10) and `linkWhileLoading.test.ts` (once) end while parts of the app they started loading are still on their way. Seen on 2026-12-02 and called a teardown race | the test | yes |
| **T4** | Vitest: *CommandSearch* over 5 s (3 of 15) | It loads much of the app inside the test's own time limit; three runs at once are too slow for that | the test | yes |
| **T5** | Server: a test hangs for minutes while its server closes (once) | Not known. The server's loop was asleep and no thread was working. A cancel lost in the HTTP client was tested for and not found (10 000 tries). A failed wake-up inside Python during a socket shortage would look the same; not shown | not known | **no** |

### The refused connections (T2)

- The journal has the same error about nine times since 2026-10-13, mostly beside a scenario that "passed alone".
- Windows logged "all ports in use" 49 times in 60 days, on many of the same days.
- **The tests do not use the ports up:** 1543 of 16 384 at the peak of a browser run.
- A probe of 16 000 connections was refused none. So it is rare, it cannot be called up, and why Windows does it is not known.
- loom2 can meet it in daily use too. One refused read should not leave the screen out of date.

### What makes it worse

- **A hang takes its whole group with it.** On Windows the time limit ends the process, so one hung test left 194 not run.
- **The summary command hid an error.** The one used here counted passes and failures, so a Vitest run that ended in an error read as "0 failed".
- **A finished message covers buttons.** In T2's trace, loom2's own success message lay over the *Remove* button for 5.6 seconds. The author meets this too.

### Patterns that have not failed here, but can

| Pattern in the browser tests | Scenarios |
| --- | --- |
| Reads the server once where it should wait for the change | up to 22, each to be read |
| Measures a position, then clicks there | 31 |
| Waits a fixed time | 14, about half only before a screenshot |

## Failures since November, by cause

From the journal; the count is of failures written down, not of all there were.

- **loom2's own faults, found late:** *Shots in the new shell* (a slow start put back the shot open before; five weeks, at least seven failures), three late jumps
  in Post, the frames bench's race, an address lost while Clay or World loads, a draft's edit landing on another shot's graph, a cut read while it
  is saved, a story event sent from a worker thread.
- **The tests' faults:** the newest picture taken from the shared project (four scenarios, each fixed alone), a click before the view had settled,
  a menu opened during a save, two buttons with like names, the FilmCraft stand-in refusing a read.
- **Windows' refused connections:** about nine.
- **Too much at once:** scenarios over their time limit when another suite or a rig ran beside them.

## What to do

In this order. F1–F4 are the causes; F5–F7 keep it from happening again.

| | Fix | Where |
| --- | --- | --- |
| **F1** | A read that Windows refuses is tried again, at most twice, in the one place all requests pass. Only reads, never a command. If it still fails, a message says so and stays | loom2 |
| **F2** | The server keeps an idle connection open for longer than today's 5 seconds, so far fewer new ones are opened | loom2 |
| **F3** | The 39 scenarios each bring their own picture; the helper exists (`freePicture`) | browser tests |
| **F4** | The three Vitest files wait for what they load | Vitest |
| **F5** | The runner keeps the evidence: each failure's log, trace and the load at the time, in a folder that stays, with one line in a list. A known one is recognised, a new one stands out | `scripts/tests_fast.py` |
| **F6** | After a hang the runner says where the server was stuck and still runs the rest of the group; the run counts as failed all the same. That is how T5 gets found if it comes back | `scripts/tests_fast.py` |
| **F7** | Vitest joins the runner, so an unhandled error fails the run in plain words; random groups become a command, for use before a release | `scripts/tests_fast.py` |
| **F8** | The one-time reads and fixed waits are read one by one and mended where they can fail | browser tests |

**And one rule:** "passes alone" is not an answer. A failure gets a cause, or an open entry with its evidence.

**No automatic second tries of a failed test.** They would have hidden *Shots in the new shell*, which was a real fault.

**Done when** ten server runs, ten Vitest runs and five browser runs in random groups are clean, or every failure in them has a name.

## What was done

F1–F8 are built, and the messages moved to the bottom left, over the view, the author leaving that choice open ("as you see fit").

| | Built |
| --- | --- |
| **F1** | A refused read is asked again after 0.15 s and 0.6 s. If it stays lost, a message says so and stays. A command is never sent twice |
| **F2** | An idle connection is kept 75 seconds |
| **F3** | The scenarios bring their own picture, no two of the same colour |
| **F4** | The Vitest files wait for what they load |
| **F5–F7** | `tests_fast.py` keeps each failure in `.tests/failures`, runs what a hang left, says where it was stuck, runs Vitest (`unit`), everything (`all`) and random groups (`browser --shuffle`). `failures` lists what failed and why |
| **F8** | The one-time reads were read one by one; those that could fail were mended (below) |

### The first proof, and what it found

Five browser runs in random groups: 4 failures in 780 scenarios. This time each could be traced from what the runner kept.

| Scenario | Cause | Whose fault |
| --- | --- | --- |
| *Shells only* | The Shell bench saved *smooth all* on the version it had read before the weighting's switch was kept. The server refused it and the value was lost | **loom2.** Changes to one shell now take turns, each on the latest |
| *Ground, paths, a sky* | It counted all the project's jobs; the scenario before it had left a clip to make | the test |
| *Shots in the new shell* | It read the shots twice, once before the new shot had its scene and once after | the test |
| *Places in Clay* | It looked for a job before the page had asked for it | the test |

Two changes close off what was behind the last three. Every scenario waits until the one before has no job left, and says in the log what it
waited for. And each sees only the jobs made since it started: about fifteen checks looked at every job of the shared project.

### The two proofs after it

| Scenario | Cause | Whose fault |
| --- | --- | --- |
| *World's Look and Sketches* (1 in 780) | It waited for any finished sketch and took the first tile, an earlier scenario's | the test |
| *A take's composition* (2 in 775) | loom2's times have whole seconds. Two takes of one second were listed in the order of their folders, not newest first | **loom2.** The shot's own list settles it now |

### Where it stands

| Suite | Asked for | Run | Result |
| --- | --- | --- | --- |
| Server | 10 | 10, and once more on the committed code | clean |
| Vitest | 10 | 10, and once more on the committed code | clean |
| Browser, random groups, the final code | 5 | 2 whole (155 scenarios each), a third stopped by hand at 94 passed | no failure |

**The browser proof is short of what was asked.** The author let the commit go with two clean runs instead of five. The two were the deals that
had failed before. The next run in random groups is the one before a release.

**Still open:** T5, the server test that hung once. It has not come back; the runner now says where a hang was stuck.
