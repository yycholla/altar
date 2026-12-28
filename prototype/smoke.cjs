// Run after desk/build page with playwright-core on NODE_PATH.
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
    // The server refreshes agents.json during startup. Seed it after the first response.
    fs.writeFileSync(path.join(dir,'altar/agents.json'),JSON.stringify([{
      name:'fixture',title:'Local agent',note:'Fixture limits',
      models:[{id:'simple',title:'Simple',fast:false,efforts:[]},{id:'advanced',title:'Advanced',fast:true,efforts:['high']}]
    }]))
    const html = async path => (await fetch(url+path,{headers:login})).text()
    assert.equal(await html('/'),await html('/prototype.html'))
    assert.equal(await html('/index.html'),await html('/'))
    assert.equal(await html('/classic.html'),await html('/workspace.html'))
    assert.match(await policy('/'),/frame-src 'self'/)
    assert.match(await policy('/classic.html'),/frame-ancestors 'none'/)
    await p.goto(url+'/')

    try {
      await p.getByText('First answer').waitFor()
      // Each picture is painted: a blocked or missing one would leave its canvas empty.
      assert.deepEqual(await p.locator('#app desk-art').evaluateAll(all => all.filter(a => {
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
        if (label !== 'Classic editor') {
          await p.locator('#page .classic').waitFor()
          if (['Dashboard','Settings'].includes(label)) assert.equal(await p.locator('.heading .about').textContent(),'')
          await p.locator('#page').getByText('Loading…').waitFor({state:'hidden'})
          assert.equal(await p.locator('iframe').count(),0)
          assert.equal(await p.locator('#page .notice').count(),0,await p.locator('#page').innerText())
          await p.locator('#page .classic').click()
        }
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
      const originalAgent = await p.locator('#task [name=agent]').inputValue()
      await p.locator('#task [name=agent]').fill('fixture')
      await p.locator('#task [name=model]').focus()
      assert.equal(await p.locator('.agent-note').innerText(),'Fixture limits')
      const model = p.locator('#task [name=model]')
      await model.fill('simple')
      await model.blur()
      assert.equal(await p.locator('#task [name=effort]').isEditable(),false)
      assert.equal(await p.locator('#task [value=fast]').isDisabled(),true)
      await model.fill('advanced')
      await model.blur()
      assert.equal(await p.locator('#task [name=effort]').isEditable(),true)
      assert.equal(await p.locator('#effort option').getAttribute('value'),'high')
      await p.locator('#task [name=agent]').fill(originalAgent)
      await p.locator('#task [name=agent]').blur()
      await panel('Classic editor',{open:'',list:false})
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
      // Exercise native pages without sending a review or changing a real project.
      const orders = []
      let admin = true, rebase = 0, reads = 0, checking = false
      const mockLook = async route => {
        const request = route.request().postDataJSON()
        if (!request.gate && Object.hasOwn(request,'parts')) return route.continue()
        const response = await route.fetch({headers:{...route.request().headers(),'if-none-match':''}})
        const data = await response.json()
        if (request.gate === 'a' || request.gate === 'successor') {
          const a = data.jobs.find(s => s.job.id === 'a')
          Object.assign(a.job,{status:'committed',commit:'123abc',review_round:3,outcome:'pass',into:'main'})
          data.patch = 'diff --git a/test.txt b/test.txt\n--- a/test.txt\n+++ b/test.txt\n@@ -1 +1 @@\n-let café = 1\n+let café = 2\n'
          data.patch += 'diff --git a/deleted.txt b/deleted.txt\n--- a/deleted.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone\n'
          data.shades = [{key:'test.txt',old:['b4a8f1'],new:['b4a8f1']}]
          if (rebase === 1) data.said = 'Rebase failed in fixture'
          if (rebase === 2 && ++reads > 1) data.jobs.push({job:{...a.job,id:'successor',title:'Rebased draft',rebased:'a',after:'a',commit:'newsha'}})
          a.job.claims = [{function:'parse',status:'proved',detail:'Verified'}]
          data.test_shades = [{key:'broken case',old:[],new:['b4']}]
          data.report = JSON.stringify({ended:20,rules:[{name:'Compiler check',state:'pass'}],
            tests:[{name:'broken case',state:'fail',said:'Expected true',text:'test broken'}]})
        }
        if (checking && request.gate === 'a') {
          data.gating = true
          data.report = JSON.stringify({commit:'123abc',rules:[{name:'Build',state:'pass'},{name:'Lint',state:'run'}]})
        }
        data.can_publish = admin
        await route.fulfill({response,json:data})
      }
      const mockOrder = async route => {
        const order = route.request().postDataJSON()
        if (order.verb === 'dashboard') return route.fulfill({json:[{repo:'/tmp/docs',merged:1,attempts:1}]})
        if (order.verb === 'metrics') return route.fulfill({json:{attempts:1}})
        if (order.verb === 'runtimes') return route.fulfill({json:['b','other'].map((id,i) => ({
          id,title:id,report:{wall_ms:900,timings:[{name:'Build',ms:i ? 100 : 500}]}
        }))})
        if (order.verb === 'rebase') rebase++
        orders.push(order)
        await route.fulfill({status:200,body:''})
      }
      await p.route('**/api/look',mockLook)
      await p.route('**/api/do',mockOrder)
      const click = name => p.locator('#app').getByRole('button',{name,exact:true}).click()
      const confirm = () => p.locator('#edit [type=submit]').click()
      await click('Pull request')
      await click('Approve PR')
      await confirm()
      assert.deepEqual(orders.at(-1),{verb:'approve-pr',job:'a',round:3})
      await click('Files')
      await p.locator('.source.added mark').waitFor()
      assert.equal(await p.locator('.source.added mark').innerText(),'2')
      await click('Side by side')
      await p.locator('.source.split.change').waitFor()
      assert.equal(await p.locator('.source.split.change code').count(),2)
      assert.deepEqual(await p.locator('.source.split.change .syntax-number mark').allTextContents(),['1','2'])
      await click('Comment')
      await p.locator('#edit textarea').fill('Explain this')
      await confirm()
      assert.deepEqual(orders.at(-1),{verb:'comment',job:'a',round:3,key:'test.txt',line:1,text:'Explain this'})
      const deleted = p.locator('#page .datum').filter({hasText:'deleted.txt'})
      await deleted.getByText('+0 −1').waitFor()
      await deleted.getByRole('button',{name:'Open'}).click()
      await p.getByText('-gone',{exact:true}).waitFor()
      assert.deepEqual(await p.locator('.source.split.change code').allTextContents(),['-gone',''])
      assert.equal(await p.getByRole('button',{name:'Comment'}).count(),0)
      checking = true
      await click('Gate')
      await p.getByText('1 of 2 checks',{exact:true}).waitFor()
      const scene = p.locator('.banner desk-art')
      assert.equal(await scene.getAttribute('ritual'),'checking')
      assert.equal(await scene.getAttribute('done'),'1')
      assert.equal(await scene.getAttribute('total'),'2')
      const frame = () => scene.evaluate(el => el.canvas.toDataURL())
      const initial = await frame()
      await p.waitForFunction(old => document.querySelector('.banner desk-art').canvas.toDataURL() !== old,initial)
      await p.emulateMedia({reducedMotion:'reduce'})
      checking = false
      await p.locator('.banner desk-art[ritual=passed]').waitFor()
      await p.waitForFunction(() => !document.querySelector('.banner desk-art').moving)
      const still = await frame()
      await p.waitForTimeout(350)
      assert.ok(still === await frame(),'Reduced motion should keep the final frame still')
      await p.emulateMedia({reducedMotion:'no-preference'})
      await p.getByText('Compiler check',{exact:true}).waitFor()
      await click('Show failures and approvals')
      await p.locator('#page .syntax-keyword').waitFor()
      assert.equal(await p.getByText('Compiler check',{exact:true}).count(),0)
      await click('Show proved claims')
      await p.getByText('Verified',{exact:true}).waitFor()
      await click('Rerun failed test')
      await confirm()
      assert.equal(orders.at(-1).verb,'retest')
      await click('Rebase')
      await confirm()
      await p.getByText('Rebase failed in fixture').waitFor()
      await click('Rebase')
      await confirm()
      await p.getByText('Waiting for the new revision…').waitFor()
      await p.getByText('newsha',{exact:true}).waitFor()
      await click('‹ Chats')
      admin = false
      await click('Gate')
      await click('Overview')
      await p.getByText('123abc',{exact:true}).waitFor()
      assert.equal(await p.getByRole('button',{name:'Approve PR'}).count(),0)
      await click('‹ Chats')
      admin = true
      await click('Settings')
      await p.locator('#page .datum').filter({hasText:'Minutes'}).getByText('Edit',{exact:true}).first().click()
      await p.locator('#edit textarea').fill('45')
      await confirm()
      assert.deepEqual(orders.at(-1),{verb:'set',key:'minutes',repo:'',text:'45'})
      await click('‹ Chats')
      await p.locator('.jobs').getByText('Review docs').click()
      await click('Pull request')
      await click('Build release')
      await p.locator('#edit textarea').fill('v1.2')
      await confirm()
      assert.deepEqual(orders.at(-1),{verb:'release',job:'b',text:'v1.2'})
      await click('‹ Chats')
      await click('Dashboard')
      await click('Inspect')
      await click('Gate runtimes')
      await p.locator('#page summary').first().click()
      assert.deepEqual(await p.locator('#page details').first().locator('meter').evaluateAll(ms => ms.map(m => m.value)),[500,100])
      await click('Investigate')
      assert.match(await p.locator('#task textarea').inputValue(),/400 ms slower/)
      await p.locator('#cancel').click()
      await p.unroute('**/api/do',mockOrder)
      await p.unroute('**/api/look',mockLook)
      await p.locator('.jobs button').first().click()
      await p.locator('.speech').first().waitFor()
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
      await p.locator('#criterion').click()
      await p.getByLabel('Required behavior').fill('Check types')
      await p.getByLabel('Review method').selectOption('Test')
      await p.getByLabel('Test command').fill('blood check')
      await p.locator('#task-photo input').setInputFiles({name:'image.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')})
      await p.locator('#task-photo canvas').waitFor()
      await p.locator('#advanced').click()
      await p.waitForFunction(() => !!document.querySelector('iframe')?.keepDesk?.())
      const held = await p.evaluate(() => JSON.parse(document.querySelector('iframe').keepDesk()))
      assert.equal(held.image,png)
      assert.equal(held.criteria[0].run,'blood check')
      await p.locator('#return').click()
      await p.getByRole('button',{name:'+ New'}).click()
      await p.locator('#task-photo canvas').waitFor()
      assert.equal(await p.getByLabel('Test command').inputValue(),'blood check')
      await p.locator('#task [value=run]').click()
      await p.locator('#task').waitFor({state:'hidden'})
      assert.equal(sent.verb,'run')
      assert.equal(sent.image,png)
      assert.equal(sent.repo,'/tmp/altar')
      assert.equal(sent.text,'Test a new job')
      assert.deepEqual(JSON.parse(sent.spec).checks,[{name:'Check types',run:'blood check'}])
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
      assert.equal(await p.locator('.jobs button').count(),1)
      await p.getByLabel('Chat revision').selectOption('b')
      await p.getByRole('heading',{name:'Review docs'}).waitFor()
      await p.getByLabel('Chat revision').selectOption('a')
      await p.locator('#app textarea').waitFor()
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
