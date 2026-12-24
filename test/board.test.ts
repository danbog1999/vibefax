import { expect, mock, test } from 'claude-code/testing'
import { seal } from '../lib/seal.js'

const NOW = new Date(2026, 11, 24, 21, 47, 12).getTime(), SECOND = 1000
const PANE = { plugin: 'vibefax', component: 'Pane', requestId: 'vibefax', props: { title: 'vibefax', isFocused: true, bodyColumns: 91, placement: 'full', scroll: { offset: 0, bodyRows: 26 }, view: {} } } as const

// The world beneath the plugin: a store that other sessions share, a clock that the test moves, and what was asked of the engine.
async function world($: any, on: any, { surface = 'terminal' as any, store = {} as Record<string, any>, id = 'me', gh = null as any, http = null as any, old = false, now = NOW } = {}) {
  const clock = mock.clock(on, { now }), versions: Record<string, number> = {}
  const w = { clock, store, id, status: undefined as string | undefined, sounds: [] as string[], runs: [] as string[][], sent: [] as any[], held: false, opened: 0, said: '', me: () => w.store['s:' + w.id], other: (key: string, v: any) => { w.store['s:' + key] = { project: key, kind: 'folder', status: 'working', since: clock.now(), seen: clock.now(), prompt: 'hi', ...v } } }
  on('store.get', (_: any, e: any) => ({ value: w.store[e.key], ...(e.isVersioned ? { version: versions[e.key] ?? 0 } : {}) }))
  on('store.set', (_: any, e: any) => {
    if (w.held) throw new Error('another session holds the file')
    if (e.ifVersion !== undefined && e.ifVersion !== (versions[e.key] ?? 0)) return { value: { isSet: false, version: versions[e.key] ?? 0 } }
    w.store[e.key] = JSON.parse(JSON.stringify(e.value))
    return { value: { isSet: true, version: (versions[e.key] = (versions[e.key] ?? 0) + 1) } }
  })
  on('store.delete', (_: any, e: any) => { delete w.store[e.key]; delete versions[e.key]; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(w.store) }))
  on('session.id', () => ({ value: w.id }))
  on('session.cwd', () => ({ value: '/work/acme' }))
  on('session.info', () => (old ? { value: { transcriptPath: '/x' } } : { value: { transcriptPath: '/x', configRoot: '/home/jane/.claude', state: { status: 'idle' } } }))
  on('session.messages', () => ({ value: w.said ? [{ role: 'assistant', text: w.said }] : [] }))
  on('command.register', () => ({ value: { command: 'p100' } }))
  on('ui.open', () => { w.opened++; return { value: { isPlaced: true } } })
  on('ui.status', (_: any, e: any) => { w.status = e.text; return { value: undefined } })
  on('audio.play', (_: any, e: any) => { w.sounds.push(e.clip.asset); return { value: undefined } })
  on('process.hookEnv', () => ({ value: { CLAUDE_PLUGIN_DATA: '/data' } }))
  on('process.run', (_: any, e: any) => {
    w.runs.push(e.argv)
    if (!gh || e.argv[0].startsWith('/')) throw new Error('ENOENT')
    return { value: { exitCode: 0, stdout: gh(e.argv), stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('http.fetch', (_: any, e: any) => { w.sent.push(e); return { value: http ? http(e) : { status: 500, ok: false, headers: {}, text: '' } } })
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('session.state', (_: any, e: any) => ({ status: e.status }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('session.end', (_: any, e: any) => ({ sessionId: e.sessionId }))
  on('session.attach', (_: any, e: any) => ({ clientId: e.clientId }))
  on('tool.call', () => ({ result: {} }))
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('ui.close', () => ({ value: undefined }))
  await $.session.start({ cwd: '/work/acme', surface, isInteractive: surface !== null })
  return w
}
const prompt = ($: any, text = 'Fix the kettle', agentId?: string) => $.turn.start({ text, turnId: 't', ...(agentId ? { agentId } : {}) })
const complete = ($: any, reason = 'answer', answer = 'All good.', agentId?: string) => $.turn.complete({ reason, answer, turnId: 't', ...(agentId ? { agentId } : {}) })
const state = ($: any, status: string, waitingFor?: string) => $.session.state({ status, ...(waitingFor ? { waitingFor } : {}) })
const type = ($: any, args = '') => $.command.run({ command: 'p100', args })
const received = (w: any) => { // what the TV reads: the cipher is its own inverse
  const bytes = (Uint8Array as any).fromBase64(w.sent.at(-1).init.body.base64), key = (Uint8Array as any).fromBase64(w.store.prefs.tv.key)
  return JSON.parse(new TextDecoder().decode(seal(key, bytes.slice(0, 12), bytes.slice(12, -16)).slice(0, -16)))
}
const pixels = (node: any) => {
  const bytes = (Uint8Array as any).fromBase64(node.props.cells), view = new DataView(bytes.buffer)
  let text = ''
  for (let i = 0; i < bytes.length; i += 12) text += String.fromCodePoint(view.getUint32(i, true)) + ((i / 12 + 1) % node.props.columns ? '' : '\n')
  return text
}

test('a session is listed from its first prompt, then works, waits and finishes', async ($, on) => {
  const w = await world($, on)
  await w.clock.advance(5 * SECOND)
  expect(w.me()).toBeUndefined()
  await prompt($)
  await state($, 'busy')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ project: 'acme', status: 'working', prompt: 'Fix the kettle', prompts: 1 })
  w.said = 'Looking at the **whistle**.'
  await $.tool.call({ tool: 'Bash', command: 'secret-command' })
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ verb: 'run', tools: 1, says: 'Looking at the **whistle**.' })
  expect(JSON.stringify(w.store).includes('secret-command')).toBe(false)
  await state($, 'waiting', 'permission prompt')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'waiting', why: 'permission' })
  await state($, 'busy')
  await complete($)
  await state($, 'idle')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'done', answer: 'All good.' })
  expect(w.store.replies).toMatchObject([{ project: 'acme', text: 'All good.' }])
})

