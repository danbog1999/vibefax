import { expect, test } from 'claude-code/testing'
import { clean, prose, wrap } from '../lib/clean.js'
import { LENGTH, demo } from '../lib/demo.js'
import { parsePulls, readPulls } from '../lib/github.js'
import { forecast, parseUsage, readLimits, reading, remember, resetTime } from '../lib/limits.js'
import { draw } from '../lib/pages.js'
import { seal } from '../lib/seal.js'
import { Show } from '../lib/show.js'
import { bars, count, isShown, newSession, place, readReplies, readSession, sortSessions } from '../lib/state.js'
import { svg } from '../lib/svg.js'
import { encode, pair } from '../lib/tv.js'
import { WORDS, age, running, when, words } from '../lib/words.js'

const NOW = new Date(2026, 11, 24, 21, 47, 12).getTime(), MIN = 60_000, HOUR = 60 * MIN
const hex = (s: string) => Uint8Array.from(s.match(/../g)!, (b) => parseInt(b, 16))
const text = (f: any) => Array.from({ length: f.h }, (_, r) => Array.from({ length: f.w }, (_, c) => f.at(r, c).ch).join('').trimEnd()).join('\n')

// ----- hostile text -----

test('text from a session cannot carry anything but ordinary one-cell characters', () => {
  const nasty = 'a\x1b]52;c;ZXZpbA==\x07b\x9b31mc\u202Ed\u200Be\u0301 ✅ 你好 👩‍🚀⏰ \uD800 \uE000 \uFFFF'
  const out = clean(nasty)
  for (const ch of out) expect(/[ -~\u00a1-\u052f\u1e00-\u1fff\u2010-\u25ff]/.test(ch)).toBe(true)
  expect(out.startsWith('a]52;c;ZXZpbA==b31mcdé √ ▪')).toBe(true)
})

test('the length is bounded, in the result and in the work', () => {
  expect(clean('x'.repeat(1e6), 160).length).toBe(160)
  expect(prose('['.repeat(1e6), 1200).length).toBe(1200)
  expect(prose('- '.repeat(5e5)).length <= 1200).toBe(true)
  expect(clean(undefined)).toBe('')
  expect(clean({ toString: () => 'x' })).toBe('x')
})

test('prose drops Markdown and keeps lines', () => {
  expect(prose('## Done\n\n\n**All** `24` tests [pass](https://x.y)\n\n| a | b |\n|---|---|\n```js\nx\n```\n- one')).toBe('Done\n\nAll 24 tests pass\n\n| a | b |\nx\n• one')
  expect(wrap('aa bb cccccccc d', 5)).toEqual(['aa bb', 'ccccc', 'ccc d'])
})

// ----- sessions -----

test('only the folder name is kept, on every system', () => {
  expect(place('/Users/jane/work/acme')).toEqual({ project: 'acme', kind: 'folder' })
  expect(place('C:\\Users\\jane\\work\\acme').project).toBe('acme')
  expect(place('/Users/jane/work/acme/.claude/worktrees/blue-fox')).toEqual({ project: 'acme', kind: 'folder', branch: 'blue-fox' })
  expect(place('/x/scratch-workspaces/1/2').kind).toBe('scratch')
  expect(place('/').project).toBe('')
})

test('a bad record is skipped or made harmless', () => {
  for (const bad of [null, 1, 'x', [], {}, { status: 'odd' }]) expect(readSession('a', bad, NOW)).toBe(null)
  const s = readSession('a', { status: 'working', since: NaN, seen: 1e300, tools: Infinity, pulse: [[1, NaN], 'x', [2, 3]], verb: 'x', agents: -4, context: '9', project: 'a\x1b[2J' }, NOW)!
  expect([s.since, s.seen, s.tools, s.verb, s.agents, s.context, s.project]).toEqual([0, NOW, 0, 'work', 0, 0, 'a[2J'])
  expect(s.pulse).toEqual([[2, 3]])
  expect(text(draw(view([s]), 91, 25)).includes('NaN')).toBe(false)
})

