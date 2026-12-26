#!/bin/bash
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }' > package.blood
printf 'namespace tiny\n\npub fn double(x: u64) -> u64 { x * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
git add .
git commit -qm base
mkdir -p "$XDG_CONFIG_HOME/altar"
echo fake-token-for-local-test > "$XDG_CONFIG_HOME/altar/claude-token"
cat > "$tmp/stub" <<'STUB'
#!/bin/sh
read -r request
case "$request" in
    *"Independently review"*) echo discarded > answer ;;
    *"Repair only"*) echo expected > answer ;;
    *) echo wrong > answer ;;
esac
echo '{"type":"result","subtype":"success","is_error":false,"result":"Test report","total_cost_usd":0.25,"num_turns":1}'
STUB
chmod +x "$tmp/stub"
echo '{"repairs":2,"independent_review":true,"checks":[{"name":"answer","run":"grep -qx expected answer"}]}' > "$tmp/spec"
code=0
bwrap --bind / / --dev /dev --proc /proc --ro-bind "$tmp/stub" /usr/bin/claude -- "$bin" run 'Write answer' --agent claude --spec "$tmp/spec" --budget 2 --json > "$tmp/result" || code=$?
cat "$tmp/result"
test "$code" = 3
python3 - "$tmp/result" "$XDG_STATE_HOME/altar/jobs" <<'PY'
import json, pathlib, sys
job = json.load(open(sys.argv[1]))['job']
jobs = pathlib.Path(sys.argv[2])
assert len(list(jobs.glob('*/job.json'))) == 2
parent = json.loads((jobs / job['after'] / 'job.json').read_text())
assert parent['outcome'] == 'fail' and parent['commit'] == job['start']
assert job['repair'] and job['outcome'] == 'ask' and job['review_report'] == 'Test report'
assert job['cost_usd'] == parent['cost_usd'] == 0.5
PY
test ! -e answer
"$bin" metrics --repo . > "$tmp/metrics"
python3 - "$tmp/metrics" <<'PY'
import json, sys
m = json.load(open(sys.argv[1]))
assert m['attempts'] == 2 and m['repairs'] == 1
assert m['initial_judgments'] == 1 and m['first_passes'] == 0
assert m['reported_usd'] == 1 and m['reported_usd_per_merge'] is None
PY
