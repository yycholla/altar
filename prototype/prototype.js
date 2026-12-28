import { mountWasm } from './blood-dom.js'
import { BUILD } from './build.js'

// The server allows images only from files that it lists, so the pictures are painted, as in the classic desk.
const pictures = Object.fromEntries(await Promise.all(Object.entries({/*art*/}).map(async ([name, data]) =>
  [name, await createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))]))])))
customElements.define('desk-art', class extends HTMLElement {
  static observedAttributes = ['name']
  canvas = document.createElement('canvas')
  constructor() {
    super()
    this.canvas.style.cssText = 'display:block;width:100%;height:100%'
    this.attachShadow({ mode: 'open' }).append(this.canvas)
  }
  attributeChangedCallback(_, was, name) {
    const picture = pictures[name]
    if (!picture || was === name) return
    this.canvas.width = picture.width
    this.canvas.height = picture.height
    this.canvas.getContext('2d').drawImage(picture, 0, 0)
  }
})

const root = document.getElementById('app')
const app = await mountWasm('./prototype.wasm', root)
// HOST_CUSTOM in the pinned blood-dom runtime decodes as a Broadcast.
const post = (topic, data) => app.notify(15, 0, topic + '\n' + data)
let id = '', read = 0, limit = 300, owner = false, lines = [], jobs = [], tag, timer, request
let first = true, offline = false, spent = 0, count = 0

function render() {
  const thread = document.getElementById('thread')
  const follow = !thread || !read || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48
  post('snapshot', JSON.stringify({ jobs, id, lines:lines.slice(-limit), earlier:lines.length > limit, spent, owner }))
  const next = document.getElementById('thread')
  if (next && follow) next.scrollTop = next.scrollHeight
}

/// The desk counts from when the job started, by the clock of the server.
function age(response) {
  const job = jobs.find(j => j.id === id)
  const now = Number(response.headers.get('X-Now'))
  if (job?.working || job?.planning) post('age', String(Math.max(0, now - job.started)))
}

/// The desk shows a result in place of the same last words of the agent.
function add(event) {
  if (event.kind === 'Image') {
    const key = String(++count)
    try {
      if (photos.size >= 12) throw Error()
      photos.set(key,png(event.text))
      lines.push({n:count,kind:'Image',label:event.label,text:key})
    } catch { lines.push({n:count,kind:'Note',label:'',text:'Image unavailable or preview limit reached'}) }
    return
  }
  const last = lines.at(-1)
  if (event.kind === 'Answer' && last?.kind === 'Say' && last.plain === event.text) lines.pop()
  const line = {
    n: ++count, kind: event.kind, label: event.label,
    text: event.markdown || event.text
  }
  // Keep comparison text out of the WASM payload, especially inline images.
  if (event.kind === 'Say') Object.defineProperty(line, 'plain', { value: event.text })
  lines.push(line)
}

function refresh() {
  request?.abort()
  clearTimeout(timer)
  request = null
  tag = null
  poll()
}

let chain = []
function select(next) {
  pages.exit()
  request?.abort()
  clearTimeout(timer)
  request = null
  id = next
  chain = []
  photos.clear()
  limit = 300
  const visited = new Set()
  for (let job = jobs.find(j => j.id === id); job && !visited.has(job.id); job = jobs.find(j => j.id === (job.after || job.proposal))) {
    visited.add(job.id)
    chain.unshift(job)
  }
  read = 0
  lines = []
  tag = null
  render()
  poll()
}