test('a silent session leaves the board, a closed one stays five minutes', () => {
  const at = (status: string, ago: number) => isShown({ status, seen: NOW - ago } as any, NOW)
  expect([at('working', 80_000), at('working', 100_000), at('ended', 4 * MIN), at('ended', 6 * MIN)]).toEqual([true, false, true, false])
})

test('who waits longest comes first, then the newest', () => {
  const s = (id: string, status: string, ago: number) => ({ id, status, since: NOW - ago }) as any
  expect(sortSessions([s('a', 'done', 5), s('b', 'waiting', 5), s('c', 'waiting', 50), s('d', 'working', 9), s('e', 'working', 1)]).map((x) => x.id).join('')).toBe('cbeda')
  expect(sortSessions(Array.from({ length: 200 }, (_, i) => s('' + i, 'idle', i))).length).toBe(50)
})

test('the strip counts tool calls and forgets after half an hour, today starts over at midnight', () => {
  let me: any = newSession('/x/acme', NOW)
  for (let i = 0; i < 3; i++) Object.assign(me, count(me, 'tools', NOW))
  expect([me.tools, me.pulse.length, bars(me.pulse, NOW, 12).at(-1)]).toEqual([3, 1, 3])
  Object.assign(me, count(me, 'tools', NOW + 3 * HOUR))
  expect([me.tools, me.pulse.length]).toEqual([1, 1])
})

test('replies older than a day are dropped', () => {
  expect(readReplies([{ at: NOW - 1, text: 'a' }, { at: NOW - 25 * HOUR, text: 'b' }, null, { at: NOW }], NOW).length).toBe(1)
  expect(readReplies('x', NOW)).toEqual([])
})

// ----- limits -----

test('odd percentages do not count', () => {
  expect(reading(NaN, null)).toBe(null)
  expect(reading('9' as any, null)).toBe(null)
  expect(reading(140, 'nonsense')).toEqual({ used: 100, resets: null })
  expect(readLimits({ at: 'x', seven_day: { used: Infinity }, models: [{ name: 'Opus', used: 5 }, { name: '', used: 5 }, null] }, NOW)).toEqual({ at: 0, five_hour: null, seven_day: null, models: [{ used: 5, resets: null, name: 'Opus' }] })
})

test('the forecast follows the pace of the last day', () => {
  const resets = NOW + 48 * HOUR, week = (used: number) => ({ used, resets })
  const steady = [[NOW - 26 * HOUR, 20], [NOW - 24 * HOUR, 22], [NOW - HOUR, 60]]
  expect(forecast(week(70), steady, NOW)).toEqual({ fullAt: NOW + 15 * HOUR, atReset: 100 })
  expect(forecast(week(34), [[NOW - 24 * HOUR, 22]], NOW)).toEqual({ fullAt: null, atReset: 58 })
  expect(forecast(week(34), [[NOW - HOUR, 22]], NOW)).toBe(null)
  expect(forecast(week(34), [], NOW)).toBe(null)
  expect(forecast(week(34), 'odd' as any, NOW)).toBe(null)
  expect(forecast({ used: 10, resets: NOW + 7 * 24 * HOUR - 10 * HOUR }, [], NOW)).toEqual({ fullAt: NOW + 90 * HOUR, atReset: 100 })
  expect(forecast({ used: 34, resets: NOW - 1 }, steady, NOW)).toBe(null)
})

test('history keeps a point each quarter of an hour for two days', () => {
  let h: any = []
  for (let t = NOW - 60 * HOUR; t <= NOW; t += 5 * MIN) h = remember(h, 1, t)
  expect(h.length <= 193 && h.length > 185).toBe(true)
})

