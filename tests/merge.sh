#!/bin/bash
# Exercise the built CLI with disposable state and real Git refs.
set -euo pipefail
bin=$(realpath "${1:-./foundry}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
job="$XDG_STATE_HOME/foundry/jobs/demo/job.json"
policy="$XDG_CONFIG_HOME/foundry/policy.json"
mkdir -p "$(dirname "$job")" "$(dirname "$policy")"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Foundry
git config user.email test@example.invalid
git config commit.gpgsign false
printf 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }\n' > package.blood
printf 'namespace tiny\n\npub fn double(x: u64) -> u64 { x * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
git add .
git commit -qm base
base=$(git rev-parse HEAD)
git switch -qc foundry/demo
echo '// candidate' >> lib.blood
git commit -qam candidate
candidate=$(git rev-parse HEAD)
git switch -q main
cat > "$job" <<JSON
{"id":"demo","repo":"$PWD","base":"$base","task":"fixture","status":"committed","why":"","branch":"foundry/demo","commit":"$candidate","cost_usd":0,"turns":1,"into":"main","outcome":"pass"}
JSON
expect_code() {
    local expected=$1 code=0
    shift
    "$bin" "$@" || code=$?
    test "$code" = "$expected"
}
echo '{"guard":["lib.blood"]}' > "$policy"
expect_code 2 merge demo --approve
expect_code 3 rejudge demo
expect_code 2 merge demo
echo '{}' > "$policy"
expect_code 4 status foundry/demo --base main
expect_code 2 merge demo --approve
echo '{"guard":["lib.blood"]}' > "$policy"
# Start with valid approval evidence, then try to use it while it is being replaced.
expect_code 3 rejudge demo &
worker=$!
for ((i=0; i<500; i++)); do
    if grep -q '"status":"judging"' "$job"; then break; fi
    sleep 0.01
done
grep -q '"status":"judging"' "$job"
expect_code 2 merge demo --approve
expect_code 2 rejudge demo
wait "$worker"
test "$(git rev-parse main)" = "$base"
expect_code 0 merge demo --approve --reason "Reviewed the library change"
test "$(git rev-parse main)" = "$candidate"
grep -q '"approval_reason":"Reviewed the library change"' "$job"
expect_code 2 merge demo --approve
