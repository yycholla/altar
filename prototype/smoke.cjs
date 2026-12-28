// Run after desk/build prototype with playwright-core on NODE_PATH.
const { chromium } = require('playwright-core')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const path = require('node:path')
const dir = fs.mkdtempSync('/tmp/altar-prototype-')
const port = 20000 + process.pid % 30000
const url = 'http://127.0.0.1:' + port
const login = { 'Tailscale-User-Login': 'fixture' }
const log = path.join(dir, 'altar/jobs/a/agent.jsonl')
for (const id of ['a','b']) {
  const folder = path.join(dir, 'altar/jobs', id)
  fs.mkdirSync(folder, { recursive: true })
  fs.writeFileSync(folder + '/job.json', JSON.stringify({
    id, repo: '/tmp/altar', base: 'main', task: id === 'a' ? 'Check the build' : 'Review docs',
    status: id === 'a' ? 'running' : 'merged', started: id === 'a' ? 2 : 1,
    pid: process.pid, why: '', branch: '', commit: '', cost_usd: 0, turns: 0
  }))
}
const append = result => fs.appendFileSync(log, JSON.stringify({type:'result', subtype:'success', result})+'\n')
append('First answer')
const server = spawn(path.resolve(__dirname, '../altar-web'), ['--port', String(port), '--user', 'fixture'], {
  env: { ...process.env, XDG_STATE_HOME: dir, XDG_CONFIG_HOME: dir }, stdio:'inherit'
})
async function smoke() {
  const browser = await chromium.launch({ executablePath:'/usr/bin/chromium' })
  try {
    const p = await browser.newPage({ extraHTTPHeaders:login })
    p.setDefaultTimeout(5000)
    p.on('pageerror', console.error)
    p.on('console', m => console.log(m.text()))
    assert.equal((await fetch(url+'/prototype.html')).status, 403)
    await p.goto(url+'/prototype.html')
    try {
      await p.getByText('First answer').waitFor()
      append('New answer')
      await p.getByText('New answer').waitFor()
      assert.equal(await p.getByText('First answer').count(), 1)
      await p.locator('textarea').fill('Keep this draft')
      await p.getByText('Review docs').click()
      await p.locator('textarea').waitFor({state:'hidden'})
      await p.locator('input').fill('BUILD')
      assert.equal(await p.locator('.jobs button').count(), 1)
      await p.locator('.jobs button').click()
      assert.equal(await p.locator('textarea').inputValue(), 'Keep this draft')
      await p.route('**/api/do', route => route.fulfill({status:200, body:'Job ended'}), { times:1 })
      await p.getByText('Send ↑').click()
      await p.getByText(/Send failed/).waitFor()
      assert.equal(await p.locator('textarea').inputValue(), 'Keep this draft')
      let sent
      await p.route('**/api/do', route => {
        sent = route.request().postDataJSON()
        return route.fulfill({status:200,body:''})
      })
      await p.getByText('Send ↑').click()
      await p.waitForFunction(() => document.querySelector('textarea').value === '')
      assert.deepEqual(sent, {verb:'tell', job:'a', text:'Keep this draft'})
      await p.setViewportSize({width:390,height:844})
      await p.reload()
      await p.getByText('Review docs').click()
      await p.getByText('← Jobs').click()
      await p.locator('input').waitFor()
      assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
      console.log('Dashboard smoke passed')
    } catch (e) { console.log(await p.locator('body').innerText()); throw e }
  } finally { await browser.close() }
}
smoke().finally(() => { server.kill(); fs.rmSync(dir,{recursive:true,force:true}) })
