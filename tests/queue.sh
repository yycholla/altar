#!/bin/bash
# Exercise the built CLI with disposable state and real Git refs.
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
printf 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }\n' > package.blood
printf 'namespace tiny\n\npub fn double(x: u64) -> u64 { x * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
git add .
git commit -qm base
jobs="$XDG_STATE_HOME/altar/jobs"
mkdir -p "$jobs"
make_job() {
    local id=$1 file=$2 value=$3 base commit
    base=$(git rev-parse main)
    git switch -qc "altar/$id" main
    echo "$value" > "$file"
    git add "$file"
    git commit -qm "$id"
    commit=$(git rev-parse HEAD)
    git switch -q main
    mkdir -p "$jobs/$id"
    cat > "$jobs/$id/job.json" <<JSON
{"id":"$id","repo":"$PWD","base":"$base","task":"$id","status":"committed","why":"","branch":"altar/$id","commit":"$commit","cost_usd":0,"turns":1,"into":"main"}
JSON
    "$bin" rejudge "$id"
}
refused() {
    local code=0
    "$bin" queue "$@" 2>"$tmp/err" || code=$?
    cat "$tmp/err"
    test "$code" = 2
}
make_job a alpha one
make_job b beta two
make_job c gamma three
"$bin" comment b 'Keep this' --file beta --line 1 --round 1
refused a a
git commit --allow-empty -qm upstream
base=$(git rev-parse main)
"$bin" queue a b c
test "$(git rev-parse main~3)" = "$base"
for id in a b c; do "$bin" pr "$id" --json > "$tmp/$id"; done
python3 - "$tmp" <<'PY'
import json,sys,subprocess,pathlib
tmp=pathlib.Path(sys.argv[1])
reports=[]
for n,id in enumerate('abc'):
    p=json.loads((tmp/id).read_text())
    old,new=p['revisions']
    assert p['id']==old['id']==id and p['head']==new['id']
    assert new['status']=='merged' and new['rebased']==id and new['outcome']=='pass'
    assert new['commit']==subprocess.check_output(['git','rev-parse',f'main~{2-n}'],text=True).strip()
    reports.append(json.loads((tmp/'state'/'altar'/'jobs'/new['id']/'gate.json').read_text()))
    assert new['merge_verdict']['subject']['base']==new['base']
    if id=='b':
        assert old['reviews'][0]['note']=='Keep this' and '+two' in p['patch']
        assert not new['reviews']
assert len({r['pid'] for r in reports})==3
assert max(r['began'] for r in reports) <= min(r['ended'] for r in reports)
PY
make_job d delta four
make_job e alpha conflict
make_job f zeta six
echo upstream > alpha
git commit -qam upstream
refused d e f
grep -q 'Conflicts in alpha' "$tmp/err"
test -f delta && test ! -e zeta
"$bin" queue f
test -f zeta
make_job g eta seven
"$bin" queue g
test "$(git rev-parse main)" = "$(git rev-parse altar/g)"

# A new guard or failure on the target cannot be approved by a previous pass.
make_job h guarded eight
make_job i later nine
echo '{"guard":["guarded"]}' > altar.json
git add altar.json
git commit -qm guard
refused h i
grep -q 'gate: ask' "$tmp/err"
test ! -e guarded && test ! -e later
"$bin" pr i --json | python3 -c 'import json,sys; p=json.load(sys.stdin); assert p["head"]=="i" and "Stopped" in p["queue"]'
echo '{"checks":[{"name":"block later","run":"test ! -f later"}]}' > altar.json
git commit -qam check
refused i
grep -q 'gate: fail' "$tmp/err"
test ! -e later

# Clean merges into a file edited upstream still need review.
seq 1 12 > shared
git add shared
git commit -qm shared
make_job j shared "$(seq 1 12 | sed '1s/1/one/')"
sed -i '12s/12/twelve/' shared
git commit -qam update
refused j
grep -q 'review the changed diff' "$tmp/err"
test "$(head -1 shared)" = 1
refused j
grep -q 'latest passing revision' "$tmp/err"

# Move the target while a speculative gate runs. Only the replacement base may land.
before=$(find "$jobs" -mindepth 1 -maxdepth 1 -type d | wc -l)
make_job moving move change
echo '{"checks":[{"name":"pause","run":"sleep 2"}]}' > altar.json
git add altar.json
git commit -qm pause
ALTAR_OPERATOR=queue-owner "$bin" queue moving &
worker=$!
for ((i=0;i<1000;i++)); do
    if grep -qs Testing "$jobs/moving/queue.json"; then break; fi
    sleep 0.01
done
grep -q Testing "$jobs/moving/queue.json"
git commit --allow-empty -qm concurrent
tip=$(git rev-parse main)
wait "$worker"
test "$(git rev-parse main^)" = "$tip"
"$bin" pr moving --json | python3 -c 'import json,sys; p=json.load(sys.stdin); assert len(p["revisions"])==2 and p["revisions"][-1]["merged_by"]=="queue-owner"'
test "$(find "$jobs" -mindepth 1 -maxdepth 1 -type d | wc -l)" = "$((before+2))"
