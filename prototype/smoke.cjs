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
    id, repo: id === 'a' ? '/tmp/altar' : '/tmp/docs', base: 'main', task: id === 'a' ? 'Check the build' : 'Review docs',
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
const server = spawn(path.resolve(__dirname, '../altar-web'), ['--port', String(port), '--user', 'fixture','--operator','reader'], {
  env: { ...process.env, XDG_STATE_HOME: dir, XDG_CONFIG_HOME: dir }, stdio:'inherit'
})
async function smoke() {
  const browser = await chromium.launch({ executablePath:'/usr/bin/chromium' })
  try {
    const p = await browser.newPage({ extraHTTPHeaders:login })
    p.setDefaultTimeout(5000)
    const trouble = []
    p.on('pageerror', e => { console.error(e); trouble.push(e.message) })
    p.on('dialog', d => {
      if (d.type() === 'confirm' && /^(Archive|Restore) /.test(d.message())) return d.accept()
      trouble.push(d.message())
      return d.dismiss()
    })
    p.on('console', m => { if (m.type() === 'error') trouble.push(m.text()) })
    assert.equal((await fetch(url+'/prototype.html')).status, 403)
    const denied = await fetch(url+'/api/do',{method:'POST',
      headers:{'Tailscale-User-Login':'reader','X-Altar':'1'},body:JSON.stringify({verb:'archive',job:'b'})})
    assert.equal(denied.status,403)
    const policy = async name => (await fetch(url+name,{headers:login})).headers.get('content-security-policy')
    assert.match(await policy('/'),/frame-ancestors 'none'/)
    assert.match(await policy('/workspace.html'),/frame-ancestors 'self'/)
    assert.match(await policy('/prototype.html'),/frame-src 'self'; frame-ancestors 'none'/)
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
      await p.locator('nav select').selectOption('/tmp/docs')
      assert.equal(await p.locator('.jobs button').count(),1)
      await p.locator('nav select').selectOption('')
      assert.equal(await p.locator('.jobs button').count(),2)
      const panel = async (label, expected) => {
        await p.getByRole('button',{name:label,exact:true}).click()
        await p.waitForFunction(() => document.querySelector('iframe')?.keepDesk)
        await p.waitForFunction(() => !!document.querySelector('iframe').keepDesk())
        const state = await p.evaluate(() => JSON.parse(document.querySelector('iframe').keepDesk()))
        for (const [key,value] of Object.entries(expected)) assert.equal(state[key],value,label + ' ' + key)
        if (expected.open === '') {
          await p.evaluate(() => {
            const pane = document.querySelector('iframe')
            const state = JSON.parse(pane.keepDesk())
            state.draft = 'Draft after the build changed'
            state.settings[1] = 'next-branch'
            state.settings[2] = '7'
            sessionStorage.setItem('altar-workspace',JSON.stringify({kept:JSON.stringify(state),caret:[0,0]}))
            pane.contentWindow.location.reload()
          })
          await p.waitForFunction(() => {
            try { return JSON.parse(document.querySelector('iframe').keepDesk()).draft === 'Draft after the build changed' }
            catch { return false }
          })
        }
        await p.locator('#return').click()
        await p.locator('iframe').waitFor({state:'detached'})
      }
      await p.getByRole('button',{name:'+ New'}).click()
      await panel('Advanced',{open:'',list:false})
      await p.getByRole('button',{name:'+ New'}).click()
      assert.equal(await p.locator('[name=base]').inputValue(),'next-branch')
      assert.equal(await p.locator('[name=budget]').inputValue(),'7')
      assert.equal(await p.locator('#task textarea').inputValue(),'Draft after the build changed')
      await p.locator('#cancel').click()
      await panel('Dashboard',{list:false})
      await panel('Settings',{setup:true})
      await panel('Changes',{open:'a',tab:1,view:1})
      await panel('Gate',{open:'a',tab:2})
      await panel('Pull request',{open:'a',tab:1,view:0})
      await p.locator('summary').click()
      await p.locator('#app textarea').focus()
      append('New answer')
      await p.getByText('New answer').waitFor()
      assert.equal(await p.getByText('First answer').count(), 1)
      // News must not fold the steps again or take the focus from the message.
      assert.equal(await p.locator('.step').first().isVisible(), true)
      assert.equal(await p.evaluate(() => document.activeElement.tagName), 'TEXTAREA')
      await p.locator('#app textarea').fill('Keep this draft')
      await p.locator('.jobs').getByText('Review docs').click()
      await p.locator('#app textarea').waitFor({state:'hidden'})
      assert.equal(await p.locator('.card .stage').innerText(), 'MERGED')
      await p.getByRole('button',{name:'Follow up'}).click()
      await p.locator('#task textarea').fill('Continue this work')
      await p.locator('#cancel').click()
      await p.getByRole('button',{name:'Follow up'}).click()
      assert.equal(await p.locator('#task textarea').inputValue(),'Continue this work')
      await p.locator('#cancel').click()
      await p.getByRole('button',{name:'Archive chat'}).click()
      await p.locator('.jobs button').nth(1).waitFor({state:'detached'})
      await p.getByRole('button',{name:'Archive',exact:true}).click()
      await p.locator('.jobs').getByText('Review docs').click()
      await p.getByRole('button',{name:'Restore'}).click()
      await p.getByText('No jobs',{exact:true}).waitFor()
      await p.getByRole('button',{name:'Active',exact:true}).click()
      await p.locator('input[type=search]').fill('BUILD')
      assert.equal(await p.locator('.jobs button').count(), 1)
      await p.locator('.jobs button').click()
      assert.equal(await p.locator('#app textarea').inputValue(), 'Keep this draft')
      await p.route('**/api/do', route => route.fulfill({status:200, body:'Job ended'}), { times:1 })
      await p.getByRole('button', {name:'Send'}).click()
      await p.getByText(/Send failed/).waitFor()
      assert.equal(await p.locator('#app textarea').inputValue(), 'Keep this draft')
      await p.locator('input[type=search]').fill('')
      await p.locator('.jobs').getByText('Review docs').click()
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
      assert.deepEqual(sent, {verb:'tell', job:'a', text:'Keep this draft', image:''})
      const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEElEQVR4nGP8z8DwnxFIAAAQBgMAp3mSnAAAAABJRU5ErkJggg=='
      await p.locator('#attachment').setInputFiles({name:'image.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
      await p.locator('.attached canvas').waitFor()
      await p.getByRole('button',{name:'Send'}).click()
      await p.locator('.attached').waitFor({state:'detached'})
      assert.equal(sent.image,png)
      assert.equal(sent.text,'See attached image.')
      await p.getByRole('button',{name:'Stop'}).click()
      assert.match(trouble.pop(),/^Stop /)
      assert.equal(sent.verb,'tell')
      await p.getByRole('button',{name:'+ New'}).click()
      await p.locator('#task textarea').fill('Test a new job')
      await p.locator('#task [value=run]').click()
      await p.locator('#task').waitFor({state:'hidden'})
      assert.equal(sent.verb,'run')
      assert.equal(sent.repo,'/tmp/altar')
      assert.equal(sent.text,'Test a new job')
      await p.setViewportSize({width:390,height:844})
      await p.reload()
      await p.getByRole('button',{name:'+ New'}).click()
      assert(await p.locator('#task').evaluate(e => e.scrollWidth <= e.clientWidth))
      await p.locator('#cancel').click()
      await p.locator('.jobs').getByText('Review docs').click()
      await p.getByText('‹ All').click()
      await p.locator('input[type=search]').waitFor()
      for (const width of [320, 390, 899, 900, 1280]) {
        await p.setViewportSize({width,height:844})
        if (!await p.locator('main').isVisible()) await p.locator('.jobs button').first().click()
        await p.locator('.speech').first().waitFor()
        assert.equal(await p.locator('nav').isVisible(), width >= 900)
        assert(await p.evaluate(() => [document.body, ...document.querySelectorAll('nav, main, #thread')].every(e => e.scrollWidth <= e.clientWidth)), `overflow at ${width}`)
      }
      // An older round and more than one screenful of events.
      const file = path.join(dir,'altar/jobs/a/job.json')
      const a = JSON.parse(fs.readFileSync(file))
      fs.writeFileSync(file,JSON.stringify({...a,after:'b'}))
      fs.writeFileSync(path.join(dir,'altar/jobs/b/agent.jsonl'),
        Array.from({length:305},(_,i) => JSON.stringify(say('Earlier round '+i))).join('\n')+'\n')
      await p.reload()
      await p.getByRole('button',{name:'Load earlier messages'}).click()
      await p.getByText('Earlier round 0',{exact:true}).waitFor()
      assert.equal(await p.getByText('Earlier round 304',{exact:true}).count(),1)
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
