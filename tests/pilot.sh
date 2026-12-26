#!/bin/bash
# A diagnostic rerun must never replace the gate's evidence.
set -euo pipefail
pilot=$(realpath tools/altar-pilot)
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
job="$XDG_STATE_HOME/altar/jobs/demo"
mkdir -p "$job"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny" }' > package.blood
cat > lib.blood <<'BLOOD'
namespace tiny
test "same" { assert true }
test "same prefix" { assert false }
BLOOD
git add .
git commit -qm base
head=$(git rev-parse HEAD)
echo 'invalid checkout' > lib.blood
cat > "$job/job.json" <<JSON
{"id":"demo","repo":"$PWD","task":"test","status":"committed","pid":0,"base":"$head","commit":"$head","branch":"main","cost_usd":0,"turns":0,"why":"","outcome":"fail"}
JSON
echo '{"retests":[{"repo":"'"$PWD"'","test":"tiny.same"}]}' > "$tmp/config.json"
run() { "$pilot" --altar "$bin" "$tmp/config.json" "$@"; }
python3 - "$job" <<'PY'
import json,pathlib,sys,time
p=pathlib.Path(sys.argv[1])
j=json.loads((p/'job.json').read_text())
j.update(first_outcome="fail",review_round=1)
(p/'job.json').write_text(json.dumps(j))
(p/'gate.json').write_text(json.dumps(dict(commit=j['commit'],base=j['base'],pid=123,ended=int(time.time()),tests=[dict(name="tiny.same",state="fail")])))
PY
run --apply | grep '"decision": "hold"'
test ! -e "$job/retest.json"
python3 - "$job" <<'PY'
import json,pathlib,sys
p=pathlib.Path(sys.argv[1])
j=json.loads((p/'job.json').read_text())
for i in range(4):
    q=p.parent/f'prior{i}'
    q.mkdir()
    (q/'job.json').write_text(json.dumps(dict(j,id=q.name,first_outcome="pass",outcome="pass",status="merged")))
PY
run | grep '"decision": "eligible"'
test ! -e "$job/retest.json"
sed -i 's/"state": "fail"/"change": "edited", "state": "fail"/' "$job/gate.json"
run --apply | grep 'unchanged allowlisted'
sed -i 's/"change": "edited", //' "$job/gate.json"
sha256sum "$job"/{job,gate}.json > "$tmp/before"
run --apply | grep '"diagnostic": "pass"'
run --apply | grep 'already attempted'
sha256sum -c "$tmp/before"
test "$(find "$XDG_STATE_HOME/altar-pilot" -name 'attempt-*.json' | wc -l)" = 1
