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
                return screen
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
  tell) printf '["%s"]' "$3" > "$XDG_STATE_HOME/altar/jobs/$2/inbox.json" ;;
  run)
    if [ "$2" = ' fail' ]; then echo "Cannot start test agent" >&2; exit 2; fi
    if [ "$2" = ' repair' ]; then
      started=$(date +%s)
      attempt() {
        d="$XDG_STATE_HOME/altar/jobs/$1"
        mkdir -p "$d"
        printf '{"id":"%s","pid":%s,"started":%s,"repo":"test","task":"repair","status":"%s","after":"%s","why":"%s"}' "$1" "$$" "$started" "$3" "$2" "$4" > "$d/job.json"
      }
      attempt initial "" committed failed
      timeout 15 sh -c 'until test -e "$XDG_STATE_HOME/advance"; do sleep .1; done' || exit 1
      attempt retry initial running ""
      timeout 15 sh -c 'until test -e "$XDG_STATE_HOME/finish"; do sleep .1; done' || exit 1
      attempt retry initial committed failed
      attempt final retry committed repaired
      exit 0
    fi
    if [ "$3" = --repo ]; then id=one; after=""; else id=two; after="$4"; fi
    d="$XDG_STATE_HOME/altar/jobs/$id"
    mkdir -p "$d"
    echo '{"id":2,"result":{"model":"sample-42"}}' > "$d/agent.jsonl"
    printf '{"id":"%s","pid":%s,"started":%s,"repo":"test","task":"%s","status":"committed","after":"%s","why":"**Agent response**","agent":"codex","effort":"high","base":"","branch":"","commit":"","turns":1,"cost_usd":0}' "$id" "$$" "$(date +%s)" "$2" "$after" > "$d/job.json" ;;
  *) exit 2 ;;
esac
""")
    cli.chmod(0o700)
    job("first", 2)
    job("second", 1)
    (tmp / "altar/jobs/first/inbox.json").write_text(json.dumps(["use tabs", "add tests"]))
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
        blank = expect("New chat", "Enter send")
        assert any("\u2801" <= c <= "\u28ff" for c in blank), blank
        rex("send", "-b", block, "/")
        expect("› /chats", "/new", "/quit")
        rex("send-key", "-b", block, "down")
        expect("› /new")
        rex("send", "-b", block, "ch")
        menu = expect("› /chats", "Tab complete")
        assert "Start a new chat" not in menu
        rex("send-key", "-b", block, "tab")
        expect("│/chats")
        rex("send-key", "-b", block, "escape")
        expect("Enter send")
        rex("send", "-b", block, "/nothing")
        rex("send-key", "-b", block, "enter")
        expect("No matching command", "/nothing")
        assert not (tmp / "altar/jobs/one").exists()
        rex("send-key", "-b", block, "escape")
        expect("Enter send")
        rex("send", "-b", block, "fail")
        rex("send-key", "-b", block, "enter")
        expect("Cannot start test agent", "fail")
        rex("send-key", "-b", block, *["backspace"] * 4)
        rex("send", "-b", block, "fix x jobs")
        rex("send-key", "-b", block, "enter")
        answer = expect("Chat   one", "fix x jobs", "Agent response", "sample-42", "high effort")
        assert "**Agent response**" not in answer
        rex("block", "call", "-b", block, "resize", '{"columns":100,"rows":26}')
        expect("Chat   one", "Agent response")
        deadline = time.monotonic() + 8
        while not any("\u2801" <= c <= "\u28ff" for c in rex("capture", "-b", block)):
            assert time.monotonic() < deadline, "No reply illustration"
            time.sleep(.1)
        resize(130)
        rex("send", "-b", block, "follow up")
        rex("send-key", "-b", block, "enter")
        expect("Chat   two", "fix x jobs", "follow up")
        (tmp / "altar/jobs/one/inbox.json").write_text(json.dumps(["earlier instruction"]))
        rex("send", "-b", block, "/ch")
        rex("send-key", "-b", block, "enter")
        view = expect("Chats   1/3", "Preview   two", "fix x jobs", "earlier instruction", "follow up")
        assert "sample-42" in view and "**Agent response**" not in view
        assert view.index("earlier instruction") < view.index("follow up")
        assert view.splitlines()[0].index("Preview") > 40
        assert "> fix x jobs" in view
        rex("send-key", "-b", block, "down")
        expect("Preview   first", "A line")
        resize(50)
        expect("Chats   2/3", "Preview   first")
        rex("send-key", "-b", block, "escape")
        expect("Chat   two")
        resize(130)
        rex("send", "-b", block, "/chats")
        rex("send-key", "-b", block, "enter")
        expect("Preview   two")
        rex("send-key", "-b", block, "down")
        expect("Preview   first")
        rex("send-key", "-b", block, "enter")
        expect("Chat   first", "Enter send")
        rex("send", "-b", block, "/chats")
        rex("send-key", "-b", block, "enter")
        expect("Preview   first")
        rex("send-key", "-b", block, "up")
        expect("Preview   two")
        rex("send-key", "-b", block, "enter")
        expect("Chat   two", "earlier instruction")
        for name in ["one", "two"]:
            path = tmp / "altar/jobs" / name / "job.json"
            data = json.loads(path.read_text())
            data.update(archived=True, status="running", base="", branch="", commit="", cost_usd=0, turns=0)
            path.write_text(json.dumps(data))
        rex("send", "-b", block, "also do this")
        rex("send-key", "-b", block, "enter")
        expect("Queued for", "also do this")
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
        gate = expect("Gate   second", "PASS   Example check")
        assert any("\u2801" <= c <= "\u28ff" for c in gate), gate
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
        rex("send-key", "-b", block, "n")
        expect("New chat")
        rex("send", "-b", block, "repair")
        rex("send-key", "-b", block, "enter")
        expect("Chat   initial", "failed")
        (tmp / "advance").touch()
        expect("Chat   retry", "running")
        rex("send", "-b", block, "keep tests")
        rex("send-key", "-b", block, "enter")
        expect("Queued for", "keep tests")
        assert (tmp / "altar/jobs/retry/inbox.json").exists()
        (tmp / "finish").touch()
        expect("Chat   final", "repaired")
        rex("send-key", "-b", block, "escape")
        expect("Jobs")
        rex("send-key", "--action", "press", "-b", block, "x")
    finally:
        server.terminate()
        server.wait(timeout=10)


with tempfile.TemporaryDirectory() as directory:
    exercise(Path(directory))
print("Blood TUI Rex integration passed")
