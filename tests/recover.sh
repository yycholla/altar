#!/bin/bash
set -euo pipefail
bin=$(realpath "${1:-./foundry}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
jobs="$XDG_STATE_HOME/foundry/jobs"
fixture() {
    mkdir -p "$jobs/$1"
    cat > "$jobs/$1/job.json" <<JSON
{"id":"$1","repo":"$tmp","task":"test","status":"$2","pid":$3,"base":"","commit":"candidate","branch":"","cost_usd":0,"turns":0,"why":"","outcome":"pass","judged_subject":"stale"}
JSON
}
fixture live running "$$"
fixture lost running 0
fixture gate judging 0
if "$bin" recover live; then exit 1; fi
grep -q '"status":"running"' "$jobs/live/job.json"
"$bin" recover lost
grep -q '"status":"failed"' "$jobs/lost/job.json"
"$bin" recover gate
grep -q '"status":"committed"' "$jobs/gate/job.json"
grep -q '"commit":"candidate"' "$jobs/gate/job.json"
grep -q '"outcome":""' "$jobs/gate/job.json"
grep -q '"judged_subject":""' "$jobs/gate/job.json"
if "$bin" recover gate; then exit 1; fi
