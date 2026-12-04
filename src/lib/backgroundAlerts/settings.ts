import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const OWNER_COOKIE = 'bloomberg-background-alerts'

export function getBackgroundAlertsSettings() {
  const ownerToken = process.env.BACKGROUND_ALERTS_OWNER_TOKEN
  const cronSecret = process.env.BACKGROUND_ALERTS_CRON_SECRET
  const publicKey = process.env.BACKGROUND_ALERTS_VAPID_PUBLIC_KEY
  const privateKey = process.env.BACKGROUND_ALERTS_VAPID_PRIVATE_KEY
  const subject = process.env.BACKGROUND_ALERTS_VAPID_SUBJECT
  const hasBlobAccess = process.env.BLOB_READ_WRITE_TOKEN || (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN)
  if (!ownerToken || !cronSecret || ownerToken === cronSecret || !publicKey || !privateKey || !subject || !hasBlobAccess) return null

  return { ownerToken, cronSecret, vapidDetails: { publicKey, privateKey, subject } }
}

function equalsSecret(supplied: string | undefined, expected: string): boolean {
  if (!supplied) return false
  const hash = (value: string) => createHash('sha256').update(value).digest()
  return timingSafeEqual(hash(supplied), hash(expected))
}

export function hasBearer(request: Request, secret: string): boolean {
  return equalsSecret(request.headers.get('authorization') ?? undefined, `Bearer ${secret}`)
}

export function ownerCookieValue(ownerToken: string): string {
  return createHmac('sha256', ownerToken).update('bloomberg-dashboard:background-alerts:owner:v1').digest('base64url')
}

export function hasOwnerCookie(value: string | undefined, ownerToken: string): boolean {
  return equalsSecret(value, ownerCookieValue(ownerToken))
}
