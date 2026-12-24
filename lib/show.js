// The director: which page is on air, when it turns, and when P888 interrupts.
// The pane and the TV each have their own.

const TIME = { 100: 20_000, 400: 12_000 }, OTHER = 9_000
const NEWS = 90_000 // a change older than this is history, not news
const SETTLE = 4_000 // a permission prompt often answers itself within seconds
const REMIND = 10 * 60_000, REMINDERS = 3
const REST = 120_000 // after a key press the page stays this long

const key = (s) => `${s.id} ${s.status} ${s.since}`

export class Show {
  constructor(page = 100) {
    this.page = page
    this.since = 0
    this.hold = false
    this.restUntil = 0
    this.known = null
    this.queue = []
    this.flash = null
    this.reminded = new Map()
  }

  go(page, now) {
    Object.assign(this, { page, since: now, restUntil: now + REST, flash: null })
  }

  // One step. Returns the status to chime for, or null.
  step(now, sessions, pages, reveal) {
    this.since ||= now
    this.watch(now, sessions)
    const chime = this.interrupt(now, sessions, reveal)
    if (!this.flash) this.turn(now, pages, sessions.some((s) => s.status === 'waiting'))
    return chime
  }

  watch(now, sessions) {
    const next = new Set(sessions.map(key)), live = new Map()
    for (const s of sessions) {
      if (this.known && !this.known.has(key(s)) && ['done', 'waiting', 'error'].includes(s.status) && now - s.since < NEWS) {
        this.queue.push({ key: key(s), due: s.status === 'waiting' ? s.since + SETTLE : 0, again: false })
      }
      if (s.status !== 'waiting') continue
      const r = this.reminded.get(key(s)) ?? { at: s.since, times: 0 }
      if (r.times < REMINDERS && now - r.at >= REMIND) {
        r.at = now
        r.times++
        if (this.known) this.queue.push({ key: key(s), due: 0, again: true })
      }
      live.set(key(s), r)
    }
    this.known = next
    this.reminded = live
  }

  interrupt(now, sessions, reveal) {
    const find = (k) => sessions.find((s) => key(s) === k)
    if (this.flash) {
      if (now < this.flash.until && find(this.flash.key)) return null
      this.flash = null // shown long enough, or answered meanwhile
      this.since = now
    }
    this.queue = this.queue.filter((q) => find(q.key))
    const i = this.queue.findIndex((q) => now >= q.due)
    if (i < 0) return null
    const [q] = this.queue.splice(i, 1), session = find(q.key)
    const text = session.status === 'done' ? session.answer : session.says
    const time = reveal && text ? Math.min(60_000, Math.max(12_000, 6_000 + text.length * 50)) : 8_000
    this.flash = { key: q.key, session, again: q.again, since: now, until: now + time }
    return session.status
  }

  turn(now, pages, waiting) {
    if (!this.hold && !pages.includes(this.page) && this.page !== 900 && now >= this.restUntil) return void Object.assign(this, { page: 100, since: now })
    if (this.hold || this.page === 900 || now < this.restUntil) return
    if (now - this.since < (TIME[this.page] ?? OTHER)) return
    // While someone waits, the sessions come back between any two pages; they never freeze the rest.
    if (waiting && this.page !== 100) {
      this.after = this.page
      this.page = 100
    } else {
      const from = this.page === 100 && this.after ? this.after : this.page
      this.after = 0
      this.page = pages[(pages.indexOf(from) + 1) % pages.length]
    }
    this.since = now
  }
}
