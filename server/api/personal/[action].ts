import { MAX_DAILY_CAPACITY_MINUTES } from '../../../app/lib/capacityLimit'
import { readConnection, personalSettings, setVideoHidden } from '../../utils/personalDatabase'
import { personalDb, personalGoogle, personalSnapshot, personalVerticalReference, personalCallback, personalAuthorization, clearPersonalConnection } from '../../utils/personalYoutube'

export default defineEventHandler(async (event) => {
  const action = getRouterParam(event, 'action')
  const method = event.method
  if (!event.context.personalOrigin) throw createError({ statusCode: 404 })
  if (action === 'callback' && method === 'GET') return personalCallback(event)
  if (action === 'connect' && method === 'POST') return personalAuthorization(event)

  const db = personalDb()
  const c = readConnection(db)
  if (action === 'session' && method === 'GET') {
    const google = personalGoogle()
    return {
      status: !google ? 'missing_configuration' : !c ? 'disconnected' : c.credential ? 'connected' : 'expired',
      accountId: c?.owner ?? null, generation: c?.generation ?? null, clientId: google?.client_id ?? ''
    }
  }
  if (!c || getHeader(event, 'x-net-generation') !== c.generation) throw createError({ statusCode: 409, statusMessage: 'Session changed' })
  if (action === 'disconnect' && method === 'POST') {
    await clearPersonalConnection(c)
    return sendNoContent(event)
  }
  if (!c.credential) throw createError({ statusCode: 401 })
  if ((action === 'dashboard' && method === 'GET') || (action === 'refresh' && method === 'POST')) {
    const state = await personalSnapshot(c, action === 'refresh')
    const current = readConnection(db)
    if (current?.generation !== c.generation || !current.credential) throw createError({ statusCode: 401 })
    return {
      settings: personalSettings(db, current), snapshot: state.snapshot, status: state.status,
      error: state.error ? { kind: state.error.kind, message: state.error.message, recoverable: state.error.recoverable } : null
    }
  }
  if (method !== 'POST') throw createError({ statusCode: 405 })
  const body = await readBody(event)
  if (readConnection(db)?.generation !== c.generation) throw createError({ statusCode: 409 })
  const invalid = () => createError({ statusCode: 400, statusMessage: 'Invalid settings' })
  if (!body || typeof body !== 'object') throw invalid()
  switch (action) {
    case 'vertical-reference': {
      if (!Array.isArray(body.videoIds) || !body.videoIds.every(validId)) throw invalid()
      return { reference: await personalVerticalReference(c, body.videoIds) }
    }
    case 'minutes':
      if (!Number.isSafeInteger(body.minutes) || body.minutes < 0 || body.minutes > MAX_DAILY_CAPACITY_MINUTES) throw invalid()
      db.prepare('UPDATE connection SET minutes=? WHERE generation=?').run(body.minutes, c.generation)
      break
    case 'hidden-video':
      if (!validId(body.id) || typeof body.hidden !== 'boolean') throw invalid()
      setVideoHidden(db, c.owner, body.id, body.hidden)
      break
    case 'rule': {
      const columns = ['excluded', 'short', 'long', 'live']
      if (!validId(body.channel) || !columns.includes(body.field) || typeof body.value !== 'boolean') throw invalid()
      db.prepare(`INSERT INTO channel_rule(owner,channel,${body.field}) VALUES(?,?,?)
        ON CONFLICT(owner,channel) DO UPDATE SET ${body.field}=excluded.${body.field}`)
        .run(c.owner, body.channel, Number(body.value))
      break
    }
    case 'progress': {
      if (!validId(body.id) || typeof body.publishedAt !== 'string' || !Number.isFinite(Date.parse(body.publishedAt))
        || !Number.isFinite(body.seconds) || body.seconds < 0 || typeof body.finished !== 'boolean') throw invalid()
      const ref = body.reference
      if (ref != null && (!validId(ref.id) || typeof ref.likedAt !== 'string' || !Number.isFinite(Date.parse(ref.likedAt)))) throw invalid()
      const reference = ref ? { id: ref.id, likedAt: new Date(ref.likedAt).toISOString() } : null
      const progress = { id: body.id, publishedAt: new Date(body.publishedAt).toISOString(), seconds: body.seconds, finished: body.finished, reference }
      db.prepare('UPDATE connection SET progress=? WHERE generation=?').run(JSON.stringify(progress), c.generation)
      break
    }
    case 'liked':
      if (!validId(body.id)) throw invalid()
      db.prepare(`UPDATE cache SET snapshot=json_set(snapshot, '$.videos[' || (
        SELECT key FROM json_each(cache.snapshot,'$.videos') WHERE json_extract(value,'$.id')=? LIMIT 1
      ) || '].likedByMe', json('true')) WHERE owner=? AND EXISTS (
        SELECT 1 FROM json_each(cache.snapshot,'$.videos') WHERE json_extract(value,'$.id')=?
      )`).run(body.id, c.owner, body.id)
      break
    default: throw createError({ statusCode: 404 })
  }
  return sendNoContent(event)
})

function validId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value)
}
