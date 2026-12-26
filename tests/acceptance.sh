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
git switch -qc candidate
echo expected > answer
git add answer
git commit -qm candidate
spec=$tmp/spec.json
expect_code() {
    local expected=$1 code=0
    shift
    "$bin" "$@" > "$tmp/result" 2>&1 || code=$?
    cat "$tmp/result"
    test "$code" = "$expected"
}
echo '{"checks":[{"name":"expected answer","run":"grep -qx expected answer"}],"allow":["answer"]}' > "$spec"
expect_code 0 gate HEAD --spec "$spec"
grep -q 'passed   acceptance: expected answer' "$tmp/result"
expect_code 0 status HEAD --spec "$spec"
expect_code 4 status HEAD
echo '{"checks":[{"name":"different answer","run":"grep -qx different answer"}],"deny":["answer"]}' > "$spec"
expect_code 4 status HEAD --spec "$spec"
expect_code 1 gate HEAD --spec "$spec"
grep -q 'outside task scope: answer' "$tmp/result"
grep -q 'acceptance: different answer failed' "$tmp/result"
echo '{"review":["read the answer"]}' > "$spec"
expect_code 3 gate HEAD --spec "$spec"
grep -q 'approve  acceptance: read the answer' "$tmp/result"
expect_code 2 run $'answer\n---altar---\n{"review":[]}'
grep -q 'spec needs' "$tmp/result"
expect_code 2 run $'answer\n---foundry---\n{"review":[]}'
grep -q 'spec needs' "$tmp/result"
expect_code 2 run $'answer\n---altar---\n{}\n---foundry---\n{"review":["x"]}'
grep -q 'give one specification' "$tmp/result"
echo '{"review":["read the answer"],"checks":[{"name":"expected answer","run":"cat answer"}],"allow":["answer"]}' > "$spec"
expect_code 3 gate HEAD --spec "$spec" --json
python3 - "$tmp/result" <<'PY'
import json,sys
rows = {r['name']:r for r in json.load(open(sys.argv[1]))['criteria']}
assert rows['Task scope']['out']=='answer'
assert rows['acceptance: read the answer']['state']=='ask'
row=rows['acceptance: expected answer']
assert row['state']=='pass' and 'expected' in row['out']
PY
mkdir -p "$XDG_CONFIG_HOME/altar"
policy="$XDG_CONFIG_HOME/altar/policy.json"
base=$(git rev-parse main)
exception() {
    printf '{"version":"2026.1","checks":[{"name":"service","run":"false"}],"exceptions":[{"repo":"%s","base":"%s","check":"service","reason":"maintenance","expires":%s}]}\n' "$PWD" "$base" "$1" > "$policy"
}
exception "$(($(date +%s)+3600))"
expect_code 3 gate HEAD --json
grep -q 'maintenance' "$tmp/result"
exception 1
expect_code 4 status HEAD
expect_code 1 gate HEAD --json
"$bin" compliance --repo . > "$tmp/compliance"
python3 - "$tmp/compliance" <<'PY'
import json,sys
report=json.load(open(sys.argv[1]))
assert report['exceptions']==1 and report['failed']>=2
assert report['decisions'][-1]['outcome']=='fail'
assert json.loads(report['decisions'][-1]['policy'])['version']=='2026.1'
PY