test('claude /usage is read as it prints', () => {
  const out = parseUsage('Current session: 12% used · resets 11pm (Europe/Belgrade)\nCurrent week (all models): 77% used · resets Dec 27 at 8am (Europe/Belgrade)\nCurrent week (Fable): 57.5% used · resets Jan 2 at 8:30am (Europe/Belgrade)\nWhat: 9% used', NOW)!
  expect(out.five_hour).toEqual({ used: 12, resets: new Date(2026, 11, 24, 23).getTime() })
  expect(out.seven_day).toEqual({ used: 77, resets: new Date(2026, 11, 27, 8).getTime() })
  expect(out.models).toEqual([{ used: 57.5, resets: new Date(2027, 0, 2, 8, 30).getTime(), name: 'Fable' }])
  expect(parseUsage('no limits here', NOW)).toBe(null)
  expect(resetTime('soon', NOW)).toBe(null)
  expect(resetTime('12am', NOW)).toBe(new Date(2026, 11, 25).getTime())
  expect(resetTime('Dec 31 at 12pm', new Date(2026, 11, 31, 9).getTime())).toBe(new Date(2026, 11, 31, 12).getTime())
})

// ----- GitHub -----

test('pull requests get one plain state each', () => {
  const pr = (o: any) => ({ number: 1, isDraft: false, reviewDecision: null, repository: { name: 'a' }, commits: { nodes: [{ commit: { statusCheckRollup: o.s ? { state: o.s } : null } }] }, ...o })
  const nodes = [pr({ isDraft: true }), pr({ s: 'FAILURE' }), pr({ reviewDecision: 'CHANGES_REQUESTED', s: 'SUCCESS' }), pr({ s: 'PENDING' }), pr({ reviewDecision: 'APPROVED' }), pr({}), {}]
  const out = parsePulls(JSON.stringify({ data: { mine: { nodes }, review: { issueCount: 2 } } }))!
  expect(out.mine.map((p) => p.state)).toEqual(['draft', 'failed', 'changes', 'running', 'approved', 'review'])
  expect(parsePulls('<html>')).toBe(null)
  expect(parsePulls('{"errors":[]}')).toBe(null)
  expect(readPulls({ review: 1e9, mine: [{ number: 'x' }], error: 'evil' }, NOW)).toEqual({ at: 0, review: 999, mine: [], error: null })
})

// ----- the director -----

const session = (id: string, status: string, since = NOW, over = {}) => ({ ...readSession(id, { status, since, seen: since, project: id, prompt: 'p', answer: 'a', says: 's' }, NOW + 9 * HOUR), ...over })!

test('P888 interrupts for news, not for history', () => {
  const show = new Show(), pages = [100, 200, 300]
  expect(show.step(NOW, [session('a', 'done')], pages, true)).toBe(null) // was already so when the board opened
  expect(show.step(NOW + 1000, [session('a', 'done'), session('b', 'done', NOW + 1000)], pages, true)).toBe('done')
  expect(show.flash!.session.id).toBe('b')
  show.step(NOW + 14_000, [session('b', 'done', NOW + 1000)], pages, true)
  expect(show.flash).toBe(null)
})

test('a permission prompt gets four seconds to answer itself, and P888 leaves when it is answered', () => {
  const show = new Show(), wait = [session('a', 'waiting', NOW + 1000)]
  show.step(NOW, [session('a', 'working')], [100], false)
  expect(show.step(NOW + 1000, wait, [100], false)).toBe(null)
  expect(show.step(NOW + 5000, wait, [100], false)).toBe('waiting')
  show.step(NOW + 6000, [session('a', 'working', NOW + 6000)], [100], false)
  expect(show.flash).toBe(null)
})

test('someone still waiting is mentioned every ten minutes, three times', () => {
  const show = new Show()
  let again = 0
  for (let t = 0; t < 60 * MIN; t += 1000) if (show.step(NOW + t, [session('a', 'waiting')], [100], false) && show.flash!.again) again++
  expect(again).toBe(3)
})

