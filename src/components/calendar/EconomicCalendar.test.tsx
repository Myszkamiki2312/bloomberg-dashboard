import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import useSWR from 'swr'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EconomicEvent } from '@/types'
import EconomicCalendar from './EconomicCalendar'

vi.mock('swr', () => ({ default: vi.fn() }))

const event: EconomicEvent = {
  id: 'release-1',
  date: '2026-12-03',
  time: '14:30',
  country: 'US',
  flag: '🇺🇸',
  event: 'Odczyt inflacji',
  importance: 'high',
}

afterEach(() => vi.unstubAllGlobals())

describe('EconomicCalendar', () => {
  it.each([
    ['delayed', 'OPÓŹNIONE'],
    ['demo', 'DEMO'],
    ['live', 'BIEŻĄCE'],
  ] as const)('shows the %s status and polls every 15 minutes', (quality, badge) => {
    vi.stubGlobal('React', React)
    vi.mocked(useSWR).mockReturnValue({
      data: [{ ...event, quality }],
      error: undefined,
      isLoading: false,
      isValidating: false,
      mutate: vi.fn(),
    })

    const html = renderToStaticMarkup(<EconomicCalendar />)

    expect(html).toContain(`>${badge}</span>`)
    expect(useSWR).toHaveBeenLastCalledWith('/api/calendar', expect.any(Function), expect.objectContaining({
      refreshInterval: 15 * 60_000,
    }))
  })
})
