import webPush from 'web-push'
import type { AssetPrice } from '@/types'
import { getPrices } from '@/lib/adapters'
import { formatPrice } from '@/lib/utils/formatters'
import { activeAlerts, type BackgroundAlert } from './model'
import type { getBackgroundAlertsSettings } from './settings'
import { readBackgroundAlertState, updateBackgroundAlertState } from './store'

const maximumQuoteAgeMs = 15 * 60_000
type VapidDetails = NonNullable<ReturnType<typeof getBackgroundAlertsSettings>>['vapidDetails']

function priceKey(asset: Pick<AssetPrice, 'symbol' | 'type'>): string {
  return `${asset.type}:${asset.symbol}`
}

function matches(alert: BackgroundAlert, quote: AssetPrice | undefined, now: number): quote is AssetPrice {
  if (!quote || quote.currency !== alert.currency || (quote.quality !== 'live' && quote.quality !== 'delayed') ||
      !Number.isFinite(quote.price) || quote.price <= 0) return false
  const age = now - Date.parse(quote.lastUpdated)
  if (!Number.isFinite(age) || age < 0 || age > maximumQuoteAgeMs) return false
  return alert.direction === 'above' ? quote.price >= alert.targetPrice : quote.price <= alert.targetPrice
}

export async function checkBackgroundAlerts(vapidDetails: VapidDetails) {
  const { state: snapshot } = await readBackgroundAlertState()
  const alerts = activeAlerts(snapshot)
  if (!alerts.length) return { checked: 0, triggered: 0, deliveryError: false }

  const symbols = [...new Map(alerts.map(({ symbol, type }) => [priceKey({ symbol, type }), { symbol, type }])).values()]
  // An exchange ticker and a crypto ticker can share the same spelling.
  const prices = await Promise.all(['stock', 'crypto'].map(type => {
    const batch = symbols.filter(asset => asset.type === type)
    return batch.length ? getPrices(batch) : []
  }))
  const bySymbol = new Map(prices.flat().map(quote => [priceKey(quote), quote]))
  const evaluatedAt = Date.now()
  if (!alerts.some(alert => matches(alert, bySymbol.get(priceKey(alert)), evaluatedAt))) {
    return { checked: alerts.length, triggered: 0, deliveryError: false }
  }

  const claim = await updateBackgroundAlertState(state => {
    const currentAlerts = activeAlerts(state)
    const subscription = state.subscription
    if (!subscription || !currentAlerts.length) return { result: null }

    const now = Date.now()
    const deliveries = currentAlerts.flatMap(alert => {
      const quote = bySymbol.get(priceKey(alert))
      return matches(alert, quote, now) ? [{ alert, quote }] : []
    })
    const ids = deliveries.map(({ alert }) => alert.id)
    if (!ids.length) return { result: null }
    return {
      state: {
        ...state,
        firedIds: [...state.firedIds, ...ids],
        pendingDeliveryIds: [...state.pendingDeliveryIds, ...ids],
        checkedAt: new Date(now).toISOString(),
      },
      result: { subscription, deliveries, ids },
    }
  })

  if (!claim?.ids.length) return { checked: alerts.length, triggered: 0, deliveryError: false }

  // The claim is durable before dispatch. A timeout may mean the push service already
  // accepted it, so a failed or interrupted delivery is never retried for this alert ID.
  // web-push uses https.request and rejects all non-2xx responses, including redirects.
  const attempts = await Promise.allSettled(claim.deliveries.map(async ({ alert, quote }) => {
    await webPush.sendNotification(claim.subscription, JSON.stringify({
      title: `Alert cenowy · ${alert.symbol}`,
      body: `${formatPrice(quote.price)} ${alert.currency} ${alert.direction === 'above' ? '≥' : '≤'} ${formatPrice(alert.targetPrice)} ${alert.currency}`,
      tag: `background-alert-${alert.id}`,
      url: '/',
    }), { vapidDetails, timeout: 8000, TTL: 900 })
  }))
  const deliveryError = attempts.some(result => result.status === 'rejected')
  const resolvedIds = new Set(claim.ids)
  await updateBackgroundAlertState(state => ({
    state: {
      ...state,
      pendingDeliveryIds: state.pendingDeliveryIds.filter(id => !resolvedIds.has(id)),
      deliveryError: Boolean(state.deliveryError || deliveryError),
    },
    result: undefined,
  }))

  return { checked: alerts.length, triggered: claim.ids.length, deliveryError }
}
