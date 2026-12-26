#!/bin/bash
# Exercise the Blood API and both transports without a live account or agent.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
host=$(realpath tools/altar-host)
plugin=$(realpath tools/altar_job.lua)
adapter=$(realpath tools/blood_rex.lua)
bridge=$(realpath tools/blood_rex_terminal.py)
python3 tests/host_transport.py
tmp=$(mktemp -d)
cleanup() {
    if [[ -n ${server:-} ]]; then kill "$server" 2>/dev/null || true; wait "$server" || true; fi
    if [[ -n ${rexpid:-} ]]; then kill "$rexpid" 2>/dev/null || true; wait "$rexpid" || true; fi
    rm -rf -- "$tmp"
}
trap cleanup EXIT
ln -s "$HOME/.blood" "$tmp/.blood"
export HOME="$tmp" XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny" }' > package.blood
printf 'namespace tiny\n\npub fn double(n: u64) -> u64 { n * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
git add .
git commit -qm base
git switch -qc broken
sed -i 's/n \* 2/n * 3/' lib.blood
git commit -qam broken
git switch -q main

expect() {
    local expected=$1 code=0
    shift
    "$@" > "$tmp/result" || code=$?
    if [[ $code != "$expected" ]]; then cat "$tmp/result"; echo "expected $expected, got $code" >&2; exit 1; fi
}
ready() {
    for _ in {1..150}; do
        if [[ -S $1 ]]; then return; fi
        sleep .04
    done
    echo "no socket at $1" >&2
    exit 1
}
echo '{"version":1,"method":"merge"}' | expect 2 "$bin" host . --agents --checks main
echo '{"version":1,"method":"gate","commit":"HEAD"}' | expect 2 "$bin" host .
echo '{"version":1,"method":"start","message":"no"}' | expect 2 "$bin" host .
echo 'malformed' | expect 2 "$bin" host .
mkdir -p "$XDG_CONFIG_HOME/altar"
echo fake-token-for-local-test > "$XDG_CONFIG_HOME/altar/claude-token"
cat > "$tmp/stub" <<'STUB'
#!/bin/sh
read -r request
echo extra >> answer
echo '{"type":"result","subtype":"success","is_error":false,"result":"Stub","total_cost_usd":0,"num_turns":1}'
STUB
chmod +x "$tmp/stub"
# cleanup only reaches bwrap, so the server has to end with it.
bwrap --die-with-parent --bind / / --dev /dev --proc /proc --ro-bind "$tmp/stub" /usr/bin/claude -- "$host" serve . --altar "$bin" --checks main --agents &
server=$!
ready "$HOME/.altar-host/default.sock"
expect 2 "$host" local --name missing info
expect 0 "$host" local info
grep -q "$(git rev-parse HEAD)" "$tmp/result"
expect 0 "$host" local start 'add a line'
first=$(python3 -c 'import json,sys;print(json.load(sys.stdin)["job"]["id"])' < "$tmp/result")
expect 0 "$host" local follow "$first" 'add one more'
python3 - "$first" "$tmp/result" <<'PY'
import json, sys
assert json.load(open(sys.argv[2]))["job"]["after"] == sys.argv[1]
PY
jobs=$XDG_STATE_HOME/altar/jobs
mkdir -p "$jobs"/{live,other}
python3 - "$jobs" "$first" <<'PY'
from pathlib import Path
import json, sys
jobs = Path(sys.argv[1])
j = json.loads((jobs/sys.argv[2]/"job.json").read_text())
for name in ("live", "other"):
    j.update(id=name,status="running")
    if name == "other":
        j["repo"] += "-other"
    (jobs/name/"job.json").write_text(json.dumps(j))
PY
expect 2 "$host" local job other
expect 2 "$host" local stop other
test ! -e "$jobs/other/stop"
expect 0 "$host" local jobs
python3 - "$tmp/result" <<'PY'
import json, sys
ids = {job["id"] for job in json.load(open(sys.argv[1]))}
assert "live" in ids and "other" not in ids
PY
expect 0 "$host" local tell live 'literal --merge'
grep -q 'literal --merge' "$jobs/live/inbox.json"
expect 0 "$host" local stop live
test -e "$jobs/live/stop"
client=("$host" local)
if command -v rex >/dev/null; then
    addr=unix://$tmp/rex.sock
    touch "$tmp/init.lua"
    if rex __internal lua-plugin --help >/dev/null 2>&1; then
        cp "$plugin" "$tmp/altar_job.lua"
        cp "$adapter" "$tmp/blood_rex.lua"
        export ALTAR_BIN="$bin"
        echo 'rex.plugin{name="altar",module="altar_job"}' > "$tmp/init.lua"
    fi
    rex server run --config "$tmp/init.lua" --listen "$addr" --state-dir "$tmp/rex" --restore=false >"$tmp/rex.log" 2>&1 &
    rexpid=$!
    ready "$tmp/rex.sock"
    sid=$(rex -S "$addr" --autostart=false new probe --shell=none -- sleep 300)
    python3 - "$addr" "$sid" "$bin" "$jobs" "$bridge" <<'PANEL'
import json, os, pathlib, subprocess, sys, time
addr, session, binary, jobs, bridge = sys.argv[1:]
def rex(*args):
    return subprocess.check_output(["rex", "-S", addr, "--autostart=false", *args], text=True)

job = pathlib.Path(jobs) / "live/job.json"
data = json.loads(job.read_text())
def update(status, outcome):
    data.update(status=status, outcome=outcome, pid=os.getpid(), owner="")
    stage = job.with_suffix(".new")
    stage.write_text(json.dumps(data))
    stage.replace(job)

