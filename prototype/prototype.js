import { mountWasm } from './blood-dom.js'
import { BUILD } from './build.js'

const root = document.getElementById('app')
const app = await mountWasm('./prototype.wasm', root)
// HOST_CUSTOM in the pinned blood-dom runtime decodes as a Broadcast.
const post = (topic, data) => app.notify(15, 0, topic + '\n' + data)
let id = '', read = 0, lines = [], jobs = [], tag, timer, request
let first = true, offline = false

function render() {
  const thread = document.getElementById('thread')
  const follow = !thread || !read || thread.scrollHeight - thread.scrollTop - thread.clientHeight < 48
  post('snapshot', JSON.stringify({ jobs, id, lines }))
  const next = document.getElementById('thread')
  if (next && follow) next.scrollTop = next.scrollHeight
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
      return
    }
    if (!response.ok) throw Error()
    const data = await response.json()
    if (current !== request) return
    jobs = data.jobs.filter(({ job }) => !job.archived)
      .sort((a, b) => b.job.started - a.job.started)
      .map(({ job: j, alive }) => ({
        id: j.id, title: j.title || j.task.trim().split('\n')[0] || j.id,
        task: j.task, agent: j.agent, repo: j.repo.split('/').pop(),
        status: j.status === 'running' && !alive ? 'interrupted' : j.outcome || j.status,
        working: alive && j.status === 'running' && !j.planning
      }))
    if (first && jobs.length && matchMedia('(min-width: 761px)').matches) {
      first = false
      select(jobs[0].id)
      return
    }
    first = false
    if (id && !jobs.some(j => j.id === id)) { select(''); return }
    for (const part of data.parts) {
      if (part.id !== id || part.read <= read) continue
      for (const event of part.events) {
        lines.push({ label: event.label || String(event.kind), text: event.kind === 'Image' ? '[Image in classic desk]' : event.text })
      }
      if (lines.length > 300) {
        lines = lines.slice(-299)
        lines.unshift({ label: "History", text: "Showing the latest 299 events. Open the classic desk for earlier messages." })
      }
      read = part.read
    }
    tag = { body, value: response.headers.get('ETag') }
    offline = false
    render()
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
