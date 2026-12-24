// Every string from a session passes through here before it is stored or drawn.
// What comes out is safe on any screen: one ordinary, one-cell character after another.

// Letters, punctuation, arrows, maths, boxes and blocks. Everything else becomes a small square.
const SAFE = /[ -~\u00a1-\u02af\u0370-\u052f\u1e00-\u1fff\u2010-\u2027\u2030-\u205e\u2070-\u209f\u20a0-\u20bf\u2100-\u214f\u2190-\u22ff\u2500-\u25fc\u25ff]/
const LOOKALIKE = { '✅': '√', '✔': '√', '✓': '√', '☑': '√', '❌': '×', '✖': '×', '✗': '×', '✘': '×', '⚠': '!', '➜': '→', '➡': '→', '⏺': '●', '★': '*', '⭐': '*' }
const INVISIBLE = /[\p{Cc}\p{Cf}\p{Mn}\p{Me}]/u

export function clean(value, max = 400) {
  // Cut first: a megabyte of text must not cost a megabyte of work.
  const text = String(value ?? '').slice(0, max * 4).normalize('NFC').replace(/\s+/g, ' ')
  let out = ''
  let square = false
  for (const ch of text) {
    if (INVISIBLE.test(ch)) continue
    const c = SAFE.test(ch) && ch.length === 1 ? ch : LOOKALIKE[ch] ?? '▪'
    if (c === '▪' && square) continue // a run of emoji is one square
    square = c === '▪'
    out += c
    if (out.length > max) break
  }
  out = out.trim()
  return out.length > max ? out.slice(0, max - 1).trimEnd() + '…' : out
}

// The same for a longer answer: drops the Markdown and keeps the line breaks.
export function prose(value, max = 1200) {
  const lines = []
  for (const raw of String(value ?? '').slice(0, max * 4).split(/\r?\n/)) {
    const t = raw.trim()
    if (t.startsWith('```') || (t.includes('-') && !/[^|:\- ]/.test(t))) continue // code fences, table rules
    let line = t.replace(/^#{1,6} +/, '').replace(/^[-*] +/, '• ').replaceAll('**', '').replaceAll('`', '')
    line = line.replace(/\[([^[\]]{1,200})\]\([^()\s]{0,300}\)/g, '$1')
    line = clean(line, max)
    if (line || lines.at(-1)) lines.push(line)
  }
  const text = lines.join('\n').trim()
  return text.length > max ? text.slice(0, max - 1).trimEnd() + '…' : text
}

export const fit = (text, width) => (text.length <= width ? text : text.slice(0, Math.max(0, width - 1)) + '…')

export function wrap(text, width) {
  const out = []
  for (const para of String(text).split('\n')) {
    let line = ''
    for (let word of para.split(' ')) {
      while (word.length > width) {
        if (line) out.push(line)
        out.push(word.slice(0, width))
        word = word.slice(width)
        line = ''
      }
      if (line && line.length + 1 + word.length > width) {
        out.push(line)
        line = word
      } else line = line ? line + ' ' + word : word
    }
    out.push(line)
  }
  return out
}
