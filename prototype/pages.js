// Page data adapter. Blood renders every row and handles keyed reconciliation.
// Commands are opaque local indices, never actions supplied by a report or log.
export function createPages({ root, show, classic, resume, build, investigation }) {
  let current, serial = 0, busy = false, liveTimer
  const editor = document.querySelector('#edit')
  const form = editor.querySelector('form')
  const queue = new Map()
  const rebases = new Map()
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
    const page = {mode, title:heading[mode],subtitle:scope,groups:[],tabs:[]}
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
    let snapshot
    function action(title, order, fields = [], note = '') {
      return button(title,() => ask(title,fields, async values => {
        let result
        try { result = await request('do',{...order,...values},AbortSignal.timeout(190000)) }
        catch (err) {
          if (err.name === 'TimeoutError' || err.name === 'TypeError') throw Error('Outcome unknown. Refresh the job before retrying.')
          throw err
        }
        if (result) throw Error(result)
        if (order.verb === 'rebase' || order.verb === 'sync') {
          rebases.set(job,{before:new Set(snapshot.jobs.map(s => s.job.id)),until:Date.now()+60000})
        }
        if (order.verb === 'queue') queue.clear()
        ctx.reload()
      },note || [order.repo,order.key,order.job,order.text].filter(Boolean).join(' · ')))
    }
    const read = async (endpoint, body) => {
      const text = await request(endpoint,body,AbortSignal.any([ctx.controller.signal,AbortSignal.timeout(30000)]))
      try { return JSON.parse(text) } catch { throw Error(text || 'No report returned') }
    }
    const reportData = (verb,repo) => read('do',{verb,repo})
    const environment = {group,row,button,action,go,reportData,page,queue,seen,exit,money,reports,investigation}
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
        if (current !== ctx) return
        snapshot = data
        const entry = data.jobs.find(s => s.job.id === job)
        const j = entry?.job
        if (!j) throw Error('This job is no longer available.')
        let gateReport = {}
        if (data.report && (mode === 'gate' || data.gating)) {
          try { gateReport = JSON.parse(data.report) }
          catch { if (mode === 'gate') page.error = 'Gate report unavailable. Refresh to retry.' }
        }
        Object.assign(page,ritualState(entry,data.gating,gateReport))
        const pending = rebases.get(job)
        if (pending) {
          const next = data.jobs.find(({job:n}) => n.repo === j.repo && n.rebased === job && !pending.before.has(n.id))
          if (next) {
            rebases.delete(job)
            return open(mode,next.job.id)
          }
          if (data.said.trim() || Date.now() >= pending.until) {
            rebases.delete(job)
            page.error = data.said.trim() || 'No new revision yet. Check the job before retrying.'
          } else group('Rebasing',[],[],'Waiting for the new revision…')
        }
        const rebasing = rebases.has(job)
        page.subtitle = (j.title || j.task.split('\n')[0]) + ' · ' + j.id
        for (const [key,label] of [['review','Overview'],['files','Files'],['gate','Gate']])
          page.tabs.push(button(label,go(key,job),mode === key))
        const newest = !data.jobs.some(s => s.job.after === job)
        const reviewable = data.can_publish && newest && !data.gating && !rebasing && j.status === 'committed' && j.commit && j.review_round > 0
        const env = {...environment,data,j,newest,reviewable,layout,rebasing}
        if (current === ctx && (rebasing || data.gating || data.publishing || data.profile.state === 'run' || data.retry.state === 'run' || ['running','judging','merging'].includes(j.status))) {
          const tick = () => {
            if (current !== ctx) return
            if (document.hidden || editor.open || busy) { liveTimer = setTimeout(tick,2000); return }
            open(mode,job,scope,report,file,offset,true)
          }
          liveTimer = setTimeout(tick,rebasing || (mode === 'gate' && data.gating) ? 1000 : 4000)
        }
        if (!rebasing && data.can_publish && !data.gating && j.commit && ['merged','committed'].includes(j.status) && !j.forge.repo) {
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
        if (mode === 'gate') gate(env,gateReport)
        if (mode === 'review') overview(env)
      }
    } catch (e) { page.error = e.message }
    display()
  }
  return {open,exit}
}

