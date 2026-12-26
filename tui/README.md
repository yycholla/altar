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
rex window new -s Home Altar --shell=none -- "$PWD/altar-tui" "$PWD/altar"
```

Outside Rex, run `./altar-tui "$PWD/altar"`. The optional argument names the
trusted Altar executable. Otherwise the client uses `ALTAR_BIN`, then
`altar` on PATH. The workspace shows this account's unarchived jobs across
projects. Only use a session whose participants may see their content.

At 108 columns or wider the list and selected report share the screen.
When the CLI supplies artwork, the TUI starts in Braille. Press m on the
jobs or gallery screen to cycle through full-color blocks, ASCII and Braille.
Little Arms 0.1.2 may brighten dark half-block glyphs. Switch back to
Braille if full-color pictures show bright horizontal lines.
Narrower terminals show the active view. Resize at any time. The screen
refreshes every two seconds. A missing executable or failed request leaves
the last readable frame on screen while the client retries.

| Key | Action |
| --- | --- |
| j/k or arrows | Move through jobs or scroll a detail view |
| Home, End, Page Up, Page Down | Jump through the list or report |
| Tab | Switch between list and detail |
| Enter or r | Read the report |
| g / d | Show gate findings or diff |
| a / m | Open the gallery or cycle illustration mode when supported by the CLI |
| q or Escape | Return to jobs |
| x or Ctrl+C | Exit the terminal client |

Run `blood test` inside this directory for layout, color and key tests.
After building both binaries, run `python3 tui/rex_test.py` from the root
to exercise the terminal client against an isolated Rex server and job store.
