import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import Watchlist from '@/components/watchlist/Watchlist'
import PriceAlerts from './PriceAlerts'

it('shows the trigger currency and ignores demo quotes while monitoring real prices', async () => {
  const original = useStore.getState()
  const watchlist = [{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' as const }, { symbol: 'ETH', name: 'Ethereum', type: 'crypto' as const }]
  const quote = { currency: 'USD', type: 'crypto', change24h: 0, changePercent24h: 0, volume24h: 0, marketCap: 0 }
  useStore.setState({ watchlist, selectedSymbol: 'ETH', selectedType: 'crypto', baseCurrency: 'PLN', alerts: [] })
  original.addAlert({ symbol: 'BTC', targetPrice: 75_000, direction: 'above', active: true, currency: 'USD' })
  original.addAlert({ symbol: 'ETH', targetPrice: 1_000, direction: 'above', active: true, currency: 'USD' })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', vi.fn(async (url: string) => Response.json(url.startsWith('/api/prices') ? [
    { ...quote, symbol: 'BTC', name: 'Bitcoin', price: 79_300, quality: 'demo' },
    { ...quote, symbol: 'ETH', name: 'Ethereum', price: 1_500, quality: 'delayed' },
  ] : [])))
  const container = document.createElement('div')
  const root = createRoot(container)

  try {
    await act(async () => root.render(
      <SWRConfig value={{ provider: () => new Map() }}>
        <PriceAlerts />
        <Watchlist />
      </SWRConfig>
    ))
    expect(useStore.getState().alerts).toMatchObject([
      { symbol: 'BTC', active: true, triggered: false },
      { symbol: 'ETH', active: false, triggered: true },
    ])
    const add = [...container.querySelectorAll('button')].find(button => button.textContent?.trim() === '+ Alert')
    await act(async () => add?.click())
    expect(container.querySelector('input[aria-label="Cena w USD"]')).toBeTruthy()
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    vi.unstubAllGlobals()
  }
})
