#!/bin/bash
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_STATE_HOME="$tmp"
python3 - "${1:-./altar}" <<'PY'
import json,os,pathlib,subprocess,sys
for i in range(3):
    p=pathlib.Path(os.environ["XDG_STATE_HOME"])/'altar/jobs'/str(i)
    p.mkdir(parents=True)
    j=dict(id=str(i),repo='/b' if i==0 else '/a',base='a',branch='',task='',why='',commit='b',turns=0,cost_usd=i,status='merged',started=500000,merged_at=500100,first_outcome='pass',deliveries=[dict(at=t,outcome=o,operator='me',reason='test') for t,o in [(500120,'delivered'),(1500000,'reverted')]])
    (p/'job.json').write_text(json.dumps(j))
a,b=json.loads(subprocess.check_output([sys.argv[1],'dashboard']))
assert a['repo']=='/a' and a['attempts']==2 and a['reported_usd_per_merge']==1.5
assert b['repo']=='/b' and b['unpriced']==1
assert a['delivery_weeks'][0]['lead_seconds']==40 and a['delivery_weeks'][1]['reverted']==2
PY
