import { describe, expect, it, vi } from 'vitest'
import { memoryCatalogCache, videoCatalogPage, type CatalogCursor, type HiddenReason } from '../app/lib/videoCatalog'
import type { PublishedVideo } from '../app/lib/youtubeTypes'
import type { CatalogClient } from '../app/lib/youtubeApi'

function video(id: string, day: number, patch: Partial<PublishedVideo> = {}): PublishedVideo {
  return { id, channelId: 'channel', title: id, publishedAt: new Date(Date.UTC(2020, 0, day)).toISOString(),
    durationIso: 'PT5M', durationSeconds: 300, orientation: 'horizontal', liveStatus: 'none', thumbnailUrl: '', url: '', ...patch }
}

describe('Mis vídeos', () => {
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