test('Esc, an error and a stop during a permission prompt never leave a session working', async ($, on) => {
  const w = await world($, on)
  for (const [reason, status] of [['aborted', 'stopped'], ['answer', 'stopped'], ['error', 'error'], ['refusal', 'error']] as const) {
    await prompt($)
    await state($, 'busy')
    await complete($, reason, '')
    await state($, 'idle')
    await w.clock.advance(SECOND)
    expect(w.me().status).toBe(status)
  }
  await prompt($)
  await state($, 'busy')
  await state($, 'waiting', 'permission prompt')
  await state($, 'idle') // no turn.complete at all
  await w.clock.advance(SECOND)
  expect(w.me().status).toBe('stopped')
})

test('helper agents keep the session working until the last one is back', async ($, on) => {
  const w = await world($, on)
  await prompt($)
  await state($, 'busy')
  await prompt($, 'Look at the tests', 'a1')
  await complete($)
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'working', agents: 1, prompt: 'Fix the kettle', prompts: 1 })
  await complete($, 'answer', 'Sub answer', 'a1')
  await state($, 'idle')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'done', agents: 0, answer: 'All good.' })
})

test('a helper that asks for permission keeps the session on YOUR MOVE after the main answer', async ($, on) => {
  const w = await world($, on)
  await prompt($)
  await state($, 'busy')
  await prompt($, 'Look at the tests', 'a1')
  await state($, 'waiting', 'permission prompt')
  await complete($) // the engine says nothing more until someone answers
  await w.clock.advance(20 * SECOND)
  expect(w.me()).toMatchObject({ status: 'waiting', why: 'permission' })
  await state($, 'busy')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'working', agents: 1 })
  await complete($, 'answer', 'Sub answer', 'a1')
  await state($, 'idle')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'done', answer: 'All good.' })
})

test('a slash command counts as a prompt, a note from the engine does not', async ($, on) => {
  const w = await world($, on)
  const say = async (text: string) => { await prompt($, text); await w.clock.advance(SECOND); return [w.me().prompt, w.me().prompts] }
  expect(await say('<command-message>init</command-message>\n<command-name>/init</command-name>')).toEqual(['/init', 1])
  expect(await say('<button> does not work')).toEqual(['<button> does not work', 2])
  expect(await say('<task-notification>\n<task-id>7</task-id>')).toEqual(['<button> does not work', 2])
  expect(await say('<bash-stdout>x</bash-stdout>')).toEqual(['<button> does not work', 2])
  expect(await say('<app-header> overlaps the menu')).toEqual(['<app-header> overlaps the menu', 3])
})

test('a session that crashed in the middle of a turn and is resumed is not at work', async ($, on) => {
  const w = await world($, on, { store: { 's:me': { status: 'waiting', since: NOW - 9000, seen: NOW - 5000, prompt: 'x', project: 'acme', agents: 2 } } })
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'stopped', agents: 0, prompt: 'x' })
})

