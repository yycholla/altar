#!/bin/bash
set -euo pipefail
bin=$(realpath "${1:-./altar}")
verify=$(realpath tools/altar-verify)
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
echo one > "$tmp/external.lock"
echo '{"projects":[{"repo":"'"$PWD"'","branch":"main","inputs":["'"$tmp"'/external.lock"]}]}' > "$tmp/config.json"
sweep() { "$verify" --altar "$bin" "$tmp/config.json"; }
sweep | grep '"reasons": \["initial"\]'
sweep | grep '"checked": false'
echo two > "$tmp/external.lock"
sweep | grep '"reasons": \["dependency"\]'
mkdir -p "$XDG_CONFIG_HOME/altar"
echo '{"version":"new"}' > "$XDG_CONFIG_HOME/altar/policy.json"
sweep | grep '"reasons": \["stale evidence"\]'
echo 'test "bad" { assert false }' >> lib_tests.blood
git commit -qam regression
code=0
sweep > "$tmp/out" || code=$?
test "$code" = 4
grep '"reasons": \["revision"\]' "$tmp/out"
code=0
sweep > "$tmp/out" || code=$?
test "$code" = 4
grep '"checked": false' "$tmp/out"
