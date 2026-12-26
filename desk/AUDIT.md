# Desk UI audit, 2026-12-26

**Status: incomplete. This audit was made by reading the source, not by using the pages.** The
session could not start any program (`bwrap: Creating new namespace failed`), so the desk was never
built, opened or photographed. "Changed" below means that the code was edited. Nothing here was
compiled, tested, linted or seen running, so no gap counts as fixed yet.

## Gaps by page

| Page | Gap | State |
|---|---|---|
| Dashboard | Opens with totals, and nothing says what needs a person now | Changed: one-line summary first, red when something failed or waits |
| Dashboard | No diagram of the state of the chats | Changed: labelled bar and count for each state, which opens to its chats. An empty inbox says so |
| Dashboard | Every project is listed, also those without a job | Changed: the six busiest, the rest on request |
| Project, Quality | Without weekly data the charts vanish without a word | Changed: an empty state says why |
| Project, Quality | The table of agents and costs is always open | Changed: opens on request |
| Project, Quality | Agent selection and decided proposals are always open | Deferred: an existing test requires the selection rows in sight, and proposals need a layout that was seen first |
| Project, Policy | Guarded paths, rules and limits are always open | Deferred: which of them matter most should be decided with real data in view |
| Project, History | Twenty decisions with all their failures at once | Changed: six, the rest on request |
| Project, Gate runtimes | Every job lists every step | Changed: the latest job is open, older ones show a count and open in place |
| Gate | The picture disappears as soon as there is a report | Changed: a smaller one stays |
| Gate | Only judging moves. The page's timer stops for every other state | Changed: awaiting approval, passed, refused and merged each move in their own way, and the timer runs while the picture is in sight |
| Gate | A failed, stopped or interrupted agent has a still picture | Changed: smoke rises from the candles |
| Gate | Every proof claim is listed | Changed: a count, and those that are not proved. Proved ones on request |
| Pull request, Overview | Every revision is listed | Changed: the five newest and the open one, the rest on request |
| Pull request, Overview | Earlier rounds of the conversation cannot be collapsed | Deferred: a request for changes must not hide, which needs a check in the running desk |
| Pull request, Files | None found in the source. Files, unchanged lines and the file list fold already | None |
| Chat | Pictures on result cards do not move | Deferred: the timer would run in every finished chat, and its cost has to be measured first |
| Chat | Long results of earlier jobs cannot be collapsed | Deferred: as above for the conversation |
| Task composer | Limits, effort and speed always take a full row | Deferred: the height of this page is computed from fixed numbers, so a change has to be seen |
| Archive | A plain list without a summary of outcomes | Deferred: the dashboard's bars leave archived chats out on purpose |
| Settings | Every project found on the disk is listed | Changed: four, the rest on request |
| Settings | One long page without sections that fold | Deferred: existing tests and list positions depend on its layout |

A browser that asks for less motion gets only the animations of work under way, as before.

## Separate check

**Not done.** No agent other than the author has looked at these pages, so there are no findings to
record. Whoever checks them should give a result for each "Changed" row, at 1360 and 390 points of
width, in the window and in the browser.

## Before this can merge

1. `blood test`, `blood check` and `blood lint` at the top.
2. `desk/build test`, `desk/build lint` and `desk/build`.
3. Use every page above, correct this list, and record the separate check.
