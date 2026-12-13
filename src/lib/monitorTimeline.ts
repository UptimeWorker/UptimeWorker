import { getWorstStatus, type MonitorStatus } from './status.ts'

export type TimelinePeriod = '1h' | '24h' | '7d' | '30d'
export type TimelineBarStatus = 'operational' | 'maintenance' | 'degraded' | 'incident' | 'unknown'

export const TIMELINE_BUCKET_COUNT = 60

interface TimelineRecentCheck {
  t: string
  s: MonitorStatus
}

interface TimelineDailyHistoryPoint {
  date: string
  status: MonitorStatus
}

interface BuildTimelineHistoryOptions {
  period: TimelinePeriod
  currentStatus: MonitorStatus
  startDate?: string
  recentChecks?: TimelineRecentCheck[]
  dailyHistory?: TimelineDailyHistoryPoint[]
  now?: number
  intervalMinutes?: number
}

const PERIOD_MS: Record<TimelinePeriod, number> = {
  '1h': 60 * 60 * 1000,
  '24h': 24 * 60 * 60 * 1000,
  '7d': 7 * 24 * 60 * 60 * 1000,
  '30d': 30 * 24 * 60 * 60 * 1000,
}

// Each slot represents a time range, independently of the probe cadence.
export function getBucketEnd(index: number, period: TimelinePeriod, now: number): number {
  // Daily storage retains exactly 7 or 30 UTC dates including today.
  // Start at midnight on the oldest date, never on a partial extra day.
  const day = 86_400_000
  const start = period === '7d' || period === '30d'
    ? Math.floor(now / day) * day - PERIOD_MS[period] + day
    : now - PERIOD_MS[period]
  return start + Math.floor((index + 1) * (now - start) / TIMELINE_BUCKET_COUNT)
}

// Jours de dailyHistory réellement représentés par la frise 7d/30d : la fenêtre
// calendaire est la même que celle des buckets. Un jour absent reste 'unknown'
// dans la frise et ne doit donc jamais entrer dans le pourcentage d'uptime.
export function filterDailyHistoryInPeriod<T extends { date: string; status: MonitorStatus }>(
  history: readonly T[],
  period: Extract<TimelinePeriod, '7d' | '30d'>,
  now = Date.now(),
): T[] {
  const windowStart = new Date(getBucketEnd(0, period, now)).toISOString().slice(0, 10)
  const windowEnd = new Date(now).toISOString().split('T')[0]
  return history.filter((day) => day.date >= windowStart && day.date <= windowEnd)
}

function mapStatusToBar(status: MonitorStatus): TimelineBarStatus {
  if (status === 'down') return 'incident'
  return status
}

function toTimestamp(value?: string): number | undefined {
  if (!value) return undefined
  const timestamp = new Date(value).getTime()
  return Number.isFinite(timestamp) ? timestamp : undefined
}

export function buildTimelineHistory({
  period,
  currentStatus,
  startDate,
  recentChecks = [],
  dailyHistory = [],
  now = Date.now(),
  intervalMinutes = 1,
}: BuildTimelineHistoryOptions): TimelineBarStatus[] {
  const periodMs = PERIOD_MS[period]
  const cutoff = now - periodMs
  const bars = Array<TimelineBarStatus>(TIMELINE_BUCKET_COUNT).fill('unknown')
  const duration = periodMs / TIMELINE_BUCKET_COUNT

  if (period === '1h' || period === '24h') {
    // A check covers at most one scheduled interval. A newer observation
    // supersedes it, and availability still counts only actual checks.
    const observed: (MonitorStatus | undefined)[] = []
    const latest: ({ time: number; status: MonitorStatus } | undefined)[] = []
    let carry: typeof latest[number]
    for (const { t, s } of recentChecks) {
      const time = toTimestamp(t)
      if (time === undefined || time > now) continue
      if (time < cutoff) {
        // Only the unexpired part can cover the left edge, never a new observation.
        if (!carry || time > carry.time) carry = { time, status: s }
        continue
      }
      const index = Math.max(0, bars.length - 1 - Math.floor((now - time) / duration))
      const previous = observed[index]
      observed[index] = previous ? getWorstStatus(previous, s) : s
      const last = latest[index]
      if (!last || time > last.time) latest[index] = { time, status: s }
      else if (time === last.time) last.status = getWorstStatus(last.status, s)
    }

    let last = carry
    for (let i = 0; i < bars.length; i++) {
      last = latest[i] ?? last
      const status = observed[i]
      if (status) bars[i] = mapStatusToBar(status)
      else if (last && getBucketEnd(i, period, now) < last.time + intervalMinutes * 60_000) {
        bars[i] = mapStatusToBar(last.status)
      }
    }
  } else {
    const days = new Map(dailyHistory.map(day => [day.date, day.status]))
    const start = toTimestamp(startDate)
    for (let i = 0; i < bars.length; i++) {
      const end = getBucketEnd(i, period, now)
      if (start !== undefined && end <= start && i !== bars.length - 1) continue
      const status = days.get(new Date(end).toISOString().slice(0, 10))
      if (status) bars[i] = mapStatusToBar(status)
    }
  }

  if (currentStatus === 'maintenance') bars[bars.length - 1] = 'maintenance'
  return bars
}

export function getTimelineMinutesAgo(index: number, period: '1h' | '24h'): number {
  return (TIMELINE_BUCKET_COUNT - 1 - index) * PERIOD_MS[period] / TIMELINE_BUCKET_COUNT / 60_000
}