// Keep the full desk's review, criteria and release workflows in their own document.
// State passes directly between same-origin elements, never through a URL or storage.
let browsing = false
const pages = createPages({
  root, build:BUILD, classic:openDesk, resume:refresh,
  investigation(job,repo,checks) {
    const target = jobs.find(j => j.id === job && j.path === repo)
    if (!target || target.planning || ['running','judging','merging'].includes(target.status)) return
    return () => {
      select(job)
      compose(job)
      if (!task.open) return
      const timings = checks.map(t => t.name+' · '+elapsed(t.ms)+' · '+t.note).join('\n')
      const prompt = 'Investigate the slowest gate checks. Explain what took time and suggest improvements without weakening coverage.\n'+timings
      if (!fields.text.value.includes(prompt)) fields.text.value = [fields.text.value,prompt].filter(Boolean).join('\n\n')
    }
  },
  show(page) {
    browsing = !!page.mode
    if (browsing) {
      clearTimeout(timer)
      request?.abort()
      request = null
    }
    post('page',JSON.stringify(page))
  }
})
const workspace = document.querySelector('#workspace')
const saved = new Map()
let pane, route, initialJob, resumeJob
const titles = {
  new: 'New task', dashboard: 'Dashboard', settings: 'Settings', chat: 'Conversation',
  files: 'Changes', review: 'Pull request', gate: 'Gate'
}
// Quick launches use the same project defaults as the desk. The advanced
// editor takes over the draft for criteria, attachments and folder browsing.
const task = document.querySelector('#task')
const form = task.querySelector('form')
const fields = form.elements
const taskError = task.querySelector('.notice')
const drafts = new Map()
let prefs, agents = [], parentJob = '', launch, proposed = false
const taskPhotos = new Map()
const photoInput = document.querySelector('#task-photo input')
const removePhoto = document.querySelector('#task-photo button')
const reject = document.querySelector('#reject')
function renderPhoto() {
  const image = taskPhotos.get(parentJob)
  const photo = document.querySelector('#task-photo chat-photo')
  removePhoto.hidden = !image
  photo.hidden = !image
  const key = 'task-' + parentJob
  if (image) {
    uploads.set(key,png(image))
    photo.setAttribute('name',key)
    photo.attributeChangedCallback('name',null,key)
  } else uploads.delete(key)
  updateCriteria()
}
removePhoto.onclick = () => { taskPhotos.delete(parentJob); photoInput.value = ''; renderPhoto() }
async function choosePhoto(file) {
  if (!file || proposed) return
  const job = parentJob
  try {
    if (file.type !== 'image/png' || file.size > 4194304) throw Error()
    const bytes = new Uint8Array(await file.arrayBuffer())
    const b64 = await new Promise((resolve,reject) => {
      const reader = new FileReader()
      reader.onerror = reject
      reader.onload = () => resolve(reader.result.split(',')[1])
      reader.readAsDataURL(new Blob([bytes]))
    })
    const image = await createImageBitmap(png(b64))
    image.close()
    if (job !== parentJob || !task.open) return
    taskPhotos.set(job,b64)
    taskError.textContent = ''
    renderPhoto()
  } catch {
    taskError.textContent = 'Choose a valid 8-bit PNG up to 4 MiB and 12 megapixels.'
  }
}
photoInput.onchange = () => choosePhoto(photoInput.files[0])
fields.text.onpaste = e => {
  if (e.clipboardData.files.length) { e.preventDefault(); choosePhoto(e.clipboardData.files[0]) }
}
const list = (name, values) => {
  let options = document.getElementById(name)
  if (!options) {
    options = document.createElement('datalist')
    options.id = name
    fields[name].setAttribute('list',name)
    form.append(options)
  }
  const choices = new Map()
  for (const item of values) {
    const value = typeof item === 'string' ? item : item?.value
    if (value) choices.set(value,new Option([item.title || value,item.note].filter(Boolean).join(' · '),value))
  }
  options.replaceChildren(...choices.values())
}
list('budget',['1','2','5','10','20'])
list('minutes',['10','30','60','120','240'])
const agentNote = document.createElement('small')
agentNote.className = 'agent-note'
fields.agent.after(agentNote)
const menus = new Map()
async function suggestions(menu) {
  menus.get(menu)?.abort()
  if (menu === 'branches') list('base',[])
  const repo = fields.repo.value
  if ((!repo && menu === 'branches') || parentJob) return
  const controller = new AbortController()
  menus.set(menu,controller)
  try {
    const response = await fetch('/api/look',{method:'POST',headers:{'X-Altar':'1'},
      body:JSON.stringify({menu,repo}),signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)])})
    if (!response.ok) return
    const data = await response.json()
    if (controller !== menus.get(menu)) return
    if (menu === 'projects') list('projects',[...prefs.projects,...jobs.map(j => j.path),...data.offers])
    else if (fields.repo.value === repo) list('base',data.offers)
  } catch { /* Suggestions are optional. Manual entry remains available. */ }
}
function modelChoices() {
  const agent = agents.find(a => a.name === fields.agent.value)
  agentNote.textContent = [agent?.trouble,agent?.note].filter(Boolean).join(' · ')
  agentNote.hidden = !agentNote.textContent
  list('models',agent?.models.map(m => ({value:m.id,title:m.title})) || [])
  const model = agent?.models.find(m => m.id === fields.model.value)
  list('effort',model?.efforts || ['low','medium','high'])
  if (model && !model.efforts.includes(fields.effort.value)) fields.effort.value = ''
  fields.effort.readOnly = !!model && !model.efforts.length
  const fast = model?.fast ?? (fields.agent.value !== 'pi')
  fields.speed.querySelector('[value=fast]').disabled = !fast
  if (!fast) fields.speed.value = 'normal'
}
function defaults(agentOnly = false) {
  const overrides = new Map(prefs.overrides.filter(o => o.repo === fields.repo.value).map(o => [o.key,o.value]))
  const get = (key, base) => overrides.has(key) ? (overrides.get(key) === 'default' ? '' : overrides.get(key)) : base
  if (!agentOnly) {
    fields.base.value = get('branch',prefs.branch)
    fields.agent.value = get('agent',prefs.agent)
    fields.budget.value = get('budget',prefs.budget)
    fields.minutes.value = get('minutes',prefs.minutes)
  }
  const agent = fields.agent.value
  const pick = prefs.picks.find(p => p.name === agent)
  fields.model.value = get(agent+'.model',pick?.model || '')
  fields.effort.value = get(agent+'.effort',pick?.effort || '')
  fields.speed.value = get(agent+'.speed',pick?.fast ? 'fast' : 'normal') || 'normal'
  modelChoices()
}
fields.repo.onchange = () => { defaults(); suggestions('branches') }
fields.model.onchange = modelChoices
fields.agent.onchange = () => defaults(true)
const criteria = document.querySelector('#criteria')
const reviewer = document.querySelector('#reviewer')
const requirements = document.querySelector('#requirements')
const criterionDrafts = new Map()
function updateCriteria() {
  document.querySelector('#reviewer-label').hidden = ![...criteria.querySelectorAll('select')].some(s => s.value === 'Agent')
  form.querySelector('[value=propose]').disabled = !!criteria.childElementCount || taskPhotos.has(parentJob)
  document.querySelector('#advanced').disabled = !!criteria.childElementCount || taskPhotos.has(parentJob)
}
function criterion({name='',method='Human',argument=''} = {},locked=false) {
  const line = document.createElement('div')
  const title = document.createElement('input')
  title.placeholder = 'Required behavior'
  title.setAttribute('aria-label',title.placeholder)
  title.required = true
  title.value = name
  title.readOnly = locked
  const choice = document.createElement('select')
  choice.setAttribute('aria-label','Review method')
  for (const value of ['Human','Agent','Test']) choice.add(new Option(value,value))
  choice.value = method
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'action'
  remove.textContent = 'Remove'
  remove.hidden = locked
  remove.onclick = () => { line.remove(); updateCriteria() }
  const extra = document.createElement('input')
  extra.className = 'argument'
  choice.onchange = () => {
    extra.hidden = extra.disabled = choice.value === 'Human'
    extra.required = !extra.disabled
    extra.type = choice.value === 'Agent' ? 'number' : 'text'
    extra.min = 1
    extra.max = 10
    extra.value = choice.value === 'Agent' ? '8' : ''
    extra.placeholder = choice.value === 'Agent' ? 'Minimum score (1–10)' : 'Test command'
    extra.setAttribute('aria-label',extra.placeholder)
    updateCriteria()
  }
  line.append(title,choice,remove,extra)
  criteria.append(line)
  choice.onchange()
  if (argument) extra.value = argument
}
document.querySelector('#criterion').onclick = () => criterion()
function criteriaRows() {
  return [...criteria.children].map(({children:[name,method,,argument]}) =>
    ({name:name.value.trim(),method:method.value,argument:argument.value.trim()}))
}
function specification() {
  const rows = criteriaRows()
  if (!rows.length) return ''
  const spec = {review:[],checks:[],agent_review:[],reviewer:''}
  for (const {name,method,argument} of rows) {
    if (!name || (method === 'Test' && !argument)) throw Error('Enter a name and a command for every test.')
    if (method === 'Human') spec.review.push(name)
    if (method === 'Test') spec.checks.push({name,run:argument})
    if (method === 'Agent') {
      spec.agent_review.push({name,minimum:Number(argument)})
      spec.reviewer = reviewer.value
    }
  }
  return JSON.stringify(spec)
}
function compose(after) {
  if (!prefs || launch) { post('notice',launch ? 'Waiting for the previous launch…' : 'Waiting for project settings…'); return }
  parentJob = after
  const project = root.querySelector('select').value
  const current = jobs.find(j => j.id === (after || id))
  list('projects',[...prefs.projects,...jobs.map(j => j.path)])
  list('agents',['claude','codex','pi',prefs.agent,...prefs.picks.map(p => p.name),...agents.map(a => ({value:a.name,title:a.title}))])
  fields.repo.value = after ? current.path : project || current?.path || prefs.projects[0] || ''
  defaults()
  fields.text.value = ''
  const draft = drafts.get(after)
  if (draft) {
    fields.repo.value = draft.repo
    fields.agent.value = draft.agent
    defaults(true)
    for (const [key,value] of Object.entries(draft)) fields[key].value = value
  }
  modelChoices()
  suggestions('branches')
  suggestions('projects')
  criteria.replaceChildren()
  proposed = !!after && current.planning && current.status === 'proposed'
  requirements.hidden = !!after && !proposed
  fields.text.readOnly = proposed
  if (proposed) fields.text.value = current.task
  reject.hidden = !proposed
  photoInput.value = ''
  document.querySelector('#task-photo').hidden = proposed
  document.querySelector('#criterion').hidden = proposed
  const savedCriteria = criterionDrafts.get(after)
  reviewer.value = savedCriteria?.reviewer || ''
  let rows = savedCriteria?.rows || []
  if (proposed && !savedCriteria) {
    try { rows = JSON.parse(current.spec).review.map(name => ({name})) }
    catch { openDesk('chat'); return }
  }
  for (const row of rows) criterion(row,proposed)
  renderPhoto()
  task.querySelector('h2').textContent = proposed ? 'Review criteria' : after ? 'Follow up · ' + current.title : 'New task'
  task.querySelector('.options').hidden = !!after
  task.querySelector('[value=propose]').hidden = !!after
  task.querySelector('[value=run]').textContent = proposed ? 'Approve and implement' : after ? 'Start follow-up' : 'Start task'
  taskError.textContent = ''
  task.showModal()
  fields.text.focus()
}
function stash() {
  criterionDrafts.set(parentJob,{reviewer:reviewer.value,rows:criteriaRows()})
  drafts.set(parentJob,Object.fromEntries(new FormData(form)))
}
task.oncancel = e => { if (form.querySelector('fieldset').disabled) e.preventDefault(); else stash() }
task.querySelector('#cancel').onclick = () => { stash(); task.close() }
task.querySelector('#advanced').onclick = () => {
  stash()
  task.close()
  openDesk(parentJob ? 'chat' : 'new')
}
form.onsubmit = async e => {
  e.preventDefault()
  if (!e.submitter || launch) return
  if (!fields.text.value.trim()) { taskError.textContent = 'Write a message first.'; return }
  const order = {...Object.fromEntries(new FormData(form)), job:parentJob, verb:e.submitter.value}
  order.text = order.text.trim()
  try { order.spec = specification() } catch (err) { taskError.textContent = err.message; return }
  if (order.job) order.verb = 'run'
  if (proposed) {
    if (!owner || !confirm('Approve these criteria and start implementation?')) return
    order.verb = 'implement'
    order.approve = true
  }
  order.image = taskPhotos.get(parentJob) || ''
  if (!order.model) order.model = 'default'
  if (!order.effort) order.effort = 'default'
  const before = new Set(jobs.map(j => j.id))
  taskError.textContent = ''
  form.querySelector('fieldset').disabled = fields.cancel.disabled = true
  try {
    const r = await fetch('/api/do',{method:'POST',headers:{'X-Altar':'1'},body:JSON.stringify(order),signal:AbortSignal.timeout(30000)})
    const note = await r.text()
    if (!r.ok || note) { taskError.textContent = note || 'Request failed (' + r.status + ')'; return }
    launch = {before,order,until:Date.now()+30000}
    drafts.delete(parentJob)
    criterionDrafts.delete(parentJob)
    taskPhotos.delete(parentJob)
    uploads.delete('task-' + parentJob)
    task.close()
    refresh()
  } catch { taskError.textContent = 'Launch status unknown. Check jobs before retrying.' }
  finally { form.querySelector('fieldset').disabled = fields.cancel.disabled = false }
}

