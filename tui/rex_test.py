"""Exercise the compiled Blood UI against a private Rex and two local jobs."""
import json
import os
from pathlib import Path
import subprocess
import shlex
import tempfile
import time

root = Path(__file__).resolve().parent.parent


def exercise(tmp):
    address = f"unix://{tmp}/server.sock"

    def rex(*args):
        return subprocess.check_output(["rex", "-S", address, "--autostart=false", *args],
                                       text=True, timeout=10)

    def expect(*parts):
        deadline = time.monotonic() + 12
        while True:
            screen = rex("capture", "-b", block)
            if all(part in screen for part in parts):
                return
            assert time.monotonic() < deadline, (parts, screen)
            time.sleep(.1)

    def resize(width):
        rex("block", "call", "-b", block, "resize", json.dumps({"columns": width, "rows": 18}))

    def job(name, started):
        path = tmp / "altar/jobs" / name
        path.mkdir(parents=True)
        (path / "job.json").write_text(json.dumps(dict(
            id=name, title=name, started=started, repo=str(tmp), base="", task="A task",
            status="committed", why="A line\n" * 40, branch="", commit="", turns=1,
            cost_usd=0, outcome="pass", passed=["Example check"])))

    # Only the read-only block request reaches the real CLI. No account required.
    cli = tmp / "stub"
    cli.write_text("""#!/bin/sh
case "$1" in
  block)
    case "$2" in
      *'"key":"r"'*) if [ -e "$XDG_STATE_HOME/offline" ]; then exit 1; fi ;;
    esac
    exec """ + shlex.quote(str(root / "altar")) + """ "$@" ;;
  tell) printf '%s' "$3" > "$XDG_STATE_HOME/told" ;;
  run)
    if [ "$2" = ' fail' ]; then echo "Cannot start test agent" >&2; exit 2; fi
    if [ "$3" = --repo ]; then id=one; after=""; else id=two; after="$4"; fi
    d="$XDG_STATE_HOME/altar/jobs/$id"
    mkdir -p "$d"
    printf '{"id":"%s","pid":%s,"started":%s,"repo":"test","task":"%s","status":"committed","after":"%s","why":"Agent response"}' "$id" "$$" "$(date +%s)" "$2" "$after" > "$d/job.json" ;;
  *) exit 2 ;;
esac
""")
    cli.chmod(0o700)
    job("first", 2)
    job("second", 1)
    (tmp / "init.lua").touch()
    env = dict(os.environ, XDG_STATE_HOME=str(tmp))
    server = subprocess.Popen(["rex", "server", "run", "--listen", address, "--config",
                               tmp / "init.lua", "--state-dir", tmp / "rex", "--restore=false"],
                              env=env, stderr=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + 10
        while not (tmp / "server.sock").exists():
            assert server.poll() is None and time.monotonic() < deadline
            time.sleep(.05)
        session = rex("new", "test", "--shell=none", "--", "sleep", "120").strip()
        block = json.loads(rex("window", "new", "-s", session, "TUI", "--json",
                               "--shell=none", "--", "/usr/bin/env", f"XDG_STATE_HOME={tmp}",
                               root / "altar-tui", cli, tmp))["block_ids"][0]
        resize(130)
        expect("New chat", "Enter send")
        rex("send", "-b", block, "fail")
        rex("send-key", "-b", block, "enter")
        expect("Cannot start test agent", "fail")
        rex("send-key", "-b", block, *["backspace"] * 4)
        rex("send", "-b", block, "fix x jobs")
        rex("send-key", "-b", block, "enter")
        expect("Chat   one", "fix x jobs", "Agent response")
        rex("send", "-b", block, "follow up")
        rex("send-key", "-b", block, "enter")
        expect("Chat   two", "fix x jobs", "follow up")
        for name in ["one", "two"]:
            path = tmp / "altar/jobs" / name / "job.json"
            data = json.loads(path.read_text())
            data.update(archived=True, status="running", base="", branch="", commit="", cost_usd=0, turns=0)
            path.write_text(json.dumps(data))
        rex("send", "-b", block, "also do this")
        rex("send-key", "-b", block, "enter")
        expect("Queued for")
        assert (tmp / "told").read_text().strip() == "also do this"
        rex("send-key", "-b", block, "escape")
        expect("Jobs", "Report   first")
        (tmp / "offline").touch()
        rex("send-key", "-b", block, "down")
        expect("Altar unavailable", "Report   first", "> first")
        (tmp / "offline").unlink()
        rex("send-key", "-b", block, "down")
        expect("Report   second")
        job("newest", 3)
        expect("3/3", "Report   second")
        rex("send-key", "-b", block, "g")
        expect("Gate   second", "PASS   Example check")
        resize(72)
        expect("Gate   second", "Example check")
        rex("send-key", "-b", block, "q")
        expect("Jobs", "3/3")
        rex("send-key", "-b", block, "enter")
        expect("Report   second")
        rex("send-key", "-b", block, "pagedown")
        expect("Report   second   16/", "A line")
        rex("send-key", "-b", block, "d")
        expect("Diff   second", "No changes")
        resize(130)
        expect("Jobs", "Diff   second")
        rex("send-key", "--action", "press", "-b", block, "x")
    finally:
        server.terminate()
        server.wait(timeout=10)


with tempfile.TemporaryDirectory() as directory:
    exercise(Path(directory))
print("Blood TUI Rex integration passed")
