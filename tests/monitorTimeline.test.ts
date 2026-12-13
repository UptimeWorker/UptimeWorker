import assert from 'node:assert/strict'
import test from 'node:test'
import { calculateUptime } from '../src/lib/status'
import { appendDailyCheck, calculateDailyUptime, normalizeCheckCounts, type DailyHistoryPoint } from '../src/lib/monitorHistory'
import { getMaxRecentChecks } from '../src/lib/monitorRequest'
import { normalizeMonitorData } from '../src/lib/monitorData'
import {
  buildTimelineHistory,
  filterDailyHistoryInPeriod,
  getBucketEnd,
  getTimelineMinutesAgo,
  TIMELINE_BUCKET_COUNT,
} from '../src/lib/monitorTimeline'

const NOW = Date.parse('2026-07-16T18:00:00.000Z')
const MINUTE = 60 * 1000

test('daily availability counts observations, not days without any incident', () => {
  let history: DailyHistoryPoint[] = []
  for (let i = 0; i < 99; i++) history = appendDailyCheck(history, '2026-09-19T12:00:00Z', 'operational')
  history = appendDailyCheck(history, '2026-09-19T13:00:00Z', 'down')
  history = appendDailyCheck(history, '2026-09-20T12:00:00Z', 'operational')
  assert.equal(history[0].status, 'down')
  assert.equal(calculateDailyUptime(history), 100 / 101 * 100)
  const normalized = normalizeMonitorData({ lastCheck: '2026-09-20T12:00:00Z', dailyHistory: history })!
  assert.deepEqual(normalized.dailyHistory, history)
})

test('legacy days remain visible without inventing availability or mutating history', () => {
  const legacy: DailyHistoryPoint[] = [{ date: '2026-09-16', status: 'down' }]
  const history = appendDailyCheck(legacy, '2026-09-20T12:00:00Z', 'operational')
  assert.equal(calculateDailyUptime(history), null)
  assert.deepEqual(legacy, [{ date: '2026-09-16', status: 'down' }])
  const sameDay = appendDailyCheck(legacy, '2026-09-16T13:00:00Z', 'operational')
  assert.equal(sameDay[0].counts, undefined)
  assert.equal(sameDay[0].status, 'down')
  assert.equal(calculateDailyUptime(filterDailyHistoryInPeriod(history, '7d', Date.parse('2026-09-24T12:00:00Z'))), 100)
})

test('daily counts preserve degraded and maintenance policy', () => {
  let history = appendDailyCheck([], '2026-09-20T12:00:00Z', 'degraded')
  history = appendDailyCheck(history, '2026-09-20T12:05:00Z', 'maintenance')
  assert.equal(calculateDailyUptime(history), 50)
  assert.equal(calculateDailyUptime(history, { degradedCountsAsDown: false }), 100)
})

test('invalid daily counters cannot produce a percentage', () => {
  for (const operational of [-1, NaN, Infinity, 1.5, Number.MAX_SAFE_INTEGER]) {
    assert.equal(normalizeCheckCounts({ operational, down: 1, degraded: 0, maintenance: 0 }), undefined)
  }
  assert.equal(normalizeCheckCounts({ operational: 2 }), undefined)
  assert.equal(calculateDailyUptime([]), null)
})

test('long windows exclude future days', () => {
  assert.deepEqual(filterDailyHistoryInPeriod([{ date: '2026-07-17', status: 'down' }], '7d', NOW), [])
})

test('a check exactly at now belongs to the last timeline bucket', () => {
  const history = buildTimelineHistory({ period: '1h', currentStatus: 'down', now: NOW,
    recentChecks: [{ t: new Date(NOW).toISOString(), s: 'down' }] })
  assert.equal(history.at(-1), 'incident')
})

function checksEveryMinute() {
  return Array.from({ length: TIMELINE_BUCKET_COUNT }, (_, index) => ({
    t: new Date(NOW - (TIMELINE_BUCKET_COUNT - index - 0.5) * MINUTE).toISOString(),
    s: 'degraded' as const,
  }))
}

function countDataBuckets(history: string[]) {
  return history.filter((status) => status !== 'unknown').length
}

test('1h keeps all 60 pill positions filled continuously', () => {
  const history = buildTimelineHistory({
    period: '1h',
    currentStatus: 'degraded',
    startDate: new Date(NOW - 60 * MINUTE).toISOString(),
    recentChecks: checksEveryMinute(),
    now: NOW,
  })

  assert.equal(history.length, 60)
  assert.equal(countDataBuckets(history), 60)
})

