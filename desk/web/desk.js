// Hosts the desk of `page.blood` in a browser: the host scripts of ui.web run it, and this file
// adds what they lack, which is pictures, a finger, a message field and the server.
import { painter } from './art.js'
import { touchScroll } from './touch.js'
import { BUILD } from './build.js'
import { reloader } from './reload.js'

const frameEl = document.getElementById('frame')
const notice = document.getElementById('notice')
const decoder = new TextDecoder()
const encoder = new TextEncoder()
const finger = matchMedia('(pointer:coarse)').matches

// The host starts by itself if it finds a surface, so it is loaded before there is one.
const { start } = await import('./host.js')
await Promise.all([document.fonts.load('14px Kinky'), document.fonts.load('14px Cond')])

frameEl.innerHTML = `<div id="surface" role="group" aria-label="Altar" data-capture-scroll="true">
  <canvas id="back"></canvas><canvas id="labels"></canvas><div id="access"></div></div>`
const surface = document.getElementById('surface')
const field = document.createElement('textarea')
field.id = 'message'
field.rows = 1
field.hidden = true
field.enterKeyHint = finger ? 'enter' : 'send'
field.setAttribute('aria-label', 'Message')

let ui, send, paintArt, broken = false

// ---- The module's own memory

let room = 0, roomSize = 0
/// Calls an export that hands out bytes, with more room if it needs it.
function bytes(name, ...args) {
  const e = ui.exports
  for (;;) {
    const n = roomSize ? e[name](ui.handle, ...args, room, roomSize) >>> 0 : 65536
    if (n <= roomSize) return new Uint8Array(e.memory.buffer, room, n).slice()
    if (room) e.blood_free(room, roomSize)
    roomSize = n + 4096
    room = e.blood_alloc(roomSize, 16) >>> 0
    if (!room) throw Error('out of memory')
  }
}
const text = name => decoder.decode(bytes(name))

/// Calls an export that takes a string.
function give(name, string, ...args) {
  const e = ui.exports
  const data = encoder.encode(string)
  const at = e.blood_alloc(data.length || 1, 16) >>> 0
  if (!at) throw Error('out of memory')
  new Uint8Array(e.memory.buffer, at, data.length).set(data)
  try { return e[name](ui.handle, ...args, at, data.length) } finally { e.blood_free(at, data.length || 1) }
}

function pictures() {
  const all = []
  for (let id = 1; ; id++) {
    const size = ui.exports.desk_art_size(ui.handle, id) >>> 0
    if (!size) return all
    all.push({ w: size >>> 16, h: size & 0xffff, data: new Uint8ClampedArray(bytes('desk_art', id).buffer) })
  }
}

// ---- The message field

let chat = null, composing = false, fieldWidth = 0, paste = null

/// How high the field wants to be for all its lines to show.
function wanted() {
  const was = field.style.height
  field.style.height = '0px'
  const h = field.scrollHeight
  field.style.height = was
  return h
}
function typed() {
  give('desk_type', field.value, wanted())
  send()
}
field.addEventListener('paste', event => {
  const file = Array.from(event.clipboardData?.files ?? []).find(f => f.type === 'image/png')
  if (!file) return
  event.preventDefault()
  paste?.abort()
  if (file.size > 4194304) { give('desk_paste', ''); send(); return }
  const reader = paste = new FileReader()
  reader.onload = () => {
    if (paste !== reader || field.hidden) return
    give('desk_paste', reader.result.split(',')[1])
    send()
  }
  reader.onerror = () => tell('Could not read the pasted image.')
  reader.onloadend = () => { if (paste === reader) paste = null }
  reader.readAsDataURL(file)
})
field.addEventListener('input', typed)
field.addEventListener('compositionstart', () => { composing = true })
field.addEventListener('compositionend', () => { composing = false })
field.addEventListener('keydown', e => {
  e.stopPropagation()
  if (e.key === 'Escape' && !e.isComposing) {
    if (ui.exports.desk_cancel(ui.handle)) { e.preventDefault(); field.blur(); send() }
    return
  }
  // On a phone Enter starts a line, because there is no other key for it.
  if (e.key !== 'Enter' || e.shiftKey || e.isComposing || finger) return
  e.preventDefault()
  if (paste) return
  ui.exports.desk_send(ui.handle)
  send()
})
// The desk must not take the press for its own and move the focus.
for (const type of ['pointerdown', 'pointermove', 'pointerup']) field.addEventListener(type, e => e.stopPropagation())
// A field that shows all its lines leaves the wheel to the page behind it.
field.addEventListener('wheel', e => { if (field.scrollHeight > field.clientHeight + 1) e.stopPropagation() })

/// Puts the field where the desk left room for it, with the text that the desk has.
function placeField(surfaces) {
  const slot = surfaces.find(s => s.slotId === 1 && s.visible)
  if (!slot) { paste?.abort(); if (!field.hidden) { field.blur(); field.hidden = true } return }
  const [x, y, w, h] = slot.rect
  field.style.transform = `translate(${x}px,${y}px)`
  field.style.width = `${w}px`
  field.style.height = `${h}px`
  // A field among the lines of a diff scrolls with them, and must not cover what is above them.
  const [cx, cy, cw, ch] = slot.clip, cut = n => `${Math.max(0, n)}px`
  field.style.clipPath = cw > 0 && ch > 0 ? `inset(${cut(cy - y)} ${cut(x + w - cx - cw)} ${cut(y + h - cy - ch)} ${cut(cx - x)})` : ''
  const shown = field.hidden
  field.hidden = false
  const now = JSON.parse(text('desk_typed'))
  field.placeholder = now.hint
  const moved = now.chat !== chat
  if (moved) paste?.abort()
  chat = now.chat
  const other = !composing && field.value !== now.text
  if (other) field.value = now.text
  // Another text wants another height, and so does another width.
  if (other || shown || moved || w !== fieldWidth) queueMicrotask(typed)
  fieldWidth = w
  // On a phone the focus would bring up the keyboard unasked.
  if ((moved || shown) && !finger) field.focus({ preventScroll: true })
}

