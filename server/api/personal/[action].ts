import { createHash } from 'node:crypto'
import { maxReferenceVideos, withYoutubeCapacity } from '../../utils/personalLimits'
import { personalVideoCatalog } from '../../utils/personalVideoCatalog'
import { finishPersonalVoteConsent, preparePersonalVoteConsent, savedPersonalVoteGrant, takePersonalVoteGrant } from '../../utils/personalVote'
import { MAX_DAILY_CAPACITY_MINUTES } from '../../../app/lib/capacityLimit'
import { resetToLikedShort } from '../../../app/lib/verticalQueue'
import { createYouTubeApiClient, YouTubeApiError } from '../../../app/lib/youtubeApi'
import { invalidateCatalogLists, playbackPositions, readConnection, restoreDiscard, restoreNewChannel, personalSettings, saveChannelRule, savePlaybackPosition, saveVerticalProgress, setCachedVideoLike, setVideoHidden } from '../../utils/personalDatabase'
import { accessToken, personalDb, personalGoogle, personalSnapshot, personalVerticalReference, personalCallback, personalAuthorization, clearPersonalConnection } from '../../utils/personalYoutube'

export default defineEventHandler(async (event) => {
  const action = getRouterParam(event, 'action')
  const method = event.method
  if (!event.context.personalOrigin || !event.context.personalProfile) throw createError({ statusCode: 404 })
  if (action === 'callback' && method === 'GET') {
    const { state } = getQuery(event)
    if (typeof state === 'string' && /^vote-[0-9a-f]{64}$/.test(state)) return finishPersonalVoteConsent(event, state)
    return withYoutubeCapacity(event.context.personalProfile, () => personalCallback(event))
  }
  const expectedProfile = getHeader(event, 'x-net-profile')
  const profileKey = expectedProfile !== undefined || action === 'session'
    ? createHash('sha256').update(event.context.personalProfile).digest('hex')
    : undefined
  if (expectedProfile !== undefined && expectedProfile !== profileKey) throw createError({ statusCode: 409, statusMessage: 'Session changed' })
  if (action === 'avatar' && method === 'GET') {
    if (!event.context.accessEmail) return sendNoContent(event)
    const hash = createHash('sha256').update(event.context.accessEmail).digest('hex')
    const avatar = await fetch('https://gravatar.com/avatar/' + hash + '?s=96&d=404', {
      redirect: 'error', signal: AbortSignal.timeout(2500)
    }).catch(() => null)
    const type = avatar?.headers.get('content-type')
    if (!avatar?.ok || !type || !['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(type)) return sendNoContent(event)
    setHeader(event, 'Content-Type', type)
    return sendStream(event, avatar.body!)
  }
  if (action === 'connect' && method === 'POST') return personalAuthorization(event)

  const db = personalDb()
  const c = readConnection(db, event.context.personalProfile)
  if (action === 'session' && method === 'GET') {
    const google = personalGoogle()
    return {
      status: !google ? 'missing_configuration' : !c ? 'disconnected' : c.credential ? 'connected' : 'expired',
      accessEmail: event.context.accessEmail,
      accountId: c?.owner ?? null, generation: c?.generation ?? null, clientId: google?.client_id ?? '', profileKey
    }
  }
  if (!c || getHeader(event, 'x-net-generation') !== c.generation) throw createError({ statusCode: 409, statusMessage: 'Session changed' })
  if (action === 'disconnect' && method === 'POST') {
    await withYoutubeCapacity(c.profile, () => clearPersonalConnection(c))
    return sendNoContent(event)
  }
  if (!c.credential) throw createError({ statusCode: 401 })
  if (action === 'positions' && method === 'GET') return playbackPositions(db, c.owner, getHeader(event, 'x-net-position-dates') === '1')
  if (action === 'podcasts' && method === 'GET') {
    const playlist = await withYoutubeCapacity(c.profile, async () => {
      const token = await accessToken(c)
      const client = createYouTubeApiClient({ getAccessToken: () => token })
      return client.podcastPlaylist().catch((cause: unknown) => {
        const message = !(cause instanceof YouTubeApiError) && cause instanceof Error
          ? cause.message
          : 'No se pudo consultar la lista «Podcasts» en YouTube.'
        throw createError({ statusCode: 502, data: { message } })
      })
    })
    const current = readConnection(db, c.profile)
    if (current?.generation !== c.generation || !current.credential) throw createError({ statusCode: 409 })
    return { playlist }
  }
  if ((action === 'dashboard' && method === 'GET') || (action === 'refresh' && method === 'POST')) {
    const state = await withYoutubeCapacity(c.profile, () => personalSnapshot(c, action === 'refresh'))
    const current = readConnection(db, event.context.personalProfile)
    if (current?.generation !== c.generation || !current.credential) throw createError({ statusCode: 401 })
    return {
      settings: personalSettings(db, current), snapshot: state.snapshot, status: state.status,
      error: state.error ? { kind: state.error.kind, message: state.error.message, recoverable: state.error.recoverable } : null
    }
  }
  if (method !== 'POST') throw createError({ statusCode: 405 })
  const body = await readBody(event)
  if (readConnection(db, event.context.personalProfile)?.generation !== c.generation) throw createError({ statusCode: 409 })
  const invalid = () => createError({ statusCode: 400, statusMessage: 'Invalid settings' })
  if (!body || typeof body !== 'object') throw invalid()
  switch (action) {
    case 'position':
      if (!validId(body.id) || !Number.isSafeInteger(body.seconds) || body.seconds < 0) throw invalid()
      savePlaybackPosition(db, c.owner, body.id, body.seconds)
      break
    case 'videos':
      if (body.selection !== undefined && !['discarded', 'resume'].includes(body.selection)) throw invalid()
      if (body.cursor != null && !validId(body.cursor)) throw invalid()
      return withYoutubeCapacity(c.profile, () => personalVideoCatalog(c, body.cursor, body.selection))
    case 'vote-prepare': {
      if (body.reuse === true) {
        const grant = await savedPersonalVoteGrant(c)
        if (grant) return { grant }
      }
      return preparePersonalVoteConsent(body.ticket, c)
    }
    case 'vote-grant':
      return { grant: takePersonalVoteGrant(body.ticket, c) }
    case 'vertical-reference': {
      if (!Array.isArray(body.videoIds) || body.videoIds.length > maxReferenceVideos || !body.videoIds.every(validId)) throw invalid()
      return { reference: await withYoutubeCapacity(c.profile, () => personalVerticalReference(c, body.videoIds)) }
    }
    case 'ranking-order':
      if (typeof body.byName !== 'boolean') throw invalid()
      db.prepare('UPDATE connection SET ranking_by_name=? WHERE generation=?').run(Number(body.byName), c.generation)
      break
    case 'minutes':
      if (body.minutes !== null && (!Number.isSafeInteger(body.minutes) || body.minutes < 0 || body.minutes > MAX_DAILY_CAPACITY_MINUTES)) throw invalid()
      db.prepare('UPDATE connection SET minutes=? WHERE generation=?').run(body.minutes, c.generation)
      break
    case 'invalidate-catalog-lists':
      invalidateCatalogLists(db, c.owner)
      break
    case 'hidden-video':
      if (!validId(body.id) || typeof body.hidden !== 'boolean') throw invalid()
      return setVideoHidden(db, c.owner, body.id, body.hidden, body.playlist === true)
    case 'undo-discard':
      if (!validId(body.id) || ![null, 'legacy', 'playlist', 'discard'].includes(body.previous)) throw invalid()
      return restoreDiscard(db, c.owner, body.id, body.previous)
    case 'rule': {
      const fields = ['excluded', 'short', 'long', 'live', 'all', 'hideShorts']
      if (!validId(body.channel) || !fields.includes(body.field) || typeof body.value !== 'boolean') throw invalid()
      if ((body.field === 'all' || body.field === 'hideShorts') && !body.value) throw invalid()
      return saveChannelRule(db, c.owner, body.channel, body.field, body.value)
    }
    case 'undo-new-exclusion': {
      if (!validId(body.channel)) throw invalid()
      return { rule: restoreNewChannel(db, c.owner, body.channel) }
    }
    case 'reset-progress': {
      if (!validId(body.id) || typeof body.publishedAt !== 'string' || !Number.isFinite(Date.parse(body.publishedAt))) throw invalid()
      const progress = resetToLikedShort({ id: body.id, publishedAt: new Date(body.publishedAt).toISOString() })
      saveVerticalProgress(db, c.generation, progress, 'reset')
      return progress
    }
    case 'progress': {
      if (!validId(body.id) || typeof body.publishedAt !== 'string' || !Number.isFinite(Date.parse(body.publishedAt))
        || !Number.isFinite(body.seconds) || body.seconds < 0 || typeof body.finished !== 'boolean') throw invalid()
      if (body.resetId !== undefined && !validId(body.resetId)) throw invalid()
      const ref = body.reference
      if (ref != null && !validId(ref.id)) throw invalid()
      const mark = body.watchedThrough
      if (mark != null && (!validId(mark.id) || typeof mark.publishedAt !== 'string' || !Number.isFinite(Date.parse(mark.publishedAt)))) throw invalid()
      saveVerticalProgress(db, c.generation, {
        id: body.id, publishedAt: new Date(body.publishedAt).toISOString(), seconds: body.seconds, finished: body.finished,
        reference: ref ? { id: ref.id } : null,
        resetId: body.resetId,
        watchedThrough: mark ? { id: mark.id, publishedAt: new Date(mark.publishedAt).toISOString() } : null
      })
      break
    }
    case 'liked': {
      if (!validId(body.id) || (body.likedAt != null && (typeof body.likedAt !== 'string' || !Number.isFinite(Date.parse(body.likedAt))))) throw invalid()
      const likedAt = body.likedAt === null ? null : new Date(body.likedAt ?? Date.now()).toISOString()
      setCachedVideoLike(db, c.owner, body.id, likedAt)
      if (likedAt && body.restore === true) restoreDiscard(db, c.owner, body.id, null)
      break
    }
    default: throw createError({ statusCode: 404 })
  }
  return sendNoContent(event)
})

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
}
