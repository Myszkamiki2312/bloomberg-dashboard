import { afterEach, expect, it, vi } from 'vitest'
import type { AssetPrice, WatchlistEntry } from '@/types'
import { displayWatchlistPrices, fetchWatchlistPrices, WatchlistPricesError, watchlistPricesKey } from './watchlistPrices'

function watchlistOf(size: number): WatchlistEntry[] {
  return Array.from({ length: size }, (_, i) => ({
    symbol: `STOCK${i + 1}`,
    name: `Stock ${i + 1}`,
    type: 'stock',
  }))
}

afterEach(() => vi.unstubAllGlobals())

it('fetches quotes after the 50th symbol in bounded batches and preserves their order', async () => {
  const watchlist = watchlistOf(101)
  const requests: string[][] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const urlObject = new URL(url, 'https://dashboard.example')
    expect(urlObject.pathname).toBe('/api/prices')
    const symbols = urlObject.searchParams.get('symbols')!.split(',')
    requests.push(symbols)
    return Response.json(symbols.map(item => ({ symbol: item.split(':')[0] })))
  }))

  const quotes = await fetchWatchlistPrices(watchlistPricesKey(watchlist)!)

  expect(requests.map(symbols => symbols.length)).toEqual([50, 50, 1])
  expect(requests.flat()).toEqual(watchlist.map(entry => `${entry.symbol}:${entry.type}`))
  expect(quotes.map(quote => quote.symbol)).toEqual(watchlist.map(entry => entry.symbol))
})

it('reports a partial failure while retaining successful batches on both sides of the error', async () => {
  const fetchMock = vi.fn()
    .mockResolvedValueOnce(Response.json([{ symbol: 'STOCK1' }]))
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json([{ symbol: 'STOCK101' }]))
  vi.stubGlobal('fetch', fetchMock)

  await expect(fetchWatchlistPrices(watchlistPricesKey(watchlistOf(101))!)).rejects.toMatchObject({
    message: 'HTTP 503',
    quotes: [{ symbol: 'STOCK1' }, { symbol: 'STOCK101' }],
  })
  expect(fetchMock).toHaveBeenCalledTimes(3)
})

it('fetches the next batch after a transport failure in the first batch', async () => {
  const fetchMock = vi.fn()
    .mockRejectedValueOnce(new Error('Network error'))
    .mockResolvedValueOnce(Response.json([{ symbol: 'STOCK51' }]))
  vi.stubGlobal('fetch', fetchMock)

  await expect(fetchWatchlistPrices(watchlistPricesKey(watchlistOf(51))!)).rejects.toMatchObject({
    message: 'Network error',
    quotes: [{ symbol: 'STOCK51' }],
  })
  expect(fetchMock).toHaveBeenCalledTimes(2)
})

it('overlays the refreshed prices without rewriting cached timestamps or replacing real prices with demo', () => {
  const first = { symbol: 'STOCK1', lastUpdated: '2026-12-04T08:00:00Z' } as AssetPrice
  const second = { ...first, symbol: 'STOCK2', quality: 'live' } satisfies AssetPrice
  const third = { ...first, symbol: 'STOCK3' }
  const refreshed = { ...first, lastUpdated: '2026-12-04T08:01:00Z' }
  const demo = { ...refreshed, symbol: 'STOCK2', quality: 'demo' } satisfies AssetPrice
  const cached = [first, second, third]
  const error = new WatchlistPricesError([refreshed, demo], new Error('HTTP 503'))

  expect(displayWatchlistPrices(cached, error)).toEqual([refreshed, second, third])
  expect(cached).toEqual([first, second, third])
})
