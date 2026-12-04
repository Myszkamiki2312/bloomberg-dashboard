import type { WatchlistEntry } from '@/types'

export function watchlistPricesKey(watchlist: WatchlistEntry[]): string | null {
  if (!watchlist.length) return null
  return `/api/prices?symbols=${watchlist.map(entry => `${entry.symbol}:${entry.type}`).join(',')}`
}