update("running", "")
window = json.loads(rex("window", "new", "-s", session, "Altar", "--json", "--shell=none",
                        "--env", "XDG_STATE_HOME", "--", binary, "panel", "live"))
block = window["block_ids"][0]
def check(expected):
    until = time.monotonic() + 8
    while True:
        result = json.loads(rex("block", "call", "-b", block, "program_status"))
        if any(r["state"] == expected and r["app"] == "altar" for r in result.get("records", [])):
            return
        assert time.monotonic() < until, (expected, result, rex("capture", "-b", block))
        time.sleep(.15)

native = None
if pathlib.Path(os.environ["HOME"], "init.lua").stat().st_size:
    until = time.monotonic() + 10
    while "com.altar.job" not in rex("block", "types", "--json"):
        assert time.monotonic() < until, "Altar plugin did not register"
        time.sleep(.1)
    native = json.loads(rex("block", "new", "-s", session, "com.altar.job",
                            '{"job":"live"}', "--json"))["block_ids"][0]
    assert json.loads(rex("block", "inspect", native, "--json"))["block"]["creator_name"] == "com.altar"
    rex("block", "call", "-b", native, "resize", '{"columns":95,"rows":20}')

def rendered(label):
    if native is None:
        return
    until = time.monotonic() + 10
    while True:
        screen = rex("capture", "-b", native)
        if label in screen and "live" in screen:
            return
        assert time.monotonic() < until, (label, screen)
        time.sleep(.2)

check("working")
rendered("running")
update("committed", "ask")
check("blocked")
rendered("Needs approval")
update("committed", "fail")
check("error")
rendered("Failed")
update("committed", "pass")
check("done")
rendered("Passed")
screen = rex("capture", "-b", block)
assert "Passed" in screen and "live" in screen, screen
print(screen.strip())
if native:
    def expect_view(target, text):
        until = time.monotonic() + 10
        while True:
            view = rex("capture", "-b", target)
            if text in view:
                return view
            assert time.monotonic() < until, (text, view)
            time.sleep(.1)

    app = json.loads(rex("block", "new", "-s", session, "com.altar.workspace",
                         "--json"))["block_ids"][0]
    rex("block", "call", "-b", app, "resize", '{"columns":65,"rows":8}')
    expect_view(app, "Jobs   1/")
    rex("send-key", "-b", app, "j")
    selected = expect_view(app, "Jobs   2/").split("> ")[1].split()[0]
    for key, tab in [("enter", "Report"), ("g", "Gate"), ("d", "Diff")]:
        rex("send-key", "-b", app, key)
        expect_view(app, f"{tab}   {selected}")
    rex("send-key", "-b", app, "q")
    expect_view(app, "Jobs   2/")
    def drawn(target, name, marks):
        """The mode is named in the hint, and its glyphs and colors are on the screen."""
        until = time.monotonic() + 10
        while True:
            view = rex("capture", "-b", target, "--format=vt")
            if name in view and all(mark in view for mark in marks):
                return view
            assert time.monotonic() < until, (name, view)
            time.sleep(.1)

    # Gate artwork follows the verdict and stays off the job list.
    assert "\u2580" not in rex("capture", "-b", app)
    rex("block", "call", "-b", app, "resize", '{"columns":100,"rows":40}')
    rex("send-key", "-b", app, "g")
    expect_view(app, "ALTAR   Gate")
    drawn(app, "m blocks", ["\u2580", "38;2;", "48;2;"])
    rex("send-key", "-b", app, "m")
    view = drawn(app, "m ascii", ["@"])
    assert not any("\u2800" <= c <= "\u28ff" or c == "\u2580" for c in view), view
    rex("block", "call", "-b", app, "resize", '{"columns":100,"rows":40}')
    rex("send-key", "-b", app, "m")
    view = drawn(app, "m braille", ["38;2;246;46;73"])
    assert any("\u2801" <= c <= "\u28ff" for c in view), view
    rex("send-key", "-b", app, "q")
    view = expect_view(app, f"> {selected}")
    assert not any("\u2801" <= c <= "\u28ff" for c in view), view
    first = json.loads(rex("block", "new", "-s", session, "com.altar.workspace",
                           '{"art":"ascii"}', "--json"))["block_ids"][0]
    rex("block", "call", "-b", first, "resize", '{"columns":80,"rows":24}')
    rex("send-key", "-b", first, "g")
    expect_view(first, "m ascii")
    shell = json.loads(rex("window", "new", "-s", session, "Bridge", "--json",
                           "--shell=none", "--", sys.executable, bridge, session,
                           "com.altar.workspace", addr))["block_ids"][0]
    expect_view(shell, "Jobs   1/")
    rex("send-key", "-b", shell, "enter")
    expect_view(shell, "ALTAR   Report")
    rex("send-key", "-b", shell, "ctrl+c")
PANEL
    client=("$host" rex "$addr" "$sid" --socket-dir "$HOME/.altar-host")
    expect 0 "${client[@]}" job "$first"
    grep -q "$first" "$tmp/result"
else
    echo "Rex unavailable, testing gates on the local socket only"
fi
expect 0 "${client[@]}" gate main
grep -q '"outcome":"pass"' "$tmp/result"
expect 1 "${client[@]}" gate broken
grep -q '"outcome":"fail"' "$tmp/result"
grep -q "$(git rev-parse broken)" "$tmp/result"
expect 4 "$bin" status broken --base main
echo "host integration passed"