function dashboard({page,group,row,button,go,reportData,reports,money,investigation},repo,report) {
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
      const {runs,averages} = runtimeSummary(data)
      const measured = new Map(runs.map(r => [r.job.id,r]))
      const total = runs.reduce((sum,r) => sum+r.wall,0)
      const longest = runs.reduce((max,r) => Math.max(max,r.wall),0)
      group('Gate runtimes',[
        row('Timed jobs',runs.length+' of '+data.length),
        row('Average gate',runs.length ? elapsed(Math.floor(total/runs.length)) : '—'),
        row('Longest gate',runs.length ? elapsed(longest) : '—')
      ],[],'Checks can run in parallel. Their combined time can exceed the gate duration.')
      if (averages.length) group('Average by check',averages.map(t => ({
        ...row(t.name,elapsed(t.ms)+' · '+t.count+' run'+(t.count===1?'':'s')),
        ms:t.ms,scale:Math.max(1,averages[0].ms)
      })))
      for (const job of data) {
        const run = measured.get(job.id)
        const checks = run?.checks || []
        const scale = checks.reduce((max,t) => Math.max(max,t.ms,t.peer || 0),1)
        const rows = checks.map(t => ({
          ...row(t.name,elapsed(t.ms),[],t.note,t.peer == null || t.ms === t.peer ? '' : t.ms > t.peer ? 'blood' : 'moss'),
          ms:t.ms,peer:t.peer,scale
        }))
        for (const t of job.report.details || []) rows.push(row(t.name,elapsed(t.ms)))
        const actions = [button('Gate',go('gate',job.id))]
        const draft = checks.length && investigation(job.id,repo,checks)
        if (draft) actions.push(button('Investigate',draft))
        const wall = run ? elapsed(run.wall) : job.report.began ? 'Unfinished' : 'No gate'
        group((job.title || job.id)+' · '+wall,rows,actions,checks.length ? 'The first bar shows this run. The second shows the average of other runs, when available.' : 'Individual timings unavailable.',true)
      }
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

function overview({page,group,row,button,action,go,data,j,newest,reviewable,queue,rebasing}) {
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
  ],actions,j.approval_reason)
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
  forgeDetails(group,row,j.forge)
  const mayMerge = !rebasing && data.can_publish && newest && !data.gating && !j.queued && j.status === 'committed' &&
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

function forgeDetails(group,row,forge) {
  if (!forge.repo) return
  const ref = forge.repo+(forge.number ? '#'+forge.number : '')
  const warn = ['error','changed'].includes(forge.status)
  group('GitHub',[
    row(ref,forge.status || 'Preparing',[],[forge.note,forge.url].filter(Boolean).join('\n'),warn ? 'blood' : ''),
    row('Branch',forge.branch || '—'),
    ...forge.discussion.map(message => row('Discussion','',[],message))
  ],[],forge.summary)
}

