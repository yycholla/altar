// Page data adapter. Blood renders every row and handles keyed reconciliation.
// Commands are opaque local indices, never actions supplied by a report or log.
export function createPages({ root, show, classic, resume, build }) {
  let current, serial = 0, busy = false, liveTimer
  const editor = document.querySelector('#edit')
  const form = editor.querySelector('form')
  const queue = new Map()
  const seen = new Set(), layout = {split:false}
  const money = n => '$' + Number(n || 0).toFixed(2)
  const heading = { dashboard:'Dashboard', settings:'Settings', review:'Pull request', files:'Changes', gate:'Gate' }
  const reports = { metrics:'Quality', policy:'Policy', compliance:'History', runtimes:'Gate runtimes' }
  function exit() {
    clearTimeout(liveTimer)
    current?.controller.abort()
    current = null
    show({})
  }
  async function request(endpoint, payload, signal) {
    const r = await fetch('/api/' + endpoint, {method:'POST',headers:{'X-Altar':'1'},
      body:JSON.stringify(payload),cache:'no-store',signal})
    if (!r.ok) throw Error(await r.text() || 'Request failed (' + r.status + ')')
    if (endpoint === 'look' && r.headers.get('X-Build') !== build) throw Error('Desk updated. Reload to continue.')
    return r.text()
  }
  function ask(title, fields, submit, note = '') {
    if (busy || editor.open) return
    form.querySelector('h2').textContent = title
    form.querySelector('p').textContent = note
    const inputs = form.querySelector('fieldset')
    inputs.replaceChildren()
    for (const [key,label,value = '',options] of fields) {
      const wrap = document.createElement('label')
      wrap.textContent = label
      const field = document.createElement(options ? 'select' : key === 'text' ? 'textarea' : 'input')
      if (options) for (const o of options) field.add(new Option(o,o))
      field.name = key
      field.value = value
      field.required = true
      wrap.append(field)
      inputs.append(wrap)
    }
    form.onsubmit = async e => {
      e.preventDefault()
      if (busy) return
      const values = Object.fromEntries(new FormData(form))
      if (Object.values(values).some(v => !v.trim())) return
      inputs.disabled = busy = true
      form.querySelector('footer').inert = true
      try {
        await submit(values)
        editor.close()
      } catch (error) {
        form.querySelector('p').textContent = error.message
      } finally {
        inputs.disabled = busy = false
        form.querySelector('footer').inert = false
      }
    }
    editor.showModal()
  }
  editor.oncancel = e => { if (busy) e.preventDefault() }
  form.querySelector('[type=button]').onclick = () => editor.close()
  root.addEventListener('click', e => {
    const command = e.target.closest('[data-command]')?.dataset.command
    if (!command || !current || busy) return
    if (command === 'close') { exit(); resume() }
    else if (command === 'refresh') current.reload()
    else if (command === 'classic') { const {mode,job} = current; exit(); classic(mode,job) }
    else current.actions.get(command)?.()
  })
  async function open(mode, job = '', scope = '', report = '', file = '', offset = 0, quiet = false) {
    clearTimeout(liveTimer)
    current?.controller.abort()
    const ctx = current = {mode, job, controller:new AbortController(),actions:new Map(),
      reload:() => open(mode,job,scope,report,file,offset)}
    const page = {mode, title:heading[mode],subtitle:scope || job,groups:[],tabs:[]}
    const display = () => { if (current === ctx) show(page) }
    const go = (...args) => () => open(...args)
    function button(label, run, active = false) {
      const command = String(++serial)
      ctx.actions.set(command,run)
      return {label,command,active}
    }
    const row = (name,value = '',actions = [],detail = '',tone = '') =>
      ({name:String(name),value:String(value ?? '—'),actions,detail,tone})
    function group(title,rows = [],actions = [],note = '',folded = false) {
      page.groups.push({title,rows,actions,note,folded})
    }
    function action(title, order, fields = [], note = '') {
      return button(title,() => ask(title,fields, async values => {
        let result
        try { result = await request('do',{...order,...values},AbortSignal.timeout(190000)) }
        catch (err) {
          if (err.name === 'TimeoutError' || err.name === 'TypeError') throw Error('Outcome unknown. Refresh the job before retrying.')
          throw err
        }
        if (result) throw Error(result)
        if (order.verb === 'queue') queue.clear()
        ctx.reload()
      },note || [order.repo,order.key,order.job,order.text].filter(Boolean).join(' · ')))
    }
    const read = async (endpoint, body) => {
      const text = await request(endpoint,body,AbortSignal.any([ctx.controller.signal,AbortSignal.timeout(30000)]))
      try { return JSON.parse(text) } catch { throw Error(text || 'No report returned') }
    }
    const reportData = (verb,repo) => read('do',{verb,repo})
    const environment = {group,row,button,action,go,reportData,page,queue,seen,exit,money,reports}
    if (!quiet) show({...page,loading:true})
    try {
      if (mode === 'dashboard') await dashboard(environment,scope,report)
      else if (mode === 'settings' && report === 'folders') {
        const d = await read('look',{menu:'folders',repo:scope})
        const here = d.offers[0]?.value || '/'
        page.tabs.push(button('‹ Settings',go('settings')))
        if (here !== '/') page.tabs.push(button('Up',go('settings','',here.slice(0,here.lastIndexOf('/')) || '/','folders')))
        group(here,d.offers.map((c,i) => row(c.title,c.note,[
          ...(i && c.note !== 'shut' ? [button('Open',go('settings','',c.value,'folders'))] : []),
          ...(d.can_publish && c.note === 'blood' && !d.prefs.projects.includes(c.value) ? [action('Add',{verb:'add',text:c.value})] : [])
        ])))
      }
      else if (mode === 'settings') settings(environment,await read('look',{}),scope)
      else {
        const data = await read('look',{gate:job,profile:mode === 'gate' ? job : '',parts:mode === 'files' ? [{id:job,read:Number.MAX_SAFE_INTEGER}] : [],live:mode === 'files'})
        const j = data.jobs.find(s => s.job.id === job)?.job
        if (!j) throw Error('This job is no longer available.')
        page.subtitle = (j.title || j.task.split('\n')[0]) + ' · ' + j.id
        for (const [key,label] of [['review','Overview'],['files','Files'],['gate','Gate']])
          page.tabs.push(button(label,go(key,job),mode === key))
        const newest = !data.jobs.some(s => s.job.after === job)
        const reviewable = data.can_publish && newest && !data.gating && j.status === 'committed' && j.commit && j.review_round > 0
        const env = {...environment,data,j,newest,reviewable,layout}
        if (current === ctx && (data.gating || data.publishing || data.profile.state === 'run' || data.retry.state === 'run' || ['running','judging','merging'].includes(j.status))) {
          const tick = () => {
            if (current !== ctx) return
            if (document.hidden || editor.open || busy) { liveTimer = setTimeout(tick,2000); return }
            open(mode,job,scope,report,file,offset,true)
          }
          liveTimer = setTimeout(tick,4000)
        }
        if (data.can_publish && !data.gating && j.commit && ['merged','committed'].includes(j.status) && !j.forge.repo) {
          const merged = j.status === 'merged'
          page.tabs.push(button(merged ? 'Check remote' : 'Check upstream',async () => {
            try {
              const plan = await read('do',{verb:merged ? 'remote' : 'upstream',job})
              if (current !== ctx) return
              group(merged ? 'Remote publication' : 'Upstream',[],plan.token ? [
                action(merged ? 'Publish to remote' : 'Sync and rebase',{verb:merged ? 'publish-remote' : 'sync',job,text:plan.token},[],plan.summary)
              ] : [],plan.summary)
              display()
              root.querySelector('#page .group:last-of-type')?.scrollIntoView()
            } catch (e) { page.error = e.message; display() }
          }))
        }
        if (mode === 'files') changes(env,file,offset)
        if (mode === 'gate') gate(env)
        if (mode === 'review') overview(env)
      }
    } catch (e) { page.error = e.message }
    display()
  }
  return {open,exit}
}

