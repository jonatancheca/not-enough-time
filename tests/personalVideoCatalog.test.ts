import { afterEach, expect, it, vi } from 'vitest'
import type { PublishedVideo } from '../app/lib/youtubeTypes'
import * as youtube from '../app/lib/youtubeApi'
import { invalidateCatalogLists, openPersonalDatabase, readConnection, savePlaybackPosition, setCachedVideoLike, setVideoHidden } from '../server/utils/personalDatabase'
import { personalVideoCatalog } from '../server/utils/personalVideoCatalog'
import { personalDb } from '../server/utils/personalYoutube'

vi.mock('../server/utils/personalYoutube', () => ({ personalDb: vi.fn(), accessToken: async () => 'read-grant' }))
afterEach(() => vi.restoreAllMocks())

it('keeps cached video details when watch later membership changes and respects a subsequently confirmed vote', async () => {
  const db = openPersonalDatabase(':memory:')
  vi.mocked(personalDb).mockReturnValue(db)
  const client = youtube.createYouTubeApiClient({ getAccessToken: () => null })
  const video: PublishedVideo = {
    id: 'video', channelId: 'channel', title: 'Vídeo guardado', publishedAt: '2021-01-01T10:00:00Z',
    durationIso: 'PT5M', durationSeconds: 300, orientation: 'horizontal', liveStatus: 'none', thumbnailUrl: '', url: ''
  }
  vi.spyOn(client, 'listMySubscriptions').mockResolvedValue([{ id: 'channel', title: 'Canal', avatarUrl: '', url: '' }])
  vi.spyOn(client, 'listUploadPlaylists').mockResolvedValue([{ channelId: 'channel', playlistId: 'uploads' }])
  vi.spyOn(client, 'findPlaylists').mockResolvedValue({ 'Podcasts': [], 'watch later - propia': ['saved'] })
  let saved = true
  vi.spyOn(client, 'playlistPage').mockImplementation(async (id) => ({ items: id === 'saved' && !saved ? [] : [video] }))
  vi.spyOn(client, 'listVideoDetails').mockResolvedValue([video])
  vi.spyOn(client, 'getVideoLikes').mockResolvedValue(new Map([[video.id, false]]))
  vi.spyOn(youtube, 'createYouTubeApiClient').mockReturnValue(client)
  try {
    db.exec(`INSERT INTO connection(profile,owner,generation,credential) VALUES('local','owner','session','grant')`)
    const session = readConnection(db, 'local')!
    const before = await personalVideoCatalog(session)
    expect(before).toEqual({ videos: [{ ...video, inWatchLater: true, watchLaterOnly: false }], next: null })
    expect(await personalVideoCatalog(session)).toEqual(before)
    expect(client.playlistPage).toHaveBeenCalledTimes(2)
    saved = false
    invalidateCatalogLists(db, session.owner)
    expect(await personalVideoCatalog(session)).toEqual({ videos: [{ ...video, inWatchLater: false, watchLaterOnly: false }], next: null })
    expect(client.playlistPage).toHaveBeenCalledTimes(3)
    expect(client.getVideoLikes).toHaveBeenCalledTimes(1)
    setCachedVideoLike(db, session.owner, video.id, video.publishedAt)
    expect(await personalVideoCatalog(session)).toEqual({ videos: [], next: null })
    expect(client.listVideoDetails).toHaveBeenCalledTimes(1)
    savePlaybackPosition(db, session.owner, video.id, 23)
    expect(await personalVideoCatalog(session, undefined, 'resume')).toEqual({ videos: [], next: null })
    setCachedVideoLike(db, session.owner, video.id, null)
    expect((await personalVideoCatalog(session, undefined, 'resume')).videos).toMatchObject([{ id: video.id }])
    setVideoHidden(db, session.owner, video.id, true)
    expect((await personalVideoCatalog(session, undefined, 'discarded')).videos).toMatchObject([{ id: video.id }])
    expect(await personalVideoCatalog(session, undefined, 'resume')).toEqual({ videos: [], next: null })
  } finally { db.close() }
})
