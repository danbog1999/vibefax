// The pages: from what is known now (`v`) to a grid of cells. Nothing here talks to Claude Code.
import { fit, wrap } from './clean.js'
import { BLACK, BLUE, CYAN, Frame, GREEN, GREY, MAGENTA, RED, WHITE, YELLOW, bigWidth } from './mosaic.js'
import { bars, countStates, dayOf } from './state.js'
import { WORDS, age, nextLang, running, when, words } from './words.js'

const HUE = { 100: RED, 200: GREEN, 300: MAGENTA, 400: YELLOW, 900: CYAN }
const MOOD = { waiting: YELLOW, working: CYAN, done: GREEN, idle: WHITE, none: WHITE }
const TONE = { waiting: YELLOW, working: CYAN, done: GREEN, error: RED }
const DRAW = { 100: sessions, 200: limits, 300: github, 400: replies, 900: setup }
const FRESH = 15 * 60_000, STALE = 30 * 60_000

export function draw(v, w, h) {
  const f = new Frame(w, h), t = words(v.lang), wide = Math.min(w, 100)
  const p = { f, v, t, x: Math.floor((w - wide) / 2), wide, on: v.beat % 2 === 0, tight: h < 16, bottom: h - 2 }
  p.end = p.x + wide - 2
  p.states = countStates(v.sessions)
  header(p)
  if (v.flash) flash(p)
  else DRAW[v.page](p)
  footer(p)
  return f
}

const two = (n) => String(n).padStart(2, '0')
const clock = (d) => `${two(d.getHours())}:${two(d.getMinutes())}`
export const name = (s, t) => (s.kind === 'scratch' ? t.scratch : s.project || t.unknown)
const hide = (v, text) => (v.reveal ? text : text.replace(/\S/g, '▒'))
const doing = (s, t) => (s.agents ? t.verbs.agents(s.agents) : t.verbs[s.verb])
const phrase = (s, t) => (s.status === 'waiting' ? t.asks[s.why] : s.status === 'working' ? doing(s, t) : t.states[s.status])

function header({ f, v, t, x, end }) {
  const d = new Date(v.now)
  f.text(0, x + 1, 'P' + (v.flash ? 888 : v.page))
  let c = f.text(0, x + 7, 'VIBEFAX', YELLOW) + 2
  if (v.demo) c = f.text(0, c, ` ${t.demo} `, BLACK, CYAN) + 1
  if (v.hold) f.text(0, c, ` ${t.hold} `, WHITE, RED)
  // A calm TV gets a new picture every ten seconds, so its clock shows no seconds.
  f.right(0, end, `${t.date(t.days[d.getDay()], d.getDate(), t.months[d.getMonth()])}  ${clock(d)}${v.calm ? '' : ':' + two(d.getSeconds())}`)
}

function footer(p) {
  const { f, v, t, x, end, bottom } = p
  let c = x + 1
  for (const page of v.pages) {
    const now = page === v.page && !v.flash
    c = f.text(bottom, c, ` ${page} ${t.pages[page]} `, now ? BLACK : HUE[page], now ? HUE[page] : undefined) + 1
  }
  f.text(bottom + 1, x + 1, ` ${t.news} `, BLACK, MOOD[p.states.mood])
  const items = news(p)
  if (!items.length) return void f.text(bottom + 1, x + t.news.length + 5, t.news_.none, WHITE)
  const [hue, who, what] = items[Math.floor(v.now / 4000) % items.length]
  c = f.text(bottom + 1, x + t.news.length + 5, who, hue)
  f.text(bottom + 1, c + 1, what, WHITE, undefined, Math.max(1, end - c))
}

