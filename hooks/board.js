// The file that talks to Claude Code. Every session that loads the plugin runs a copy:
// it writes a small record about itself to the plugin's private store, and whichever session
// has the board open reads all the records and draws them.
import { clean, prose } from '../lib/clean.js'
import { LENGTH, demo } from '../lib/demo.js'
import { ARGS, parsePulls, readPulls } from '../lib/github.js'
import { forecast, parseUsage, readLimits, reading, remember } from '../lib/limits.js'
import { draw, name } from '../lib/pages.js'
import { Show } from '../lib/show.js'
import { FORGET_AFTER, count, dayOf, isShown, newSession, readReplies, readSession, sortSessions, verbOf } from '../lib/state.js'
import { svg } from '../lib/svg.js'
import { encode, pair, send } from '../lib/tv.js'
import { WORDS, nextLang, words } from '../lib/words.js'

const PANE = 'vibefax'
const HEARTBEAT = 30_000, LEASE = 15_000
const ASLEEP = 10 * 60_000 // a prompt nobody answers for this long no longer keeps the TV on
const EVERY = { github: 5 * 60_000, models: 10 * 60_000 }
const QUIET = (hour) => hour >= 23 || hour < 8 // no chime at night
const PREFS = { lang: 'en', reveal: false, sound: true, nudge: true, github: false, models: false, tv: null }
const TOGGLES = { r: 'reveal', s: 'sound', n: 'nudge', g: 'github', m: 'models' }
const HOME = { g: 300, m: 200 } // the page that shows what the key did
const CHIME = { done: 'sounds/done.wav', waiting: 'sounds/your-move.wav', error: 'sounds/oh-no.wav' }
const WAITS = { 'permission prompt': 'permission', 'sandbox request': 'permission', 'worker request': 'permission', 'input needed': 'question', 'goal proposal': 'plan' }
const ASKING = { AskUserQuestion: 'question', ExitPlanMode: 'plan' }
// <task-notification> and the like: turns the engine starts itself
const NOTE = /^\s*<((system|bash|local-command)-[a-z]+|[a-z-]+-(notification|message|event|task|payload|loop|loop-dynamic))[ >]/

// This session
let id = '', me = null, onScreen = false, dirty = false, wrote = 0
let busy = false, asking = null, result = null, hearing = false, typedArgs = ''
const helpers = new Set()
// The board
let open = false, demoFrom = 0, beat = 0, lastTick = 0, gap = 0, graceUntil = 0, ticking = false
let show = new Show(), data = null, nudged
// Work one session does for all: GitHub, model limits, the TV
let leader = false, renewed = 0, sending = false, lastSent = 0, sentReveal = null, tvError = null
let tvShow = new Show(), link = {}
const tried = { github: 0, models: 0 }

const set = (change) => {
  if (!me) return
  Object.assign(me, change)
  dirty = true
}
const become = (status, now, change = {}) => set({ ...change, ...(me?.status === status ? {} : { status, since: now }) })

// ----- the store -----

const isOff = async ($) => (await $.store.get('off')) === true
const info = async ($) => { try { return await $.session.info() } catch { return null } } // null: a Claude Code from before this call

async function update($, key, change) {
  if (key !== 'prefs' && (await isOff($))) return false
  for (let i = 0; i < 5; i++) {
    try {
      const { value, version } = await $.store.get(key, { isVersioned: true })
      const next = change(value)
      if (next === undefined || (await $.store.set(key, next, { ifVersion: version })).isSet) return true
    } catch {
      await $.clock.sleep(40 * (i + 1)) // another session holds the file
    }
  }
  return false
}

const readPrefs = (raw) => {
  const p = { ...PREFS }
  for (const k of Object.values(TOGGLES)) if (typeof raw?.[k] === 'boolean') p[k] = raw[k]
  if (Object.hasOwn(WORDS, String(raw?.lang))) p.lang = raw.lang
  const { address, key, from } = raw?.tv ?? {}
  if ([address, key, from].every((x) => typeof x === 'string')) p.tv = { address, key, from }
  return p
}