function dashboard({page,group,row,button,go,reportData,reports,money},repo,report) {
  if (!repo) return reportData('dashboard','').then(projects => {
    projects.sort((a,b) => b.attempts-a.attempts)
    group('Projects',projects.map(p => row(p.repo,
      p.merged + ' merged / ' + p.attempts + ' attempts · ' + money(p.reported_usd),
      [button('Inspect',go('dashboard','',p.repo,'metrics'))],
      p.first_passes + ' first passes · ' + p.delivered + ' delivered · ' + p.reverted + ' reverted')),
      [],projects.length ? '' : 'No projects have recorded jobs.')
  })
  page.tabs.push(button('‹ Projects',go('dashboard')))
  for (const [key,label] of Object.entries(reports)) page.tabs.push(button(label,go('dashboard','',repo,key),report === key))
  return reportData(report,repo).then(data => {
    if (report === 'runtimes') {
      for (const j of data) {
        const r = j.report
        group(j.title || j.id,[...(r.timings || []),...(r.details || [])].map(t => row(t.name,t.ms+' ms')),
          [button('Gate',go('gate',j.id))],r.wall_ms == null ? j.id : r.wall_ms+' ms',true)
      }
      if (!data.length) group('Gate runtimes',[],[],'No timings yet.')
    } else if (report === 'policy') {
      for (const key of ['effective','root','project']) {
        const rules = data[key]
        group(key+' · '+data.base,rules.checks.map(c => row(c.name,c.block ? 'Blocking' : 'Advisory',[],[c.description,c.run,c.skip].filter(Boolean).join('\n'))),
          [],rules.instructions,key !== 'effective')
        const {checks,instructions,...limits} = rules
        group(key+' limits and guards',facts(limits,row),[],'',true)
      }
    } else if (report === 'compliance') {
      group('History',facts({...data,decisions:undefined},row))
      for (const d of data.decisions.slice(0,20)) group(d.commit,[row('Policy',d.policy),row('Outcome',d.outcome,[],[...d.failed,...d.exceptions].join('\n'))])
    } else {
      group('Quality',facts(data,row))
      for (const [key,entries] of Object.entries(data)) {
        if (Array.isArray(entries) && entries.length) group(label(key),entries.map((e,i) =>
          typeof e === 'object' ? row(e.name || e.agent || e.job || String(i+1),'',[],describe(e)) : row(e)),[],'',true)
      }
    }
  })
}
const label = key => key.replaceAll('_',' ').replace(/^./,c => c.toUpperCase())
const describe = obj => Object.entries(obj).map(([k,v]) => label(k)+' · '+(typeof v === 'object' ? JSON.stringify(v) : v)).join('\n')
const facts = (obj,row) => Object.entries(obj).filter(([,v]) => v != null && (!Array.isArray(v) || v.every(x => typeof x !== 'object')))
  .map(([key,v]) => row(label(key),Array.isArray(v) ? v.join(', ') : typeof v === 'object' ? describe(v) : v))