reject.onclick = async () => {
  if (!owner || !proposed || !confirm('Reject this proposal?')) return
  const target = parentJob
  form.querySelector('fieldset').disabled = fields.cancel.disabled = true
  try {
    const response = await fetch('/api/do',{method:'POST',headers:{'X-Altar':'1'},
      body:JSON.stringify({verb:'reject',job:target}),signal:AbortSignal.timeout(30000)})
    const reason = await response.text()
    if (!response.ok || reason) { taskError.textContent = reason || 'Rejection failed'; return }
    task.close()
    refresh()
  } catch { taskError.textContent = 'Result unknown. Check the proposal before retrying.' }
  finally { form.querySelector('fieldset').disabled = fields.cancel.disabled = false }
}

function openDesk(mode,selected = id) {
  const job = ['new','settings','dashboard'].includes(mode) ? '' : selected
  route = mode + '/' + job
  initialJob = job
  const state = saved.get(route) || {
    list: false, open: job, setup: mode === 'settings', dashboard: mode === 'dashboard',
    tab: mode === 'gate' ? 2 : ['review','files'].includes(mode) ? 1 : 0,
    view: mode === 'files' ? 1 : 0
  }
  if (mode === 'new' || mode === 'chat') {
    const d = drafts.get(job)
    if (d) {
      state.draft = d.text
      state.prefs = JSON.stringify(prefs)
      state.settings = [d.repo,d.base,d.budget,d.minutes,d.model,d.agent,d.effort,d.speed]
    }
  }
  pane = document.createElement('iframe')
  pane.title = titles[mode]
  pane.deskState = JSON.stringify(state)
  pane.src = '/workspace.html'
  document.querySelector('#panel-title').textContent = titles[mode]
  request?.abort()
  request = null
  clearTimeout(timer)
  workspace.append(pane)
  workspace.showModal()
}
function closeDesk() {
  const raw = pane.keepDesk?.()
  if (pane.keepDesk && !raw && !confirm('A menu or operation is open. Leave without saving this view?')) return
  const state = raw && JSON.parse(raw)
  if (state && state.open === initialJob && !state.setup && !state.list && !state.dashboard &&
      (state.draft || state.image || state.remark || state.others.length || state.stash.length)) saved.set(route,state)
  else saved.delete(route)
  if (state && (route.startsWith('chat/') || route.startsWith('new/'))) {
    if (state.open !== initialJob) drafts.delete(initialJob)
    else if (drafts.has(initialJob)) {
      const draft = drafts.get(initialJob)
      draft.text = state.draft
      const keys = ['repo','base','budget','minutes','model','agent','effort','speed']
      state.settings.slice(0,keys.length).forEach((value,i) => { draft[keys[i]] = value })
      draft.speed ||= 'normal'
    }
  }
  workspace.close()
  pane.remove()
  pane = null
  const next = state?.open || id
  if (next !== id) resumeJob = next
  refresh()
}
workspace.oncancel = e => { e.preventDefault(); closeDesk() }
document.querySelector('#return').onclick = closeDesk

