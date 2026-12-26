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
for i in range(6):
    p=pathlib.Path(os.environ['XDG_STATE_HOME'])/'altar/jobs'/f'case{i}'
    p.mkdir()
    good=i<3
    job=dict(id=p.name,repo='/signals',base='a',branch='',task='',why='',commit='b',turns=1,
             cost_usd=0 if good else 2,agent='codex',effort='high' if good else 'low',
             first_outcome='pass' if good else 'fail',outcome='pass' if good else 'fail',
             status='committed',started=500000 if good else 1500000,
             observed=[dict(name='test checkout',passed=good)]*2)
    (p/'job.json').write_text(json.dumps(job))
signals=json.loads(subprocess.check_output([sys.argv[1],'dashboard']))[-1]
assert signals['suggested']['effort']=='high' and signals['suggested']['priced']==0
assert signals['health']['trend']=='down'
assert signals['health']['open_failures']==['case3','case4','case5']
assert signals['failures'][0]['jobs']==signals['health']['open_failures']
assert 'base and candidate' in signals['failures'][0]['advice']
PY
