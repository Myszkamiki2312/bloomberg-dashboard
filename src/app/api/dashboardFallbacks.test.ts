// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest'
import { calculateRSI } from '@/lib/utils/rsi'
import { GET as getCalendar } from './calendar/route'
import { GET as getScreener } from './screener/route'

vi.mock('@/lib/adapters', () => ({ getPrices: async () => [] }))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

it('marks a provider outage as a calendar error and offers uncached demo data', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.stubGlobal('fetch', vi.fn()
    .mockResolvedValueOnce(Response.json({ status: 'ok', result: [{
      id: 'real', title: 'Real event', country: 'PL', date: new Date().toISOString(),
    }] }))
    .mockResolvedValueOnce(new Response(null, { status: 503 })))

  const first = await getCalendar()
  const second = await getCalendar()

  expect(first.status).toBe(200)
  expect(await first.json()).toMatchObject([{ id: 'tv-real', quality: 'delayed' }])
  expect(second.status).toBe(503)
  expect(second.headers.get('Cache-Control')).toBe('no-store')
  const fallback = await second.json()
  expect(fallback.length).toBeGreaterThan(0)
  expect(fallback.every((event: { quality: string }) => event.quality === 'demo')).toBe(true)
})

it('calculates the crypto screener RSI from daily closes', async () => {
  const start = Date.UTC(2026, 9, 1)
  const candles = Array.from({ length: 180 }, (_, i) => {
    const time = start + (i + 1) * 4 * 3_600_000
    const day = 100 + Math.floor(i / 6)
    const close = day + [0, 3, 5, 3, 1, 0][i % 6]
    return [time, close, close, close, close]
  })
  vi.stubGlobal('fetch', vi.fn(async (url: string) =>
    url.includes('api.coingecko.com') ? Response.json(candles) : new Response(null, { status: 503 })
  ))

  const rows = await (await getScreener()).json()
  const btc = rows.find((row: { symbol: string }) => row.symbol === 'BTC')
  const dailyCloses = candles.filter((_, i) => i % 6 === 5).map(bar => bar[4])

  expect(btc.rsi).toBe(calculateRSI(dailyCloses))
  expect(btc.rsi).not.toBe(calculateRSI(candles.map(bar => bar[4])))
})
