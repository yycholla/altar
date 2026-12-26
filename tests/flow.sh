#!/bin/bash
set -euo pipefail
bin=$(realpath "${1:-./altar}")
flow=$(realpath tools/altar-flow)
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
base=$(git rev-parse HEAD)
git switch -qc left
echo left > left
git add . && git commit -qm left
git switch -qc right main
echo right > right
git add . && git commit -qm right
git switch -q main
run() { "$flow" "$tmp/plan" --altar "$bin" "$@" > "$tmp/result"; }
echo '{"tasks":{"one":{"commit":"left","needs":["two"]},"two":{"commit":"right","needs":["one"]}}}' > "$tmp/plan"
if run --dry-run; then exit 1; fi
echo '{"tasks":{"one":{"prompt":"Do something"}}}' > "$tmp/plan"
if run; then exit 1; fi
echo '{"tasks":{"one":{"commit":"left","checks":[{"name":"left","run":"test -f left"}]},"two":{"commit":"right"}}}' > "$tmp/plan"
run
branch=$(python3 -c 'import json,sys; d=json.load(open(sys.argv[1]));assert d["outcome"]=="pass"; print(d["branch"])' "$tmp/result")
git show "$branch:left" | grep -qx left
git show "$branch:right" | grep -qx right
test "$(git rev-parse main)" = "$base"
test -z "$(git status --porcelain)"
echo '{"tasks":{"bad":{"commit":"left","checks":[{"name":"reject","run":"false"}]},"next":{"commit":"right","needs":["bad"]}}}' > "$tmp/plan"
if run; then exit 1; fi
python3 - "$tmp/result" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
assert d['tasks']['bad']['outcome']=='fail' and d['tasks']['next']['outcome']=='blocked' and 'branch' not in d
PY
