#!/bin/bash
# A diagnostic rerun must never replace the gate's evidence.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
job="$XDG_STATE_HOME/altar/jobs/demo"
mkdir -p "$job"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny" }' > package.blood
cat > lib.blood <<'BLOOD'
namespace tiny
test "same" { assert true }
test "same prefix" { assert false }
BLOOD
git add .
git commit -qm base
head=$(git rev-parse HEAD)
echo 'invalid checkout' > lib.blood
cat > "$job/job.json" <<JSON
{"id":"demo","repo":"$PWD","task":"test","status":"committed","pid":0,"base":"$head","commit":"$head","branch":"main","cost_usd":0,"turns":0,"why":"","outcome":"fail"}
JSON
cat > "$job/gate.json" <<JSON
{"commit":"$head","base":"$head","pid":123,"ended":1,"tests":[{"name":"tiny.same","state":"fail"},{"name":"tiny.same prefix","state":"fail"},{"name":"tiny.other","state":"pass"}]}
JSON
sha256sum "$job"/{job,gate}.json > "$tmp/before"
"$bin" retest demo tiny.same --json | grep '"state":"pass"'
code=0
"$bin" retest demo 'tiny.same prefix' || code=$?
test "$code" = 1
grep '"state":"fail"' "$job/retest.json"
for name in tiny.other unknown; do
    code=0
    "$bin" retest demo "$name" || code=$?
    test "$code" = 2
done
sha256sum -c "$tmp/before"
sed -i "s/$head/stale/g" "$job/gate.json"
if "$bin" retest demo tiny.same; then exit 1; fi