test('pages turn by themselves, also while someone waits, and stay when held', () => {
  const seen = (sessions: any[], hold = false) => {
    const show = new Show(), pages: number[] = []
    show.hold = hold
    for (let t = 0; t < 4 * MIN; t += 1000) {
      show.step(NOW + t, sessions, [100, 200, 300, 400], false)
      if (pages.at(-1) !== show.page) pages.push(show.page)
    }
    return pages.slice(0, 7).join(' ')
  }
  expect(seen([])).toBe('100 200 300 400 100 200 300')
  expect(seen([session('a', 'waiting', NOW - HOUR)])).toBe('100 200 100 300 100 400 100')
  expect(seen([session('a', 'error', NOW - HOUR)])).toBe('100 200 300 400 100 200 300')
  expect(seen([], true)).toBe('100')
  const empty = new Show() // a page that has nothing yet stays too, first for the reader and then while held
  empty.go(400, NOW)
  empty.hold = true
  for (let t = 0; t < 4 * MIN; t += 1000) empty.step(NOW + t, [], [100, 200, 300], false)
  expect(empty.page).toBe(400)
  empty.hold = false
  empty.step(NOW + 4 * MIN, [], [100, 200, 300], false)
  expect(empty.page).toBe(100)
})

// ----- the pages -----

const setup = { r: false, s: true, n: true, g: false, m: false, tv: null, errors: ['usage'] }
const view = (sessions: any[], over: any = {}): any => ({ ...demo(8000, NOW), demo: false, beat: 0, lang: 'en', hold: false, pages: [100, 200, 300, 400], setup, sessions, ...over })

test('every second of the demo draws on every size, in every language, with plain characters only', () => {
  for (const [w, h] of [[40, 8], [76, 11], [80, 23], [91, 25], [120, 39], [240, 60]]) {
    for (const lang of Object.keys(WORDS)) {
      for (let t = 0; t < LENGTH; t += 1000) {
        const f = draw({ ...view([]), ...demo(t, NOW), lang, beat: t / 1000 }, w!, h!)
        for (let i = 0; i < f.cells.length; i += 3) {
          const c = f.cells[i]!
          if (!(c >= 32 && c < 0x2600) || (c > 126 && c < 161)) throw new Error(`U+${c.toString(16)} at ${i / 3} of ${w}x${h}`)
        }
        expect(/undefined|NaN|\[object/.test(text(f))).toBe(false)
      }
    }
  }
})

test('prompts and replies are blocks until revealed, on every page', () => {
  const secret = [session('acme', 'done', NOW, { prompt: 'SECRETWORD', answer: 'SECRETWORD', says: 'SECRETWORD' }), session('b', 'working', NOW, { says: 'SECRETWORD' })]
  for (const page of [100, 400, 888]) {
    const v = view(secret, { page: page === 888 ? 100 : page, replies: [{ project: 'a', at: NOW, text: 'SECRETWORD' }], flash: page === 888 ? { session: secret[0], since: NOW, until: NOW + 9000, again: false } : null })
    expect(text(draw({ ...v, reveal: false }, 91, 25)).includes('SECRETWORD')).toBe(false)
    expect(text(draw({ ...v, reveal: true }, 91, 25)).includes('SECRETWORD')).toBe(true)
  }
})

test('the picture for the Desktop app stays far under the limit and carries no markup from a session', () => {
  const s = session('a', 'working', NOW, { says: '</text><script>alert(1)</script>&amp;' })
  const out = svg(draw(view([s], { reveal: true }), 91, 25))
  expect(out.includes('<script')).toBe(false)
  for (let t = 0; t < LENGTH; t += 1000) expect(svg(draw({ ...view([]), ...demo(t, NOW) }, 91, 25)).length < 60_000).toBe(true)
})

test('many sessions fit, with the rest counted', () => {
  const list = Array.from({ length: 50 }, (_, i) => session('s' + i, 'working'))
  expect(/and \d+ more/.test(text(draw(view(list), 91, 25)))).toBe(true)
})

test('low windows keep their words apart, and closed sessions leave no lone full stop', () => {
  for (const [w, h] of [[50, 8], [60, 17], [96, 8]] as const) {
    const lines = (over: any) => text(draw(view([session('acme', 'waiting')], over), w, h)).split('\n')
    const page = lines({ page: 900 }), news = lines({ flash: { session: session('acme', 'waiting'), since: NOW, until: NOW + 8000, again: false } })
    expect(page.at(-2)).toMatch(/^ {1,2}100 SESSIONS {3}200 LIMITS {3}300 GITHUB/)
    expect(news.join('\n')).toMatch(/acme wants your permission/)
  }
  expect(text(draw(view([session('acme', 'ended')]), 91, 25)).split('\n').some((l) => l.trim() === '.')).toBe(false)
})

test('every language has the same words, and the setup page has room for them', () => {
  const keys = (o: any, at = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? keys(v, `${at}.${k}`) : [`${at}.${k}:${Array.isArray(v) ? v.length : typeof v}`])).sort()
  for (const [lang, w] of Object.entries(WORDS)) {
    expect([lang, ...keys(w)]).toEqual([lang, ...keys(WORDS.en)])
    const { claude, usage, ...github } = w.errors, tooLong = (lines: string[], room: number) => lines.filter((l) => l.length > room)
    expect(tooLong([...Object.values(w.setup.rows).map((r: any) => r[1]), w.setup.tvOff, claude, usage], 50)).toEqual([]) // at 80 columns
    expect(tooLong([...Object.values(github), ...w.github.off] as string[], 76)).toEqual([])
  }
  expect(words('xx')).toBe(WORDS.en)
})

