#!/usr/bin/python3
"""Run after desk/build. Use a real user unit when available, otherwise test a direct restart."""
import http.client
import json
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import time


def wait_for(ready):
    for _ in range(200):
        if ready():
            return
        time.sleep(0.05)
    raise AssertionError("timed out waiting for " + ready.__name__)


def request(route, body):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=5)
    try:
        conn.request("POST", "/api/" + route, json.dumps(body),
                     {"Tailscale-User-Login": "test", "X-Altar": "1"})
        response = conn.getresponse()
        assert response.status == 200, response.status
        return response.read()
    finally:
        conn.close()


def listening():
    try:
        return request("look", {"gate": "demo"})
    except ConnectionRefusedError:
        return False


with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    shutil.copy2("altar-web", root)
    (root / "altar-page").symlink_to(Path("altar-page").resolve())
    job = root / "state/altar/jobs/demo"
    job.mkdir(parents=True)
    # A slow worker with a deterministic finish, independent of sandbox support.
    worker = root / "altar"
    worker.write_text("""#!/bin/bash
set -eu
if [[ $1 == agents ]]; then exit 0; fi
[[ $1 == judge && $2 == demo ]]
cd "$XDG_STATE_HOME/altar/jobs/demo"
echo $$ >> starts
printf '{"pid":%d,"began":1}' $$ > gate.tmp
mv gate.tmp gate.json
for i in {1..600}; do
    if [[ -f finish ]]; then
        printf '{"pid":%d,"began":1,"ended":2}' $$ > gate.tmp
        mv gate.tmp gate.json
        exit 0
    fi
    sleep 0.05
done
exit 1
""")
    worker.chmod(0o700)
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    command = [str(root / "altar-web"), "--port", str(port), "--user", "test"]
    managed = shutil.which("systemctl") and subprocess.run(
        ["systemctl", "--user", "show-environment"], stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL).returncode == 0
    unit = f"altar-restart-test-{os.getpid()}.service"

    def start():
        if managed:
            subprocess.run(["systemd-run", "--user", "--unit", unit,
                            "--setenv=XDG_STATE_HOME=" + tmp + "/state", *command], check=True)
            return None
        env = dict(os.environ, XDG_STATE_HOME=tmp + "/state")
        env.pop("INVOCATION_ID", None)
        return subprocess.Popen(command, env=env)

    def stop(server):
        if managed:
            subprocess.run(["systemctl", "--user", "stop", unit], check=True)
        else:
            server.terminate()
            server.wait(timeout=10)

    if not managed:
        # A service must report admission failure, never retry inside its own unit.
        env = dict(os.environ, XDG_STATE_HOME=tmp + "/state", INVOCATION_ID="1" * 32,
                   XDG_RUNTIME_DIR=tmp, DBUS_SESSION_BUS_ADDRESS="unix:path=" + tmp + "/missing")
        server = subprocess.Popen(command, env=env)
        try:
            wait_for(listening)
            assert b"user scope" in request("do", {"verb": "judge", "job": "demo"})
            assert not (job / "starts").exists()
        finally:
            stop(server)

    server = start()
    try:
        wait_for(listening)
        assert request("do", {"verb": "judge", "job": "demo"}) == b""
        wait_for(lambda: json.loads(listening())["gating"])
        if managed:
            subprocess.run(["systemctl", "--user", "restart", unit], check=True)
        else:
            stop(server)
            server = start()
        wait_for(listening)
        assert json.loads(listening())["gating"]
        (job / "finish").touch()
        wait_for(lambda: json.loads((job / "gate.json").read_text()).get("ended"))
        assert not json.loads(listening())["gating"]
        assert len((job / "starts").read_text().splitlines()) == 1
        print("Gate survived", "systemd user service restart" if managed else "direct web restart (no user manager)")
    finally:
        (job / "finish").touch()
        stop(server)