function settings({page,group,row,button,action,go},data,repo) {
  const prefs = data.prefs
  const projects = new Set([...prefs.projects,...data.jobs.map(s => s.job.repo)])
  const overrides = new Map(prefs.overrides.filter(o => o.repo === repo).map(o => [o.key,o.value]))
  const admin = data.can_publish
  page.tabs.push(button('Global defaults',go('settings'),!repo))
  if (admin) page.tabs.push(button('Browse folders',go('settings','','','folders')))
  if (repo) page.tabs.push(button('Project policy',go('dashboard','',repo,'policy')))
  const field = (key,value,options) => {
    const v = overrides.get(key) ?? value
    const actions = []
    if (admin) {
      actions.push(action('Edit',{verb:'set',key,repo},[['text',label(key),String(v),options]],repo || 'Global defaults'))
      if (!options && v && !['agent','budget','minutes'].includes(key)) actions.push(action('Reset',{verb:'set',repo,key,text:'default'}))
      if (overrides.has(key)) actions.push(action('Use global default',{verb:'set',key,repo,text:'inherit'}))
    }
    return row(label(key),v || 'Default',actions,overrides.has(key) ? 'Project override' : '')
  }
  group(repo || 'Global defaults',['agent','branch','budget','minutes','instructions'].map(k => field(k,prefs[k])))
  const agents = new Set([prefs.agent,...prefs.picks.map(p => p.name),...data.agents.map(a => a.name),overrides.get('agent')])
  for (const name of agents) {
    if (!name) continue
    const pick = prefs.picks.find(p => p.name === name)
    group(name,['model','effort','small_model','speed'].map(k => field(name+'.'+k,k === 'speed' ? pick?.fast ? 'fast' : 'normal' : pick?.[k] || 'default',k === 'speed' ? ['normal','fast'] : undefined)),[],'',true)
  }
  group('Finished chats',['auto_archive','clear_worktrees','auto_rebase'].map(k => field(k,prefs[k] ? 'on' : 'off',['on','off'])))
  group('Projects',[...projects].map(path => row(path,'',[
    button('Defaults',go('settings','',path),path === repo),
    ...(admin ? [action(prefs.projects.includes(path) ? 'Forget' : 'Add',{verb:prefs.projects.includes(path) ? 'forget' : 'add',text:path})] : [])
  ])),admin ? [action('Add project',{verb:'add'},[['text','Absolute folder path']])] : [])
}