function news({ v, t }) {
  const out = []
  for (const s of v.sessions) {
    if (s.status === 'waiting') out.push([YELLOW, name(s, t), phrase(s, t).toLowerCase()])
    if (s.status === 'error') out.push([RED, name(s, t), t.news_.error])
    if (s.status === 'working') out.push([CYAN, name(s, t), t.news_.working(doing(s, t).toLowerCase())])
    if (s.status === 'done' && v.now - s.since < 3_600_000) out.push([GREEN, name(s, t), t.news_.done])
  }
  for (const l of v.limits.windows.filter((l) => l.kind !== 'five_hour')) {
    const full = l.forecast?.fullAt
    out.push([full ? YELLOW : CYAN, t.news_.limit(l.name || t.news_.all), `${Math.round(l.used)}%` + (full ? `, ${t.outlook.short(when(full, v.now, t))}` : '')])
  }
  if (v.github.review) out.push([MAGENTA, 'GitHub', t.github.news(v.github.review)])
  return out
}

// The page title: big letters on a blue band, a few words at its right. Returns the first free row.
function band({ f, t, x, wide, end, tight }, title, hue, notes = []) {
  if (tight) {
    f.fill(1, 0, f.w, 1, BLUE)
    f.text(1, x + 2, title, hue, BLUE)
    if (notes[0]) f.right(1, end, notes.at(-1), WHITE, BLUE)
    return 2
  }
  f.fill(1, 0, f.w, 5, BLUE)
  const sx = bigWidth(title, 2) + 4 <= wide ? 2 : 1
  const free = wide - f.big(2, x + 2, title, hue, BLUE, sx) - 6
  notes.forEach((n, i) => n.length <= free && f.right(2 + i, end, n, i ? YELLOW : WHITE, BLUE))
  return 6
}

// ----- P100 -----

function sessions(p) {
  const { f, v, t, x, wide, bottom, states, tight } = p
  const today = v.sessions.filter((s) => s.day === dayOf(v.now)).reduce((a, s) => ({ tools: a.tools + s.tools, prompts: a.prompts + s.prompts }), v.today)
  let row = band(p, t.head[states.mood](states[states.mood]), MOOD[states.mood], [t.today, t.calls(today.tools), t.prompts(today.prompts)])
  if (!v.sessions.length) return void wrap(v.off ? t.off : t.empty, wide - 4).forEach((line, i) => f.text(row + 1 + i, x + 2, line))
  if (!tight) f.text(row++, x + 2, t.also(states))
  if (!tight) row++
  const room = bottom - row, n = v.sessions.length, both = !tight && n * 2 <= room, step = both ? (n * 3 <= room ? 3 : 2) : 1
  const fits = Math.floor(room / step), more = n > fits ? n - fits + 1 : 0
  for (const s of more ? v.sessions.slice(0, fits - 1) : v.sessions) {
    session(p, row, s, both)
    row += step
  }
  if (more) f.text(row, x + 14, t.more(more), GREY)
}

function session({ f, v, t, x, wide, end, on }, row, s, both) {
  const tag = ` ${t.tags[s.status]} `.padEnd(12), fresh = s.status === 'done' && v.now - s.since < FRESH
  if (s.status === 'working') f.text(row, x + 1, (on ? ' ● ' : '   ') + t.tags.working.padEnd(9), WHITE, RED)
  else if (s.status === 'waiting') f.text(row, x + 1, tag, on ? BLACK : YELLOW, on ? YELLOW : BLACK)
  else if (s.status === 'error') f.text(row, x + 1, tag, WHITE, RED)
  else if (fresh) f.text(row, x + 1, tag, BLACK, GREEN)
  else f.text(row, x + 1, tag, s.status === 'done' ? GREEN : GREY)

  const tone = TONE[s.status] ?? GREY, live = s.status === 'working' || s.status === 'waiting', ms = v.now - s.since
  const time = s.status === 'working' ? running(ms) : age(ms, t), mid = x + 14 + (wide < 90 ? 18 : 24)
  f.text(row, x + 14, name(s, t), s.status === 'ended' ? GREY : WHITE, undefined, mid - x - 15)
  f.text(row, mid, phrase(s, t), tone, undefined, end - time.length - 1 - mid)
  f.right(row, end, time, live ? WHITE : GREY)
  if (!both || s.status === 'ended' || s.status === 'idle') return

  f.bars(row + 1, x + 1, bars(s.pulse, v.now, 12), tone)
  let c = x + 14
  const note = [s.branch, s.context >= 70 && t.context(s.context)].filter(Boolean).join('  ')
  if (note) c = f.text(row + 1, c, note, GREY, undefined, 34) + 2
  const text = s.status !== 'done' && s.says ? s.says : s.prompt && `“${s.prompt}”`
  if (text) f.text(row + 1, c, hide(v, fit(text, end - c)), v.reveal ? (s.says && s.status !== 'done' ? WHITE : CYAN) : GREY)
}