test('times read naturally', () => {
  const w = words('en'), sr = words('sr')
  expect([30_000, 5 * MIN, 59.6 * MIN, 130 * MIN, 50 * HOUR].map((ms) => age(ms, w)).join()).toBe('just now,5 min,1 h,2 h 10 min,2 days')
  expect([7000, 760_000, 3_725_000].map(running).join()).toBe('0:07,12:40,1:02:05')
  expect(when(new Date(2026, 11, 25, 14, 10).getTime(), NOW, w)).toBe('tomorrow around 14:00')
  expect(when(new Date(2026, 11, 26, 0, 10).getTime(), NOW, w)).toBe('tomorrow around midnight')
  expect(when(new Date(2026, 11, 27, 9).getTime(), NOW, sr)).toBe('u nedelju oko 9 h')
})

// ----- the TV -----

test('the seal matches the example in RFC 8439', () => {
  const plain = new TextEncoder().encode("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.")
  const key = Uint8Array.from({ length: 32 }, (_, i) => 0x80 + i)
  const out = seal(key, hex('070000004041424344454647'), plain, hex('50515253c0c1c2c3c4c5c6c7'))
  expect(Array.from(out.slice(-16), (b) => b.toString(16).padStart(2, '0')).join('')).toBe('1ae10b594f09e26a7e902ecbd0600691')
  expect(Array.from(out.slice(0, 8), (b) => b.toString(16).padStart(2, '0')).join('')).toBe('d31a8d34648e60db')
})

test('the frame goes out as short runs', () => {
  const f = draw(view([]), 91, 25), rows = encode(f)
  expect(rows.map((r) => r.map((x: any) => x[0]).join('').length)).toEqual(Array(25).fill(91))
  expect(JSON.stringify(rows).length < 12_000).toBe(true)
})

test('pairing takes the line as people type it', async () => {
  const [a, b, c] = await Promise.all(['192.168.1.20 K7QM-2XPA-9RTC-HW4N', '  Pi.local:9000   k7qm2xpa9rtchw4n ', '[fe80::1] K7QM-2XPA-9RTC-HWIO'].map(pair))
  expect([a!.address, b!.address, c!.address]).toEqual(['192.168.1.20:8100', 'pi.local:9000', '[fe80::1]:8100'])
  expect(a!.key).toBe(b!.key)
  expect(a!.key === c!.key || a!.from === b!.from).toBe(false)
  for (const bad of ['', 'host', 'host SHORT', 'http://host/ K7QM-2XPA-9RTC-HW4N', 'user@host K7QM-2XPA-9RTC-HW4N', 'host/path K7QM-2XPA-9RTC-HW4N', 'host:99999 K7QM-2XPA-9RTC-HW4N']) expect(await pair(bad)).toBe(null)
})
