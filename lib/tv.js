// The TV: pairing, and one sealed picture at a time to the one address you paired.
import { PALETTE } from './mosaic.js'
import { seal } from './seal.js'

const PORT = 8100

// "192.168.1.20 K7QM-2XPA-9RTC-HW4N", as the TV shows it. Null when it reads differently.
export async function pair(text) {
  const m = /^([a-z0-9][a-z0-9.-]{0,252}|\[[0-9a-f:]{2,39}\])(?::(\d{2,5}))? +([0-9a-z-]{16,24})$/i.exec(text.trim())
  const code = m?.[3].toUpperCase().replaceAll('-', '').replaceAll('O', '0').replace(/[IL]/g, '1')
  if (!m || code.length !== 16 || Number(m[2] ?? PORT) > 65535) return null
  const key = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('vibefax tv 1 ' + code))
  const from = crypto.getRandomValues(new Uint8Array(9)).toBase64() // tells the TV one computer from another
  return { address: `${m[1].toLowerCase()}:${m[2] ?? PORT}`, key: new Uint8Array(key).toBase64(), from }
}

// Rows of [text, colour, background] runs, with colours as palette numbers.
export function encode(frame) {
  const hue = new Map(PALETTE.map((c, i) => [c, i])), rows = []
  for (let r = 0; r < frame.h; r++) {
    const runs = []
    for (let c = 0; c < frame.w; c++) {
      const { ch, fg, bg } = frame.at(r, c), last = runs.at(-1), a = hue.get(fg) ?? 7, b = hue.get(bg) ?? 0
      if (last && last[2] === b && (last[1] === a || ch === ' ')) last[0] += ch
      else runs.push([ch, a, b])
    }
    rows.push(runs)
  }
  return rows
}

// One sealed picture. Returns 'ok', or why not: 'hello' (first contact, or the TV restarted: send again),
// 'refused' (wrong code), 'busy' (another computer is on air) or 'silent'. `link` keeps, between calls,
// the TV's screen size and what makes each message good for one use: the TV's current run and a rising count.
export async function send($, tv, link, message, now) {
  const nonce = crypto.getRandomValues(new Uint8Array(12)), count = Math.max(now, (link.count ?? 0) + 1)
  link.count = count
  const plain = new TextEncoder().encode(JSON.stringify({ ...message, from: tv.from, boot: link.boot ?? '', count }))
  const sealed = seal(Uint8Array.fromBase64(tv.key), nonce, plain), body = new Uint8Array(12 + sealed.length)
  body.set(nonce)
  body.set(sealed, 12)
  try {
    const reply = await $.http.fetch(`http://${tv.address}/`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: { base64: body.toBase64() }, timeoutMs: 4000, redirect: 'manual' })
    if (reply.status === 403) return 'refused'
    if (reply.status === 423) return 'busy'
    if (reply.status !== 200 && reply.status !== 409) return 'silent'
    const { boot, cols, rows, count: last } = JSON.parse(reply.text)
    if (typeof boot !== 'string' || boot.length > 40 || !(cols >= 60 && cols <= 200) || !(rows >= 20 && rows <= 70) || !(last >= 0 && last < now + 1e10)) return 'silent'
    Object.assign(link, { boot, cols: Math.floor(cols), rows: Math.floor(rows), count: Math.max(count, last) })
    return reply.status === 200 ? 'ok' : 'hello'
  } catch {
    return 'silent'
  }
}
