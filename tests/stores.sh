#!/bin/bash
# Exercise real gate sandboxes and inspect publication independently of verdicts.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state" XDG_CACHE_HOME="$tmp/cache"
unset ALTAR_NO_CACHE
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny", entry: "tiny.main", caps: [.Stdio], test_caps: [.Fs, .Env] }' > package.blood
cat > lib.blood <<'BLOOD'
namespace tiny
pub fn main() -> u8 { 0 }
test "fresh" { assert main() == 0 }
test "removed" { assert true }
BLOOD
mkdir tools
cat > tools/prepare-build-cache <<'HOOK'
#!/bin/sh
set -eu
cat lib.blood > "$ALTAR_BUILD_CACHE/base"
HOOK
chmod +x tools/prepare-build-cache
cat > altar.json <<'JSON'
{"guard":["tools/prepare-build-cache"],"release":{"check":"writer","programs":["demo"]},"checks":[
  {"name":"other reads","reads":["~/.blood/bin"],"run":"test -z \"$ALTAR_BUILD_CACHE\""},
  {"name":"writer","run":"test -d .blood/store/k2 && test -s $ALTAR_BUILD_CACHE/base && touch $ALTAR_BUILD_CACHE/poison .blood/store/poison && blood build -o /tmp/demo"},
  {"name":"reader","run":"test ! -e .blood/store/poison && test ! -e $ALTAR_BUILD_CACHE/poison && test \"$BLOOD_NO_VERDICT_CACHE\" = 1"}
]}
JSON
git add .
git commit -qm base
base=$(git rev-parse HEAD)
git switch -qc work
echo ' ' >>lib.blood
git commit -qam candidate
slot="$XDG_CACHE_HOME/altar/stores/$(printf %s "$PWD" | sha256sum | cut -c1-64)"
snapshot="$slot/current"
"$bin" gate HEAD --json > "$tmp/first"
grep -q '"outcome":"pass"' "$tmp/first"
grep -q '"passed":\["other reads","writer","reader"\]' "$tmp/first"
grep -q "$base" "$snapshot/identity"
grep -Eq '^[0-9a-f]{64}$' "$snapshot/identity"
test ! -e "$snapshot/store/poison"
test ! -e "$slot/build/inputs/poison"
git show main:lib.blood | cmp - "$slot/build/inputs/base"
build_stamp=$(stat -c '%i-%y' "$slot/build/identity")
stamp=$(stat -c '%i-%y' "$snapshot/identity")
"$bin" gate HEAD --json > "$tmp/second"
test "$build_stamp" = "$(stat -c '%i-%y' "$slot/build/identity")"
test "$stamp" = "$(stat -c '%i-%y' "$snapshot/identity")"
# Exercise the real inventory, signature map and manifest diff in this same gate.
sed -i 's/u8 { 0 }/u8 { 1 }/; /test "removed"/d' lib.blood
echo 'pub fn peek() -> str needs { std.sys.Fs } { std.sys.Fs.read_text("/x") ?? "" }' >>lib.blood
sed -i 's/\[.Stdio\]/[.Net, .Stdio]/' package.blood
git commit -qam broken
if "$bin" gate HEAD --json > "$tmp/broken"; then exit 1; fi
grep -q 'test failed: tiny.fresh' "$tmp/broken"
grep -q 'test is gone: tiny.removed' "$tmp/broken"
grep -q 'the root package now needs std.sys.Fs' "$tmp/broken"
grep -q 'package.blood changed' "$tmp/broken"
test "$stamp" = "$(stat -c '%i-%y' "$snapshot/identity")"
git switch -q main
git config altar.cacheBranch missing
if "$bin" gate work --json > "$tmp/cold"; then exit 1; fi
grep -q 'test failed: tiny.fresh' "$tmp/cold"
test "$stamp" = "$(stat -c '%i-%y' "$snapshot/identity")"
git config altar.cacheBranch main
# An explicit alternate base cannot authorize publication.
if "$bin" gate work --base work --json > "$tmp/untrusted"; then exit 1; fi
grep -q 'test failed: tiny.fresh' "$tmp/untrusted"
test "$stamp" = "$(stat -c '%i-%y' "$snapshot/identity")"
test "$build_stamp" = "$(stat -c '%i-%y' "$slot/build/identity")"
touch "$snapshot/store/corrupt" "$slot/build/inputs/corrupt"
"$bin" gate HEAD --json > "$tmp/repaired"
test ! -e "$snapshot/store/corrupt"
test ! -e "$slot/build/inputs/corrupt"
test "$(find "$slot" -mindepth 1 -maxdepth 1 | wc -l)" = 4
echo 'compiler snapshot isolation and recovery passed'
