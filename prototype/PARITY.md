# Blood Web and classic desk

The browser client shares the authenticated server, job data and CLI with the classic desk. Blood Web renders the sidebar, chat and report components. Browser JavaScript prepares page data, manages requests and handles forms, PNGs and the optional classic workspace.

| Area | Native behavior | Remaining differences |
| --- | --- | --- |
| Chats | Project and archive filters, search, revision picker, paged history, Markdown, images, stop, recover, archive and restore | Earlier revisions can also appear in search. Reloading can discard unsent drafts. |
| Tasks | New jobs and follow-ups, project and branch suggestions, agent notes, model-specific effort and speed, suggested limits, PNG upload and paste, proposals, human, agent and test criteria | Native suggestions use browser datalists. Custom values remain editable. |
| Dashboard | Project summaries, quality, policy, compliance and gate runtimes with per-check comparisons and investigation drafts | Detailed test profiling opens from Gate. |
| Settings | Project folders, global defaults, project overrides, model and cleanup settings | The native editor uses explicit field saves. |
| Pull request | Review history, approval, change requests, criterion approval, local queue, merge, upstream and remote previews, release, deployment and delivery | GitHub status, branch, notes and discussion appear on the review and gate pages. The native revision list shows immediate relatives. |
| Changes | File list, viewed markers, unified and split layouts, line comments, syntax colors, changed words, folded context, live refresh | Replacements pair by position within a change. Native pages show 300 rows at a time. |
| Gate | Verdict, checks, tests, filtered evidence, claim counts, highlighted test changes, reruns, profiling and timings | Classic groups tests by change type. |

## Verification scope

The Chromium smoke test uses a disposable server and CLI. It covers native page navigation, classic fallback, draft recovery, history, role restrictions, review requests, syntax and word highlights, timing comparisons, investigation drafts, evidence filters, model capabilities, settings, release requests and mobile layouts. It intercepts potentially costly or destructive orders. A passing smoke test does not establish end-to-end merge or deployment behavior.

The Node tests in `parity.test.mjs` cover UTF-8 syntax offsets, pagination, comment visibility, peer averages and incomplete runs.
