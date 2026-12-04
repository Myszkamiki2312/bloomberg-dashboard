import { NextResponse } from 'next/server'
import { checkBackgroundAlerts } from '@/lib/backgroundAlerts/check'
import { getBackgroundAlertsSettings, hasBearer } from '@/lib/backgroundAlerts/settings'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 60

const headers = { 'Cache-Control': 'no-store' }

export async function POST(request: Request) {
  const settings = getBackgroundAlertsSettings()
  if (!settings || !hasBearer(request, settings.cronSecret)) {
    return NextResponse.json({ error: 'Brak autoryzacji.' }, { headers, status: 401 })
  }
  try {
    return NextResponse.json(await checkBackgroundAlerts(settings.vapidDetails), { headers })
  } catch {
    return NextResponse.json({ error: 'Nie udało się sprawdzić cen.' }, { headers, status: 503 })
  }
}
