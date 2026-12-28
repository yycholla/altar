// The wire protocol with serve.blood. Each desk remembers only the last snapshot it accepted.
export function deskClient(request = fetch) {
  let previous
  const post = (path, body, headers = {}) => request(path, {
    method: 'POST', body, cache: 'no-store', headers: { 'X-Altar': '1', ...headers },
    signal: AbortSignal.timeout(30000),
  })

  async function look(want, { seen, time, accept }) {
    const headers = previous?.want === want ? { 'If-None-Match': previous.tag } : {}
    const r = await post('/api/look', want, headers)
    const stale = seen(r.headers.get('X-Build'))
    if (r.status !== 200 && r.status !== 304) {
      if (stale && !r.ok) return
      throw Error(r.status === 403 ? 'You may not use this desk.' : `The server says ${r.status}.`)
    }
    const now = r.headers.get('X-Now') || '0'
    time(BigInt(now))
    if (r.status === 304) return

    const snapshot = await r.json()
    snapshot.now = Number(now)
    // A different build may speak a new protocol. Never skip a snapshot we couldn't use.
    if (!accept(snapshot)) {
      if (!stale) throw Error('The server answers in riddles.')
      return
    }
    const tag = r.headers.get('ETag')
    previous = tag ? { want, tag } : undefined
  }

  async function order(body) {
    try {
      const r = await post('/api/do', body)
      const note = await r.text()
      return note || (r.ok ? '' : `The server says ${r.status}.`)
    } catch {
      // Retrying could carry out the same order twice.
      return 'There was no answer, so it may or may not have happened.'
    }
  }

  return { look, order }
}
