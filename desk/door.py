#!/usr/bin/env python3
"""Lets the tailnet in to foundry-web where `tailscale serve` can't be used, since that may need root.

usage: door.py PORT FOUNDRY_WEB_PORT

It listens on this machine's tailnet address only, asks Tailscale who each connection comes from, and
passes that on the way `tailscale serve` does. foundry-web decides who may come in.
"""
import http.client
import json
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

TAILSCALE = "/usr/bin/tailscale"
MAX_BODY = 8 << 20
# These concern one connection, not the request.
HOP = {"connection", "keep-alive", "te", "trailer", "transfer-encoding", "upgrade", "proxy-authorization", "proxy-connection", "host", "content-length"}


def ask(*args):
    return json.loads(subprocess.run([TAILSCALE, *args], capture_output=True, check=True, timeout=10).stdout)


def login_of(address):
    """The login of a person's device. A device with a tag belongs to nobody."""
    host, port = address[:2]
    try:
        who = ask("whois", "--json", f"{host}:{port}")
    except (subprocess.SubprocessError, ValueError):
        return ""
    return "" if who["Node"].get("Tags") else who["UserProfile"].get("LoginName", "")


class Door(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    timeout = 60
    login = None

    def refuse(self, status, why):
        self.close_connection = True
        data = f"{why}\n".encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(data)

    def pass_on(self):
        # Another site could give its own name this address, and then speak as the visitor.
        if self.headers.get("Host", "").lower() not in self.server.names:
            return self.refuse(421, "This is not the address of the desk.")
        if self.login is None:
            self.login = login_of(self.client_address)
        if not self.login:
            return self.refuse(403, "Tailscale doesn't know a person for this device.")
        length = self.headers.get("Content-Length", "0")
        if "Transfer-Encoding" in self.headers or not length.isascii() or not length.isdigit() or int(length) > MAX_BODY:
            return self.refuse(400, "The request can't be read.")
        body = self.rfile.read(int(length))
        headers = {k: v for k, v in self.headers.items() if k.lower() not in HOP and not k.lower().startswith("tailscale-")}
        headers["Tailscale-User-Login"] = self.login
        inside = http.client.HTTPConnection("127.0.0.1", self.server.inside, timeout=60)
        try:
            inside.request(self.command, self.path, body, headers)
            answer = inside.getresponse()
            data = answer.read()
        except (OSError, http.client.HTTPException):
            return self.refuse(502, "foundry-web does not answer.")
        finally:
            inside.close()
        self.send_response_only(answer.status, answer.reason)
        for k, v in answer.getheaders():
            if k.lower() not in HOP:
                self.send_header(k, v)
        if answer.status != 304:
            self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    do_GET = do_POST = pass_on

    def log_message(self, *_):
        pass


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        # Phones drop connections all the time.
        if not isinstance(sys.exception(), OSError):
            super().handle_error(request, client_address)


def main():
    port, inside = int(sys.argv[1]), int(sys.argv[2])
    me = ask("status", "--json")["Self"]
    name = me["DNSName"].rstrip(".").lower()
    address = next(a for a in me["TailscaleIPs"] if ":" not in a)
    server = Server((address, port), Door)
    server.inside = inside
    server.names = {f"{n}:{port}" for n in (name, name.split(".")[0], address)}
    print(f"the desk is at http://{name}:{port}", flush=True)
    server.serve_forever()


if len(sys.argv) != 3:
    sys.exit(__doc__)
main()
