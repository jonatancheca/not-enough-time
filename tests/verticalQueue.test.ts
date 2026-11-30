import { describe, expect, it } from 'vitest'
import { getVerticalVideos, matchingVerticalProgress, pendingVerticals } from '../app/lib/verticalQueue'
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
  it('starts strictly after the selected reference across all channels', () => {
    const ordered = getVerticalVideos([
      video('next', 2, { channelId: 'b' }), video('old', 15), video('reference', 3, { likedByMe: true }),
      video('same-time', 3), video('earlier-like', 10, { channelId: 'b', likedByMe: true }),
      video('newest', 1), video('wide-liked', 0, { isVertical: false, likedByMe: true }),
      video('unknown', 1, { isVertical: undefined }), video('ended-live', 1, { liveStatus: 'completed' }),
      video('outside', 31), video('future', -1)
    ], now)
    expect(pendingVerticals(ordered, null, { id: 'reference', likedAt: now.toISOString() }).map((v) => v.id)).toEqual(['next', 'newest'])
  })

  it('opens the next publication after the latest vote despite legacy or differently anchored progress', () => {
    const reference = { id: 'e2sUEzgvOxs', likedAt: now.toISOString() }
    const savedVideo = video('F2F0bWrZa2I', 1)
    const ordered = getVerticalVideos([savedVideo, video('lifvcMFafUs', 3), video(reference.id, 4)], now)
    const legacy = { id: savedVideo.id, publishedAt: savedVideo.publishedAt, seconds: 2, finished: false }
    for (const saved of [legacy, { ...legacy, reference: { ...reference, likedAt: '2026-11-29T12:00:00.000Z' } }]) {
      expect(pendingVerticals(ordered, matchingVerticalProgress(saved, reference), reference)[0]?.id).toBe('lifvcMFafUs')
    }
    expect(matchingVerticalProgress({ ...legacy, reference }, reference)?.seconds).toBe(2)
    expect(matchingVerticalProgress(legacy, null)).toBe(legacy)
  })

  it('reconciles an in-player vote with its confirmed time and restarts for a later re-vote', () => {
    const reference = { id: 'liked', likedAt: '2026-11-30T12:00:02.000Z' }
    const saved = { id: 'advanced', publishedAt: now.toISOString(), seconds: 17, finished: false,
      reference: { ...reference, provisional: true as const } }
    const confirmed = { ...reference, likedAt: '2026-11-30T12:00:00.000Z' }
    expect(matchingVerticalProgress(saved, confirmed)).toBe(saved)
    expect(matchingVerticalProgress({ ...saved, reference }, confirmed)).toBeNull()
    expect(matchingVerticalProgress(saved, { ...confirmed, likedAt: '2026-11-30T13:00:00.000Z' })).toBeNull()
    expect(matchingVerticalProgress(saved, { ...confirmed, id: 'other' })).toBeNull()
  })

  it('resumes a liked current video, then preserves pending videos with the same timestamp', () => {
    const first = video('a', 3)
    const second = video('b', 3, { likedByMe: true })
    const videos = getVerticalVideos([second, first, video('c', 1)], now)
    const saved = { id: first.id, publishedAt: first.publishedAt, seconds: 12, finished: false }
    expect(pendingVerticals(videos, saved, null)[0]?.id).toBe('a')
    expect(pendingVerticals(videos, { ...saved, finished: true }, null)[0]?.id).toBe('b')
    expect(pendingVerticals(videos.slice(1), saved, null)[0]?.id).toBe('b')
    expect(pendingVerticals([first], null, null)).toEqual([first])
  })
})
