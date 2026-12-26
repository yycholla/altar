#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
tools/evaluate --altar "${1:-./altar}" > "$tmp/ref"
tools/evaluate --altar "${1:-./altar}" --baseline "$tmp/ref" --faults > "$tmp/fault"
python3 - "$tmp" <<'PY'
import json, pathlib, sys
p=pathlib.Path(sys.argv[1])
ref=json.loads((p/'ref').read_text())
bad=json.loads((p/'fault').read_text())
assert ref['pass_rate']==1 and ref['reported_usd'] is None, ref
assert bad['lost']==['api','refactor'] and bad['regression_rate']==2/3, bad
assert bad['tasks'][1]['outcome']==bad['tasks'][2]['outcome']=='fail', bad
assert 'oracle' in str(bad['tasks'][1]['failures']), bad
PY
python3 - "$tmp/ref" <<'PY'
import json,sys
r=json.load(open(sys.argv[1]))
assert r["tokens"] is None and all(t["job"] is None for t in r["tasks"])
PY
