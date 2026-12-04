<!-- markdownlint-disable MD013 -->
# loom2 · proto03_rev — the review after proto03 (register J) and the plan to fix it

Written 2026-12-04, from the review of 2026-12-03 ([journal](../proto01/90-journal.md) 2026-12-03 18:50). **Status:**

- **Reviewed:** everything since the K register closed (79ebcfc, 2026-11-08) up to K9f (9ec674f): 120 commits, ≈ 28.9k source lines — proto02's
  RS waves, the Post suite (PO0–PO5b) and proto03's K0–K9.
- **Found:** 37 items, **J1–J37** — 16 high and 9 low in the code, 4 medium, 7 low and 1 question in the UI.
- **Fixed:** **JF1** ✓ 2026-12-04 (J1, J2 and the sweep; [journal](../proto01/90-journal.md) 11:06); **JF2** ✓ 2026-12-04 (J3, J10;
  journal 11:51); **JF3** ✓ 2026-12-04 (J4–J9, J17–J20; journal 12:17, rig met — [img/jf3_sheet.jpg](img/jf3_sheet.jpg)); **JF4** ✓ 2026-12-04 (J11–J16,
  J21–J24; journal 12:59); **JF5** ✓ 2026-12-04 (J25–J27, J29–J31, J36; journal 13:17); **JF6** ✓ 2026-12-04 (J28, J32–J35,
  J37; journal 18:15). **The register is worked through: J1–J37 all fixed** (J2 corrected to defence in depth). The plan is
  [03](03-plan.md). **Left for the author:** the noun "Cast" in about 60 visible strings — a naming choice, not a fault (03, JF6).
- **Answered:** RQ1–RQ6, all as recommended (the author, 2026-12-04; [04](04-questions.md) §2). Nothing is open.

## The documents

| | What |
| --- | --- |
| [01](01-code.md) | The code review: scope, method, what was verified, and J1–J25 with where, what goes wrong and the fix |
| [02](02-ui.md) | The UI review: method, measurements, what holds, screenshots, and J26–J37 |
| [03](03-plan.md) | The plan: waves JF1–JF6, what each fixes, its tests, when it is done |
| [04](04-questions.md) | RQ1–RQ6: the choices the fixes need from the author |

## How this folder is kept

- The register's numbers stay: a fix names its J number in the commit and the journal, as the K and V registers did.
- A wave's line in [03](03-plan.md) §1 gets ✓ and its journal time when it closes; this README's status follows.
- The journal's 18:50 entry is the record of the review and is not edited; these documents carry the detail and the progress.
- Nothing here is a change in direction. If an answer in [04](04-questions.md) changes a decision (RQ5 touches D116), it becomes a D-number in
  [proto01 13](../proto01/13-decision-log-and-open-questions.md) before the work.
