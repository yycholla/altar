#!/usr/bin/env python3
"""Display a detached Rex block in clients that only support shell blocks."""
import json
import os
import select
import signal
import subprocess
import sys
import termios
import tty

KEYS = {b"\r": "enter", b"\n": "enter", b"\x7f": "backspace", b" ": "space",
        b"\x1b[A": "up", b"\x1b[B": "down", b"\x1b[5~": "pageup",
        b"\x1b[6~": "pagedown", b"\x1b[H": "home", b"\x1b[F": "end",
        b"\x1b": "escape"}


def rex(*args):
    return subprocess.check_output(["rex", "--autostart=false", *SERVER, *args], timeout=5)


def read_key():
    key = os.read(0, 1)
    if not key:
        raise EOFError
    if key == b"\x1b":
        while len(key) < 4 and select.select([0], [], [], .03)[0]:
            key += os.read(0, 1)
            if key in KEYS:
                break
    return KEYS.get(key, key.decode() if key.isalpha() or key.isdigit() else None)


def display(block):
    size = last = None
    while True:
        current = os.get_terminal_size()
        if current != size:
            size = current
            rex("block", "call", "-b", block, "resize", json.dumps({
                "columns": max(1, size.columns), "rows": max(1, size.lines)}))
            last = None
        screen = rex("capture", "-b", block, "--format=vt").rstrip(b"\r\n")
        if screen != last:
            sys.stdout.buffer.write(b"\033[H\033[2J" + screen)
            sys.stdout.buffer.flush()
            last = screen
        if select.select([0], [], [], .5)[0]:
            key = read_key()
            if key:
                rex("send-key", "-b", block, key)


def stop(*_):
    raise KeyboardInterrupt


def main(session, flavor):
    settings = termios.tcgetattr(0)
    block = json.loads(rex("api", "call", "-s", session, "session.new_block",
                           json.dumps({"flavor": flavor})))["block_id"]
    try:
        signal.signal(signal.SIGHUP, stop)
        signal.signal(signal.SIGTERM, stop)
        tty.setcbreak(0)
        print("\033[?1049h\033[?25l\033[?7l", end="", flush=True)
        display(block)
    except (KeyboardInterrupt, EOFError):
        pass
    finally:
        termios.tcsetattr(0, termios.TCSANOW, settings)
        print("\033[0m\033[?7h\033[?25h\033[?1049l", end="", flush=True)
        try:
            rex("block", "close", block)
        except (OSError, subprocess.SubprocessError):
            pass  # The server may be gone; the terminal is already restored.


if __name__ == "__main__":
    SERVER = ["-S", sys.argv[3]] if len(sys.argv) == 4 else []
    main(*sys.argv[1:3])