test('an older Claude Code is told what is missing', async ($, on) => {
  await world($, on, { old: true })
  expect((await type($)).text).toMatch(/needs Claude Code 2\.1\.335/)
})

test('sessions without a screen stay off, a Desktop session counts once someone looks', async ($, on) => {
  const w = await world($, on, { surface: null })
  await prompt($)
  await w.clock.advance(2 * SECOND)
  await complete($)
  expect(Object.keys(w.store)).toEqual([])
  await $.session.attach({ surface: 'desktop', clientId: 'c' })
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'done' })
})

test('/clear starts a new record and the old one leaves without its texts', async ($, on) => {
  const w = await world($, on)
  await prompt($)
  await complete($)
  await w.clock.advance(SECOND)
  await $.session.end({ reason: 'clear', sessionId: 'me', resume: {} as any })
  expect(w.me()).toMatchObject({ status: 'ended', answer: '', says: '' })
  expect(JSON.stringify(w.me()).includes('kettle')).toBe(false)
  expect(w.store.today).toMatchObject({ prompts: 1 })
  w.id = 'me2'
  await w.clock.advance(SECOND)
  await prompt($, 'Next')
  await w.clock.advance(SECOND)
  expect(w.me()).toMatchObject({ status: 'working', prompt: 'Next', prompts: 1 })
})

test('leftovers of sessions that vanished are removed at the next start', async ($, on) => {
  const w = await world($, on, { store: { 's:gone': { status: 'working', since: 1, seen: NOW - 2 * 3_600_000, prompt: 'x' }, 's:odd': 7, 's:near': { status: 'working', since: NOW, seen: NOW - 60_000, prompt: 'x' } } })
  expect(Object.keys(w.store)).toEqual(['s:near'])
})

test('another session that waits puts one line under the prompt, and only then', async ($, on) => {
  const w = await world($, on)
  await w.clock.advance(SECOND)
  w.other('tea', { status: 'waiting', why: 'permission' })
  await w.clock.advance(4 * SECOND)
  expect(w.status).toBeUndefined()
  await w.clock.advance(6 * SECOND)
  expect(w.status).toMatch(/tea.*\/p100/)
  w.other('tea', { status: 'working' })
  await w.clock.advance(5 * SECOND)
  expect(w.status).toBeUndefined()
})

test('the board draws on every surface and answers its keys', async ($, on) => {
  const w = await world($, on)
  w.other('tea', { status: 'waiting', why: 'question', since: NOW - 200_000, says: 'Which SECRET blend?' })
  expect(await type($)).toEqual({})
  expect(w.opened).toBe(1)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const picture = async () => (surface === 'terminal' ? pixels(await ui.find({ type: 'Raster' })) : String((await ui.find({ type: 'Svg' }))!.props.source))
    expect((await picture()).includes('tea')).toBe(true)
    expect((await picture()).includes('SECRET')).toBe(false)
    await ui.press({ key: 'kr' })
    expect((await picture()).includes('SECRET')).toBe(true)
    await ui.press({ key: 'kr' })
    for (const [key, page] of [['k2', 'P200'], ['k3', 'P300'], ['k4', 'P400'], ['k9', 'P900'], ['k1', 'P100']] as const) {
      await ui.press({ key })
      await w.clock.advance(2 * SECOND)
      expect((await picture()).includes(page)).toBe(true)
    }
    await ui.unmount()
  }
  expect(w.runs).toEqual([]) // nothing was started
  expect(w.sent).toEqual([]) // and nothing left the computer
})

test('/p100 text shows and hides the texts without the board', async ($, on) => {
  const w = await world($, on)
  w.other('tea', { status: 'waiting', why: 'question', since: NOW - 200_000, says: 'Which SECRET blend?' })
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  const isShown = async () => pixels(await ui.find({ type: 'Raster' })).includes('SECRET')
  expect(await isShown()).toBe(false)
  expect((await type($, 'text')).text).toBe('Prompts and answers can be read now, on the board. To hide them: /p100 text off.')
  expect(await isShown()).toBe(true)
  w.held = true
  const failed = type($, 'text off')
  await w.clock.advance(2 * SECOND)
  expect((await failed).text).toMatch(/could not be saved/)
  expect(await isShown()).toBe(true)
  w.held = false
  expect((await type($, 'text off')).text).toMatch(/grey blocks again/)
  expect(await isShown()).toBe(false)
  expect((await type($, 'text hide')).text).toMatch(/^Use \/p100 text/) // not understood, so nothing is uncovered
  expect(await isShown()).toBe(false)
  await type($, 'clear')
  await w.clock.advance(2 * SECOND)
  await type($, 'text')
  expect(w.store.off).toBeUndefined()
  expect(w.opened).toBe(0)
  await ui.unmount()
})