// ----- P200 -----

const SKY = {
  sun: ['  \\ │ /  ', '   ▄█▄   ', '─ █████ ─', '   ▀█▀   ', '  / │ \\  '],
  cloud: ['         ', '  ▄▄██▄  ', '▄███████▄', '▀▀▀▀▀▀▀▀▀', '         '],
  storm: ['  ▄▄██▄  ', '▄███████▄', '▀▀▀▀▀▀▀▀▀', '   ▞ ▞   ', '  ▞ ▞    '],
  fog: ['─────────', '  ─────  ', '─────────', '  ─────  ', '─────────'],
}

function limits(p) {
  const { f, v, t, x, wide, end, bottom, tight } = p, all = v.limits.windows
  const sky = outlook(all, v.now, t)
  let row = band(p, t.limits.title, CYAN, tight ? [t.limits.sub] : [])
  if (!all.length) return void f.text(row + 1, x + 2, t.limits.none, WHITE, undefined, wide - 4)
  if (!tight) {
    // The weather sits on the title band, the forecast in words right under it.
    SKY[sky.kind].forEach((line, i) => f.text(1 + i, end - 10, line, sky.kind === 'sun' || (sky.kind === 'storm' && i > 2) ? YELLOW : WHITE, BLUE))
    f.text(row, x + 2, sky.text, sky.kind === 'storm' ? YELLOW : WHITE, undefined, wide - 4)
    row += 2
  }
  const large = !tight && row + all.length * 5 - 1 <= bottom
  for (const l of all) {
    if (row >= bottom) break
    const over = l.resets && l.resets <= v.now, used = over ? 0 : Math.round(l.used)
    const hue = used >= 90 ? RED : used >= 70 ? YELLOW : used >= 40 ? CYAN : GREEN
    const title = l.kind === 'model' ? t.limits.model(l.name) : t.limits[l.kind], d = new Date(l.resets ?? 0)
    const until = over ? t.limits.fresh : l.resets ? t.limits.until((dayOf(l.resets) === dayOf(v.now) ? '' : t.days[d.getDay()] + ' ') + clock(d)) : ''
    if (large) {
      const c = f.text(row, x + 2, title) + 2
      f.text(row, c, until, GREY)
      if (l.forecast?.fullAt && l !== sky.about) f.right(row, end, fit(t.outlook.short(when(l.forecast.fullAt, v.now, t)), end - c - until.length), YELLOW)
      const n = f.big(row + 1, x + 2, `${used}%`, hue)
      f.meter(row + 2, x + n + 5, wide - n - 8, used / 100, hue)
      row += 5
    } else {
      f.text(row, x + 2, title, WHITE, undefined, 26)
      f.right(row, x + 34, `${used}%`, hue)
      f.meter(row, x + 36, Math.max(4, wide - 56), used / 100, hue, 1)
      f.right(row, end, until, GREY)
      row += tight ? 1 : 2
    }
  }
  if (row >= bottom) return
  if (v.now - v.limits.at > STALE) f.text(bottom - 1, x + 2, t.limits.age(age(v.now - v.limits.at, t)), GREY)
  else if (!v.limits.models && !tight) f.text(bottom - 1, x + 2, t.limits.more, GREY)
}

