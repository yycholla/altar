#!/bin/bash
# Exercise Assay's real report format and replay a known arithmetic regression.
set -euo pipefail
bin=$(realpath "${2:-./foundry}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cp -- "${1:?Pass the path to the Assay executable}" "$tmp/assay"
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
mkdir -p "$XDG_CONFIG_HOME/foundry"
printf '{"assay_path":"%s/assay"}\n' "$tmp" > "$XDG_CONFIG_HOME/foundry/policy.json"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Foundry
git config user.email test@example.invalid
git config commit.gpgsign false
echo '{"prove":["tiny.probe"]}' > foundry.json
echo 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }' > package.blood
cat > lib.blood <<'BLOOD'
namespace tiny

pub fn middle(a: u64, b: u64) -> u64
    requires a <= b
    ensures { r => a <= r && r <= b }
{
    a + (b - a) / 2
}

pub fn probe(lo: u64, hi: u64) -> u64
    requires lo < hi
    ensures { r => lo <= r && r < hi }
{
    middle(lo, hi - 1)
}
BLOOD
printf 'namespace tiny.lib_tests\n\ntest "middle" { assert tiny.probe(2, 5) == 3 }\n' > lib_tests.blood
git add .
git commit -qm base
"$bin" gate main --base main --json > "$tmp/good" || { cat "$tmp/good"; exit 1; }
grep -q '"status":"proved"' "$tmp/good"
grep -q '"function":"tiny.middle"' "$tmp/good"
grep -q '"status":"assumes"' "$tmp/good"
"$bin" status main --base main
git switch -qc regression
sed -i 's/a + (b - a)/(a + b)/' lib.blood
echo '{}' > foundry.json
git commit -qam overflow
result=0
"$bin" gate HEAD --base main --json > "$tmp/bad" || result=$?
cat "$tmp/bad"
test "$result" = 1
grep -q '"status":"REFUSED"' "$tmp/bad"
grep -q 'lost proof' "$tmp/bad"
echo changed >> "$tmp/assay"
result=0
"$bin" status main --base main || result=$?
test "$result" = 4