test('/p100 text reaches a quiet TV at once', async ($, on) => {
  const w = await world($, on, { http: () => ({ status: 200, ok: true, headers: {}, text: JSON.stringify({ boot: 'b1', cols: 80, rows: 24, count: 0 }) }) })
  w.other('tea', { status: 'done', since: NOW - 600_000, prompt: 'A SECRET blend' })
  const isShown = () => JSON.stringify(received(w).rows).includes('SECRET')
  const next = async (limit: number) => { const n = w.sent.length; for (let s = 0; s < limit && w.sent.length === n; s++) await w.clock.advance(SECOND); return w.sent.length > n }
  expect((await type($, 'tv 192.168.1.20 K7QM-2XPA-9RTC-HW4N')).text).toMatch(/until you type \/p100 text\.$/)
  expect(await next(5)).toBe(true)
  expect(isShown()).toBe(false)
  expect((await type($, 'text')).text).toMatch(/and on the TV/)
  expect(await next(1)).toBe(true) // a quiet board is sent every ten seconds, this change is not left waiting
  expect(isShown()).toBe(true)
  await type($, 'text off')
  expect(await next(1)).toBe(true)
  expect(isShown()).toBe(false)
  expect(await next(5)).toBe(false) // and then it is quiet again
  await type($, 'text')
  expect((await type($, 'tv 192.168.1.20 K7QM-2XPA-9RTC-HW4N')).text).toMatch(/can be read on it\. To hide them: \/p100 text off\.$/)
})

test('a chime for news while the board is open, none at night', async ($, on) => {
  const w = await world($, on, { now: new Date(2026, 11, 24, 22, 59, 40).getTime() })
  await type($)
  await w.clock.advance(2 * SECOND)
  w.other('tea', { status: 'done' })
  await w.clock.advance(2 * SECOND)
  expect(w.sounds).toEqual(['sounds/done.wav'])
  await w.clock.advance(30 * SECOND) // past 23:00
  w.other('tea', { status: 'done' })
  await w.clock.advance(2 * SECOND)
  expect(w.sounds.length).toBe(1)
})

test('GitHub and the model limits are asked for only after their key', async ($, on) => {
  const gh = (argv: string[]) => (argv[0] === 'gh' ? '{"data":{"mine":{"nodes":[]},"review":{"issueCount":3}}}' : 'Current week (all models): 77% used · resets Dec 27 at 8am (X)\nCurrent week (Fable): 57% used · resets Dec 27 at 8am (X)')
  const w = await world($, on, { gh })
  await type($)
  await w.clock.advance(10 * SECOND)
  expect(w.runs).toEqual([])
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  await ui.press({ key: 'k1' })
  await ui.press({ key: 'kg' }) // the key of another page works too, and goes there
  expect(pixels(await ui.find({ type: 'Raster' })).includes('P300')).toBe(true)
  await ui.press({ key: 'km' })
  await w.clock.advance(3 * SECOND)
  expect(w.runs.map((r) => r[0])).toEqual(['gh', 'claude'])
  expect(w.store.github).toMatchObject({ review: 3 })
  expect(w.store.limits).toMatchObject({ seven_day: { used: 77 }, models: [{ name: 'Fable', used: 57 }] })
  await w.clock.advance(5 * 60 * SECOND)
  expect(w.runs.map((r) => r[0])).toEqual(['gh', 'claude', 'gh'])
  await ui.unmount()
})

test('only one session does the shared work, and another takes over when it stops', async ($, on) => {
  const w = await world($, on, { gh: () => '{}', store: { prefs: { github: true }, duty: { id: 'other', until: NOW + 20_000 } } })
  await w.clock.advance(12 * SECOND)
  expect(w.runs).toEqual([])
  await w.clock.advance(20 * SECOND)
  expect(w.runs.length).toBe(1)
  expect(w.store.duty.id).toBe('me')
  await $.session.end({ reason: 'exit' as any, sessionId: 'me', resume: {} as any })
  expect(w.store.duty).toBeUndefined() // at once, also from a tab that only showed the board
})

