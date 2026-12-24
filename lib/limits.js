// The plan's limits: readings, their history, and where the week is heading.
import { clean } from './clean.js'

const HOUR = 3_600_000, WEEK = 7 * 24 * HOUR
const LOOKBACK = 24 * HOUR, MIN_SPAN = 2 * HOUR, STEP = HOUR / 4, KEEP = 48 * HOUR
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// One window, or null: only finite numbers from 0 to 100 count.
export function reading(used, resets) {
  if (typeof used !== 'number' || !Number.isFinite(used)) return null
  const at = typeof resets === 'string' ? Date.parse(resets) : resets
  return { used: Math.min(100, Math.max(0, Math.round(used * 10) / 10)), resets: Number.isFinite(at) ? at : null }
}

export function readLimits(raw, now) {
  const one = (r) => (r && typeof r === 'object' ? reading(r.used, r.resets) : null)
  const at = Number.isFinite(raw?.at) ? Math.min(raw.at, now) : 0
  const models = (Array.isArray(raw?.models) ? raw.models : []).slice(0, 3)
    .map((m) => ({ ...one(m), name: clean(m?.name, 20) })).filter((m) => m.name && Number.isFinite(m.used))
  return { at, five_hour: one(raw?.five_hour), seven_day: one(raw?.seven_day), models }
}

// One remembered point per quarter of an hour, for two days.
export function remember(points, used, at) {
  const kept = readPoints(points).filter(([t]) => t > at - KEEP && t <= at)
  if (!kept.length || at - kept.at(-1)[0] >= STEP) kept.push([at, used])
  return kept
}

export const readPoints = (raw) => (Array.isArray(raw) ? raw : []).slice(-200)
  .filter((p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).sort((a, b) => a[0] - b[0])

function usedAt(points, t) {
  const i = points.findIndex(([at]) => at > t)
  if (i === 0) return null
  const [t0, u0] = points.at(i < 0 ? -1 : i - 1)
  if (i < 0) return u0
  const [t1, u1] = points[i]
  return u0 + ((u1 - u0) * (t - t0)) / (t1 - t0)
}

// Where a weekly window ends at the pace of the last day: { fullAt, atReset }, or null when unknown.
export function forecast(window, history, at) {
  const { used, resets } = window ?? {}
  if (!Number.isFinite(used) || !resets || resets <= at || used >= 100) return null
  const start = resets - WEEK, points = readPoints(history).filter(([t]) => t >= start && t <= at)
  let since = Math.max(start, at - LOOKBACK)
  let base = since === start ? 0 : points.length ? usedAt(points, since) : null
  if (base === null) {
    if (!points.length) return null
    ;[since, base] = points[0] // history is younger than a day: go from its first reading
  }
  if (at - since < MIN_SPAN) return null
  const rate = (used - base) / (at - since)
  if (rate <= 0) return { fullAt: null, atReset: Math.round(used) }
  const fullAt = at + (100 - used) / rate
  if (fullAt < resets) return { fullAt, atReset: 100 }
  return { fullAt: null, atReset: Math.round(Math.min(100, used + rate * (resets - at))) }
}

// "Dec 27 at 8:30am" or "3pm", in local time, to a moment; null when it reads differently.
export function resetTime(text, now) {
  const m = /^(?:([a-z]{3})[a-z]* (\d{1,2})(?:,? \d{4})?(?:,| at)? )?(\d{1,2})(?::(\d{2}))? ?(am|pm)$/i.exec(text.trim())
  if (!m) return null
  const [, month, day, h, min, half] = m
  const hour = (Number(h) % 12) + (half.toLowerCase() === 'pm' ? 12 : 0), d = new Date(now)
  d.setHours(hour, Number(min ?? 0), 0, 0)
  if (!month) return d.getTime() < now ? d.setDate(d.getDate() + 1) : d.getTime()
  const at = MONTHS.indexOf(month.toLowerCase())
  if (at < 0) return null
  d.setMonth(at, Number(day))
  if (d.getTime() < now - 24 * HOUR) d.setFullYear(d.getFullYear() + 1)
  return d.getTime()
}

// The lines of `claude -p "/usage"`: "Current week (Fable): 50% used · resets Dec 27 at 8am (Europe/Belgrade)"
export function parseUsage(text, now) {
  const out = { models: [] }
  for (const line of String(text).slice(0, 20_000).split('\n')) {
    const m = /^\s*Current (session|week)(?: \(([^)]{1,40})\))?: ([\d.]{1,5})% used(?:[^\n]{0,20}?resets ([^(\n]{1,40}))?/.exec(line)
    if (!m) continue
    const r = reading(Number(m[3]), m[4] ? resetTime(m[4], now) : null)
    if (!r) continue
    if (m[1] === 'session') out.five_hour = r
    else if (!m[2] || /^all models$/i.test(m[2])) out.seven_day = r
    else out.models.push({ ...r, name: clean(m[2], 20) })
  }
  return out.five_hour || out.seven_day || out.models.length ? out : null
}