// The host names a settings field after its placeholder, but shows none.
new MutationObserver(() => {
  for (const input of surface.querySelectorAll(':is(#access, #access-overlay) input')) input.placeholder = input.getAttribute('aria-label') ?? ''
}).observe(surface, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label'] })

// ---- The server

let timer = 0, looking = false, again = false, tag = '', failures = 0

const ask = (path, body, headers = {}) => fetch(path, { method: 'POST', body, cache: 'no-store', headers: { 'X-Altar': '1', ...headers }, signal: AbortSignal.timeout(30000) })

function tell(message) {
  notice.hidden = !message
  notice.textContent = message
}

async function look() {
  clearTimeout(timer)
  if (looking) { again = true; return }
  if (document.hidden || broken) return
  looking = true
  again = false
  try {
    const want = text('desk_want')
    const r = await ask('/api/look', want, tag && tag.want === want ? { 'If-None-Match': tag.tag } : {})
    const stale = newer.seen(r.headers.get('X-Build'))
    if (stale && !r.ok && r.status !== 304) return
    if (r.status !== 200 && r.status !== 304) throw Error(r.status === 403 ? 'You may not use this desk.' : `The server says ${r.status}.`)
    ui.exports.desk_time(ui.handle, BigInt(r.headers.get('X-Now') || 0))
    if (r.status === 200) {
      const seen = JSON.parse(await r.text())
      seen.now = Number(r.headers.get('X-Now'))
      tag = { want, tag: r.headers.get('ETag') }
      // The server of another build may know things that this page does not.
      if (!give('desk_look', JSON.stringify(seen)) && !stale) throw Error('The server answers in riddles.')
      send()
      // What the desk has now may make it want more, such as the log of a chat.
      again ||= text('desk_want') !== want
    }
    failures = 0
    tell('')
  } catch (err) {
    failures++
    if (failures > 1) tell(err.name === 'TypeError' || err.name === 'TimeoutError' ? 'No connection. Trying again.' : err.message)
  } finally {
    looking = false
    timer = setTimeout(look, again ? 0 : Math.min(8000, 700 * 2 ** failures))
  }
}

/// Sends the desk's order, if it has one.
async function carry() {
  const order = text('desk_order')
  if (!order) return
  paste?.abort()
  let note
  try {
    const r = await ask('/api/do', order)
    note = await r.text()
    if (!r.ok) note ||= `The server says ${r.status}.`
  } catch {
    note = 'There was no answer, so it may or may not have happened.'
  }
  give('desk_answer', note)
  send()
  look()
}

const newer = reloader(BUILD, {
  // Nothing in the middle of an order or of a letter.
  keep: () => paste || composing || broken ? '' : text('desk_keep'),
  restore: kept => give('desk_restore', kept),
  field,
})

// ---- The frame

let opened = null, listed = ''
function paint(ctx, frame, width, height, scale) {
  paintArt(ctx, frame, width, height, scale)
  // Not before the host is done with the frame: a call into the module can move its memory.
  const { surfaces } = frame
  queueMicrotask(() => {
    if (broken) return
    let changed = false
    for (;;) {
      const photo = bytes('desk_photo')
      if (!photo.length) break
      paintArt.photo(photo)
      changed = true
    }
    if (changed) return send()
    const was = field.hidden
    placeField(surfaces)
    carry()
    // The field also goes away for a list. A list, a folder or the gate needs what is on the disk.
    const { menu, repo, gate } = JSON.parse(text('desk_want')), list = `${menu} ${repo} ${gate}`
    if (chat !== opened || field.hidden !== was || list !== listed) { opened = chat; listed = list; look() }
  })
}

/// Keeps the desk above the keyboard, which iOS lays over the page.
function fit() {
  const v = window.visualViewport
  if (!v) return
  frameEl.style.height = `${v.height}px`
  frameEl.style.transform = `translateY(${v.offsetTop}px)`
  frameEl.classList.toggle('typing', innerHeight - v.height > 120 || (finger && document.activeElement === field && v.height < screen.height * 0.7))
}
window.visualViewport?.addEventListener('resize', fit)
window.visualViewport?.addEventListener('scroll', fit)
fit()

touchScroll(surface)
document.addEventListener('visibilitychange', () => { if (!document.hidden) look() })
window.addEventListener('online', look)

try {
  await start({
    captureScroll: true,
    ready: (u, s) => {
      ui = u
      send = s
      paintArt = painter(pictures())
      surface.append(field)
      // A same-origin Blood Web workspace opens a view, never a pending action.
      const pane = location.pathname === '/workspace.html' && window.frameElement
      if (pane?.deskState) {
        if (!newer.restore() && !give('desk_restore', pane.deskState)) throw Error('Could not restore workspace')
        pane.keepDesk = () => paste || composing || broken ? '' : text('desk_keep')
      } else newer.restore()
    },
    paint,
  })
  look()
} catch (err) {
  broken = true
  newer.rescue()
  tell(`The desk did not start: ${err.message}`)
}

surface.addEventListener('contextmenu', e => {
  if (!ui || broken) return
  const box = surface.getBoundingClientRect()
  if (ui.exports.desk_context(ui.handle, e.clientX - box.left, e.clientY - box.top)) {
    e.preventDefault()
    send()
  }
})
