// The same grid as a picture: for the Desktop app and VS Code, which have no character grid.
import { QUARTERS } from './mosaic.js'

const W = 10, H = 20
const hex = (n) => '#' + n.toString(16).padStart(6, '0')
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

// The rectangles of a block character: [x, y, width, height] in the cell, or null for ordinary text.
function blocks(ch) {
  const quarters = ch === ' ' ? -1 : QUARTERS.indexOf(ch)
  if (quarters === 15) return [[0, 0, W, H]]
  if (quarters > 0) return [0, 1, 2, 3].filter((b) => (quarters >> b) & 1).map((b) => [(b & 1) * 5, (b >> 1) * 10, 5, 10])
  const eighths = '▁▂▃▄▅▆▇'.indexOf(ch) + 1
  return eighths ? [[0, H - eighths * 2.5, W, eighths * 2.5]] : null
}

function body(frame) {
  const back = [], open = new Map(), shapes = new Map(), concealed = new Map(), text = []
  const add = (map, hue, d) => map.set(hue, (map.get(hue) ?? '') + d)
  for (let r = 0; r < frame.h; r++) {
    for (let c = 0; c < frame.w; ) {
      const { ch, fg, bg } = frame.at(r, c), x = c * W, y = r * H
      let end = c + 1
      if (bg && (c === 0 || frame.at(r, c - 1).bg !== bg)) {
        let to = c + 1
        while (to < frame.w && frame.at(r, to).bg === bg) to++
        // The same run in the row above grows instead, so that no seam shows between them.
        const key = `${c} ${to} ${bg}`, above = open.get(key)
        if (above?.to === r) above.to++
        else back.push(open.set(key, { c, w: to - c, bg, r, to: r + 1 }).get(key))
      }
      const rects = blocks(ch)
      if (ch === '▒') {
        while (end < frame.w && frame.at(r, end).ch === '▒' && frame.at(r, end).fg === fg) end++
        add(concealed, fg, `M${x} ${y + 3}h${(end - c) * W}v14h-${(end - c) * W}z`)
      } else if (rects) {
        for (const [dx, dy, w, h] of rects) add(shapes, fg, `M${x + dx} ${y + dy}h${w}v${h}h-${w}z`)
      } else if (ch !== ' ') {
        let line = ch
        for (; end < frame.w; end++) {
          const next = frame.at(r, end)
          if (next.ch !== ' ' && (next.fg !== fg || next.bg !== bg || next.ch === '▒' || blocks(next.ch))) break
          if (next.bg !== bg) break
          line += next.ch
        }
        const shown = line.trimEnd()
        text.push(`<text x="${x}" y="${y + 15}" fill="${hex(fg)}" textLength="${shown.length * W}" xml:space="preserve">${escape(shown)}</text>`)
      }
      c = end
    }
  }
  const paths = (map, extra) => [...map].map(([hue, d]) => `<path fill="${hex(hue)}"${extra} d="${d}"/>`).join('')
  return back.map((b) => `<path fill="${hex(b.bg)}" d="M${b.c * W} ${b.r * H}h${b.w * W}v${(b.to - b.r) * H}h-${b.w * W}z"/>`).join('') + paths(concealed, ' opacity=".45"') + paths(shapes, '') + text.join('')
}

export function svg(frame) {
  const w = frame.w * W, h = frame.h * H
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" font-family="ui-monospace,Menlo,Consolas,'DejaVu Sans Mono',monospace" font-size="16.6"><path d="M0 0h${w}v${h}H0z"/>${body(frame)}</svg>`
}
