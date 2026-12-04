import { ECDH } from 'node:crypto'

export interface BackgroundAlert {
  id: string
  symbol: string
  type: 'stock' | 'crypto'
  currency: string
  targetPrice: number
  direction: 'above' | 'below'
}

export interface PushSubscription {
  endpoint: string
  keys: { auth: string; p256dh: string }
}

export interface AlertSetup {
  subscription?: PushSubscription
  alerts: BackgroundAlert[]
}

export interface BackgroundAlertState extends AlertSetup {
  firedIds: string[]
  pendingDeliveryIds: string[]
  checkedAt?: string
  deliveryError?: boolean
}

const currencies = new Set([...Intl.supportedValuesOf('currency'), 'GBX'])
const idPattern = /^[A-Za-z0-9._-]{1,100}$/
const symbolPattern = /^[A-Z0-9.-]{1,12}$/
const exactPushHosts = new Set([
  'fcm.googleapis.com',
  'android.googleapis.com',
  'updates.push.services.mozilla.com',
  'push.services.mozilla.com',
  'cloud.notify.windows.com',
])

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

function base64UrlKey(value: unknown, length: number): Buffer | undefined {
  if (typeof value !== 'string' || value.length > 100 || !/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return
  const bytes = Buffer.from(value, 'base64url')
  if (bytes.length !== length || bytes.toString('base64url') !== value.replace(/=+$/, '')) return
  return bytes
}

export function parsePushSubscription(value: unknown): PushSubscription | undefined {
  const subscription = asRecord(value)
  const keys = asRecord(subscription?.keys)
  const endpoint = subscription?.endpoint
  if (typeof endpoint !== 'string' || endpoint.length > 2048 || !/^https:\/\//i.test(endpoint) || /[\s\\]/.test(endpoint)) return
  const url = URL.canParse(endpoint) ? new URL(endpoint) : undefined
  if (!url || url.protocol !== 'https:' || url.port || url.username || url.password || url.hash) return
  if (!exactPushHosts.has(url.hostname) &&
      !/^(?:[a-z0-9-]+\.)+push\.apple\.com$/.test(url.hostname) &&
      !/^wns[0-9]*(?:-[a-z0-9-]+)?\.notify\.windows\.com$/.test(url.hostname)) return

  const auth = base64UrlKey(keys?.auth, 16)
  const p256dh = base64UrlKey(keys?.p256dh, 65)
  if (!auth || !p256dh || p256dh[0] !== 4) return
  try {
    ECDH.convertKey(p256dh, 'prime256v1')
  } catch {
    return
  }
  return { endpoint: url.href, keys: { auth: auth.toString('base64url'), p256dh: p256dh.toString('base64url') } }
}

export function parseAlertSetup(value: unknown): AlertSetup | undefined {
  const input = asRecord(value)
  if (!input || !Array.isArray(input.alerts) || input.alerts.length > 50) return
  const subscription = input.subscription === undefined ? undefined : parsePushSubscription(input.subscription)
  if (input.subscription !== undefined && !subscription) return

  const alerts: BackgroundAlert[] = []
  const ids = new Set<string>()
  for (const candidate of input.alerts) {
    const alert = asRecord(candidate)
    if (!alert) return
    const { id, symbol, type, currency, targetPrice, direction } = alert
    if (typeof id !== 'string' || !idPattern.test(id) || ids.has(id) ||
        typeof symbol !== 'string' || !symbolPattern.test(symbol) ||
        (type !== 'stock' && type !== 'crypto') ||
        typeof currency !== 'string' || !currencies.has(currency) ||
        typeof targetPrice !== 'number' || !Number.isFinite(targetPrice) || targetPrice <= 0 ||
        (direction !== 'above' && direction !== 'below')) return

    ids.add(id)
    alerts.push({ id, symbol, type, currency, targetPrice, direction })
  }
  return { subscription, alerts }
}

export function readPersistedState(value: unknown): BackgroundAlertState {
  const record = asRecord(value)
  const setup = parseAlertSetup(value)
  const validIds = (ids: unknown): ids is string[] =>
    Array.isArray(ids) && ids.every(id => typeof id === 'string' && idPattern.test(id))
  if (!record || !setup || !validIds(record.firedIds) || !validIds(record.pendingDeliveryIds) ||
      (record.checkedAt !== undefined && typeof record.checkedAt !== 'string') ||
      (record.deliveryError !== undefined && typeof record.deliveryError !== 'boolean')) {
    throw new Error('Invalid background alert state')
  }

  return {
    ...setup,
    firedIds: record.firedIds,
    pendingDeliveryIds: record.pendingDeliveryIds,
    checkedAt: record.checkedAt,
    deliveryError: record.deliveryError,
  }
}

export function activeAlerts(state: BackgroundAlertState): BackgroundAlert[] {
  if (!state.subscription) return []
  const fired = new Set(state.firedIds)
  return state.alerts.filter(alert => !fired.has(alert.id))
}

export function privateStatus(publicKey: string, state: BackgroundAlertState) {
  return {
    available: true,
    publicKey,
    paired: true,
    activeIds: activeAlerts(state).map(alert => alert.id),
    triggeredIds: state.firedIds,
    checkedAt: state.checkedAt,
    deliveryError: Boolean(state.deliveryError || state.pendingDeliveryIds.length),
  }
}
