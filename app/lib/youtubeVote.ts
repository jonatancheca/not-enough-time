import { loadGoogleOAuth2 } from './googleIdentity'
import { createYouTubeApiClient, YouTubeApiError } from './youtubeApi'
import type { GoogleTokenResponse } from './youtubeAuth'

export const YOUTUBE_VOTE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl'

async function requestVoteGrant(clientId: string) {
  const oauth = await loadGoogleOAuth2()
  const response = await new Promise<GoogleTokenResponse>((resolve, reject) => {
    oauth.initTokenClient({
      client_id: clientId,
      scope: YOUTUBE_VOTE_SCOPE,
      include_granted_scopes: false,
      callback: resolve,
      error_callback: () => reject(new Error('La autorización del voto no se completó.'))
    }).requestAccessToken({ prompt: 'select_account' })
  })
  if (!response.access_token || !response.scope?.split(/\s+/).includes(YOUTUBE_VOTE_SCOPE)
    || !(Number(response.expires_in) > 0)) {
    throw new Error('Google no concedió el permiso para dar «Me gusta». Puedes seguir viendo vídeos.')
  }
  return { token: response.access_token, expiresAt: Date.now() + Number(response.expires_in) * 1000 }
}

// One instance per connected viewing session. The read token remains independent.
export function createYouTubeVoter(clientId: string) {
  let grant: Awaited<ReturnType<typeof requestVoteGrant>> | null = null
  let owner: string | null = null
  const controller = new AbortController()
  const options = { signal: controller.signal }

  async function like(accountId: string, videoId: string) {
    controller.signal.throwIfAborted()
    if (!grant || owner !== accountId || grant.expiresAt <= Date.now()) {
      const next = await requestVoteGrant(clientId)
      controller.signal.throwIfAborted()
      const client = createYouTubeApiClient({ getAccessToken: () => next.token })
      if (await client.getMyChannelId(options) !== accountId) {
        throw new Error('Elige la misma cuenta de YouTube que abriste en la aplicación.')
      }
      controller.signal.throwIfAborted()
      grant = next
      owner = accountId
    }
    const client = createYouTubeApiClient({ getAccessToken: () => grant?.token ?? null })
    try {
      await client.likeVideo(videoId, options)
    } catch (error) {
      if (error instanceof YouTubeApiError && (error.status === 401 || error.status === 403)) grant = null
      throw error
    }
  }

  return {
    like,
    close() {
      controller.abort()
      grant = null
      owner = null
    }
  }
}