function gate({group,row,action,button,go,layout,data,j,rebasing},report) {
  const job = j.id
  const busy = rebasing || data.gating || ['running','judging','merging'].includes(j.status)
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
  forgeDetails(group,row,j.forge)
  const toggle = key => () => {
    layout[key] = !layout[key]
    go('gate',job)()
  }
  if (report.rules?.length || report.tests?.length) {
    commands.push(button(layout.evidence ? 'Show all checks' : 'Show failures and approvals',toggle('evidence')))
  }
  const testShades = new Map((data.test_shades || []).map(s => [s.key,s]))
  for (const [title,items] of [['Checks',report.rules],['Tests',report.tests]]) {
    if (!items?.length) continue
    const tests = title === 'Tests'
    const rows = []
    for (const t of items) {
      const bad = t.state === 'fail'
      if (layout.evidence && (tests ? t.state === 'pass' : !bad && t.state !== 'ask')) continue
      const retry = tests && data.retry.name === t.name ? data.retry : null
      const can = bad && tests && report.ended && !busy && data.retry.state !== 'run'
      const file = t.file && t.line ? t.file+':'+t.line : t.file
      rows.push(row(t.name,t.state,can ? [action('Rerun failed test',{verb:'retest',job,text:t.name})] : [],
        [t.description,t.about,t.run,file,t.change,t.said,t.out,retry && 'Rerun · '+retry.state,retry?.said,retry?.out].filter(Boolean).join('\n'),
        bad ? 'blood' : t.state === 'pass' ? 'moss' : 'wax'))
      if (!t.before && !t.text) continue
      const lines = (value,prefix,tone) => !value ? [] : value.replace(/\n$/,'').split('\n')
        .map((text,i) => ({text:prefix+text,number:i+1,tone}))
      const source = [...lines(t.before,'-','removed'),...lines(t.text,'+','added')]
      for (const item of diffRows(source,testShades.get(t.name),false,true)) {
        rows.push({...row(item.number,item.text,[],'',item.tone),code:true,...highlight(item,false)})
      }
    }
    group(title,rows,[],rows.length ? '' : 'No results match this filter.')
  }
  if (j.unstable.length) group('Inconsistent results on rerun',j.unstable.map(name => row(name,'Unstable',[],'','blood')))
  if (j.review_report) group('Independent review',[row('Report','',[],j.review_report)])
  if (j.claims.length) {
    const proved = j.claims.filter(c => c.status === 'proved').length
    const visible = j.claims.filter(c => layout.proved || c.status !== 'proved')
    group('Evidence',visible.map(c => row(c.function,c.status,[],c.detail)),
      proved ? [button(layout.proved ? 'Hide proved claims' : 'Show proved claims',toggle('proved'))] : [],
      proved+' of '+j.claims.length+' proved')
  }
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
  for (const text of data.patch.replace(/\n$/,'').split('\n')) {
    if (text.startsWith('diff --git ')) {
      part = {name:text.slice(11),rows:[],added:0,removed:0}
      files.push(part)
      line = null
    } else if (part) {
      if (line === null && text.startsWith('--- a/')) part.name = text.slice(6).replace(/\t$/,'')
      if (line === null && text.startsWith('+++ b/')) part.path = part.name = text.slice(6).replace(/\t$/,'')
      if (text.startsWith('@@ ')) line = Number(text.match(/\+(\d+)/)?.[1] || 0)
      const kind = text[0]
      const number = line !== null && (kind === '+' || kind === ' ') ? line++ : 0
      const tone = line === null ? 'dim' : kind === '+' ? 'added' : kind === '-' ? 'removed' : ''
      if (tone === 'added' || tone === 'removed') part[tone]++
      part.rows.push({text,number,tone})
    }
  }
  if (!files.length) { group('Changes',[],[],data.trouble || 'No changes to show.'); return }
  const selected = files.find(f => f.name === file) || files[0]
  const shade = data.shades?.find(s => s.key === selected.name)
  const comments = new Map()
  for (const r of j.reviews) {
    if (r.kind || r.commit !== j.commit || !selected.path || r.file !== selected.path || !r.line) continue
    if (!comments.has(r.line)) comments.set(r.line,[])
    comments.get(r.line).push(r)
  }
  const displayed = diffRows(selected.rows,shade,layout.split,layout.context,comments)
  if (offset >= displayed.length) offset = 0
  const route = (name,start = 0) => go('files',j.id,'','',name,start)
  page.tabs.push(button(layout.split ? 'Unified' : 'Side by side',() => {
    layout.split = !layout.split
    route(selected.name,offset)()
  }))
  const toggle = () => {
    layout.context = !layout.context
    route(selected.name)()
  }
  if (layout.context || displayed.some(r => r.gap)) page.tabs.push(button(layout.context ? 'Hide context' : 'Show context',toggle))
  const key = f => JSON.stringify([j.id,j.commit || data.mark,f.name])
  group('Files',files.map(f => row(f.name,'+'+f.added+' −'+f.removed,[
    button(seen.has(key(f)) ? 'Viewed' : 'Open',route(f.name),f === selected)
  ])),[],data.trouble,files.length > 4)
  const nav = [button(seen.has(key(selected)) ? 'Mark unread' : 'Mark viewed',() => {
    if (!seen.delete(key(selected))) seen.add(key(selected))
    route(selected.name,offset)()
  })]
  if (offset) nav.push(button('Previous lines',route(selected.name,offset-300)))
  if (displayed.length > offset+300) nav.push(button('Next lines',route(selected.name,offset+300)))
  const rows = []
  for (const item of displayed.slice(offset,offset+300)) {
    if (item.gap) {
      rows.push(row(item.gap+' unchanged lines','',[button('Expand',toggle)]))
      continue
    }
    const {number,text,tone,left} = item
    const actions = reviewable && number && selected.path ? [
      action('Comment',{verb:'comment',job:j.id,key:selected.path,line:number,round:j.review_round},[['text','Comment']],selected.path+':'+number+'\n'+text)
    ] : []
    rows.push({...row(number || '',text,actions,'',tone),code:true,left,split:layout.split,...highlight(item,layout.split)})
    for (const r of comments.get(number) || []) rows.push(row(r.operator,r.note))
  }
  group(selected.name,rows,nav,'Lines '+(offset+1)+'–'+Math.min(offset+300,displayed.length)+' of '+displayed.length)
}
