// What one session tells the others about itself, and how the board reads it back.
import { clean, prose } from './clean.js'

export const HIDE_AFTER = 90_000 // a session writes at least every 30 s; silent longer, it is gone
export const CLOSED_FOR = 5 * 60_000 // a closed session stays on the board this long
export const FORGET_AFTER = 10 * 60_000 // leftovers of killed sessions
const PULSE = 30 // minutes of activity kept
const MAX_SESSIONS = 50

const STATUSES = ['waiting', 'error', 'working', 'done', 'stopped', 'idle', 'ended']
const RANK = { waiting: 0, error: 1, working: 2, done: 3, stopped: 4, idle: 5, ended: 6 }
const VERBS = ['think', 'run', 'edit', 'read', 'web', 'mcp', 'work']

// The name of the folder a session works in, never its path.
export function place(cwd) {
  const parts = String(cwd ?? '').split(/[\\/]+/).filter(Boolean)
  if (parts.includes('scratch-workspaces')) return { project: '', kind: 'scratch' }
  const at = parts.indexOf('worktrees')
  if (at > 1 && parts[at - 1] === '.claude' && parts[at + 1]) {
    return { project: clean(parts[at - 2], 40), kind: 'folder', branch: clean(parts[at + 1], 40) }
  }
  return { project: clean(parts.at(-1), 40), kind: 'folder' }
}

export function verbOf(tool) {
  const t = String(tool)
  if (/^(Bash|PowerShell|BashOutput|KillShell|Monitor)$/.test(t)) return 'run'
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(t)) return 'edit'
  if (/^(Read|Grep|Glob|LS|LSP)$/.test(t)) return 'read'
  if (/^(WebSearch|WebFetch)$/.test(t)) return 'web'
  return t.startsWith('mcp__') ? 'mcp' : 'work'
}

export const dayOf = (now) => { const d = new Date(now); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}` }

export function newSession(cwd, now) {
  return { ...place(cwd), status: 'idle', since: now, prompt: '', says: '', answer: '', verb: 'think', agents: 0, pulse: [], day: dayOf(now), tools: 0, prompts: 0 }
}

// Counts one tool call or prompt, for the strip of the last half hour and for today.
export function count(me, what, now) {
  const minute = Math.floor(now / 60_000), day = dayOf(now)
  const today = me.day === day ? me : { tools: 0, prompts: 0 }
  const pulse = me.pulse.filter(([m]) => m > minute - PULSE)
  if (what === 'tools') pulse.at(-1)?.[0] === minute ? pulse.splice(-1, 1, [minute, pulse.at(-1)[1] + 1]) : pulse.push([minute, 1])
  return { pulse, day, tools: today.tools + (what === 'tools' ? 1 : 0), prompts: today.prompts + (what === 'prompts' ? 1 : 0) }
}

// Two minutes to a bar, newest on the right.
export function bars(pulse, now, width) {
  const minute = Math.floor(now / 60_000), out = Array(width).fill(0)
  for (const [m, n] of pulse) {
    const i = width - 1 - Math.floor((minute - m) / 2)
    if (i >= 0 && i < width) out[i] += n
  }
  return out
}

const num = (v, min, max, other) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : other)
const MAX_TIME = 8.64e15

// A record as it came from the store: anything odd is made harmless, or the record is skipped.
export function readSession(id, raw, now) {
  if (!raw || typeof raw !== 'object' || !STATUSES.includes(raw.status)) return null
  const time = (v) => Math.min(num(v, 0, MAX_TIME, 0), now)
  const pulse = (Array.isArray(raw.pulse) ? raw.pulse : []).slice(-PULSE)
    .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(([m, n]) => [m, num(n, 0, 9999, 0)])
  return {
    id: String(id), status: raw.status, since: time(raw.since), seen: time(raw.seen),
    project: clean(raw.project, 40), kind: raw.kind === 'scratch' ? 'scratch' : 'folder', branch: clean(raw.branch, 40),
    why: ['permission', 'question', 'plan'].includes(raw.why) ? raw.why : 'permission',
    verb: VERBS.includes(raw.verb) ? raw.verb : 'work', agents: Math.round(num(raw.agents, 0, 999, 0)),
    context: Math.round(num(raw.context, 0, 100, 0)), prompt: clean(raw.prompt, 160), says: clean(raw.says, 240),
    answer: prose(raw.answer, 1200), pulse, day: String(raw.day ?? ''),
    tools: Math.round(num(raw.tools, 0, 1e7, 0)), prompts: Math.round(num(raw.prompts, 0, 1e6, 0)),
  }
}

export const isShown = (s, now) => now - s.seen < (s.status === 'ended' ? CLOSED_FOR : HIDE_AFTER)

export function sortSessions(list) {
  return [...list].sort((a, b) => RANK[a.status] - RANK[b.status] || (RANK[a.status] < 2 ? a.since - b.since : b.since - a.since)).slice(0, MAX_SESSIONS)
}

export function countStates(list) {
  const c = { waiting: 0, working: 0, done: 0, idle: 0 }
  for (const s of list) {
    if (s.status === 'waiting' || s.status === 'error') c.waiting++
    else if (s.status === 'working') c.working++
    else if (s.status === 'done') c.done++
    else if (s.status !== 'ended') c.idle++
  }
  return { ...c, mood: c.waiting ? 'waiting' : c.working ? 'working' : c.done ? 'done' : c.idle ? 'idle' : 'none' }
}

export function readReplies(raw, now) {
  return (Array.isArray(raw) ? raw : []).slice(0, 8)
    .map((r) => ({ id: String(r?.id ?? ''), project: clean(r?.project, 40), kind: r?.kind === 'scratch' ? 'scratch' : 'folder', at: num(r?.at, 0, now, 0), text: prose(r?.text, 1200) }))
    .filter((r) => r.text && now - r.at < 86_400_000)
}