test('1h gives each pill a unique minute from 0 to 59', () => {
  assert.equal(getTimelineMinutesAgo(59, '1h'), 0)
  assert.equal(getTimelineMinutesAgo(58, '1h'), 1)
  assert.equal(getTimelineMinutesAgo(57, '1h'), 2)
  assert.equal(getTimelineMinutesAgo(0, '1h'), 59)
})

test('24h keeps its 24-minute bucket counting', () => {
  assert.equal(getTimelineMinutesAgo(59, '24h'), 0)
  assert.equal(getTimelineMinutesAgo(58, '24h'), 24)
})

test('all periods keep 60 positions and place a fresh observation on the right, even at UTC midnight', () => {
  for (const now of [NOW, Date.parse('2026-07-16T00:00Z'), Date.parse('2026-07-16T00:10Z')]) {
    const t = new Date(now).toISOString()
    for (const intervalMinutes of [1, 2, 3, 5, 10, 15, 30, 60, 1440]) {
      for (const period of ['1h', '24h', '7d', '30d'] as const) {
        const bars = buildTimelineHistory({ period, now, intervalMinutes, startDate: t,
          currentStatus: 'down', recentChecks: [{ t, s: 'down' }],
          dailyHistory: [{ date: t.slice(0, 10), status: 'down' }] })
        assert.equal(bars.length, 60)
        assert.equal(countDataBuckets(bars), 1)
        assert.equal(bars.at(-1), 'incident')
        assert.equal(getBucketEnd(59, period, now), now)
      }
    }
  }
})

test('normal probe intervals stay continuous, but a missed probe leaves a gap', () => {
  for (const intervalMinutes of [1, 2, 3, 5, 10, 15, 30, 60]) {
    const recentChecks = Array.from({ length: 60 / intervalMinutes }, (_, i) => ({
      t: new Date(NOW - (59.5 - i * intervalMinutes) * MINUTE).toISOString(), s: 'operational' as const,
    }))
    const options = { period: '1h' as const, now: NOW, currentStatus: 'operational' as const, intervalMinutes, recentChecks }
    assert.equal(countDataBuckets(buildTimelineHistory(options)), 60)
    recentChecks.splice(Math.floor(recentChecks.length / 2), 1)
    assert.equal(countDataBuckets(buildTimelineHistory(options)), 60 - intervalMinutes)
  }
})

test('24h does not bridge an outage in collection or include future checks', () => {
  const bars = buildTimelineHistory({ period: '24h', now: NOW, currentStatus: 'operational', intervalMinutes: 5,
    recentChecks: [0, 120, -30].map(m => ({ t: new Date(NOW - m * MINUTE).toISOString(), s: 'operational' })) })
  assert.equal(countDataBuckets(bars), 2)
  assert.equal(bars[54], 'operational')
  assert.equal(bars[59], 'operational')
})

test('buckets before monitoring started remain unknown without shifting positions', () => {
  const history = buildTimelineHistory({
    period: '1h',
    currentStatus: 'operational',
    startDate: new Date(NOW - 10 * MINUTE).toISOString(),
    recentChecks: [{
      t: new Date(NOW - 9.5 * MINUTE).toISOString(),
      s: 'operational',
    }],
    now: NOW,
  })

  assert.equal(countDataBuckets(history), 1)
  assert.equal(history[50], 'operational')
})

test('30d keeps missing daily history unknown instead of carrying a stale status', () => {
  const history = buildTimelineHistory({
    period: '30d',
    currentStatus: 'down',
    startDate: '2026-06-16T18:00:00.000Z',
    dailyHistory: [{ date: '2026-07-01', status: 'down' }],
    now: NOW,
  })

  assert.equal(history.filter((status) => status === 'incident').length, 2)
  assert.equal(history.filter((status) => status === 'unknown').length, 58)
})

test('7d/30d percentage counts only daily entries inside the calendar window', () => {
  const history = [
    { date: '2026-06-01', status: 'operational' as const },
    { date: '2026-06-02', status: 'operational' as const },
    { date: '2026-07-14', status: 'operational' as const },
    { date: '2026-07-15', status: 'down' as const },
    { date: '2026-07-16', status: 'operational' as const },
  ]

  for (const period of ['7d', '30d'] as const) {
    const inWindow = filterDailyHistoryInPeriod(history, period, NOW)
    assert.deepEqual(inWindow.map((day) => day.date), ['2026-07-14', '2026-07-15', '2026-07-16'])
    assert.equal(calculateUptime(inWindow.map((day) => day.status)).toFixed(2), '66.67')
  }
})

