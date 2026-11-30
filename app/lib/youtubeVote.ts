import { loadGoogleOAuth2 } from './googleIdentity'
import { createYouTubeApiClient, YouTubeApiError, type VideoPlaylist } from './youtubeApi'
import type { GoogleTokenResponse } from './youtubeAuth'

export const YOUTUBE_VOTE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'

async function requestWriteGrant(clientId: string) {
  const oauth = await loadGoogleOAuth2()
  const response = await new Promise<GoogleTokenResponse>((resolve, reject) => {
    oauth.initTokenClient({
      client_id: clientId,
      scope: YOUTUBE_VOTE_SCOPE,
      include_granted_scopes: false,
      callback: resolve,
      error_callback: () => reject(new Error('La autorización de YouTube no se completó.'))
    }).requestAccessToken({ prompt: 'select_account' })
  })
  if (!response.access_token || !response.scope?.split(/\s+/).includes(YOUTUBE_VOTE_SCOPE)
    || !(Number(response.expires_in) > 0)) {
    throw new Error('Google no concedió el permiso para realizar esta acción en YouTube.')
  }
  return { token: response.access_token, expiresAt: Date.now() + Number(response.expires_in) * 1000 }
}

// One instance per connected viewing session. The read token remains independent.
export function createYouTubeActions(clientId: string) {
  let grant: Awaited<ReturnType<typeof requestWriteGrant>> | null = null
  let owner: string | null = null
  const controller = new AbortController()
  const options = { signal: controller.signal }

  async function run(accountId: string, action: (client: ReturnType<typeof createYouTubeApiClient>) => Promise<void>) {
    controller.signal.throwIfAborted()
    if (!grant || owner !== accountId || grant.expiresAt <= Date.now()) {
      const next = await requestWriteGrant(clientId)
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
      await action(client)
    } catch (error) {
      if (error instanceof YouTubeApiError && (error.status === 401 || error.status === 403)) grant = null
      throw error
    }
  }

  return {
    like: (accountId: string, videoId: string) => run(accountId, (client) => client.likeVideo(videoId, options)),
    addToPlaylist: (accountId: string, title: VideoPlaylist, videoId: string) =>
      run(accountId, (client) => client.addToPlaylist(title, videoId, options)),
    close() {
      controller.abort()
      grant = null
      owner = null
    }
  }
}
