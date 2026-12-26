// Paints a frame on one canvas. The renderer of ui.web leaves out pictures and strokes, and they
// belong between its shapes and its letters, so each band of the frame is painted here in turn.
import { STRIDE, QUAD, CLIP, NO_CLIP } from './abi.js'
import { decodeHalf, drawQuads2d, labels } from './render.js'
import { lineRuns } from './lines.js'

const toByte = c => Math.round(255 * (c <= 0 ? 0 : c >= 1 ? 1 : c < 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
const bandOf = flags => flags >>> 8 & 255
const view = (plane, bytes) => new DataView(plane.buffer, plane.byteOffset, bytes)

/// `pictures` holds { w, h, data } for picture 1 and on. They are all taken before the first frame,
/// because a call into the module can move its memory, and with it the frame that is being painted.
export function painter(pictures) {
  const sheet = p => {
    const c = document.createElement('canvas')
    c.width = p.w
    c.height = p.h
    c.getContext('2d').putImageData(new ImageData(p.data, p.w, p.h), 0, 0)
    return c
  }
  const sheets = pictures.map(sheet)

  // Runs `body` inside a rectangle, unless that is empty.
  const within = (ctx, x, y, w, h, body) => {
    if (!(w > 0 && h > 0)) return
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, w, h)
    ctx.clip()
    body()
    ctx.restore()
  }

  const image = (ctx, d, p) => {
    const f = k => d.getFloat32(p + 4 * k, true)
    const alpha = decodeHalf(d.getUint16(p + 54, true))
    const img = alpha > 0 && sheets[d.getUint32(p + 56, true) - 1]
    if (!img) return
    const draw = () => {
      ctx.globalAlpha = Math.min(1, alpha)
      ctx.drawImage(img, f(8) * img.width, f(9) * img.height, (f(10) - f(8)) * img.width, (f(11) - f(9)) * img.height, f(0), f(1), f(2), f(3))
      ctx.globalAlpha = 1
    }
    // A clip of only zeros means that there is none.
    if (f(4) || f(5) || f(6) || f(7)) within(ctx, f(4), f(5), f(6), f(7), draw)
    else draw()
  }

  const stroke = (ctx, d, p, frame) => {
    const f = k => d.getFloat32(p + 4 * k, true)
    const half = k => decodeHalf(d.getUint16(p + 40 + 2 * k, true))
    const a = half(3)
    // The desk draws straight lines only, which are kind 0.
    if (d.getUint32(p + 60, true) !== 0 || !(a > 0)) return
    const line = () => {
      ctx.strokeStyle = `rgba(${toByte(half(0) / a)},${toByte(half(1) / a)},${toByte(half(2) / a)},${Math.min(1, a)})`
      ctx.lineWidth = 2 * f(6)
      ctx.lineCap = 'round'
      ctx.beginPath()
      ctx.moveTo(f(0), f(1))
      ctx.lineTo(f(4), f(5))
      ctx.stroke()
    }
    const slot = d.getUint32(p + 48, true)
    if (slot === NO_CLIP) return line()
    if (slot >= frame.clipCount) return
    const clips = view(frame.clips, frame.clipCount * STRIDE.clip)
    const c = k => clips.getFloat32(slot * STRIDE.clip + CLIP.rect + 4 * k, true)
    within(ctx, c(0), c(1), c(2), c(3), line)
  }

  const paint = (ctx, frame, width, height, scale) => {
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    ctx.clearRect(0, 0, width, height)

    const bands = Array.from({ length: 256 }, () => null)
    const at = b => bands[b] ??= { images: [], strokes: [] }
    const sort = (count, plane, stride, flags, put) => {
      if (!count) return null
      const d = view(plane, count * stride)
      for (let i = 0; i < count; i++) put(at(bandOf(d.getUint32(i * stride + flags, true))), i * stride)
      return d
    }
    sort(frame.count, frame.quads, STRIDE.quad, QUAD.flags, () => {})
    const images = sort(frame.imageCount, frame.images, STRIDE.image, 60, (b, p) => b.images.push(p))
    const strokes = sort(frame.strokeCount, frame.strokes, STRIDE.stroke, 56, (b, p) => b.strokes.push(p))
    const runs = lineRuns(frame.runs)
    for (const r of runs) at(r.band ?? 0)

    // An open list lies above all the rest, and has neither pictures nor strokes.
    for (const layer of ['base', 'overlay']) bands.forEach((b, band) => {
      if (!b) return
      drawQuads2d(ctx, frame, width, height, scale, layer, false, band)
      if (layer === 'base') {
        for (const p of b.images) image(ctx, images, p)
        for (const p of b.strokes) stroke(ctx, strokes, p, frame)
      }
      labels(ctx, runs, width, height, scale, layer, false, band)
    })
  }
  paint.photo = bytes => {
    const [id, w, h] = new Uint32Array(bytes.buffer, 0, 3)
    sheets[id - 1] = sheet({ w, h, data: new Uint8ClampedArray(bytes.buffer, 12) })
  }
  return paint
}
