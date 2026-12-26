#!/bin/bash
# Exercise Assay's real report format and replay a known arithmetic regression.
set -euo pipefail
bin=$(realpath "${2:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
cp -- "${1:?Pass the path to the Assay executable}" "$tmp/assay"
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
mkdir -p "$XDG_CONFIG_HOME/altar"
printf '{"assay_path":"%s/assay"}\n' "$tmp" > "$XDG_CONFIG_HOME/altar/policy.json"
if [[ -n ${ANTT_ROOT:-} ]]; then
    printf '{"assay_path":"%s/assay","referee_path":"%s","min_proof_percent":100}\n' "$tmp" "$ANTT_ROOT" > "$XDG_CONFIG_HOME/altar/policy.json"
fi
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo '{"prove":["tiny.probe"]}' > altar.json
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
echo '{}' > altar.json
git commit -qam overflow
bad_commit=$(git rev-parse HEAD)
result=0
"$bin" gate HEAD --base main --json > "$tmp/bad" || result=$?
cat "$tmp/bad"
test "$result" = 1
grep -q '"status":"REFUSED"' "$tmp/bad"
grep -q 'lost proof' "$tmp/bad"
# Discover the modified helper and its unchanged caller without a target list.
echo '{"prove_changed":true}' > altar.json
git add altar.json
git commit -qm auto
auto=$(git rev-parse HEAD)
sed -i 's/(a + b) \/ 2/a + (b - a) \/ 2/' lib.blood
git commit -qam fix
result=0
"$bin" gate HEAD --base "$auto" --json > "$tmp/auto" || result=$?
test "$result" = 3
python3 - "$tmp/auto" "$tmp/bad" <<'PYTEST'
import json,sys,pathlib
auto,bad = [json.load(open(x)) for x in sys.argv[1:]]
assert not auto["fails"] and all(x.startswith("lost proof in tiny.middle") for x in auto["asks"])
assert {'tiny.middle','tiny.probe'} <= {x['function'] for x in auto['claims']}
assert bad['regressions']
PYTEST
"$bin" adopt "$bad_commit" 0 --base main
if "$bin" adopt "$bad_commit" 0 --base main; then exit 1; fi
BLOOD_DB="$tmp/store" blood test
echo changed >> "$tmp/assay"
result=0
"$bin" status main --base main || result=$?
test "$result" = 4