function outlook(all, now, t) {
  const weekly = all.filter((l) => l.kind !== 'five_hour' && l.forecast)
  const first = weekly.filter((l) => l.forecast.fullAt).sort((a, b) => a.forecast.fullAt - b.forecast.fullAt)[0]
  if (first) return { kind: 'storm', about: first, text: t.outlook.storm(first.name || t.outlook.week, when(first.forecast.fullAt, now, t)) }
  if (!weekly.length) return { kind: 'fog', text: t.outlook.fog }
  const top = Math.max(...weekly.map((l) => l.forecast.atReset))
  return top >= 75 ? { kind: 'cloud', text: t.outlook.cloud(top) } : { kind: 'sun', text: t.outlook.sun(top) }
}

// ----- P300 -----

const PULL = { draft: GREY, failed: RED, changes: YELLOW, running: CYAN, approved: GREEN, review: GREY }

function github(p) {
  const { f, v, t, x, wide, end, bottom, tight } = p, g = v.github
  let row = band(p, 'GITHUB', MAGENTA, [t.github.sub])
  if (!tight) row++
  if (!g.on) return void t.github.off.forEach((line, i) => f.text(row + i, x + 2, line, i ? GREY : WHITE, undefined, wide - 4))
  if (g.error) f.text(row++, x + 2, t.errors[g.error], RED, undefined, wide - 4)
  if (!g.at) return void (g.error || f.text(row, x + 2, t.github.wait, GREY))
  if (g.review && !tight) {
    const n = f.big(row, x + 2, String(g.review), YELLOW)
    f.text(row + 2, x + n + 5, t.github.review(g.review))
    row += 5
  } else {
    f.text(row, x + 2, g.review ? `${g.review} ${t.github.review(g.review)}` : t.github.none, g.review ? YELLOW : WHITE)
    row += tight ? 1 : 2
  }
  f.text(row++, x + 2, t.github.mine, YELLOW)
  if (!g.mine.length) f.text(row, x + 2, t.github.empty, GREY)
  for (const pr of g.mine) {
    if (row >= bottom) break
    const what = t.github.states[pr.state]
    f.text(row, x + 2, '■', PULL[pr.state])
    f.text(row, x + 4, `${pr.repo} #${pr.number}`, WHITE, undefined, wide - what.length - 9)
    f.right(row++, end, what, PULL[pr.state])
  }
  if (row < bottom - 1 && v.now - g.at > STALE) f.text(bottom - 1, x + 2, t.github.age(age(v.now - g.at, t)), GREY)
}

// ----- P400 -----

function replies(p) {
  const { f, v, t, x, wide, bottom, tight } = p
  let row = band(p, t.replies.title, GREEN, [t.replies.sub])
  if (!tight) row++
  if (!v.replies.length) f.text(row, x + 2, t.replies.none)
  for (const r of v.replies) {
    const lines = wrap(r.text.replaceAll('\n', ' '), wide - 17), shown = lines.slice(0, tight ? 1 : 2)
    if (row + shown.length + (tight ? 0 : 1) > bottom) break
    if (lines.length > shown.length) shown.push(fit(shown.pop() + ' …', wide - 17))
    f.text(row, x + 2, age(v.now - r.at, t), GREEN, undefined, 11)
    if (!tight) f.text(row++, x + 14, name(r, t))
    for (const line of shown) f.text(row++, x + 14, hide(v, line), v.reveal ? WHITE : GREY)
    if (!tight) row++
  }
}

// ----- P888 -----

