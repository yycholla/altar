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
const say = text => ({type:'assistant', message:{content:[{type:'text', text}]}})
const read = {type:'assistant', message:{content:[{type:'tool_use', name:'Read', input:{file_path:'/work/a.blood'}}]}}
for (const event of [say('**Plan**\n\n- one `step`\n\n| File | Lines |\n| --- | ---: |\n| a.blood | 12 |\n\n' + 'x'.repeat(400)), read, read, say('First answer')])
  fs.appendFileSync(log, JSON.stringify(event)+'\n')
append('First answer')
const server = spawn(path.resolve(__dirname, '../altar-web'), ['--port', String(port), '--user', 'fixture'], {
  env: { ...process.env, XDG_STATE_HOME: dir, XDG_CONFIG_HOME: dir }, stdio:'inherit'
})
async function smoke() {
  const browser = await chromium.launch({ executablePath:'/usr/bin/chromium' })
  try {
    const p = await browser.newPage({ extraHTTPHeaders:login })
    p.setDefaultTimeout(5000)
    const trouble = []
    p.on('pageerror', e => trouble.push(e.message))
    p.on('console', m => { if (m.type() === 'error') trouble.push(m.text()) })
    assert.equal((await fetch(url+'/prototype.html')).status, 403)
    await p.goto(url+'/prototype.html')
    try {
      await p.getByText('First answer').waitFor()
      // Each picture is painted: a blocked or missing one would leave its canvas empty.
      assert.deepEqual(await p.locator('desk-art').evaluateAll(all => all.filter(a => {
        const c = a.canvas
        return !a.offsetWidth || !c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some(Boolean)
      }).map(a => a.getAttribute('name'))), [])
      assert.equal(await p.locator('.words li').innerText(), 'one step')
      assert.equal(await p.locator('td').count(), 2)
      await p.locator('summary').click()
      await p.locator('textarea').focus()
      append('New answer')
      await p.getByText('New answer').waitFor()
      assert.equal(await p.getByText('First answer').count(), 1)
      // News must not fold the steps again or take the focus from the message.
      assert.equal(await p.locator('.step').first().isVisible(), true)
      assert.equal(await p.evaluate(() => document.activeElement.tagName), 'TEXTAREA')
      await p.locator('textarea').fill('Keep this draft')
      await p.getByText('Review docs').click()
      await p.locator('textarea').waitFor({state:'hidden'})
      assert.equal(await p.locator('.card .stage').innerText(), 'MERGED')
      await p.locator('input').fill('BUILD')
      assert.equal(await p.locator('.jobs button').count(), 1)
      await p.locator('.jobs button').click()
      assert.equal(await p.locator('textarea').inputValue(), 'Keep this draft')
      await p.route('**/api/do', route => route.fulfill({status:200, body:'Job ended'}), { times:1 })
      await p.getByRole('button', {name:'Send'}).click()
      await p.getByText(/Send failed/).waitFor()
      assert.equal(await p.locator('textarea').inputValue(), 'Keep this draft')
      await p.locator('input').fill('')
      await p.getByText('Review docs').click()
      await p.getByText(/Send failed/).waitFor({state:'hidden'})
      await p.locator('.jobs button').first().click()
      await p.getByText(/Send failed/).waitFor()
      let sent
      await p.route('**/api/do', route => {
        sent = route.request().postDataJSON()
        return route.fulfill({status:200,body:''})
      })
      await p.getByRole('button', {name:'Send'}).click()
      await p.waitForFunction(() => document.querySelector('textarea').value === '')
      assert.deepEqual(sent, {verb:'tell', job:'a', text:'Keep this draft'})
      await p.setViewportSize({width:390,height:844})
      await p.reload()
      await p.getByText('Review docs').click()
      await p.getByText('‹ All').click()
      await p.locator('input').waitFor()
      for (const width of [320, 390, 899, 900, 1280]) {
        await p.setViewportSize({width,height:844})
        if (!await p.locator('main').isVisible()) await p.locator('.jobs button').first().click()
        await p.locator('.speech').first().waitFor()
        assert.equal(await p.locator('nav').isVisible(), width >= 900)
        assert(await p.evaluate(() => [document.body, ...document.querySelectorAll('nav, main, #thread')].every(e => e.scrollWidth <= e.clientWidth)), `overflow at ${width}`)
      }
      await p.route('**/api/look', async route => {
        const response = await route.fetch()
        return route.fulfill({response, json:{...await response.json(), jobs:[], parts:[]}})
      })
      await p.reload()
      await p.getByText('No jobs yet').waitFor()
      assert(await p.locator('.shrine').isVisible())
      assert.deepEqual(trouble, [])
      console.log('Dashboard smoke passed')
    } catch (e) { console.log(await p.locator('body').innerText()); throw e }
  } finally { await browser.close() }
}
smoke().finally(() => { server.kill(); fs.rmSync(dir,{recursive:true,force:true}) })