async function load($, now) {
  const raw = {}
  for (const key of await $.store.keys()) raw[key] = await $.store.get(key)
  const prefs = readPrefs(raw.prefs), slack = now < graceUntil ? gap : 0
  const sessions = Object.entries(raw).filter(([k]) => k.startsWith('s:')).map(([k, v]) => readSession(k.slice(2), v, now)).filter((s) => s && isShown(s, now - slack))
  const l = readLimits(raw.limits, now), windows = []
  const add = (kind, w, key) => w && windows.push({ ...w, kind, forecast: key ? forecast(w, raw['h:' + key], l.at) : null })
  add('five_hour', l.five_hour)
  add('seven_day', l.seven_day, 'week')
  if (prefs.models) for (const m of l.models) add('model', m, m.name)
  return {
    off: raw.off === true, prefs, sessions: sortSessions(sessions), limits: { at: l.at, windows, models: prefs.models },
    github: { on: prefs.github, ...readPulls(raw.github, now) }, replies: readReplies(raw.replies, now),
    today: raw.today?.day === dayOf(now) ? { tools: Number(raw.today.tools) || 0, prompts: Number(raw.today.prompts) || 0 } : { tools: 0, prompts: 0 },
    usageError: typeof raw.usageError === 'string' ? raw.usageError : null, tvError: typeof raw.tvError === 'string' ? raw.tvError : null,
  }
}

async function save($, now) {
  if (!me?.prompt || !onScreen || (!dirty && now - wrote < HEARTBEAT)) return
  if (await isOff($)) return void (dirty = true) // to be written as soon as it is on again
  dirty = false
  wrote = now
  try {
    await $.store.set('s:' + id, { ...me, seen: now })
  } catch {
    dirty = true
  }
}

async function saveLimits($, now, found) {
  await update($, 'limits', (old) => ({ ...old, ...found, at: now }))
  const points = [['week', found.seven_day], ...(found.models ?? []).map((m) => [m.name, m])]
  for (const [name, w] of points) if (w) await update($, 'h:' + name, (old) => remember(old, w.used, now))
}

// ----- this session's own story -----

async function begin($, cwd, now) {
  id = await $.session.id()
  me = newSession(cwd, now)
  dirty = false
  result = null
  helpers.clear()
  const kept = readSession(id, await $.store.get('s:' + id), now) // after /reload-plugins, or `claude --continue`
  if (kept && kept.status !== 'ended') Object.assign(me, kept)
  if (me.status === 'working' || me.status === 'waiting') {
    // Claude Code died in the middle of that turn: nothing is running now.
    if ((await info($))?.state?.status === 'idle') set({ status: 'stopped', since: now, agents: 0 })
  }
  for (const key of await $.store.keys()) {
    if (!key.startsWith('s:') || key === 's:' + id) continue
    const s = readSession('', await $.store.get(key), now)
    if (!s || now - s.seen > FORGET_AFTER || (s.status === 'ended' && !isShown(s, now))) await $.store.delete(key)
  }
  await update($, 'replies', (old) => old && readReplies(old, now)) // drops those older than a day
}

// After /clear the same process goes on under a new session id, and no session.start tells.
async function follow($, now) {
  if (!me || (await $.session.id()) !== id) await begin($, await $.session.cwd(), now)
}

async function end($, now, keep) {
  if (leader) await $.store.delete('duty') // another session takes over at once
  leader = false
  if (!me?.prompt || !onScreen || (await isOff($))) return
  const { tools, prompts, day } = me
  if (keep) {
    await $.store.set('s:' + id, { ...me, status: 'ended', since: now, seen: now, prompt: '-', says: '', answer: '', pulse: [], tools: 0, prompts: 0 })
    await update($, 'today', (old) => (old?.day === day ? { day, tools: old.tools + tools, prompts: old.prompts + prompts } : { day, tools, prompts }))
  } else await $.store.delete('s:' + id)
  me = null
}

// What Claude says before it reaches for a tool: the last words of this session's own conversation.
function hear($) {
  if (hearing) return
  hearing = true
  $.clock.after(500, async () => {
    hearing = false
    const rows = await $.session.messages({ last: 4 })
    const said = Array.isArray(rows) && rows.findLast((r) => r.role === 'assistant' && r.text)
    if (said) set({ says: clean(said.text, 240) })
  })
}

