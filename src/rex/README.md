# Blood Rex Block SDK

This is a source SDK for Rex snapshot 3796. Copy [sdk.blood](sdk.blood)
and [picture.blood](picture.blood) (`sdk.blood.txt` and `picture.blood.txt`
in releases) into your Blood project as `sdk.blood` and `picture.blood`.
Change their first lines to `namespace counter.rex` for the example below.
The SDK itself needs no capabilities or Altar types.

Rex loads [blood_rex.lua](../../tools/blood_rex.lua) beside the plugin.
It calls the configured program with one extra argument containing JSON
on creation, on a key press and every two seconds. The application returns
one JSON frame on stdout. No shell evaluates the argument. Keep secrets
out of arguments, block options and state.

* `event` accepts version 1. An empty key means refresh. Width and height
  start at 80 × 24 and follow the last draw on the next event, capped at
  512 × 256. Options are JSON text. State is an opaque string, initially
  empty, saved in Rex's block state. Keep it small enough for one argument.
* `line` bounds rows and replaces control characters. Width counts Unicode
  scalars, so wide glyphs may clip sooner in a terminal. Styles are
  `title`, `selected`, `good`, `bad`, `hint` or plain. Use `wrap` to
  split long text and `move_by_key` for bounded scrolling.
* `place` lays a picture over the rows of a frame. It fills in `skip`, the
  columns to its left, and `spans`, pieces of text with their own `#rrggbb`
  colors. Update `blood_rex.lua` together with the SDK, because an older
  adapter ignores spans.
* Only register trusted local programs. Treat events and saved state as
  input. Refreshes should be safe to repeat. Errors display an unavailable
  message and the adapter retries on the next event.

## A counter with no Altar dependency

Use this `package.blood` and `main.blood` with the renamed SDK.

```blood
Package { name: "counter", version: "0.1.0", entry: "counter.main", toolchain: "0.0.22", caps: [.Stdio, .Env] }
```

```blood
namespace counter

pub fn main() -> u8 {
    provide { std.sys.SystemStdio, std.sys.SystemEnv } {
        let args = std.os.args()
        if args.len() != 1 { return 2 }
        let .Some(e) = counter.rex.event(args[0]) else { return 2 }
        let old = std.json.decode<u64>(e.state) ?? 0
        let n = counter.rex.move_by_key(e.key,old,100,10)
        let f = counter.rex.Frame { state: std.json.encode(n) }
        counter.rex.line(mut f,e,"Count   $n","title")
        counter.rex.line(mut f,e,"j add   k subtract","hint")
        std.sys.Stdio.write_out(std.json.encode(f)) catch { std.sys.IoError { .. } => return 1 }
        0
    }
}
```

Build with `blood build counter.main -o counter`. Put this in
`plugin.lua` beside the adapter and set the absolute executable path.

```lua
require("blood_rex").register{
    name="org.example.counter", title="Count", description="Count keys",
    command={"/absolute/path/to/counter"}, interval=2,
}
```

Add `rex.plugin{name="counter",module="plugin"}` to Rex's `init.lua`.
Check and reload the config, then create `rex block new -s work org.example.counter`.
The counter starts at zero. Pressing j three times and k once should show 2.

## Pictures

`picture.blood` draws RGBA pixels in terminal cells. It knows nothing of
Rex and works alone. `draw` keeps the picture's proportions, takes a cell
to be twice as high as wide, and returns no cells if there is no room.

| Mode | In each cell | Colors |
| --- | --- | --- |
| `.Ascii` | One of ten printable characters, by lightness | Red, or the terminal's own |
| `.Braille` | 2 × 4 dots, by an ordered dither | Red, or the terminal's own |
| `.Blocks` | `▀` for two pixels | Truecolor foreground and background |

Lightness is that of the strongest channel, so that red ink stays visible.
ASCII and Braille stretch it to the brightest spot of the picture. They
draw light on dark, so a picture looks inverted on a light background.
Give `draw` smooth tones. A picture that is already dithered shimmers.

```blood
let picture = counter.rex.Picture { w: 224, h: 160, pixels }
let cells = counter.rex.draw(picture,.Braille,e.width,std.num.max(2,e.height)-2)
counter.rex.place(mut f,e,cells,2)
```

`Mode.next`, `Mode.name` and `mode_named` help with a key or an option that
switches modes. In another Blood TUI, copy the cells yourself. With
`pkg/tui`, put a `v.canvas` in the view and paint its `terminal.Grid`.

```blood
pub fn paint(mut g: terminal.Grid, c: Cells, col: u64, row: u64) {
    for y in 0..c.rows {
        for x in 0..c.cols {
            let cell = c.cells[y*c.cols+x]
            let style = terminal.default_style()
            if cell.fg is .Some(i) { style.fg = terminal.rgb(i.r,i.g,i.b) }
            if cell.bg is .Some(i) { style.bg = terminal.rgb(i.r,i.g,i.b) }
            terminal.put_char(mut g,col+x,row+y,std.text.Char(cell.glyph),style)
        }
    }
}
```

See [Altar's workspace](../cli/workspace.blood) for a multi-view application.
