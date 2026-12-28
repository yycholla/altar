// Reloads the page when the server has another build, and brings back what the person was doing.

const KEY = location.pathname === '/workspace.html' ? 'altar-workspace' : 'altar-desk'

/// `keep()` returns what to bring back, or nothing if this is a bad moment.
export function reloader(build, { keep, restore, field }) {
  let next = '', timer = 0, touched = 0, was = null
  try {
    was = JSON.parse(sessionStorage.getItem(KEY))
    sessionStorage.removeItem(KEY)
  } catch {}

  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'keydown', 'input']) {
    window.addEventListener(type, () => { touched = performance.now() }, { capture: true, passive: true })
  }

  /// A reload takes the keyboard of a phone away, so it waits longer for one that is up.
  const quiet = () => {
    const typing = matchMedia('(pointer:coarse)').matches && /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)
    return document.hidden || performance.now() - touched > (typing ? 60000 : 2000)
  }

  const attempt = () => {
    clearTimeout(timer)
    const kept = quiet() && keep()
    if (!kept) { timer = setTimeout(attempt, 500); return }
    sessionStorage.setItem(KEY, JSON.stringify({ next, kept, caret: [field.selectionStart, field.selectionEnd] }))
    location.reload()
  }

  return {
    /// Takes the build of the server. Returns whether it is another one.
    seen(id) {
      if (!id) return false
      if (id === build) { clearTimeout(timer); next = ''; return false }
      // Once for each build, or a page that can't get the new one would never stand still.
      if (id !== next && id !== was?.next) { next = id; attempt() }
      return true
    },
    restore() {
      if (!was?.kept || !restore(was.kept)) return false
      const [from, to] = was.caret
      // The text is there after the first frame.
      setTimeout(() => { try { field.setSelectionRange(from, to) } catch {} }, 100)
      return true
    },
    /// Waits for a build that does start.
    rescue() {
      setInterval(async () => {
        try {
          const r = await fetch('build.js', { cache: 'no-store' })
          if (r.ok && !(await r.text()).includes(build)) location.reload()
        } catch {}
      }, 2000)
    },
  }
}
