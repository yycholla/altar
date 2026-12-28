// Puts the classic desk's small pictures, the module of art/rites.blood that draws the scenes, and the
// face of the titles in the page's script: node art.mjs surface.wasm rites.wasm prototype.js
// The server lists the files it serves and allows no data URLs, so all of it travels in the script.
import fs from 'node:fs'
import zlib from 'node:zlib'

const [surface, rites, script] = process.argv.slice(2)
const load = file => new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(file))).exports

// Numbers follow `print_kit` in desk/desk.blood. A wrong size means that its order changed.
const pictures = {
  logo: [2, 80, 64], word: [3, 204, 58], beacon: [4, 33, 33], stamp: [8, 108, 28],
  faint: [12, 21, 21], point: [13, 21, 21], face: [14, 44, 44],
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length)
  body.copy(out, 4)
  out.writeUInt32BE(zlib.crc32(body), body.length + 4)
  return out
}
// A print has few tones, so a palette makes it a third of the size.
function png(pixels, w, h, step) {
  const colors = new Map()
  const near = n => Math.min(255, Math.round(n / step) * step)
  const rows = Buffer.alloc((w + 1) * h)
  for (let i = 0; i < w * h; i++) {
    const [r, g, b, a] = pixels.subarray(i * 4, i * 4 + 4)
    const color = a ? (near(r) << 24 | near(g) << 16 | near(b) << 8 | near(a)) >>> 0 : 0
    if (!colors.has(color)) colors.set(color, colors.size)
    rows[Math.floor(i / w) * (w + 1) + 1 + i % w] = colors.get(color)
  }
  if (colors.size > 256) return png(pixels, w, h, step + 3)
  const list = [...colors.keys()]
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head.set([8, 3], 8)
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head),
    chunk('PLTE', Buffer.from(list.flatMap(c => [c >>> 24, c >>> 16 & 255, c >>> 8 & 255]))),
    chunk('tRNS', Buffer.from(list.map(c => c & 255))),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const data = {}
function take(e, name, w, h, step, draw) {
  const room = w * h * 4
  const at = e.blood_alloc(room, 16) >>> 0
  if (draw(at, room) >>> 0 !== room) throw Error(`art.mjs: no pixels for the ${name}`)
  data[name] = png(new Uint8Array(e.memory.buffer, at, room), w, h, step).toString('base64')
  e.blood_free(at, room)
}
const classic = load(surface)
const desk = classic.open_surface(1280, 800, true)
for (const [name, [id, w, h]] of Object.entries(pictures)) {
  const size = classic.desk_art_size(desk, id) >>> 0
  if (size !== w * 65536 + h) throw Error(`art.mjs: picture ${id} is no longer the ${name}`)
  take(classic, name, w, h, 4, (at, room) => classic.desk_art(desk, id, at, room))
}
const js = fs.readFileSync(script, 'utf8')
for (const place of ['/*art*/', '/*rites*/']) if (!js.includes(place)) throw Error(`art.mjs: the script has no ${place}`)
const face = fs.readFileSync(new URL('art/cut.ttf', import.meta.url)).toString('base64')
fs.writeFileSync(script, js.replace('/*art*/', Object.entries(data).map(([name, text]) => `${name}:'${text}'`).join(','))
  .replace('/*rites*/', fs.readFileSync(rites).toString('base64')) + `
// The face of the titles, from art/cut.py.
document.fonts.add(new FontFace('Cut', Uint8Array.from(atob('${face}'), c => c.charCodeAt(0))))
`)