let directing = false
async function direct(verb) {
  const job = jobs.find(j => j.id === id)
  if (!job || directing) return
  const warning = verb === 'archive' ? ' Configured cleanup may remove the worktree and local edits.' : ''
  if (!confirm(verb[0].toUpperCase() + verb.slice(1) + ' “' + job.title + '”?' + warning)) return
  directing = true
  try {
    const r = await fetch('/api/do', { method:'POST', headers:{'X-Altar':'1'},
      body: JSON.stringify({verb, job:job.id}), signal:AbortSignal.timeout(30000) })
    const error = await r.text()
    if (!r.ok || error) { alert(error || 'Request failed (' + r.status + ')'); return }
    if (job.id === id && ['restore','archive'].includes(verb)) select('')
    else refresh()
  } catch { alert('Result unknown. Check the job before retrying.') }
  finally { directing = false }
}

const photos = new Map(), uploads = new Map()
function png(data) {
  if (data.length > 5592408 || !data.startsWith('iVBORw0KGgo')) throw Error()
  const bytes = Uint8Array.from(atob(data), c => c.charCodeAt(0))
  const header = new DataView(bytes.buffer)
  const w = header.getUint32(16), h = header.getUint32(20)
  if (bytes.length > 4194304 || !w || !h || w > 8192 || h > 8192 || w*h > 12000000 ||
      bytes[24] !== 8 || ![0,2,4,6].includes(bytes[25]) || bytes[28]) throw Error()
  return new Blob([bytes], {type:'image/png'})
}
customElements.define('chat-photo', class extends HTMLElement {
  static observedAttributes = ['name']
  attributeChangedCallback(_, old, key) {
    if (old === key) return
    this.replaceChildren()
    const data = photos.get(key) || uploads.get(key)
    if (!data) { this.textContent = 'Image unavailable'; return }
    createImageBitmap(data).then(image => {
      if (this.getAttribute('name') === key) {
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        canvas.getContext('2d').drawImage(image,0,0)
        this.replaceChildren(canvas)
      }
      image.close()
    }).catch(() => { this.textContent = 'Could not display PNG' })
  }
})
const attachment = document.querySelector('#attachment')
new MutationObserver(() => {
  if (id && !root.querySelector('.attached') && root.querySelector('textarea')) uploads.delete('draft-' + id)
}).observe(root,{childList:true,subtree:true})
function attach(file) {
  const target = id
  const reader = new FileReader()
  const invalid = () => alert('Use an 8-bit RGB or grayscale PNG up to 4 MiB and 12 megapixels.')
  if (file.size > 4194304 || file.type !== 'image/png') return invalid()
  reader.onload = () => {
    if (target !== id || workspace.open) return
    const data = reader.result.split(',')[1]
    if (root.querySelector('textarea')?.disabled) return
    const key = 'draft-' + id
    try { uploads.set(key,png(data)) } catch { return invalid() }
    post('image',data)
    const preview = root.querySelector('.attached chat-photo')
    if (preview) preview.attributeChangedCallback('name',null,key)
  }
  reader.onerror = invalid
  reader.readAsDataURL(file)
}
attachment.onchange = () => { if (attachment.files.length) attach(attachment.files[0]); attachment.value = '' }
root.addEventListener('paste', e => {
  const file = e.clipboardData.files[0]
  if (file && e.target.matches('textarea')) { e.preventDefault(); attach(file) }
})
root.addEventListener('keydown', e => {
  if (e.target.matches('textarea') && e.key === 'Enter' && !e.shiftKey && !e.isComposing &&
      (!matchMedia('(pointer:coarse)').matches || e.ctrlKey || e.metaKey)) {
    e.preventDefault()
    root.querySelector('.send')?.click()
  }
})
root.addEventListener('bw-port', e => queueMicrotask(() => {
  const mode = e.detail
  if (e.target === root) return select(mode)
  if (mode === 'new') {
    if (browsing) { pages.exit(); refresh() }
    return compose('')
  }
  if (['dashboard','settings','files','gate','review'].includes(mode)) return pages.open(mode,id)
  if (mode === 'chat') {
    const current = jobs.find(j => j.id === id)
    if (!current?.planning || (current.status === 'proposed' && owner)) return compose(id)
  }
  if (mode === 'attach') return attachment.click()
  if (mode === 'earlier') {
    const thread = document.querySelector('#thread')
    const offset = thread.scrollHeight - thread.scrollTop
    limit += 300
    render()
    thread.scrollTop = thread.scrollHeight - offset
  } else if (Object.hasOwn(titles,mode)) openDesk(mode)
  else direct(mode)
}), true)

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !request) { clearTimeout(timer); poll() }
})

