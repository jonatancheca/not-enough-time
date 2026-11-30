import { describe, expect, it, vi } from 'vitest'
import { createYouTubeSnapshotLoader, loadYouTubeAccountId } from '../app/lib/youtubeLoader'
import type { PublishedVideo, SubscribedChannel, YouTubeClient } from '../app/lib/youtubeTypes'

const subscriptions: SubscribedChannel[] = [
  channel('alpha'),
  channel('beta')
]

describe('YouTube snapshot loader', () => {
  it('uses the authorized YouTube channel ID as stable account identity', async () => {
    const client = fakeClient()
    const controller = new AbortController()

    await expect(loadYouTubeAccountId(client, controller.signal)).resolves.toBe('owner-channel-id')
    expect(client.getMyChannelId).toHaveBeenCalledWith({ signal: controller.signal })
  })

  it('keeps successful channels when another channel fails', async () => {
    const client = fakeClient()
    vi.mocked(client.listRecentUploads).mockImplementation(async ([channelId]) => {
      if (channelId === 'beta') {
        throw new Error('beta failed')
      }

      return [{ id: 'alpha-video', channelId: 'alpha', publishedAt: '2026-09-18T12:00:00.000Z' }]
    })
    vi.mocked(client.listVideoDetails).mockResolvedValue([video('alpha-video', 'alpha')])
    vi.mocked(client.getVideoLikes).mockResolvedValue(new Map([['alpha-video', true]]))
    const load = createYouTubeSnapshotLoader({
      getClient: () => client,
      now: () => new Date('2026-09-19T12:00:00.000Z')
    })

    const result = await load({
      accountId: 'owner-channel-id',
      previous: null,
      signal: new AbortController().signal
    })

    expect(result.subscriptions).toEqual(subscriptions)
    expect(result.channels[0]).toEqual({ channelId: 'alpha', videos: [{ ...video('alpha-video', 'alpha'), likedByMe: true }] })
    expect(result.channels[1]).toMatchObject({ channelId: 'beta', error: expect.any(Error) })
  })

  it('stores the dates of eligible Shorts votes with the snapshot, including confirmed empty votes', async () => {
    const client = fakeClient()
    const videos = ['liked', 'unliked', 'unknown', 'wide'].map((id) => ({
      ...video(id, 'alpha'), isVertical: id !== 'wide'
    }))
    vi.mocked(client.listMySubscriptions).mockResolvedValue([channel('alpha')])
    vi.mocked(client.listRecentUploads).mockResolvedValue(videos)
    vi.mocked(client.listVideoDetails).mockResolvedValue(videos)
    vi.mocked(client.getVideoLikes).mockResolvedValue(new Map([['liked', true], ['unliked', false], ['wide', true]]))
    const likedAt = '2026-09-19T10:00:00.000Z'
    vi.mocked(client.listVerticalLikes).mockResolvedValue([{ id: 'liked', likedAt }])
    const load = createYouTubeSnapshotLoader({ getClient: () => client, now: () => new Date('2026-09-19T12:00:00Z') })
    const signal = new AbortController().signal
    const result = await load({ accountId: 'owner', previous: null, signal })

    expect(client.listVerticalLikes).toHaveBeenCalledWith(['liked', 'unknown'], { signal })
    expect(result.channels[0]).toMatchObject({ videos: [
      { id: 'liked', verticalLikedAt: likedAt }, { id: 'unliked', verticalLikedAt: null },
      { id: 'unknown', verticalLikedAt: null, likedByMe: false }, { id: 'wide' }
    ] })
  })

  it('keeps an existing playback snapshot when the vote playlist cannot be refreshed', async () => {
    const client = fakeClient()
    const liked = { ...video('previous-like', 'alpha'), isVertical: true }
    vi.mocked(client.listRecentUploads).mockResolvedValue([liked])
    vi.mocked(client.listVideoDetails).mockResolvedValue([liked])
    vi.mocked(client.listVerticalLikes).mockRejectedValue(new Error('playlist unavailable'))
    const now = new Date('2026-09-19T12:00:00Z')
    const previous = {
      version: 1 as const, accountId: 'owner', subscriptions, channelUpdatedAt: {}, failedChannelIds: [],
      updatedAt: now.toISOString(), lastCompleteSyncAt: now.toISOString(), videos: [{ ...liked, verticalLikedAt: null }]
    }
    const load = createYouTubeSnapshotLoader({ getClient: () => client, now: () => now })
    await expect(load({ accountId: 'owner', previous, signal: new AbortController().signal })).rejects.toThrow('playlist unavailable')
  })

  it('keeps publication data when ratings are unavailable', async () => {
    const client = fakeClient()
    const upload = video('alpha-video', 'alpha')
    vi.mocked(client.listMySubscriptions).mockResolvedValue([channel('alpha')])
    vi.mocked(client.listRecentUploads).mockResolvedValue([upload])
    vi.mocked(client.listVideoDetails).mockResolvedValue([upload])
    vi.mocked(client.getVideoLikes).mockRejectedValue(new Error('ratings unavailable'))
    const load = createYouTubeSnapshotLoader({ getClient: () => client })

    const result = await load({ accountId: 'owner', previous: null, signal: new AbortController().signal })

    expect(result.channels).toEqual([{ channelId: 'alpha', videos: [upload] }])
    expect(upload.likedByMe).toBeUndefined()
  })

  it('retries selected channels without reloading subscriptions', async () => {
    const client = fakeClient()
    const load = createYouTubeSnapshotLoader({ getClient: () => client })
    const previous = {
      version: 1 as const,
      accountId: 'owner-channel-id',
      subscriptions,
      videos: [],
      channelUpdatedAt: {},
      updatedAt: '2026-09-19T12:00:00.000Z',
      lastCompleteSyncAt: null,
      failedChannelIds: ['beta']
    }

    const result = await load({
      accountId: 'owner-channel-id',
      previous,
      signal: new AbortController().signal,
      channelIds: ['beta']
    })

    expect(client.listMySubscriptions).not.toHaveBeenCalled()
    expect(client.listRecentUploads).toHaveBeenCalledTimes(1)
    expect(result.subscriptions).toBeUndefined()
    expect(result.channels).toEqual([{ channelId: 'beta', videos: [] }])
  })
})

function fakeClient(): YouTubeClient {
  return {
    getMyChannelId: vi.fn(async () => 'owner-channel-id'),
    listMySubscriptions: vi.fn(async () => subscriptions),
    listRecentUploads: vi.fn(async () => []),
    getVideoLikes: vi.fn(async () => new Map<string, boolean>()),
    listVerticalLikes: vi.fn(async () => []),
    listVideoDetails: vi.fn(async () => [])
  }
}

function channel(id: string): SubscribedChannel {
  return {
    id,
    title: id,
    avatarUrl: `https://example.com/${id}.jpg`,
    url: `https://www.youtube.com/channel/${id}`
  }
}

function video(id: string, channelId: string): PublishedVideo {
  return {
    id,
    channelId,
    title: id,
    publishedAt: '2026-09-18T12:00:00.000Z',
    durationIso: 'PT10M',
    durationSeconds: 600,
    thumbnailUrl: `https://example.com/${id}.jpg`,
    url: `https://www.youtube.com/watch?v=${id}`,
    liveStatus: 'none'
  }
}
