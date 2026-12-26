#!/bin/bash
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
unset ALTAR_NO_CACHE
export XDG_CACHE_HOME="$tmp/cache" XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
mkdir -p "$XDG_CONFIG_HOME/altar"
policy="$XDG_CONFIG_HOME/altar/policy.json"
jobs="$XDG_STATE_HOME/altar/jobs"
for id in old recent live; do
    mkdir -p "$jobs/$id/review"
    status=failed ended=1
    if [[ $id == recent ]]; then ended=$(date +%s); fi
    if [[ $id == live ]]; then status=running; fi
    echo "{\"id\":\"$id\",\"repo\":\"$tmp\",\"task\":\"test\",\"status\":\"$status\",\"ended\":$ended,\"base\":\"\",\"commit\":\"\",\"branch\":\"\",\"cost_usd\":0,\"turns\":0,\"why\":\"\"}" > "$jobs/$id/job.json"
    touch "$jobs/$id/"{,review/}agent.jsonl{,.err}
done
"$bin" prune | grep -q 'Removed 0'
echo '{"log_retention_days":1}' > "$policy"
"$bin" prune | grep -q 'Removed 4'
test -f "$jobs/old/job.json"
test ! -e "$jobs/old/review/agent.jsonl.err"
test -f "$jobs/recent/review/agent.jsonl"
test -f "$jobs/live/agent.jsonl"
"$bin" prune | grep -q 'Removed 0'
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny" }' > package.blood
echo 'namespace tiny
test "warm" { assert true }' > lib.blood
git add .
git commit -qm base
echo fake-token-for-local-test > "$XDG_CONFIG_HOME/altar/claude-token"
cat > "$tmp/stub" <<'STUB'
#!/bin/sh
read -r request
test -d /tmp/store/k2 || exit 42
test ! -e /tmp/store/poison || exit 43
touch /tmp/store/poison || exit 44
test -z "$XDG_RUNTIME_DIR" || exit 1
if unshare -Ur true 2>/dev/null; then exit 1; fi
if dd if=/dev/zero of=/tmp/limit bs=1M count=6 2>/dev/null; then exit 1; fi
rm -f /tmp/limit
case "$request" in *large*) truncate -s 8M large ;; esac
echo '{"type":"result","subtype":"success","is_error":false,"result":"Test report","total_cost_usd":0.25,"num_turns":1}'
STUB
chmod +x "$tmp/stub"
run() {
    result=0
    bwrap --bind / / --dev /dev --proc /proc --ro-bind "$tmp/stub" /usr/bin/claude -- "$bin" run "$1" --agent claude --budget 1 --json > "$tmp/result" 2>&1 || result=$?
    cat "$tmp/result"
}
memory=512
if [[ ! -S ${XDG_RUNTIME_DIR:-/nonexistent}/bus ]]; then memory=0; fi
printf '{"max_agents":2,"max_memory_mib":%s,"max_disk_mib":8,"max_spend_usd":1.25}\n' "$memory" > "$policy"
run small
grep -q '"status":"unchanged"' "$tmp/result"
run large
grep -q 'disk limit' "$tmp/result"
run final
grep -q 'cumulative spending ceiling' "$tmp/result"