async function onState($, e) {
  const now = await $.clock.now()
  busy = e.status !== 'idle' // a helper's permission prompt counts too
  if (e.status === 'waiting') {
    const why = asking ?? WAITS[e.waitingFor]
    if (why) become('waiting', now, { why })
  } else if (e.status === 'busy') {
    if (me?.status === 'waiting' || (me?.status === 'idle' && me.prompt)) become('working', now)
  } else if (result) {
    become(result, now)
    result = null
  } else if (me?.status === 'working' || me?.status === 'waiting') become('stopped', now)
}

async function onMeasure($, e) {
  if (e.changed.includes('context') && Number.isFinite(e.context?.percent)) set({ context: e.context.percent })
  if (!e.changed.includes('rateLimits')) return
  const found = {}
  for (const l of e.rateLimits) if (l.kind === 'five_hour' || l.kind === 'seven_day') found[l.kind] = reading(l.percentUsed, l.resetsAt)
  if (Object.values(found).some(Boolean)) await saveLimits($, await $.clock.now(), found)
}

// ----- work one session does for all -----

async function lead($, now) {
  const { prefs } = data, wanted = onScreen && !data.off && (prefs.tv || prefs.github || prefs.models)
  if (!wanted) return void (leader = false)
  if (now - renewed > LEASE / 3) {
    renewed = now
    let mine = false
    await update($, 'duty', (old) => {
      mine = !old || old.id === id || !(old.until > now && old.until < now + 2 * LEASE)
      return mine ? { id, until: now + LEASE } : undefined
    })
    leader = mine
  }
  if (!leader) return
  if (prefs.github && now - tried.github > EVERY.github) {
    tried.github = now
    void askGitHub($)
  }
  if (prefs.models && now - tried.models > EVERY.models) {
    tried.models = now
    void askUsage($)
  }
  if (prefs.tv && !sending) {
    sending = true
    void broadcast($, now, prefs).finally(() => { sending = false })
  }
}

// Runs the first of the places a tool may live in; an app started from the Dock has a short PATH.
async function run($, name, args, init) {
  for (const dir of ['', '/opt/homebrew/bin/', '/usr/local/bin/', (await info($))?.configRoot?.replace(/[^\\/]+[\\/]?$/, '.local/bin/')]) {
    if (dir === undefined) continue
    try {
      return await $.process.run([dir + name, ...args], init)
    } catch { /* not here */ }
  }
  return null
}

async function askGitHub($) {
  const out = await run($, 'gh', ARGS, { timeoutMs: 20_000 }), pulls = out?.exitCode === 0 && parsePulls(out.stdout), at = await $.clock.now()
  const error = !out ? 'gh' : pulls ? null : out.exitCode === 4 || /auth login/.test(out.stderr) ? 'ghAuth' : 'ghFail'
  await update($, 'github', (old) => (pulls ? { ...pulls, at, error: null } : { ...old, error }))
}

// `claude -p "/usage"` prints the limits without asking a model, so it costs no tokens. It runs in the
// plugin's own empty folder, without the user's settings, plugins, tools or MCP servers.
async function askUsage($) {
  const cwd = (await $.process.hookEnv()).CLAUDE_PLUGIN_DATA
  const out = await run($, 'claude', ['-p', '/usage', '--model', 'haiku', '--setting-sources', '', '--strict-mcp-config', '--tools', '', '--no-session-persistence'], { cwd, stdin: '', timeoutMs: 40_000 })
  const now = await $.clock.now(), found = out && parseUsage(out.stdout, now)
  if (found) await saveLimits($, now, found)
  await update($, 'usageError', () => (found ? '' : out ? 'usage' : 'claude'))
}

