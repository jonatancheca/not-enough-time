import { describe, expect, it } from 'vitest'
import { cachedVerticalReference, currentShort, getVerticalVideos, mergeVerticalProgress, pendingVerticals } from '../app/lib/verticalQueue'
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
    expect(pendingVerticals(ordered, null, cachedVerticalReference(ordered)!).map((v) => v.id)).toEqual(['same-time', 'next', 'newest'])
  })

  it('keeps legacy playback separate from an explicit advance', () => {
    const reference = video('e2sUEzgvOxs', 4)
    const savedVideo = video('F2F0bWrZa2I', 1)
    const ordered = getVerticalVideos([savedVideo, video('lifvcMFafUs', 3), video(reference.id, 4)], now)
    const legacy = { id: savedVideo.id, publishedAt: savedVideo.publishedAt, seconds: 2, finished: false }
    expect(pendingVerticals(ordered, legacy, reference)[0]?.id).toBe('lifvcMFafUs')
    expect(pendingVerticals(ordered, { ...legacy, reference }, reference)[0]?.id).toBe(savedVideo.id)
    const resumed = mergeVerticalProgress({ ...legacy, reference }, { ...legacy, reference, seconds: 5 })
    expect(pendingVerticals(ordered, resumed, reference)[0]?.id).toBe(savedVideo.id)
    const openedAfterHiding = { ...legacy, reference, watchedThrough: null }
    expect(pendingVerticals(ordered, openedAfterHiding, reference)[0]?.id).toBe('lifvcMFafUs')
    expect(pendingVerticals(ordered, { ...legacy, finished: true }, reference)).toEqual([])
  })

  it('chooses by publication even when the most recent vote is on an older Short', () => {
    const older = video('old', 8, { likedByMe: true, verticalLikedAt: now.toISOString() })
    const manual = video('manual', 5)
    const newer = video('new', 3, { likedByMe: true, verticalLikedAt: video('vote', 2).publishedAt })
    const next = video('next', 1)
    const ordered = getVerticalVideos([newer, next, manual, older], now)
    const saved = mergeVerticalProgress({ ...manual, finished: true, seconds: 0 }, { ...next, finished: false, seconds: 5 })
    expect(cachedVerticalReference(ordered)).toBe(newer)
    expect(pendingVerticals(ordered, saved, newer)).toEqual([next])
    expect(pendingVerticals(ordered, saved, older)).toEqual([newer, next])
  })

  it('resumes playback only while Next still sets the boundary and the Short remains available', () => {
    const at = (hour: number) => video(String(hour), 0, { publishedAt: `2026-11-29T${hour}:00:00Z` })
    const [older, manual, newer, inserted, playing, next] = [at(10), at(11), at(12), at(13), at(14), at(15)]
    const progress = { ...playing, seconds: 17, finished: false, watchedThrough: manual }
    const resume = (liked: PublishedVideo, available = [older, manual, newer, inserted, playing, next]) =>
      currentShort(pendingVerticals(available, progress, liked), progress, liked)
    expect(resume(older)).toBe(playing)
    expect(resume(older, [older, manual, inserted, next])).toBe(inserted)
    expect(resume(newer)).toBe(inserted)
    expect(resume(playing)).toBe(next)
    expect(resume(next)).toBeUndefined()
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
