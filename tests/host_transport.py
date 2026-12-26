"""Exercise admission and socket ownership through the actual host service."""
import contextlib
import json
from pathlib import Path
import socket
import subprocess
import tempfile
import time

HOST = Path(__file__).resolve().parents[1] / "tools/altar-host"


def connect(path, method):
    sock = socket.socket(socket.AF_UNIX)
    sock.settimeout(5)
    sock.connect(str(path))
    sock.sendall(json.dumps(dict(version=1, method=method)).encode() + b"\n")
    return sock


def reply(path, method):
    with connect(path, method) as sock, sock.makefile("rb") as stream:
        return json.loads(stream.readline())


@contextlib.contextmanager
def running(command):
    with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
        try:
            assert process.stdout.readline().strip() == b"info"
            yield process
        finally:
            process.terminate()
            process.wait(timeout=10)


def exercise_transport(folder):
    stub = folder / "worker"
    stub.write_text("""#!/usr/bin/env python3
import json, os, sys, time
from pathlib import Path
os.chdir(Path(__file__).parent)
method = json.load(sys.stdin)["method"]
if method in ("gate", "start", "follow"):
    Path(str(os.getpid()) + ".active").touch()
    until = time.monotonic() + 20
    while not Path("release").exists() and time.monotonic() < until:
        time.sleep(.02)
print(method)
""")
    stub.chmod(0o700)
    command = [HOST, "serve", ".", "--socket-dir", folder, "--altar", stub]
    path = folder / "default.sock"
    with running(command) as server:
        server.kill()
        server.wait()
    assert path.is_socket()
    with running(command):
        duplicate = subprocess.run(command, capture_output=True, timeout=5)
        assert duplicate.returncode == 2 and b"already in use" in duplicate.stderr
        assert reply(path, "info")["output"] == "info\n"
        with contextlib.ExitStack() as clients:
            try:
                for method in ["start", "follow"] + ["gate"] * 14:
                    clients.enter_context(connect(path, method))
                until = time.monotonic() + 8
                while len(list(folder.glob("*.active"))) < 16:
                    assert time.monotonic() < until, "work slots did not fill"
                    time.sleep(.02)
                clients.close()  # A disconnect cannot free a running worker.
                busy = reply(path, "gate")
                assert busy["code"] == 2 and "full" in busy["error"]
                for method in ("jobs", "job", "tell", "stop"):
                    assert reply(path, method)["output"] == method + "\n"
            finally:
                (folder / "release").touch()
    assert not path.exists()
    path.write_text("preserve")
    assert subprocess.run(command, capture_output=True, timeout=5).returncode == 2
    assert path.read_text() == "preserve"


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        exercise_transport(Path(tmp))