// Keep the response headers that blood-web's FetchReply omits.
async function poll() {
  if (document.hidden || browsing || workspace.open || request) return
  const current = request = new AbortController()
  const body = JSON.stringify({ parts: !id ? [] : read ? [{ id, read }] : chain.map(j => ({id:j.id,read:0})) })
  const headers = { 'X-Altar': '1' }
  if (!launch && tag?.body === body) headers['If-None-Match'] = tag.value
  try {
    const response = await fetch('/api/look', {
      method: 'POST', headers, body, cache: 'no-store',
      signal: AbortSignal.any([current.signal, AbortSignal.timeout(30000)])
    })
    if (current !== request) return
    if (response.status === 403) { post('notice', 'Access denied'); return }
    if (response.headers.get('X-Build') !== BUILD) {
      post('notice', 'Desk updated. Save your draft and reload.')
      return
    }
    if (response.status === 304) {
      if (offline) post('notice', '')
      offline = false
      age(response)
      return
    }
    if (!response.ok) throw Error()
    const data = await response.json()
    if (current !== request) return
    prefs = data.prefs
    agents = data.agents
    owner = data.can_publish
    const ancestors = new Set(data.jobs.flatMap(({job}) => [job.after,job.proposal]))
    jobs = data.jobs
      .sort((a, b) => b.job.started - a.job.started)
      .map(({ job: j, alive }) => ({
        id: j.id, title: j.title || j.task.trim().split('\n')[0] || j.id,
        ancestor:ancestors.has(j.id), after:j.after, proposal:j.proposal, spec:j.spec, path:j.repo, archived:j.archived, task: j.task, repo: j.repo.split('/').pop(), status: j.status, outcome: j.outcome, alive,
        why: j.why, into: j.into, fails: j.fails, asks: j.asks, changes: j.changes,
        given: !!j.given, started: j.started, planning: j.planning,
        working: alive && j.status === 'running' && !j.planning
      }))
    const byId = new Map(jobs.map(j => [j.id,j]))
    for (const j of jobs) {
      const path = new Set()
      let root = j
      while (!root.family && byId.has(root.after || root.proposal) && !path.has(root.id)) {
        path.add(root.id)
        root = byId.get(root.after || root.proposal)
      }
      j.family = root.family || root.id
      for (const key of path) byId.get(key).family = j.family
    }
    spent = data.jobs.reduce((sum, { job }) => sum + job.cost_usd, 0)
    if (resumeJob) {
      const next = resumeJob
      resumeJob = ''
      if (jobs.some(j => j.id === next)) { select(next); return }
    }
    if (launch) {
      const {before,order,until} = launch
      const next = jobs.find(j => !before.has(j.id) && (order.verb === 'implement' ? j.proposal === order.job : j.after === order.job && j.path === order.repo && j.task.trim() === order.text))
      if (next) { launch = null; select(next.id); return }
      if (data.said || Date.now() >= until) {
        stash()
        if (order.image) taskPhotos.set(order.job,order.image)
        launch = null
        alert(data.said || 'Could not identify the new job. Check the list before retrying.')
      }
    }
    if (first && jobs.some(j => !j.archived && !j.ancestor) && matchMedia('(min-width: 900px)').matches) {
      first = false
      select(jobs.find(j => !j.archived && !j.ancestor).id)
      return
    }
    first = false
    if (id && !jobs.some(j => j.id === id)) { select(''); return }
    if (id && !read && !lines.length) {
      for (const job of chain) {
        add({kind:'You',label:'You',text:job.task})
        const part = data.parts.find(p => p.id === job.id)
        for (const event of part?.events || []) add(event)
        if (job.id === id) read = part?.read || 0
      }
    } else {
      for (const part of data.parts) {
        if (part.id !== id || part.read <= read) continue
        for (const event of part.events) add(event)
        read = part.read
      }
    }
    tag = { body, value: response.headers.get('ETag') }
    offline = false
    render()
    age(response)
    if (launch) post('notice','Starting task…')
    else if (data.note) post('notice', data.note)
  } catch {
    if (current !== request) return
    offline = true
    post('notice', 'Connection lost. Retrying…')
  } finally {
    if (current === request) {
      request = null
      timer = setTimeout(poll, offline ? 4000 : 1200)
    }
  }
}
poll()
