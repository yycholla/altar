"""Exercise the compiled Blood UI against a private Rex and two local jobs."""
import json
import os
from pathlib import Path
import subprocess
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
                               root / "altar-tui", root / "altar"))["block_ids"][0]
        resize(130)
        expect("Jobs", "Report   first")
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
