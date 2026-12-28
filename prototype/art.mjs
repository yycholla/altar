// Puts the classic desk's own pictures in the page's script: node art.mjs surface.wasm prototype.js
import fs from 'node:fs'
import zlib from 'node:zlib'

const [wasm, script] = process.argv.slice(2)
const { exports: e } = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(wasm)))

// Numbers follow `print_kit` in desk/desk.blood. A wrong size means that its order changed.
const pictures = {
  logo: [2, 80, 64], word: [3, 204, 58], beacon: [4, 33, 33], stamp: [8, 108, 28],
  faint: [12, 21, 21], point: [13, 21, 21], face: [14, 44, 44], shrine: [22, 630, 300],
}
for (let i = 0; i < 7; i++) pictures[`plate${i}`] = [15 + i, 224, 160]

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data])
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length)
  body.copy(out, 4)
  out.writeUInt32BE(zlib.crc32(body), body.length + 4)
  return out
}
function png(pixels, w, h) {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(w)
  head.writeUInt32BE(h, 4)
  head.set([8, 6], 8)
  const rows = Buffer.alloc((w * 4 + 1) * h)
  for (let y = 0; y < h; y++) rows.set(pixels.subarray(y * w * 4, (y + 1) * w * 4), y * (w * 4 + 1) + 1)
  return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

const desk = e.open_surface(1280, 800, true)
const pngs = Object.entries(pictures).map(([name, [id, w, h]]) => {
  const size = e.desk_art_size(desk, id) >>> 0
  if (size !== w * 65536 + h) throw Error(`art.mjs: picture ${id} is no longer the ${name}`)
  const room = w * h * 4
  const at = e.blood_alloc(room, 16) >>> 0
  if (e.desk_art(desk, id, at, room) >>> 0 !== room) throw Error(`art.mjs: no pixels for the ${name}`)
  const data = png(new Uint8Array(e.memory.buffer, at, room), w, h).toString('base64')
  e.blood_free(at, room)
  return `${name}:'${data}'`
}).join(',')
const js = fs.readFileSync(script, 'utf8')
if (!js.includes('/*art*/')) throw Error('art.mjs: the script has no place for the pictures')
fs.writeFileSync(script, js.replace('/*art*/', pngs))
