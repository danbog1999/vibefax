// A 45-second broadcast with invented sessions: a first look, the README picture and test data in one.
export const LENGTH = 45_000

const at = (t, steps) => steps.findLast(([from]) => t >= from * 1000)[1]
const HOUR = 3_600_000

export function demo(elapsed, now) {
  const t = Math.max(0, elapsed) % LENGTH, start = now - t, minute = Math.floor(now / 60_000)
  const pulse = (seed) => Array.from({ length: 24 }, (_, i) => [minute - 23 + i, (i * seed) % 7]).filter(([, n]) => n)
  const base = { kind: 'folder', branch: '', why: 'permission', agents: 0, context: 0, says: '', answer: '', prompt: '', pulse: [], day: '', tools: 0, prompts: 0, verb: 'work' }

  const kettle = at(t, [[0, ['working', 'run']], [9, ['waiting', 'run']], [17, ['working', 'edit']]])
  const garden = at(t, [[0, ['working', 'read']], [5, ['working', 'edit']], [31, ['done', 'edit']]])
  const sessions = [
    { ...base, id: 'demo-1', project: 'tea-timer', status: kettle[0], verb: kettle[1], since: t < 9e3 ? start - 73e3 : t < 17e3 ? start + 9e3 : start + 17e3, prompt: 'Make the kettle whistle when the timer ends', says: at(t, [[0, 'Running the tests before I touch the whistle.'], [9, 'I need to install one package for the whistle.'], [17, 'The whistle is in. Now it has to stop, too.']]), pulse: pulse(3) },
    { ...base, id: 'demo-2', project: 'pixel-garden', branch: 'sunflowers', status: garden[0], verb: garden[1], agents: t > 12e3 && t < 25e3 ? 3 : 0, since: t < 31e3 ? start - 312e3 : start + 31e3, context: 74, prompt: 'Let the sunflowers follow the mouse', says: 'The petals turn, now I am teaching them to nod.', answer: 'The sunflowers now follow the mouse, and they nod when you click.\n\n• The turning is smooth, also with many flowers on the page.\n• At night they look down and close.\n• All 24 tests pass.', pulse: pulse(5) },
    { ...base, id: 'demo-3', project: 'moon-base', status: 'done', since: start - 14 * 60e3, prompt: 'Why does the airlock open twice?', pulse: pulse(2).slice(0, 8) },
  ].sort((a, b) => 'waiting working done'.indexOf(a.status) - 'waiting working done'.indexOf(b.status))

  const flash = (id, from, to) => t >= from && t < to && { session: sessions.find((s) => s.id === id), since: start + from, until: start + to, again: false }
  const reset = new Date(now + 3 * 24 * HOUR).setHours(8, 0, 0, 0)
  return {
    now, demo: true, sessions, reveal: t >= 6e3, today: { tools: 1204 + Math.floor(t / 1500), prompts: 38 }, queue: 0,
    page: at(t, [[0, 100], [20, 200], [28, 100], [39, 300], [42, 400]]),
    flash: flash('demo-1', 10e3, 16e3) || flash('demo-2', 32e3, 39e3) || null,
    limits: { at: now, models: true, windows: [
      { kind: 'five_hour', used: 42, resets: now + 2 * HOUR },
      { kind: 'seven_day', used: 71, resets: reset, forecast: { fullAt: now + 26 * HOUR, atReset: 100 } },
      { kind: 'model', name: 'Opus', used: 38, resets: reset, forecast: { fullAt: null, atReset: 64 } },
    ] },
    github: { on: true, at: now, review: 2, error: null, mine: [{ repo: 'pixel-garden', number: 128, state: 'approved' }, { repo: 'tea-timer', number: 41, state: 'running' }, { repo: 'moon-base', number: 7, state: 'failed' }] },
    replies: [
      { kind: 'folder', project: 'moon-base', at: now - 14 * 60e3, text: 'The airlock opened twice because two sensors reported the same door. It now waits for both and opens once.' },
      { kind: 'folder', project: 'tea-timer', at: now - 2 * HOUR, text: 'The timer now keeps counting when the laptop sleeps.' },
    ],
  }
}