async function broadcast($, now, prefs) {
  const chime = tvShow.step(now, data.sessions, pages(), prefs.reveal)
  const live = tvShow.flash || data.sessions.some((s) => s.status === 'working' || s.status === 'waiting')
  const awake = tvShow.flash || data.sessions.some((s) => s.status === 'working' || (s.status === 'waiting' && now - s.since < ASLEEP))
  const wait = tvError ? 15_000 : live ? 0 : 10_000
  if (!chime && prefs.reveal === sentReveal && now - lastSent < wait) return // texts are covered at once, whoever sends
  lastSent = now
  sentReveal = prefs.reveal
  const v = { ...picture(now, tvShow), hold: false, calm: !live }
  let status
  for (let i = 0; i < 2; i++) {
    const rows = encode(draw(v, link.cols ?? 91, link.rows ?? 25))
    status = await send($, prefs.tv, link, { rows, chime, live: Boolean(awake), news: chime !== null }, now + i)
    if (status !== 'hello') break
  }
  const error = status === 'ok' ? null : status === 'hello' ? 'silent' : status
  if (error !== tvError) await update($, 'tvError', () => error ?? '')
  tvError = error
}

// ----- the board -----

const pages = () => [100, 200, 300, ...(data.replies.length ? [400] : [])]

function picture(now, on) {
  const { prefs } = data
  return {
    ...data, now, beat, lang: prefs.lang, reveal: prefs.reveal, page: on.page, pages: pages(), hold: on.hold, flash: on.flash, queue: on.queue.length,
    setup: { ...Object.fromEntries(Object.entries(TOGGLES).map(([k, name]) => [k, prefs[name]])), errors: [prefs.models && data.usageError].filter(Boolean), tv: prefs.tv && { address: prefs.tv.address, error: data.tvError } },
  }
}

async function tick($) {
  if (ticking) return
  ticking = true
  try {
    const now = await $.clock.now()
    beat++
    if (lastTick && now - lastTick > 20_000) { // the laptop slept: give the others a moment to report
      gap = now - lastTick
      graceUntil = now + HEARTBEAT + 15_000
    }
    lastTick = now
    await follow($, now)
    await save($, now)
    if (!open && !leader && beat % 4) return
    data = await load($, now)
    await lead($, now)
    if (open) {
      const chime = demoFrom ? null : show.step(now, data.sessions, pages(), data.prefs.reveal)
      if (chime && data.prefs.sound && !QUIET(new Date(now).getHours())) void $.audio.play({ asset: CHIME[chime] }).catch(() => {})
      $.ui.invalidate('ui.render')
    }
    const t = words(data.prefs.lang), waits = !open && data.prefs.nudge && data.sessions.find((s) => s.id !== id && s.status === 'waiting' && now - s.since > 5000)
    const line = waits ? `P100  ${t.needs(name(waits, t))}  /p100` : undefined
    if (line !== nudged) $.ui.status((nudged = line))
  } finally {
    ticking = false
  }
}

async function prefer($, change) {
  await update($, 'prefs', (old) => ({ ...readPrefs(old), ...change }))
  data = await load($, await $.clock.now())
  $.ui.invalidate('ui.render')
}

function press($, key) {
  return async () => {
    const now = await $.clock.now(), inDemo = demoFrom > 0
    demoFrom = 0
    if ('12349'.includes(key)) show.go(key * 100, now)
    else if (key === 'h') show.hold = !show.hold
    else if (key === 'l') return prefer($, { lang: nextLang(data.prefs.lang) })
    else if (key !== 'r' || !inDemo) { // in the demo r only leaves it, so that nobody uncovers real texts by accident
      const name = TOGGLES[key]
      if (name in tried) tried[name] = renewed = 0 // ask at once
      if (key in HOME && show.page !== 900) show.go(HOME[key], now)
      return prefer($, { [name]: !data.prefs[name] })
    }
    $.ui.invalidate('ui.render')
  }
}

async function wipe($) {
  for (const key of await $.store.keys()) if (key !== 'off') await $.store.delete(key)
}

const WAYS = ['demo', ...Object.keys(WORDS), 'text', 'tv', 'clear']

