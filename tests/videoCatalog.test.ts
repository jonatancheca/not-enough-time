import { describe, expect, it, vi } from 'vitest'
import { lastPlayed } from '../app/lib/playbackPositions'
import { memoryCatalogCache, savedCatalogVideos, videoCatalogPage, type CatalogCursor, type HiddenReason } from '../app/lib/videoCatalog'
import type { PublishedVideo } from '../app/lib/youtubeTypes'
import type { CatalogClient } from '../app/lib/youtubeApi'

function video(id: string, day: number, patch: Partial<PublishedVideo> = {}): PublishedVideo {
  return { id, channelId: 'channel', title: id, publishedAt: new Date(Date.UTC(2020, 0, day)).toISOString(),
    durationIso: 'PT5M', durationSeconds: 300, orientation: 'horizontal', liveStatus: 'none', thumbnailUrl: '', url: '', ...patch }
}

describe('Mis vídeos', () => {
  it('prefers the latest saved progress among eligible items and breaks legacy ties in list order', () => {
    const ids = ['no-progress', 'first', 'second']
    const history = { first: 20, second: 50, other: { seconds: 42, updated: 500 } }
    expect(lastPlayed(ids, history, (id) => id)).toBe('first')
    expect(lastPlayed(ids, { ...history, second: { seconds: 1, updated: 20 } }, (id) => id)).toBe('second')
    expect(lastPlayed(ids, {}, (id) => id)).toBeUndefined()
  })

  it('merges dated pages, honours explicit and historical hides, and reuses cached pages', async () => {
    const regular = Array.from({ length: 85 }, (_, i) => video('regular-' + i, 100 - i))
    const extra = ['saved', 'old-hidden-saved', 'discarded', 'podcast', 'liked', 'unconfirmed'].map((id, i) => video(id, 9 + i, { channelId: 'excluded' }))
    const all = [...regular, ...extra, video('direct', 10, { liveStatus: 'completed' }), video('short', 7, { orientation: 'vertical' })]
    const lists: Record<string, PublishedVideo[]> = {
      uploads: regular,
      saved: [regular[60]!, ...all.slice(85)].reverse(),
      podcasts: [extra[3]!]
    }
    const client: CatalogClient = {
      findPlaylists: vi.fn(async () => ({ 'Podcasts': ['podcasts'], 'watch later - propia': ['saved'] })),
      listUploadPlaylists: vi.fn(async () => [{ channelId: 'channel', playlistId: 'uploads' }]),
      playlistPage: vi.fn(async (id, token) => {
        const offset = Number(token ?? 0)
        const videos = lists[id]!
        return { items: videos.slice(offset, offset + 40), nextPageToken: videos.length > offset + 40 ? String(offset + 40) : undefined }
      }),
      listVideoDetails: vi.fn(async (ids) => all.filter((v) => ids.includes(v.id))),
      getVideoLikes: vi.fn(async (ids) => new Map(ids.filter((id) => id !== 'unconfirmed').map((id) => [id, id === 'liked'])))
    }
    const cache = memoryCatalogCache()
    const hidden = new Map<string, HiddenReason>([['discarded', 'discard'], ['old-hidden-saved', 'legacy'], ['regular-4', 'legacy']])
    const first = await videoCatalogPage(client, cache, ['channel'], hidden)
    expect(first.cursor).not.toBeNull()
    expect(client.playlistPage).not.toHaveBeenCalledWith('uploads', '40')
    expect(await videoCatalogPage(client, cache, ['channel'], hidden)).toEqual(first)
    expect(client.getVideoLikes).toHaveBeenCalledTimes(1)
    const discarded = await savedCatalogVideos(client, cache, ['channel'], hidden)
    expect(discarded.map((item) => item.id)).toEqual(['discarded'])
    expect(discarded[0]).toMatchObject({ inWatchLater: true, watchLaterOnly: true })
    const resume = await savedCatalogVideos(client, cache, ['channel'], hidden,
      ['regular-75', 'discarded', 'podcast', 'liked', 'unconfirmed', 'saved', 'regular-4', 'direct', 'short'])
    expect(resume.map((item) => item.id)).toEqual(['regular-75', 'saved'])
    expect(client.playlistPage).not.toHaveBeenCalledWith('uploads', '40')
    const result = [...first.videos]
    let cursor: CatalogCursor | null = first.cursor
    while (cursor) {
      const page = await videoCatalogPage(client, cache, ['channel'], hidden, cursor)
      result.push(...page.videos)
      cursor = page.cursor
    }
    const expected = [...regular.filter((v) => v.id !== 'regular-4'), extra[0]!, extra[1]!]
      .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt))
    expect(result.map((v) => v.id)).toEqual(expected.map((v) => v.id))
    expect(result.filter((v) => v.watchLaterOnly).map((v) => v.id).sort()).toEqual(['old-hidden-saved', 'saved'])
    expect(result.find((v) => v.id === 'regular-60')).toMatchObject({ inWatchLater: true, watchLaterOnly: false })
  })
})
