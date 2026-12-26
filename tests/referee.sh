#!/bin/bash
# Exercise the isolated referee handoff and snapshot without installing either prover.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
mkdir -p "$XDG_CONFIG_HOME/altar" "$tmp/referee/target/release" "$tmp/referee/lib"
echo "{\"assay_path\":\"$tmp/assay\",\"referee_path\":\"$tmp/referee\"}" > "$XDG_CONFIG_HOME/altar/policy.json"
cat > "$tmp/assay" <<'STUB'
#!/bin/sh
set -eu
"$ASSAY_REFEREE/target/release/antt" >&2
printf '%s\n  proved   safe\n' "$1"
STUB
cat > "$tmp/referee/target/release/antt" <<'STUB'
#!/bin/sh
cat "$ASSAY_REFEREE/lib/result"
STUB
chmod +x "$tmp/assay" "$tmp/referee/target/release/antt"
echo 'referee: 1 claims, both prove 1, only assay 0, only AnTT 0' > "$tmp/referee/lib/result"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo '{"prove":["tiny.probe"]}' > altar.json
echo 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }' > package.blood
printf 'namespace tiny\n\npub fn probe() -> u64 { 1 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "probe" { assert tiny.probe() == 1 }\n' > lib_tests.blood
git add .
git commit -qm base
"$bin" gate main --base main --json > "$tmp/ok"
grep -Eq '"referee_sha256":"[0-9a-f]{64}"' "$tmp/ok"
echo 'referee: 1 claims, both prove 0, only assay 1, only AnTT 0' > "$tmp/referee/lib/result"
code=0
"$bin" status main --base main || code=$?
test "$code" = 4
if "$bin" gate main --base main > "$tmp/rejected" 2>&1; then exit 1; fi
grep -q 'independent proof disagreement' "$tmp/rejected"
