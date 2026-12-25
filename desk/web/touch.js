// Lets a finger scroll. The host of ui.web knows only the wheel, so a drag becomes one: the press
// that it began as is taken back, and the page glides on when the finger lets go.

const SLOP = 9

export function touchScroll(surface) {
  let drag = null
  let glide = 0, speed = 0

  const wheel = (x, y, dx, dy) => surface.dispatchEvent(new WheelEvent('wheel', { clientX: x, clientY: y, deltaX: dx, deltaY: dy, bubbles: true, cancelable: true }))
  const stop = () => { cancelAnimationFrame(glide); glide = 0; speed = 0 }
  const own = e => e.pointerType === 'touch' && e.isPrimary && e.isTrusted

  // Capturing on the window comes before the host's own listeners.
  const on = (type, fn) => window.addEventListener(type, fn, { capture: true })
  on('pointerdown', e => {
    if (!own(e)) return
    // A finger on a page that glides fast only stops it.
    const held = Math.abs(speed) > 0.4
    stop()
    if (!surface.contains(e.target) || e.target.id === 'message') return
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, at: e.timeStamp, vy: 0, moved: held }
    if (held) e.stopPropagation()
  })
  on('pointermove', e => {
    if (!drag || e.pointerId !== drag.id || !own(e)) return
    const far = Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > SLOP
    if (!drag.moved && far) {
      drag.moved = true
      surface.dispatchEvent(new PointerEvent('pointercancel', { pointerId: e.pointerId, pointerType: 'touch', isPrimary: true, bubbles: true }))
    }
    e.stopPropagation()
    if (!drag.moved) return
    const dx = drag.lastX - e.clientX, dy = drag.lastY - e.clientY
    const dt = Math.max(1, e.timeStamp - drag.at)
    drag.vy = 0.7 * (dy / dt) + 0.3 * drag.vy
    drag.lastX = e.clientX
    drag.lastY = e.clientY
    drag.at = e.timeStamp
    wheel(drag.x, drag.y, dx, dy)
  })
  const end = e => {
    if (!drag || e.pointerId !== drag.id || !own(e)) return
    const { moved, x, y, vy, at } = drag
    drag = null
    if (!moved) return
    e.stopPropagation()
    if (e.type !== 'pointerup' || e.timeStamp - at > 60 || Math.abs(vy) < 0.15) return
    let v = Math.max(-4, Math.min(4, vy)), last = performance.now()
    const run = now => {
      const dt = Math.min(40, now - last)
      last = now
      v *= Math.exp(-dt / 325)
      if (Math.abs(v) < 0.03) { stop(); return }
      speed = v
      wheel(x, y, 0, v * dt)
      glide = requestAnimationFrame(run)
    }
    glide = requestAnimationFrame(run)
  }
  on('pointerup', end)
  on('pointercancel', end)
}
