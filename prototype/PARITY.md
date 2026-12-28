# Blood Web and classic desk

The browser client shares the authenticated server, job data and CLI with the classic desk. Blood Web renders the sidebar, chat and report components. Browser JavaScript prepares page data, manages requests and handles forms, PNGs and the optional classic workspace.

| Area | Native behavior | Remaining differences |
| --- | --- | --- |
| Chats | Project and archive filters, search, revision picker, paged history, Markdown, images, stop, recover, archive and restore | Earlier revisions can also appear in search. Reloading can discard unsent drafts. |
| Tasks | New jobs and follow-ups, limits and model choices, PNG upload and paste, proposals, human, agent and test criteria | The classic editor has richer branch and agent menus. |
| Dashboard | Project summaries, quality, policy, compliance and gate runtimes | The classic dashboard has more detailed timing comparisons and investigation shortcuts. |
| Settings | Project folders, global defaults, project overrides, model and cleanup settings | The native editor uses explicit field saves. |
| Pull request | Review history, approval, change requests, criterion approval, local queue, merge, upstream and remote previews, release, deployment and delivery | Classic provides more detailed evidence and forge context. |
| Changes | File list, viewed markers, unified and split layouts, line comments, live refresh | Split mode pairs adjacent removed and added rows. Classic provides syntax highlighting, word-level alignment and folded context. Native pages show 300 lines at a time. |
| Gate | Verdict, checks, tests, evidence, reruns, profiling and timings | Classic has more visual detail and evidence filters. |

## Verification scope

The Chromium smoke test uses a disposable server and CLI. It covers native page navigation, classic fallback, draft recovery, history, role restrictions, review requests, split diffs, settings, release requests and mobile layouts. It intercepts potentially costly or destructive orders. A passing smoke test does not establish end-to-end merge or deployment behavior.
