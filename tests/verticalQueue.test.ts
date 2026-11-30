import { describe, expect, it } from 'vitest'
import { getVerticalVideos, pendingVerticals } from '../app/lib/verticalQueue'
import type { PublishedVideo } from '../app/lib/youtubeTypes'

const now = new Date('2026-11-30T12:00:00Z')
function video(id: string, day: number, overrides: Partial<PublishedVideo> = {}): PublishedVideo {
  return {
    id, title: id, channelId: 'a', url: '', thumbnailUrl: '', durationIso: 'PT12M', durationSeconds: 720,
    publishedAt: new Date(now.getTime() - day * 86400000).toISOString(),
    liveStatus: 'none', isVertical: true, likedByMe: false, ...overrides
  }
}

describe('vertical queue', () => {
  it('starts strictly after the latest liked portrait publication across all channels', () => {
    const ordered = getVerticalVideos([
      video('next', 2, { channelId: 'b' }), video('old', 15), video('reference', 3, { likedByMe: true }),
      video('same-time', 3), video('earlier-like', 10, { channelId: 'b', likedByMe: true }),
      video('newest', 1), video('wide-liked', 0, { isVertical: false, likedByMe: true }),
      video('unknown', 1, { isVertical: undefined }), video('ended-live', 1, { liveStatus: 'completed' }),
      video('outside', 31), video('future', -1)
    ], now)
    expect(pendingVerticals(ordered, null).map((v) => v.id)).toEqual(['next', 'newest'])
  })

  it('resumes a liked current video, then preserves pending videos with the same timestamp', () => {
    const first = video('a', 3)
    const second = video('b', 3, { likedByMe: true })
    const videos = getVerticalVideos([second, first, video('c', 1)], now)
    const saved = { id: first.id, publishedAt: first.publishedAt, seconds: 12, finished: false }
    expect(pendingVerticals(videos, saved)[0]?.id).toBe('a')
    expect(pendingVerticals(videos, { ...saved, finished: true })[0]?.id).toBe('b')
    expect(pendingVerticals(videos.slice(1), saved)[0]?.id).toBe('b')
    expect(pendingVerticals([first], null)).toEqual([first])
  })
})