async function command($, args) {
  const now = await $.clock.now(), [word = '', ...rest] = args.trim().split(/\s+/)
  if (word === 'clear') {
    await $.store.set('off', true) // first, so that the other sessions stop writing
    await wipe($)
    $.clock.after(1000, async () => { if (await isOff($)) await wipe($) }) // one of them may have been in the middle of it
    show = new Show()
    tvShow = new Show()
    data = await load($, now)
    return 'Everything VIBEFAX stored is deleted, and it stays off until the next /p100.'
  }
  if (word === 'tv') {
    const tv = rest[0] === 'off' ? null : await pair(rest.join(' '))
    if (!tv && rest[0] !== 'off') return 'To pair a TV, type the line it shows: /p100 tv <address> <code>. To stop: /p100 tv off. Setup: github.com/danbog1999/vibefax/tree/main/tv'
    if (tv) await $.store.delete('off')
    link = {}
    lastSent = renewed = 0
    tvError = null
    await $.store.set('tvError', '')
    await prefer($, { tv })
    if (!tv) return 'The TV is no longer paired.'
    return `Sending the board to ${tv.address}, encrypted. P900 shows whether it answers.` + (data.prefs.reveal ? ' Prompts and answers can be read on it. To hide them: /p100 text off.' : ' Prompts and answers are grey blocks until you type /p100 text.')
  }
  if (word === 'text') { // the r key without the board: a TV has no keyboard
    const [way = 'on'] = rest
    if (way !== 'on' && way !== 'off') return 'Use /p100 text to show prompts and answers, or /p100 text off to hide them.' // a word we do not know uncovers nothing
    if (way === 'on') await $.store.delete('off')
    await prefer($, { reveal: way === 'on' })
    if (data.prefs.reveal !== (way === 'on')) return 'That could not be saved, so nothing has changed. Try again.'
    if (way === 'off') return 'Prompts and answers are grey blocks again.'
    return `Prompts and answers can be read now, on the board${data.prefs.tv ? ' and on the TV' : ''}. To hide them: /p100 text off.`
  }
  if (word && word !== 'demo' && !Object.hasOwn(WORDS, word)) return `Use /p100, or one of: ${WAYS.join(', ')}.`

  await $.store.delete('off')
  if (Object.hasOwn(WORDS, word)) await prefer($, { lang: word })
  data = await load($, now)
  if (!open) show = new Show()
  demoFrom = word === 'demo' ? now : 0
  open = true
  const placed = await $.ui.open({ id: PANE, title: 'vibefax', focus: true, closeOnEscape: true, placement: 'full', rows: 26, columns: 92, backgroundColor: '#000000' })
  if (!placed.isPlaced) return `The board has no room here: ${placed.reason}`
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    const now = await $.clock.now()
    onScreen = e.surface !== null // `claude -p` has no screen and stays off the board
    await begin($, e.cwd, now)
    await $.command.register({ name: 'p100', description: 'All your sessions on one teletext page', argumentHint: `[${WAYS.join(' | ')}]`, immediate: true })
    $.clock.every(1000, () => tick($))
    return next(e)
  })

  // A pattern, because an older Claude Code refuses a module that names an event it does not know.
  on('session.*', async ($, e, next) => {
    if (next.event === 'session.attach') onScreen = true
    if (next.event === 'session.state') await onState($, e)
    if (next.event === 'session.measure') await onMeasure($, e)
    if (next.event === 'session.end') await end($, await $.clock.now(), e.reason !== 'unload')
    return next(e)
  })

  on('turn.start', async ($, e, next) => {
    const now = await $.clock.now()
    await follow($, now)
    if (e.agentId) helpers.add(e.agentId)
    else {
      result = null
      const name = /<command-name>\s*(\/?[^<\s]{1,60})/.exec(e.text ?? '')?.[1], typed = name ?? (NOTE.test(e.text ?? '') ? '' : e.text)
      become('working', now, { verb: 'think', says: '', ...(typed ? { prompt: clean(typed, 160), ...count(me, 'prompts', now) } : { prompt: me?.prompt || '-' }) })
    }
    set({ agents: helpers.size })
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    if (!me) return next(e)
    set({ ...count(me, 'tools', await $.clock.now()), ...(e.agentId ? {} : { verb: verbOf(e.tool) }) })
    if (e.agentId) return next(e)
    hear($)
    asking = ASKING[e.tool] ?? null
    try {
      return await next(e)
    } finally {
      asking = null
    }
  })

  on('turn.complete', async ($, e, next) => {
    const now = await $.clock.now()
    if (e.agentId) helpers.delete(e.agentId)
    else {
      const answer = prose(e.answer)
      // Esc or "No" on a prompt also ends as an answer, but an empty one.
      result = e.reason === 'answer' ? (e.answer?.trim() ? 'done' : 'stopped') : e.reason === 'aborted' ? 'stopped' : 'error'
      set({ answer })
      // With helpers still at work the session is not finished; the idle state will say when.
      if (!helpers.size || !busy) become(result, now)
      if (result === 'done' && answer && me && onScreen) {
        const { project, kind } = me
        await update($, 'replies', (old) => [{ id, project, kind, at: now, text: answer }, ...readReplies(old, now)].slice(0, 8))
      }
    }
    set({ agents: helpers.size })
    return next(e)
  })

  // Claude Code records what was typed and sends it along with the next prompt. The TV's code must not
  // be in there, so this hook keeps the words for the next one and passes on a line without them.
  on('command.run', { command: 'p100' }, ($, e, next) => {
    typedArgs = String(e.args ?? '')
    return next(/^\s*tv\s+(?!off\s*$)/.test(typedArgs) ? { ...e, args: 'tv (hidden)' } : e)
  })

  on('command.run', { command: 'p100' }, async ($) => {
    if ((await info($))?.state === undefined) return { text: 'vibefax needs Claude Code 2.1.335 or newer. Update it, then type /p100 again.' }
    const text = await command($, typedArgs)
    return text ? { text } : {}
  })

  on('ui.close', ($, e, next) => {
    if (e.id === PANE) open = false
    return next(e)
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Raster, Button, Svg } = $.ui.resolve(e), now = await $.clock.now()
    data ??= await load($, now)
    if (demoFrom && now - demoFrom > LENGTH) demoFrom = 0
    const live = picture(now, show), v = demoFrom ? { ...live, ...demo(now - demoFrom, now), pages: [100, 200, 300, 400] } : live, t = words(v.lang)
    const more = v.page === 900 ? ['l', 's', 'n', 'g', 'm'] : v.page === 300 ? ['g'] : v.page === 200 ? ['m'] : []
    const nice = (s) => s[0] + s.slice(1).toLowerCase()
    const labels = { 1: nice(t.pages[100]), 2: nice(t.pages[200]), 3: 'GitHub', 4: nice(t.pages[400]), 9: nice(t.pages[900]), h: t.keys.hold, r: data.prefs.reveal ? t.keys.conceal : t.keys.reveal }
    const label = (k) => labels[k] ?? t.setup.rows[k][0], button = (k) => Button({ key: 'k' + k, hotkey: k, plain: true, dimColor: true, label: label(k), onPress: press($, k) })
    const shown = ['1', '2', '3', '4', '9', 'h', 'r', ...more]
    const bar = Box({ flexDirection: 'row', columnGap: 2, flexWrap: 'wrap', children: shown.map(button) })
    if (e.surface !== 'terminal') {
      const alt = v.sessions.map((s) => `${s.project} ${t.tags[s.status].toLowerCase()}`).join(', ') || t.empty
      return Box({ flexDirection: 'column', children: [Svg({ source: svg(draw(v, 91, 25)), alt }), bar] })
    }
    const w = Math.min(300, Math.max(40, e.props.bodyColumns))
    let rows = 1, at = 0 // of the key bar, which wraps in a narrow window
    for (const k of shown) {
      const n = label(k).length + 3
      if (at && at + n > w) at = 0, rows++
      at += n + 2
    }
    const h = Math.min(100, Math.max(8, (e.props.scroll?.bodyRows ?? 24) - rows))
    // The page may turn just before someone presses g or m. Without a button the letter would go to the prompt and fold the board up.
    const rest = Box({ height: 0, overflow: 'hidden', flexDirection: 'row', children: Object.keys(HOME).filter((k) => !shown.includes(k)).map(button) })
    return Box({ flexDirection: 'column', children: [Raster({ key: 'tv', columns: w, rows: h, cells: draw(v, w, h).base64() }), bar, rest] })
  })
}