function flash(p) {
  const { f, v, t, x, wide, end, on, bottom, tight } = p, { session: s, since, until, again } = v.flash
  const word = t.flash[s.status], hue = TONE[s.status], blink = s.status === 'waiting' && on, height = tight ? 5 : 9
  const sx = !tight && bigWidth(word, 4) <= wide ? 4 : 2, sy = tight ? 1 : 2, c = Math.floor((f.w - bigWidth(word, sx)) / 2)
  if (blink) f.fill(1, 0, f.w, height, YELLOW)
  f.big(tight ? 1 : 2, c, word, blink ? BLACK : hue, blink ? YELLOW : undefined, sx, sy)
  if (s.status === 'done' && v.now - since < 5_000) confetti(f, height, v.beat)

  let row = height + (tight ? 0 : 2)
  const who = name(s, t), title = again ? t.flash.again(who, age(v.now - s.since, t)) : (t.flash.says[s.status] ?? t.flash.says[s.why])(who)
  f.text(row++, x + 2, title, WHITE, undefined, wide - 4)
  if (s.prompt && row < bottom) f.text(row++, x + 2, hide(v, fit(`“${s.prompt}”`, wide - 4)), v.reveal ? CYAN : GREY)
  if (!tight) row++
  const text = s.status === 'done' ? s.answer : s.says, room = bottom - 1 - row, part = Math.min(1, Math.max(0, (v.now - since) / (until - since)))
  if (text && room > 0) {
    // A long answer turns its own pages while the bar below runs out.
    const lines = wrap(text, wide - 4), n = Math.ceil(lines.length / room), i = v.reveal ? Math.min(n - 1, Math.floor(part * n)) : 0
    lines.slice(i * room, (i + 1) * room).forEach((line, r) => f.text(row + r, x + 2, hide(v, line), v.reveal ? WHITE : GREY))
    if (n > 1 && v.reveal) f.right(row - 1, end, `${i + 1}/${n}`, YELLOW)
  }
  if (row >= bottom) return // a very low window keeps the words
  for (let i = 0; i < Math.round((1 - part) * (wide - 4)); i++) f.put(bottom - 1, x + 2 + i, '▄', hue)
  if (v.queue) f.right(bottom - 1, end, ` ${t.flash.queue(v.queue)} `, GREY)
}

function confetti(f, height, beat) {
  // mulberry32: small, and it does not fall into stripes
  let a = (beat * 0x9e3779b9) | 0
  const rnd = (n) => {
    a = (a + 0x6d2b79f5) | 0
    let z = Math.imul(a ^ (a >>> 15), 1 | a)
    z = (z + Math.imul(z ^ (z >>> 7), 61 | z)) ^ z
    return Math.floor((((z ^ (z >>> 14)) >>> 0) / 4294967296) * n)
  }
  for (let i = 0; i < f.w; i++) {
    const row = 1 + rnd(height - 1), col = rnd(f.w), ch = '▘▗▞▀▪'[rnd(5)], hue = [RED, GREEN, YELLOW, CYAN, MAGENTA, WHITE][rnd(6)]
    if (f.at(row, col).ch === ' ') f.put(row, col, ch, hue)
  }
}

// ----- P900 -----

function setup(p) {
  const { f, v, t, x, wide, bottom, tight } = p, w = t.setup
  let row = band(p, w.title, CYAN, [w.sub])
  if (!tight) row++
  for (const [key, [label, about]] of Object.entries(w.rows)) {
    if (row >= bottom) return
    const on = v.setup[key], state = key === 'l' ? v.lang.toUpperCase() : on ? w.on : w.off
    f.text(row, x + 2, ` ${key} `, BLACK, CYAN)
    f.text(row, x + 7, label)
    f.text(row, x + 23, state, on || key === 'l' ? GREEN : GREY)
    f.text(row++, x + 28, key === 'l' ? `${about} ${WORDS[nextLang(v.lang)].name}` : about, GREY, undefined, wide - 30)
  }
  if (!tight) row++
  if (row >= bottom) return
  f.text(row, x + 7, w.tv)
  const tv = v.setup.tv
  f.text(row, x + 28, !tv ? w.tvOff : tv.error ? w.tvBad(tv.address, t.tv[tv.error]) : w.tvOn(tv.address), !tv ? GREY : tv.error ? RED : GREEN, undefined, wide - 30)
  for (const e of v.setup.errors ?? []) if (++row < bottom) f.text(row, x + 28, t.errors[e], RED, undefined, wide - 30)
}
