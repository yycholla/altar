#!/bin/bash
# A conflicting rebase gives the conflict to an agent, and every try stays in one chat.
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
echo base > answer
git add .
git commit -qm base
mkdir -p "$XDG_CONFIG_HOME/altar"
echo fake-token-for-local-test > "$XDG_CONFIG_HOME/altar/claude-token"
cat > "$tmp/stub" <<'STUB'
#!/bin/sh
read -r request
case "$request" in
    *"no longer fits on main"*"Write answer"*) if grep -q giveup answer; then :; else echo both > answer; fi ;;
    *) echo change > answer ;;
esac
echo '{"type":"result","subtype":"success","is_error":false,"result":"Test report","total_cost_usd":0.25,"num_turns":1}'
STUB
chmod +x "$tmp/stub"
altar() { bwrap --bind / / --dev /dev --proc /proc --ro-bind "$tmp/stub" /usr/bin/claude -- "$bin" "$@"; }
field() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["job"][sys.argv[2]])' "$1" "$2"; }
altar run 'Write answer' --agent claude --budget 2 --json > "$tmp/one"
one=$(field "$tmp/one" id)
echo giveup > answer
git commit -qam upstream

# Without an agent it lists the conflict and stores nothing.
code=0
altar rebase "$one" --no-agent 2> "$tmp/err" || code=$?
test "$code" = 2
grep -q 'Conflicts in answer' "$tmp/err"
test "$(ls "$XDG_STATE_HOME/altar/jobs" | wc -l)" = 1

# This agent leaves the markers, so there is no commit.
code=0
altar rebase "$one" --json > "$tmp/two" || code=$?
test "$code" = 5
test "$(field "$tmp/two" status)" = failed

echo upstream > answer
git commit -qam 'upstream again'
altar run 'Rebase and rerun gate' --after "$(field "$tmp/two" id)" --json > "$tmp/three"
test "$(git show "$(field "$tmp/three" commit):answer")" = both
test "$(git rev-parse "$(field "$tmp/three" commit)^")" = "$(git rev-parse main)"
python3 - "$tmp/three" "$XDG_STATE_HOME/altar/jobs" "$one" <<'PY'
import json, pathlib, sys
last = json.load(open(sys.argv[1]))
assert last['verdict']['outcome'] == last['job']['outcome'] == 'pass', last
jobs = [json.loads(p.read_text()) for p in pathlib.Path(sys.argv[2]).glob('*/job.json')]
assert len(jobs) == 3
# The sidebar shows each job that no other goes on from.
assert [j['id'] for j in jobs if j['id'] not in {k['after'] for k in jobs}] == [last['job']['id']]
assert last['job']['rebased'] == sys.argv[3]
PY
"$bin" merge "$(field "$tmp/three" id)"
test "$(git show main:answer)" = both

# The target tracks a differently named branch, and the job predates its new checks.
altar run 'Write answer' --agent claude --budget 2 --json > "$tmp/four"
job=$(field "$tmp/four" id)
before=$(git rev-parse main)
refused() {
    local code=0
    "$bin" "$@" > "$tmp/out" 2> "$tmp/err" || code=$?
    test "$code" = 2
    test "$(git rev-parse main)" = "$before"
}
refused upstream "$job"
grep -q 'no remote tracking branch' "$tmp/err"
git clone -q . "$tmp/up"
upstream_git() { git -C "$tmp/up" -c user.name=Altar -c user.email=test@example.invalid -c commit.gpgsign=false "$@"; }
upstream_git branch -m trunk
git remote add team "$tmp/up"
git fetch -q team
git branch -q -u team/trunk main
preview() { "$bin" upstream "$job" --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["token"])'; }
test -z "$(preview)"
echo '{"checks":[{"name":"new upstream rule","run":"test -f upstream"}]}' > "$tmp/up/altar.json"
upstream_git add altar.json
upstream_git commit -qm policy
stale=$(preview)
echo yes > "$tmp/up/upstream"
upstream_git add upstream
upstream_git commit -qm file
refused rebase "$job" --sync "$stale" --no-agent
grep -q 'moved' "$tmp/err"
token=$(preview)
test "$(git rev-parse main)" = "$before"
echo unsaved > answer
refused rebase "$job" --sync "$token" --no-agent
grep -q 'Save your changes' "$tmp/err"
test "$(cat answer)" = unsaved
git restore answer
"$bin" rebase "$job" --sync "$token" --no-agent --json > "$tmp/fast"
test "$(git rev-parse main)" = "$(upstream_git rev-parse trunk)"
test "$(field "$tmp/fast" base)" = "$(git rev-parse main)"
grep -q 'new upstream rule' "$XDG_STATE_HOME/altar/jobs/$(field "$tmp/fast" id)/gate.json"
test "$(cat answer)" = both
test "$(git show "$(field "$tmp/fast" commit):answer")" = change

# Divergence preserves both histories without touching a different checkout.
echo local > local
git add local
git commit -qm local
before=$(git rev-parse main)
upstream_git commit -q --allow-empty -m remote
git checkout -qb elsewhere
echo mine > answer
"$bin" rebase "$job" --sync "$(preview)" --no-agent --json > "$tmp/merge"
test "$(git rev-parse main^1)" = "$before"
test "$(git rev-parse main^2)" = "$(upstream_git rev-parse trunk)"
test "$(field "$tmp/merge" base)" = "$(git rev-parse main)"
test "$(cat answer)" = mine
test -z "$(preview)"

# Conflicts between target and upstream are never sent to the job's agent.
before=$(git rev-parse main)
echo other > "$tmp/up/local"
upstream_git add local
upstream_git commit -qm conflict
refused upstream "$job"
grep -q 'target conflicts in Git first: local' "$tmp/err"
