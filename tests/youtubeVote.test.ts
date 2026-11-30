import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GoogleOAuth2Api } from '../app/lib/youtubeAuth'
import { loadGoogleOAuth2 } from '../app/lib/googleIdentity'
import { createYouTubeActions, YOUTUBE_VOTE_SCOPE } from '../app/lib/youtubeVote'

vi.mock('../app/lib/googleIdentity', () => ({ loadGoogleOAuth2: vi.fn() }))

function setup(channel: string, allow = true) {
  let grants = 0
  const google: GoogleOAuth2Api = {
    initTokenClient(config) {
      expect(config.scope).toBe(YOUTUBE_VOTE_SCOPE)
      return { requestAccessToken() {
        grants += 1
        config.callback(allow
          ? { access_token: 'fixture', expires_in: 3600, scope: config.scope }
          : { error: 'access_denied' })
      } }
    },
    revoke: vi.fn()
  }
  vi.mocked(loadGoogleOAuth2).mockResolvedValue(google)
  const fetcher = vi.fn<typeof fetch>(async (url, init) => {
    if (init?.method === 'POST') return new Response(null, { status: 204 })
    expect(new URL(String(url)).pathname).toBe('/youtube/v3/channels')
    return Response.json({ items: [{ id: channel }] })
  })
  vi.stubGlobal('fetch', fetcher)
  return { fetcher, grants: () => grants }
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

describe('YouTube voting authorization', () => {
  it('requires an explicit vote, checks the account and reuses the session grant', async () => {
    const { fetcher, grants } = setup('owner')
    const voter = createYouTubeActions('client')
    expect(grants()).toBe(0)
    await voter.like('owner', 'first')
    await voter.like('owner', 'second')
    expect(grants()).toBe(1)
    expect(fetcher.mock.calls.map(([, init]) => init?.method)).toEqual(['GET', 'POST', 'POST'])
    voter.close()
    await expect(voter.like('owner', 'late')).rejects.toThrow()
    expect(fetcher).toHaveBeenCalledTimes(3)
  })

  it('refuses a grant for another channel before posting a rating', async () => {
    const { fetcher } = setup('other')
    await expect(createYouTubeActions('client').like('owner', 'video')).rejects.toThrow(/misma cuenta/)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(fetcher.mock.calls[0]?.[1]?.method).toBe('GET')
  })

  it('keeps a denied vote off YouTube', async () => {
    const { fetcher } = setup('owner', false)
    await expect(createYouTubeActions('client').like('owner', 'video')).rejects.toThrow(/no concedió/)
    expect(fetcher).not.toHaveBeenCalled()
  })
})
