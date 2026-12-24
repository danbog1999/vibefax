// The screen: a grid of coloured characters, and big letters built from quarter blocks.
import { fit } from './clean.js'

export const BLACK = 0x000000, RED = 0xff3b3b, GREEN = 0x22e02c, YELLOW = 0xfff22a, BLUE = 0x2338e8
export const MAGENTA = 0xff4cf0, CYAN = 0x22eaf0, WHITE = 0xffffff, GREY = 0x8a8a9a
export const PALETTE = [BLACK, RED, GREEN, YELLOW, BLUE, MAGENTA, CYAN, WHITE, GREY]

// 5 x 7 dots, one number per row, the top bit on the left.
const FONT = {
  A: [14, 17, 17, 31, 17, 17, 17], B: [30, 17, 17, 30, 17, 17, 30], C: [14, 17, 16, 16, 16, 17, 14],
  D: [28, 18, 17, 17, 17, 18, 28], E: [31, 16, 16, 30, 16, 16, 31], F: [31, 16, 16, 30, 16, 16, 16],
  G: [14, 17, 16, 23, 17, 17, 15], H: [17, 17, 17, 31, 17, 17, 17], I: [14, 4, 4, 4, 4, 4, 14],
  J: [7, 2, 2, 2, 2, 18, 12], K: [17, 18, 20, 24, 20, 18, 17], L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 21, 17, 17, 17], N: [17, 17, 25, 21, 19, 17, 17], O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16], Q: [14, 17, 17, 17, 21, 18, 13], R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30], T: [31, 4, 4, 4, 4, 4, 4], U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4], W: [17, 17, 17, 21, 21, 21, 10], X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 17, 10, 4, 4, 4], Z: [31, 1, 2, 4, 8, 16, 31],
  Č: [10, 4, 14, 17, 16, 17, 14], Ć: [2, 4, 14, 17, 16, 17, 14], Š: [10, 4, 15, 16, 14, 1, 30],
  Ž: [10, 4, 31, 2, 4, 8, 31], Đ: [14, 9, 9, 29, 9, 9, 14],
  0: [14, 17, 19, 21, 25, 17, 14], 1: [4, 12, 4, 4, 4, 4, 14], 2: [14, 17, 1, 2, 4, 8, 31],
  3: [31, 2, 4, 2, 1, 17, 14], 4: [2, 6, 10, 18, 31, 2, 2], 5: [31, 16, 30, 1, 1, 17, 14],
  6: [6, 8, 16, 30, 17, 17, 14], 7: [31, 1, 2, 4, 8, 8, 8], 8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 2, 12], '!': [4, 4, 4, 4, 4, 0, 4], '%': [24, 25, 2, 4, 8, 19, 3],
}

// Quarter blocks by mask: 1 top left, 2 top right, 4 bottom left, 8 bottom right.
export const QUARTERS = ' ▘▝▀▖▌▞▛▗▚▐▜▄▙▟█'
const BARS = ' ▁▂▃▄▅▆▇█'

// A letter's dots and width; narrow letters (I, 1, !) lose their empty sides.
function glyph(ch) {
  const rows = FONT[ch]
  if (!rows) return { rows: null, width: 3 }
  const used = [0, 1, 2, 3, 4].filter((x) => rows.some((r) => (r >> (4 - x)) & 1))
  const lo = used[0]
  return { rows: rows.map((r) => (r << lo) & 31), width: used.at(-1) - lo + 1 }
}

export function bigWidth(text, sx = 2) {
  let dots = -1
  for (const ch of text.toUpperCase()) dots += glyph(ch).width + 1
  return Math.ceil((Math.max(0, dots) * sx) / 2)
}

export class Frame {
  constructor(w, h) {
    this.w = w
    this.h = h
    this.cells = new Uint32Array(w * h * 3) // code point, colour, background
    for (let i = 0; i < this.cells.length; i += 3) {
      this.cells[i] = 32
      this.cells[i + 1] = WHITE
    }
  }

  put(row, col, ch, fg = WHITE, bg) {
    if (row < 0 || col < 0 || row >= this.h || col >= this.w) return
    const i = (row * this.w + col) * 3
    this.cells[i] = ch.charCodeAt(0)
    this.cells[i + 1] = fg
    if (bg !== undefined) this.cells[i + 2] = bg
  }

  at(row, col) {
    const i = (row * this.w + col) * 3
    return { ch: String.fromCharCode(this.cells[i]), fg: this.cells[i + 1], bg: this.cells[i + 2] }
  }

  fill(row, col, width, height, bg) {
    for (let r = row; r < row + height; r++) for (let c = col; c < col + width; c++) this.put(r, c, ' ', WHITE, bg)
  }

  // Writes text and returns the column after it.
  text(row, col, text, fg = WHITE, bg, width) {
    const t = width === undefined ? String(text) : fit(String(text), width)
    for (let i = 0; i < t.length; i++) this.put(row, col + i, t[i], fg, bg)
    return col + t.length
  }

  // Writes text that ends at column `end`.
  right(row, end, text, fg = WHITE, bg) {
    this.text(row, end - String(text).length + 1, text, fg, bg)
  }

  // Big letters. sx and sy stretch each dot; returns the width in cells.
  big(row, col, text, fg, bg, sx = 2, sy = 1) {
    const cols = bigWidth(text, sx)
    const mask = new Map()
    let x = 0
    for (const ch of text.toUpperCase()) {
      const { rows, width } = glyph(ch)
      for (let y = 0; rows && y < 7; y++) {
        for (let b = 0; b < width; b++) {
          if (!((rows[y] >> (4 - b)) & 1)) continue
          for (let i = 0; i < sx; i++) {
            for (let j = 0; j < sy; j++) {
              const px = x + b * sx + i, py = y * sy + j
              const key = (py >> 1) * 1000 + (px >> 1)
              mask.set(key, (mask.get(key) ?? 0) | (1 << ((px & 1) + (py & 1) * 2)))
            }
          }
        }
      }
      x += (width + 1) * sx
    }
    for (const [key, m] of mask) this.put(row + Math.floor(key / 1000), col + (key % 1000), QUARTERS[m], fg, bg)
    return cols
  }

  // A level meter: `part` (0 to 1) of `width` segments lit.
  meter(row, col, width, part, fg, height = 2) {
    const lit = Math.round(Math.min(1, Math.max(0, part)) * width)
    for (let r = 0; r < height; r++) {
      for (let c = 0; c < width; c++) this.put(row + r, col + c, c < lit ? '▌' : r === height - 1 ? '▖' : ' ', c < lit ? fg : GREY)
    }
  }

  // Small bars, one per value, on a dotted floor.
  bars(row, col, values, fg) {
    const top = Math.max(4, ...values)
    values.forEach((n, i) => this.put(row, col + i, n ? BARS[Math.max(1, Math.round((n / top) * 8))] : '▁', n ? fg : GREY))
  }

  base64() {
    return new Uint8Array(this.cells.buffer).toBase64()
  }
}
