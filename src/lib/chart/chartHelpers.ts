import type { Time } from 'lightweight-charts'
import type { OHLCBar } from '@/types'

export function cleanBars(data: OHLCBar[]): OHLCBar[] {
  if (!data.length) return []
  const sorted = [...data].sort((a, b) => a.time.localeCompare(b.time))
  // Keep the latest version of any duplicate daily bar.
  const deduped = sorted.filter((bar, i, arr) =>
    i === arr.length - 1 || bar.time !== arr[i + 1].time
  ).filter(b => isFinite(b.close) && b.close > 0)

  if (!deduped.length) return []

  // Median-based outlier filter — removes anomalous bars (>80% deviation from median)
  const closes = [...deduped].map(b => b.close).sort((a, b) => a - b)
  const median = closes[Math.floor(closes.length / 2)]
  return deduped.filter(b => b.close >= median * 0.2 && b.close <= median * 5)
}

export function formatChartDate(time: Time): string {
  const day = timeKey(time)
  const date = new Date(`${day}T00:00:00Z`)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return ''

  return date.toLocaleDateString('pl-PL', {
    timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric',
  })
}

// Match chart bars and crosshair events to the same UTC news day.
export function timeKey(time: Time | string): string {
  if (typeof time === 'string') return time.slice(0, 10)
  if (typeof time === 'object' && time !== null && 'year' in time) {
    return `${time.year}-${String(time.month).padStart(2, '0')}-${String(time.day).padStart(2, '0')}`
  }
  const date = new Date(Number(time) * 1000)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : ''
}

export function nearestBarTime(bars: OHLCBar[], targetMs: number): string | null {
  if (!bars.length) return null
  let closest = bars[0]
  let closestDiff = Math.abs(new Date(bars[0].time).getTime() - targetMs)
  for (const bar of bars) {
    const diff = Math.abs(new Date(bar.time).getTime() - targetMs)
    if (diff < closestDiff) {
      closest = bar
      closestDiff = diff
    }
  }
  // Don't attach news to a bar more than 2 days away from its publish date
  return closestDiff <= 2 * 86_400_000 ? closest.time : null
}
