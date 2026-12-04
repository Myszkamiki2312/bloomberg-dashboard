import { BlobPreconditionFailedError, get, put } from '@vercel/blob'
import { readPersistedState, type BackgroundAlertState } from './model'

const path = 'background-alerts/state-v1.json'

export async function readBackgroundAlertState(): Promise<{ state: BackgroundAlertState; etag?: string }> {
  const blob = await get(path, { access: 'private', useCache: false, abortSignal: AbortSignal.timeout(7000) })
  if (!blob) return { state: { alerts: [], firedIds: [], pendingDeliveryIds: [] } }
  if (blob.statusCode !== 200 || !blob.blob.etag) throw new Error('Background alert storage unavailable')
  return {
    state: readPersistedState(await new Response(blob.stream).json()),
    etag: blob.blob.etag,
  }
}

export async function updateBackgroundAlertState<T>(
  update: (state: BackgroundAlertState) => { state?: BackgroundAlertState; result: T },
): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const snapshot = await readBackgroundAlertState()
    const { state, result } = update(snapshot.state)
    if (!state) return result
    try {
      await put(path, JSON.stringify(state), {
        access: 'private',
        addRandomSuffix: false,
        contentType: 'application/json',
        allowOverwrite: Boolean(snapshot.etag),
        ifMatch: snapshot.etag,
        abortSignal: AbortSignal.timeout(7000),
      })
      return result
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) continue
      // Another request may have created the object between our first read and create.
      if (!snapshot.etag && (await readBackgroundAlertState()).etag) continue
      throw error
    }
  }
  throw new Error('Concurrent background alert update did not settle')
}
