# Altar in a terminal

`altar-tui` is a Blood TUI client for the local `altar block` protocol.
It runs in an ordinary terminal, including Rex shell blocks displayed by
Little Arms. The terminal runtime handles key events, resizing and painting.
The same Blood code as the custom Rex block chooses jobs, calculates gate
results and supplies the report and diff. No Lua plugin or Python bridge
is required for this client.

From the repository root, build and open it in an existing Rex session.

```sh
blood build altar.main -o altar
(cd tui && blood pkg fetch && blood build workspace.main -o ../altar-tui)
rex window new -s Home Altar --shell=none -- "$PWD/altar-tui" "$PWD/altar" "$PWD"
```

Outside Rex, run `./altar-tui "$PWD/altar"`. The first argument names
the trusted Altar executable. Otherwise the client uses `ALTAR_BIN`, then
`altar` on PATH. The optional second argument is the project for new chats,
defaulting to the terminal's working directory.

## Chat

Start typing at the prompt. Enter submits the task using Altar's configured
agent and budget. This can incur charges and run project automation. Only
use a private session. Anyone with keyboard access can submit work.

While an agent is running, Enter queues a message via `altar tell`. Once
the job finishes it starts a follow-up via `altar run --after`. The TUI
shows the latest 64 jobs in the chain, including saved prompts, status
and reports. It does not stream individual tokens. Closing the window
leaves the job running. Press Escape to browse jobs across this account's
projects and i to resume one. New chats always use the startup project.

On roomy terminals, a new chat shows the shrine and each reply has
an illustration for its stage. The job list and chat picker stay text-only.
Altar reads the model from the beginning of the agent log when available,
otherwise it labels the configured model or provider default. Running
jobs show the last complete assistant message in the recent log. Finished
jobs show the saved report. Replies and previews support headings, lists,
quotes, links, emphasis, code blocks and tables.

Type `/` at the start of the prompt to open the command menu. Keep typing
to narrow it down, use ↑/↓ to select, Tab to complete, Enter to run, or
Escape to cancel. Start a literal slash message with `//`.

In `/chats`, each conversation uses its opening title and resumes at the
latest non-archived turn. Follow-up branches appear separately. Use ↑/↓
to preview, Page Up/Down to scroll the preview, Enter to resume or Escape
to go back. Below 64 columns the preview appears under the list.

| Command | Action |
| --- | --- |
| /chats | Preview and resume conversations |
| /new | Start a fresh chat |
| /jobs or Escape | Browse jobs |
| /quit | Close the client |
| Page Up / Page Down | Scroll the conversation |

## Job browser

At 108 columns or wider the list and selected report share the screen.
Press m on the gate screen to cycle through Braille, full-color blocks and ASCII.
Little Arms 0.1.2 may brighten dark half-block glyphs. Switch back to
Braille if full-color pictures show bright horizontal lines.
Narrower terminals show the active view. Resize at any time. The screen
refreshes every two seconds. A missing executable or failed request leaves
the last readable frame on screen while the client retries.

| Key | Action |
| --- | --- |
| i / n | Resume the selected chat or start a new one |
| j/k or arrows | Move through jobs or scroll a detail view |
| Home, End, Page Up, Page Down | Jump through the list or report |
| Tab | Switch between list and detail |
| Enter or r | Read the report |
| g / d | Show gate findings or diff |
| m | Cycle illustration modes on the gate screen |
| q or Escape | Return to jobs |
| x or Ctrl+C | Exit the terminal client |

Run `blood test` inside this directory for layout, color and key tests.
After building both binaries, run `python3 tui/rex_test.py` from the root
to exercise the terminal client against an isolated Rex server and job store.