test('the TV gets sealed pictures only, at its own size', async ($, on) => {
  let boot = 'b1', first = true
  const http = () => { const hello = first; first = false; return { status: hello ? 409 : 200, ok: !hello, headers: {}, text: JSON.stringify({ boot, cols: 80, rows: 24, count: 0 }) } }
  const w = await world($, on, { http })
  await prompt($, 'A PLAIN WORD')
  expect((await type($, 'tv nonsense')).text).toMatch(/pair/)
  expect((await type($, 'tv 192.168.1.20 K7QM-2XPA-9RTC-HW4N')).text).toMatch(/192\.168\.1\.20:8100/)
  await w.clock.advance(8 * SECOND)
  expect(w.sent.length > 2).toBe(true)
  for (const e of w.sent) {
    expect(e.url).toBe('http://192.168.1.20:8100/')
    const raw = Array.from((Uint8Array as any).fromBase64(e.init.body.base64), (b: number) => String.fromCharCode(b)).join('')
    expect(raw.includes('rows') || raw.includes('PLAIN')).toBe(false)
  }
  const n = w.sent.length
  await type($, 'tv off')
  await w.clock.advance(5 * SECOND)
  expect(w.sent.length).toBe(n)
})

test('the TV stays on for work and for someone who waits, but not all night', async ($, on) => {
  const http = () => ({ status: 200, ok: true, headers: {}, text: JSON.stringify({ boot: 'b1', cols: 80, rows: 24, count: 0 }) })
  const w = await world($, on, { http })
  await type($, 'tv 192.168.1.20 K7QM-2XPA-9RTC-HW4N')
  const last = () => {
    const m = received(w)
    return { live: m.live, clock: m.rows[0].map((r: any) => r[0]).join('').trim().match(/\d+:.*$/)[0] }
  }
  const tea = async (status: string, minutes: number) => { w.other('tea', { status, why: 'permission', since: w.clock.now() - minutes * 60 * SECOND }); await w.clock.advance(25 * SECOND) }
  await tea('waiting', 2)
  expect(last().live).toBe(true)
  await tea('waiting', 11)
  expect(last().live).toBe(false)
  await tea('idle', 0)
  expect(last().live).toBe(false)
  expect(last().clock).toMatch(/^\d\d:\d\d$/) // a picture every ten seconds needs no seconds
})

test('/p100 clear holds against sessions that work or close, and a new TV ends it', async ($, on) => {
  const http = () => ({ status: 200, ok: true, headers: {}, text: JSON.stringify({ boot: 'b1', cols: 80, rows: 24, count: 0 }) })
  const w = await world($, on, { http })
  await prompt($)
  await w.clock.advance(SECOND)
  await type($, 'clear')
  w.other('tea', { prompt: 'written a moment too late' })
  await w.clock.advance(2 * SECOND)
  await $.session.measure({ changed: ['rateLimits'], rateLimits: [{ kind: 'five_hour', percentUsed: 5, resetsAt: NOW / 1000 + 900 }] } as any)
  await complete($)
  await $.session.end({ reason: 'exit' as any, sessionId: 'me', resume: {} as any })
  await w.clock.advance(60 * SECOND)
  expect(w.store).toEqual({ off: true })
  await type($, 'tv 192.168.1.20 K7QM-2XPA-9RTC-HW4N')
  await w.clock.advance(3 * SECOND)
  expect(w.sent.length > 0).toBe(true)
})

test('/p100 clear removes everything and stays quiet until asked again', async ($, on) => {
  const w = await world($, on)
  await prompt($)
  await complete($)
  await w.clock.advance(2 * SECOND)
  expect((await type($, 'clear')).text).toMatch(/deleted/)
  await prompt($, 'Another')
  await complete($)
  await w.clock.advance(60 * SECOND)
  expect(w.store).toEqual({ off: true })
  await type($)
  await w.clock.advance(2 * SECOND)
  expect(w.me()).toMatchObject({ prompt: 'Another' })
})

test('the demo runs without touching the store', async ($, on) => {
  const w = await world($, on)
  await type($, 'demo')
  const ui = await $.ui.mount({ ...PANE, surface: 'terminal' })
  expect(pixels(await ui.find({ type: 'Raster' })).includes('tea-timer')).toBe(true)
  await w.clock.advance(50 * SECOND)
  expect(pixels(await ui.find({ type: 'Raster' })).includes('tea-timer')).toBe(false)
  await type($, 'demo')
  await ui.press({ key: 'kr' }) // only leaves the demo; real texts stay covered
  expect(pixels(await ui.find({ type: 'Raster' })).includes('tea-timer')).toBe(false)
  expect(Object.keys(w.store)).toEqual([])
  expect(w.sounds).toEqual([])
  await ui.unmount()
})
