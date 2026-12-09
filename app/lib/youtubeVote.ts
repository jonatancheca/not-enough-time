import { loadGoogleOAuth2 } from './googleIdentity'
import { createYouTubeApiClient, YouTubeApiError, type VideoPlaylist } from './youtubeApi'
import { YOUTUBE_VOTE_SCOPE, type GoogleTokenResponse } from './youtubeAuth'
import type { PodcastDestination } from './podcasts'

export { YOUTUBE_VOTE_SCOPE } from './youtubeAuth'

async function requestGoogleToken(clientId: string, signal: AbortSignal) {
  const oauth = await loadGoogleOAuth2()
  signal.throwIfAborted()
  return new Promise<GoogleTokenResponse>((resolve, reject) => {
    oauth.initTokenClient({
      client_id: clientId,
      scope: YOUTUBE_VOTE_SCOPE,
      include_granted_scopes: false,
      callback: resolve,
      error_callback: () => reject(new Error('La autorización de YouTube no se completó.'))
    }).requestAccessToken({ prompt: 'select_account' })
  })
}

export type RequestVoteToken = (signal: AbortSignal) => Promise<GoogleTokenResponse>

async function requestWriteGrant(request: RequestVoteToken, signal: AbortSignal) {
  signal.throwIfAborted()
  let onAbort: () => void
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => reject(signal.reason)
    signal.addEventListener('abort', onAbort, { once: true })
  })
  const response = await Promise.race([request(signal), aborted]).finally(() => signal.removeEventListener('abort', onAbort))
  if (!response.access_token || !response.scope?.split(/\s+/).includes(YOUTUBE_VOTE_SCOPE)
    || !(Number(response.expires_in) > 0)) {
    throw new Error('Google no concedió el permiso para realizar esta acción en YouTube.')
  }
  return { token: response.access_token, expiresAt: Date.now() + Number(response.expires_in) * 1000 }
}

// One instance per connected viewing session. The read token remains independent.
export function createYouTubeActions(
  clientId: string,
  requestToken: RequestVoteToken = (signal) => requestGoogleToken(clientId, signal),
  onConsent?: (cancel: (() => void) | null) => void
) {
  let grant: Awaited<ReturnType<typeof requestWriteGrant>> | null = null
  let owner: string | null = null
  const controller = new AbortController()
  const options = { signal: controller.signal }

  async function run<T>(accountId: string, action: (client: ReturnType<typeof createYouTubeApiClient>) => Promise<T>): Promise<T> {
    controller.signal.throwIfAborted()
    if (!grant || owner !== accountId || grant.expiresAt <= Date.now()) {
      const consent = new AbortController()
      const closeConsent = () => consent.abort(controller.signal.reason)
      controller.signal.addEventListener('abort', closeConsent, { once: true })
      const timer = setTimeout(() => consent.abort(new Error('Google no respondió. Vuelve a intentar la autorización.')), 120_000)
      onConsent?.(() => consent.abort(new Error('Autorización cancelada.')))
      const next = await requestWriteGrant(requestToken, consent.signal).finally(() => {
        controller.signal.removeEventListener('abort', closeConsent)
        clearTimeout(timer)
        onConsent?.(null)
      })
      controller.signal.throwIfAborted()
      const client = createYouTubeApiClient({ getAccessToken: () => next.token })
      if (await client.getMyChannelId(options) !== accountId) {
        throw new Error('Elige la misma cuenta de YouTube que abriste en la aplicación.')
      }
      controller.signal.throwIfAborted()
      grant = next
      owner = accountId
    }
    const token = grant.token
    const client = createYouTubeApiClient({ getAccessToken: () => token })
    try {
      return await action(client)
    } catch (error) {
      if (error instanceof YouTubeApiError && (error.status === 401 || error.status === 403)) grant = null
      throw error
    }
  }

  return {
    setLiked: (accountId: string, videoId: string, liked: boolean) => run(accountId, (client) => client.setVideoLiked(videoId, liked, options)),
    removeFromWatchLater: (accountId: string, videoId: string) => run(accountId, (client) => client.removeFromWatchLater(videoId, options)),
    addToPlaylist: (accountId: string, title: VideoPlaylist, videoId: string) =>
      run(accountId, (client) => client.addToPlaylist(title, videoId, options)),
    removePodcast: (accountId: string, itemId: string) => run(accountId, (client) => client.removePodcast(itemId, options)),
    movePodcast: (accountId: string, playlistId: string, itemId: string, destination: PodcastDestination) =>
      run(accountId, (client) => client.movePodcast(playlistId, itemId, destination, options)),
    close() {
      controller.abort()
      grant = null
      owner = null
    }
  }
}
