#!/bin/bash
# Exercise the built CLI with disposable state and real Git refs.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
job="$XDG_STATE_HOME/altar/jobs/demo/job.json"
policy="$XDG_CONFIG_HOME/altar/policy.json"
mkdir -p "$(dirname "$job")" "$(dirname "$policy")"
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
base=$(git rev-parse HEAD)
git switch -qc altar/demo
echo '// candidate' >> lib.blood
git commit -qam candidate
candidate=$(git rev-parse HEAD)
git switch -q main
cat > "$job" <<JSON
{"id":"demo","repo":"$PWD","base":"$base","task":"fixture","status":"committed","why":"","branch":"altar/demo","commit":"$candidate","cost_usd":0,"turns":1,"into":"main","outcome":"pass"}
JSON
expect_code() {
    local expected=$1 code=0
    shift
    "$bin" "$@" || code=$?
    test "$code" = "$expected"
}
python3 - "$job" <<'PY'
import json,sys,pathlib
p=pathlib.Path(sys.argv[1])
j=json.loads(p.read_text())
j["spec"]=json.dumps({"review":["check docs","read changes"]})
p.write_text(json.dumps(j))
PY
expect_code 3 rejudge demo
expect_code 2 comment demo hi --file lib.blood --line 99 --round 1
expect_code 2 comment demo hi --file package.blood --line 1 --round 1
expect_code 0 comment demo "Explain this" --file lib.blood --line 4 --round 1
expect_code 0 approve demo "acceptance: check docs" --round 1
expect_code 2 merge demo --approve
expect_code 3 rejudge demo
expect_code 2 approve demo "acceptance: read changes" --round 1
expect_code 0 approve demo "acceptance: read changes" --round 2
expect_code 2 merge demo --approve
expect_code 0 approve demo "acceptance: check docs" --round 2 --reason verified
# Old comments can be removed without renumbering, even after a rejudge.
expect_code 2 delete-comment demo 0 --round 1
expect_code 2 delete-comment demo 1 --round 2
expect_code 2 delete-comment demo 999 --round 2
expect_code 0 comment demo "Keep this" --file lib.blood --line 4 --round 2
expect_code 0 delete-comment demo 0 --round 2
expect_code 2 delete-comment demo 0 --round 2
expect_code 2 approve-pr demo --round 1
expect_code 2 request-changes demo "Stale" --round 1
expect_code 0 approve-pr demo --round 2
expect_code 2 approve-pr demo --round 2
expect_code 0 request-changes demo "Cover the zero case" --round 2
expect_code 2 delete-comment demo 6 --round 2
expect_code 2 merge demo --approve
expect_code 2 queue demo 2>"$tmp/blocked"
grep -q 'changes requested' "$tmp/blocked"
test "$(git rev-parse main)" = "$base"
ALTAR_OPERATOR=reviewer expect_code 0 approve-pr demo --round 2
test "$(git rev-parse main)" = "$base"
"$bin" pr demo > "$tmp/pr"
grep -q 'Comment #4 lib.blood:4 Keep this' "$tmp/pr"
grep -q 'Changes requested Cover the zero case' "$tmp/pr"
if grep -q 'Explain this' "$tmp/pr"; then exit 1; fi
expect_code 0 merge demo --approve
"$bin" reviews demo > "$tmp/reviews"
python3 - "$tmp/reviews" <<'PY'
import json,sys
j=json.load(open(sys.argv[1]))
assert j['round']==2 and len(j['reviews'])==8
r=j['reviews']
assert r[0]['kind']=='deleted' and r[0]['note']==''
assert r[3]['note']=='verified' and r[4]['note']=='Keep this'
assert [x['kind'] for x in r[5:]]==['approval','changes','approval']
assert r[-1]['operator']=='reviewer'
PY
