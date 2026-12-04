import type { AssetPrice, WatchlistEntry } from '@/types'

const PRICES_QUERY = '/api/prices?symbols='
export const PRICE_SYMBOLS_PER_REQUEST = 50

export class WatchlistPricesError extends Error {
  constructor(readonly quotes: AssetPrice[], cause: unknown) {
    super(cause instanceof Error ? cause.message : 'Błąd pobierania cen', { cause })
    this.name = 'WatchlistPricesError'
  }
}

export function watchlistPricesKey(watchlist: WatchlistEntry[]): string | null {
  if (!watchlist.length) return null
  return `${PRICES_QUERY}${watchlist.map(entry => `${entry.symbol}:${entry.type}`).join(',')}`
}

export async function fetchWatchlistPrices(key: string): Promise<AssetPrice[]> {
  const symbols = key.slice(PRICES_QUERY.length).split(',')
  const quotes: AssetPrice[] = []
  const failures: unknown[] = []

  for (let offset = 0; offset < symbols.length; offset += PRICE_SYMBOLS_PER_REQUEST) {
    const batch = symbols.slice(offset, offset + PRICE_SYMBOLS_PER_REQUEST)
    try {
      const response = await fetch(`${PRICES_QUERY}${batch.join(',')}`)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const batchQuotes: AssetPrice[] = await response.json()
      if (!Array.isArray(batchQuotes)) throw new Error('Nieprawidłowa odpowiedź z cenami')
      quotes.push(...batchQuotes)
    } catch (error) {
      failures.push(error)
    }
  }

  if (failures.length > 0) throw new WatchlistPricesError(quotes, failures[0])
  return quotes
}

export function displayWatchlistPrices(cached?: AssetPrice[], error?: WatchlistPricesError): AssetPrice[] {
  if (!error?.quotes.length) return cached ?? []
  if (!cached?.length) return error.quotes

  const bySymbol = new Map(cached.map(quote => [quote.symbol, quote]))
  for (const quote of error.quotes) {
    const previous = bySymbol.get(quote.symbol)
    if (previous && previous.quality !== 'demo' && quote.quality === 'demo') continue
    bySymbol.set(quote.symbol, quote)
  }
  return [...bySymbol.values()]
}

export function watchlistPricesWarning(error?: WatchlistPricesError): string | undefined {
  if (!error) return undefined
  return error.quotes.length ? 'Niepełne odświeżenie cen' : 'Błąd odświeżania cen'
}
