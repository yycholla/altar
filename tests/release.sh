#!/bin/bash
# Exercise the built CLI with disposable state and real Git refs.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
installer=$(realpath "$(dirname "$0")/../tools/install-release")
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
printf 'Package { name: "tiny", entry: "tiny.main", caps: [.Stdio], test_caps: [.Stdio] }\n' > package.blood
printf 'namespace tiny\n\npub fn double(x: u64) -> u64 { x * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
printf 'namespace tiny\n\npub fn main() -> u8 { if double(2) == 4 { 0 } else { 1 } }\n' > main.blood
git add .
git commit -qm base
base=$(git rev-parse HEAD)
git switch -qc altar/demo
echo '// candidate' >> lib.blood
if [[ ${MULTI:-0} == 1 ]]; then
    cat > altar.json <<'JSON'
{"checks":[{"name":"adopted","run":"blood build -o tool && cp tool worker && mkdir -p web/js && echo hello > web/js/main.js"}],"release":{"check":"adopted","programs":["tool","worker"],"assets":["web"]}}
JSON
else
    echo '{"checks":[{"name":"adopted","run":"test -f main.blood"}]}' > altar.json
fi
git add altar.json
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
expect_code 2 release demo v1
expect_code 2 release demo ../unsafe
echo '{"guard":["lib.blood"]}' > "$policy"
expect_code 3 rejudge demo
expect_code 0 merge demo --approve --reason "Reviewed lib"
echo '{}' > "$policy"
expect_code 2 release demo changed
echo '{"guard":["lib.blood"]}' > "$policy"
# An uncommitted edit must not leak into the bundle.
echo broken > main.blood
"$bin" release demo v1 > "$tmp/bundle" &
builder=$!
for ((i=0; i<500; i++)); do
    if grep -q '"version":"v1"' "$(dirname "$job")/release.json" && grep -q '"error":""' "$(dirname "$job")/release.json"; then break; fi
    sleep 0.02
done
expect_code 2 release demo competing
wait "$builder"
bundle=$(cat "$tmp/bundle")
test ! -e "$XDG_STATE_HOME/altar/releases/demo/competing"
grep -q '"version":"v1"' "$(dirname "$job")/release.json"
grep -q '"error":""' "$(dirname "$job")/release.json"
"$installer" "$tmp/install" --bundle "$bundle"
if [[ ${MULTI:-0} == 1 ]]; then
    "$tmp/install/current/tool"
    "$tmp/install/current/worker"
    grep -qx hello "$tmp/install/current/web/js/main.js"
    test ! -x "$tmp/install/current/web/js/main.js"
else
    "$tmp/install/current/program"
fi
(cd "$bundle" && sha256sum -c SHA256SUMS)
python3 - "$bundle" "$candidate" <<'PY'
import json, sys, pathlib
p = json.loads((pathlib.Path(sys.argv[1]) / "provenance.json").read_text())
assert p['commit'] == sys.argv[2] and p['version'] == 'v1' and p['job'] == 'demo'
assert p['integrated_checks'] == ['adopted']
assert p['outcome'] == 'ask' and p['validated_at'] >= p['merged_at']
PY
expect_code 2 release demo v1
git commit -qm moved --allow-empty
expect_code 2 release demo v2
grep -q "target branch has moved" "$(dirname "$job")/release.json"
test ! -e "$XDG_STATE_HOME/altar/releases/demo/v2"
