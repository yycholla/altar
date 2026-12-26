#!/bin/bash
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
mkdir -p "$XDG_CONFIG_HOME/altar"
cat > "$XDG_CONFIG_HOME/altar/policy.json" <<'JSON'
{"profiles":["library"],"boundaries":[{"caller":"tiny.probe","forbidden":"tiny.forbidden"}],"benchmarks":[{"name":"units","run":"cat score","tolerance_percent":5}],"deny_dependencies":["banned"]}
JSON
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }' > package.blood
cat > lib.blood <<'BLOOD'
namespace tiny

pub fn forbidden(a: u64) -> u64 { a }
pub fn probe(a: u64) -> u64
    requires a < 10
{
    a
}
BLOOD
printf 'namespace tiny.lib_tests\n\ntest "probe" { assert tiny.probe(2) == 2 }\n' > lib_tests.blood
echo 100 > score
git add .
git commit -qm base
git switch -qc candidate
sed -i 's/< 10/< 11/;s/^    a$/    forbidden(a)/' lib.blood
echo 110 > score
mkdir nested
echo 'Dependency { name: "banned" }' > nested/package.lock
git add .
git commit -qm candidate
result=0
"$bin" gate HEAD --base main --json > "$tmp/out" || result=$?
trap 'cat "$tmp/out"' ERR
test "$result" = 1
grep -q 'contract changed: tiny.probe' "$tmp/out"
grep -q 'new forbidden call: tiny.probe' "$tmp/out"
grep -q 'prohibited dependency: banned' "$tmp/out"
echo '{"benchmarks":[{"name":"units","run":"cat score","tolerance_percent":5}]}' > "$XDG_CONFIG_HOME/altar/policy.json"
result=0
"$bin" gate HEAD --base main --json > "$tmp/out" || result=$?
test "$result" = 1
grep -q 'performance regression: units' "$tmp/out"
