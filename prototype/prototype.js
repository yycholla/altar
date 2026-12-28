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
let id = '', read = 0, lines = [], jobs = [], tag, timer, request
let first = true, offline = false, spent = 0, count = 0

function render() {
  const thread = document.getElementById('thread')
  const follow = !thread || !read || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48
  post('snapshot', JSON.stringify({ jobs, id, lines, spent }))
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
  const last = lines.at(-1)
  if (event.kind === 'Answer' && last?.kind === 'Say' && last.plain === event.text) lines.pop()
  const line = {
    n: ++count, kind: event.kind === 'Image' ? 'Note' : event.kind, label: event.label,
    text: event.kind === 'Image' ? `${event.label} · Image in classic desk` : event.markdown || event.text
  }
  // Keep comparison text out of the WASM payload, especially inline images.
  if (event.kind === 'Say') Object.defineProperty(line, 'plain', { value: event.text })
  lines.push(line)
}

function select(next) {
  request?.abort()
  clearTimeout(timer)
  id = next
  read = 0
  lines = []
  tag = null
  render()
  poll()
}

root.addEventListener('bw-port', e => queueMicrotask(() => select(e.detail)))
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !request) { clearTimeout(timer); poll() }
})

// Keep the response headers that blood-web's FetchReply omits.
async function poll() {
  if (document.hidden) return
  const current = request = new AbortController()
  const body = JSON.stringify({ parts: id ? [{ id, read }] : [] })
  const headers = { 'X-Altar': '1' }
  if (tag?.body === body) headers['If-None-Match'] = tag.value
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
    jobs = data.jobs.filter(({ job }) => !job.archived)
      .sort((a, b) => b.job.started - a.job.started)
      .map(({ job: j, alive }) => ({
        id: j.id, title: j.title || j.task.trim().split('\n')[0] || j.id,
        task: j.task, repo: j.repo.split('/').pop(), status: j.status, outcome: j.outcome, alive,
        why: j.why, into: j.into, fails: j.fails, asks: j.asks, changes: j.changes,
        given: !!j.given, started: j.started, planning: j.planning,
        working: alive && j.status === 'running' && !j.planning
      }))
    spent = data.jobs.reduce((sum, { job }) => sum + job.cost_usd, 0)
    if (first && jobs.length && matchMedia('(min-width: 900px)').matches) {
      first = false
      select(jobs[0].id)
      return
    }
    first = false
    if (id && !jobs.some(j => j.id === id)) { select(''); return }
    for (const part of data.parts) {
      if (part.id !== id || part.read <= read) continue
      for (const event of part.events) add(event)
      if (lines.length > 300) {
        lines = lines.slice(-299)
        lines.unshift({ n: 0, kind: 'Note', label: '', text: "Showing the latest 299 events. Open the classic desk for earlier messages." })
      }
      read = part.read
    }
    tag = { body, value: response.headers.get('ETag') }
    offline = false
    render()
    age(response)
    if (data.note) post('notice', data.note)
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
