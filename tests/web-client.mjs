// Run with node --test tests/web-client.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deskClient } from '../desk/web/client.js'

test('conditional reads follow the accepted query and keep the clock ticking', async () => {
  const calls = [], times = [], snapshots = [], builds = []
  const client = deskClient(async (path, options) => {
    calls.push({ path, ...options })
    const headers = { 'X-Build': 'abc', 'X-Now': String(calls.length), ETag: '"jobs"' }
    return calls.length === 2
      ? new Response(null, { status: 304, headers })
      : Response.json({ now: 0, can_publish: false }, { headers })
  })
  const page = {
    seen: id => { builds.push(id); return false },
    time: now => times.push(now),
    accept: snapshot => { snapshots.push(snapshot); return true },
  }
  for (const want of ['{}', '{}', '{"menu":1}']) await client.look(want, page)
  for (const call of calls) {
    assert.equal(call.path, '/api/look')
    assert.equal(call.method, 'POST')
    assert.equal(call.headers['X-Altar'], '1')
    assert.equal(call.cache, 'no-store')
  }
  assert.deepEqual(calls.map(c => c.body), ['{}', '{}', '{"menu":1}'])
  assert.deepEqual(calls.map(c => c.headers['If-None-Match']), [undefined, '"jobs"', undefined])
  assert.deepEqual(times, [1n, 2n, 3n])
  assert.deepEqual(builds, ['abc', 'abc', 'abc'])
  assert.deepEqual(snapshots, [{ now: 1, can_publish: false }, { now: 3, can_publish: false }])
})

test('a rejected snapshot cannot suppress the next read, even during a build change', async () => {
  const tags = []
  const client = deskClient(async (_, { headers }) => {
    tags.push(headers['If-None-Match'])
    return Response.json({}, { headers: { ETag: '"bad"', 'X-Build': 'next' } })
  })
  const page = { seen: () => false, time() {}, accept: () => false }
  await assert.rejects(client.look('{}', page), /riddles/)
  await client.look('{}', { ...page, seen: id => id === 'next' })
  await client.look('{}', { ...page, accept: () => true })
  assert.deepEqual(tags, [undefined, undefined, undefined])
})

test('orders preserve permission errors and never retry an ambiguous failure', async () => {
  const calls = []
  const client = deskClient(async (path, options) => {
    calls.push([path, options.method, options.headers['X-Altar'], options.body])
    if (calls.length === 1) return new Response('Only an owner', { status: 403 })
    throw new TypeError('offline')
  })
  assert.equal(await client.order('{"verb":"merge"}'), 'Only an owner')
  assert.match(await client.order('{"verb":"run"}'), /may or may not have happened/)
  assert.deepEqual(calls, [
    ['/api/do', 'POST', '1', '{"verb":"merge"}'],
    ['/api/do', 'POST', '1', '{"verb":"run"}'],
  ])
})
