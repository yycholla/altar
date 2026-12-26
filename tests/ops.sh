#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_STATE_HOME="$tmp/state" XDG_CONFIG_HOME="$tmp/config"
bin=${1:-./altar}
ops() { tools/altar-ops --altar "$bin" "$@"; }
reject() { if ops "$@" > "$tmp/error" 2>&1; then exit 1; fi; grep -q 'altar-ops:' "$tmp/error"; }
state="$tmp/state/foundry"
job="$state/jobs/demo"
repo="$tmp/repo"
mkdir -p "$job" "$state/decisions" "$tmp/config/altar" "$state/releases/demo/v1"
git init -qb main "$repo"
echo initial > "$repo/readme"
git -C "$repo" add .
git -C "$repo" -c commit.gpgsign=false -c user.email=fixture@example.invalid -c user.name=fixture commit -qm initial
oid=$(git -C "$repo" rev-parse HEAD)
echo '{"version":"1"}' > "$tmp/config/altar/policy.json"
echo secret > "$tmp/config/altar/token"
echo secret > "$job/log"
echo '{}' > "$state/decisions/a.json"
echo '{}' > "$state/releases/demo/v1/provenance.json"
echo app > "$state/releases/demo/v1/app"
chmod +x "$state/releases/demo/v1/app"
record() {
    echo "{\"id\":\"demo\",\"repo\":\"$repo\",\"base\":\"$oid\",\"branch\":\"main\",\"task\":\"private\",\"why\":\"\",\"commit\":\"$oid\",\"turns\":0,\"cost_usd\":0,\"status\":\"$1\"}" > "$job/job.json"
}
record running
reject backup "$tmp/busy"
test ! -e "$tmp/busy"
test -z "$(ops notify)"
record committed
ops notify > "$tmp/event"
grep -q committed "$tmp/event"
! grep -q private "$tmp/event"
test -z "$(ops notify)"
record merged
ops notify | grep -q merged
ops maintain "$tmp/backups" | grep -q '"drill": "passed"'
snap=$(echo "$tmp/backups"/*)
ops restore "$snap" "$tmp/recovered"
test -x "$tmp/recovered/state/altar/releases/demo/v1/app"
test -e "$tmp/recovered/state/altar/decisions/a.json"
test ! -e "$tmp/recovered/state/altar/jobs/demo/log"
test ! -e "$tmp/recovered/config/altar/token"
cmp "$tmp/config/altar/policy.json" "$tmp/recovered/config/altar/policy.json"
reject restore "$snap" "$tmp/recovered"
reject backup "$snap"
ln -s /etc/passwd "$snap/link"
reject drill "$snap"
unlink "$snap/link"
echo changed >> "$snap/state/altar/jobs/demo/job.json"
reject restore "$snap" "$tmp/bad"
test ! -e "$tmp/bad"
record judging
ops maintain "$tmp/partial" > "$tmp/report"
grep -q '"active_jobs": \["demo"\]' "$tmp/report"
record merged
mv "$repo" "$tmp/moved"
reject backup "$tmp/missing"
ops maintain "$tmp/incomplete" > "$tmp/report"
grep -q '"drill": "partial"' "$tmp/report"
grep -q '"jobs": 1' "$tmp/report"
grep -Fq "$repo" "$tmp/report"