test('7d percentage ignores out-of-window days instead of slicing the last 7 entries', () => {
  const history = [
    { date: '2026-07-02', status: 'down' as const },
    { date: '2026-07-04', status: 'down' as const },
    { date: '2026-07-06', status: 'down' as const },
    { date: '2026-07-13', status: 'operational' as const },
    { date: '2026-07-14', status: 'operational' as const },
    { date: '2026-07-15', status: 'operational' as const },
    { date: '2026-07-16', status: 'operational' as const },
  ]

  // Ancien calcul fautif : slice(-7) comptait 3 jours hors fenêtre => 57.14%.
  assert.equal(calculateUptime(history.slice(-7).map((day) => day.status)).toFixed(2), '57.14')

  const inWindow = filterDailyHistoryInPeriod(history, '7d', NOW)
  assert.deepEqual(inWindow.map((day) => day.date), ['2026-07-13', '2026-07-14', '2026-07-15', '2026-07-16'])
  assert.equal(calculateUptime(inWindow.map((day) => day.status)).toFixed(2), '100.00')
})

test('an empty 7d/30d window yields no percentage instead of the 100% fallback', () => {
  const history = [{ date: '2026-06-01', status: 'operational' as const }]

  assert.equal(filterDailyHistoryInPeriod(history, '7d', NOW).length, 0)
  assert.equal(filterDailyHistoryInPeriod(history, '30d', NOW).length, 0)
  // Sans filtre, calculateUptime([]) renverrait 100% à tort (fallback statut courant).
  assert.equal(calculateUptime([], 'operational'), 100)
})

test('1h/24h keep every bucket unknown when no check landed in the window', () => {
  const history = buildTimelineHistory({
    period: '24h',
    currentStatus: 'operational',
    startDate: new Date(NOW - 60 * MINUTE).toISOString(),
    recentChecks: [],
    now: NOW,
  })

  assert.equal(history.every((status) => status === 'unknown'), true)
})

test('1h does not color buckets before the first real check', () => {
  const history = buildTimelineHistory({
    period: '1h',
    currentStatus: 'operational',
    startDate: new Date(NOW - 60 * MINUTE).toISOString(),
    recentChecks: [{ t: new Date(NOW - 9.5 * MINUTE).toISOString(), s: 'down' }],
    now: NOW,
  })

  assert.equal(history.slice(0, 50).every((status) => status === 'unknown'), true)
  assert.equal(history[50], 'incident')
  assert.equal(history.at(-1), 'unknown')
})

test('a 24h bucket keeps the worst status from its checks', () => {
  const history = buildTimelineHistory({
    period: '24h',
    currentStatus: 'operational',
    startDate: new Date(NOW - 24 * 60 * MINUTE).toISOString(),
    recentChecks: [
      { t: new Date(NOW - 10 * MINUTE).toISOString(), s: 'operational' },
      { t: new Date(NOW - 8 * MINUTE).toISOString(), s: 'down' },
    ],
    now: NOW,
  })

  assert.equal(history.at(-1), 'incident')
})

test('daily bars and percentages use exactly the retained UTC dates, including today', () => {
  for (const now of [NOW, Date.parse('2026-07-16T00:00Z')]) {
    const dailyHistory = Array.from({ length: 31 }, (_, i) => ({
      date: new Date(now - i * 86_400_000).toISOString().slice(0, 10), status: 'operational' as const,
    }))
    for (const period of ['7d', '30d'] as const) {
      const days = filterDailyHistoryInPeriod(dailyHistory, period, now)
      assert.equal(days.length, period === '7d' ? 7 : 30)
      const bars = buildTimelineHistory({ period, now, dailyHistory: days, currentStatus: 'operational' })
      assert.equal(countDataBuckets(bars), 60)
    }
  }
})

test('continuous monitoring covers the left edge between scheduled checks', () => {
  for (const intervalMinutes of [1, 2, 3, 5, 10, 15, 30, 60, 1440]) {
    const recentChecks = Array.from({ length: getMaxRecentChecks(intervalMinutes) }, (_, i) => ({
      t: new Date(NOW - (i * intervalMinutes + 0.75) * MINUTE).toISOString(), s: 'operational' as const,
    }))
    for (const period of ['1h', '24h'] as const) {
      const bars = buildTimelineHistory({ period, now: NOW, recentChecks, intervalMinutes, currentStatus: 'operational' })
      assert.equal(countDataBuckets(bars), 60, period + ' at ' + intervalMinutes)
    }
  }
})
