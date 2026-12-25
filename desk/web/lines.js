// Breaks text into lines, which the renderer of ui.web does not do. It has to break where
// `ui.OutlineText.wrap` counted a break, or the text no longer fits the room it was given.

/// The lines of `text` when `fit` letters fill one. A word that is longer breaks inside itself.
export function breakLines(text, fit) {
  const out = []
  for (const part of text.split('\n')) {
    let line = [], spaces = 0
    const end = () => { out.push(line.join('')); line = [] }
    // Puts down the spaces before a word of `next` letters. The one at a break takes no room.
    const space = next => {
      while (spaces && line.length + spaces + next > fit) {
        const room = Math.min(fit - line.length, spaces)
        for (let i = 1; i < room; i++) line.push(' ')
        spaces -= Math.max(room, 1)
        end()
        if (spaces + next <= fit) break
      }
      while (spaces) { line.push(' '); spaces-- }
    }
    for (const [word] of part.matchAll(/ +|[^ ]+/g)) {
      if (word[0] === ' ') { spaces = word.length; continue }
      const letters = [...word]
      space(letters.length)
      if (!line.length) while (letters.length > fit) { line = letters.splice(0, fit); end() }
      line.push(...letters)
    }
    space(0)
    end()
  }
  return out
}

/// Turns each run of several lines into a run for each line that can be seen.
export function lineRuns(runs) {
  const out = []
  for (const r of runs) {
    const high = r.size * 1.25
    if (r.h < 1.5 * high) { out.push(r); continue }
    // Face 17 is the condensed one. Both are monospaced.
    const fit = Math.max(1, Math.floor(r.w / (r.size * (r.face === 17 ? 0.525 : 0.6)) + 0.01))
    const lines = breakLines(r.text, fit)
    const top = r.y + (r.h - lines.length * high) / 2
    // Bounds without a size mean that nothing cuts the text off.
    const [, by, bw, bh] = r.bounds
    const free = !(bw > 0 && bh > 0)
    lines.forEach((text, i) => {
      const y = top + i * high
      if (text && (free || y < by + bh && y + high > by)) out.push({ ...r, text, y, h: high })
    })
  }
  return out
}