function overview({page,group,row,button,action,go,data,j,newest,reviewable,queue}) {
  const job = j.id, round = j.review_round
  const reviews = j.reviews.filter(r => r.commit === j.commit && r.round === round)
  const decision = reviews.findLast(r => ['approval','changes'].includes(r.kind))?.kind
  const verdict = j.status === 'committed' ? j.outcome || 'Unjudged' : j.status
  const actions = []
  if (reviewable) {
    if (decision !== 'approval') actions.push(action('Approve PR',{verb:'approve-pr',job,round},[],j.commit))
    actions.push(action('Request changes',{verb:'request-changes',job,round},[['text','What must change?']],j.commit))
  }
  group(j.title || j.id,[
    row('Target',j.into || j.base),row('Commit',j.commit || 'No commit yet'),row('Gate',verdict,[],j.why),
    row('Review',!newest ? 'Superseded' : decision === 'changes' ? 'Changes requested' : decision === 'approval' ? 'Approved' : 'No decision'),
    row('Agent',j.agent+' · '+(j.model || 'default'),[],j.task)
  ],actions,j.forge.summary || j.forge.note)
  const revisions = data.jobs.map(s => s.job).filter(r => r.after === job || r.id === j.after)
  if (revisions.length) group('Related revisions',revisions.map(r => row(r.title || r.id,r.status,[button('Inspect',go('review',r.id))])))
  if (j.fails.length) group('Blocking findings',j.fails.map(f => row(f,'Failed',[],'','blood')))
  const outstanding = []
  if (j.asks.length) group('Manual checks',j.asks.map(text => {
    const approved = reviews.some(r => r.criterion === text)
    if (!approved) outstanding.push(text)
    const can = !approved && reviewable && j.outcome === 'ask' && !j.fails.length
    return row(text,approved ? 'Approved' : 'Pending',can ? [action('Approve item',{verb:'approve',job,round,text})] : [])
  }))
  if (j.review_report) group('Independent review',[row('Report','',[],j.review_report)])
  if (j.reviews.length) group('Review history',j.reviews.flatMap((r,index) => {
    if (r.kind === 'deleted') return []
    const can = reviewable && !r.kind && !r.criterion && r.file && r.line && r.commit === j.commit
    return [row(r.operator || 'Reviewer',r.file ? r.file+':'+r.line : r.kind || r.criterion,
      can ? [action('Delete comment',{verb:'delete-comment',job,round,index},[],r.note)] : [],
      'Round '+r.round+' · '+r.commit+'\n'+r.note)]
  }))
  if (j.forge.repo) group('GitHub',[row(j.forge.repo,j.forge.status,[],[j.forge.url,...j.forge.discussion].join('\n'))])
  const mayMerge = data.can_publish && newest && !data.gating && !j.queued && j.status === 'committed' &&
    j.commit && !j.fails.length && ['pass','ask'].includes(j.outcome) && !outstanding.length &&
    decision !== 'changes' && (!j.forge.repo || j.forge.status === 'open')
  if (mayMerge) {
    const destination = j.forge.repo ? 'GitHub · '+j.forge.repo : j.into
    const options = [action('Merge into '+destination,{verb:'merge',job,approve:j.outcome === 'ask'},[],
      j.commit+' → '+destination+'\n'+j.asks.join('\n'))]
    if (!j.forge.repo && j.outcome === 'pass') options.push(button(queue.has(job) ? 'Remove from queue' : 'Add to merge queue',() => {
      if (queue.has(job)) queue.delete(job)
      else queue.set(job,j.commit)
      go('review',job)()
    }))
    group('Merge',[],options,j.queue_note)
  }
  if (data.can_publish && queue.size) {
    const ids = [...queue.keys()]
    const valid = ids.every(id => {
      const item = data.jobs.find(s => s.job.id === id)?.job
      return item && item.commit === queue.get(id) && item.repo === j.repo && item.into === j.into &&
        !item.forge.repo && !item.queued && item.status === 'committed' && item.outcome === 'pass' &&
        !data.jobs.some(s => s.job.after === id) && item.reviews.findLast(r => r.commit === item.commit &&
          r.round === item.review_round && ['changes','approval'].includes(r.kind))?.kind !== 'changes'
    })
    group('Merge queue',ids.map((id,i) => row((i+1)+'. '+id,queue.get(id),[button('Remove',() => {
      queue.delete(id); go('review',job)()
    })])),valid && !data.gating ? [action('Approve and merge queue',{verb:'queue',job:ids[0],ids},[],j.into+' ← '+ids.join(', '))] : [],
      valid ? 'Merge in this order after the gate passes.' : 'Select passing revisions for the same project and target.')
  }
  if (data.can_publish && j.worktree && !['running','judging','merging'].includes(j.status)) {
    group('Worktree',[],[action('Clear worktree',{verb:'clear-worktree',job},[],
      'Remove the Altar worktree for '+j.id+' including local edits? This cannot be undone.')])
  }
  if (j.status === 'merged') {
    const controls = []
    if (data.can_publish) {
      if (!data.publishing) controls.push(action('Build release',{verb:'release',job},[['text','Version']]))
      if (data.releases.length) controls.push(action('Deploy',{verb:'deploy',job},[
        ['text','Version',data.releases[0],data.releases],['key','Environment',j.deploy_environment]]))
      controls.push(action('Record delivery',{verb:'delivery',job},[
        ['key','Outcome','delivered',['delivered','failed','reverted']],['text','Evidence']]))
    }
    group('Releases and delivery',[row('Versions',data.releases.join(', ') || 'None'),
      ...j.deliveries.map(d => row(d.operator,d.outcome,[],d.reason))],controls,data.publication)
  }
}

