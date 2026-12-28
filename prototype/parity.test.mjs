import test from 'node:test'
import assert from 'node:assert/strict'
import {diffRows,highlight,runtimeSummary,ritualState} from './parity.js'

const context = Array.from({length:299},(_,i) => ({text:' context',number:i+1,tone:''}))
const changes = [
  {text:'-let 🔴 = 12',number:0,tone:'removed'},
  {text:'-gone',number:0,tone:'removed'},
  {text:'+let 🔴 = 42',number:300,tone:'added'}
]
test('pairs replacements before paging and uses UTF-8 offsets on each side',() => {
  const start = Array(299).fill('')
  const shades = {old:[...start,'b4a7f2','c4'],new:[...start,'b4a7f2']}
  const rows = diffRows([...context,...changes],shades,true,true)
  assert.equal(rows.length,301)
  const {tokens,previous} = highlight(rows[299],true)
  assert.deepEqual(tokens.at(-1),{tone:'number',text:'42',mark:true})
  assert.deepEqual(previous.at(-1),{tone:'number',text:'12',mark:true})
  assert.equal(rows[300].number,0)
  assert.equal(highlight(rows[300],true).previous.at(-1).tone,'comment')
})
test('folding preserves anchors and unified order',() => {
  const rows = diffRows([...context,...changes],null,false,false)
  assert.equal(rows[3].gap,293)
  assert.equal(rows[6].number,299)
  assert.deepEqual(rows.slice(-3).map(r => r.text),changes.map(r => r.text))
  assert.equal(highlight(rows.at(-1),false).tokens.at(-1).text,'42')
})
test('unfinished jobs do not skew peer comparisons or check averages',() => {
  const build = ms => ({name:'build',ms})
  const {runs,averages} = runtimeSummary([
    {report:{wall_ms:0,timings:[build(0)]}},
    {report:{began:2,ended:3,timings:[build(10),build(30),{name:'test',ms:60}]}},
    {report:{began:3,ended:0,timings:[build(999)]}}
  ])
  assert.equal(runs.length,2)
  assert.equal(runs[1].wall,1000)
  assert.equal(runs[0].checks[0].peer,40)
  assert.equal(runs[1].checks[0].peer,null)
  assert.equal(runs[1].checks[1].peer,0)
  assert.deepEqual(averages[1],{name:'build',ms:20,count:2})
})
test('review comments stay visible inside folded context',() => {
  const rows = diffRows(context,null,true,false,new Set([150]))
  assert.equal(rows.filter(r => r.gap).length,2)
  assert.ok(rows.some(r => r.number === 150))
})

test('active gate supersedes an earlier verdict and counts resolved rules only',() => {
  const entry = {job:{id:'a',status:'committed',outcome:'pass',commit:'abc'}}
  const report = {commit:'abc',rules:['pass','skip','ask','fail','run','wait'].map(state => ({state}))}
  assert.deepEqual(ritualState(entry,true,report),{job:'a',ritual:'checking',completed:4,total:6})
  assert.equal(ritualState(entry,false,report).ritual,'passed')
  report.commit = 'old'
  assert.deepEqual(ritualState(entry,true,report),{job:'a',ritual:'passed',completed:0,total:0})
})

test('illustrations distinguish idle, interrupted, approval and merged jobs',() => {
  const state = (status,outcome='',alive=true) => ritualState({job:{status,outcome},alive},false,{}).ritual
  assert.equal(state('unchanged'),'idle')
  assert.equal(state('running'),'working')
  assert.equal(state('running','',false),'failed')
  assert.equal(state('judging'),'checking')
  assert.equal(state('committed','ask'),'approval')
  assert.equal(state('proposed'),'approval')
  assert.equal(state('committed','fail'),'failed')
  assert.equal(state('merged','pass'),'merged')
})
