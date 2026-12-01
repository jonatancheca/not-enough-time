import { cachedVerticalReference, getVerticalVideos } from '../../app/lib/verticalQueue'
import type { YouTubeSyncState } from '../../app/lib/youtubeSync'

export function youtubeCronResult({ status, error, snapshot }: YouTubeSyncState, now: Date) {
  const complete = status === 'current' && !error
  const partial = status === 'partial' && error?.kind === 'partial_channel'
  if (!snapshot || !(complete || partial)) {
    return { statusCode: 502, message: `Actualización incompleta: ${error?.message ?? status}` }
  }

  const { updatedAt, subscriptions, failedChannelIds, videos } = snapshot
  const updated = subscriptions.length - failedChannelIds.length
  const counts = `actualizados=${updated} fallidos=${failedChannelIds.length}`
  if (partial && updated === 0) {
    return { statusCode: 502, message: `Actualización incompleta: fallaron todos los canales. ${counts}` }
  }

  const shorts = getVerticalVideos(videos, now)
  const missingVotes = cachedVerticalReference(shorts) === undefined
  const summary = `${updatedAt} canales=${subscriptions.length} vídeos=${videos.length} shorts=${shorts.length} ${counts}`
  if (partial) {
    const warning = missingVotes ? ' · votos de Shorts pendientes' : ''
    return { statusCode: 200, message: `Actualización parcial: ${summary}${warning}` }
  }
  if (missingVotes) {
    return { statusCode: 502, message: `Actualización incompleta: faltan los votos de Shorts. ${counts}` }
  }
  return { statusCode: 200, message: summary }
}