function gate({group,row,action,data,j}) {
  const job = j.id
  const report = data.report ? JSON.parse(data.report) : {}
  const busy = data.gating || ['running','judging','merging'].includes(j.status)
  const commands = []
  if (!busy && j.commit && j.status === 'committed') {
    commands.push(action('Run the gate again',{verb:'judge',job}))
    commands.push(action('Rejudge',{verb:'rejudge',job}))
    commands.push(action('Rebase',{verb:'rebase',job}))
  }
  group(busy ? 'In progress' : j.outcome || 'Gate',[
    row('Commit',j.commit || 'No commit yet'),row('Compiler',report.blood || '—'),
    ...j.fails.map(f => row('Failed',f,[],'','blood')),...j.asks.map(a => row('Review',a,[],'','wax')),
    ...j.passed.map(p => row('Passed',p,[],'','moss'))
  ],commands,report.trouble || j.why)
  for (const [title,items] of [['Checks',report.rules],['Tests',report.tests]]) {
    if (!items?.length) continue
    group(title,items.map(t => {
      const retry = data.retry.name === t.name ? data.retry : null
      const bad = t.state === 'fail'
      const can = bad && title === 'Tests' && report.ended && !busy && data.retry.state !== 'run'
      return row(t.name,t.state,can ? [action('Rerun failed test',{verb:'retest',job,text:t.name})] : [],
        [t.description,t.run,t.file,t.said,t.out,t.before,t.text,retry && 'Rerun · '+retry.state,retry?.said,retry?.out].filter(Boolean).join('\n'),
        bad ? 'blood' : t.state === 'pass' ? 'moss' : '')
    }))
  }
  if (j.claims.length) group('Evidence',j.claims.map(c => row(c.function,c.status,[],c.detail)))
  if (report.ended && report.commit && report.commit === j.commit && data.can_publish && report.tests?.length) {
    const key = [report.commit,report.base,report.began,report.pid].join(':')
    group('Test profiling',report.tests.filter(t => ['pass','fail'].includes(t.state)).map(t => row(t.name,
      t.elapsed_ms == null ? 'Unmeasured' : t.elapsed_ms+' ms',
      data.profile.state === 'run' ? [] : [action('Profile',{verb:'profile-test',job,key,text:t.name})],
      data.profile.name === t.name ? describe(data.profile) : '')),[],'',true)
  }
  if (report.timings?.length) group('Timings',report.timings.map(t => row(t.name,t.ms+' ms')))
}

