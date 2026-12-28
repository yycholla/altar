// The desk server emits Tree-sitter runs as a tone letter and UTF-8 byte count.
// Keep browser string indices separate from those offsets (including emoji).
const syntaxNames = ['', 'keyword','comment','escape','string','number','type','function']
function fragments(text, shades, changed) {
  if (!shades && !changed) return []
  const runs = shades?.matchAll(/([a-h])(\d+)/g)
  const result = []
  let index = 0, bytes = 0, end = 0, tone = ''
  for (const c of text) {
    if (index && bytes >= end) {
      const run = runs?.next().value
      tone = run ? syntaxNames[run[1].charCodeAt(0)-97] : ''
      end = run ? end + Number(run[2]) : Infinity
    }
    const mark = !!changed?.[index]
    const last = result.at(-1)
    if (last && last.mark === mark && last.tone === tone) last.text += c
    else result.push({text:c,mark,tone})
    if (index) {
      const point = c.codePointAt(0)
      bytes += point < 128 ? 1 : point < 2048 ? 2 : point < 65536 ? 3 : 4
    }
    index += c.length
  }
  return result
}

// A bounded longest common subsequence on words, spaces and punctuation.
// Omit the highlight for unrelated replacements, as the classic desk does.
function compareWords(left,right) {
  if (left.text.length + right.text.length > 8192) return
  const tokens = line => line.text.slice(1).match(/[\p{L}\p{N}_]+|./gu) || []
  const a = tokens(left), b = tokens(right)
  const width = b.length+1
  if (!a.length || !b.length || (a.length+1)*width > 65536) return
  const scores = new Uint16Array((a.length+1)*width)
  for (let i=a.length-1;i>=0;i--) for (let j=b.length-1;j>=0;j--) {
    const pos = i*width+j
    scores[pos] = a[i] === b[j] ? 1+scores[pos+width+1] : Math.max(scores[pos+1],scores[pos+width])
  }
  const old = new Uint8Array(left.text.length).fill(1,1)
  const next = new Uint8Array(right.text.length).fill(1,1)
  let i=0,j=0,x=1,y=1,same=0
  while (i<a.length && j<b.length) {
    if (a[i] === b[j]) {
      same += a[i].trim().length
      old.fill(0,x,x+a[i].length)
      next.fill(0,y,y+b[j].length)
      x+=a[i++].length
      y+=b[j++].length
    } else if (scores[(i+1)*width+j] >= scores[i*width+j+1]) x+=a[i++].length
    else y+=b[j++].length
  }
  if (same*3 >= left.text.slice(1).trim().length) left.changed = old
  if (same*3 >= right.text.slice(1).trim().length) right.changed = next
}

// Pair before paging so replacements spanning a page boundary stay together.
export function diffRows(source, shades, split, context, comments) {
  const result = []
  let old = 0, next = 0
  for (let at=0;at<source.length;) {
    const item = source[at]
    if (!['removed','added'].includes(item.tone)) {
      const code = item.number ? shades?.new[next++] : ''
      const before = item.number ? shades?.old[old++] : ''
      result.push({...item,code,left:item.text,before})
      at++
      continue
    }
    const a=[], b=[]
    while (source[at]?.tone === 'removed') {
      a.push({...source[at++],code:shades?.old[old]})
      old++
    }
    while (source[at]?.tone === 'added') {
      b.push({...source[at++],code:shades?.new[next]})
      next++
    }
    for (let k=0;k<Math.max(a.length,b.length);k++) {
      if (a[k] && b[k]) { a[k].other = b[k]; b[k].other = a[k] }
      if (split) result.push({...b[k] || {text:'',number:0},other:a[k],left:a[k]?.text || '',before:a[k]?.code,tone:'change'})
    }
    if (!split) {
      for (const row of a) result.push(row)
      for (const row of b) result.push(row)
    }
  }
  if (context) return result
  const visible = []
  for (let i=0;i<result.length;) {
    if (result[i].tone || !result[i].number || comments?.has(result[i].number)) { visible.push(result[i++]); continue }
    const start = i
    while (result[i]?.number && !result[i].tone && !comments?.has(result[i].number)) i++
    if (i-start <= 8) visible.push(...result.slice(start,i))
    else visible.push(...result.slice(start,start+3),{gap:i-start-6},...result.slice(i-3,i))
  }
  return visible
}

export function highlight(item,split) {
  const other = item.other
  if (other && item.text && !item.changed) compareWords(item,other)
  return {tokens:fragments(item.text,item.code,item.changed),
    previous:split ? fragments(item.left,item.before,other?.changed) : []}
}

const elapsed = ms => ms < 1000 ? ms+' ms' : (ms/1000).toFixed(3)+' s'
export function runtimeSummary(jobs) {
  const totals = new Map()
  const complete = []
  for (const job of jobs) {
    const r = job.report
    const wall = r.wall_ms ?? (r.began && r.ended >= r.began ? (r.ended-r.began)*1000 : null)
    if (wall == null) continue
    const timing = new Map()
    for (const t of r.timings) timing.set(t.name,(timing.get(t.name)||0)+t.ms)
    for (const [name,ms] of timing) {
      const total = totals.get(name) || {sum:0,count:0}
      total.sum += ms
      total.count++
      totals.set(name,total)
    }
    complete.push({job,wall,timing})
  }
  const runs = complete.map(({job,wall,timing}) => {
    const work = [...timing.values()].reduce((sum,v) => sum+v,0)
    const checks = [...timing].sort((a,b) => b[1]-a[1]).map(([name,ms]) => {
      const {sum,count} = totals.get(name)
      const peer = count > 1 ? Math.floor((sum-ms)/(count-1)) : null
      const delta = ms-peer
      const difference = !delta ? 'Same time' : elapsed(Math.abs(delta))+(delta>0?' slower':' faster')
      const note = peer == null ? 'No other runs' : difference+' · '+elapsed(peer)+' average over '+(count-1)+' other run'+(count===2?'':'s')
      return {name,ms,peer,note:(work ? Math.round(ms*100/work) : 0)+'% of work · '+note}
    })
    return {job,wall,checks}
  })
  return {runs,averages:[...totals].map(([name,t]) => ({name,ms:Math.floor(t.sum/t.count),count:t.count})).sort((a,b) => b.ms-a.ms)}
}

// The gate writes its rule list in batches. Count only resolved rules from
// this revision. Individual tests already belong to the test rule.
export function ritualState({job,alive},gating,report) {
  const {id,status,outcome,commit} = job
  const current = !report.commit || report.commit === commit
  const rules = current ? report.rules || [] : []
  const completed = rules.filter(r => ['pass','fail','ask','skip'].includes(r.state)).length
  let ritual = 'idle'
  if (status === 'merged') ritual = 'merged'
  else if (gating && current) ritual = 'checking'
  else if (['running','judging','merging'].includes(status)) {
    if (!alive) ritual = 'failed'
    else ritual = status === 'judging' ? 'checking' : 'working'
  } else if (status === 'committed') {
    if (outcome === 'pass') ritual = 'passed'
    if (outcome === 'ask') ritual = 'approval'
    if (outcome === 'fail') ritual = 'failed'
  } else if (status === 'proposed') ritual = 'approval'
  else if (['failed','rejected'].includes(status)) ritual = 'failed'
  return {job:id,ritual,completed,total:rules.length}
}
