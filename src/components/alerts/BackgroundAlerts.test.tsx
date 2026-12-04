import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { SWRConfig } from 'swr'
import { expect, it, vi } from 'vitest'
import { useStore } from '@/lib/store/useStore'
import BackgroundAlerts from './BackgroundAlerts'

it('pairs on explicit click, suppresses local alerts and unsubscribes only after the server stops', async () => {
  const original = useStore.getState()
  const registration = Object.getOwnPropertyDescriptor(navigator, 'serviceWorker')
  const subscription = { endpoint: 'https://push.example/endpoint', keys: { auth: 'test-auth', p256dh: 'test-public' } }
  const unsubscribe = vi.fn(async () => true)
  const subscribe = vi.fn(async () => ({ toJSON: () => subscription, unsubscribe }))
  const getSubscription = vi.fn(async () => ({ toJSON: () => subscription, unsubscribe }))
    .mockResolvedValueOnce(null as unknown as { toJSON: () => typeof subscription; unsubscribe: typeof unsubscribe })
  const permission = vi.fn(async () => 'granted')
  const publicKey = btoa(`\x04${'a'.repeat(64)}`).replace(/=+$/, '')
  let resolveSave: ((response: Response) => void) | undefined
  let resolveStop: ((response: Response) => void) | undefined
  const fetchMock = vi.fn(async (_url: string, init?: RequestInit): Promise<Response> => {
    if (init?.method === 'PUT') return new Promise(resolve => { resolveSave = resolve })
    if (init?.method === 'DELETE') return new Promise(resolve => { resolveStop = resolve })
    return Response.json({ available: true, publicKey })
  })
  useStore.setState({
    watchlist: [{ symbol: 'BTC', name: 'Bitcoin', type: 'crypto' }],
    alerts: [
      { id: 'real-alert', symbol: 'BTC', targetPrice: 100, currency: 'USD', direction: 'above', active: true, triggered: false, createdAt: '' },
      { id: 'local-alert', symbol: 'ETH', targetPrice: 200, currency: 'USD', direction: 'above', active: true, triggered: false, createdAt: '' },
    ],
    backgroundAlertIds: [], pendingBackgroundAlertIds: [], backgroundTriggeredIds: [],
  })
  vi.stubGlobal('React', React)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('isSecureContext', true)
  vi.stubGlobal('Notification', { permission: 'default', requestPermission: permission })
  vi.stubGlobal('PushManager', function PushManager() {})
  vi.stubGlobal('fetch', fetchMock)
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: { ready: Promise.resolve({ pushManager: { subscribe, getSubscription } }) },
  })
  const container = document.createElement('div')
  const root = createRoot(container)
  const button = (label: string) => [...container.querySelectorAll('button')].find(item => item.textContent === label)

  try {
    await act(async () => root.render(<SWRConfig value={{ provider: () => new Map() }}><BackgroundAlerts quoteCurrencies={{}} /></SWRConfig>))
    expect(permission).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
    const code = container.querySelector<HTMLInputElement>('input[type="password"]')!
    code.value = 'test-pairing'
    expect(button('Sparuj i zapisz alerty')?.disabled).toBe(false)
    await act(async () => button('Sparuj i zapisz alerty')?.click())
    expect(permission).toHaveBeenCalledOnce()
    expect(code.value).toBe('')
    const request = fetchMock.mock.calls.find(([, init]) => init?.method === 'PUT')?.[1]
    expect(request?.headers).toMatchObject({ Authorization: 'Bearer test-pairing' })
    expect(JSON.parse(String(request?.body))).toEqual({
      subscription,
      alerts: [{ id: 'real-alert', symbol: 'BTC', type: 'crypto', currency: 'USD', targetPrice: 100, direction: 'above' }],
    })
    expect(useStore.getState().pendingBackgroundAlertIds).toEqual(['real-alert'])
    await act(async () => useStore.getState().checkAlerts({ BTC: 150 }, { BTC: 'USD' }))
    expect(useStore.getState().alerts[0].triggered).toBe(false)

    await act(async () => resolveSave?.(Response.json({ available: true, paired: true, publicKey, activeIds: ['real-alert'], triggeredIds: [] })))
    expect(useStore.getState().backgroundAlertIds).toEqual(['real-alert'])
    expect(useStore.getState().pendingBackgroundAlertIds).toEqual([])

    await act(async () => button('Zatrzymaj alerty w tle')?.click())
    expect(unsubscribe).not.toHaveBeenCalled()
    await act(async () => resolveStop?.(Response.json({ available: true, paired: true, publicKey, activeIds: [], triggeredIds: ['real-alert'] })))
    expect(unsubscribe).toHaveBeenCalledOnce()
    expect(useStore.getState().backgroundAlertIds).toEqual([])
    expect(useStore.getState().alerts[0]).toMatchObject({ active: false, triggered: true })
  } finally {
    await act(async () => root.unmount())
    useStore.setState(original)
    if (registration) Object.defineProperty(navigator, 'serviceWorker', registration)
    else Reflect.deleteProperty(navigator, 'serviceWorker')
    vi.unstubAllGlobals()
  }
})