// The CLI returns unified diffs with whole-file context. Only new-side line
// numbers are valid comment anchors. Never infer paths for quoted Git names.
function changes({page,group,row,button,action,go,data,j,reviewable,seen,layout},file,offset) {
  const files = []
  let part, line
  for (const text of data.patch.split('\n')) {
    if (text.startsWith('diff --git ')) {
      part = {name:text.slice(11),rows:[],added:0,removed:0}
      files.push(part)
      line = null
    } else if (part) {
      if (line === null && text.startsWith('+++ b/')) part.path = part.name = text.slice(6).replace(/\t$/,'')
      if (text.startsWith('@@ ')) line = Number(text.match(/\+(\d+)/)?.[1]) || null
      const kind = text[0]
      const number = line !== null && (kind === '+' || kind === ' ') ? line++ : 0
      const tone = line === null ? 'dim' : kind === '+' ? 'added' : kind === '-' ? 'removed' : ''
      if (tone === 'added' || tone === 'removed') part[tone]++
      part.rows.push({text,number,tone})
    }
  }
  if (!files.length) { group('Changes',[],[],data.trouble || 'No changes to show.'); return }
  const selected = files.find(f => f.name === file) || files[0]
  if (offset >= selected.rows.length) offset = 0
  const route = (name,start = 0) => go('files',j.id,'','',name,start)
  page.tabs.push(button(layout.split ? 'Unified' : 'Side by side',() => {
    layout.split = !layout.split
    route(selected.name,offset)()
  }))
  const key = f => JSON.stringify([j.id,j.commit || data.mark,f.name])
  group('Files',files.map(f => row(f.name,'+'+f.added+' −'+f.removed,[
    button(seen.has(key(f)) ? 'Viewed' : 'Open',route(f.name),f === selected)
  ])),[],data.trouble,files.length > 4)
  const nav = [button(seen.has(key(selected)) ? 'Mark unread' : 'Mark viewed',() => {
    if (!seen.delete(key(selected))) seen.add(key(selected))
    route(selected.name,offset)()
  })]
  if (offset) nav.push(button('Previous lines',route(selected.name,offset-300)))
  if (selected.rows.length > offset+300) nav.push(button('Next lines',route(selected.name,offset+300)))
  const rows = []
  const block = selected.rows.slice(offset,offset+300)
  if (layout.split) {
    const split = []
    for (let i = 0; i < block.length;) {
      const item = block[i]
      if (!['removed','added'].includes(item.tone)) {
        split.push({...item,left:item.text})
        i++
        continue
      }
      const left = [], right = []
      while (block[i]?.tone === 'removed') left.push(block[i++])
      while (block[i]?.tone === 'added') right.push(block[i++])
      for (let k = 0; k < Math.max(left.length,right.length); k++) {
        split.push({...right[k] || {text:'',number:0},left:left[k]?.text || '',tone:'change'})
      }
    }
    block.splice(0,block.length,...split)
  }
  for (const {number,text,tone,left} of block) {
    const actions = reviewable && number && selected.path ? [
      action('Comment',{verb:'comment',job:j.id,key:selected.path,line:number,round:j.review_round},[['text','Comment']],selected.path+':'+number+'\n'+text)
    ] : []
    rows.push({...row(number || '',text,actions,'',tone),code:true,left,split:layout.split})
    if (number) for (const r of j.reviews) {
      if (!r.kind && r.commit === j.commit && r.file === selected.path && r.line === number) rows.push(row(r.operator,r.note))
    }
  }
  group(selected.name,rows,nav,'Lines '+(offset+1)+'–'+Math.min(offset+300,selected.rows.length)+' of '+selected.rows.length)
}
