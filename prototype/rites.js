// The ritual that goes on behind the page. art/rites.blood draws the solids, a part at a time; this
// file lays the parts over each other, moves them, and adds what is alive: fire, smoke and blood.
//
// <desk-art name ritual job done total pulse> is one picture. Everything on it follows from the
// clock and from when its job came into its state, so a poll that changes nothing moves nothing.
// Pictures that nobody can see are not painted, and with reduced motion each shows how it ends.
const rites = await (async () => {
  const bytes = data => Uint8Array.from(atob(data), c => c.charCodeAt(0))
  // The server allows images only from files that it lists, so the pictures are painted.
  const pictures = Object.fromEntries(await Promise.all(Object.entries({/*art*/}).map(async ([name, data]) =>
    [name, await createImageBitmap(new Blob([bytes(data)]))])))
  const { instance: { exports: stage } } = await WebAssembly.instantiate(bytes('/*rites*/'))
  // In the order of `SCENES` in art/rites.blood, and its numbers for the parts of a scene.
  const SCENES = ['procession', 'vigil', 'altar', 'relics', 'gate', 'scripture', 'offering', 'shrine', 'plea', 'gateway',
    'moonrise', 'broken', 'snuffed', 'slab', 'tapers', 'seal', 'skull']
  const BASE = 0, MOON = 1, DOORS = 2, DAGGER = 3, STAR = 4, RING = 5, FOLK = 10
  // The poses of a person.
  const STILL = 0, LEFT = 1, RIGHT = 2, RAISED = 3, NOD = 4, BOW = 6

  const PALE = '#f9f4ea', WAX = '#dcc79b', ASH = '#96938d', ROSE = '#ff6b7f', BLOOD = '#f52e49', FRESH = '#d81a38', VEIN = '#7d1326', NIGHT = '#080707'
  const TICK = 90
  /// How many milliseconds of a tick may go into drawing parts that were not needed before.
  const BUDGET = 9

  const clamp = (n, a = 0, b = 1) => Math.min(b, Math.max(a, n))
  const ease = n => { n = clamp(n); return n * n * (3 - 2 * n) }
  const chance = (a, b = 0) => { const n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return n - Math.floor(n) }
  /// A slow, uneven wave from 0 to 1.
  const drift = (t, seed) => { const i = Math.floor(t), f = ease(t - i); return chance(i, seed) * (1 - f) + chance(i + 1, seed) * f }
  const part = n => n - Math.floor(n)

  // ---- Parts and marks ----

  const sizes = SCENES.map((_, i) => { const n = stage.rite_size(i) >>> 0; return [n >>> 16, n & 65535] })
  const marks = SCENES.map((_, scene) => {
    const all = kind => {
      const out = []
      for (let i = 0; ; i++) {
        const n = stage.rite_mark(scene, kind, i) >>> 0
        if (!n) return out
        // The size of a point there, where 20 is the size in the solids.
        out.push({ x: n >>> 18 & 8191, y: n >>> 6 & 4095, z: (n & 63) / 20 })
      }
    }
    const [wicks, heads, feet, [goal], [eye], [tip], [moon]] = [0, 1, 2, 3, 4, 5, 6].map(all)
    return { wicks, heads, feet, goal, eye, tip, moon }
  })
  const sprites = new Map()
  let rings = [], spent = 0

  /// A part, cut to its content, or undefined if this tick has no time left to draw it.
  function sprite(scene, which, state, done, total) {
    const key = [scene, which, state, done, total].join()
    const known = sprites.get(key)
    if (known !== undefined) return known
    if (spent > BUDGET) return
    const began = performance.now()
    const [w, h] = sizes[scene], room = w * h * 4
    const at = stage.blood_alloc(room, 16) >>> 0
    if (stage.rite(scene, which, state, done, total, at, room) >>> 0 !== room) throw Error(`rites: no part ${key}`)
    const data = new Uint32Array(stage.memory.buffer, at, w * h)
    let left = w, right = -1, top = h, bottom = -1
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
      if (!data[i]) continue
      if (x < left) left = x
      if (x > right) right = x
      if (y < top) top = y
      bottom = y
    }
    let out = null
    if (right >= 0) {
      const canvas = document.createElement('canvas')
      canvas.width = right - left + 1
      canvas.height = bottom - top + 1
      canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(stage.memory.buffer.slice(at, at + room)), w, h), -left, -top)
      out = { canvas, x: left, y: top }
    }
    stage.blood_free(at, room)
    sprites.set(key, out)
    // A long gate has many rings, and each is shown once.
    if (total) { rings.push(key); if (rings.length > 24) sprites.delete(rings.shift()) }
    spent += performance.now() - began
    return out
  }

  /// Fog that repeats after its width, so that it can drift for ever.
  const fogs = [3, 8].map(seed => {
    const canvas = document.createElement('canvas')
    canvas.width = 640
    canvas.height = 56
    const g = canvas.getContext('2d')
    g.fillStyle = ASH
    const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5]
    const wave = (x, y, n, s) => {
      const u = x / 640 * n, i = Math.floor(u), f = ease(u - i), j = Math.floor(y), k = ease(y - j)
      const at = (a, b) => chance((a % n) + b * 57, s)
      return (at(i, j) * (1 - f) + at(i + 1, j) * f) * (1 - k) + (at(i, j + 1) * (1 - f) + at(i + 1, j + 1) * f) * k
    }
    for (let y = 0; y < 56; y += 2) for (let x = 0; x < 640; x += 2) {
      const thick = (wave(x, y / 17, 9, seed) * .65 + wave(x, y / 7, 24, seed + 1) * .35 - .42) * 1.5 * Math.sin(Math.PI * y / 56)
      if (thick * 16 > bayer[y / 2 % 4 * 4 + x / 2 % 4]) g.fillRect(x, y, 2, 2)
    }
    return canvas
  })

  const veil = document.createElement('canvas')
  veil.height = 66

  // ---- What a picture can show ----

  /// The time of a picture that must not move, and the age of a state that is long over.
  const POSED = 7.3, OVER = 1e6
  let heat = 0, offered = -OVER

  class Brush {
    constructor(art, now, still) {
      Object.assign(this, { art, g: art.canvas.getContext('2d'), now, still })
      this.w = art.canvas.width
      this.h = art.canvas.height
      this.t = still ? POSED : now / 1000
      this.scene = art.play.scene
      const { ritual, was, since } = art.state
      this.ritual = ritual
      this.was = was
      this.age = still ? OVER : (now - since) / 1000
      this.owed = false
    }
    to(name) { this.scene = SCENES.indexOf(name) }
    get marks() { return marks[this.scene] }
    /// One part of the scene. Until there is time to draw it, the last one of its kind stands in.
    put(which, state = 0, dx = 0, dy = 0, from = this.scene, done = 0, total = 0) {
      const last = this.art.last, slot = from * 64 + which
      let s = sprite(from, which, state, done, total)
      if (s === undefined) { this.owed = true; s = last.get(slot) }
      else last.set(slot, s)
      if (s) this.g.drawImage(s.canvas, s.x + Math.round(dx), s.y + Math.round(dy))
    }
    dot(x, y, w, h, color, alpha = 1) {
      this.g.globalAlpha = alpha
      this.g.fillStyle = color
      this.g.fillRect(Math.round(x), Math.round(y), w, h)
      this.g.globalAlpha = 1
    }
    /// Fire on a wick: a body that leans and licks, a pale heart, and a sparse glow around it.
    flame(x, y, z, seed, power) {
      if (power <= .05) return
      const t = this.t * 5 + seed * 9.7
      const tall = (7.5 + 4 * drift(t, seed)) * z * power, wide = Math.max(1.5, 2.1 * z * Math.min(1.5, .55 + power * .45))
      const lean = (drift(t * .45, seed + 5) - .5) * 5 * z
      for (let r = Math.round(6 * z * power), j = -r; j <= r; j += 2) for (let i = -r; i <= r; i += 2) {
        const d = Math.hypot(i, j) / r
        if (d < 1 && chance(i * 3 + j, seed) > .45 + d * .5) this.dot(x + i, y - tall * .45 + j, 1, 1, FRESH, .55)
      }
      for (let j = 0; j < tall; j++) {
        const u = j / tall, half = wide * Math.sqrt(Math.max(0, 1 - u)) * (u < .22 ? .55 + u * 2 : 1)
        const cx = x + lean * u * u, w = Math.max(1, Math.round(half * 2))
        this.dot(cx - w / 2, y - j, w, 1, u > .72 ? ROSE : u < .12 ? BLOOD : WAX)
        if (w > 2 && u < .62) this.dot(cx - w / 2 + 1, y - j, w - 2, 1, PALE)
      }
    }
    /// Smoke that rises, spreads and thins.
    smoke(x, y, z, seed, strength, high = 44) {
      if (strength <= .02) return
      for (let i = 0; i < 14; i++) {
        const u = part(this.t / 4.6 + i / 14 + seed * .37), size = 2 + Math.round(u * 5 * z)
        const wave = Math.sin(u * 5.5 + seed + this.t * .5) * u * 9 + (drift(this.t * .4 + i, seed) - .5) * 7 * u
        this.puff(x + wave * z - size / 2, y - u * high * z, size, (1 - u) * strength, i)
      }
    }
    /// A ball of smoke in the same dots as the solids: every other one, and fewer as it thins.
    puff(x, y, size, thick, seed) {
      x = Math.round(x)
      y = Math.round(y)
      this.g.globalAlpha = Math.min(.8, .3 + thick * .6)
      this.g.fillStyle = ASH
      for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
        if (x + i + y + j & 1 || Math.hypot(i - size / 2 + .5, j - size / 2 + .5) > size / 2 || chance(i + seed * 9, j) > .35 + thick) continue
        this.g.fillRect(x + i, y + j, 1, 1)
      }
      this.g.globalAlpha = 1
    }
    /// How a candle burns in the state of the job: 0 is out, and 1 is quiet.
    burning(i) {
      const { ritual, age } = this, seed = chance(i, 7)
      if (ritual === 'failed') return clamp((.3 + 1.3 * seed - age) / .25)
      let power = ritual === 'approval' ? .8 : ritual === 'working' ? 1.1 : 1
      const flare = ritual === 'passed' ? 1.1 : ritual === 'merged' ? .9 : -1
      if (flare > 0 && age > flare) power = 1.2 + 1.5 * Math.exp(-(age - flare) * 1.1)
      return power + (this.still ? 0 : heat * .9)
    }
    candles(on = i => this.burning(i)) {
      this.marks.wicks.forEach(({ x, y, z }, i) => {
        const power = on(i)
        this.flame(x, y, z, i + 1, power)
        // A wick that just went out smokes much, and then for a long time a little.
        if (this.ritual === 'failed' && power < .2) this.smoke(x, y - 1, z, i + 1, .3 + .7 * clamp((8 - this.age) / 5), 62)
      })
    }
    /// Pictures of smoke over the ground, against each other.
    mist(y, alpha = .2) {
      const g = veil.getContext('2d')
      veil.width = this.w
      fogs.forEach((fog, i) => {
        for (let x = -part(this.t * (i ? -.006 : .009)) * 640; x < this.w; x += 640) g.drawImage(fog, Math.round(x), i * 9)
      })
      // It thins out to the sides, as the ground does.
      const side = g.createLinearGradient(0, 0, this.w, 0)
      side.addColorStop(.04, '#0000')
      side.addColorStop(.28, '#000')
      side.addColorStop(.72, '#000')
      side.addColorStop(.96, '#0000')
      g.globalCompositeOperation = 'destination-in'
      g.fillStyle = side
      g.fillRect(0, 0, this.w, 66)
      this.g.globalAlpha = alpha
      this.g.drawImage(veil, 0, y)
      this.g.globalAlpha = 1
    }
    moon(gone = 0) { this.put(MOON, Math.round(gone * 12), this.still ? 0 : 5 * Math.sin(this.t / 11), this.still ? 0 : 2 * Math.sin(this.t / 7)) }
    /// What the people do, each in their own time.
    people() {
      const { ritual, age, t } = this, all = this.marks.heads
      all.forEach((_, i) => {
        const own = chance(i, 3), late = i * .06 + own * .35
        let pose = STILL
        if (ritual === 'working') {
          // They sway as they chant, and now and then all of them raise their hands.
          const beat = part(t / (2.3 + own) + own)
          pose = part(t / 13) > .86 ? RAISED : beat < .3 ? LEFT : beat > .5 && beat < .8 ? RIGHT : STILL
        } else if (ritual === 'passed') pose = age < .9 + late ? STILL : Math.min(BOW, NOD + Math.floor((age - .9 - late) / .16))
        else if (ritual === 'merged') pose = age < .75 + late * .5 ? NOD : i % 3 === 2 && age > 2.4 + late ? BOW : RAISED
        else if (ritual === 'approval') pose = own > .4 ? NOD : STILL
        else if (ritual === 'failed') pose = age > 1 + late && own > .35 ? NOD : STILL
        else { const rest = part(t / (9 + 6 * own) + own); pose = rest > .93 ? LEFT : rest > .86 ? RIGHT : STILL }
        this.put(FOLK + i, this.still && ritual === 'working' ? STILL + i % 3 : pose)
      })
      if (ritual === 'working') all.forEach(({ x, y, z }, i) => this.word(x, y - 7 * z, z, i))
    }
    /// A sign of the chant that leaves someone's hood.
    word(x, y, z, i, every = 3.4) {
      const n = this.t / every + chance(i, 11), u = part(n), sign = SIGNS[Math.floor(chance(Math.floor(n), i) * SIGNS.length)]
      if (u > .8) return
      const px = z > 1.05 ? 2 : 1, alpha = Math.round(Math.sin(Math.PI * u / .8) * 5) / 5
      sign.forEach((row, j) => { for (let k = 0; k < 5; k++) if (row >> 4 - k & 1) this.dot(x + (k - 2 + Math.sin(u * 6 + i) * 3) * px, y - (px * 4 + u * 26 * z) + j * px, px, px, i % 3 ? BLOOD : ROSE, alpha) })
    }
    /// Blood that runs over the ground from everyone's feet to where it is wanted.
    streams() {
      const { goal, feet } = this.marks, { ritual, age, t } = this
      if (!goal) return
      const flows = ritual === 'working' || ritual === 'checking'
      // It takes a while to arrive, and drains after the last of it.
      const head = flows ? (this.was === 'working' || this.was === 'checking' ? 1 : ease(age / 4)) : 1
      const tail = flows ? 0 : this.was === 'working' || this.was === 'checking' ? ease(age / 2.2) : 1
      if (tail >= 1) return
      feet.forEach(({ x, y }, i) => {
        const long = Math.abs(goal.x - x), way = goal.x > x ? 1 : -1, seed = chance(i, 21) * 9
        for (let d = Math.floor(long * tail); d < long * head; d += 2) {
          const u = d / long
          const line = y + (goal.y - y) * ease(u) + Math.sin(d / 17 + seed) * 2.6 * (1 - u) + Math.sin(d / 6 + seed) * .8
          const pulse = part(d / 38 - t * .9 + seed)
          this.dot(x + way * d, line, 2, u > .6 ? 3 : 2, pulse < .22 ? BLOOD : pulse < .4 ? FRESH : VEIN)
        }
      })
      this.dot(goal.x - 9 * head, goal.y, Math.round(18 * head * (1 - tail)), 2, FRESH)
    }
    /// A drop that grows at `y`, falls to `end` and bursts there.
    drop(x, y, end, every, seed, size = 1) {
      const u = part(this.t / every + seed)
      const px = Math.max(1, Math.round(size))
      if (u < .6) return this.bead(x, y, px, 1 + Math.round(u * 4) * px)
      const fall = (u - .6) / .22
      if (fall < 1) return this.bead(x, y + (end - y) * fall * fall, px, 4 * px)
      const s = (u - .82) / .18
      for (const way of [-1, 0, 1]) this.dot(x + way * s * 7 * px, end - Math.sin(s * Math.PI) * (way ? 4 : 6) * px, px, px, BLOOD, 1 - s * .7)
    }
    bead(x, y, w, h) {
      this.dot(x - w, y - 1, w * 2 + 1, h + 2, NIGHT)
      this.dot(x - w + 1, y, Math.max(1, w * 2 - 1), h, BLOOD)
      this.dot(x - w + 1, y + h - 1, 1, 1, PALE)
    }
    /// The seal in the air at x, y. It turns, counts the checks, burns out, or breaks.
    seal(x, y, { ring = true, alpha = 1 } = {}) {
      const { g, ritual, age, t } = this, from = SCENES.indexOf('seal')
      const { done, total, lit } = this.art.state
      const turn = Math.floor(part(t / 4.2) * 12), dx = x - 120, dy = y - 120
      if (ritual === 'failed') {
        // It breaks into its seven sides, which stay where they fell.
        const gone = ease((age - .5) / 1.6)
        for (let i = 0; i < 7; i++) {
          const a = (i + .5) / 7 * Math.PI * 2 - Math.PI / 2, far = gone * (12 + 24 * chance(i, 2))
          g.save()
          g.globalAlpha = alpha * (1 - .35 * gone)
          g.translate(Math.round(x + Math.cos(a) * far), Math.round(y + Math.sin(a) * far * .6 + gone * 12 * chance(i, 4)))
          g.rotate((chance(i, 9) - .5) * .5 * gone)
          g.beginPath()
          g.moveTo(0, 0)
          for (const n of [-1, -.4, .3, 1]) g.lineTo(Math.cos(a + n * Math.PI / 7) * (150 - 9 * chance(i, n)), Math.sin(a + n * Math.PI / 7) * 150)
          g.clip()
          this.put(STAR, 0, -120, -120, from)
          this.put(RING, 0, -120, -120, from)
          g.restore()
        }
        g.globalAlpha = 1
        return
      }
      g.globalAlpha = alpha * (ritual === 'checking' && total ? .5 : 1)
      this.put(STAR, turn, dx, dy, from)
      g.globalAlpha = alpha
      if (!ring) return
      if (ritual === 'passed') { this.put(RING, 0, dx, dy, from, total || 12, total || 12); g.globalAlpha = 1; return }
      if (ritual !== 'checking' || !total) { this.put(RING, turn, dx, dy, from); g.globalAlpha = 1; return }
      this.put(RING, 0, dx, dy, from, done, total)
      g.globalAlpha = 1
      // The checks that just came in throw sparks.
      const since = (this.now - lit.at) / 1000
      if (!this.still && since < 1.3) for (let i = lit.from; i < done; i++) for (let k = 0; k < 9; k++) {
        const a = (i + chance(k, i)) / total * Math.PI * 2 - Math.PI / 2, far = 106 + since * (14 + 34 * chance(k, i + 40))
        this.dot(x + Math.cos(a) * far, y + Math.sin(a) * far + since * since * 14, 2, 2, k % 3 ? ROSE : PALE, clamp(1.3 - since))
      }
    }
    /// Sparks that rise from a place `wide` points across.
    embers(x, y, wide, high, n, alpha = 1) {
      for (let i = 0; i < n; i++) {
        const u = part(this.t / (2.6 + 2 * chance(i, 31)) + chance(i, 32))
        this.dot(x + (chance(i, 33) - .5) * wide + Math.sin(u * 7 + i) * 6 * u, y - u * high, u < .5 ? 2 : 1, u < .5 ? 2 : 1, i % 4 ? BLOOD : WAX, alpha * Math.round((1 - u) * 4) / 4)
      }
    }
  }
  // Five rows of five points each.
  const SIGNS = [[4, 14, 21, 4, 4], [17, 10, 4, 10, 17], [31, 4, 14, 4, 4], [4, 10, 17, 31, 4], [21, 14, 4, 4, 10], [14, 17, 14, 4, 14], [16, 24, 20, 18, 31]]

  // ---- The scenes ----

  /// Everything around the altar. The dagger waits over it, or has come down.
  function altar(b) {
    const { ritual, age, t } = b, { tip, moon, heads } = b.marks
    const z = tip ? tip.z : 1, struck = ritual === 'merged' ? age - .75 : -1
    if (moon && heads.length && ritual === 'working') b.seal(moon.x, moon.y + 6, { alpha: .75 })
    if (moon) b.moon(ritual === 'merged' ? ease((age - 1.4) / 5) : 0)
    b.put(BASE)
    b.streams()
    if (tip) {
      let lift = 0
      if (ritual === 'approval') lift = -ease(age / 1.4) * (17 + (b.still ? 0 : 2.4 * Math.sin(t * 1.25))) * z
      if (ritual === 'merged') lift = struck < 0 ? -(17 + 9 * ease(age / .7)) * z : Math.min(11, -26 + struck * 260) * z
      b.g.save()
      b.g.beginPath()
      b.g.rect(0, 0, b.w, tip.y + 1)
      b.g.clip()
      b.put(DAGGER, 0, 0, lift)
      b.g.restore()
      if (ritual === 'approval' && age > 1) {
        b.drop(tip.x, tip.y + lift + 1, tip.y - 1, 2.9, 0, z)
        b.drop(tip.x + 3 * z, tip.y + 46 * z, tip.y + 72 * z, 3.7, .4, z)
        b.drop(tip.x - 19 * z, tip.y + 28 * z, tip.y + 74 * z, 4.6, .1, z)
      }
      if (struck > 0 && struck < 1.6) for (let i = 0; i < 34; i++) {
        const a = -Math.PI * (.08 + .84 * chance(i, 51)), v = (34 + 70 * chance(i, 52)) * z
        b.dot(tip.x + Math.cos(a) * v * struck, tip.y + Math.sin(a) * v * struck + 95 * z * struck * struck, i % 3 ? 2 : 3, i % 3 ? 2 : 3, i % 4 ? BLOOD : ROSE, clamp(2.2 - struck * 1.4))
      }
      // The offering runs down the altar and stays there.
      if (struck > 0) for (const [dx, wide, low, from] of [[-27, 3, 30, 2], [-12, 5, 47, 1], [3, 6, 60, 0], [15, 4, 38, 1], [29, 3, 26, 2]])
        b.dot(tip.x + dx * z, tip.y + 2, Math.round(wide * z), Math.round(low * z * ease((struck - from * .2) / 2.2)), from % 2 ? FRESH : BLOOD)
    }
    b.people()
    b.candles()
    if (b.h > 170) b.mist(b.h - 74)
  }

  function gate(b) {
    if (b.ritual === 'approval' || b.ritual === 'merged') { b.to('altar'); return altar(b) }
    const { ritual, age, t, g } = b, large = b.w > 300, { eye } = b.marks
    if (large && ritual !== 'idle') b.seal(eye.x, 118)
    b.put(BASE)
    b.streams()
    const open = ritual === 'passed' ? ease((age - .6) / 2.4) : 0
    // The light from behind the doors falls on the ground before them.
    b.put(DOORS, Math.round(open * 8))
    const { z } = eye
    if (open) {
      const foot = eye.y + 92 * z
      for (let j = 0; j < 26 * z; j += 2) for (let half = (24 + j * 1.1) * open * z, i = -half; i < half; i += 2)
        if (chance(Math.round(i), j) > .35 + j / (40 * z)) b.dot(eye.x + i, foot + 9 * z + j, 2, 1, FRESH, .7)
      b.embers(eye.x, foot, 46 * z * open, 92 * z, large ? 26 : 14, open)
    }
    // While the checks run, the eye over the doors looks for each of them.
    if (ritual === 'checking') {
      const { done, total } = b.art.state, a = total ? (done / total) * Math.PI * 2 - Math.PI / 2 : drift(t * .8, 4) * 9
      const far = part(t / 2.6) < .72 ? 1 : 0
      b.dot(eye.x - 6 * z, eye.y - 5 * z, Math.round(12 * z), Math.round(10 * z), '#cfc9bf')
      const x = eye.x + Math.cos(a) * 7 * z * far, y = eye.y + Math.sin(a) * 1.6 * z * far
      for (let j = -5; j <= 5; j++) { const w = 5 - Math.abs(j); if (w) b.dot(x - w * z * .9, y + j * z * .9, Math.max(1, Math.round(w * 1.8 * z)), Math.ceil(z), FRESH) }
      b.dot(x - 1, y - 2 * z, 2, Math.round(4 * z), NIGHT)
    }
    if (ritual === 'failed') {
      // The eye shuts, and smoke comes from under the doors.
      const shut = ease((age - .3) / .6)
      g.save()
      g.beginPath()
      g.ellipse(eye.x, eye.y, 19 * z, 7.5 * z, 0, 0, 7)
      g.clip()
      b.dot(eye.x - 20 * z, eye.y - 9 * z, Math.round(40 * z), Math.round(18 * z * shut), '#1c1b1a')
      for (let j = 0; j < 18 * z * shut; j++) for (let i = j % 2; i < 40 * z; i += 2) b.dot(eye.x - 20 * z + i, eye.y - 9 * z + j, 1, 1, '#8a867f')
      if (shut === 1) b.dot(eye.x - 19 * z, eye.y, Math.round(38 * z), Math.ceil(z), NIGHT)
      g.restore()
      for (let i = 0; i < 5; i++) b.smoke(eye.x + (i - 2) * 17 * z, eye.y + 88 * z, 1.4 * z, i + 40, .25 + .6 * clamp((9 - age) / 5), 60)
    }
    b.people()
    b.candles()
    if (large) b.mist(b.h - 74)
  }

  function vigil(b) {
    b.moon()
    b.put(BASE)
    b.people()
    b.candles()
    b.mist(b.h - 130, .3)
  }

  let walked = 0, lastStep = 0
  /// The people below the list go somewhere only while a job is at work.
  function procession(b) {
    const { feet } = b.marks, walks = b.ritual === 'working' && !b.still
    if (walks) walked += Math.min(200, b.now - lastStep) * .0095
    lastStep = b.now
    b.put(BASE)
    for (let n = 0; n < 12; n++) {
      const i = n % 9, foot = feet[i], home = foot.x + (n > 8 ? 549 : 0)
      const x = part((home + walked + 60) / 732) * 732 - 60, step = (walked / 9 + chance(n, 6) * 4) % 4
      const pose = walks ? [STILL, LEFT, STILL, RIGHT][Math.floor(step)] : STILL, dy = walks && step % 2 >= 1 ? -1 : 0
      b.put(FOLK + i, pose, x - foot.x, dy)
      if (n % 2) continue
      b.dot(x, foot.y - 34 + dy, 2, 8, WAX)
      b.flame(x + 1, foot.y - 35 + dy, .8, n + 60, b.ritual === 'working' ? 1.1 : .75)
    }
  }

  function scripture(b) {
    b.put(BASE)
    // The words rise from the book, more of them while somebody writes.
    for (let i = 0; i < (b.ritual === 'working' ? 12 : 5); i++) b.word(490 + 260 * chance(i, 71), 128 + 26 * chance(i, 72), 1.9, i, 4 + 3 * chance(i, 73))
    b.people()
    b.candles()
    b.drop(620, 212, 252, 5.2, .3, 1.6)
    b.mist(b.h - 66)
  }

  function relics(b) {
    b.put(BASE)
    b.candles()
    b.drop(507, 122, 152, 4.4, .2, 1.2)
    b.mist(b.h - 62)
  }

  function rubble(b) {
    b.put(BASE)
    for (let i = 0; i < 12; i++) {
      const u = clamp((b.age - .08 * i) / .7), x = 112 + (chance(i, 81) - .5) * 110
      if (b.age < 2.5) b.dot(x, 124 + 14 * chance(i, 82) - (1 - u * u) * 90, 3, 3, u ? ASH : NIGHT, u ? 1 : 0)
    }
    for (let i = 0; i < 4; i++) b.smoke(76 + i * 25, 104 + 9 * (i % 2), 1.4, i + 20, .3 + .6 * clamp((9 - b.age) / 6), 62)
  }

  function snuffed(b) {
    b.put(BASE)
    b.candles(i => clamp((.4 + i * .28 - b.age) / .25))
  }

  function tapers(b) {
    const lit = b.ritual === 'working' || b.ritual === 'checking'
    b.put(BASE)
    b.candles(i => lit ? ease((b.age - i * .12) / .5) * b.burning(i) : b.was === 'working' || b.was === 'checking' ? clamp((.2 + i * .15 - b.age) / .25) : 0)
    if (!lit) b.marks.wicks.forEach(({ x, y, z }, i) => b.smoke(x, y, z * .8, i + 1, b.was ? .2 + .6 * clamp((9 - b.age) / 6) : .2, 34))
  }

  /// The altar under the message. What is sent runs over its edge.
  function slab(b) {
    b.put(BASE)
    for (const [x, low, seed] of [[200, 38, .1], [401, 41, .5], [574, 33, .8], [761, 40, .3]]) if (b.ritual === 'working') b.drop(x, low, 66, 5 + seed * 3, seed, 1.4)
    const age = (b.now - b.art.pulsed) / 1000
    if (b.still || age > 5) return
    const wide = Math.round(450 * ease(age / .9))
    b.g.save()
    b.g.beginPath()
    b.g.rect(450 - wide, 0, wide * 2, 58)
    b.g.clip()
    b.g.translate(0, 5)
    b.g.globalAlpha = 1 - ease((age - 3) / 2)
    curtain(b, 23, clamp(age / 1.8), false)
    b.g.restore()
  }

  /// Blood that hangs from an edge over the whole width. `grown` is how far it has run down, and
  /// with `live` drops fall from it.
  function curtain(b, seed, grown, live) {
    const { g, w, h } = b, deep = new Float32Array(w).fill(3 * clamp(grown * 4)), ends = []
    for (let i = 0; i < Math.floor(w / 15); i++) {
      const roll = Math.abs(chance(i, seed) * 2 - 1), x = (i + .5 + .7 * (chance(i, seed + 8) - .5)) * 15, wide = 2.2 + 2.2 * chance(i, seed + 5)
      const swell = live ? 1 + .1 * Math.sin(b.t * .8 + i * 2) : 1
      const low = (4 + (h - 8) * roll ** 2.2 * swell) * ease(grown * 1.6 - .6 * chance(i, seed + 3))
      if (roll > .72) ends.push([x, low, i])
      for (let k = 0; k < w; k++) {
        const d = Math.abs(k - x)
        const n = d < wide ? low - wide + wide * Math.sqrt(1 - d * d / (wide * wide)) : (5 - 3 * ease((d - wide) / 6)) * Math.exp(-((d - wide) ** 2) / 16) * grown
        if (n > deep[k]) deep[k] = n
      }
    }
    const paint = g.createLinearGradient(0, 0, 0, h)
    paint.addColorStop(0, '#de1434')
    paint.addColorStop(1, '#80102a')
    g.fillStyle = paint
    for (let k = 0; k < w; k++) g.fillRect(k, 0, 1, Math.round(deep[k]))
    if (live) for (const [x, low, i] of ends) b.drop(x, low - 2, h + 6, 4 + 3 * chance(i, 5), chance(i, 6), 1)
  }

  /// Which scene a name shows, and how. `every` is how many ticks a frame lasts, and pages
  /// with the same `place` share the state of a job.
  const plays = {
    procession: { draw: procession },
    vigil: { draw: vigil, every: 2 },
    dashboard: { on: 'altar', draw: altar },
    settings: { on: 'relics', draw: relics },
    review: { on: 'gate', draw: gate, place: 'gate' },
    gate: { on: 'gate', draw: gate, place: 'gate' },
    files: { on: 'scripture', draw: scripture },
    offering: { draw: altar }, shrine: { draw: altar }, plea: { draw: altar }, moonrise: { draw: altar },
    gateway: { draw: gate }, broken: { draw: rubble }, snuffed: { draw: snuffed }, tapers: { draw: tapers }, slab: { draw: slab },
    circle: { on: 'seal', draw: b => b.seal(120, 120) },
    skull: { draw: b => { b.put(BASE); b.drop(75, 113, 134, 4.8, .5, 1.2) } },
    drip: { size: [260, 34], draw(b) { const n = b.still ? 1 : (b.now - b.art.born) / 1500; curtain(b, 31, b.art.fresh ? n : 1, false); return b.art.fresh && n < 1 } },
    gush: { size: [640, 46], draw: b => curtain(b, 17, b.still ? 1 : clamp(b.age / 2), !b.still) },
  }
  for (const [name, play] of Object.entries(plays)) {
    play.scene = SCENES.indexOf(play.on || name)
    play.size ||= sizes[play.scene]
    play.every ||= 1
    play.place ||= name
  }

  // ---- The clock ----

  const reduced = matchMedia('(prefers-reduced-motion:reduce)')
  const arts = new Set(), states = new Map()
  let timer = 0, ticks = 0

  /// The state of a job at one place of the page. It outlives the element, so that coming back to a
  /// page does not play its ritual again.
  function follow(place, job, ritual, done, total) {
    const key = place + '\n' + job, now = performance.now()
    let s = states.get(key)
    if (!s) states.set(key, s = { ritual: ritual || 'idle', was: '', since: now, done, total, lit: { from: done, at: -OVER } })
    if (ritual && s.ritual !== ritual) Object.assign(s, { was: s.ritual, ritual, since: now })
    if (s.done !== done || s.total !== total) {
      // Another number of checks is another run of the gate.
      s.lit = { from: s.total === total && done > s.done ? s.done : done, at: now }
      s.done = done
      s.total = total
    }
    return s
  }

  const seen = new IntersectionObserver(all => {
    for (const { target, isIntersecting } of all) target.shown = isIntersecting
    wake()
  })
  const open = () => document.querySelector('dialog:modal')
  const awake = (art, over) => art.shown && art.moving && art.play && (!over || over.contains(art))

  function tick() {
    timer = 0
    if (document.hidden) return
    const now = performance.now(), over = open()
    ticks++
    spent = 0
    heat = heat < .02 ? 0 : heat * .9
    let any = false
    for (const art of arts) {
      if (!awake(art, over)) continue
      any = true
      if (ticks % art.play.every === 0 || art.owed) art.paint(now)
    }
    if (any) timer = setTimeout(() => requestAnimationFrame(tick), TICK - 8)
  }
  /// Nothing runs while nothing can move. Whatever may change that calls this.
  function wake() { if (!timer && !document.hidden) timer = setTimeout(() => requestAnimationFrame(tick), 0) }
  document.addEventListener('visibilitychange', wake)
  // A dialog stops what is behind it.
  document.addEventListener('close', wake, true)
  reduced.addEventListener('change', () => { for (const art of arts) art.update() })
  // The fire answers whoever writes to the agent.
  document.addEventListener('input', e => { if (e.target.matches('textarea')) heat = Math.min(1, heat + .3) })

  customElements.define('desk-art', class extends HTMLElement {
    static observedAttributes = ['name', 'ritual', 'job', 'done', 'total', 'pulse']
    canvas = document.createElement('canvas')
    last = new Map()
    born = 0
    pulsed = -OVER
    shown = false
    moving = false
    owed = false
    play = null
    constructor() {
      super()
      this.canvas.style.cssText = 'display:block;width:100%;height:100%'
      this.attachShadow({ mode: 'open' }).append(this.canvas)
    }
    connectedCallback() {
      this.born = performance.now()
      this.fresh = this.born - offered < 9000
      arts.add(this)
      seen.observe(this)
      this.update()
    }
    disconnectedCallback() {
      arts.delete(this)
      seen.unobserve(this)
      this.shown = false
    }
    attributeChangedCallback(name, was, now) {
      if (was === now || !this.isConnected) return
      if (name === 'pulse' && was !== null && Number(now) > Number(was)) { this.pulsed = performance.now(); offer() }
      // The attributes of one change come one at a time.
      if (!this.due) { this.due = true; queueMicrotask(() => { this.due = false; if (this.isConnected) this.update() }) }
    }
    update() {
      const name = this.getAttribute('name'), number = key => Number(this.getAttribute(key)) || 0
      const play = plays[name], picture = pictures[name]
      const [w, h] = play ? play.size : picture ? [picture.width, picture.height] : [0, 0]
      if (!w) return
      if (this.canvas.width !== w || this.canvas.height !== h) Object.assign(this.canvas, { width: w, height: h })
      if (this.play !== play) this.last.clear()
      this.play = play
      if (!play) {
        const g = this.canvas.getContext('2d')
        g.clearRect(0, 0, w, h)
        g.drawImage(picture, 0, 0)
        return
      }
      this.state = follow(play.place, this.getAttribute('job') || '', this.getAttribute('ritual'), number('done'), number('total'))
      spent = 0
      this.paint(performance.now())
      wake()
    }
    paint(now) {
      const still = reduced.matches, g = this.canvas.getContext('2d')
      const brush = new Brush(this, now, still)
      g.clearRect(0, 0, brush.w, brush.h)
      const more = this.play.draw(brush)
      // Without motion there are ticks only until every part is there.
      this.owed = brush.owed
      this.moving = brush.owed || !still && more !== false
    }
  })

  /// Something was given to an agent: the fires flare up, and its words arrive in fresh blood.
  function offer() {
    heat = 1
    offered = performance.now()
    wake()
  }
  return { offer }
})()
